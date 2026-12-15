// Bare Node tests have no Vite loader for the static public Astro templates.
import { register } from 'node:module';
register('data:text/javascript,'+encodeURIComponent(`
  import { readFile } from 'node:fs/promises';
  export async function load(url,context,next) {
    if(url.startsWith('file:') && url.endsWith('.astro?raw')){
      const text=await readFile(new URL(url),'utf8');
      return {format:'module',source:'export default '+JSON.stringify(text),shortCircuit:true};
    }
    return next(url,context);
  }
`),import.meta.url);
