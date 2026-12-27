export function easeOutQuart(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return 1 - Math.pow(1 - t, 4);
}

export function interpolateCounterValue(from: number, to: number, progress: number): number {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  if (progress <= 0) return Math.round(from);
  if (progress >= 1) return Math.round(to);
  return Math.round(from + (to - from) * easeOutQuart(progress));
}
