/** Customer-facing summary of consumer-defect rules, independent of any seller warranty. */
export const STATUTORY_DEFECT_TERM = "Pri spotrebiteľskom nákupe zodpovedáme za vadu, ktorá existovala pri dodaní tovaru a prejavila sa do dvoch rokov od dodania. V zákonnej dobe sa predpokladá, že vada existovala už pri dodaní, pokiaľ sa nepreukáže opak alebo tento predpoklad nezodpovedá povahe tovaru či vady.";
export const STATUTORY_FIRST_REPAIR = "Podľa právnej úpravy účinnej pre daný nákup sa po prvej oprave vady zákonná doba zodpovednosti predlžuje o 12 mesiacov; predĺženie sa uplatní len raz. Pred odstránením vady vás informujeme o možnosti výberu medzi opravou a výmenou a o tomto predĺžení.";
export const STATUTORY_NOTICE = "Spotrebiteľ oznámi vadu do dvoch mesiacov od jej zistenia, najneskôr v zákonnej dobe zodpovednosti.";
export const STATUTORY_CLAIM_DEADLINE = "Pri oznámení vady vám bezodkladne vydáme písomné potvrdenie a uvedieme primeranú lehotu na odstránenie vady. Od oznámenia vady nesmie lehota presiahnuť 30 dní, iba ak preukážeme objektívny dôvod, ktorý nemôžeme ovplyvniť.";
export const STATUTORY_DEFECTS = [
  STATUTORY_DEFECT_TERM,
  STATUTORY_FIRST_REPAIR,
  STATUTORY_NOTICE,
  "Spotrebiteľ má právo zvoliť si opravu alebo výmenu za zákonných podmienok. Náprava sa vykoná bezplatne; pri splnení zákonných podmienok má spotrebiteľ právo na primeranú zľavu alebo odstúpenie od zmluvy. Osobitná záruka predávajúceho tieto práva nenahrádza ani neobmedzuje.",
  "Pri podnikateľskom nákupe sa práva z vád riadia Obchodným zákonníkom a dohodnutými podmienkami. Pri produktoch bez MAXIM záruky zostávajú zachované zákonné práva a záruky výslovne ponúknuté pri kúpe.",
] as const;


/** Add calendar days in the local civil date, including across daylight-saving changes. */
export function statutoryClaimConfirmation(submittedAt: string): string {
  const submitted = new Date(submittedAt);
  if (!Number.isFinite(submitted.getTime())) throw new Error("Missing claim submission date");
  const civil = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bratislava" }).format(submitted);
  const end = new Date(civil + "T12:00:00Z");
  end.setUTCDate(end.getUTCDate() + 30);
  const date = new Intl.DateTimeFormat("sk-SK", { dateStyle: "long", timeZone: "UTC" }).format(end);
  return "Lehota na odstránenie vady pri spotrebiteľskom nároku: bez zbytočného odkladu, najneskôr do " + date + " (30 kalendárnych dní od oznámenia vady). Ak preukážeme objektívny dôvod, ktorý nemôžeme ovplyvniť, oznámime vám odôvodnenú dlhšiu lehotu. Ak máte nárok na MAXIM Garanciu, jej priaznivejšie podmienky vrátane nápravy alebo vrátenia ceny pri nezabezpečení nápravy do 10 pracovných dní od prevzatia náplne tým nie sú dotknuté.";
}
