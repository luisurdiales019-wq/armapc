// Contract shapes for the Codex API (docs/FRONTEND.md). Fields marked optional are
// additive extensions of the backend, not part of the original agreement.

export type Compatibility = 'compatible' | 'incompatible' | 'unknown';
export type ResponseMode = 'demo' | 'live';

export interface Offer {
  id: string;
  store: string;
  priceUsd: number | null;
  /** Individual quote for this offer alone; never sum these for a cart. */
  shippingUsd: number | null;
  inStock: boolean | null;
  checkedAt: string;
  url: string | null;
  simulated?: boolean;
  source?: string;
  /** Product photo published by the store; shown only for real (non-simulated) offers. */
  imageUrl?: string | null;
}

export interface Attributes {
  memoryType?: string | null;
  capacityGb?: number | null;
  moduleCount?: number | null;
  moduleGb?: number | null;
  speedMts?: number | null;
  latency?: number | null;
  formFactor?: string | null;
  chipset?: string | null;
  vramGb?: number | null;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  mpn: string | null;
  compatibility: Compatibility;
  reason: string;
  offers: Offer[];
  manufacturer?: string | null;
  attributes?: Attributes;
  compatibilityDetails?: { checked: string[]; pending: string[] };
  /** How the backend decided these offers are one product: local rules, or AdaptionLabs (remote or cached). */
  matching?: { label: 'same' | 'different' | 'uncertain'; source: 'rules' | 'cache' | 'remote' | 'fallback'; reasons: string[]; requestId: string | null };
}

export interface OwnedPart {
  category: string;
  description: string;
}

export interface SearchRequest {
  query: string;
  city: string;
  ownedParts: OwnedPart[];
}

export interface SearchResponse {
  mode: ResponseMode;
  products: Product[];
  warnings: string[];
}

export interface CompareOption {
  offerIds: string[];
  subtotalUsd: number | null;
  shippingUsd: number | null;
  totalUsd: number | null;
  shippingComplete: boolean;
  stockComplete?: boolean;
  pendingReasons?: string[];
}

export interface CompareRequest {
  productIds: string[];
  city: string;
}

export interface CompareResponse {
  mode: ResponseMode;
  options: CompareOption[];
  /** Backend extension: options with unknown shipping, stock or price. */
  pendingOptions: CompareOption[];
  warnings: string[];
  pricingScope?: string;
}
