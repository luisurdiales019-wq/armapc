import { emptyAttributes, normalize, type Attributes } from '../domain.js';

export type ComponentCategory = 'ram' | 'gpu' | 'cpu';

const named: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
/** Decodes the HTML entities stores leave in product names (&amp;, &#8243;, &#x2122;…). */
export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null;
    if (code !== null) return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    return named[name.toLowerCase()] ?? all;
  });
}

// A title is classified by what it starts with: titles of complete equipment and accessories
// often mention RAM, DDR or a GPU model, so they are discarded before any component rule runs.
const notAComponent = /^(?:cpu|laptop|notebook|portatil|pc\b|computador|all[\s-]*in[\s-]*one|combo|kit\s+combo|pendrive|memoria\s+usb|tarjeta\s+(?:de\s+)?memoria|micro\s*sd|cooler|disipador|soporte|pasta|parlante|mainboard|motherboard|(?:placa|tarjeta)\s+madre|monitor|teclado|mouse|disco|ssd)\b/;
const cpu = /^procesador\b(?!\s+de\s+alimentos)/;
// In Ecuador «CPU …» names a desktop tower; a processor sold only inside a PC is not sold on its own.
const onlyWithPc = /\bsolo\s+se\s+vende\b.*\bpc\b/;
const gpu = /^(?:tarjeta\s+(?:de\s+)?(?:video|grafica)|gpu\b)/;
const ram = /^(?:(?:memoria(?:\s+ram)?|ram)\b.*\b(?:ddr[345]|\d+\s*gb)\b|ddr[345]\b)/;
// «Memoria» also names storage: microSD, SD, flash and USB memories are never RAM.
const storageMemory = /\b(?:micro\s*sd|sd|sdhc|sdxc|flash|usb|pendrive)\b/;

export function classifyTitle(name: string): ComponentCategory | null {
  const t = normalize(name);
  if (notAComponent.test(t) || onlyWithPc.test(t)) return null;
  if (cpu.test(t)) return 'cpu';
  if (gpu.test(t)) return 'gpu';
  if (ram.test(t) && !storageMemory.test(t)) return 'ram';
  return null;
}

export function titleAttributes(name: string, category: ComponentCategory): Attributes {
  const a = emptyAttributes();
  const text = name.replace(/[™®]/g, '');
  if (category === 'ram') {
    const kit = text.match(/(\d+)\s*[x×]\s*(\d+)\s*GB\b/i);
    a.moduleCount = kit ? Number(kit[1]) : null; a.moduleGb = kit ? Number(kit[2]) : null;
    a.capacityGb = kit ? Number(kit[1]) * Number(kit[2]) : Number(text.match(/(\d+)\s*GB\b/i)?.[1]) || null;
    a.memoryType = text.match(/\bDDR[345]\b/i)?.[0].toUpperCase() ?? null;
    a.speedMts = Number(text.match(/(\d{3,5})\s*(?:MHz|MT\/s)/i)?.[1]) || null;
    a.latency = Number(text.match(/\bCL\s*(\d+)\b/i)?.[1]) || null;
    a.formFactor = /SO-?DIMM|LAPTOP/i.test(text) ? 'SODIMM' : /\b(?:U-?DIMM|DIMM)\b|para PC|escritorio/i.test(text) ? 'UDIMM' : null;
    a.rgb = /\bRGB\b/i.test(text) ? true : null;
  } else if (category === 'gpu') {
    a.vramGb = Number(text.match(/(\d+)\s*GB\b/i)?.[1]) || null;
    a.chipset = text.match(/\b(?:RTX|GTX|RX)\s*\d{3,4}(?:\s*(?:TI|SUPER|XT|XTX))?\b/i)?.[0].toUpperCase() ?? null;
  } else {
    // Box (with cooler) and tray/OEM (without) are different offers of the same model.
    const t = normalize(text);
    a.cooler = /\b(?:no\s+incluye|sin)\s+(?:disipador|cooler)\b|\b(?:tray|oem)\b/.test(t) ? false
      : /\b(?:incluye|con)\s+(?:disipador|cooler)\b|\bbox\b/.test(t) ? true : null;
  }
  return a;
}

/** Store SKUs are not MPNs: only explicit manufacturer part-number families in the title count. */
export function titleMpn(name: string, brand: string | null): string | null {
  if (!brand) return null;
  const mpn = /kingston/i.test(brand) ? name.match(/\bK(?:F|VR|CP)[A-Z0-9]+(?:\/[A-Z0-9]+)?-\s*\d+\b/i)?.[0]
    : /adata/i.test(brand) ? name.match(/\bAD[345][A-Z0-9]+-[A-Z0-9]+\b/i)?.[0]
    : /corsair/i.test(brand) ? name.match(/\bCM[A-Z0-9]+(?:-[A-Z0-9]+)?\b/i)?.[0]
    : /crucial/i.test(brand) ? name.match(/\bC[TB]\d+G[A-Z0-9]+\b/i)?.[0]
    : /asus/i.test(brand) ? name.match(/\b(?:DUAL|PRIME|TUF|ROG)-RTX\d{4}(?:TI)?-[A-Z0-9]+(?:-V\d)?\b/i)?.[0]
    : undefined;
  // Some stores break the code with spaces after its hyphen («KVR56U46BS8-  16»).
  return mpn?.replace(/\s+/g, '').toUpperCase() ?? null;
}
