// Dates in the ledger are calendar dates (YYYY-MM-DD), never local timestamps.
const DAY_MS = 86400000;
const DEFAULT_MONTHLY_RATE = 2;
const SETTINGS_KEY = 'vacation.settings';
const PAGE_SIZE = 8;
const HOLIDAY_URL = 'https://nagerholidays.com/api/v4/Holidays/';

const COUNTRY_CODES = ['DK', 'FO', 'FI', 'GL', 'IS', 'NO', 'SE', 'AX'];
const LANGUAGES = {
  en: {name: 'English', markers: ['Vacation'], day: 'day', days: 'days'},
  sv: {name: 'Svenska', markers: ['Semester'], day: 'dag', days: 'dagar'},
  da: {name: 'Dansk', markers: ['Ferie'], day: 'dag', days: 'dage'},
  nb: {name: 'Norsk bokmål', markers: ['Ferie'], day: 'dag', days: 'dager'},
  fi: {name: 'Suomi', markers: ['Loma', 'Vuosiloma'], day: 'päivä', days: 'päivää'},
  is: {name: 'Íslenska', markers: ['Orlof', 'Frí', 'Sumarfrí'], day: 'dagur', days: 'dagar'},
  fo: {name: 'Føroyskt', markers: ['Frítíð', 'Feria'], day: 'dagur', days: 'dagar'},
  kl: {name: 'Kalaallisut', markers: ['Sulinngiffeqarneq', 'Sulinngiffik'], day: 'ulloq', days: 'ullut'}
};

function language_(code) {
  return Object.keys(LANGUAGES).includes(code) ? code : 'en';
}

function markers_(language) {
  const code = language_(language);
  return code === 'en' ? LANGUAGES.en.markers : [...LANGUAGES[code].markers, 'Vacation'];
}

function dayNumber_(iso) {
  const ms = Date.parse(iso + 'T00:00:00Z');
  if (!Number.isFinite(ms) || isoDay_(ms / DAY_MS) !== iso) {
    throw new Error('Use a valid date in YYYY-MM-DD format.');
  }
  return ms / DAY_MS;
}

function isoDay_(day) {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

function localNumber_(n, language) {
  return language === 'en' ? String(n) : String(n).replace('.', ',');
}

function days_(n, language = 'en') {
  const shown = Number(n.toFixed(2));
  const units = LANGUAGES[language];
  const singular = language === 'is'
    ? Math.abs(shown) % 10 === 1 && Math.abs(shown) % 100 !== 11
    : Math.abs(shown) === 1;
  const unit = singular ? units.day : units.days;
  const value = localNumber_(shown, language);
  return language === 'kl' ? unit + ' ' + value : value + ' ' + unit;
}

function earned_(start, through, monthlyRate = DEFAULT_MONTHLY_RATE) {
  // The starting month pays on the following first, even for a mid-month start.
  const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const months = monthIndex(through) - monthIndex(start);
  return roundDays_(Math.max(0, months) * monthlyRate);
}

function planningYear_(start, today) {
  return Number((start > today ? start : today).slice(0, 4));
}

// Match the precision accepted by the monthly rate field.
function roundDays_(days) {
  return Number(days.toFixed(6));
}

// Allocate leave in date order. Unpaid leave never draws on later earnings.
function yearBalances_(settings, today, through, datesByYear) {
  const focusYear = planningYear_(settings.start, today);
  const firstYear = Number(settings.start.slice(0, 4));
  const lastYear = Number(through.slice(0, 4));
  const byYear = {};
  let opening = settings.opening;
  let expired = 0;
  for (let year = firstYear; year <= lastYear; year++) {
    const start = year === firstYear ? settings.start : year + '-01-01';
    const end = year === lastYear ? through : year + '-12-31';
    const october = year + '-10-01';
    // December belongs to this earning year but becomes spendable on January 1.
    // Include it once in the closing forecast and next year's opening balance.
    // Individual trips below can only use days already available on their dates.
    const close = end.endsWith('-12-31') ? (year + 1) + '-01-01' : end;
    const earned = earned_(start, close, settings.monthlyRate);
    const eligible = earned_(start > october ? start : october, close, settings.monthlyRate);
    let paidUsed = 0;
    let paidBooked = 0;
    let unpaidUsed = 0;
    let unpaidBooked = 0;
    const dates = datesByYear[year] || [];
    dates.sort((a, b) => a.date.localeCompare(b.date));
    for (const {date, trip} of dates) {
      const accrued = earned_(start, date, settings.monthlyRate);
      const available = roundDays_(opening + accrued - paidUsed - paidBooked);
      const paid = Math.min(1, Math.max(0, available));
      const unpaid = roundDays_(1 - paid);
      trip.paid = roundDays_(trip.paid + paid);
      trip.unpaid = roundDays_(trip.unpaid + unpaid);
      if (date <= today) {
        paidUsed = roundDays_(paidUsed + paid);
        unpaidUsed = roundDays_(unpaidUsed + unpaid);
      } else {
        paidBooked = roundDays_(paidBooked + paid);
        unpaidBooked = roundDays_(unpaidBooked + unpaid);
      }
    }
    const spent = roundDays_(paidUsed + paidBooked);
    const remaining = roundDays_(opening + earned - spent);
    // Spend expiring days first. Only unused October–December earnings carry.
    const carry = roundDays_(Math.max(0, Math.min(eligible, remaining)));
    const deficit = Math.max(0, -remaining);
    const expiring = Math.max(0, roundDays_(remaining - carry));
    byYear[year] = {opening, earned, spent, paidUsed, paidBooked, unpaidUsed, unpaidBooked,
      remaining, expiring, carry, deficit};
    if (year < focusYear) expired += expiring;
    opening = carry - deficit;
  }
  return {byYear, expired};
}

function isVacation_(event, language = 'en') {
  if (event.status === 'cancelled' || !event.start || !event.start.date ||
      !event.end || !event.end.date) return false;
  if ((event.attendees || []).some(a => a.self && a.responseStatus === 'declined')) return false;
  const title = (event.summary || '').trim().normalize('NFC').toLowerCase();
  const marker = title.startsWith('[')
    ? title.match(/^\[([^\]]+)\]/)?.[1]
    : title.split(/[:–—-]/, 1)[0].trim();
  return markers_(language).some(word => marker === word.toLowerCase());
}

