import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTitle, decodeEntities, titleAttributes, titleMpn } from '../src/adapters/titles.js';
import { cpuModel } from '../src/adaption/references.js';

// Real titles from the four stores (2026-12-05), including known false positives.
const cases: [string, 'ram' | 'gpu' | 'cpu' | null][] = [
  ['Memoria RAM Corsair Vengeance RGB DDR5 16GB (2x8GB) 5200MHz CL40 | Negro (CMH16GX5M2B5200C40) AM5 INTEL 1700/1851', 'ram'],
  ['RAM (LAPTOP) LEXAR 32GB DDR4 3200MHZ', 'ram'],
  ['Memoria Udimm 16GB DDR5 5600 MHz Adata', 'ram'],
  ['Memoria Sodimm Hiksemi 8GB DDR4 3200MHz Hikvision', 'ram'],
  ['DDR4 Udimm 3200 Mhz 16GB para computadoras de escritorio', 'ram'],
  ['Memoria RAM 8GB DDR5 5600MHz 1.1V para Laptop', 'ram'],
  ['Memoria RAM ENV DDR4 Sodimm | 16GB, 3200 Mhz', 'ram'],
  ['Tarjeta de Video ASUS Dual GeForce RTX 3060 OC V2 12GB GDDR6 | PCIe 4.0 DUAL-RTX3060-O12G-V2', 'gpu'],
  ['Tarjeta De Video Dual Nvidia® Geforce Rtx™ 5060 Ti 16GB GDDR7 Evo Oc Pcie 5.0 C 1XHDMI/3XDP ASUS', 'gpu'],
  ['Procesador AMD Ryzen 5 5600GE | 6 Núcleos - 12 Hilos - 4.4 GHz Boost - 35W - Socket AM4 DDR4', 'cpu'],
  ['PROCESADOR INTEL CORE I7-13700 2.10GHz 16 NUCLEOS FCLGA1700 DDR4/DDR5', 'cpu'],
  ['Procesador Intel Celeron G5905 2 Núcleos 3,5 GHz LGA 1200 DDR4 4 MB Caché 58W', 'cpu'],
  ['Procesador de alimentos black decker 850w 8tazas negro', null],
  ['Cooler Kit Thinksystem Del Procesador Lenovo', null],
  ['Laptop Gamer ASUS | AMD Ryzen 7 | NVIDIA GeForce RTX 4050 | 16" WUXGA 144Hz | 16GB RAM | 512GB SSD', null],
  ['PC Gamer AMD Ryzen 5 8400F | RTX 5060 8GB VRAM - 16GB RAM DDR5 - 500GB SSD NVMe', null],
  ['Computador PC Intel U5 225 4.9GHZ-16GB DDR5-512GB Ssd-fuente 650W 80+ BRONZE-MTP-W11 Xtratech', null],
  ['All in One ENV | Intel Core i5 | Pantalla 19" | 4GB RAM | 128GB SSD', null],
  ['Kit Combo 2 Productos Tarjeta de Video RTX 3060 12GB + Fuente de Poder 750W 80 Plus', null],
  ['Tarjeta de memoria ENV 64GB 85 MB/s', null],
  ['Pendrive ENV 16GB USB 2.0', null],
  ['CPU Ryzen5 5600GT A520MK 1X16GB DDR4 480GB SSD (sin monitor) AM4', null],
  ['Procesador AMD Ryzen 5 5600GT con AMD Radeon Graphics, Socket AM4 - Incluye Disipador DDR4 (SOLO SE VENDE PC ARMADA)', null],
  ['Memoria Micro SD Hiksemi 32GB Clase 10', null],
  ['Memoria Flash USB Kingston 64GB', null],
  ['Memoria SD Kingston Canvas 64GB', null],
  ['Placa Madre Asus Prime A620M-A AM5 DDR5 Micro-ATX', null],
  ['Tarjeta Madre Asus Prime H610M-F D4 R2.0 LGA1700 DDR4', null],
  ['Mainboard Intel Prime H610M-K-DDR5-LGA1700 12AVA 13AVA 14AVA-MATX-PCIE4.0-DP-HDMI-VGA ASUS', null],
  ['Pasta Térmica, ARCTIC MX4 4GR para CPU, LAPTOPS, PS5', null],
  ['Soporte Para Laptop Hasta 16″ Giratorio 360° Antideslizante Negro Ezmi', null],
];
for (const [name, expected] of cases) test(`classifyTitle: ${name}`, () => assert.equal(classifyTitle(name), expected));

test('decodeEntities', () => assert.equal(decodeEntities('15.6&#8243; FHD &#8211; A&amp;B &#x2122;'), '15.6″ FHD – A&B ™'));

test('titleAttributes keeps Compugamer behaviour', () => {
  const a = titleAttributes('Memoria RAM Corsair Vengeance RGB DDR5 16GB (2x8GB) 5200MHz CL40', 'ram');
  assert.deepEqual([a.capacityGb, a.moduleCount, a.moduleGb, a.memoryType, a.speedMts, a.latency, a.rgb], [16, 2, 8, 'DDR5', 5200, 40, true]);
  assert.equal(titleAttributes('RAM (LAPTOP) LEXAR 32GB DDR4 3200MHZ', 'ram').formFactor, 'SODIMM');
  const g = titleAttributes('Tarjeta de Video ASUS Dual GeForce RTX 3060 OC V2 12GB GDDR6', 'gpu');
  assert.deepEqual([g.vramGb, g.chipset], [12, 'RTX 3060']);
});

