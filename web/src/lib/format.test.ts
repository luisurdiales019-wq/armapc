import { describe, expect, it } from 'vitest';
import { categoryLabel, formatDate, formatUsd, fromCents, joinList, kitFormat, kitNote, plural, specParts, toCents } from './format';
import { ddr5, gpu, kit2x16, single1x32 } from '../test/fixtures';

const plain = (s: string) => s.replace(/\s/g, ' ');

describe('formatUsd', () => {
  it('formats dollars with two decimals in the Ecuadorian locale', () => {
    expect(plain(formatUsd(60))).toContain('60,00');
    expect(formatUsd(60)).toContain('$');
    expect(plain(formatUsd(1234.5))).toContain('1.234,50');
  });
});

describe('cents', () => {
  it('avoids floating point drift', () => {
    expect(toCents(0.1) + toCents(0.2)).toBe(30);
    expect(fromCents(toCents(382) - toCents(377))).toBe(5);
  });
});

describe('formatDate', () => {
  it('formats an ISO date and ignores invalid ones', () => {
    // Shown in Ecuador time (UTC-5): midnight UTC is still Dec 31 there.
    expect(formatDate('2026-01-01T00:00:00.000Z')).toMatch(/31 dic 2025.*19:00/);
    expect(formatDate('no-date')).toBe('');
  });
});

describe('kitFormat', () => {
  it('describes RAM modules and GPU memory', () => {
    // Non-breaking space keeps the figure and its unit together.
    expect(kitFormat(kit2x16)).toBe('2 × 16 GB');
    expect(kitFormat(single1x32)).toBe('1 × 32 GB');
    expect(kitFormat(gpu)).toBe('8 GB de VRAM');
  });
  it('returns null when the module layout is unknown', () => {
    expect(kitFormat({ ...kit2x16, attributes: { ...kit2x16.attributes, moduleCount: null } })).toBeNull();
    expect(kitFormat({ ...kit2x16, attributes: undefined })).toBeNull();
  });
});

describe('kitNote', () => {
  it('explains why one module differs from a two-module kit', () => {
    expect(kitNote(single1x32)).toMatch(/Un solo módulo de 32 GB/);
    expect(kitNote(single1x32)).toMatch(/canal simple/);
    expect(kitNote(kit2x16)).toMatch(/2 módulos de 16 GB/);
    expect(kitNote(kit2x16)).toMatch(/doble canal/);
    expect(kitNote(gpu)).toBeNull();
  });
});

describe('categoryLabel', () => {
  it('translates categories', () => {
    expect(categoryLabel('ram')).toBe('Memoria RAM');
    expect(categoryLabel('motherboard')).toBe('Placa madre');
    expect(categoryLabel('xyz')).toBe('Otra pieza');
  });
});

describe('specParts', () => {
  it('lists generation, speed and latency for RAM', () => {
    expect(specParts(kit2x16)).toEqual(['DDR4', '3200 MT/s', 'CL16']);
    expect(specParts(ddr5)).toEqual(['DDR5', '5600 MT/s', 'CL36']);
  });
  it('lists the chipset for GPUs and nothing when unknown', () => {
    expect(specParts(gpu)).toEqual(['DEMO-GPU']);
    expect(specParts({ ...kit2x16, attributes: {} })).toEqual([]);
  });
});

describe('plural and joinList', () => {
  it('pluralizes counts', () => {
    expect(plural(1, 'pieza', 'piezas')).toBe('1 pieza');
    expect(plural(3, 'pieza', 'piezas')).toBe('3 piezas');
  });
  it('joins lists the Spanish way', () => {
    expect(joinList(['A'])).toBe('A');
    expect(joinList(['A', 'B'])).toBe('A y B');
    expect(joinList(['A', 'B', 'C'])).toBe('A, B y C');
  });
});
