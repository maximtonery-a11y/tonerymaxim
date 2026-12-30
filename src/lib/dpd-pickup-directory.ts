/** DPD's documented public Pickup directory. No customer data is sent upstream. */
const DIRECTORY_URL = "https://pickup.dpd.cz/api/getAll?country=703&lang=sk";
const TTL = 60 * 60_000;
const FAILURE_TTL = 30_000;
const MAX_BYTES = 12 * 1024 * 1024;
type Point = {
  id: string; name: string; type: "locker" | "parcelshop";
  location: { address: { street: string; zip: string; city: string; country: "SK" }; coordinates?: { latitude: number; longitude: number } };
  paymentOptions: { codAllowed: boolean };
  pickupPointResult: string;
};
type Entry = { point: Point; city: string; zip: string; search: string };
const clean = (value: unknown, length = 160) => typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, length) : "";
const searchText = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function parseDpdDirectory(payload: unknown): Entry[] {
  const data = payload as { status?: unknown; data?: { items?: unknown } };
  if (data?.status !== "ok" || !Array.isArray(data.data?.items) || data.data.items.length > 20000) throw new Error("Invalid DPD directory");
  const entries = new Map<string, Entry>();
  for (const raw of data.data.items) {
    if (!raw || Number(raw.country_id) !== 703 || Number(raw.pickup_allowed) !== 1) continue;
    const id = clean(raw.id, 80), name = clean(raw.company), city = clean(raw.city, 100), zip = clean(raw.postcode, 10).replace(/\s/g,"");
    const streetName = clean(raw.street), house = clean(raw.house_number, 30);
    const street = house && !streetName.endsWith(" " + house) && streetName !== house ? (streetName + " " + house).trim() : streetName;
    const type = raw.pickup_network_type === "dpd_box" ? "locker" : raw.pickup_network_type === "pickup_point" ? "parcelshop" : null;
    const latitude = Number(raw.latitude), longitude = Number(raw.longitude);
    if (!/^SK[A-Z0-9-]+$/i.test(id) || !name || !city || !/^\d{5}$/.test(zip) || !streetName || !type) continue;
    const point: Point = {
      id, name, type, location: { address: { street, zip, city, country: "SK" }, ...(Number.isFinite(latitude) && Number.isFinite(longitude) && latitude>=47 && latitude<=50 && longitude>=16 && longitude<=23 ? {coordinates: { latitude, longitude }} : {}) },
      paymentOptions: { codAllowed: Number(raw.cod_allowed) === 1 },
      pickupPointResult: `${id}, ${street}, ${zip} ${city} SK`,
    };
    entries.set(id, { point, city: searchText(city), zip, search: searchText([city, zip, name, street, id].join(" ")) });
  }
  if (!entries.size) throw new Error("Empty DPD directory");
  return [...entries.values()];
}

export function searchDpdDirectory(entries: Entry[], query: string, mode: "pickup" | "box") {
  let q = searchText(query.slice(0, 100));
  if (/^\d{3}\s\d{2}$/.test(q)) q=q.replace(" ","");
  if (q.length < 2) return { points: [], count: 0 };
  const tokens=q.split(" ");
  const matched=entries.filter(e => (mode==="box" ? e.point.type==="locker" : e.point.type==="parcelshop") && tokens.every(t => e.search.includes(t)));
  const rank=(e:Entry) => e.zip===q || e.city===q ? 0 : e.city.startsWith(q) || e.zip.startsWith(q) ? 1 : 2;
  matched.sort((a,b)=>rank(a)-rank(b)||a.city.localeCompare(b.city,"sk")||a.point.name.localeCompare(b.point.name,"sk"));
  return { points: matched.slice(0,60).map(e=>e.point), count: matched.length };
}

let cached: { entries: Entry[]; expiresAt: number } | null = null;
let pending: Promise<Entry[]> | null = null;
let failedUntil=0;
export async function getDpdDirectory(): Promise<Entry[]> {
  if (cached && Date.now()<cached.expiresAt) return cached.entries;
  if (Date.now()<failedUntil) throw new Error("DPD directory temporarily unavailable");
  if (pending) return pending;
  pending=(async()=>{
    try {
      const response=await fetch(DIRECTORY_URL,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000),redirect:"error"});
      if(!response.ok || !response.body || Number(response.headers.get("content-length")||0)>MAX_BYTES) throw new Error("DPD directory unavailable");
      const reader=response.body.getReader(), chunks: Uint8Array[]=[];let size=0;
      try {
        for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();throw new Error("DPD directory too large");}chunks.push(value);}
      } finally {reader.releaseLock();}
      const entries=parseDpdDirectory(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      cached={entries,expiresAt:Date.now()+TTL};return entries;
    } catch(error){failedUntil=Date.now()+FAILURE_TTL;throw error;}
  })();
  try{return await pending;}finally{pending=null;}
}
