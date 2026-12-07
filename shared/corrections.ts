const correctionWindowMs = 30 * 86_400_000;

export function isOutsideCorrectionWindow(recordedAt: string | Date, now = Date.now()) {
  return new Date(recordedAt).valueOf() < now - correctionWindowMs;
}
