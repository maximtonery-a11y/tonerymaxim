import type { APIRoute } from 'astro';
import { handleKnowledgeAdmin } from '../../../lib/ai-grounding/knowledge-admin.ts';
import { publicPageKnowledge } from '../../../lib/ai-grounding/public-pages.ts';
export const prerender=false;
const handle:APIRoute=({request})=>handleKnowledgeAdmin(request,publicPageKnowledge,String(process.env.ADMIN_API_SECRET||'').trim());
export const GET=handle;
export const POST=handle;
