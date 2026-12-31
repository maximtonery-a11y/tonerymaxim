const SHIPPING_TIME_ZONE = "Europe/Bratislava";
const SHIPPING_CUTOFF_MINUTES = 15 * 60;
const YEAR_END_DISPATCH_LABEL = "4. 1. 2027";
export const DISPATCH_RULE_VERSION = "2026-12-29-v4";

// One-off shop cutoff on 30 December; normal hours automatically resume afterwards.
function shippingCutoffMinutes(localDay) {
  return localDay === "2026-12-30" ? 12 * 60 : SHIPPING_CUTOFF_MINUTES;
}

function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function isoDate(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function dateKeyFromUtcDate(date) {
  return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function slovakNonWorkingHolidayKeys(year) {
  const fixed = [
    [1, 1],
    [1, 6],
    [5, 1],
    [7, 5],
    [8, 29],
    [11, 1],
    [12, 24],
    [12, 25],
    [12, 26],
  ];

  // Mimoriadna zákonná úprava pre rok 2026: 8. máj a 15. september
  // nie sú dňami pracovného pokoja. V ostatných rokoch ich počítame ako sviatky.
  if (year !== 2026) {
    fixed.push([5, 8], [9, 15]);
  }

  const easter = easterSunday(year);
  const goodFriday = new Date(easter);
  goodFriday.setUTCDate(easter.getUTCDate() - 2);
  const easterMonday = new Date(easter);
  easterMonday.setUTCDate(easter.getUTCDate() + 1);

  return new Set([
    ...fixed.map(([month, day]) => isoDate(year, month, day)),
    dateKeyFromUtcDate(goodFriday),
    dateKeyFromUtcDate(easterMonday),
  ]);
}

function bratislavaParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SHIPPING_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date);

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    weekday: weekdayMap[values.weekday],
  };
}

export function isSlovakNonWorkingHoliday(date = new Date()) {
  const parts = bratislavaParts(date);
  return slovakNonWorkingHolidayKeys(parts.year).has(isoDate(parts.year, parts.month, parts.day));
}

function canPrepareToday(date) {
  const parts = bratislavaParts(date);
  const isWeekend = parts.weekday === 0 || parts.weekday === 6;
  const localDay = isoDate(parts.year, parts.month, parts.day);
  const isHoliday = slovakNonWorkingHolidayKeys(parts.year).has(localDay);
  const minutes = parts.hour * 60 + parts.minute;

  // Do uzávierky vrátane expedujeme dnes. Od nasledujúcej minúty najbližší pracovný deň.
  return !isWeekend && !isHoliday && minutes <= shippingCutoffMinutes(localDay);
}

export function getDispatchMessage(date = new Date()) {
  const { title, detail } = getDispatchParts(date);
  return title + " " + detail;
}

export function getDispatchParts(date = new Date()) {
  const schedule = shippingWindow(date);
  if (schedule.title.includes("dnes")) {
    return {
      title: "Expedujeme dnes",
      detail: schedule.detail,
    };
  }

  if (schedule.readyDate !== schedule.dispatchDate || schedule.dispatchLabel === YEAR_END_DISPATCH_LABEL) return { title: schedule.title, detail: schedule.detail };
  return {
    title: "Expedujeme",
    detail: "najbližší pracovný deň",
  };
}


export function refreshDispatchMessages(root = document) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  const message = getDispatchMessage();
  root.querySelectorAll("[data-tm-dispatch-message]:not([data-tm-dispatch-static])").forEach((element) => {
    element.textContent = message;
    element.setAttribute("data-tm-dispatch-version", DISPATCH_RULE_VERSION);
  });
}

// GLS Slovakia, Vianočné doručovanie 2026/27: https://gls-group.com/SK/sk/home/
// The other closures also fall on public holidays. Never add Dec 31 to the shop calendar.
const glsClosed = new Set(["2026-12-24", "2026-12-25", "2026-12-31", "2027-01-01", "2027-01-06"]);

// Five WORKING days from the catalogue generation. This is a conservative
// order estimate, not a supplier-confirmed replenishment or delivery guarantee.
let backorderGeneration, backorderEstimate;
export function estimatedBackorderDispatchDate(generatedAt) {
  if (!generatedAt) return "";
  if (generatedAt === backorderGeneration) return backorderEstimate;
  const date = new Date(generatedAt);
  if (!Number.isFinite(date.getTime())) return "";
  const {year, month, day} = bratislavaParts(date);
  const target = new Date(Date.UTC(year, month - 1, day));
  for (let count = 0; count < 5;) {
    target.setUTCDate(target.getUTCDate() + 1);
    const key = dateKeyFromUtcDate(target);
    if (![0, 6].includes(target.getUTCDay()) &&
        !slovakNonWorkingHolidayKeys(target.getUTCFullYear()).has(key) && !glsClosed.has(key)) count++;
  }
  backorderGeneration = generatedAt;
  return backorderEstimate = dateKeyFromUtcDate(target);
}

export function backorderDispatchLabel(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ""))) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  return `${d}. ${m}. ${y}`;
}

// One conservative estimate for every option. No DPD-specific exceptions confirmed.
let scheduleKey, schedule;
export function shippingWindow(date = new Date()) {
  const minute = Math.floor(date.getTime() / 60000);
  if (scheduleKey === minute) return schedule;
  const { year, month, day } = bratislavaParts(date);
  const localDay = isoDate(year, month, day);
  const seasonal = localDay >= "2026-12-21" && localDay <= "2027-01-06";
  const ship = new Date(Date.UTC(year, month - 1, day));
  const key = () => dateKeyFromUtcDate(ship);
  const short = () => ship.getUTCDate() + '. ' + (ship.getUTCMonth() + 1) + '.';
  const unavailable = () => glsClosed.has(key());
  // Advance local calendar days in UTC to avoid daylight-saving shifts.
  function advance(requireCarrier = true) {
    do { ship.setUTCDate(ship.getUTCDate() + 1); }
    while ([0, 6].includes(ship.getUTCDay()) || slovakNonWorkingHolidayKeys(ship.getUTCFullYear()).has(key()) || (requireCarrier && unavailable()));
  }
  if (!canPrepareToday(date)) advance(false);
  const readyDate = key();
  if (unavailable()) advance();
  const dispatchDate = key();
  // Special year-end label expires at midnight on 1 January (Bratislava time).
  const dispatchLabel = localDay >= "2026-12-30" && localDay < "2027-01-01" && dispatchDate === "2027-01-04"
    ? YEAR_END_DISPATCH_LABEL : short();
  const today = dispatchDate === localDay;
  const weekday = ["v nedeľu", "v pondelok", "v utorok", "v stredu", "vo štvrtok", "v piatok", "v sobotu"][ship.getUTCDay()];
  const title = "Odošleme " + (today ? "dnes" : weekday);
  const detail = today ? `pri objednávke do ${shippingCutoffMinutes(localDay) / 60}:00` : dispatchLabel;
  advance();
  const from = short();
  const arrivalFrom = key();
  advance();
  const arrivalTo = key();
  const eta = "Odhad doručenia " + from + " – " + short();
  const productEta = eta + " · do boxu / na výdajné miesto / kuriérom na adresu";
  scheduleKey = minute;
  return schedule = { title, detail, readyDate, dispatchDate, dispatchLabel, arrivalFrom, arrivalTo, eta, productEta, seasonal };
}
