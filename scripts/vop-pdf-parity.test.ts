import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { termsSections, termsVersion, termsVersionNote, termsPdfPath, TERMS_LEGACY_PDF } from "../src/data/vop-content.ts";
const sha=(v: string|Buffer)=>createHash("sha256").update(v).digest("hex");
test("both versioned VOP PDFs match the web source and generated binary manifest",()=>{
  const manifest=JSON.parse(readFileSync("public/legal/vop-manifest.json","utf8"));
  for (const active of [false,true]) {
    const version=termsVersion(active);
    const data={version,note:termsVersionNote(active),sections:termsSections(active)};
    const pdf=readFileSync("public/"+termsPdfPath(version));
    assert.equal(pdf.subarray(0,5).toString(),"%PDF-");
    assert.equal(sha(JSON.stringify(data)),manifest[version].source_sha256,"regenerate PDF after copy changes");
    assert.equal(sha(pdf),manifest[version].pdf_sha256);
    assert.equal(data.sections.some(s=>s.id==="maxim-garancia"),active);
  }
  assert.equal(readFileSync("public/"+TERMS_LEGACY_PDF).subarray(0,5).toString(),"%PDF-");
});
