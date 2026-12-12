// How long a stoppage that is being stopped now is booked for. It runs from its start to now, but a stoppage left open past the end of the
// day's shift (forgotten overnight) is only booked up to the shift end, and never more than 1440 minutes or less than one.

export const MAX_STOPPAGE_MINUTES = 1440;

/** shiftEndMs is the moment the day's shift ended, or null when there is no working shift to read. Returns the moment to book as the end, and the minutes. */
export function stoppageEnd(startMs: number, nowMs: number, shiftEndMs: number | null): { endMs: number; minutes: number } {
  let endMs = nowMs;
  if (shiftEndMs !== null && shiftEndMs > startMs && shiftEndMs < nowMs) endMs = shiftEndMs;
  endMs = Math.max(endMs, startMs);
  const minutes = Math.min(MAX_STOPPAGE_MINUTES, Math.max(1, Math.round((endMs - startMs) / 60000)));
  return { endMs, minutes };
}