function calculate_(settings, today, through, events, holidays = []) {
  const first = dayNumber_(settings.start);
  const last = dayNumber_(through);
  const current = dayNumber_(today);
  const taken = new Set();
  // Honor old skip dates until the user explicitly saves the new settings.
  const excluded = new Set((settings.country ? holidays : settings.excluded || []).map(dayNumber_));
  const trips = [];
  const datesByYear = {};
  const year = planningYear_(settings.start, today);
  let bookedThisYear = 0;
  let used = 0;
  let booked = 0;

  // Give shared dates to the earliest trip, independent of API page order.
  const sorted = events.filter(event => isVacation_(event, settings.language)).sort((a, b) =>
    a.start.date.localeCompare(b.start.date) || String(a.id).localeCompare(String(b.id)));
  for (const event of sorted) {
    const from = Math.max(first, dayNumber_(event.start.date));
    // Calendar's all-day end is exclusive.
    const until = Math.min(last + 1, dayNumber_(event.end.date));
    const trip = {event, used: 0, booked: 0, paid: 0, unpaid: 0, shared: 0, skipped: 0};
    for (let day = from; day < until; day++) {
      const date = new Date(day * DAY_MS);
      const weekday = date.getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      if (excluded.has(day)) {
        trip.skipped++;
        continue;
      }
      if (taken.has(day)) {
        trip.shared++;
        continue;
      }
      taken.add(day);
      const eventYear = date.getUTCFullYear();
      if (!datesByYear[eventYear]) datesByYear[eventYear] = [];
      datesByYear[eventYear].push({date: isoDay_(day), trip});
      if (day <= current) {
        trip.used++;
        used++;
      } else {
        trip.booked++;
        booked++;
        if (eventYear === year) bookedThisYear++;
      }
    }
    if (trip.used + trip.booked + trip.shared + trip.skipped > 0) trips.push(trip);
  }
  const earned = earned_(settings.start, today, settings.monthlyRate);
  const {byYear, expired} = yearBalances_(settings, today, through, datesByYear);
  const currentYear = byYear[year];
  const future = settings.start > today;
  const yearStart = year + '-01-01';
  const earnedThisYear = earned_(settings.start > yearStart ? settings.start : yearStart, today, settings.monthlyRate);
  const balance = future ? 0 : roundDays_(currentYear.opening + earnedThisYear - currentYear.paidUsed);
  return {
    earned, earnedThisYear, used, booked, balance, expired, year, currentYear, bookedThisYear,
    available: future ? 0 : Math.max(0, roundDays_(balance - currentYear.paidBooked)),
    projected: byYear[Number(through.slice(0, 4))]?.remaining ?? 0,
    trips
  };
}

function readSettings_() {
  const value = PropertiesService.getUserProperties().getProperty(SETTINGS_KEY);
  return value ? JSON.parse(value) : null;
}

