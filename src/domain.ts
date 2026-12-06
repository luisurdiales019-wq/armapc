export type Category = 'ram' | 'gpu' | 'cpu' | 'pc' | 'unknown';
export type Attributes = {
  memoryType: string | null; capacityGb: number | null; moduleCount: number | null;
  moduleGb: number | null; speedMts: number | null; latency: number | null;
  formFactor: string | null; ecc: boolean | null; buffered: boolean | null;
  voltage: number | null; color: string | null; rgb: boolean | null;
  chipset: string | null; vramGb: number | null;
  /** CPU sold with its cooler (box) or without it (tray/OEM); null when the title does not say. */
  cooler: boolean | null;
};
export const emptyAttributes = (): Attributes => ({ memoryType:null, capacityGb:null, moduleCount:null, moduleGb:null, speedMts:null, latency:null, formFactor:null, ecc:null, buffered:null, voltage:null, color:null, rgb:null, chipset:null, vramGb:null, cooler:null });
export interface Listing {
  id: string; store: string; name: string; category: Category; manufacturer: string | null; mpn: string | null;
  attributes: Attributes; priceCents: number | null; inStock: boolean | null; checkedAt: string; url: string;
  source: string; simulated: boolean;
  /** Product photo published by the store (http/https only). */
  imageUrl?: string | null;
}
export interface Intent { category: Category; capacityGb: number | null; memoryType: string | null; moduleCount: number | null; city: string; maxPriceUsd: number | null; unsupportedConstraints: string[];
  /** CPU model («Ryzen 5 8500G») or GPU chipset («RTX 5060 TI») named in the query; results must match it. */
  model: string | null;
  /** CPU family named without a model number («Ryzen 5», «Core i5»): results must belong to it. */
  family: string | null; }
export interface OwnedPart { category: string; description: string; }
export interface Group { id: string; listings: Listing[]; via?: 'rules' | 'cache' | 'remote' | 'fallback'; requestId?: string | null; }
export interface StoreAdapter {
  id: string;
  catalog(): Promise<Listing[]>;
  // One quote for the whole order, never sum standalone product quotes.
  shippingCents(city: string, listings: Listing[]): Promise<number | null>;
}
export class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
export const usd = (cents: number | null) => cents === null ? null : cents / 100;
