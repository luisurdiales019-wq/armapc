import { z } from 'zod';
import { type Intent, normalize } from './domain.js';
import { cpuFamily, cpuModel } from './adaption/references.js';
import { titleAttributes } from './adapters/titles.js';
/** GPU chipset as «RTX 5060 TI», whether written «rtx5060ti» or «RTX 5060 Ti». */
export const gpuChipset = (text: string) => titleAttributes(text, 'gpu').chipset?.replace(/^(RTX|GTX|RX)\s*/, '$1 ').replace(/\s+/g, ' ') ?? null;
const intentSchema = z.object({ category: z.enum(['ram','gpu','cpu','pc','unknown']), capacityGb: z.number().int().positive().max(4096).nullable(), memoryType: z.enum(['DDR3','DDR4','DDR5']).nullable(), moduleCount: z.number().int().positive().max(16).nullable(), maxPriceUsd: z.number().nonnegative().max(100000).nullable(), unsupportedConstraints: z.array(z.string()).max(20) });
export function parseIntent(query: string, city: string): Intent {
  const full = normalize(query);
  const target = full.split(/\b(?:busco|necesito|quiero comprar)\b/).at(-1)!;
  const kit = target.match(/(\d+)\s*[x×]\s*(\d+)\s*g(?:b|igabytes?)\b/);
  const capacity = target.match(/(\d+)\s*g(?:b|igabytes?)\b/);
  const budget = target.match(/(?:hasta|maximo|menos de|presupuesto(?: de)?)\s*(?:usd\s*|\$\s*)?(\d+(?:[.,]\d{1,2})?)/);
  const category = /\b(?:pc completa|computadora|ordenador|armar.*pc)\b/.test(target) ? 'pc' : /\b(?:gpu|grafica|video|rtx|radeon|geforce)\b|\b(?:rtx|gtx|rx)\s*\d{3,4}\b/.test(target) ? 'gpu' : /\b(?:cpu|procesador|ryzen|core)\b/.test(target) ? 'cpu' : /\b(?:ram|memoria|ddr[345])\b/.test(target) || capacity ? 'ram' : 'unknown';
  const extractedCity = full.match(/\b(?:vivo en|envio a|entrega en)\s+([a-z ]+?)(?:,|\s+y\s|\s+tengo\s|$)/)?.[1]?.trim();
  const unsupportedConstraints = [];
  if (/\b(?:rgb|sin luces|blanc[oa]|negr[oa]|cl\d+|\d+\s*mhz|\d+\s*mt\/s|kingston|corsair|adata|ecc|sodimm|so-dimm)\b/.test(target)) unsupportedConstraints.push('Color, marca, latencia, frecuencia, formato o iluminación: confirmar manualmente; no se filtran.');
  // A named model narrows the results to that model: «Ryzen 5 8500G» never lists an 8700G.
  const model = category === 'cpu' ? cpuModel(target) : category === 'gpu' ? gpuChipset(target) : null;
  const family = category === 'cpu' && !model ? cpuFamily(target) : null;
  return { category, model, family, capacityGb: kit ? Number(kit[1])*Number(kit[2]) : capacity ? Number(capacity[1]) : null, moduleCount: kit ? Number(kit[1]) : null, memoryType: target.match(/\bddr\s*([345])\b/)?.[1] ? `DDR${target.match(/\bddr\s*([345])\b/)![1]}` : null, city: city || extractedCity || '', maxPriceUsd: budget ? Number(budget[1].replace(',','.')) : null, unsupportedConstraints };
}
export async function extractIntent(query: string, city: string) {
  const fallback = parseIntent(query, city);
  if (!process.env.MODEL_ENDPOINT) return { intent: fallback, extractor: 'attributes', warnings: [] as string[] };
  try {
    const response = await fetch(process.env.MODEL_ENDPOINT, { method:'POST', signal:AbortSignal.timeout(8000), headers:{'Content-Type':'application/json', ...(process.env.MODEL_API_KEY ? {Authorization:`Bearer ${process.env.MODEL_API_KEY}`} : {})}, body:JSON.stringify({query, city, model:process.env.MODEL_NAME || undefined}) });
    if (!response.ok) throw new Error('Model HTTP error');
    const result = intentSchema.parse(await response.json());
    return { intent:{...result, city:fallback.city, model:fallback.model, family:fallback.family}, extractor:'model', warnings:[] as string[] };
  } catch { return { intent:fallback, extractor:'attributes', warnings:['Modelo no disponible o respuesta inválida; se usó extracción por atributos.'] }; }
}
