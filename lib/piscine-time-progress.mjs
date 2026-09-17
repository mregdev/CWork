// Removed days count as consumed time. Added days expand the time budget.
// Do not shrink the denominator when an admin subtracts days: a fresh 3-day
// pool reduced to 1 day must already be two-thirds full, not nearly empty.
export function piscineTimeProgress(timer, now = Date.now()) {
  if (!timer.running) return { elapsedRatio: 0, remainingRatio: 1 };
  const start = Date.parse(timer.startedAt ?? '');
  const baseEnd = Date.parse(timer.endsAt ?? '');
  const effectiveEnd = Date.parse(timer.effectiveEndsAt ?? '');
  const duration = Math.max(baseEnd, effectiveEnd) - start;
  if (!Number.isFinite(duration) || !Number.isFinite(effectiveEnd) || duration <= 0)
    return { elapsedRatio: timer.expired ? 1 : 0, remainingRatio: timer.expired ? 0 : 1 };
  const remainingRatio = Math.max(0, Math.min(1, (effectiveEnd - now) / duration));
  return { elapsedRatio: 1 - remainingRatio, remainingRatio };
}