// Translated card text stays in this file so installation still needs one script.
const TEXT = {
  en: {
    countries: {"DK":"Denmark","FO":"Faroe Islands","FI":"Finland","GL":"Greenland","IS":"Iceland","NO":"Norway","SE":"Sweden","AX":"Åland Islands"},
    months: ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"],
    language: "Language",
    country: "Holiday calendar",
    weekends: "Weekends only",
    settings: "Settings",
    setup: "Set up vacation days",
    start: "Start date",
    opening: "Opening balance in vacation days",
    rate: "Vacation days earned per month",
    startHelp: "Enter the days available at the start of the selected date. Future dates are allowed.",
    rules: "Days become available on the first of the following month. Only unused days earned in October–December carry over.",
    source: "Public holidays",
    titles: "All-day event titles",
    save: "Save",
    cancel: "Cancel",
    refresh: "Refresh",
    retry: "Retry",
    previous: "Previous",
    next: "Next",
    badDate: "Select a valid date from the calendar.",
    badOpening: "Enter the opening balance as a number.",
    badRate: "Enter a monthly rate of zero or more.",
    badCountry: "Choose a Nordic country or region.",
    legacy: "Saving replaces your manually skipped dates.",
    holidayError: "Could not load holidays for {0}. Try again or change the holiday calendar.",
    left: "{0} left to book",
    notStarted: "Tracking has not started",
    notYet: "No vacation days available yet",
    available: "Vacation days available in {0}",
    balance: "Balance today",
    earned: "Earned so far",
    paidUsed: "Paid leave used",
    paidBooked: "Paid leave booked",
    unpaidUsed: "Unpaid leave used",
    unpaidBooked: "Unpaid leave booked",
    forecast: "{0} year-end forecast",
    initial: "Starting days",
    incoming: "Starting days from {0}",
    annual: "Total earned in {0}",
    deadline: "Use by {0}",
    events: "Vacation events",
    empty: "No vacation weekdays yet. Add an all-day event on your primary calendar, then refresh.",
    paid: "Paid {0}",
    unpaid: "Unpaid {0}",
    used: "{0} used",
    booked: "{0} booked",
    shared: "{0} already counted",
    skipped: "{0} skipped",
    page: "{0} of {1}"
  },
  sv: {
    countries: {"DK":"Danmark","FO":"Färöarna","FI":"Finland","GL":"Grönland","IS":"Island","NO":"Norge","SE":"Sverige","AX":"Åland"},
    months: ["jan","feb","mars","apr","maj","juni","juli","aug","sep","okt","nov","dec"],
    language: "Språk",
    country: "Helgdagskalender",
    weekends: "Endast helger",
    settings: "Inställningar",
    setup: "Ställ in semesterdagar",
    start: "Startdatum",
    opening: "Semesterdagar vid start",
    rate: "Intjänade semesterdagar per månad",
    startHelp: "Ange hur många dagar du har när startdagen börjar. Du kan välja ett framtida datum.",
    rules: "Dagarna blir tillgängliga den första i nästa månad. Bara oanvända dagar som tjänats in i oktober–december kan sparas till nästa år.",
    source: "Allmänna helgdagar",
    titles: "Rubriker för heldagshändelser",
    save: "Spara",
    cancel: "Avbryt",
    refresh: "Uppdatera",
    retry: "Försök igen",
    previous: "Föregående",
    next: "Nästa",
    badDate: "Välj ett giltigt datum i kalendern.",
    badOpening: "Ange startsaldot som ett tal.",
    badRate: "Ange minst 0 dagar per månad.",
    badCountry: "Välj ett nordiskt land eller område.",
    legacy: "När du sparar ersätts dina manuellt undantagna datum.",
    holidayError: "Det gick inte att hämta helgdagar för {0}. Försök igen eller byt helgdagskalender.",
    left: "{0} kvar att boka",
    notStarted: "Beräkningen har inte börjat",
    notYet: "Inga semesterdagar tillgängliga än",
    available: "Tillgängliga semesterdagar {0}",
    balance: "Saldo idag",
    earned: "Intjänat hittills",
    paidUsed: "Uttagen betald semester",
    paidBooked: "Bokad betald semester",
    unpaidUsed: "Uttagen obetald semester",
    unpaidBooked: "Bokad obetald semester",
    forecast: "Prognos för årsslutet {0}",
    initial: "Dagar vid start",
    incoming: "Sparade dagar från {0}",
    annual: "Totalt intjänat {0}",
    deadline: "Ta ut senast {0}",
    events: "Semesterhändelser",
    empty: "Inga semesterdagar ännu. Lägg till en heldagshändelse i din primära kalender och uppdatera.",
    paid: "Betald semester {0}",
    unpaid: "Obetald semester {0}",
    used: "Uttagna {0}",
    booked: "Bokade {0}",
    shared: "Redan räknade {0}",
    skipped: "Undantagna {0}",
    page: "{0} av {1}"
  },
  da: {
    countries: {"DK":"Danmark","FO":"Færøerne","FI":"Finland","GL":"Grønland","IS":"Island","NO":"Norge","SE":"Sverige","AX":"Åland"},
    months: ["jan.","feb.","mar.","apr.","maj","jun.","jul.","aug.","sep.","okt.","nov.","dec."],
    language: "Sprog",
    country: "Helligdagskalender",
    weekends: "Kun weekender",
    settings: "Indstillinger",
    setup: "Indstil feriedage",
    start: "Startdato",
    opening: "Feriedage ved start",
    rate: "Optjente feriedage pr. måned",
    startHelp: "Angiv antal dage ved starten af den valgte dato. Du kan vælge en fremtidig dato.",
    rules: "Dagene kan bruges fra den første i næste måned. Kun ubrugte dage optjent i oktober–december overføres til næste år.",
    source: "Helligdage",
    titles: "Titler på heldagsbegivenheder",
    save: "Gem",
    cancel: "Annuller",
    refresh: "Opdater",
    retry: "Prøv igen",
    previous: "Forrige",
    next: "Næste",
    badDate: "Vælg en gyldig dato i kalenderen.",
    badOpening: "Angiv startsaldoen som et tal.",
    badRate: "Angiv mindst 0 dage pr. måned.",
    badCountry: "Vælg et nordisk land eller område.",
    legacy: "Når du gemmer, erstattes manuelt undtagne datoer.",
    holidayError: "Kunne ikke hente helligdage for {0}. Prøv igen eller vælg en anden kalender.",
    left: "{0} tilbage at booke",
    notStarted: "Optællingen er ikke startet",
    notYet: "Ingen feriedage til rådighed endnu",
    available: "Feriedage til rådighed i {0}",
    balance: "Saldo i dag",
    earned: "Optjent indtil nu",
    paidUsed: "Afholdt betalt ferie",
    paidBooked: "Planlagt betalt ferie",
    unpaidUsed: "Afholdt ubetalt ferie",
    unpaidBooked: "Planlagt ubetalt ferie",
    forecast: "Prognose for udgangen af {0}",
    initial: "Dage ved start",
    incoming: "Overført fra {0}",
    annual: "Optjent i alt i {0}",
    deadline: "Brug senest {0}",
    events: "Feriebegivenheder",
    empty: "Ingen feriedage endnu. Tilføj en heldagsbegivenhed i din primære kalender og opdater.",
    paid: "Med løn {0}",
    unpaid: "Uden løn {0}",
    used: "Afholdt {0}",
    booked: "Planlagt {0}",
    shared: "Allerede talt med {0}",
    skipped: "Sprunget over {0}",
    page: "{0} af {1}"
  },
  nb: {
    countries: {"DK":"Danmark","FO":"Færøyene","FI":"Finland","GL":"Grønland","IS":"Island","NO":"Norge","SE":"Sverige","AX":"Åland"},
    months: ["jan.","feb.","mars","apr.","mai","juni","juli","aug.","sep.","okt.","nov.","des."],
    language: "Språk",
    country: "Helligdagskalender",
    weekends: "Kun helger",
    settings: "Innstillinger",
    setup: "Sett opp feriedager",
    start: "Startdato",
    opening: "Feriedager ved start",
    rate: "Opptjente feriedager per måned",
    startHelp: "Oppgi hvor mange dager du har ved starten av den valgte dagen. Du kan velge en fremtidig dato.",
    rules: "Dagene kan brukes fra den første i neste måned. Bare ubrukte dager opptjent i oktober–desember overføres til neste år.",
    source: "Offentlige helligdager",
    titles: "Titler på heldagshendelser",
    save: "Lagre",
    cancel: "Avbryt",
    refresh: "Oppdater",
    retry: "Prøv igjen",
    previous: "Forrige",
    next: "Neste",
    badDate: "Velg en gyldig dato i kalenderen.",
    badOpening: "Oppgi startsaldoen som et tall.",
    badRate: "Oppgi minst 0 dager per måned.",
    badCountry: "Velg et nordisk land eller område.",
    legacy: "Lagring erstatter datoer du har utelatt manuelt.",
    holidayError: "Kunne ikke hente helligdager for {0}. Prøv igjen eller bytt kalender.",
    left: "{0} igjen å bestille",
    notStarted: "Beregningen har ikke startet",
    notYet: "Ingen feriedager tilgjengelig ennå",
    available: "Tilgjengelige feriedager i {0}",
    balance: "Saldo i dag",
    earned: "Opptjent hittil",
    paidUsed: "Brukt betalt ferie",
    paidBooked: "Planlagt betalt ferie",
    unpaidUsed: "Brukt ubetalt ferie",
    unpaidBooked: "Planlagt ubetalt ferie",
    forecast: "Prognose for årsslutt {0}",
    initial: "Dager ved start",
    incoming: "Overført fra {0}",
    annual: "Totalt opptjent i {0}",
    deadline: "Bruk innen {0}",
    events: "Feriehendelser",
    empty: "Ingen feriedager ennå. Legg til en heldagshendelse i hovedkalenderen og oppdater.",
    paid: "Med lønn {0}",
    unpaid: "Uten lønn {0}",
    used: "Brukt {0}",
    booked: "Bestilt {0}",
    shared: "Allerede telt {0}",
    skipped: "Utelatt {0}",
    page: "{0} av {1}"
  },
  fi: {
    countries: {"DK":"Tanska","FO":"Färsaaret","FI":"Suomi","GL":"Grönlanti","IS":"Islanti","NO":"Norja","SE":"Ruotsi","AX":"Ahvenanmaa"},
    months: ["tammikuuta","helmikuuta","maaliskuuta","huhtikuuta","toukokuuta","kesäkuuta","heinäkuuta","elokuuta","syyskuuta","lokakuuta","marraskuuta","joulukuuta"],
    language: "Kieli",
    country: "Pyhäpäiväkalenteri",
    weekends: "Vain viikonloput",
    settings: "Asetukset",
    setup: "Määritä lomapäivät",
    start: "Aloituspäivä",
    opening: "Lomapäiviä alussa",
    rate: "Kuukaudessa kertyvät lomapäivät",
    startHelp: "Anna päivien määrä aloituspäivän alussa. Voit valita myös tulevan päivämäärän.",
    rules: "Päivät voi käyttää seuraavan kuun ensimmäisestä päivästä alkaen. Vain loka–joulukuussa kertyneet käyttämättömät päivät siirtyvät seuraavalle vuodelle.",
    source: "Pyhäpäivät",
    titles: "Koko päivän tapahtumien nimet",
    save: "Tallenna",
    cancel: "Peruuta",
    refresh: "Päivitä",
    retry: "Yritä uudelleen",
    previous: "Edellinen",
    next: "Seuraava",
    badDate: "Valitse kelvollinen päivä kalenterista.",
    badOpening: "Anna alkusaldo lukuna.",
    badRate: "Anna vähintään 0 päivää kuukaudessa.",
    badCountry: "Valitse Pohjoismaa tai alue.",
    legacy: "Tallennus korvaa käsin ohitetut päivät.",
    holidayError: "Pyhäpäivien lataus epäonnistui ({0}). Yritä uudelleen tai vaihda kalenteria.",
    left: "{0} varattavissa",
    notStarted: "Seuranta ei ole alkanut",
    notYet: "Ei vielä lomapäiviä käytettävissä",
    available: "Käytettävissä olevat lomapäivät {0}",
    balance: "Saldo tänään",
    earned: "Kertynyt tähän mennessä",
    paidUsed: "Käytetty palkallinen loma",
    paidBooked: "Varattu palkallinen loma",
    unpaidUsed: "Käytetty palkaton loma",
    unpaidBooked: "Varattu palkaton loma",
    forecast: "Ennuste vuoden {0} loppuun",
    initial: "Päiviä alussa",
    incoming: "Vuodelta {0} siirtyneet päivät",
    annual: "Kertymä yhteensä {0}",
    deadline: "Käytä viimeistään {0}",
    events: "Lomatapahtumat",
    empty: "Ei vielä lomapäiviä. Lisää koko päivän tapahtuma ensisijaiseen kalenteriisi ja päivitä.",
    paid: "Palkallinen {0}",
    unpaid: "Palkaton {0}",
    used: "Käytetty {0}",
    booked: "Varattu {0}",
    shared: "Jo laskettu {0}",
    skipped: "Ohitettu {0}",
    page: "{0}/{1}"
  },
  is: {
    countries: {"DK":"Danmörk","FO":"Færeyjar","FI":"Finnland","GL":"Grænland","IS":"Ísland","NO":"Noregur","SE":"Svíþjóð","AX":"Álandseyjar"},
    months: ["jan.","feb.","mars","apr.","maí","júní","júlí","ágú.","sep.","okt.","nóv.","des."],
    language: "Tungumál",
    country: "Frídagadagatal",
    weekends: "Aðeins helgar",
    settings: "Stillingar",
    setup: "Stilla orlofsdaga",
    start: "Upphafsdagur",
    opening: "Orlofsdagar í upphafi",
    rate: "Áunnir orlofsdagar á mánuði",
    startHelp: "Sláðu inn fjölda daga í upphafi valins dags. Þú getur valið dag í framtíðinni.",
    rules: "Hægt er að nota dagana frá fyrsta degi næsta mánaðar. Aðeins ónotaðir dagar sem áunnust í október–desember flytjast milli ára.",
    source: "Almennir frídagar",
    titles: "Heiti heilsdagsviðburða",
    save: "Vista",
    cancel: "Hætta við",
    refresh: "Uppfæra",
    retry: "Reyna aftur",
    previous: "Fyrri",
    next: "Næsta",
    badDate: "Veldu gilda dagsetningu.",
    badOpening: "Sláðu inn upphafsstöðu sem tölu.",
    badRate: "Sláðu inn 0 daga eða fleiri á mánuði.",
    badCountry: "Veldu norrænt land eða svæði.",
    legacy: "Vistun kemur í stað dagsetninga sem þú slepptir handvirkt.",
    holidayError: "Ekki tókst að sækja frídaga ({0}). Reyndu aftur eða skiptu um dagatal.",
    left: "{0} eftir til bókunar",
    notStarted: "Skráning er ekki hafin",
    notYet: "Engir orlofsdagar tiltækir enn",
    available: "Tiltækir orlofsdagar {0}",
    balance: "Staðan í dag",
    earned: "Áunnið hingað til",
    paidUsed: "Tekið launað orlof",
    paidBooked: "Bókað launað orlof",
    unpaidUsed: "Tekið launalaust orlof",
    unpaidBooked: "Bókað launalaust orlof",
    forecast: "Spá fyrir árslok {0}",
    initial: "Dagar í upphafi",
    incoming: "Flutt frá {0}",
    annual: "Samtals áunnið {0}",
    deadline: "Nota fyrir lok dags {0}",
    events: "Orlofsviðburðir",
    empty: "Engir orlofsdagar enn. Bættu við heilsdagsviðburði í aðaldagatalinu og uppfærðu.",
    paid: "Með launum {0}",
    unpaid: "Launalaust {0}",
    used: "Teknir {0}",
    booked: "Bókaðir {0}",
    shared: "Þegar taldir {0}",
    skipped: "Sleppt {0}",
    page: "{0} af {1}"
  },
  fo: {
    countries: {"DK":"Danmark","FO":"Føroyar","FI":"Finnland","GL":"Grønland","IS":"Ísland","NO":"Noreg","SE":"Svøríki","AX":"Áland"},
    months: ["jan.","feb.","mar.","apr.","mai","jun.","jul.","aug.","sep.","okt.","nov.","des."],
    language: "Mál",
    country: "Halgidagskalendari",
    weekends: "Bert vikuskifti",
    settings: "Stillingar",
    setup: "Set feriudagar upp",
    start: "Byrjanardagur",
    opening: "Feriudagar við byrjan",
    rate: "Vunnir feriudagar um mánaðin",
    startHelp: "Skriva talið á døgum við byrjan av valda degnum. Tú kanst velja ein dag í framtíðini.",
    rules: "Dagarnir kunnu nýtast frá fyrsta degi í næsta mánaði. Bert óbrúktir dagar vunnir í oktober–desember verða fluttir til næsta ár.",
    source: "Almennir halgidagar",
    titles: "Heiti á heildagstiltøkum",
    save: "Goym",
    cancel: "Angra",
    refresh: "Dagfør",
    retry: "Royn aftur",
    previous: "Fyrri",
    next: "Næsti",
    badDate: "Vel ein gildugan dag.",
    badOpening: "Skriva byrjanarsalduna sum eitt tal.",
    badRate: "Skriva 0 dagar ella fleiri um mánaðin.",
    badCountry: "Vel eitt norðurland ella øki.",
    legacy: "Tá tú goymir, verða dagarnir, sum tú leypst um, skiftir út.",
    holidayError: "Bar ikki til at heinta halgidagar ({0}). Royn aftur ella skift kalendara.",
    left: "{0} eftir at bíleggja",
    notStarted: "Skrásetingin er ikki byrjað",
    notYet: "Ongir feriudagar tøkir enn",
    available: "Tøkir feriudagar í {0}",
    balance: "Salda í dag",
    earned: "Vunnið higartil",
    paidUsed: "Hildin feria við løn",
    paidBooked: "Bílagt frí við løn",
    unpaidUsed: "Hildin feria uttan løn",
    unpaidBooked: "Bílagt frí uttan løn",
    forecast: "Meting fyri árslok {0}",
    initial: "Dagar við byrjan",
    incoming: "Flutt frá {0}",
    annual: "Vunnið til samans í {0}",
    deadline: "Brúka í seinasta lagi {0}",
    events: "Feriur",
    empty: "Ongir feriudagar enn. Legg eitt heildagstiltak í høvuðskalendaran og dagfør.",
    paid: "Við løn {0}",
    unpaid: "Uttan løn {0}",
    used: "Hildnir {0}",
    booked: "Bílagdir {0}",
    shared: "Longu taldir {0}",
    skipped: "Lopið um {0}",
    page: "{0} av {1}"
  },
  kl: {
    countries: {"DK":"Danmark","FO":"Savalimmiut","FI":"Finlandi","GL":"Kalaallit Nunaat","IS":"Islandi","NO":"Norge","SE":"Sverige","AX":"Åland"},
    months: ["jan.","feb.","mar.","apr.","maj","jun.","jul.","aug.","sep.","okt.","nov.","dec."],
    language: "Oqaatsit",
    country: "Nalliuttut",
    weekends: "Sapaatip-akunnerata naanerinnaa",
    settings: "Inissititerinerit",
    setup: "Sulinngiffeqarfissat inissitikkit",
    start: "Ulloq aallartiffik",
    opening: "Ullut sulinngiffeqarfissat aallartinnermi",
    rate: "Qaammammut ullut sulinngiffeqarfissat",
    startHelp: "Ullut aallartinnermi atugassat allakkit. Ulloq siunissamiittoq toqqarsinnaavat.",
    rules: "Ullut qaammatip tulliani siullermi atorneqarsinnaapput. Oktoberimiit decemberimut ullut katersat atunngisat kisimik ukiumut tullermut nuunneqartarput.",
    source: "Nalliuttut",
    titles: "Ulloq naallugu pisussat taaguutaat",
    save: "Toqqoruk",
    cancel: "Peqqissimigit",
    refresh: "Nutarteruk",
    retry: "Misileqqiguk",
    previous: "Siulleq",
    next: "Tulleq",
    badDate: "Ulloq atuuttoq toqqaruk.",
    badOpening: "Aallartinnermi ullut amerlassusaat kisitsisinngorlugit allakkit.",
    badRate: "Qaammammut ullut 0 imaluunniit amerlanerusut allakkit.",
    badCountry: "Nunat Avannarliit arlaat immikkoortorluunniit toqqaruk.",
    legacy: "Toqqoruit ullut nammineq ilaatinngisatit taarserneqassapput.",
    holidayError: "Nalliuttut aaneqarsinnaanngillat ({0}). Misileqqiguk imaluunniit kalendari alla toqqaruk.",
    left: "{0} sinnerupput",
    notStarted: "Naatsorsuineq aallartinngilaq",
    notYet: "Sulinngiffeqarfissat suli atorneqarsinnaanngillat",
    available: "Ullut sulinngiffeqarfissat {0}",
    balance: "Ullumikkut sinneri",
    earned: "Maannamut katersat",
    paidUsed: "Akissarsiaqarluni sulinngiffiit atukkat",
    paidBooked: "Akissarsiaqarluni sulinngiffiit pilersaarutat",
    unpaidUsed: "Akissarsiaqarani sulinngiffiit atukkat",
    unpaidBooked: "Akissarsiaqarani sulinngiffiit pilersaarutat",
    forecast: "Ukioq {0} naappat naatsorsuutigisat",
    initial: "Ullut aallartinnermi",
    incoming: "Ukiup {0} sinneri",
    annual: "Ukioq {0} katersat katillugit",
    deadline: "Kingusinnerpaamik {0} atukkit",
    events: "Sulinngiffeqarfiit",
    empty: "Sulinngiffeqarfissat suli soqanngillat. Kalendarianni ulloq naallugu pisussaq ilannguguk nutarterlugulu.",
    paid: "Akissarsiaqarluni {0}",
    unpaid: "Akissarsiaqarani {0}",
    used: "Atukkat {0}",
    booked: "Pilersaarutat {0}",
    shared: "Naatsorsoreersut {0}",
    skipped: "Ilanngunneqanngitsut {0}",
    page: "{0}/{1}"
  }
};

