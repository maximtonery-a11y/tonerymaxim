// Preserve OEM codes but strip contact, payment and account data before any
// request, including prior turns. Never include a URL query or a fragment.
export function modelText(text:string) {
  return text.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[e-mail]')
    .replace(/https?:\/\/\S+/gi,'[odkaz]')
    .replace(/\b[A-Z]{2}\d{2}(?:[\s-]?\d{4}){3,7}\b/gi,'[IBAN]')
    .replace(/(?:\+?\d[ .()-]?){9,19}/g,'[súkromný údaj]')
    .replace(/\b(?:cvv|cvc|pin|heslo|password|token|api k(?:ľúč|luc)|api key|adresa|meno|vol[aá]m sa|b[yý]vam)(?=\s|[:=]|$).*$/gimu,'[citlivý údaj]')
    .replace(/\b(?:TM[- ]?\d{4,}|(?:objedn[aá]vk\w*|fakt[uú]r\w*)\s*(?:č\.?|#|:)?\s*\d{3,})\b/gi,'[doklad]');
}
export function modelPage(page:string) {
  const path=page.split(/[?#]/)[0];
  return /^\/(?:produkt\/[a-z0-9_-]+|poradna(?:\/[a-z0-9-]+)?|[a-z-]+)?\/?$/i.test(path)?modelText(path).slice(0,240):'/';
}
export function privateQuestion(text:string){
  const n=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return /\b(?:cvv|cvc|pin|iban|cislo karty|heslo do banky|moje heslo|moj email|moja adresa|volam sa|byvam|api kluc|password|token)\b/.test(n);
}
