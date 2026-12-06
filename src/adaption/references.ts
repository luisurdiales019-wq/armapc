// Manufacturer part numbers verified against official specification pages.
// A listing that names one model but carries another model's MPN is a contradiction:
// the pair stays "uncertain" and is never sent to remote inference or grouped.
export interface MpnReference { model: string; source: string }

export const MPN_REFERENCES: Record<string, MpnReference> = {
  '100-100001277WOF': { model: 'Ryzen 9 9950X', source: 'https://www.amd.com/en/products/processors/desktops/ryzen/9000-series/amd-ryzen-9-9950x.html' },
  '100-000001277': { model: 'Ryzen 9 9950X', source: 'https://www.amd.com/en/products/processors/desktops/ryzen/9000-series/amd-ryzen-9-9950x.html' },
};

const canonical = (s: string) => s.toUpperCase().replace(/\s+/g, ' ').trim();

/** CPU model named in free text, e.g. "Ryzen 9 7950X3D", "Core i5-12400F". */
export function cpuModel(text: string): string | null {
  const ryzen = text.match(/\bRyzen\s*([3579])\s*(\d{4}[A-Z0-9]*)\b/i);
  if (ryzen) return `Ryzen ${ryzen[1]} ${ryzen[2].toUpperCase()}`;
  const ultra = text.match(/\bCore\s*Ultra\s*([3579])\s*(\d{3}[A-Z]*)\b/i);
  if (ultra) return `Core Ultra ${ultra[1]} ${ultra[2].toUpperCase()}`;
  const core = text.match(/\b(?:Core\s*)?i([3579])[\s-]+(\d{4,5}[A-Z]*)\b/i);
  return core ? `Core i${core[1]}-${core[2].toUpperCase()}` : null;
}

/** CPU family named without a model number, e.g. "Ryzen 5", "Core i5", "Core Ultra 7". */
export function cpuFamily(text: string): string | null {
  const ryzen = text.match(/\bRyzen\s*([3579])\b/i);
  if (ryzen) return `Ryzen ${ryzen[1]}`;
  const ultra = text.match(/\bCore\s*Ultra\s*([3579])\b/i);
  if (ultra) return `Core Ultra ${ultra[1]}`;
  const core = text.match(/\b(?:Core\s*)?i([3579])\b/i);
  return core ? `Core i${core[1]}` : null;
}

export interface ReferenceConflict { mpn: string; announced: string; reference: MpnReference }

/** Conflicts between the model a text announces and the model its MPN belongs to. */
export function referenceConflicts(text: string, mpn?: string | null): ReferenceConflict[] {
  const announced = cpuModel(text);
  if (!announced) return [];
  const mpns = new Set([...(mpn ? [mpn] : []), ...Object.keys(MPN_REFERENCES).filter((m) => canonical(text).includes(m))]);
  const conflicts: ReferenceConflict[] = [];
  for (const m of mpns) {
    const reference = MPN_REFERENCES[canonical(m)];
    if (reference && canonical(reference.model) !== canonical(announced)) conflicts.push({ mpn: canonical(m), announced, reference });
  }
  return conflicts;
}

export const describeConflict = (c: ReferenceConflict) =>
  `El MPN ${c.mpn} corresponde a ${c.reference.model}, pero la ficha anuncia ${c.announced}.`;
