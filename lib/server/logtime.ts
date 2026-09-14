import { getDb } from './db';

export type DailyLogtime = { date: string; seconds: number };

const MAX_HEARTBEAT_GAP_SECONDS = 90;
const ONLINE_WINDOW_MS = MAX_HEARTBEAT_GAP_SECONDS * 1000;

export function istanbulDate(value: Date): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function creditedHeartbeatSeconds(lastSeenAt: string | null, now: Date, reportedSeconds: number): number {
  if (!lastSeenAt || !Number.isFinite(reportedSeconds) || reportedSeconds <= 0) return 0;
  const elapsed = Math.floor((now.getTime() - new Date(lastSeenAt).getTime()) / 1000);
  if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > MAX_HEARTBEAT_GAP_SECONDS) return 0;
  return Math.max(0, Math.min(elapsed, Math.floor(reportedSeconds), MAX_HEARTBEAT_GAP_SECONDS));
}

export async function recordHeartbeat(userId: string, reportedSeconds: number, now = new Date()): Promise<number> {
  const db = getDb();
  const previous = await db.prepare('SELECT last_seen_at FROM user_presence WHERE user_id = ? LIMIT 1').bind(userId).first<{ last_seen_at: string }>();
  const nowIso = now.toISOString();
  if (!previous) {
    await db.prepare(`INSERT INTO user_presence (user_id, last_seen_at) VALUES (?, ?)
      ON CONFLICT(user_id) DO NOTHING`).bind(userId, nowIso).run();
    return 0;
  }
  const credited = creditedHeartbeatSeconds(previous?.last_seen_at ?? null, now, reportedSeconds);
  // Only one request may advance a particular previous heartbeat. Parallel
  // requests that read the same timestamp therefore cannot multiply logtime.
  const advanced = await db.prepare(`UPDATE user_presence SET last_seen_at = ?
    WHERE user_id = ? AND last_seen_at = ? AND last_seen_at < ?`)
    .bind(nowIso, userId, previous.last_seen_at, nowIso).run();
  if (!advanced.meta.changes) return 0;
  if (credited > 0) await db.prepare(`INSERT INTO user_logtime_daily
    (user_id, activity_date, seconds, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, activity_date) DO UPDATE SET
      seconds = user_logtime_daily.seconds + excluded.seconds,
      updated_at = excluded.updated_at`).bind(userId, istanbulDate(now), credited, nowIso).run();
  return credited;
}

export async function profileLogtime(userId: string): Promise<DailyLogtime[]> {
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - 180);
  const result = await getDb().prepare(`SELECT activity_date AS date, seconds
    FROM user_logtime_daily
    WHERE user_id = ? AND activity_date >= ?
    ORDER BY activity_date ASC`).bind(userId, istanbulDate(since)).all<DailyLogtime>();
  return result.results.map((row) => ({ date: row.date, seconds: Number(row.seconds) || 0 }));
}

export async function profilePresence(userId: string, now = new Date()): Promise<{ online: boolean; lastSeenAt: string | null }> {
  const row = await getDb().prepare('SELECT last_seen_at FROM user_presence WHERE user_id = ? LIMIT 1')
    .bind(userId).first<{ last_seen_at: string }>();
  const lastSeenAt = row?.last_seen_at ?? null;
  const age = lastSeenAt ? now.getTime() - new Date(lastSeenAt).getTime() : Number.POSITIVE_INFINITY;
  return { online: Number.isFinite(age) && age >= 0 && age <= ONLINE_WINDOW_MS, lastSeenAt };
}
