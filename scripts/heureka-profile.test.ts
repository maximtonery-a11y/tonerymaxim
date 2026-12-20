import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseHeurekaProfile, parseHeurekaWidget, validProfile, newestProfile, PROFILE_MAX_AGE, HEUREKA_PROFILE_URL, HEUREKA_WIDGET_URL, VERIFIED_PROFILE_SNAPSHOT } from "../src/lib/heureka-profile.ts";
import { heurekaDisplay } from "../src/lib/heureka-display.ts";

const NOW = Date.parse("2026-12-20T13:00:00Z");
const profileHtml = (count = "1&nbsp;327", rating = "4,8") => '<nav>Recenzie <span>' + count + '</span></nav><strong class="c-shop-detail-recommendation__percentage">100</strong> zákazníkov odporúča <div>' + rating + '</div> celková spokojnosť s obchodom';

test("profile parser requires labelled overall rating and count, preserves independent recommendation", () => {
  const profile = parseHeurekaProfile(profileHtml(), NOW);
  assert.deepEqual(profile, {source: HEUREKA_PROFILE_URL, count: 1327, rating: 4.8, recommendation: 100, verifiedAt: new Date(NOW).toISOString()});
  assert.equal(parseHeurekaProfile("Recenzie 123; 5/5 from customer", NOW), null);
  assert.equal(parseHeurekaProfile("4,8 celková spokojnosť s obchodom", NOW), null);
  assert.equal(parseHeurekaProfile(profileHtml("0"), NOW), null);
  assert.equal(parseHeurekaProfile(profileHtml("123", "15"), NOW), null);
  assert.equal(parseHeurekaProfile(profileHtml("1&#160;400", "4,9"), NOW)?.count,1400);
  assert.equal(parseHeurekaProfile(profileHtml("1400", "4,9").replace('class="c-shop-detail-recommendation__percentage"', ""), NOW), null);
});

// Minimal fixture retains the actual labelled elements of the official Slovak
// embed response verified for Tonerymaxim on 20.12.2026. Other service ratings
// must never be treated as the overall score.
const widgetHtml = (count = "1327", rating = "4.8", percent = "100") => `<div id="widget">
  <div id="reviews-logo"><a href="${HEUREKA_PROFILE_URL}?e=reviews&p=left" class="text">${count} recenzií</a></div>
  <div id="recomend"><span class="high-rating">${percent} %</span><div class="descr">zákazníkov by odporúčalo obchod svojim známym</div></div>
  <div id="shop-rating"><ul class="tstars"><li class="eval"><span class="first"><strong>celkové hodnotenie</strong></span>
  <span class="rating"><span class="hidden">Hodnotenie: ${rating} hviezdičky z 5</span><span class="over" title="Hodnotenie: ${rating} hviezdičky z 5"><span></span></span></span></li>
  <li><span class="title">dodacia lehota</span><span class="rating"><span class="hidden">Hodnotenie: 5.0 hviezdičky z 5</span></span></li></ul></div></div>`;

test("official widget parser reads Tonerymaxim count, overall score and recommendations, not secondary scores", () => {
  assert.deepEqual(parseHeurekaWidget(widgetHtml(),NOW), {...parseHeurekaProfile(profileHtml(),NOW), retrievedFrom:"widget"});
  assert.equal(parseHeurekaWidget(widgetHtml("1&nbsp;401","4,9","98"),NOW)?.count,1401);
  assert.equal(parseHeurekaWidget(widgetHtml("1401","4,9","0"),NOW)?.recommendation,0);
  assert.equal(parseHeurekaWidget(widgetHtml().replace("tonerymaxim-sk/recenze/", "other-shop/recenze/"),NOW),null);
  assert.equal(parseHeurekaWidget(widgetHtml().replace(HEUREKA_PROFILE_URL,"https://example.com/tonerymaxim-sk/recenze/"),NOW),null);
  assert.equal(parseHeurekaWidget(widgetHtml().replace("celkové hodnotenie","dodacia lehota"),NOW),null);
  assert.equal(parseHeurekaWidget(widgetHtml("1401","","100"),NOW),null);
  assert.equal(parseHeurekaWidget(widgetHtml("1401","4.8",""),NOW),null);
  assert.equal(parseHeurekaWidget(widgetHtml("1401","4.8","101"),NOW),null);
  assert.equal(parseHeurekaWidget(widgetHtml("0","4.8","100"),NOW),null);
  assert.equal(parseHeurekaWidget("<script>"+widgetHtml()+"</script>",NOW),null);
  assert.equal(parseHeurekaWidget("<html>Access denied</html>",NOW),null);
});