function format_(template, ...values) {
  return template.replace(/\{(\d+)\}/g, (_, index) => String(values[index]));
}

function parseSettings_(inputs) {
  const field = key => (inputs[key]?.stringInputs?.value?.[0] || '').trim();
  const language = language_(field('language'));
  const t = TEXT[language];
  const ms = inputs.start?.dateInput?.msSinceEpoch;
  if (ms == null || ms === '' || !Number.isFinite(new Date(Number(ms)).getTime())) {
    throw new Error(t.badDate);
  }
  const start = isoDay_(Number(ms) / DAY_MS);
  dayNumber_(start);
  const amount = field('opening').replace(',', '.');
  if (!/^-?\d{1,5}(\.\d{1,2})?$/.test(amount)) {
    throw new Error(t.badOpening);
  }
  const rate = field('monthlyRate').replace(',', '.');
  if (!/^\d{1,5}(\.\d{1,6})?$/.test(rate)) {
    throw new Error(t.badRate);
  }
  const country = field('country') === 'NONE' ? '' : field('country');
  if (country && !COUNTRY_CODES.includes(country)) {
    throw new Error(t.badCountry);
  }
  return {start, opening: Number(amount), monthlyRate: Number(rate), country, language};
}

function calendarToday_() {
  const result = Calendar.Events.list('primary', {maxResults: 1, fields: 'timeZone'});
  return Utilities.formatDate(new Date(), result.timeZone, 'yyyy-MM-dd');
}

