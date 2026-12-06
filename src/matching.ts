import { createHash } from 'node:crypto';
import { type Listing, type Group, type Attributes, normalize } from './domain.js';
import { cpuModel, describeConflict, referenceConflicts } from './adaption/references.js';
export type MatchLabel = 'same' | 'different' | 'uncertain';
export type DecisionSource = 'rules' | 'cache' | 'remote' | 'fallback';
export interface MatchDecision { listingIds: [string, string]; label: MatchLabel; source: DecisionSource; reason: string; requestId: string | null }
/** Settles pairs the rules leave open (remote inference, cache or fallback) and records every decision. */
export interface PairResolver { resolve(a: Listing, b: Listing): Promise<MatchDecision>; record(decision: MatchDecision): void }

const ramKeys: (keyof Attributes)[] = ['memoryType','capacityGb','moduleCount','moduleGb','speedMts','latency','formFactor','ecc','buffered','voltage','color','rgb'];
export function matchProducts(a: Listing, b: Listing): { label: MatchLabel; reasons: string[]; unknownAttributes: string[]; contradiction?: boolean } {
  // A listing whose MPN belongs to another model cannot be identified until the conflict is cleared.
  const contradictions = [...referenceConflicts(a.name, a.mpn), ...(a === b ? [] : referenceConflicts(b.name, b.mpn))];
  if (contradictions.length) return { label: 'uncertain', reasons: [...new Set(contradictions.map(describeConflict))], unknownAttributes: [], contradiction: true };
  const conflicts: string[] = [], unknown: string[] = [];
  if (a.category !== b.category) conflicts.push('category');
  for (const key of ['manufacturer','mpn'] as const) {
    if (!a[key] || !b[key]) unknown.push(key);
    else if (normalize(a[key]) !== normalize(b[key])) conflicts.push(key);
  }
  const keys = a.category === 'ram' ? ramKeys : a.category === 'gpu' ? ['chipset','vramGb','color'] as const : a.category === 'cpu' ? ['cooler'] as const : [];
  if (!keys.length) unknown.push('categorySpecifications');
  const models = a.category === 'cpu' && b.category === 'cpu' ? [cpuModel(a.name), cpuModel(b.name)] : null;
  if (models) {
    if (!models[0] || !models[1]) unknown.push('model');
    else if (models[0] !== models[1]) conflicts.push('model');
  }
  for (const key of keys) {
    if (a.attributes[key] === null || b.attributes[key] === null) unknown.push(key);
    else if (a.attributes[key] !== b.attributes[key]) conflicts.push(key);
  }
  // Same manufacturer and MPN, with no known attribute in conflict, identifies the product even when
  // titles leave variant attributes (ECC, voltage, color…) unknown.
  if (!conflicts.length && unknown.length && !unknown.includes('manufacturer') && !unknown.includes('mpn'))
    return { label: 'same', reasons: ['Fabricante y MPN coinciden; sin conflicto en los atributos conocidos.'], unknownAttributes: unknown };
  // A retail CPU is identified by its model (Ryzen 7 8700F, Core i5-14400) without an MPN, but a known
  // difference such as box versus tray still keeps the offers apart.
  if (models && !conflicts.length && !unknown.includes('manufacturer') && !unknown.includes('model'))
    return { label: 'same', reasons: ['Fabricante y modelo de procesador coinciden; sin conflicto en los atributos conocidos.'], unknownAttributes: unknown };
  return { label: conflicts.length ? 'different' : unknown.length ? 'uncertain' : 'same', reasons: conflicts.length ? conflicts.map(k => `Diferencia en ${k}`) : unknown.length ? ['Faltan atributos para confirmar equivalencia'] : ['Fabricante, MPN y atributos de variante coinciden'], unknownAttributes: unknown };
}

const known = <T>(x: T | null | undefined): x is T => x !== null && x !== undefined;
const equalKnown = <T>(x: T | null | undefined, y: T | null | undefined) => known(x) && known(y) && x === y;

/** Same category and same base size: the pairs whose rule decisions are worth recording. */
function sameFamily(a: Listing, b: Listing) {
  if (a.category !== b.category) return false;
  if (a.category === 'ram') return !known(a.attributes.capacityGb) || !known(b.attributes.capacityGb) || a.attributes.capacityGb === b.attributes.capacityGb;
  if (a.category === 'gpu') return !known(a.attributes.vramGb) || !known(b.attributes.vramGb) || a.attributes.vramGb === b.attributes.vramGb;
  return true;
}

