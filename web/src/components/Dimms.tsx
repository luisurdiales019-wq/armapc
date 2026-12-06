// The kit drawn as memory modules: one bar per stick, gold contacts at the base.
export function Dimms({ count }: { count: number }) {
  const shown = Math.min(Math.max(count, 1), 4);
  return (
    <span className="dimms" aria-hidden="true">
      {Array.from({ length: shown }, (_, i) => (
        <svg key={i} className="dimm" viewBox="0 0 18 64">
          <rect className="dimm__body" x="0" y="0" width="18" height="56" rx="2" />
          {[6, 19, 32, 45].map((y) => <rect key={y} className="dimm__chip" x="4" y={y} width="10" height="8" rx="1" />)}
          {[1, 5, 9, 13].map((x) => <rect key={x} className="dimm__contact" x={x} y="57" width="3" height="7" />)}
        </svg>
      ))}
    </span>
  );
}
