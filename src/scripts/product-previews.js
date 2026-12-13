import { smallProductPhoto } from "../lib/catalog-thumbnail.ts";

// Only change the displayed photo, never the cart item or zoom URL.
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

// Handle a missing derivative once, including images added by cart re-renders.
function restorePhoto(img) {
  if (!(img instanceof HTMLImageElement)) return;
  const original = img.dataset.previewOriginal;
  if (original) {
    delete img.dataset.previewOriginal;
    img.src = original;
    return;
  }
  const source = img.parentElement?.querySelector(":scope > source[data-mobile-preview]");
  if (source && img.currentSrc !== img.src) source.remove();
}

if (typeof document !== "undefined") {
  document.addEventListener("error", event => restorePhoto(event.target), true);
  // A server-rendered thumbnail can fail before this module loads.
  for (const img of document.querySelectorAll("img[data-preview-original], source[data-mobile-preview] + img")) {
    if (img.complete && !img.naturalWidth) restorePhoto(img);
  }
}
