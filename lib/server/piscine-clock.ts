import { getDb } from './db';

const DAY_MS = 24 * 60 * 60 * 1000;

export type PiscineClockRow = {
  active: number | boolean;
  startedAt: string | null;
  endsAt: string | null;
  durationDays: number | null;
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
      duration_days AS durationDays FROM piscine_clock WHERE id = 1`)
    .first<PiscineClockRow>();
  return row ?? {
    active: false,
    startedAt: null,
    endsAt: null,
    durationDays: null,
  };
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
