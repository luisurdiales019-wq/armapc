import type { Tone } from '../lib/offers';

export type BadgeTone = Tone | 'sim' | 'best';

// Each tone has its own shape, so status never depends on color alone.
const ICONS: Record<BadgeTone, string> = {
  ok: 'M3 8.5l3 3 7-7',
  bad: 'M4 4l8 8M12 4l-8 8',
  warn: 'M8 3v6M8 12v.5',
  neutral: 'M4 8h8',
  unknown: 'M6 6a2 2 0 1 1 2.5 2c-.4.2-.5.5-.5 1v.5M8 12v.5',
  sim: 'M3 8h2l1.5-3 3 6L11 8h2',
  // A contact pad: the cheapest offer ends on gold.
  best: 'M4 4h8v8H4zM8 1v3M8 12v3',
};

export function Badge({ tone, children }: { tone: BadgeTone; children: string }) {
  return (
    <span className={`badge badge--${tone}`}>
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d={ICONS[tone]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {children}
    </span>
  );
}
