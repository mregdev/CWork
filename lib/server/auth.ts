import { getDb } from '@/lib/server/db';
import { env } from 'cloudflare:workers';
import type { AppRole } from './evaluation-eligibility';

export const SESSION_COOKIE = 'cwork_session';
export const ADMIN_VIEW_COOKIE = 'cwork_admin_view';
const PASSWORD_ITERATIONS = 210_000;
const SESSION_DAYS = 30;

export type AdminViewMode = 'admin' | 'student';
export type SessionUser = {
  id: string;
  username: string;
  displayName: string;
  role: AppRole;
  actualRole: AppRole;
  adminViewMode: AdminViewMode;
};

type UserRow = {
  id: string;
  username: string;
  display_name: string;
  role: AppRole;
  password_salt: string;
  password_hash: string;
  password_iterations: number;
};

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(digest));
}

async function derivePassword(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<string> {
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBuffer, iterations },
    key,
    256,
  );
  return bytesToBase64Url(new Uint8Array(bits));
}

function equalHashes(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

export function normalizeUsername(username: string): string {
  return username.trim().toLocaleLowerCase('tr-TR');
}

export function validateNewUser(input: {
  username?: unknown;
  displayName?: unknown;
  password?: unknown;
}): { username: string; normalized: string; displayName: string; password: string } {
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const normalized = normalizeUsername(username);

  if (!/^[a-zA-Z0-9._-]{3,24}$/u.test(username)) {
    throw new Error('Kullanıcı adı 3-24 karakter olmalı; yalnızca harf, sayı, nokta, tire ve alt çizgi kullanılabilir.');
  }
  if (displayName.length < 2 || displayName.length > 40) {
    throw new Error('Görünen ad 2-40 karakter olmalıdır.');
  }
  if (password.length < 8 || password.length > 128) {
    throw new Error('Şifre en az 8, en fazla 128 karakter olmalıdır.');
  }

  return { username, normalized, displayName, password };
}

export async function hasAnyUser(): Promise<boolean> {
  const row = await getDb().prepare('SELECT COUNT(*) AS count FROM users').first<{ count: number }>();
  return Number(row?.count ?? 0) > 0;
}

export async function createUser(
  input: { username: string; normalized: string; displayName: string; password: string },
  role: 'owner' | 'member',
): Promise<SessionUser> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const passwordHash = await derivePassword(input.password, salt, PASSWORD_ITERATIONS);
  const user: SessionUser = {
    id: crypto.randomUUID(),
    username: input.username,
    displayName: input.displayName,
    role,
    actualRole: role,
    adminViewMode: role === 'owner' ? 'admin' : 'student',
  };

  await getDb()
    .prepare(
      `INSERT INTO users (
        id, username, username_normalized, display_name, password_salt,
        password_hash, password_iterations, role, evaluation_points, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 10, ?)`,
    )
    .bind(
      user.id,
      user.username,
      input.normalized,
      user.displayName,
      bytesToBase64Url(salt),
      passwordHash,
      PASSWORD_ITERATIONS,
      role,
      new Date().toISOString(),
    )
    .run();

  return user;
}

export async function verifyCredentials(username: string, password: string): Promise<SessionUser | null> {
  const user = await getDb()
    .prepare(
      `SELECT id, username, display_name,
        CASE WHEN role='owner' OR profile_admin=1 THEN 'owner'
          WHEN profile_staff=1 THEN 'staff' ELSE 'member' END AS role,
        password_salt, password_hash,
        password_iterations
       FROM users WHERE username_normalized = ? LIMIT 1`,
    )
    .bind(normalizeUsername(username))
    .first<UserRow>();

  if (!user) {
    // Keep unknown usernames close to the same PBKDF2 cost as real accounts;
    // otherwise response timing reveals which usernames are registered.
    await derivePassword(password, new Uint8Array(16), PASSWORD_ITERATIONS);
    return null;
  }
  const candidate = await derivePassword(
    password,
    base64UrlToBytes(user.password_salt),
    user.password_iterations,
  );
  if (!equalHashes(candidate, user.password_hash)) return null;

  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    actualRole: user.role,
    adminViewMode: user.role === 'owner' ? 'admin' : 'student',
  };
}