test("only the newest valid complete profile can replace the last observation", () => {
  const profile = parseHeurekaProfile(profileHtml("1401","4,9"), NOW)!;
  assert.equal(newestProfile([VERIFIED_PROFILE_SNAPSHOT, profile], NOW), profile);
  assert.equal(newestProfile([profile, {...profile, count: 0}, {...profile, verifiedAt: new Date(NOW+1).toISOString()}], NOW), profile);
  assert.equal(validProfile(profile, NOW+PROFILE_MAX_AGE), false);
  assert.equal(newestProfile([profile], NOW+PROFILE_MAX_AGE), null);
});

test("display labels a dated profile, never mixes it with the export sample, and expires it", () => {
  const data = {ok:true, source:"heureka" as const, recommendationPercent: 100, averageRating:4.8, reviewCount:1327,
    exportSample:{rating:4.6,count:496}, reviews:[], updatedAt:new Date(NOW).toISOString(),
    profileStatus:"cached" as const, profileVerifiedAt:new Date(NOW).toISOString(), profileDiagnostic:"http-403"};
  assert.equal(heurekaDisplay(data,NOW).score,"4,8/5");
  assert.match(heurekaDisplay(data,NOW).detail,/1\s327 recenzií · stav 20\.\s*12\.\s*2026/);
  assert.equal(heurekaDisplay({...data,profileStatus:"live"},NOW).detail,"Recenzie obchodu ("+(1327).toLocaleString("sk-SK")+")");
  const expired=heurekaDisplay(data,NOW+PROFILE_MAX_AGE);
  assert.equal(expired.score,"4,6/5");
  assert.match(expired.detail,/vzorka 496/);
  assert.equal(expired.recommendation,"");
  assert.equal(heurekaDisplay({...data,exportSample:null},NOW+PROFILE_MAX_AGE).score,"Heureka");
});

