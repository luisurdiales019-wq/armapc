import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MatchLabel } from '../matching.js';
import { describeConflict, referenceConflicts } from './references.js';

// A dataset row is a labelled pair of listings. Rows keep their original content and label;
// the audit adds an effective label, a status and, for corrections, the reason and source.

export type AuditStatus = 'ok' | 'corrected' | 'pending';
export interface AuditResult {
  rowId: string;
  originalLabel: MatchLabel | null;
  /** Label used for few-shot examples; null while pending. */
  label: MatchLabel | null;
  status: AuditStatus;
  reason: string | null;
  source: string | null;
}
export interface StoredRow extends AuditResult {
  prompt: string;
  completion: string;
  category: string;
  /** Held out for evaluation: never sent as an inference example. */
  evaluation: boolean;
  original: Record<string, unknown>;
}
export interface ColumnMapping { prompt?: string | null; completion?: string | null }

const LABELS: MatchLabel[] = ['same', 'different', 'uncertain'];

/** Stable JSON: same content, same bytes, whatever the key order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const asText = (v: unknown) => (v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v));

/** Invented datasets use enhanced_prompt/enhanced_completion; others follow the configured mapping. */
export function rowText(row: Record<string, unknown>, mapping?: ColumnMapping | null) {
  const pick = (...keys: (string | null | undefined)[]) => {
    for (const k of keys) if (k && row[k] !== undefined && row[k] !== null) return asText(row[k]);
    return '';
  };
  return {
    prompt: pick('enhanced_prompt', mapping?.prompt, 'prompt', 'input', 'question'),
    completion: pick('enhanced_completion', mapping?.completion, 'completion', 'output', 'answer', 'response'),
  };
}