function readCookie(request: Request, name: string): string | null {
  const cookies = request.headers.get('cookie')?.split(';') ?? [];
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=');
    if (separator === -1) continue;
    if (cookie.slice(0, separator).trim() === name) {
      try { return decodeURIComponent(cookie.slice(separator + 1).trim()); }
      catch { return null; }
    }
  }
  return null;
}

export async function getActualSessionUser(request: Request): Promise<SessionUser | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const idHash = await sha256(token);
  const now = new Date().toISOString();
  const user = await getDb()
    .prepare(
      `SELECT users.id, users.username, users.display_name,
        CASE WHEN users.role='owner' OR users.profile_admin=1 THEN 'owner'
          WHEN users.profile_staff=1 THEN 'staff' ELSE 'member' END AS role
       FROM sessions
       JOIN users ON users.id = sessions.user_id
       WHERE sessions.id_hash = ? AND sessions.expires_at > ?
       LIMIT 1`,
    )
    .bind(idHash, now)
    .first<Omit<UserRow, 'password_salt' | 'password_hash' | 'password_iterations'>>();

  if (!user) return null;
  const adminViewMode: AdminViewMode = user.role === 'owner' && readCookie(request, ADMIN_VIEW_COOKIE) === 'student'
    ? 'student'
    : user.role === 'owner' ? 'admin' : 'student';
  return {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    actualRole: user.role,
    adminViewMode,
  };
}

export async function getSessionUser(request: Request): Promise<SessionUser | null> {
  const user = await getActualSessionUser(request);
  if (!user) return null;
  return user.actualRole === 'owner' && user.adminViewMode === 'student'
    ? { ...user, role: 'member' }
    : user;
}

function secureCookieAttribute(request?: Request): string {
  if (!request) return '';
  try {
    const forwardedProtocol = request.headers.get('x-forwarded-proto')
      ?.split(',')[0]
      ?.trim()
      .toLowerCase();
    return new URL(request.url).protocol === 'https:' || forwardedProtocol === 'https'
      ? '; Secure'
      : '';
  } catch {
    return '';
  }
}

export async function createSession(userId: string, request?: Request): Promise<{ token: string; cookie: string }> {
  const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const idHash = await sha256(token);
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  const db = getDb();
  await db.batch([
    db.prepare(`DELETE FROM sessions WHERE id_hash IN (
      SELECT id_hash FROM sessions WHERE user_id = ?
      ORDER BY created_at DESC LIMIT -1 OFFSET 9
    )`).bind(userId),
    db.prepare(
      `INSERT INTO sessions (id_hash, user_id, created_at, last_seen_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(
      idHash,
      userId,
      createdAt.toISOString(),
      createdAt.toISOString(),
      expiresAt.toISOString(),
    ),
  ]);

  return {
    token,
    cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 24 * 60 * 60}${secureCookieAttribute(request)}`,
  };
}

export async function deleteSession(request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;
  await getDb().prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha256(token)).run();
}

export function expiredSessionCookie(request?: Request): string {
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookieAttribute(request)}`;
}

export function adminViewModeCookie(mode: AdminViewMode | null, request?: Request): string {
  const value = mode ?? '';
  const maxAge = mode ? SESSION_DAYS * 24 * 60 * 60 : 0;
  return `${ADMIN_VIEW_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secureCookieAttribute(request)}`;
}

export function isSameOrigin(request: Request): boolean {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const requestUrl = new URL(request.url);
  const forwardedProtocol = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  const protocol =
    forwardedProtocol === 'http' || forwardedProtocol === 'https'
      ? `${forwardedProtocol}:`
      : requestUrl.protocol;
  const expected = `${protocol}//${requestUrl.host}`;
  const origin = request.headers.get('origin');
  if (origin) return origin === expected;
  const referer = request.headers.get('referer');
  if (referer) {
    try { return new URL(referer).origin === expected; }
    catch { return false; }
  }
  // Non-browser clients and local integration checks may omit both headers.
  return true;
}

export function hasSetupToken(): boolean {
  const token = (env as unknown as { CWORK_SETUP_TOKEN?: string }).CWORK_SETUP_TOKEN;
  return typeof token === 'string' && token.length >= 24;
}

export function verifySetupToken(candidate: unknown): boolean {
  const expected = (env as unknown as { CWORK_SETUP_TOKEN?: string }).CWORK_SETUP_TOKEN;
  return typeof candidate === 'string' && typeof expected === 'string'
    && expected.length >= 24 && equalHashes(candidate, expected);
}
