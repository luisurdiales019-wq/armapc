import { emptyAttributes, normalize, type Listing, type StoreAdapter } from '../domain.js';
const checkedAt = '2026-01-01T00:00:00.000Z';
const ram = { ...emptyAttributes(), memoryType:'DDR4', capacityGb:32, moduleCount:2, moduleGb:16, speedMts:3200, latency:16, formFactor:'UDIMM', ecc:false, buffered:false, voltage:1.35, color:'black', rgb:false };
function listing(id:string, store:string, name:string, mpn:string|null, priceCents:number, attributes:Listing['attributes'], category:Listing['category']='ram', inStock:boolean|null=true): Listing {
  return {id,store,name:`${name} [SIMULADO]`,mpn,manufacturer:'ArmaPC Demo',category,attributes,priceCents,inStock,checkedAt,url:`https://example.com/armapc-demo/${id}`,source:'fixture:armapc-demo-v1',simulated:true};
}
export function demoListings(): Listing[] { return [
  listing('demo-kit-a','A','RAM 32 GB DDR4 2 × 16 GB','DEMO-D4-2X16',6500,{...ram}),
  listing('demo-kit-b','B','RAM 32 GB DDR4 2 × 16 GB','DEMO-D4-2X16',6000,{...ram}),
  listing('demo-single-a','A','RAM 32 GB DDR4 1 × 32 GB','DEMO-D4-1X32',6200,{...ram,moduleCount:1,moduleGb:32}),
  listing('demo-ddr5-b','B','RAM 32 GB DDR5 2 × 16 GB','DEMO-D5-2X16',8000,{...ram,memoryType:'DDR5',speedMts:5600,latency:36,voltage:1.25}),
  listing('demo-gpu-a','A','GPU de prueba 8 GB','DEMO-GPU-8',30000,{...emptyAttributes(),chipset:'DEMO-GPU',vramGb:8,color:'black'},'gpu'),
  listing('demo-gpu-b','B','GPU de prueba 8 GB','DEMO-GPU-8',30700,{...emptyAttributes(),chipset:'DEMO-GPU',vramGb:8,color:'black'},'gpu'),
  listing('demo-gpu-c','C','GPU de prueba 8 GB','DEMO-GPU-8',29000,{...emptyAttributes(),chipset:'DEMO-GPU',vramGb:8,color:'black'},'gpu',null),
  listing('demo-gpu-soldout','C','GPU de prueba 8 GB','DEMO-GPU-8',10000,{...emptyAttributes(),chipset:'DEMO-GPU',vramGb:8,color:'black'},'gpu',false),
  // Same 2 × 8 GB DDR4 kit written two ways; store C omits the MPN, latency, voltage and color,
  // so local rules cannot confirm the identity and the pair reaches AdaptionLabs inference.
  listing('demo-ram16-b','B','RAM DDR4 16 GB (2 × 8 GB) 3200 MT/s CL16 negra','DEMO-D4-2X8',3500,{...ram,capacityGb:16,moduleGb:8}),
  listing('demo-ram16-c','C','Kit memoria 16GB DDR4-3200 dos módulos de 8GB',null,3400,{...ram,capacityGb:16,moduleGb:8,latency:null,voltage:null,color:null})
]; }
export function createDemoAdapters(unknownShipping=false): StoreAdapter[] {
  return ['A','B','C'].map(id=>({id, async catalog(){return demoListings().filter(x=>x.store===id);},async shippingCents(city:string){
    if(normalize(city)!=='machala' || id==='C' || (id==='B' && unknownShipping)) return null;
    return id==='A' ? 1200 : 1000;
  }}));
}
