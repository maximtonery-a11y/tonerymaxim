import { smallProductPhoto } from "../lib/catalog-thumbnail.ts";
import { catalogImageSource, catalogImageBackupUrl } from "../lib/catalog-image-source.ts";

// Only change the displayed photo, never the cart item or zoom URL identity.
export function previewAttributes(original, escape) {
  const preview = smallProductPhoto(original);
  return preview
    ? `src="${escape(preview)}" data-preview-original="${escape(original)}"`
    : `src="${escape(original)}"`;
}

export function gallerySource(original, escape) {
  const preview = smallProductPhoto(original);
  return preview ? `<source data-mobile-preview media="(max-width: 760px)" srcset="${escape(preview)}">` : "";
}

const UNAVAILABLE = '/images/tm-photo-unavailable.svg';
const DEADLINE = 4500;
const HARD_DEADLINE = 9000;
const BACKUP_DEADLINE = 2500;
const states = new WeakMap();
const missingLabel = 'Fotografia momentálne nedostupná';
let observer;

function originalSource(img) {
  return catalogImageSource(img.dataset.catalogOriginal) || catalogImageSource(img.dataset.previewOriginal) || catalogImageSource(img.getAttribute('src'));
}
function thumbOf(img) { return img.closest('.product-gallery .thumbs button[data-image]'); }
function isProductPhoto(img) { return !!img.closest('.tm-row-photo,.main-image,.woo-product-image,.tm-smart-thumb,.checkout-product-thumb,.tm26-order-product-image,.product-gallery,.cart-item-image,.cart-product-thumb'); }
function refreshThumbs(button) {
  const group = button?.closest('.thumbs');
  if (group) group.hidden = group.querySelectorAll('button:not([hidden])').length < 2;
}
function clear(state) { clearTimeout(state.timer); state.timer = undefined; }
function removeSources(img) {
  if(img.parentElement?.tagName==='PICTURE') img.parentElement.querySelectorAll('source').forEach(source=>source.remove());
  img.removeAttribute('srcset');
}
function updateSrc(img, state, src, stage) {
  clear(state);
  removeSources(img);
  state.stage=stage; state.expected=src;
  img.setAttribute('src',src);
  if(state.visible || thumbOf(img)) arm(img,state);
}
function readyThumb(img,state) {
  const thumb=thumbOf(img); if(!thumb)return;
  thumb.hidden=false;
  thumb.dataset.photoReady='true';
  if(state?.stage==='backup') thumb.dataset.displayImage=img.getAttribute('src');
  else delete thumb.dataset.displayImage;
  refreshThumbs(thumb);
  // When the original image failed and a real sibling becomes available,
  // select that verified same-product image, not an unrelated product.
  const main=thumb.closest('.product-gallery')?.querySelector('.main-image img');
  if(main?.dataset.photoUnavailable==='true') thumb.click();
}
function chooseAvailable(img) {
  const gallery=img.closest('.product-gallery');
  const available=gallery?.querySelector('.thumbs button[data-photo-ready="true"]:not([hidden]):not(.active):not([data-main-failed])');
  if(available) {available.click();return true;}
  return false;
}
function finishFailure(img,state) {
  clear(state); observer?.unobserve(img);
  const thumb=thumbOf(img);
  if(thumb) {
    state.stage='unavailable'; thumb.hidden=true; delete thumb.dataset.photoReady; delete thumb.dataset.displayImage;
    refreshThumbs(thumb);
    // The main image has its own recovery path, so don't switch away from
    // a functioning main photo simply because its derivative failed.
    return;
  }
  if(img.closest('.product-gallery .main-image')) {
    const active=img.closest('.product-gallery')?.querySelector('.thumbs button.active[data-photo-ready="true"]:not([hidden])');
    const preview=active?.querySelector('img');
    const previewSrc=preview?.currentSrc||preview?.src;
    if(state.stage!=='thumbnail' && preview?.naturalWidth>0 && previewSrc && previewSrc!==state.original && previewSrc!==img.src) {
      updateSrc(img,state,previewSrc,'thumbnail'); return;
    }
    if(active) active.dataset.mainFailed='true';
    if(chooseAvailable(img))return;
  }
  delete img.dataset.photoPending;
  img.dataset.photoUnavailable='true';
  img.alt=missingLabel;
  img.title=missingLabel;
  const zoom=img.closest('.main-image')?.querySelector('[data-zoom-image]');
  if(zoom) zoom.hidden=true;
  updateSrc(img,state,UNAVAILABLE,'unavailable');
}
function fail(img,state,deadline=false) {
  if(!img.isConnected || state.stage==='unavailable') return;
  clear(state);
  if(state.stage==='backup' || state.stage==='thumbnail') { finishFailure(img,state);return; }
  // A missing derivative first falls back to the full photograph. For an
  // unresponsive origin don't wait twice: immediately use the local backup.
  const wasPreview = img.getAttribute('src')!==state.original || (img.currentSrc && img.currentSrc!==state.original);
  if(!deadline && state.stage==='initial' && wasPreview) {
    delete img.dataset.previewOriginal;
    updateSrc(img,state,state.original,'original');return;
  }
  updateSrc(img,state,catalogImageBackupUrl(state.original),'backup');
}
// A merely slow origin must not be mistaken for a broken file. At 4.5 s
// probe the verified local copy in parallel without cancelling the original.
// A cold cache never prevents the original from finishing, within 9 seconds.
function probeBackup(img,state) {
  const stage=state.stage;
  const stillPending=()=>img.isConnected && states.get(img)===state && state.stage===stage && !(img.complete&&img.naturalWidth>0);
  const probe=new Image();
  probe.onload=()=>{if(stillPending())updateSrc(img,state,catalogImageBackupUrl(state.original),'backup');};
  probe.onerror=()=>{};
  state.timer=setTimeout(()=>{state.timer=undefined;if(stillPending())finishFailure(img,state);},HARD_DEADLINE-DEADLINE);
  probe.src=catalogImageBackupUrl(state.original);
}
function arm(img,state) {
  if(state.timer || state.stage==='unavailable' || (img.complete && img.naturalWidth>0))return;
  state.timer=setTimeout(()=>{
    state.timer=undefined;
    if(img.isConnected && states.get(img)===state && !(img.complete&&img.naturalWidth>0)) {
      if(state.stage==='backup'||state.stage==='thumbnail') fail(img,state,true);
      else probeBackup(img,state);
    }
  },state.stage==='backup'?BACKUP_DEADLINE:DEADLINE);
}
function loaded(img,state) {
  if(state) {clear(state); observer?.unobserve(img);delete img.dataset.photoPending;}
  if(!state || state.stage!=='unavailable') readyThumb(img,state);
}
function adopt(img) {
  if(!(img instanceof HTMLImageElement))return;
  const original=originalSource(img);
  const thumb=thumbOf(img);
  let state=states.get(img);
  const src=img.getAttribute('src');
  if(state && state.expected===src && (!original || original===state.original)) return state;
  if(state) {clear(state);observer?.unobserve(img);states.delete(img);}
  if(!original) {
    if(thumb && img.complete && img.naturalWidth>0) readyThumb(img);
    if(img.complete && !img.naturalWidth && img.currentSrc && img.getAttribute('src')!==UNAVAILABLE && isProductPhoto(img) && !img.dataset.previewOriginal) {
      if(thumb) {thumb.hidden=true;refreshThumbs(thumb);} else {img.alt=missingLabel;img.title=missingLabel;img.src=UNAVAILABLE;}
    }
    return;
  }
  // Track the original through preview, backup and placeholder substitutions.
  img.dataset.catalogOriginal=original;
  delete img.dataset.photoUnavailable;
  state={original, expected:src, stage:src?.startsWith('/api/catalog-image?')?'backup':'initial',visible:false,timer:undefined};
  states.set(img,state);
  if(img.complete && img.naturalWidth>0) {loaded(img,state);return state;}
  img.dataset.photoPending='true';
  if(thumb) {
    thumb.hidden=true;delete thumb.dataset.photoReady;
    refreshThumbs(thumb);
    // Hidden lazy thumbnails never start downloading, so eager is safe only
    // for the small gallery on the detail page (not the catalogue listing).
    img.loading='eager';state.visible=true;arm(img,state);
  } else if(observer) observer.observe(img);
  else {state.visible=true;arm(img,state);}
  if (img.complete && !img.naturalWidth && img.currentSrc) fail(img,state);
  return state;
}
function scan(node) {
  if(!(node instanceof Element))return;
  if(node instanceof HTMLImageElement)adopt(node);
  for(const image of node.querySelectorAll('img'))adopt(image);
}

