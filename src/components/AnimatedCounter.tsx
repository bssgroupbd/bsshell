import { useEffect, useRef, useState } from 'react';
import { interpolateCounterValue } from '../utils/animation';

interface AnimatedCounterProps {
  value: number;
  durationMs?: number;
  className?: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AnimatedCounter({ value, durationMs = 650, className = '' }: AnimatedCounterProps) {
  const target = Number.isFinite(value) ? Math.round(value) : 0;
  const [display, setDisplay] = useState<number>(() => (prefersReducedMotion() ? target : 0));
  const currentRef = useRef<number>(prefersReducedMotion() ? target : 0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    const from = currentRef.current;
    if (from === target) return;

    const span = Math.abs(target - from);
    // Keep tiny deltas snappy so counts like 0 -> 2 feel crisp instead of sluggish.
    const effectiveDuration = Math.max(260, Math.min(durationMs, span <= 5 ? 380 : durationMs));

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / effectiveDuration);
      const next = interpolateCounterValue(from, target, progress);
      if (next !== currentRef.current) {
        currentRef.current = next;
        setDisplay(next);
      }
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        currentRef.current = target;
        setDisplay(target);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return (
    <span className={`tabular-nums ${className}`} data-target={target}>
      <span className="sr-only">{target}</span>
      <span aria-hidden="true">{display}</span>
    </span>
  );
}
