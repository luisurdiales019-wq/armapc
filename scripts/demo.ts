import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createApp, createService } from '../src/app.js';
const out=new URL('../examples/',import.meta.url);await mkdir(out,{recursive:true});
async function run(unknownShipping:boolean) {
  const server=createApp(createService('demo',unknownShipping)).listen(0,'127.0.0.1');await once(server,'listening');
  try {
    const address=server.address();assert.ok(address&&typeof address!=='string');
    const post=async(path:string,body:unknown)=>{const r=await fetch(`http://127.0.0.1:${address.port}${path}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(r.status,200);return r.json();};
    const search=await post('/api/search',{query:'Vivo en Machala, tengo una B760M DDR4 y busco 32 GB de RAM',city:'Machala',ownedParts:[{category:'motherboard',description:'B760M DDR4'}]});
    assert.equal(search.products.length,3);const kit=search.products.find((p:any)=>p.mpn==='DEMO-D4-2X16');assert.equal(kit.offers.length,2);
    const gpu=(await post('/api/search',{query:'GPU',city:'Machala'})).products[0];
    const request={productIds:[kit.id,gpu.id],city:'Machala'};
    const compare=await post('/api/compare',request);
    if(!unknownShipping) {
      const split=compare.options.find((o:any)=>o.offerIds.includes('demo-kit-b')&&o.offerIds.includes('demo-gpu-a'));
      const same=compare.options.find((o:any)=>o.offerIds.includes('demo-kit-b')&&o.offerIds.includes('demo-gpu-b'));
      assert.equal(split.totalUsd,382);assert.equal(same.totalUsd,377);assert.equal(split.totalUsd-same.totalUsd,5);
      await writeFile(new URL('search.response.json',out),JSON.stringify(search,null,2)+'\n');
      await writeFile(new URL('compare.request.json',out),JSON.stringify(request,null,2)+'\n');
      console.log('PASS: 3 productos RAM; kit con 2 ofertas. GPU A: USD 382; GPU B: USD 377; ahorro: USD 5.');
    } else {
      const pending=compare.pendingOptions.find((o:any)=>o.offerIds.includes('demo-kit-b')&&o.offerIds.includes('demo-gpu-b'));
      assert.equal(pending.shippingUsd,null);assert.equal(pending.totalUsd,null);console.log('PASS: tarifa B desconocida => shippingUsd=null, totalUsd=null; opción pendiente.');
    }
    await writeFile(new URL(unknownShipping?'compare.unknown-shipping.response.json':'compare.response.json',out),JSON.stringify(compare,null,2)+'\n');
  } finally { await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())); }
}
await run(false);await run(true);
