import { knowledgeHash, readApprovedKnowledge, type ApprovedKnowledge } from './approved-memory.ts';
// Only current allowlisted public sources may become review candidates.
// Never accept customer messages, model-generated facts or product prices as memory.
export async function proposeKnowledgeReview(sources:readonly ApprovedKnowledge[], limit=50) {
 const approved=await readApprovedKnowledge(sources);
 const known=new Set(approved.map(s=>s.id));
 const seen=new Set<string>();
 const candidates=[];
 for(const source of sources){
  if(known.has(source.id)||seen.has(source.id)||!source.text.trim()||!source.url.startsWith('/')||source.url.startsWith('//'))continue;
  seen.add(source.id);
  candidates.push({id:source.id,title:source.title,url:source.url,sourceHash:knowledgeHash(source)});
 }
 return candidates.slice(0,Math.max(0,Math.min(250,Math.floor(limit)||0)));
}
