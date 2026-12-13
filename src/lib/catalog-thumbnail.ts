// Optimized previews of the largest catalogue images. Changed URLs fall back to the original.
const images = new Map<string,string>([
  ["https://www.coloriq.store/wp-content/uploads/2026/04/14049-v7-50a51616b9bd534a97545292612217b8.jpg","96716938c1342af2"],
  ["https://www.coloriq.store/wp-content/uploads/2026/04/15048-v7-21d7dc3abf92b2e811cff29fe1e7d3a1.jpg","c34b119e68bedd94"],
  ["https://www.coloriq.store/wp-content/uploads/2026/09/canon-set-set-can-pfi-106-ren-12pk.png","a45bb3bb0b09a305"],
  ["https://www.coloriq.store/wp-content/uploads/2026/09/hp-universal-ink-3000005.png","8e16cf1cd9348d72"],
  ["https://www.coloriq.store/wp-content/uploads/2026/09/hp-universal-ink-3000012.png","aa11324a66fe15cf"],
  ["https://www.coloriq.store/wp-content/uploads/2026/09/tm-hp02-20260911-43892-cf210x-black.png","4ca3216763cb37ac"],
  ["https://www.coloriq.store/wp-content/uploads/2026/09/tm-hp02-20260911-43896-cf211a-cyan.png","4dafa3a1a7740838"],
  ["https://www.coloriq.store/wp-content/uploads/2026/09/tm-hp02-20260911-43900-cf212a-yellow.png","0e3f93db8761c729"],
  ["https://www.coloriq.store/wp-content/uploads/2026/09/tm-hp02-20260911-43904-cf213a-magenta.png","2127b6c6576926ac"],
  ["https://www.coloriq.store/wp-content/uploads/2026/09/tm-hp02-20260911-44063-cf360x-black.png","37ccc5193f3f5c63"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/canon-crg-067-black-original-5102c002-20261028.jpg","bd4e67fd3e922444"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/canon-crg-067-cmyk-kompatibilna-sada-20261028-v2.png","30ab70aca44f1138"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/canon-crg-067-cyan-original-5101c002-20261028.jpg","0d2c366418bff116"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/canon-crg-067h-cmyk-kompatibilna-sada-20261028-v2.png","ee06000adc67d909"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/hp-sada-53648-v3.png","f1173b313ab2c4b9"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/hp-v2-37596.png","bd81b8f66899f323"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/hp-v2-37597.png","1be2aaa1c04116be"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/hp-v2-37598.png","cec451cab85c52af"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/hp-v2-37599.png","c96e279eb843f6f0"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/hp-v2-43901.png","71bce84acf25fd78"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/hp-v2-43905.png","07ef8a65065835bb"],
  ["https://www.coloriq.store/wp-content/uploads/2026/10/hp-v2-sada-305x.png","c6794f07e57428dd"],
  ["https://www.coloriq.store/wp-content/uploads/2026/11/TM_BROTHER_TN910BK_KOMPATIBILNY_20261127.png","094738b777354755"],
  ["https://www.coloriq.store/wp-content/uploads/2026/11/TM_BROTHER_TN910C_KOMPATIBILNY_20261127.png","09e8fb864302d3a4"],
  ["https://www.coloriq.store/wp-content/uploads/2026/11/TM_BROTHER_TN910M_KOMPATIBILNY_20261127.png","ce875a91eef9c9ae"],
  ["https://www.coloriq.store/wp-content/uploads/2026/11/brother-lc1280-C-20261128.png","58e0e78a7d8381b7"],
  ["https://www.coloriq.store/wp-content/uploads/2026/11/brother-lc1280-M-20261128.png","713607794a9b7051"],
  ["https://www.coloriq.store/wp-content/uploads/2026/11/brother-lc1280-Y-20261128.png","eba9c57beef1a235"],
  ["https://www.coloriq.store/wp-content/uploads/2026/11/brother-lc225xly-zlta-kompatibilna-atramentova-napln.png","a0aaa1a5ffa55774"],
  ["https://www.coloriq.store/wp-content/uploads/2026/11/canon-drum051-kompatibilny-20261111.png","d7873def4599f8c3"]
]);
export function catalogThumbnail(source: string) {
  const hash = images.get(source);
  return hash ? "/images/rows/" + hash + ".webp" : undefined;
}

// Older square Woo exports have a 300px derivative. Other uploads can use
// different aspect ratios and filenames, so never guess those URLs.
export function smallProductPhoto(source: string) {
  const local = catalogThumbnail(source);
  if (local) return local;
  if (/^https:\/\/www\.coloriq\.store\/wp-content\/uploads\/\d{4}\/\d{2}\/[\w-]+-v7-[a-f0-9]{32}\.jpg$/.test(source)) {
    return source.slice(0, -4) + "-300x300.jpg";
  }
  return undefined;
}
