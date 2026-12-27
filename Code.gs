// Dates in the ledger are calendar dates (YYYY-MM-DD), never local timestamps.
const DAY_MS = 86400000;
const DEFAULT_MONTHLY_RATE = 2;
const SETTINGS_KEY = 'vacation.settings';
const PAGE_SIZE = 8;
const HOLIDAY_URL = 'https://nagerholidays.com/api/v4/Holidays/';

const COUNTRIES = {
  DK: 'Denmark', FO: 'Faroe Islands', FI: 'Finland', GL: 'Greenland',
  IS: 'Iceland', NO: 'Norway', SE: 'Sweden', AX: 'Åland Islands'
};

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

function days_(n) {
  const shown = Number(n.toFixed(2));
  return shown + (Math.abs(shown) === 1 ? ' day' : ' days');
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

function isVacation_(event) {
  if (event.status === 'cancelled' || !event.start || !event.start.date ||
      !event.end || !event.end.date) return false;
  if ((event.attendees || []).some(a => a.self && a.responseStatus === 'declined')) return false;
  const title = (event.summary || '').trim();
  return /^(?:vacation(?:$|\s*[:–—-])|\[vacation\])/i.test(title);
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
  const sorted = events.filter(isVacation_).sort((a, b) =>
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

function parseSettings_(inputs) {
  const field = key => (inputs[key]?.stringInputs?.value?.[0] || '').trim();
  const ms = inputs.start?.dateInput?.msSinceEpoch;
  if (ms == null || ms === '' || !Number.isFinite(new Date(Number(ms)).getTime())) {
    throw new Error('Select a valid date from the calendar.');
  }
  const start = isoDay_(Number(ms) / DAY_MS);
  dayNumber_(start);
  const amount = field('opening').replace(',', '.');
  if (!/^-?\d{1,5}(\.\d{1,2})?$/.test(amount)) {
    throw new Error('Enter your opening days as a number, for example 5 or 2.5.');
  }
  const rate = field('monthlyRate').replace(',', '.');
  if (!/^\d{1,5}(\.\d{1,6})?$/.test(rate)) {
    throw new Error('Enter a monthly rate of zero or more, for example 2.5.');
  }
  const country = field('country') === 'NONE' ? '' : field('country');
  if (country && !Object.keys(COUNTRIES).includes(country)) {
    throw new Error('Choose a Nordic country or region.');
  }
  return {start, opening: Number(amount), monthlyRate: Number(rate), country};
}

function calendarToday_() {
  const result = Calendar.Events.list('primary', {maxResults: 1, fields: 'timeZone'});
  return Utilities.formatDate(new Date(), result.timeZone, 'yyyy-MM-dd');
}

function vacationEvents_(start, through) {
  // Pad both ends for calendars east or west of UTC. The ledger clips by date.
  const options = {
    timeMin: isoDay_(dayNumber_(start) - 1) + 'T00:00:00Z',
    timeMax: isoDay_(dayNumber_(through) + 2) + 'T00:00:00Z',
    q: 'Vacation',
    singleEvents: true,
    showDeleted: false,
    maxResults: 2500,
    fields: 'nextPageToken,items(id,summary,location,start(date),end(date),htmlLink,status,attendees(self,responseStatus))'
  };
  const events = [];
  do {
    const page = Calendar.Events.list('primary', options);
    for (const event of page.items || []) events.push(event);
    options.pageToken = page.nextPageToken;
  } while (options.pageToken);
  return events;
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
  for (const event of events.filter(isVacation_)) {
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

function dateLabel_(iso) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return Number(iso.slice(8)) + ' ' + months[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(0, 4);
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
  const input = (key, title, value) => CardService.newTextInput()
    .setFieldName(key).setTitle(title).setValue(String(value));
  const country = CardService.newSelectionInput().setFieldName('country')
    .setTitle('Work country or region').setType(CardService.SelectionInputType.DROPDOWN)
    .addItem('Weekends only', 'NONE', !COUNTRIES[initial.country]);
  for (const [code, name] of Object.entries(COUNTRIES)) {
    country.addItem(name, code, code === initial.country);
  }
  const section = CardService.newCardSection()
    .addWidget(CardService.newDatePicker().setFieldName('start').setTitle('Start date')
      .setValueInMsSinceEpoch(dayNumber_(initial.start) * DAY_MS))
    .addWidget(paragraph_('You can choose a future date. Enter the days already available when tracking starts, before taking any leave that day.'))
    .addWidget(input('opening', 'Opening balance in vacation days', initial.opening))
    .addWidget(input('monthlyRate', 'Vacation days earned per month', initial.monthlyRate ?? DEFAULT_MONTHLY_RATE)
      .setHint('For example 2 or 2.5'))
    .addWidget(paragraph_('Each month’s vacation days become available on the first of the following month. January’s days arrive on February 1. Only unused days earned in October, November and December carry into the next year.'))
    .addWidget(country)
    .addWidget(paragraph_('Public holidays come from the <a href="https://nagerholidays.com/api">Nager.Holidays API</a>. Choose Weekends only to count all weekdays.'))
    .addWidget(paragraph_('Add all-day events such as <b>Vacation: Paris</b> on your primary calendar.'));
  if (initial.country && !COUNTRIES[initial.country]) {
    section.addWidget(paragraph_('Your previous holiday calendar is no longer supported. Choose a Nordic location or Weekends only and save.'));
  }
  if (initial.excluded?.length) {
    section.addWidget(paragraph_('<b>Saving replaces your old manually skipped dates</b> with the rules above.'));
  }
  const actions = CardService.newButtonSet()
    .addButton(button_('Save', 'saveVacationSettings').setTextButtonStyle(CardService.TextButtonStyle.FILLED));
  if (settings && (!initial.country || COUNTRIES[initial.country])) actions.addButton(button_('Cancel', 'refreshVacation'));
  section.addWidget(actions);
  return CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle(settings ? 'Settings' : 'Set up vacation days'))
    .addSection(section).build();
}

function tripWidget_(trip) {
  const event = trip.event;
  const start = event.start.date;
  const end = isoDay_(dayNumber_(event.end.date) - 1);
  const dates = dateLabel_(start) + (start === end ? '' : ' – ' + dateLabel_(end));
  const details = [];
  if (trip.used) details.push(trip.used + ' used');
  if (trip.booked) details.push(trip.booked + ' booked');
  if (trip.shared) details.push(trip.shared + ' already counted');
  if (trip.skipped) details.push(trip.skipped + ' skipped');
  const unpaid = 'Unpaid ' + days_(trip.unpaid);
  const coverage = 'Paid ' + days_(trip.paid) + ' · ' +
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
  if (settings.country && !COUNTRIES[settings.country]) return settingsCard_(settings, today);
  const through = (planningYear_(settings.start, today) + 1) + '-12-31';
  const events = vacationEvents_(settings.start, through);
  let holidays;
  try {
    holidays = holidaysForTrips_(settings, through, events);
  } catch (error) {
    console.warn('Holiday lookup failed: ' + error.message);
    return CardService.newCardBuilder().addSection(CardService.newCardSection()
      .addWidget(paragraph_('<b>Could not load holidays for ' + COUNTRIES[settings.country] +
        '.</b> Your balance is hidden to avoid charging vacation on holidays. Retry or choose Weekends only in Settings.'))
      .addWidget(CardService.newButtonSet()
        .addButton(button_('Retry', 'refreshVacation'))
        .addButton(button_('Settings', 'editVacationSettings')))).build();
  }
  const report = calculate_(settings, today, through, events, holidays);
  const future = settings.start > today;
  const header = CardService.newCardHeader()
    .setTitle(future ? 'Tracking has not started' : days_(report.available) + ' left to book')
    .setSubtitle(future ? 'No vacation days available yet' : 'From vacation days available in ' + report.year);
  const plan = report.currentYear;
  const firstYear = report.year === Number(settings.start.slice(0, 4));
  const incoming = firstYear ? 'Starting days' : 'Starting days from ' + (report.year - 1);
  const deadline = 'Use by 31 Dec ' + report.year + ' · ' + days_(plan.expiring);
  const expiry = plan.expiring > 0
    ? '<font color="#D93025"><b>' + deadline + '</b></font>'
    : deadline;
  const summary = CardService.newCardSection()
    .addWidget(paragraph_('<b>Balance today  ' + days_(report.balance) + '</b><br>' +
      'Earned so far  <b>' + days_(report.earnedThisYear) + '</b><br>' +
      'Paid leave used  <b>' + days_(plan.paidUsed) + '</b><br>' +
      'Paid leave booked  <b>' + days_(plan.paidBooked) + '</b>' +
      (plan.unpaidUsed ? '<br>Unpaid leave used  <b>' + days_(plan.unpaidUsed) + '</b>' : '') +
      (plan.unpaidBooked ? '<br>Unpaid leave booked  <b>' + days_(plan.unpaidBooked) + '</b>' : '')))
    .addWidget(paragraph_('<b>' + report.year + ' year-end forecast</b><br>' +
      incoming + '  <b>' + days_(plan.opening) + '</b><br>' +
      'Total earned in ' + report.year + '  <b>+' + days_(plan.earned) + '</b><br>' +
      expiry))
    .addWidget(CardService.newButtonSet()
      .addButton(button_('Refresh', 'refreshVacation').setTextButtonStyle(CardService.TextButtonStyle.FILLED))
      .addButton(button_('Settings', 'editVacationSettings')));
  const trips = report.trips;
  // Show upcoming trips first, then past trips from most recent to oldest.
  const ordered = trips.filter(t => t.event.end.date > today)
    .concat(trips.filter(t => t.event.end.date <= today).reverse());
  const pages = Math.ceil(ordered.length / PAGE_SIZE);
  const index = Math.max(0, Math.min(pageIndex, pages - 1));
  const history = CardService.newCardSection().setHeader('Vacation events' +
    (pages > 1 ? ' · ' + (index + 1) + ' of ' + pages : ''));
  if (!ordered.length) {
    history.addWidget(paragraph_('No vacation weekdays yet. Add an all-day event like <b>Vacation: Paris</b> to your primary calendar, then refresh.'));
  }
  for (const trip of ordered.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE)) {
    history.addWidget(tripWidget_(trip));
  }
  if (pages > 1) {
    const controls = CardService.newButtonSet();
    const go = (label, i) => button_(label, 'refreshVacation', {page: String(i)});
    if (index > 0) controls.addButton(go('Previous', index - 1));
    if (index < pages - 1) controls.addButton(go('Next', index + 1));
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
