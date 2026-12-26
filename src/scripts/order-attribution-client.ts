import {ATTRIBUTION_KEY, captureTouch, normalizeAttribution, updateAttribution} from '../lib/order-attribution.ts';

const CONSENT = 'tm_cookie_consent_v10';
function read(key:string):unknown {try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}}
function allowed(){const v=read(CONSENT) as {analytics?:boolean;necessary?:boolean}|null;return v?.analytics===true&&v.necessary===true;}
function remove(){try{localStorage.removeItem(ATTRIBUTION_KEY);}catch{}}
let processed=false;
let inMemory:unknown;
function capture(){
  if(!allowed()){remove();inMemory=undefined;processed=false;return;}
  if(processed)return;
  processed=true;
  const device= /iPad|tablet/i.test(navigator.userAgent)?'tablet':/Mobi|iPhone|Android/i.test(navigator.userAgent)?'mobile':'desktop';
  const touch=captureTouch(location.href,document.referrer,Date.now(),device);
  const updated=updateAttribution(read(ATTRIBUTION_KEY),touch);
  inMemory=updated;
  try {if(updated.status==='observed')localStorage.setItem(ATTRIBUTION_KEY,JSON.stringify(updated));else remove();}catch{}
}

export function checkoutAttribution(){
  if(!allowed()){remove();inMemory=undefined;return undefined;}
  capture();
  return normalizeAttribution(read(ATTRIBUTION_KEY)||inMemory,true);
}
if(typeof window!=='undefined'){
  capture();
  window.addEventListener('tm:cookies',capture);
  window.addEventListener('storage',e=>{if(e.key===CONSENT&&!allowed()){remove();inMemory=undefined;processed=false;}});
  window.addEventListener('pageshow',e=>{if(e.persisted&&!allowed()){remove();inMemory=undefined;processed=false;}});
}
