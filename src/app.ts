import express, { type ErrorRequestHandler } from 'express';
import { z } from 'zod';
import { ApiError } from './domain.js';
import { ArmaPCService } from './service.js';
import { Catalog } from './catalog.js';
import { createDemoAdapters } from './adapters/demo.js';
import { createLiveAdapters } from './adapters/stores.js';
import type { RemoteMatcher } from './adaption/matcher.js';
const city=z.string().trim().min(1).max(100);
const searchSchema=z.object({query:z.string().trim().min(1).max(2000),city:city.optional(),ownedParts:z.array(z.object({category:z.string().trim().min(1).max(50),description:z.string().trim().min(1).max(500)}).strict()).max(20).default([])}).strict();
const compareSchema=z.object({productIds:z.array(z.string().min(1).max(100)).min(1).max(5).refine(ids=>new Set(ids).size===ids.length,'Una unidad por producto; no repitas IDs.'),city}).strict();
export function createService(mode:'demo'|'live'='demo',unknownShipping=false,ttl=300000,matcher?:RemoteMatcher) {return new ArmaPCService(mode,new Catalog(mode==='demo' ? createDemoAdapters(unknownShipping) : createLiveAdapters(),ttl),matcher);}
export function createApp(service:ArmaPCService=createService()) {
  const app=express();app.disable('x-powered-by');app.use(express.json({limit:'32kb'}));
  app.get('/health',(_req,res)=>res.json({status:'ok',mode:service.mode,stores:service.catalog.adapters.map(a=>a.id)}));
  app.post('/api/search',async(req,res)=>{const body=searchSchema.parse(req.body);res.json(await service.search(body.query,body.city??'',body.ownedParts));});
  app.post('/api/compare',async(req,res)=>{const body=compareSchema.parse(req.body);res.json(await service.compare(body.productIds,body.city));});
  app.use((_req,res)=>{res.status(404).json({error:{code:'NOT_FOUND',message:'Ruta no encontrada.'}});});
  const errorHandler:ErrorRequestHandler=(error,_req,res,_next)=>{
    if(error instanceof z.ZodError){res.status(400).json({error:{code:'INVALID_REQUEST',message:'Solicitud inválida.',details:error.issues}});return;}
    if(error instanceof ApiError){res.status(error.status).json({error:{code:error.code,message:error.message}});return;}
    if(error?.type==='entity.parse.failed' || error?.type==='entity.too.large'){res.status(error.type==='entity.too.large'?413:400).json({error:{code:'INVALID_BODY',message:'JSON inválido o cuerpo demasiado grande.'}});return;}
    console.error('Request failed:',error instanceof Error ? error.message : 'Unknown error');res.status(500).json({error:{code:'INTERNAL_ERROR',message:'No se pudo procesar la solicitud.'}});
  };
  app.use(errorHandler);return app;
}
