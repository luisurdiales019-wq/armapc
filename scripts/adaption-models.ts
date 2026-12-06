// Lists the models and inference stacks the configured key can use, to choose ADAPTION_MODEL.
// Usage: npm run adaption:models
import 'dotenv/config';
import { createClient, readSettings } from '../src/adaption/config.js';

const client = createClient(readSettings());
if (!client) {
  console.error('Falta ADAPTION_API_KEY en .env. Guárdala primero; ver docs/adaptionlabs.md.');
  process.exit(1);
}

try {
  const models = await client.listModels();
  console.log('Modelos (usa el id tal cual en ADAPTION_MODEL):');
  for (const m of models.data) {
    const extra = [m.display_name, m.shutdown_date ? `se retira ${m.shutdown_date}` : null].filter(Boolean).join(', ');
    console.log(`  ${m.id}${extra ? `  (${extra})` : ''}`);
  }
  const stacks = [];
  let after: string | undefined;
  for (let page = 0; page < 50; page++) {
    const result = await client.listStacks(after);
    stacks.push(...result.data);
    if (!result.has_more || !result.last_id) break;
    after = result.last_id;
  }
  console.log(stacks.length ? '\nStacks de inferencia (usa model_id; solo los "active" aceptan solicitudes):' : '\nNo tienes stacks de inferencia.');
  for (const s of stacks) console.log(`  ${s.model_id}  estado ${s.status}${s.model ? `, modelo ${s.model}` : ''}`);
} catch (error) {
  console.error(`No se pudo listar: ${(error as Error).message}`);
  process.exit(1);
}
