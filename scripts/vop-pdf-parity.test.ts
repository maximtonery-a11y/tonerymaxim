import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { termsSections, termsVersion, termsVersionNote, termsPdfPath, TERMS_LEGACY_PDF, TERMS_MAXIM_V1_VERSION, TERMS_MAXIM_V2_VERSION } from "../src/data/vop-content.ts";
const sha=(v: string|Buffer)=>createHash("sha256").update(v).digest("hex");
test("both versioned VOP PDFs match the web source and generated binary manifest",()=>{
  const manifest=JSON.parse(readFileSync("public/legal/vop-manifest.json","utf8"));
  for (const [active,version] of [[false,termsVersion(false)],[true,TERMS_MAXIM_V1_VERSION],[true,TERMS_MAXIM_V2_VERSION],[true,termsVersion(true)]] as const) {
    const data={version,note:termsVersionNote(active,version),sections:termsSections(active,version)};
    const pdf=readFileSync("public/"+termsPdfPath(version));
    assert.equal(pdf.subarray(0,5).toString(),"%PDF-");
    assert.equal(sha(JSON.stringify(data)),manifest[version].source_sha256,"regenerate PDF after copy changes");
    assert.equal(sha(pdf),manifest[version].pdf_sha256);
    assert.equal(data.sections.some(s=>s.id==="maxim-garancia"),active);
  }
  assert.equal(readFileSync("public/"+TERMS_LEGACY_PDF).subarray(0,5).toString(),"%PDF-");
});