function vacationEvents_(start, through, language = 'en') {
  // Pad both ends for calendars east or west of UTC. The ledger clips by date.
  const options = {
    timeMin: isoDay_(dayNumber_(start) - 1) + 'T00:00:00Z',
    timeMax: isoDay_(dayNumber_(through) + 2) + 'T00:00:00Z',
    singleEvents: true,
    showDeleted: false,
    maxResults: 2500,
    fields: 'nextPageToken,items(id,summary,location,start(date),end(date),htmlLink,status,attendees(self,responseStatus))'
  };
  // Calendar searches beyond the title. One occurrence can match multiple queries.
  const events = new Map();
  for (const q of markers_(language)) {
    const query = {...options, q};
    do {
      const page = Calendar.Events.list('primary', query);
      for (const event of page.items || []) {
        if (isVacation_(event, language)) events.set(event.id || event, event);
      }
      query.pageToken = page.nextPageToken;
    } while (query.pageToken);
  }
  return Array.from(events.values());
}

function holidayDates_(response, country, year) {
  if (response.getResponseCode() !== 200) throw new Error('Holiday request failed');
  const rows = JSON.parse(response.getContentText());
  if (!Array.isArray(rows) || !rows.length) throw new Error('Holiday data unavailable');
  const dates = [];
  for (const row of rows) {
    if (row.countryCode !== country || !row.date.startsWith(year + '-') ||
        typeof row.nationalHoliday !== 'boolean' || !Array.isArray(row.holidayTypes)) {
      throw new Error('Unexpected holiday data');
    }
    if (row.nationalHoliday && row.holidayTypes.includes('Public')) {
      dayNumber_(row.date);
      dates.push(row.date);
    }
  }
  return dates;
}