/** Plausible pair the rules cannot settle: same category and model, no known conflict or contradiction. */
export function isCandidatePair(a: Listing, b: Listing) {
  const rules = matchProducts(a, b);
  if (rules.label !== 'uncertain' || rules.contradiction || a.category !== b.category) return false;
  if (a.category === 'ram') return equalKnown(a.attributes.memoryType, b.attributes.memoryType) && equalKnown(a.attributes.capacityGb, b.attributes.capacityGb);
  if (a.category === 'gpu') return equalKnown(a.attributes.chipset, b.attributes.chipset) && equalKnown(a.attributes.vramGb, b.attributes.vramGb);
  if (a.category === 'cpu') return equalKnown(cpuModel(a.name), cpuModel(b.name));
  return false;
}

function ruleGroupId(listings: Listing[]) {
  const first = listings[0];
  const confirmed = matchProducts(first, first).label === 'same';
  // Fully described groups keep their historical identity (demo ids are captured in web fixtures);
  // groups confirmed by MPN alone use only manufacturer, MPN and category, so store order does not matter.
  const complete = listings.every(l => matchProducts(l, l).unknownAttributes.length === 0);
  // `cooler` came after the demo ids were captured: left out while unknown, so those ids stay the same.
  const { cooler, ...older } = first.attributes;
  const identity = !confirmed ? first.id
    : complete ? JSON.stringify([normalize(first.manufacturer!), normalize(first.mpn!), first.category, cooler === null ? older : first.attributes])
    : first.mpn ? JSON.stringify(['mpn', normalize(first.manufacturer!), normalize(first.mpn), first.category])
    : JSON.stringify(['cpu-model', normalize(first.manufacturer!), cpuModel(first.name)]);
  return `product-${createHash('sha256').update(identity).digest('hex').slice(0,20)}`;
}

/** Groups kept apart (e.g. same MPN but different capacity) must never share an id: compare would price the wrong one. */
function uniqueIds(groups: Group[]): Group[] {
  const count = new Map<string, number>();
  for (const g of groups) count.set(g.id, (count.get(g.id) ?? 0) + 1);
  return groups.map(g => count.get(g.id)! > 1
    ? { ...g, id: `product-${createHash('sha256').update(`collision:${g.listings.map(l => l.id).sort().join('|')}`).digest('hex').slice(0,20)}` }
    : g);
}

export function groupProducts(listings: Listing[]): Group[] {
  const groups: Listing[][] = [];
  for (const listing of [...listings].sort((a,b)=>a.id.localeCompare(b.id))) {
    const group = groups.find(g => g.every(other => matchProducts(listing, other).label === 'same'));
    if (group) group.push(listing); else groups.push([listing]);
  }
  return uniqueIds(groups.map(listings => ({ id: ruleGroupId(listings), listings, via: 'rules' as const, requestId: null })));
}

/**
 * Like groupProducts, but a plausible pair the rules leave "uncertain" is settled by the resolver.
 * Offers join a group only if every pair inside it is "same" (by rules or by the resolver).
 */
export async function groupWithResolver(listings: Listing[], resolver: PairResolver): Promise<Group[]> {
  const groups: { listings: Listing[]; via: DecisionSource; requestId: string | null }[] = [];
  for (const listing of [...listings].sort((a,b)=>a.id.localeCompare(b.id))) {
    let placed = false;
    for (const group of groups) {
      let joins = true, via: DecisionSource = group.via, requestId = group.requestId;
      for (const other of group.listings) {
        const rules = matchProducts(listing, other);
        if (rules.label === 'same') continue;
        if (!isCandidatePair(listing, other)) {
          if (sameFamily(listing, other)) resolver.record({ listingIds: [other.id, listing.id], label: rules.label, source: 'rules', reason: rules.reasons.join(' '), requestId: null });
          joins = false;
          break;
        }
        const decision = await resolver.resolve(other, listing);
        if (decision.label !== 'same') { joins = false; break; }
        if (via === 'rules' || decision.source === 'remote') { via = decision.source; requestId = decision.requestId; }
      }
      if (joins) { group.listings.push(listing); group.via = via; group.requestId = requestId; placed = true; break; }
    }
    if (!placed) groups.push({ listings: [listing], via: 'rules', requestId: null });
  }
  return uniqueIds(groups.map(g => ({
    id: g.via === 'rules' ? ruleGroupId(g.listings) : `product-${createHash('sha256').update(`inferred:${g.listings.map(l => l.id).sort().join('|')}`).digest('hex').slice(0,20)}`,
    listings: g.listings,
    via: g.via,
    requestId: g.requestId,
  })));
}
