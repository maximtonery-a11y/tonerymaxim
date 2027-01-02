import type { APIRoute } from "astro";
import { timingSafeEqual } from "node:crypto";
import { wooRequest } from "../../lib/woo-client";
import { validEmail, validId } from "../../lib/review-policy";
import { reviewObjectionInfo, rememberManualReviewObjection } from "../../lib/review-invitations";
import { hasMarketingObjection } from "../../lib/newsletter";
export const prerender=false;
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"private, no-store"}});
type Review = {id:number,product_id:number,rating:number,status:string,review:string,verified:boolean};
export const POST:APIRoute=async({request})=>{
 const key=process.env.TM_REVIEW_ADMIN_KEY||"",auth=Buffer.from(request.headers.get("authorization")||""),expected=Buffer.from("Bearer "+key);
 // Isolated admin credential. The pilot and sender credentials cannot authorize administration.
 if(key.length<32||key===process.env.TM_REVIEW_BRIDGE_KEY||auth.length!==expected.length||!timingSafeEqual(auth,expected))return reply({},404);
 if(!request.headers.get("content-type")?.startsWith("application/json")||Number(request.headers.get("content-length"))>4096)return reply({},400);
 try{
   const raw=await request.text();if(raw.length>4096)return reply({},400);const b=JSON.parse(raw);
   if(["lookup","block"].includes(b?.action)){
     const email=typeof b.email==="string"?b.email.trim().toLowerCase():"";if(!validEmail(email))return reply({},400);
     if(b.action==="block"&&!await rememberManualReviewObjection(email))return reply({},503);
     const info=await reviewObjectionInfo(email),marketing=await hasMarketingObjection(email);
     return reply({blocked:info.blocked||marketing,sources:[...info.sources,...(marketing?[{source:"Priamy marketing",at:null}]:[])]});
   }
   if(b.action==="list"){
     if(!validId(b.page)||b.page>100)return reply({},400);
     const items=await wooRequest<Review[]>("/products/reviews",{cache:"no-store",query:{context:"edit",status:"all",page:b.page,per_page:20,orderby:"date",order:"desc",_fields:"id,product_id,rating,status,review,verified"}});
     if(!Array.isArray(items))throw Error("Bad response");
     return reply({rows:items.filter(r=>validId(r.id)&&validId(r.product_id)).map(r=>({id:r.id,product:r.product_id,rating:r.rating,status:r.status,verified:r.verified,text:String(r.review||"").replace(/<[^>]*>/g,"").slice(0,2000)})),more:items.length===20});
   }
   if(b.action==="moderate"){
     if(!validId(b.id)||!["hold","approved"].includes(b.decision))return reply({},400);
     const saved=await wooRequest<Review>("/products/reviews/"+b.id,{method:"PUT",body:{status:b.decision}});
     if(saved.id!==b.id||!(b.decision==="hold"?["hold","unapproved"].includes(saved.status):saved.status===b.decision))return reply({},503);
     return reply({ok:true,id:saved.id,status:saved.status});
   }
   return reply({},400);
 }catch{return reply({},503);}
};