function holidaysForTrips_(settings, through, events) {
  const country = settings.country;
  if (!country) return [];
  // Only request years with a vacation inside the reporting window.
  const years = new Set();
  for (const event of events.filter(item => isVacation_(item, settings.language))) {
    const start = event.start.date < settings.start ? settings.start : event.start.date;
    const end = isoDay_(dayNumber_(event.end.date) - 1);
    const last = end > through ? through : end;
    if (start > last) continue;
    for (let year = Number(start.slice(0, 4)); year <= Number(last.slice(0, 4)); year++) {
      years.add(year);
    }
  }
  if (!years.size) return [];
  const cache = CacheService.getScriptCache();
  const key = year => 'holidays:v4:' + country + ':' + year;
  const dates = [];
  const missing = [];
  for (const year of years) {
    const cached = cache.get(key(year));
    if (cached) dates.push(...JSON.parse(cached));
    else missing.push(year);
  }
  if (missing.length) {
    const responses = UrlFetchApp.fetchAll(missing.map(year => ({
      url: HOLIDAY_URL + country + '/' + year,
      followRedirects: false, muteHttpExceptions: true
    })));
    missing.forEach((year, index) => {
      const holidays = holidayDates_(responses[index], country, year);
      cache.put(key(year), JSON.stringify(holidays), 21600);
      dates.push(...holidays);
    });
  }
  return dates;
}

