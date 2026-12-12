import {isInkFamily} from './search-catalog-ink.mjs';
// Reviewed overlaps in SK Search, 2026-12-12. Match the exact query AND both feed IDs.
// A change of edition, colour, type or candidates must never silently select another SKU.
const routes = new Map([
  ['sada hp 940xl', ['52706', '52639']],
  ['sada canon crg 718', ['55128', '52858']],
  ['čierny toner hp cf244a', ['38893', '37649']],
  ['toner canon crg 057', ['41494', '51276']],
  ['toner brother tn 2590xl', ['41487', '39938']],
  ['toner brother tn 2120', ['38555', '44041']],
  ['toner brother tn 2320', ['38587', '44043']],
  ['toner brother tn 3480', ['41479', '37501']],
  ['toner brother tn 423bk', ['38609', '37510']],
  ['toner brother tn 423c', ['38604', '37511']],
  ['toner brother tn 423y', ['38606', '37513']],
  ['toner hp ce505x', ['38910', '37589']],
  ['toner hp cf226a', ['38766', '37617']],
  ['čierny toner hp cf217a', ['43603', '37635']],
  ['toner hp cf217a', ['38891', '37635']],
  ['toner hp cf230a', ['38890', '37636']],
  ['toner hp cf230x', ['41611', '37637']],
  ['toner hp cf259x', ['43632', '37665']],
  ['toner oki 45807106', ['39250', '37780']],
  ['toner oki 44973536', ['39201', '37793']],
  ['toner oki 44973535', ['39202', '37794']],
  ['toner oki 44973534', ['39203', '37795']],
  ['toner oki 44973533', ['39204', '37796']],
  ['toner oki 44574702', ['39191', '37800']],
  ['toner hp ce285a', ['43449', '37594']],
  ['toner hp ce278a', ['43450', '37595']],
  ['toner hp cb435a', ['43427', '44090']],
  ['toner hp cb436a', ['43426', '44091']],
  ['toner hp q2612a', ['43412', '37585']],
  ['toner hp cf283a', ['43534', '37609']],
  ['toner hp cf283x', ['43498', '37616']],
  ['toner hp cf259a', ['38852', '37664']],
  ['toner hp cf289x', ['38874', '37714']],
  ['čierny toner hp 216a', ['43029', '37681']],
  ['čierny toner hp 106a', ['43607', '37662']],
  ['čierny toner hp 142a', ['43643', '39951']],
  ['toner hp 149x', ['43410', '37692']],
  ['toner hp 507x', ['38826', '37657']],
  ['toner hp 106a', ['38845', '37662']],
  ['toner hp 142a', ['38956', '39951']],
  ['čierny toner hp 135a', ['43631', '37717']],
  ['toner hp 149a', ['38958', '37694']],
  ['toner hp 135a', ['38955', '37717']],
]);

// Singles with limited or no eligible direct coverage in the snapshot. No automatic
// expansion to an unreviewed SKU if its code is subsequently reused.
const singles = new Set([
  '36494', '36644', '36645', '36646', '36647', '36682', '36724', '36725', '36726', '36727',
  '37467', '37543', '37544', '37546', '37548', '37549', '37550', '37557', '37558', '37559',
  '37562', '37563', '37564', '37565', '37567', '37568', '37569', '37570', '37571', '37572',
  '37573', '37610', '37611', '37612', '37613', '37617', '37618', '37619', '37620', '37621',
  '37623', '37624', '37625', '37626', '37640', '37641', '37642', '37643', '37644', '37645',
  '37646', '37650', '37653', '37654', '37655', '37656', '37658', '37659', '37660', '37669',
  '37670', '37671', '37672', '37681', '37682', '37683', '37684', '37688', '37689', '37690',
  '37691', '37696', '37697', '37699', '37700', '37701', '37702', '37703', '37705', '37706',
  '37707', '37717', '37722', '37723', '37724', '37725', '37726', '37727', '37728', '37729',
  '37734', '37775', '37809', '37878', '37879', '37880', '37881', '39946', '39951', '39952',
  '43881', '43882', '43885', '43887', '43888', '43890', '43911', '43913', '43915', '43917',
  '43920', '43921', '43923', '43924', '43926', '43927', '43930', '43933', '43936', '43939',
  '43942', '43962', '43963', '43986', '43989', '44003', '44059', '44060', '44061', '44062',
  '44065', '44066', '44067', '44068', '44069', '44070', '51536', '51538', '51540', '51542',
  '51957', '51965', '54296', '54297',
]);

export function refineIntent(products, owner, alternatives, assigned, identity) {
  function available(term) {
    return term && !isInkFamily(term) && term.length <= 80 && term.split(' ').length <= 10 && !assigned.has(identity(term));
  }
  function add(term, p) {
    if (!available(term)) return false;
    owner.set(term, p);
    assigned.add(identity(term));
    return true;
  }
  for (const [term, [from, to]] of routes) {
    const source = owner.get(term);
    if (!source?.refurbished || source.id !== from) continue;
    const peers = alternatives.get(term);
    const targets = peers.filter(p => !p.refurbished);
    if (targets.length !== 1 || targets[0].id !== to || peers.some(p =>
      p.brand !== source.brand || p.kind !== source.kind || p.isSet !== source.isSet || p.color !== source.color)) continue;
    // Keep an explicit refurbished route (including the Hatona distinction where applicable).
    const replacement = source.terms.find(t => t.endsWith(' hatona') && available(t))
      || source.terms.find(t => /^renovovan[áý] /.test(t) && available(t));
    if (add(replacement, source)) owner.set(term, targets[0]);
  }

  for (const p of products) {
    if (p.refurbished) continue;
    if (p.isSet) {
      const base = p.terms.find(t => t.startsWith('sada '));
      if (!base || !/\d/.test(base)) continue;
      const peers = alternatives.get(base).filter(q => !q.refurbished);
      // The feed may give just one cartridge code for a complete ink set.
      const hp = p.url.match(/\/hp-(655|711)-cmyk-kompatibilna-sada-atramentovych-naplni$/);
      if (!hp && / cz(109ae|130 1 2 3a)$/.test(base)) continue;
      const code = hp ? 'hp ' + hp[1] : base.slice(5);
      const noun = p.kind === 'ink' ? 'náplní' : 'tonerov';
      // Some Canon sets share both codes but have a different number of cartridges.
      const count = p.url.match(/-([56])-ks$/)?.[1];
      const suffix = count ? ' ' + count + ' ks' : '';
      if (peers.length > 1 && (!suffix || peers.filter(q => q.url.endsWith('-' + count + '-ks')).length !== 1)) continue;
      add('sada ' + noun + ' ' + code + suffix, p);
      if (p.color === 'CMYK') add(code + ' cmyk', p);
    } else if (singles.has(p.id)) {
      // Prefer a distinct cartridge part number over a series shared by several colours.
      const terms = p.terms.filter(t => /^(toner|náplň) /.test(t) && /\d/.test(t)
        && alternatives.get(t).filter(q => !q.refurbished).length === 1);
      const part = terms.at(-1);
      if (part && add(part, p)) continue;
      if (part && add(part.replace(/^(toner|náplň) /, ''), p)) continue;
      const color = p.terms.find(t => /^(čierny|azúrový|žltý|purpurový|čierna|azúrová|žltá|purpurová) (toner|náplň) /.test(t)
        && /\d/.test(t) && alternatives.get(t).filter(q => !q.refurbished).length === 1);
      if (color && !add(color, p)) add(color.replace(/^(\S+) (.*)$/, '$2 $1'), p);
    }
  }
}
