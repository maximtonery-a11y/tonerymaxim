class AiResponseError extends Error {retryAfter?:number}
const unavailable='Teraz sa mi nepodarilo načítať odpoveď. Skúste otázku odoslať znova.';

/** Proxies can return plain text or HTML instead of our JSON envelope. */
export async function readAiJson(response:Response){
  if(response.status>=500)throw new AiResponseError(unavailable);
  if(response.status===429){
    const delay=Number(response.headers.get('Retry-After'));
    const seconds=Number.isSafeInteger(delay)&&delay>0&&delay<=3600?delay:0;
    const error=new AiResponseError(seconds
      ? 'Ďalší pokus o '+Math.floor(seconds/60)+' min '+seconds%60+' s.'
      : 'Prosím, chvíľu počkajte a skúste otázku odoslať znova.');
    error.retryAfter=seconds;
    throw error;
  }
  const data=await response.json().catch(()=>{throw new AiResponseError(unavailable);});
  if(!data||typeof data!=='object'||Array.isArray(data))throw new AiResponseError(unavailable);
  return data;
}
export function aiRequestErrorMessage(error:unknown,fallback=unavailable){
  return error instanceof AiResponseError?error.message:fallback;
}
