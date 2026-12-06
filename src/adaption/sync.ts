import { createHash } from 'node:crypto';
import type { AdaptionClient } from './client.js';
import { buildRows, canonicalJson, removeTemp, writeCopy, type Manifest } from './dataset.js';

export class AmbiguousDatasetError extends Error {
  constructor(public name_: string, public ids: string[]) {
    super(`Hay ${ids.length} datasets llamados "${name_}": ${ids.join(', ')}. Elige uno y guárdalo en ADAPTION_DATASET_ID.`);
    this.name = 'AmbiguousDatasetError';
  }
}

const MAX_PAGES = 50;

/** Exact-name lookup across every page of the dataset list. */
export async function resolveDatasetId(client: AdaptionClient, name: string): Promise<string> {
  const ids: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await client.listDatasets({ q: name, cursor });
    ids.push(...result.datasets.filter((d) => d.name === name).map((d) => d.dataset_id));
    if (!result.next_cursor) break;
    cursor = result.next_cursor;
    if (page === MAX_PAGES - 1) throw new Error(`El listado de datasets superó ${MAX_PAGES} páginas sin terminar.`);
  }
  if (!ids.length) throw new Error(`No hay ningún dataset llamado "${name}" en la cuenta.`);
  if (ids.length > 1) throw new AmbiguousDatasetError(name, ids);
  return ids[0];
}

/** Checks that the configured model is a hosted model or an active stack the key can call. */
export async function verifyModel(client: AdaptionClient, model: string): Promise<{ verified: boolean | null; note: string }> {
  try {
    if (/^stack[/:]/.test(model)) {
      const wanted = model.replace(/^stack:/, 'stack/');
      let after: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const stacks = await client.listStacks(after);
        const found = stacks.data.find((s) => s.model_id === wanted);
        if (found) return found.status === 'active' ? { verified: true, note: `Stack ${wanted} activo.` } : { verified: false, note: `El stack ${wanted} existe pero su estado es ${found.status}.` };
        if (!stacks.has_more || !stacks.last_id) break;
        after = stacks.last_id;
      }
      return { verified: false, note: `No hay ningún stack con model_id ${wanted} en la cuenta.` };
    }
    const models = await client.listModels();
    return models.data.some((m) => m.id === model)
      ? { verified: true, note: `Modelo ${model} disponible para la clave.` }
      : { verified: false, note: `El modelo ${model} no aparece en GET /api/v1/models.` };
  } catch (error) {
    return { verified: null, note: `No se pudo verificar el modelo: ${(error as Error).message}` };
  }
}

export function parseJsonl(text: string): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    let value: unknown;
    try { value = JSON.parse(line); } catch { throw new Error(`La descarga no es un JSONL válido: la línea ${i + 1} no es JSON.`); }
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`La descarga no es un JSONL válido: la línea ${i + 1} no es un objeto.`);
    rows.push(value as Record<string, unknown>);
  });
  if (!rows.length) throw new Error('La descarga JSONL no tiene filas.');
  return rows;
}

export interface SyncOptions { client: AdaptionClient; datasetId?: string; datasetName: string; dataDir: string; model?: string | null; now?: () => Date }
export interface SyncReport extends Manifest { warnings: string[] }

/** Downloads, validates and audits the dataset, then replaces the local copy only if all of that succeeded. */
export async function syncDataset({ client, datasetId, datasetName, dataDir, model, now = () => new Date() }: SyncOptions): Promise<SyncReport> {
  const id = datasetId || (await resolveDatasetId(client, datasetName));
  const warnings: string[] = [];
  const meta = await client.getDataset(id);
  if (meta.name !== datasetName) warnings.push(`El dataset ${id} se llama "${meta.name}", no "${datasetName}".`);
  if (meta.status !== 'succeeded') warnings.push(`Estado del dataset: ${meta.status}. Si es "failed", la descarga solo trae las filas procesadas.`);
  const rowsRead = parseJsonl(await client.downloadDataset(id));
  const rows = buildRows(rowsRead, meta.configured_column_mapping);
  if (meta.row_count != null && meta.row_count !== rowsRead.length) warnings.push(`Los metadatos indican ${meta.row_count} filas y la descarga trae ${rowsRead.length}.`);
  const modelCheck = model ? await verifyModel(client, model) : { verified: null, note: 'ADAPTION_MODEL no está configurado.' };
  const manifest: Manifest = {
    datasetId: id,
    name: meta.name,
    kind: meta.kind ?? null,
    status: meta.status,
    metadataRowCount: meta.row_count ?? null,
    rowsRead: rowsRead.length,
    rows: rows.length,
    corrected: rows.filter((r) => r.status === 'corrected').length,
    pending: rows.filter((r) => r.status === 'pending').length,
    evaluationRows: rows.filter((r) => r.evaluation).length,
    contentHash: createHash('sha256').update(rows.map((r) => canonicalJson(r)).join('\n')).digest('hex'),
    syncedAt: now().toISOString(),
    model: { id: model ?? null, ...modelCheck },
  };
  try {
    await writeCopy(dataDir, id, rows, manifest);
  } catch (error) {
    await removeTemp(dataDir, id);
    throw error;
  }
  return { ...manifest, warnings };
}
