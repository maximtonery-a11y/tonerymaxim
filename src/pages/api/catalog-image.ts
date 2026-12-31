import type { APIRoute } from 'astro';
import { readCatalogImageBackup } from '../../lib/catalog-image-audit.ts';
export const prerender=false;
export const GET:APIRoute=async({url})=>{
  const photo=await readCatalogImageBackup(url.searchParams.get('url'));
  if(!photo) return new Response(null,{status:404,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  return new Response(new Uint8Array(photo.bytes),{headers:{'Content-Type':photo.mime,'Content-Length':String(photo.bytes.length),'Cache-Control':'public, max-age=3600, stale-while-revalidate=86400','X-Content-Type-Options':'nosniff'}});
};
