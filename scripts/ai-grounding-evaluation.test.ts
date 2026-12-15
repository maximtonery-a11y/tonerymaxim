import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluationQuestions } from '../src/lib/ai-grounding/evaluation-questions.ts';
import { retrieveTomasKnowledge } from '../src/lib/ai-grounding/knowledge.ts';
test('100 distinct synthetic questions across ten domains with bounded retrieval',()=>{
 assert.equal(evaluationQuestions.length,100);
 assert.equal(new Set(evaluationQuestions.map(q=>q.question)).size,100);
 assert.equal(new Set(evaluationQuestions.map(q=>q.category)).size,10);
 for(const q of evaluationQuestions){
  const result=retrieveTomasKnowledge(q.question,4);
  assert.ok(result.length<=4,q.question);
  assert.ok(result.every(x=>x.text.length<=4000),q.question);
  assert.equal(new Set(result.map(x=>x.id)).size,result.length,q.question);
 }
});
