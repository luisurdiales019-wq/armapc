import { type Listing, type OwnedPart } from './domain.js';
export function checkCompatibility(product: Listing, ownedParts: OwnedPart[]) {
  const checked: string[] = [], pending: string[] = [], failures: string[] = [];
  if (product.category !== 'ram') return { compatibility:'unknown' as const, reason:'Compatibilidad parcial: no se comprueban CPU, GPU ni equipos completos.', checked, pending:['Socket, BIOS, potencia, conectores y dimensiones según la pieza.'] };
  const boards = ownedParts.filter(p=>p.category.toLowerCase()==='motherboard');
  for (const board of boards) {
    const generation = board.description.toUpperCase().match(/\bDDR\s*([345])\b/)?.[1];
    if (generation && product.attributes.memoryType) {
      const expected = `DDR${generation}`;
      checked.push(`Generación de memoria: placa declarada ${expected}, catálogo RAM ${product.attributes.memoryType}.`);
      if (expected !== product.attributes.memoryType) failures.push('La generación DDR de la RAM no coincide con la placa.');
    } else pending.push('Generación DDR: falta especificación de la placa o de la RAM.');
  }
  if (!boards.length) pending.push('Falta la placa madre.');
  pending.push('Modelo exacto y ficha de placa; formato DIMM/SO-DIMM; capacidad máxima total y por ranura; ranuras libres; CPU/BIOS; ECC y perfiles XMP/QVL.');
  const compatibility = failures.length ? 'incompatible' : checked.length ? 'compatible' : 'unknown';
  return { compatibility, reason: failures.length ? failures.join(' ') : checked.length ? 'Compatible únicamente en generación DDR. Las demás comprobaciones quedan pendientes.' : 'No hay especificaciones suficientes para comprobar compatibilidad.', checked, pending };
}