test("live fallback, persistence, failed refresh and expiry preserve source and do not block SSR", async () => {
  const own = await mkdtemp(join(tmpdir(),"tm-heureka-test-"));
  const oldFetch = globalThis.fetch, oldNow = Date.now, oldKey = process.env.HEUREKA_SECRET_KEY, oldRoot = process.env.TM_PERSISTENT_DATA_DIR;
  let clock=NOW, mode="widget", requests=0;
  const urls: string[]=[];
  try {
    process.env.TM_PERSISTENT_DATA_DIR=own;
    process.env.HEUREKA_SECRET_KEY="test-key";
    Date.now=()=>clock;
    globalThis.fetch=async (input) => {
      requests++;
      const url=String(input); urls.push(url);
      if (url.includes("export-review")) return new Response("<reviews><review><total_rating>4</total_rating></review></reviews>");
      if(mode==="widget" && url===HEUREKA_WIDGET_URL) return new Response(widgetHtml("1328","4.8","99"));
      if(mode==="alternative" && url.endsWith("/overene")) return new Response(profileHtml("1 400","4,9"));
      if(mode==="partial") return new Response("<div>Recenzie 5000</div>");
      return new Response("denied",{status:403});
    };
    const first = await import(new URL("../src/lib/heureka-reviews.ts?test=1", import.meta.url).href) as typeof import("../src/lib/heureka-reviews.ts");
    const immediate=first.cachedHeureka();
    assert.equal(immediate?.profileStatus,"cached");
    const live=await first.refreshHeureka();
    assert.equal(live.profileStatus,"live");
    assert.equal(live.profileDiagnostic,"verified-widget");
    assert.equal(live.profileSource,"heureka-widget");
    assert.equal(live.reviewCount,1328);
    assert.equal(live.recommendationPercent,99);
    assert.equal(live.exportSample?.count,1);
    assert.equal(requests,2);
    assert.ok(urls.includes(HEUREKA_WIDGET_URL));
    assert.equal(urls.some(url=>url.startsWith(HEUREKA_PROFILE_URL)),false);
    const storedWidget=JSON.parse(await readFile(join(own,"heureka/public-profile.json"),"utf8"));
    assert.deepEqual(storedWidget,parseHeurekaWidget(widgetHtml("1328","4.8","99"),NOW));
    await first.refreshHeureka(); assert.equal(requests,2);
    clock+=31*60_000; mode="alternative";
    const a=await first.refreshHeureka();
    assert.equal(a.profileStatus,"live");
    assert.equal(a.profileDiagnostic,"verified-alternative");
    assert.equal(a.reviewCount,1400);
    assert.equal(a.exportSample?.count,1);
    const persisted=JSON.parse(await readFile(join(own,"heureka/public-profile.json"),"utf8"));
    assert.deepEqual(persisted,parseHeurekaProfile(profileHtml("1 400","4,9"),clock));
    assert.equal(a.profileSource,"heureka-profile");
    assert.equal(requests,6);
    await first.refreshHeureka(); assert.equal(requests,6);
    clock+=31*60_000; mode="partial";
    const b=await first.refreshHeureka();
    assert.equal(b.profileStatus,"cached");
    assert.equal(b.reviewCount,1400);
    assert.equal(b.profileVerifiedAt,a.profileVerifiedAt);
    assert.equal(b.profileDiagnostic,"widget-incomplete-profile,incomplete-profile,incomplete-profile");
    clock+=6*60_000; mode="blocked";
    const restarted=await import(new URL("../src/lib/heureka-reviews.ts?test=2", import.meta.url).href) as typeof import("../src/lib/heureka-reviews.ts");
    const c=await restarted.refreshHeureka();
    assert.equal(c.reviewCount,1400);
    assert.equal(c.profileVerifiedAt,a.profileVerifiedAt);
    assert.equal(c.profileDiagnostic,"widget-http-403,http-403,http-403");
    clock=Date.parse(a.profileVerifiedAt!)+PROFILE_MAX_AGE+1000;
    const d=await restarted.refreshHeureka();
    assert.equal(d.profileStatus,"unavailable");
    assert.equal(d.reviewCount,0);
    assert.equal(d.averageRating,0);
    assert.equal(d.exportSample?.count,1);
  } finally {
    globalThis.fetch=oldFetch; Date.now=oldNow;
    if(oldKey===undefined)delete process.env.HEUREKA_SECRET_KEY; else process.env.HEUREKA_SECRET_KEY=oldKey;
    if(oldRoot===undefined)delete process.env.TM_PERSISTENT_DATA_DIR; else process.env.TM_PERSISTENT_DATA_DIR=oldRoot;
    await rm(own,{recursive:true,force:true});
  }
});

test("existing business landing links to official help and retains form, public schema and discovery", async () => {
  const html=await readFile(new URL("../src/pages/firemna-tlac.astro",import.meta.url),"utf8");
  const category=await readFile(new URL("../src/pages/kompatibilne-tonery.astro",import.meta.url),"utf8");
  for(const path of ["/kompatibilne-tonery","/poradna/tlaciaren-po-vymene-nerozpoznala-toner","/reklamacia-online","/doprava-a-platba","/vyhody-registracie","/hladat-fotkou","/toner-bez-starosti","/registracia","/api/contact"]) assert.ok(html.includes(path),path);
  assert.match(html,/FAQPage/); assert.match(html,/mainEntity:\s*faq\.map/); assert.match(html,/faq\.map\(\(item\) => <details>/);
  assert.match(html,/canonical=\{canonical\}/);
  assert.match(html,/2–3 ks zľavu 10 %.*4 a viac ks zľavu 25 %/);
  assert.match(html,/HeurekaSummary/);
  assert.match(category,/href: "\/firemna-tlac"/);
});