function escape_(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function dateLabel_(iso, language) {
  const month = TEXT[language].months[Number(iso.slice(5, 7)) - 1];
  const separator = ['en', 'sv', 'kl'].includes(language) ? ' ' : '. ';
  return Number(iso.slice(8)) + separator + month + ' ' + iso.slice(0, 4);
}

function titleHelp_(language) {
  const examples = markers_(language).map(word => '<b>' + word + ': Paris</b>');
  return TEXT[language].titles + '<br>' + examples.join(' · ');
}

function paragraph_(text) {
  return CardService.newTextParagraph().setText(text);
}

function button_(title, fn, params) {
  const action = CardService.newAction().setFunctionName(fn);
  if (params) action.setParameters(params);
  return CardService.newTextButton().setText(title).setOnClickAction(action);
}

function settingsCard_(settings, today) {
  const initial = settings || {start: today.slice(0, 4) + '-01-01', opening: 0};
  const language = language_(initial.language);
  const t = TEXT[language];
  const input = (key, title, value) => CardService.newTextInput()
    .setFieldName(key).setTitle(title).setValue(localNumber_(value, language));
  const languages = CardService.newSelectionInput().setFieldName('language')
    .setTitle(t.language).setType(CardService.SelectionInputType.DROPDOWN);
  for (const [code, locale] of Object.entries(LANGUAGES)) {
    languages.addItem(locale.name, code, code === language);
  }
  const unsupported = initial.country && !COUNTRY_CODES.includes(initial.country);
  const country = CardService.newSelectionInput().setFieldName('country')
    .setTitle(t.country).setType(CardService.SelectionInputType.DROPDOWN)
    .addItem(t.weekends, 'NONE', !initial.country || Boolean(unsupported));
  for (const code of COUNTRY_CODES) {
    country.addItem(t.countries[code], code, code === initial.country);
  }
  const section = CardService.newCardSection()
    .addWidget(languages)
    .addWidget(country)
    .addWidget(paragraph_(t.source + ' · <a href="https://nagerholidays.com/api">Nager.Holidays API</a>'))
    .addWidget(CardService.newDatePicker().setFieldName('start').setTitle(t.start)
      .setValueInMsSinceEpoch(dayNumber_(initial.start) * DAY_MS))
    .addWidget(paragraph_(t.startHelp))
    .addWidget(input('opening', t.opening, initial.opening))
    .addWidget(input('monthlyRate', t.rate, initial.monthlyRate ?? DEFAULT_MONTHLY_RATE)
      .setHint('2 / ' + localNumber_(2.5, language)))
    .addWidget(paragraph_(t.rules))
    .addWidget(paragraph_(titleHelp_(language)));
  if (unsupported) section.addWidget(paragraph_(t.badCountry));
  if (initial.excluded?.length) {
    section.addWidget(paragraph_('<b>' + t.legacy + '</b>'));
  }
  const actions = CardService.newButtonSet()
    .addButton(button_(t.save, 'saveVacationSettings').setTextButtonStyle(CardService.TextButtonStyle.FILLED));
  if (settings && !unsupported) actions.addButton(button_(t.cancel, 'refreshVacation'));
  section.addWidget(actions);
  return CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle(settings ? t.settings : t.setup))
    .addSection(section).build();
}

