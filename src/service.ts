import { ApiError, type Intent, type Listing, type OwnedPart, usd } from './domain.js';
import { Catalog } from './catalog.js';
import { extractIntent, gpuChipset } from './intent.js';
import { cpuModel } from './adaption/references.js';
import { checkCompatibility } from './compatibility.js';
import { matchProducts, type MatchDecision } from './matching.js';
import type { RemoteMatcher } from './adaption/matcher.js';
import { createMatcherFromEnv } from './adaption/config.js';
export class ArmaPCService {
  constructor(public mode:'demo'|'live',public catalog:Catalog,private matcher:RemoteMatcher=createMatcherFromEnv()){}
  async search(query:string,city:string,ownedParts:OwnedPart[]) {
    const extraction=await extractIntent(query,city);const intent=extraction.intent;
    if(!intent.city) throw new ApiError(400,'CITY_REQUIRED','Indica la ciudad de entrega.');
    const warnings=[...extraction.warnings,...intent.unsupportedConstraints];
    if(intent.category==='pc' || intent.category==='unknown') warnings.push('Resultados parciales: no se propone una PC completa ni se valida el conjunto.');
    // Rules first; AdaptionLabs is only asked about plausible pairs among this search's results.
    const decisions:MatchDecision[]=[];
    const groups=await this.catalog.groups(this.matcher.forSearch(decisions,l=>this.matches(l,intent)));
    const selected=groups.filter(g=>g.listings.some(l=>this.matches(l,intent)));
    const shown=new Set(selected.flatMap(g=>g.listings.map(l=>l.id)));
    const matchingDecisions=decisions.filter(d=>d.listingIds.some(id=>shown.has(id)));
    const products=await Promise.all(selected.map(async g=>{
      const p=g.listings[0], compatibility=checkCompatibility(p,ownedParts);
      const evidence=matchProducts(p,p);
      const inferred=g.via==='remote'||g.via==='cache' ? matchingDecisions.find(d=>d.label==='same'&&d.source===g.via&&g.listings.some(l=>l.id===d.listingIds[0])) : undefined;
      return {id:g.id,name:p.name,category:p.category,mpn:p.mpn,manufacturer:p.manufacturer,attributes:p.attributes,
        compatibility:compatibility.compatibility,reason:compatibility.reason,compatibilityDetails:{checked:compatibility.checked,pending:compatibility.pending},
        matching:{label:g.listings.length>1 ? 'same' : evidence.label==='uncertain' ? 'uncertain' : 'same',reasons:inferred ? [inferred.reason] : evidence.reasons,unknownAttributes:evidence.unknownAttributes,source:g.via ?? 'rules',requestId:g.requestId ?? null},
        offers:await Promise.all(g.listings.map(async l=>({id:l.id,store:l.store,priceUsd:usd(l.priceCents),shippingUsd:usd(await this.catalog.shipping(l.store,intent.city,[l])),inStock:l.inStock,checkedAt:l.checkedAt,url:l.url,source:l.source,simulated:l.simulated,imageUrl:l.imageUrl ?? null}))) };
    }));
    return {mode:this.mode,products,intent,extractor:extraction.extractor,warnings:[...warnings,...this.catalogWarnings()],matchingDecisions};
  }
  /** Stores the catalog could not read: their offers are missing from these results. */
  private catalogWarnings() {return this.catalog.unavailableStores().map(id=>`No se pudo consultar la tienda ${id}; los resultados no incluyen sus precios.`);}
  private matches(l:Listing,i:Intent) {
    if(i.category!=='pc' && i.category!=='unknown' && l.category!==i.category) return false;
    if(i.capacityGb!==null && (l.category==='ram' ? l.attributes.capacityGb : l.category==='gpu' ? l.attributes.vramGb : null)!==i.capacityGb) return false;
    if(i.memoryType!==null && l.attributes.memoryType!==i.memoryType) return false;
    if(i.moduleCount!==null && l.attributes.moduleCount!==i.moduleCount) return false;
    if(i.maxPriceUsd!==null && (l.priceCents===null || l.priceCents>Math.round(i.maxPriceUsd*100))) return false;
    if(i.family!==null && !(l.category==='cpu' && [' ','-'].some(sep=>cpuModel(l.name)?.startsWith(i.family+sep)))) return false;
    if(i.model!==null && (l.category==='cpu' ? cpuModel(l.name) : l.category==='gpu' ? gpuChipset(l.name) : null)!==i.model) return false;
    return true;
  }
  async compare(productIds:string[],city:string) {
    // Cache only: compare must rebuild the groups (and product ids) the search returned.
    const groups=await this.catalog.groups(this.matcher.cacheOnly());
    const requested=productIds.map(id=>{const g=groups.find(g=>g.id===id);if(!g) throw new ApiError(404,'PRODUCT_NOT_FOUND',`Producto desconocido o catálogo actualizado: ${id}. Repite la búsqueda.`);return g;});
    const candidates=requested.map(g=>g.listings.filter(l=>l.inStock!==false));
    const count=candidates.reduce((n,c)=>n*c.length,1);
    if(count>10000) throw new ApiError(422,'CART_TOO_COMPLEX','La comparación supera 10000 combinaciones; reduce el carrito.');
    const combos:Listing[][]=[];
    function visit(index:number,cart:Listing[]) {if(index===candidates.length){combos.push(cart);return;}for(const l of candidates[index])visit(index+1,[...cart,l]);}
    visit(0,[]);
    const quotes=new Map<string,Promise<number|null>>();
    const options=[],pendingOptions=[];
    for(const cart of combos) {
      const byStore=new Map<string,Listing[]>();for(const l of cart)byStore.set(l.store,[...(byStore.get(l.store)||[]),l]);
      const shipping=[];
      for(const [store,listings] of byStore) {
        const key=JSON.stringify([store,city,listings.map(l=>l.id).sort()]);
        if(!quotes.has(key)) quotes.set(key,this.catalog.shipping(store,city,listings));
        shipping.push(await quotes.get(key)!);
      }
      const shippingComplete=shipping.every(c=>c!==null);
      const shippingCents=shippingComplete ? shipping.reduce<number>((sum,c)=>sum+c!,0) : null;
      const subtotal=cart.every(l=>l.priceCents!==null) ? cart.reduce((sum,l)=>sum+l.priceCents!,0) : null;
      const stockComplete=cart.every(l=>l.inStock===true);
      const option={offerIds:cart.map(l=>l.id),subtotalUsd:usd(subtotal),shippingUsd:usd(shippingCents),totalUsd:subtotal!==null && shippingCents!==null ? usd(subtotal+shippingCents) : null,shippingComplete,stockComplete,status:stockComplete && shippingComplete && subtotal!==null ? 'purchasable' : 'pending',pendingReasons:[...(!stockComplete ? ['stock'] : []),...(!shippingComplete ? ['shipping'] : []),...(subtotal===null ? ['price'] : [])]};
      if(option.status==='purchasable')options.push(option);else pendingOptions.push(option);
    }
    options.sort((a,b)=>a.totalUsd!-b.totalUsd! || a.offerIds.join().localeCompare(b.offerIds.join()));
    return {mode:this.mode,options,pendingOptions,warnings:[...(count===0 ? ['No hay una combinación disponible para todos los productos.'] : []),...this.catalogWarnings()],pricingScope:'Precios publicados más envío confirmado. No incluye cargos de checkout no publicados.'};
  }
}
