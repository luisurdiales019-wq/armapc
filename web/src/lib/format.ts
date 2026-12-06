import type { Product } from '../types';

const usdFormatter = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });
const dateFormatter = new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Guayaquil' });

/** Non-breaking space: keeps a figure and its unit on the same line. */
const NBSP = ' ';

export const formatUsd = (value: number): string => usdFormatter.format(value);
export const toCents = (value: number): number => Math.round(value * 100);
export const fromCents = (cents: number): number => cents / 100;

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : dateFormatter.format(date);
}

export function kitFormat(product: Product): string | null {
  const a = product.attributes;
  if (!a) return null;
  if (product.category === 'ram') return a.moduleCount && a.moduleGb ? `${a.moduleCount} × ${a.moduleGb}${NBSP}GB` : null;
  if (product.category === 'gpu') return a.vramGb ? `${a.vramGb}${NBSP}GB de VRAM` : null;
  return null;
}

export function kitNote(product: Product): string | null {
  const a = product.attributes;
  if (product.category !== 'ram' || !a?.moduleCount || !a.moduleGb) return null;
  if (a.moduleCount === 1) {
    return `Un solo módulo de ${a.moduleGb}${NBSP}GB: ocupa una ranura y deja otras libres para ampliar; por sí solo funciona en canal simple.`;
  }
  return `Kit de ${a.moduleCount} módulos de ${a.moduleGb}${NBSP}GB: ocupa ${a.moduleCount} ranuras y aprovecha el doble canal si la placa lo admite.`;
}

const CATEGORY_LABELS: Record<string, string> = {
  ram: 'Memoria RAM',
  gpu: 'Tarjeta gráfica',
  cpu: 'Procesador',
  motherboard: 'Placa madre',
  pc: 'PC completa',
  psu: 'Fuente de poder',
  storage: 'Almacenamiento',
  case: 'Case',
};

export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** «A», «A y B», «A, B y C». */
export const joinList = (items: string[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items.at(-1)}`;

export const categoryLabel = (category: string): string => CATEGORY_LABELS[category] ?? 'Otra pieza';

/** Key specs shown as chips on the card: generation, speed and latency for RAM, chipset for GPUs. */
export function specParts(product: Product): string[] {
  const a = product.attributes ?? {};
  if (product.category !== 'ram' && product.category !== 'gpu') return [];
  const parts = product.category === 'gpu'
    ? [a.chipset]
    : [a.memoryType, a.speedMts ? `${a.speedMts} MT/s` : null, a.latency ? `CL${a.latency}` : null];
  return parts.filter((p): p is string => Boolean(p));
}