test('titleMpn only for known brands', () => {
  assert.equal(titleMpn('Memoria RAM Corsair Vengeance (CMH16GX5M2B5200C40)', 'Corsair'), 'CMH16GX5M2B5200C40');
  assert.equal(titleMpn('Memoria RAM Adata 32GB AD5U480032G-S DDR5', 'Adata'), 'AD5U480032G-S');
  assert.equal(titleMpn('DDR4 Udimm 3200 Mhz 16GB', 'ENV'), null);
  assert.equal(titleMpn('Memoria RAM Corsair CMH16GX5M2B5200C40', null), null);
});

test('titleMpn reads more manufacturer part-number families', () => {
  assert.equal(titleMpn('Memoria RAM KINGSTON 1X16GB DDR5 5600MHz - DIMM - CL46 (KVR56U46BS8-  16)', 'Kingston'), 'KVR56U46BS8-16');
  assert.equal(titleMpn('Memoria RAM Kingston KCP548US8-16 DDR5, 4800MHz, 16GB, CL40,', 'Kingston'), 'KCP548US8-16');
  assert.equal(titleMpn('Memoria RAM KINGSTON VALUERAM 1X32GB DDR5 6400MHZ - CL52 - CUDIMM (KVR64A52BD8-32)', 'Kingston'), 'KVR64A52BD8-32');
  assert.equal(titleMpn('Memoria RAM KINGSTON FURY BEAST 1X16GB DDR5 5600MT/s (KF556C36BBE-16)', 'Kingston'), 'KF556C36BBE-16');
  assert.equal(titleMpn('Memoria RAM CRUCIAL 16GB DDR5 4800MHZ - DIMM - CL40 CB16GU4800', 'Crucial'), 'CB16GU4800');
  assert.equal(titleMpn('Tarjeta de Video ASUS Dual GeForce RTX 5060 OC 8GB GDDR7 (DUAL-RTX5060-O8G), PCI Express "5.0"', 'Asus'), 'DUAL-RTX5060-O8G');
  assert.equal(titleMpn('Tarjeta de Video ASUS Prime GeForce RTX 5060 Ti OC | 16GB GDDR7 - PCIe "5.0" Modelo PRIME-RTX5060TI-O16G', 'Asus'), 'PRIME-RTX5060TI-O16G');
  assert.equal(titleMpn('Tarjeta de Video ASUS Dual GeForce RTX 3060 OC V2 12GB GDDR6 | PCIe 4.0 DUAL-RTX3060-O12G-V2', 'Asus'), 'DUAL-RTX3060-O12G-V2');
  assert.equal(titleMpn('Tarjeta de Video ASUS Prime GeForce RTX 5070 OC | 12GB GDDR7 - PCIe 5.0', 'Asus'), null);
});

test('titleAttributes reads whether a CPU includes its cooler', () => {
  const cooler = (name: string) => titleAttributes(name, 'cpu').cooler;
  assert.equal(cooler('Procesador AMD Ryzen 7 8700F, Socket AM5, 5GHz, 8 Núcleos, 16MB Caché - Incluye Disipador (No gráfico)'), true);
  assert.equal(cooler('Procesador Intel Core Ultra 5 245K LGA 1851, 5.20GHz, 14 Núcleos, 24MB Caché, No incluye Disipador'), false);
  assert.equal(cooler('Procesador AMD Ryzen 9 7900X | 12 Núcleos - Socket AM5 DDR5 no incluye cooler'), false);
  assert.equal(cooler('Procesador Intel Core i5-14400F Tray'), false);
  assert.equal(cooler('Procesador AMD Ryzen 5 8400F – Sin Gráficos Integrados'), null);
  assert.equal(titleAttributes('Memoria RAM Corsair 16GB DDR5', 'ram').cooler, null);
});

test('cpuModel names Ryzen, Core and Core Ultra models', () => {
  assert.equal(cpuModel('Procesador Intel Core Ultra 5 225 con Intel Graphics'), 'Core Ultra 5 225');
  assert.equal(cpuModel('Procesador Intel Core Ultra 5 225F – Sin Gráficos'), 'Core Ultra 5 225F');
  assert.equal(cpuModel('Procesador Core I5-14400 2.50GHz 20MB'), 'Core i5-14400');
  assert.equal(cpuModel('Procesador Intel i3-10100F | 4 núcleos'), 'Core i3-10100F');
  assert.equal(cpuModel('Procesador Intel Core i3 13100 13gen 4 núcleos'), 'Core i3-13100');
  assert.equal(cpuModel('CPU Ryzen5 5600GT A520MK'), 'Ryzen 5 5600GT');
  assert.equal(cpuModel('Procesador AMD Ryzen 9 7950X3D'), 'Ryzen 9 7950X3D');
  assert.equal(cpuModel('Procesador Intel Celeron G5905'), null);
});
