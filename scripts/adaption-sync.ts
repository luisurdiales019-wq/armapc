// Syncs the AdaptionLabs dataset into data/adaption/<dataset_id>/ (separate from buyer searches).
// Usage: npm run adaption:sync   (reads ADAPTION_* from .env or the environment)
import 'dotenv/config';
import { join } from 'node:path';
import { createClient, readSettings } from '../src/adaption/config.js';
import { AmbiguousDatasetError, syncDataset } from '../src/adaption/sync.js';

const settings = readSettings();
const client = createClient(settings);
if (!client) {
  console.error('Falta ADAPTION_API_KEY. Configúrala en .env (desarrollo) o en los secretos del despliegue; ver docs/adaptionlabs.md.');
  process.exit(1);
}

try {
  const report = await syncDataset({
    client,
    datasetId: settings.ADAPTION_DATASET_ID,
    datasetName: settings.ADAPTION_DATASET_NAME,
    dataDir: settings.ADAPTION_DATA_DIR,
    model: settings.ADAPTION_MODEL || null,
  });
  const ecuador = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'America/Guayaquil' }).format(new Date(report.syncedAt));
  console.log([
    `Dataset: ${report.name} (${report.datasetId}), tipo ${report.kind ?? 'desconocido'}, estado ${report.status}`,
    `Filas leídas: ${report.rowsRead}${report.metadataRowCount != null ? ` (metadatos: ${report.metadataRowCount})` : ''}`,
    `Filas guardadas sin duplicados: ${report.rows}`,
    `Corregidas: ${report.corrected}. Pendientes: ${report.pending}. Reservadas para evaluación: ${report.evaluationRows}`,
    `Modelo: ${report.model.id ?? 'sin configurar'}: ${report.model.note}`,
    `Última sincronización correcta: ${report.syncedAt} (${ecuador}, hora de Ecuador)`,
    `Copia local: ${join(settings.ADAPTION_DATA_DIR, report.datasetId)}`,
    ...report.warnings.map((w) => `Aviso: ${w}`),
  ].join('\n'));
} catch (error) {
  if (error instanceof AmbiguousDatasetError) {
    console.error(error.message);
    process.exit(2);
  }
  console.error(`La sincronización falló; se conserva la última copia válida. ${(error as Error).message}`);
  process.exit(1);
}