export function parseLabel(completion: string): MatchLabel | null {
  // Completions often wrap the JSON in ```json fences: read the object, not words in the reason.
  const json = completion.replace(/```(?:json)?/gi, '').match(/\{[\s\S]*\}/)?.[0];
  try {
    const parsed = JSON.parse(json ?? completion) as { label?: unknown };
    if (typeof parsed?.label === 'string' && LABELS.includes(parsed.label as MatchLabel)) return parsed.label as MatchLabel;
  } catch { /* plain text completion */ }
  const match = completion.match(/\b(same|different|uncertain)\b/i);
  return match ? (match[1].toLowerCase() as MatchLabel) : null;
}

export function categoryOf(text: string): string {
  if (/\b(ryzen|core\s*i[3579]|procesador|cpu|xeon|threadripper)\b/i.test(text)) return 'cpu';
  if (/\b(rtx|gtx|radeon|rx\s?\d{3,4}|gpu|gr[aá]fica|vram)\b/i.test(text)) return 'gpu';
  if (/\b(ddr[345]|ram|memoria|dimm)\b/i.test(text)) return 'ram';
  return 'unknown';
}

const MPN_EVIDENCE = /\b(?:MPN|P\/N|part\s*number|n[uú]mero\s+de\s+parte)\s*[:#]?\s*[A-Z0-9][A-Z0-9/\-.]{4,}|\b[A-Z0-9]{2,}[-/][A-Z0-9/-]{3,}\b/i;

export function auditRow(row: Record<string, unknown>, mapping?: ColumnMapping | null): AuditResult {
  const rowId = sha(canonicalJson(row)).slice(0, 24);
  const { prompt, completion } = rowText(row, mapping);
  const originalLabel = parseLabel(completion);
  const base = { rowId, originalLabel };
  if (!originalLabel) return { ...base, label: null, status: 'pending', reason: 'Sin etiqueta reconocible (same, different o uncertain).', source: null };
  const conflicts = referenceConflicts(prompt);
  if (conflicts.length) {
    if (originalLabel === 'uncertain') return { ...base, label: 'uncertain', status: 'ok', reason: null, source: null };
    return { ...base, label: 'uncertain', status: 'corrected', reason: `${describeConflict(conflicts[0])} Queda incierto hasta aclarar el conflicto.`, source: conflicts[0].reference.source };
  }
  if (originalLabel === 'same' && !MPN_EVIDENCE.test(prompt)) {
    return { ...base, label: null, status: 'pending', reason: 'Sin MPN ni identificador del fabricante que respalde "same".', source: null };
  }
  return { ...base, label: originalLabel, status: 'ok', reason: null, source: null };
}

/** Deterministic 1-in-5 hold-out, so evaluation rows never become prompt examples. */
export const isEvaluationRow = (rowId: string) => parseInt(rowId.slice(0, 8), 16) % 5 === 0;

export function buildRows(rows: Record<string, unknown>[], mapping?: ColumnMapping | null): StoredRow[] {
  const seen = new Set<string>();
  const out: StoredRow[] = [];
  for (const original of rows) {
    const audit = auditRow(original, mapping);
    if (seen.has(audit.rowId)) continue;
    seen.add(audit.rowId);
    const { prompt, completion } = rowText(original, mapping);
    out.push({ ...audit, prompt, completion, category: categoryOf(prompt), evaluation: isEvaluationRow(audit.rowId), original });
  }
  return out;
}

export interface Manifest {
  datasetId: string;
  name: string;
  kind: string | null;
  status: string;
  metadataRowCount: number | null;
  rowsRead: number;
  rows: number;
  corrected: number;
  pending: number;
  evaluationRows: number;
  contentHash: string;
  syncedAt: string;
  model: { id: string | null; verified: boolean | null; note: string | null };
}

/** Writes the new copy next to the old one, then swaps it in: a failure never leaves a half copy. */
export async function writeCopy(dataDir: string, datasetId: string, rows: StoredRow[], manifest: Manifest) {
  const dir = join(dataDir, datasetId);
  await mkdir(dir, { recursive: true });
  const files = { 'rows.jsonl': rows.map((r) => canonicalJson(r)).join('\n') + '\n', 'manifest.json': JSON.stringify(manifest, null, 2) + '\n' };
  for (const [name, content] of Object.entries(files)) await writeFile(join(dir, `${name}.tmp`), content, 'utf8');
  // Rows first, manifest last: the manifest only ever describes a complete rows file.
  for (const name of Object.keys(files)) await rename(join(dir, `${name}.tmp`), join(dir, name));
}

export async function readManifest(dataDir: string, datasetId: string): Promise<Manifest | null> {
  try { return JSON.parse(await readFile(join(dataDir, datasetId, 'manifest.json'), 'utf8')) as Manifest; } catch { return null; }
}

/** `answer` is the reviewed completion: the original one, or the audited correction. */
export interface Example { rowId: string; prompt: string; answer: string; label: MatchLabel; category: string; status: AuditStatus; evaluation: boolean }

let cached: { key: string; examples: Example[] } | null = null;

/** Reviewed, non-evaluation rows of the local copy, reloaded only when the copy changes. */
export async function loadExamples(dataDir: string, datasetId: string): Promise<Example[]> {
  const file = join(dataDir, datasetId, 'rows.jsonl');
  let key: string;
  try { const s = await stat(file); key = `${file}:${s.mtimeMs}:${s.size}`; } catch { return []; }
  if (cached?.key === key) return cached.examples;
  const examples = (await readFile(file, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line) as StoredRow)
    .filter((r) => r.status !== 'pending' && !r.evaluation && r.label)
    .map((r) => ({
      rowId: r.rowId,
      prompt: r.prompt,
      answer: r.status === 'corrected' ? JSON.stringify({ label: r.label, reason: r.reason }) : r.completion,
      label: r.label!,
      category: r.category,
      status: r.status,
      evaluation: r.evaluation,
    }));
  cached = { key, examples };
  return examples;
}

export const removeTemp = (dataDir: string, datasetId: string) =>
  Promise.all(['rows.jsonl', 'manifest.json'].map((n) => rm(join(dataDir, datasetId, `${n}.tmp`), { force: true })));
