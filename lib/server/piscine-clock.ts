import { getDb } from './db';

const DAY_MS = 24 * 60 * 60 * 1000;

export type PiscineClockRow = {
  active: number | boolean;
  startedAt: string | null;
  endsAt: string | null;
  durationDays: number | null;
  resultsPublishedAt: string | null;
};

export type PiscineTimer = {
  applies: boolean;
  running: boolean;
  expired: boolean;
  startedAt: string | null;
  endsAt: string | null;
  effectiveEndsAt: string | null;
  extraDays: number;
  remainingDays: number | null;
};

export async function readPiscineClock(): Promise<PiscineClockRow> {
  const row = await getDb()
    .prepare(`SELECT active, started_at AS startedAt, ends_at AS endsAt,
      duration_days AS durationDays, results_published_at AS resultsPublishedAt
      FROM piscine_clock WHERE id = 1`)
    .first<PiscineClockRow>();
  return row ?? {
    active: false,
    startedAt: null,
    endsAt: null,
    durationDays: null,
    resultsPublishedAt: null,
  };
}

export type PiscineCycleState = PiscineClockRow & {
  ended: boolean;
  finalEndsAt: string | null;
  memberCount: number;
};

export async function readPiscineCycleState(
  now = Date.now(),
): Promise<PiscineCycleState> {
  const db = getDb();
  const [clock, members] = await Promise.all([
    readPiscineClock(),
    db.prepare(`SELECT m.user_id AS userId,
      COALESCE(a.extra_days, 0) AS extraDays
      FROM piscine_cycle_members m
      JOIN piscine_clock c ON c.id=1
      LEFT JOIN piscine_time_adjustments a ON a.user_id = m.user_id
      WHERE c.started_at IS NOT NULL AND m.joined_at>=c.started_at`)
      .all<{ userId: string; extraDays: number }>(),
  ]);
  const baseEnd = clock.endsAt ? Date.parse(clock.endsAt) : Number.NaN;
  const finalEnd = Number.isFinite(baseEnd)
    ? members.results.reduce(
        (latest, member) =>
          Math.max(latest, baseEnd + Number(member.extraDays) * DAY_MS),
        members.results.length ? Number.NEGATIVE_INFINITY : baseEnd,
      )
    : Number.NaN;
  return {
    ...clock,
    ended: Boolean(clock.active) && Number.isFinite(finalEnd) && now >= finalEnd,
    finalEndsAt: Number.isFinite(finalEnd)
      ? new Date(finalEnd).toISOString()
      : null,
    memberCount: members.results.length,
  };
}

export class PiscineReadOnlyError extends Error {}

export async function piscineWriteAccess(userId: string) {
  const db = getDb();
  const [clock, member, adjustment, cursus] = await Promise.all([
    readPiscineClock(),
    db.prepare(`SELECT 1 AS found FROM piscine_cycle_members m
      JOIN piscine_clock c ON c.id=1
      WHERE m.user_id=? AND c.started_at IS NOT NULL AND m.joined_at>=c.started_at`)
      .bind(userId)
      .first<{ found: number }>(),
    db.prepare('SELECT extra_days AS extraDays FROM piscine_time_adjustments WHERE user_id = ?')
      .bind(userId)
      .first<{ extraDays: number }>(),
    db.prepare(`SELECT 1 AS found FROM progress
      WHERE user_id = ? AND scope = 'cursus' AND item_id = 'm0'
        AND status IN ('active', 'revision', 'passed')`)
      .bind(userId)
      .first<{ found: number }>(),
  ]);
  const timer = piscineTimer(Boolean(cursus), clock, Number(adjustment?.extraDays ?? 0));
  return {
    timer,
    member: Boolean(member),
    readOnly: timer.applies && Boolean(clock.active) &&
      (!member || timer.expired || Boolean(clock.resultsPublishedAt)),
  };
}

export async function ensurePiscineWriteAccess(userId: string) {
  const access = await piscineWriteAccess(userId);
  if (access.readOnly) {
    throw new PiscineReadOnlyError(
      'Bu havuzda işlem yapma süren veya aktif katılımın yok. Projeleri ve değerlendirmeleri görüntüleyebilirsin.',
    );
  }
  return access;
}

export function piscineTimer(
  cursusAccess: boolean,
  clock: PiscineClockRow,
  extraDays = 0,
  now = Date.now(),
): PiscineTimer {
  const applies = !cursusAccess;
  const baseEnd = clock.endsAt ? Date.parse(clock.endsAt) : Number.NaN;
  const running = applies && Boolean(clock.active) && Number.isFinite(baseEnd);
  if (!running) {
    return {
      applies,
      running: false,
      expired: false,
      startedAt: clock.startedAt,
      endsAt: clock.endsAt,
      effectiveEndsAt: null,
      extraDays,
      remainingDays: null,
    };
  }

  const effectiveEnd = baseEnd + extraDays * DAY_MS;
  const remainingMilliseconds = effectiveEnd - now;
  return {
    applies,
    running: true,
    expired: remainingMilliseconds <= 0,
    startedAt: clock.startedAt,
    endsAt: clock.endsAt,
    effectiveEndsAt: new Date(effectiveEnd).toISOString(),
    extraDays,
    remainingDays: Math.max(0, Math.ceil(remainingMilliseconds / DAY_MS)),
  };
}

export async function piscineTimerForUser(
  userId: string,
  cursusAccess: boolean,
): Promise<PiscineTimer> {
  const [clock, adjustment] = await Promise.all([
    readPiscineClock(),
    getDb()
      .prepare(
        'SELECT extra_days AS extraDays FROM piscine_time_adjustments WHERE user_id = ?',
      )
      .bind(userId)
      .first<{ extraDays: number }>(),
  ]);
  return piscineTimer(cursusAccess, clock, Number(adjustment?.extraDays ?? 0));
}
