import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp, createService } from '../src/app.js';
import { demoListings, createDemoAdapters } from '../src/adapters/demo.js';
import { normalizeCompugamer, CompugamerAdapter } from '../src/adapters/compugamer.js';
import { matchProducts, groupProducts, groupWithResolver } from '../src/matching.js';
import { checkCompatibility } from '../src/compatibility.js';
import { titleAttributes } from '../src/adapters/titles.js';
import { parseIntent, extractIntent } from '../src/intent.js';
import { Catalog } from '../src/catalog.js';
import { ArmaPCService } from '../src/service.js';
const owned=[{category:'motherboard',description:'B760M DDR4'}];
const search=(service=createService())=>service.search('Vivo en Machala, tengo una B760M DDR4 y busco 32 GB de RAM','Machala',owned);
async function cartIds(service:ArmaPCService) {
  const ram=(await search(service)).products.find(p=>p.mpn==='DEMO-D4-2X16')!;
  const gpu=(await service.search('GPU','Machala',owned)).products[0];
  return [ram.id,gpu.id];
}
test('Machala: two equivalent kit offers; single module and DDR5 stay separate',async()=>{
  const result=await search();assert.equal(result.mode,'demo');assert.equal(result.products.length,3);
  const kit=result.products.find(p=>p.mpn==='DEMO-D4-2X16')!;
  assert.deepEqual(kit.offers.map(o=>o.id),['demo-kit-a','demo-kit-b']);
  assert.equal(kit.compatibility,'compatible');assert.ok(kit.compatibilityDetails.pending.length);
  assert.equal(result.products.find(p=>p.mpn==='DEMO-D5-2X16')!.compatibility,'incompatible');
  assert.ok(result.products.every(p=>p.offers.every(o=>o.simulated)));
  assert.ok(result.products.every(p=>p.offers.every(o=>o.imageUrl===null)));
});
test('matching uses manufacturer, MPN and variant attributes; unknown is not grouped',()=>{
  const [a,b,single,ddr5]=demoListings();assert.equal(matchProducts(a,b).label,'same');
  assert.equal(matchProducts(a,single).label,'different');assert.equal(matchProducts(a,ddr5).label,'different');
  assert.equal(matchProducts(a,{...b,manufacturer:'Other'}).label,'different');
  const unknown={...b,mpn:null};assert.equal(matchProducts(a,unknown).label,'uncertain');assert.equal(groupProducts([a,unknown]).length,2);
  const conflict={...b,attributes:{...b.attributes,moduleCount:1}};assert.equal(matchProducts(a,conflict).label,'different');
  // Same manufacturer + MPN with no known conflict is the same product even if a variant attribute is missing.
  const missing={...b,attributes:{...b.attributes,ecc:null}};assert.equal(matchProducts(a,missing).label,'same');
});
test('same manufacturer + MPN joins across stores despite unknown attributes',()=>{
  const [a]=demoListings();
  const thin={...a,id:'computron-1',store:'computron',manufacturer:'ARMAPC DEMO',attributes:{...a.attributes,ecc:null,buffered:null,voltage:null,color:null,latency:null}};
  const m=matchProducts(a,thin);
  assert.equal(m.label,'same');assert.deepEqual(m.reasons,['Fabricante y MPN coinciden; sin conflicto en los atributos conocidos.']);
  assert.ok(m.unknownAttributes.includes('color'));
  assert.equal(groupProducts([a,thin]).length,1);
  assert.equal(groupProducts([a,thin])[0].id,groupProducts([{...thin,id:'aaa-1'},a])[0].id);
  assert.equal(matchProducts(a,{...thin,attributes:{...thin.attributes,capacityGb:16}}).label,'different');
  assert.equal(matchProducts(a,{...thin,mpn:'OTHER'}).label,'different');
  assert.equal(matchProducts(a,{...thin,mpn:null}).label,'uncertain');
});
test('groups split by a known conflict never share a product id',async()=>{
  const [a]=demoListings();
  const thin=(id:string,capacityGb:number|null)=>({...a,id,store:id.split('-')[0],attributes:{...a.attributes,ecc:null,buffered:null,voltage:null,color:null,capacityGb}});
  const listings=[thin('s1-1',32),thin('s2-1',16),thin('s3-1',null)];
  for(const groups of [groupProducts(listings),await groupWithResolver(listings,{resolve:async(x,y)=>({listingIds:[x.id,y.id],label:'uncertain',source:'fallback',reason:'',requestId:null}),record:()=>{}})]){
    assert.ok(groups.length>=2);assert.equal(new Set(groups.map(g=>g.id)).size,groups.length);
  }
  assert.deepEqual(groupProducts(listings).map(g=>g.id).sort(),groupProducts([...listings].reverse()).map(g=>g.id).sort());
});
test('CPUs from different stores join by manufacturer and model unless a known attribute conflicts',()=>{
  const cpu=(id:string,name:string,manufacturer:string|null='AMD')=>({...demoListings()[0],id,store:id.split('-')[0],name,manufacturer,mpn:null,category:'cpu' as const,attributes:titleAttributes(name,'cpu')});
  const a=cpu('compugamer-1','Procesador AMD Ryzen 7 8700F, Socket AM5, 5GHz, 8 Núcleos - Incluye Disipador (No gráfico)');
  const b=cpu('tecnobytes-1','Procesador AMD Ryzen 7 8700F – 8 núcleos (Sin Gráficos Integrados)');
  const m=matchProducts(a,b);
  assert.equal(m.label,'same');assert.deepEqual(m.reasons,['Fabricante y modelo de procesador coinciden; sin conflicto en los atributos conocidos.']);
  assert.equal(groupProducts([a,b]).length,1);
  assert.equal(groupProducts([a,b])[0].id,groupProducts([{...b,id:'aaa-1'},a])[0].id);
  assert.equal(matchProducts(a,cpu('x-1','Procesador AMD Ryzen 7 8700G AM5')).label,'different');
  assert.equal(matchProducts(a,cpu('x-1','Procesador AMD Ryzen 7 8700F Tray')).label,'different');
  assert.equal(matchProducts(a,cpu('x-1','Procesador AMD Ryzen 7 8700F','Intel')).label,'different');
  assert.equal(matchProducts(a,cpu('x-1','Procesador AMD Ryzen 7 8700F',null)).label,'uncertain');
  const celeron=cpu('x-1','Procesador Intel Celeron G5905','Intel');
  assert.equal(matchProducts(celeron,{...celeron,id:'y-1'}).label,'uncertain');
});
test('demo product ids unchanged',()=>{
  assert.deepEqual(Object.fromEntries(groupProducts(demoListings()).map(g=>[g.listings.map(l=>l.id).join(','),g.id])),{
    'demo-ddr5-b':'product-71960d978548b141115b','demo-gpu-a,demo-gpu-b,demo-gpu-c,demo-gpu-soldout':'product-37cc215041b73dea4235',
    'demo-kit-a,demo-kit-b':'product-bf766d05f8fb51a340f9','demo-ram16-b':'product-0cffd6ff8d085c2e64b9','demo-ram16-c':'product-3b690c4522654dd9f49f','demo-single-a':'product-223f5b362db3c394443f'});
});
test('group IDs stable across order and offer price changes',()=>{
  const [a,b]=demoListings();assert.equal(groupProducts([a,b])[0].id,groupProducts([{...b,priceCents:999},a])[0].id);
});
test('no motherboard generation is inferred from B760M alone',()=>{
  assert.equal(checkCompatibility(demoListings()[0],[{category:'motherboard',description:'B760M'}]).compatibility,'unknown');
  assert.equal(checkCompatibility(demoListings()[0],[]).compatibility,'unknown');
});
test('intent separates owned DDR4 from target; extracts kit, city, budget',()=>{
  assert.equal(parseIntent('Vivo en Machala, tengo B760M DDR4 y busco 32 GB RAM','').memoryType,null);
  const intent=parseIntent('Vivo en Machala, busco RAM DDR5 2 x 16 GB hasta USD 100','');
  assert.equal(intent.city,'machala');assert.equal(intent.capacityGb,32);assert.equal(intent.moduleCount,2);assert.equal(intent.memoryType,'DDR5');assert.equal(intent.maxPriceUsd,100);
  assert.equal(parseIntent('Vivo en Quito, busco RAM','Machala').city,'Machala');
});
test('attribute filters are respected',async()=>{
  const result=await createService().search('RAM DDR4 2x16 GB hasta $60','Machala',owned);
  assert.equal(result.products.length,1);assert.equal(result.products[0].attributes.moduleCount,2);
});
test('GPU B reduces total by exactly USD 5 and B shipping is charged once',async()=>{
  const s=createService();const result=await s.compare(await cartIds(s),'Machala');
  const split=result.options.find(o=>o.offerIds.includes('demo-kit-b')&&o.offerIds.includes('demo-gpu-a'))!;
  const same=result.options.find(o=>o.offerIds.includes('demo-kit-b')&&o.offerIds.includes('demo-gpu-b'))!;
  assert.equal(split.totalUsd,382);assert.equal(split.shippingUsd,22);assert.equal(same.totalUsd,377);assert.equal(same.shippingUsd,10);assert.equal(split.totalUsd!-same.totalUsd!,5);
  assert.equal(result.options[0].totalUsd,377); // A/A ties B/B; the fixed B order still saves exactly $5.
  assert.ok(![...result.options,...result.pendingOptions].some(o=>o.offerIds.includes('demo-gpu-soldout')));
  assert.ok(result.pendingOptions.some(o=>o.offerIds.includes('demo-gpu-c')&&!o.stockComplete&&o.totalUsd===null));
});
test('unknown shipping leaves shipping and total null, outside ranked options',async()=>{
  const s=createService('demo',true);const result=await s.compare(await cartIds(s),'Machala');
  const option=result.pendingOptions.find(o=>o.offerIds.includes('demo-kit-b')&&o.offerIds.includes('demo-gpu-b'))!;
  assert.equal(option.subtotalUsd,367);assert.equal(option.shippingUsd,null);assert.equal(option.totalUsd,null);assert.equal(option.shippingComplete,false);
  assert.ok(result.options.every(o=>!o.offerIds.includes('demo-kit-b')));
});
test('unconfirmed city never becomes free shipping',async()=>{
  const s=createService();const result=await s.compare(await cartIds(s),'Quito');assert.equal(result.options.length,0);assert.ok(result.pendingOptions.every(o=>o.totalUsd===null));
});
test('integer cents, confirmed free shipping, missing prices and stock are preserved',async()=>{
  const listings=demoListings().slice(0,1).map(l=>({...l,priceCents:101}));
  const service=new ArmaPCService('demo',new Catalog([{id:'A',catalog:async()=>listings,shippingCents:async()=>0}],0));
  const id=(await search(service)).products[0].id;
  let result=await service.compare([id],'Machala');assert.equal(result.options[0].totalUsd,1.01);assert.equal(result.options[0].shippingUsd,0);
  listings[0].priceCents=null as unknown as number;
  result=await service.compare([id],'Machala');assert.equal(result.options.length,0);assert.equal(result.pendingOptions[0].subtotalUsd,null);assert.equal(result.pendingOptions[0].totalUsd,null);
});
test('cart shipping uses full order contents',async()=>{
  const all=demoListings().filter(l=>l.store==='A');
  const s=new ArmaPCService('demo',new Catalog([{id:'A',catalog:async()=>all,shippingCents:async(_city,items)=>items.length===2?0:1200}]));
  const result=await s.compare(await cartIds(s),'Machala');assert.equal(result.options[0].shippingUsd,0);assert.equal(result.options[0].totalUsd,365);
});
test('catalog cache coalesces requests; source failure cannot become demo',async()=>{
  let calls=0;const catalog=new Catalog([{id:'A',catalog:async()=>{calls++;return demoListings().filter(l=>l.store==='A');},shippingCents:async()=>null}]);
  await Promise.all([catalog.groups(),catalog.groups()]);assert.equal(calls,1);
  const bad=new ArmaPCService('live',new Catalog([{id:'x',catalog:async()=>{throw new Error('upstream');},shippingCents:async()=>null}]));
  await assert.rejects(search(bad),{code:'CATALOG_UNAVAILABLE'});
});
const raw={id:49,name:'Memoria RAM Adata 32GB AD5U480032G-S DDR5, 4800MHz, 1X32GB',type:'simple',permalink:'https://www.compugamer.com.ec/producto/49',prices:{price:'49000',currency_code:'USD',currency_minor_unit:2},brands:[{name:'Adata'}],is_in_stock:true};
test('live adapter preserves provenance and never interprets SKU as MPN',()=>{
  const p=normalizeCompugamer(raw,'2026-01-01T00:00:00Z')!;assert.equal(p.priceCents,49000);assert.equal(p.mpn,'AD5U480032G-S');assert.equal(p.attributes.moduleCount,1);assert.equal(p.attributes.ecc,null);assert.equal(p.simulated,false);
  assert.equal(normalizeCompugamer({...raw,name:'Memoria RAM 32GB DDR5',sku:'STORE-123'},p.checkedAt)!.mpn,null);
  assert.equal(normalizeCompugamer({...raw,type:'variable'},p.checkedAt),null);
  assert.equal(normalizeCompugamer({...raw,name:'Laptop con RAM 32GB'},p.checkedAt),null);
  assert.equal(normalizeCompugamer({...raw,prices:{...raw.prices,currency_code:'EUR'}},p.checkedAt)!.priceCents,null);
  assert.equal(normalizeCompugamer({...raw,is_on_backorder:true},p.checkedAt)!.inStock,null);
});
test('live adapter reads all pages and propagates upstream errors',async()=>{
  let count=0;const adapter=new CompugamerAdapter((async()=>{count++;return new Response(JSON.stringify(Array.from({length:100},(_,i)=>({...raw,id:count*100+i}))),{headers:{'x-wp-totalpages':'2'}});}) as typeof fetch);
  assert.equal((await adapter.catalog()).length,200);assert.equal(count,2);assert.equal(await adapter.shippingCents(),null);
  await assert.rejects(new CompugamerAdapter((async()=>new Response('',{status:503})) as typeof fetch).catalog());
});
test('all out-of-stock cart returns no purchasable or pending options',async()=>{
  const s=new ArmaPCService('demo',new Catalog([{id:'A',catalog:async()=>demoListings().slice(0,1).map(l=>({...l,inStock:false})),shippingCents:async()=>0}]));
  const id=(await search(s)).products[0].id;const r=await s.compare([id],'Machala');assert.equal(r.options.length,0);assert.equal(r.pendingOptions.length,0);assert.equal(r.warnings.length,1);
});
test('HTTP contract, validation, malformed JSON, unknown IDs and route',async(t)=>{
  const server=createApp().listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const address=server.address();assert.ok(address&&typeof address!=='string');const base=`http://127.0.0.1:${address.port}`;
  const post=(path:string,body:unknown)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  let r=await post('/api/search',{query:'32 GB RAM',city:'Machala',ownedParts:owned});assert.equal(r.status,200);
  const body=await r.json();assert.equal(body.mode,'demo');assert.equal(body.products.length,3);
  const id=body.products[0].id;r=await post('/api/compare',{productIds:[id],city:'Machala'});assert.equal(r.status,200);assert.ok((await r.json()).options.length);
  for(const input of [{productIds:[],city:'Machala'},{productIds:[id,id],city:'Machala'},{productIds:[id],city:''},{productIds:Array(6).fill(id),city:'Machala'}])assert.equal((await post('/api/compare',input)).status,400);
  assert.equal((await post('/api/compare',{productIds:['missing'],city:'Machala'})).status,404);
  assert.equal((await post('/api/search',{query:'',city:'Machala'})).status,400);
  assert.equal((await post('/api/search',{query:'RAM'})).status,400);
  assert.equal((await post('/api/search',{query:'RAM',city:'Machala',mode:'live'})).status,400);
  assert.equal((await fetch(base+'/api/search',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'})).status,400);
  assert.equal((await fetch(base+'/none')).status,404);
});
test('model extraction validates output and falls back on failure',async(t)=>{
  const http=await import('node:http');let valid=true;
  const server=http.createServer((_req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(valid?{category:'ram',capacityGb:32,memoryType:'DDR4',moduleCount:null,maxPriceUsd:null,unsupportedConstraints:[]}:{category:'invented'}));}).listen(0,'127.0.0.1');await once(server,'listening');
  const old=process.env.MODEL_ENDPOINT;t.after(()=>{server.close();if(old===undefined)delete process.env.MODEL_ENDPOINT;else process.env.MODEL_ENDPOINT=old;});
  const address=server.address();assert.ok(address&&typeof address!=='string');process.env.MODEL_ENDPOINT=`http://127.0.0.1:${address.port}`;
  let result=await extractIntent('RAM 32GB','Machala');assert.equal(result.extractor,'model');assert.equal(result.intent.city,'Machala');
  valid=false;result=await extractIntent('RAM 32GB','Machala');assert.equal(result.extractor,'attributes');assert.equal(result.warnings.length,1);
});
