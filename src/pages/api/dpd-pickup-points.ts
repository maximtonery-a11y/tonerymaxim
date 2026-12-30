import type { APIRoute } from "astro";
import { getDpdDirectory, searchDpdDirectory } from "../../lib/dpd-pickup-directory.ts";

export const prerender=false;
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
export const GET: APIRoute=async({url})=>{
  const q=(url.searchParams.get("q")||"").trim(), mode=url.searchParams.get("mode");
  if((mode!=="pickup"&&mode!=="box")||q.length>100) return json({ok:false},400);
  if(q.length<2){try{await getDpdDirectory();return json({ok:true,points:[],count:0});}catch{return json({ok:false},503);}}
  try {return json({ok:true,...searchDpdDirectory(await getDpdDirectory(),q,mode)});}
  catch {return json({ok:false,error:"Zoznam DPD sa nepodarilo načítať. Môžete skúsiť mapu."},503);}
};
