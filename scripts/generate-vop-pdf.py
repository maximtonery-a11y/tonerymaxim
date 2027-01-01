#!/usr/bin/env python3
"""Regenerate both VOP PDFs from the same TypeScript content as the storefront.

Requires Node >=22, Python reportlab, lxml and DejaVu Sans fonts.
Run from the repository root; the archived 2026-07-09 PDF is never overwritten.
"""
import json, subprocess, re, hashlib, os
from pathlib import Path
from lxml import html
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, KeepTogether
from xml.sax.saxutils import escape

ROOT=Path(__file__).resolve().parents[1]
src=subprocess.check_output(["node","--experimental-strip-types","--input-type=module","-e",
    "import {termsSections,termsVersion,termsVersionNote} from './src/data/vop-content.ts'; console.log(JSON.stringify([false,true].map(a=>({version:termsVersion(a),note:termsVersionNote(a),sections:termsSections(a)}))))"],cwd=ROOT,text=True)
variants=json.loads(src)
fonts=Path(os.environ.get("TM_PDF_FONTS","/usr/share/fonts/truetype/dejavu"))
pdfmetrics.registerFont(TTFont("TMRegular",str(fonts/"DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("TMBold",str(fonts/"DejaVuSans-Bold.ttf")))
pdfmetrics.registerFontFamily("TMRegular",normal="TMRegular",bold="TMBold",italic="TMRegular",boldItalic="TMBold")
navy=colors.HexColor("#18375d"); green=colors.HexColor("#086a4b")
styles={
 "title": ParagraphStyle("title",fontName="TMBold",fontSize=22,leading=27,spaceAfter=12,textColor=navy),
 "meta":ParagraphStyle("meta",fontName="TMRegular",fontSize=10.4,leading=15,spaceAfter=15,textColor=colors.HexColor("#536277")),
 "h2":ParagraphStyle("h2",fontName="TMBold",fontSize=13.1,leading=17,spaceBefore=8,spaceAfter=4,textColor=navy,keepWithNext=True),
 "h3":ParagraphStyle("h3",fontName="TMBold",fontSize=11.2,leading=15,spaceBefore=7,spaceAfter=5,textColor=green,keepWithNext=True),
 "p":ParagraphStyle("p",fontName="TMRegular",fontSize=10,leading=13.2,spaceAfter=3.5,textColor=colors.HexColor("#253447"),splitLongWords=True),
 "li":ParagraphStyle("li",fontName="TMRegular",fontSize=10,leading=13.2,spaceAfter=2,leftIndent=13,firstLineIndent=-9,textColor=colors.HexColor("#253447"))
}
def normalized(s):
 return re.sub(r"\s+"," ",s).strip()
def para_text(el):
 return normalized(" ".join(el.itertext())).replace("‑","-").replace("–","-").replace("—","-")
def footer(c,d):
 c.setStrokeColor(colors.HexColor("#dce4ec"));c.line(43,39,A4[0]-43,39)
 c.setFont("TMRegular",8);c.setFillColor(colors.HexColor("#536277"));c.drawString(43,25,"ToneryMAXIM.sk  |  "+d.version)
 c.drawRightString(A4[0]-43,25,str(d.page))
 c.setTitle("Všeobecné obchodné podmienky | ToneryMAXIM.sk");c.setAuthor("Roman Babčan INkarus")
manifest=json.loads((ROOT/"public/legal/vop-manifest.json").read_text())
for v in variants:
 out=ROOT/"public/legal"/(v["version"]+".pdf")
 if v["version"] in manifest and out.exists():
  sha=hashlib.sha256(json.dumps(v,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
  assert sha==manifest[v["version"]]["source_sha256"] and hashlib.sha256(out.read_bytes()).hexdigest()==manifest[v["version"]]["pdf_sha256"], "Existing legal version differs; issue a new version instead"
  continue
 doc=SimpleDocTemplate(str(out),pagesize=A4,leftMargin=39,rightMargin=39,topMargin=36,bottomMargin=53,allowSplitting=1)
 doc.version=v["version"]
 story=[Paragraph("ToneryMAXIM.sk",styles["h3"]),Paragraph("Všeobecné obchodné podmienky",styles["title"]),Paragraph(escape(v["note"]),styles["meta"])]
 expected=[]
 for sec in v["sections"]:
  story.append(Paragraph(escape(sec["title"]),styles["h2"]))
  expected.append(sec["title"])
  soup=html.fragment_fromstring(sec["html"],create_parent=True)
  for el in soup.xpath(".//p|.//h3|.//li|.//div/strong|.//div/span|.//div/a"):
   if el.tag in ("strong","span","a") and el.getparent().tag in ("p","li","h3"):continue
   if el.tag in ("strong","span","a") and el.getparent().tag!="div":continue
   txt=para_text(el)
   if not txt:continue
   # Links remain as readable labels; the PDF has the same substantive terms.
   # For relative links, retain URL in addition to the readable label for offline use.
   for link in ([el] if el.tag=="a" else el.xpath(".//a")):
    href=link.get("href","")
    if href.startswith("/"):
     label=para_text(link); txt=txt.replace(label,label+" (https://www.tonerymaxim.sk"+href+")",1)
   story.append(Paragraph(escape(("• " if el.tag=="li" else "")+txt),styles["h3" if el.tag=="h3" else "li" if el.tag=="li" else "p"]))
   expected.append(txt)
 doc.build(story,onFirstPage=footer,onLaterPages=footer)
 # Prevent silent loss or unreadable accented text in generated binary.
 extracted=subprocess.check_output(["pdftotext","-raw",str(out),"-"],text=True)
 extracted=normalized(re.sub(r"ToneryMAXIM\.sk \| "+re.escape(v["version"])+r" \d+","",extracted))
 # Compare each block ignoring whitespace/pagination, link labels and typographic dashes.
 def compact(t):return re.sub(r"\s+","",t.replace("–","-").replace("—","-").replace("‑","-"))
 flat=compact(extracted)
 # A single long paragraph can span pages with an intervening footer; validate its beginning/end.
 for t in expected:
  q=compact(t)
  assert q in flat, f"Missing PDF content {t[:100]}"
 manifest[v["version"]]={"source_sha256":hashlib.sha256(json.dumps(v,ensure_ascii=False,separators=(",",":")).encode()).hexdigest(),"pdf_sha256":hashlib.sha256(out.read_bytes()).hexdigest()}
 print(out.name,out.stat().st_size,"bytes; validated",len(expected),"blocks")
(ROOT/"public/legal/vop-manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n")