if (typeof document !== 'undefined') {
  observer = typeof IntersectionObserver==='function' ? new IntersectionObserver(entries=>{
    for(const entry of entries) if(entry.isIntersecting) {
      const img=entry.target,state=states.get(img);
      if(state) {state.visible=true;arm(img,state);}
      observer.unobserve(img);
    }
  },{rootMargin:'100px'}) : undefined;
  document.addEventListener('load',event=>{
    const img=event.target;
    if(!(img instanceof HTMLImageElement))return;
    const state=states.get(img)||adopt(img);
    if(img.naturalWidth>0)loaded(img,state);
  },true);
  document.addEventListener('error',event=>{
    const img=event.target;
    if(!(img instanceof HTMLImageElement))return;
    const existing=states.get(img);
    if(existing) {fail(img,existing);return;}
    if(originalSource(img)) {adopt(img);return;}
    // Preserve the existing generic fallback for a local preview if its
    // original is not on the Woo image host.
    if(img.dataset.previewOriginal) {const src=img.dataset.previewOriginal;delete img.dataset.previewOriginal;removeSources(img);img.src=src;}
    else if(thumbOf(img)) {const thumb=thumbOf(img);thumb.hidden=true;refreshThumbs(thumb);}
    else if(isProductPhoto(img) && img.getAttribute('src')!==UNAVAILABLE) {removeSources(img);img.alt=missingLabel;img.title=missingLabel;img.src=UNAVAILABLE;}
  },true);
  const mutations=new MutationObserver(records=>{
    for(const record of records) {
      if(record.type==='attributes' && record.target instanceof HTMLImageElement)adopt(record.target);
      else for(const node of record.addedNodes)scan(node);
    }
  });
  mutations.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src']});
  scan(document.documentElement);
}
