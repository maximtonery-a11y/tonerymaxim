import { knowledgeHash, readApprovedKnowledge, replaceApprovedKnowledge, type ApprovedKnowledge } from './approved-memory.ts';
import { proposeKnowledgeReview } from './knowledge-review.ts';

// Operator workflow, deliberately not exposed to the public chat or model.
// The source provider must be the fixed public-page registry.
export async function reviewPublicKnowledge(sources:readonly ApprovedKnowledge[]) {
 return {approved: (await readApprovedKnowledge(sources)).map(s=>({id:s.id,title:s.title,url:s.url,sourceHash:knowledgeHash(s)})), candidates:await proposeKnowledgeReview(sources,250)};
}
export async function approveReviewedSources(sources:readonly ApprovedKnowledge[], reviewed:readonly {id:string;sourceHash:string}[]) {
 const byId=new Map(sources.map(s=>[s.id,s]));
 const ids=new Set((await readApprovedKnowledge(sources)).map(s=>s.id));
 for(const item of reviewed){
  const source=byId.get(item.id);
  if(!source||knowledgeHash(source)!==item.sourceHash)throw Error('Source changed or not found; review again');
  ids.add(item.id);
 }
 await replaceApprovedKnowledge([...ids],sources);
}
export async function revokeReviewedSource(sources:readonly ApprovedKnowledge[], id:string) {
 const current=await readApprovedKnowledge(sources);
 await replaceApprovedKnowledge(current.filter(s=>s.id!==id).map(s=>s.id),sources);
}