function tripWidget_(trip, language) {
  const t = TEXT[language];
  const event = trip.event;
  const start = event.start.date;
  const end = isoDay_(dayNumber_(event.end.date) - 1);
  const dates = dateLabel_(start, language) + (start === end ? '' : ' – ' + dateLabel_(end, language));
  const details = [];
  for (const key of ['used', 'booked', 'shared', 'skipped']) {
    if (trip[key]) details.push(format_(t[key], trip[key]));
  }
  const unpaid = format_(t.unpaid, days_(trip.unpaid, language));
  const coverage = format_(t.paid, days_(trip.paid, language)) + ' · ' +
    (trip.unpaid > 0 ? '<font color="#D93025"><b>' + unpaid + '</b></font>' : unpaid);
  const widget = CardService.newDecoratedText().setWrapText(true)
    .setTopLabel(dates)
    .setText('<b>' + escape_(event.summary) + '</b>' +
      (event.location ? '<br>' + escape_(event.location) : '') + '<br>' + coverage)
    .setBottomLabel(details.join(' · '));
  if (/^https:\/\/(www\.google\.com\/calendar|calendar\.google\.com)\//.test(event.htmlLink)) {
    widget.setOpenLink(CardService.newOpenLink().setUrl(event.htmlLink));
  }
  return widget;
}

function dashboard_(settings, today, pageIndex) {
  if (settings.country && !COUNTRY_CODES.includes(settings.country)) return settingsCard_(settings, today);
  const language = language_(settings.language);
  const t = TEXT[language];
  const days = value => days_(value, language);
  const through = (planningYear_(settings.start, today) + 1) + '-12-31';
  const events = vacationEvents_(settings.start, through, language);
  let holidays;
  try {
    holidays = holidaysForTrips_(settings, through, events);
  } catch (error) {
    console.warn('Holiday lookup failed: ' + error.message);
    return CardService.newCardBuilder().addSection(CardService.newCardSection()
      .addWidget(paragraph_(format_(t.holidayError, t.countries[settings.country])))
      .addWidget(CardService.newButtonSet()
        .addButton(button_(t.retry, 'refreshVacation'))
        .addButton(button_(t.settings, 'editVacationSettings')))).build();
  }
  const report = calculate_(settings, today, through, events, holidays);
  const future = settings.start > today;
  const header = CardService.newCardHeader()
    .setTitle(future ? t.notStarted : format_(t.left, days(report.available)))
    .setSubtitle(future ? t.notYet : format_(t.available, report.year));
  const plan = report.currentYear;
  const firstYear = report.year === Number(settings.start.slice(0, 4));
  const incoming = firstYear ? t.initial : format_(t.incoming, report.year - 1);
  const deadline = format_(t.deadline, dateLabel_(report.year + '-12-31', language)) + ' · ' + days(plan.expiring);
  const expiry = plan.expiring > 0
    ? '<font color="#D93025"><b>' + deadline + '</b></font>'
    : deadline;
  const summary = CardService.newCardSection()
    .addWidget(paragraph_('<b>' + t.balance + '  ' + days(report.balance) + '</b><br>' +
      t.earned + '  <b>' + days(report.earnedThisYear) + '</b><br>' +
      t.paidUsed + '  <b>' + days(plan.paidUsed) + '</b><br>' +
      t.paidBooked + '  <b>' + days(plan.paidBooked) + '</b>' +
      (plan.unpaidUsed ? '<br>' + t.unpaidUsed + '  <b>' + days(plan.unpaidUsed) + '</b>' : '') +
      (plan.unpaidBooked ? '<br>' + t.unpaidBooked + '  <b>' + days(plan.unpaidBooked) + '</b>' : '')))
    .addWidget(paragraph_('<b>' + format_(t.forecast, report.year) + '</b><br>' +
      incoming + '  <b>' + days(plan.opening) + '</b><br>' +
      format_(t.annual, report.year) + '  <b>+' + days(plan.earned) + '</b><br>' +
      expiry))
    .addWidget(CardService.newButtonSet()
      .addButton(button_(t.refresh, 'refreshVacation').setTextButtonStyle(CardService.TextButtonStyle.FILLED))
      .addButton(button_(t.settings, 'editVacationSettings')));
  const trips = report.trips;
  // Show upcoming trips first, then past trips from most recent to oldest.
  const ordered = trips.filter(t => t.event.end.date > today)
    .concat(trips.filter(t => t.event.end.date <= today).reverse());
  const pages = Math.ceil(ordered.length / PAGE_SIZE);
  const index = Math.max(0, Math.min(pageIndex, pages - 1));
  const history = CardService.newCardSection().setHeader(t.events +
    (pages > 1 ? ' · ' + format_(t.page, index + 1, pages) : ''));
  if (!ordered.length) {
    history.addWidget(paragraph_(t.empty + '<br>' + titleHelp_(language)));
  }
  for (const trip of ordered.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE)) {
    history.addWidget(tripWidget_(trip, language));
  }
  if (pages > 1) {
    const controls = CardService.newButtonSet();
    const go = (label, i) => button_(label, 'refreshVacation', {page: String(i)});
    if (index > 0) controls.addButton(go(t.previous, index - 1));
    if (index < pages - 1) controls.addButton(go(t.next, index + 1));
    history.addWidget(controls);
  }
  return CardService.newCardBuilder().setHeader(header).addSection(summary).addSection(history).build();
}

function update_(card) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(card)).build();
}

function vacationHome(e) {
  const today = calendarToday_();
  const settings = readSettings_();
  const params = e && e.commonEventObject && e.commonEventObject.parameters;
  return settings ? dashboard_(settings, today, Number(params && params.page) || 0)
    : settingsCard_(null, today);
}

function refreshVacation(e) {
  return update_(vacationHome(e));
}

function editVacationSettings() {
  return update_(settingsCard_(readSettings_(), calendarToday_()));
}

function saveVacationSettings(e) {
  const today = calendarToday_();
  let settings;
  try {
    settings = parseSettings_(e.commonEventObject.formInputs);
  } catch (error) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText(error.message)).build();
  }
  const card = dashboard_(settings, today, 0);
  PropertiesService.getUserProperties().setProperty(SETTINGS_KEY, JSON.stringify(settings));
  return update_(card);
}
