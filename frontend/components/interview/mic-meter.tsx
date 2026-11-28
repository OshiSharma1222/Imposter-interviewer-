'use client';

import { useEffect, useRef } from 'react';

// Per-bar weights so the meter looks like a voice shape rather than a flat block.
const WEIGHTS = [0.35, 0.55, 0.75, 0.9, 1, 0.85, 0.7, 0.95, 0.8, 0.6, 0.75, 0.5, 0.35];

/** Bars that follow the real microphone volume. */
export default function MicMeter({ getLevel, active }: { getLevel: () => number; active: boolean }) {
  const bars = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let smooth = 0;
    const tick = () => {
      const lvl = Math.min(1, getLevel() * 9); // speech RMS ~0.03-0.15
      smooth = smooth * 0.6 + lvl * 0.4;
      const t = performance.now() / 120;
      bars.current.forEach((el, i) => {
        if (!el) return;
        const wobble = 0.75 + 0.25 * Math.sin(t + i * 1.7);
        const h = 3 + smooth * WEIGHTS[i] * wobble * 21;
        el.style.height = `${h}px`;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, getLevel]);

  return (
    <div className="flex items-end justify-center gap-[3px] h-6" aria-hidden="true">
      {WEIGHTS.map((_, i) => (
        <div
          key={i}
          ref={(el) => { bars.current[i] = el; }}
          className="w-[3px] rounded-sm bg-[#F0EDE8]/80 transition-[height] duration-75"
          style={{ height: '3px' }}
        />
      ))}
    </div>
  );
}
