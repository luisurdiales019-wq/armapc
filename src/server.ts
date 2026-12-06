import 'dotenv/config';
import { z } from 'zod';
import { createApp, createService } from './app.js';
const env=z.object({MODE:z.enum(['demo','live']).default('demo'),PORT:z.coerce.number().int().min(1).max(65535).default(3001),HOST:z.string().default('127.0.0.1'),CATALOG_TTL_MS:z.coerce.number().int().min(1000).max(3600000).default(300000),DEMO_UNKNOWN_SHIPPING:z.enum(['true','false']).default('false')}).parse(process.env);
const service=createService(env.MODE,env.DEMO_UNKNOWN_SHIPPING==='true',env.CATALOG_TTL_MS);
// Live: download the stores' catalogs now, so the first search does not wait for them.
if(env.MODE==='live')service.catalog.preload();
const server=createApp(service).listen(env.PORT,env.HOST,()=>console.log(`ArmaPC API: http://${env.HOST}:${env.PORT} (${env.MODE})`));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
