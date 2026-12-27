const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(__dirname + '/Code.gs', 'utf8');
const tracker = vm.runInNewContext(source + '\n({calculate_, earned_, parseSettings_, vacationEvents_, isVacation_, saveVacationSettings, vacationHome, refreshVacation, editVacationSettings})', {});
const settings = {start: '2026-01-01', opening: 5};
const vacation = (start, end, extra = {}) => ({
  summary: 'Vacation: Paris', id: start, start: {date: start}, end: {date: end}, ...extra
});
const report = (events, options = settings) =>
  tracker.calculate_(options, '2026-03-04', '2027-12-31', events);

test('the setup guide matches both source files and permits holiday lookups', () => {
  const manifest = JSON.parse(fs.readFileSync(__dirname + '/appsscript.json', 'utf8'));
  const guide = fs.readFileSync(__dirname + '/Setup.html', 'utf8');
  const embedded = guide.match(/id="appsscript\.json">([\s\S]*?)<\/textarea>/);
  assert.ok(embedded, 'Setup guide must include the manifest');
  assert.deepEqual(JSON.parse(embedded[1].replaceAll('&lt;', '<').replaceAll('&amp;', '&')), manifest);
  const script = guide.match(/id="Code\.gs">([\s\S]*?)<\/textarea>/);
  assert.equal(script[1].replaceAll('&lt;', '<').replaceAll('&amp;', '&'), source);
  assert.deepEqual(manifest.urlFetchWhitelist, ['https://nagerholidays.com/api/v4/Holidays/']);
  assert.ok(manifest.addOns.common.openLinkUrlPrefixes.includes('https://nagerholidays.com/api'));
  assert.deepEqual(manifest.oauthScopes.sort(), [
    'https://www.googleapis.com/auth/calendar.addons.execute',
    'https://www.googleapis.com/auth/calendar.events.owned.readonly',
    'https://www.googleapis.com/auth/script.external_request'
  ]);
});

test('opening balance, vacation days earned on the first and year-end forecast', () => {
  const {earned_} = tracker;
  assert.equal(earned_('2026-01-01', '2026-01-01'), 2);
  assert.equal(earned_('2026-01-02', '2026-01-31'), 0);
  assert.equal(earned_('2026-01-02', '2026-02-01'), 2);
  assert.equal(earned_('2025-02-01', '2026-01-31'), 24);
  assert.equal(report([]).balance, 11);
  assert.equal(report([]).projected, 30);
  assert.equal(report([]).currentYear.expiring, 23);
  assert.equal(report([]).currentYear.carry, 6);
});

test('opening days increase the forecast exactly once, including used and booked leave', () => {
  const trips = [vacation('2026-03-02', '2026-03-04'), vacation('2026-04-06', '2026-04-09')];
  const result = report(trips);
  assert.equal(result.used, 2);
  assert.equal(result.bookedThisYear, 3);
  const plan = result.currentYear;
  assert.equal(plan.remaining, 5 + 24 - 2 - 3);
  assert.equal(plan.remaining - report(trips, {...settings, opening: 0}).currentYear.remaining, 5);
  assert.equal(plan.expiring, 18);
  assert.equal(plan.carry, 6);
  const next = tracker.calculate_(settings, '2027-01-01', '2028-12-31', trips);
  assert.equal(next.currentYear.remaining, 6 + 24);
});

test('unused opening days expire even when no new days accrue', () => {
  const plan = report([vacation('2026-03-02', '2026-03-04')],
    {...settings, opening: 5.5, monthlyRate: 0}).currentYear;
  assert.equal(plan.remaining, 3.5);
  assert.equal(plan.expiring, 3.5);
  assert.equal(plan.carry, 0);
});

test('only marked all-day events count, including recurring instances', () => {
  const matches = data => tracker.isVacation_(vacation('2026-03-03', '2026-03-04', data));
  for (const summary of [' vacation ', 'Vacation - Spain', '[VACATION] Stockholm', 'Vacation: Oslo']) {
    assert.ok(matches({summary, recurringEventId: 'series'}));
  }
  for (const data of [{summary: 'Vacation planning'}, {summary: 'Team vacation'}, {summary: ''},
    {status: 'cancelled'}, {attendees: [{self: true, responseStatus: 'declined'}]},
    {start: {dateTime: '2026-03-03T08:30:00Z'}}]) assert.ok(!matches(data));
});

test('weekends, holidays, an ongoing trip, and exclusive end dates', () => {
  const result = report([vacation('2026-02-27', '2026-03-07')], {...settings, excluded: ['2026-03-03']});
  assert.equal(result.used, 3);
  assert.equal(result.booked, 2);
  assert.equal(result.balance, 8);
  assert.equal(result.available, 6);
  assert.equal(result.projected, 30);
  assert.equal(result.currentYear.expiring, 18);
  assert.equal(report([vacation('2026-02-28', '2026-03-02')]).used, 0);
  assert.equal(report([vacation('2026-03-03', '2026-03-04')]).used, 1);
});

test('overlap, rescheduling and deletion are reflected without double deductions', () => {
  const first = vacation('2026-03-02', '2026-03-05');
  const second = vacation('2026-03-04', '2026-03-07');
  const result = report([second, first]);
  assert.equal(result.available, 6);
  assert.equal(result.trips[1].shared, 1);
  assert.equal(report([second]).available, 8);
  assert.equal(report([vacation('2026-03-05', '2026-03-08')]).available, 9);
  assert.equal(report([]).available, 11);
});

test('dates outside the window are clipped and deficits remain visible', () => {
  const result = report([vacation('2025-12-24', '2026-01-03'), vacation('2027-12-31', '2028-01-04')]);
  assert.equal(result.used, 2);
  assert.equal(result.booked, 1);
  assert.equal(report([vacation('2026-03-04', '2026-03-07')], {start: '2026-03-04', opening: 1}).available, -2);
});

test('day counts are stable across DST and leap days', () => {
  assert.equal(report([vacation('2026-03-27', '2026-03-31')]).booked, 2);
  const leap = tracker.calculate_({start: '2024-02-01', opening: 0}, '2024-02-29',
    '2024-03-31', [vacation('2024-02-28', '2024-03-01')]);
  assert.equal(leap.used, 2);
});

function form(start, opening, monthlyRate = '2', country = '') {
  const inputs = Object.fromEntries(Object.entries({opening, monthlyRate, country})
    .map(([key, value]) => [key, {stringInputs: {value: [value]}}]));
  inputs.start = {dateInput: {msSinceEpoch: String(Date.parse(start + 'T00:00:00Z'))}};
  return inputs;
}

test('settings handle decimal commas, Nordic dropdown values and calendar dates', () => {
  const parse = (...args) => tracker.parseSettings_(form(...args));
  assert.equal(parse('2026-01-01', '2,5').opening, 2.5);
  assert.equal(parse('2026-01-01', '0', '2,5', 'SE').monthlyRate, 2.5);
  for (const code of ['DK', 'FO', 'FI', 'GL', 'IS', 'NO', 'SE', 'AX']) {
    assert.equal(parse('2026-01-01', '0', '2', code).country, code);
  }
  assert.equal(parse('2026-01-01', '0', '0', 'NONE').country, '');
  assert.throws(() => parse('2026-01-01', '0', '2', 'GB'), /country/);
  for (const invalid of ['', '-1', 'NaN', '1.2.3']) {
    assert.throws(() => parse('2026-01-01', '0', invalid), /monthly rate/);
  }
  assert.throws(() => tracker.parseSettings_({}), /valid date/);
  assert.throws(() => parse('2026-01-01', ''), /number/);
  assert.equal(parse('2032-02-29', '4').start, '2032-02-29');
});

test('custom rates apply to current and future vacation days, including zero and mid-month starts', () => {
  const result = report([], {...settings, monthlyRate: 2.5});
  assert.equal(result.earned, 7.5);
  assert.equal(result.balance, 12.5);
  assert.equal(result.projected, 37.5);
  assert.equal(report([], {...settings, monthlyRate: 0}).projected, 0);
  assert.equal(report([], {...settings, monthlyRate: 0}).balance, 5);
  assert.equal(tracker.earned_('2026-01-03', '2026-02-01', 1.75), 1.75);
});

test('January drops unused January–September days and last year’s opening balance', () => {
  const jan = tracker.calculate_(settings, '2027-01-01', '2028-12-31', []);
  assert.equal(jan.expired, 23);
  assert.equal(jan.balance, 8);
  assert.equal(jan.currentYear.opening, 6);
  const later = tracker.calculate_(settings, '2028-01-01', '2029-12-31', []);
  assert.equal(later.expired, 47);
  assert.equal(later.balance, 8);
  assert.equal(later.currentYear.opening, 6);
});

test('use expiring days first, then reduce the October–December amount', () => {
  const opts = {...settings, opening: 0};
  const few = report([vacation('2026-10-05', '2026-10-10')], opts);
  assert.equal(few.currentYear.expiring, 13);
  assert.equal(few.currentYear.carry, 6);
  const many = [vacation('2026-11-02', '2026-11-28')];
  const end = tracker.calculate_(opts, '2026-12-31', '2027-12-31', many);
  assert.equal(end.used, 20);
  assert.equal(end.currentYear.carry, 4);
  assert.equal(end.currentYear.expiring, 0);
  assert.equal(tracker.calculate_(opts, '2027-01-01', '2028-12-31', many).balance, 6);
});

test('cross-year trips cannot consume expired days or reduce this year twice', () => {
  const trip = vacation('2026-12-31', '2027-01-05');
  const before = tracker.calculate_(settings, '2026-12-30', '2027-12-31', [trip]);
  assert.equal(before.bookedThisYear, 1);
  assert.equal(before.booked, 3);
  assert.equal(before.available, 28);
  assert.equal(before.currentYear.expiring, 22);
  assert.equal(before.projected, 28);
  const after = tracker.calculate_(settings, '2027-01-04', '2028-12-31', [trip]);
  assert.equal(after.balance, 6);
  assert.equal(after.expired, 22);
});

test('future tracking dates defer the opening balance and skip earlier events', () => {
  const future = {...settings, start: '2031-10-02', monthlyRate: 2.5};
  const result = tracker.calculate_(future, '2026-03-04', '2032-12-31',
    [vacation('2031-09-01', '2031-09-12'), vacation('2031-12-01', '2031-12-02')]);
  assert.equal(result.balance, 0);
  assert.equal(result.available, 0);
  assert.equal(result.earned, 0);
  assert.equal(result.booked, 1);
  assert.equal(result.currentYear.expiring, 4);
  assert.equal(result.currentYear.carry, 5);
  assert.equal(result.projected, 35);
  assert.equal(tracker.calculate_(future, '2031-10-02', '2032-12-31', []).balance, 5);
});

test('September and October earnings are separated even with a fractional monthly rate', () => {
  const result = report([], {start: '2026-09-01', opening: 0, monthlyRate: 2.25});
  assert.equal(result.currentYear.expiring, 2.25);
  assert.equal(result.currentYear.carry, 6.75);
  const debt = tracker.calculate_({start: '2026-12-01', opening: -3}, '2027-01-01', '2028-12-31', []);
  assert.equal(debt.currentYear.opening, -1);
  assert.equal(debt.balance, 1);
});

function holidayApi(fetchAll) {
  const cache = new Map();
  return vm.runInNewContext(source + '\n({holidaysForTrips_, calculate_})', {
    CacheService: {getScriptCache: () => ({get: key => cache.get(key), put: (key, json) => cache.set(key, json)})},
    UrlFetchApp: {fetchAll}
  });
}

const response = (rows, code = 200) => ({getResponseCode: () => code, getContentText: () => JSON.stringify(rows)});
const holiday = (date, overrides = {}) => ({
  countryCode: 'SE', nationalHoliday: true, holidayTypes: ['Public'], date, ...overrides
});

test('requests only affected years, caches by country and excludes only nationwide public days', () => {
  const requests = [];
  const api = holidayApi(batch => batch.map(({url}) => {
    requests.push(url);
    if (url.endsWith('NO/2026')) return response([holiday('2026-01-01', {countryCode: 'NO'})]);
    if (url.endsWith('SE/2027')) return response([holiday('2027-01-01')]);
    return response([holiday('2026-12-29', {nationalHoliday: false}),
      holiday('2026-12-30', {holidayTypes: ['Observance']}), holiday('2026-12-31')]);
  }));
  const opts = {...settings, start: '2024-01-01', country: 'SE'};
  const events = [vacation('2026-12-29', '2027-01-05'), vacation('2025-03-01', '2025-03-05', {summary: 'Meeting'})];
  const dates = api.holidaysForTrips_(opts, '2027-12-31', events);
  assert.deepEqual([...dates], ['2026-12-31', '2027-01-01']);
  const result = api.calculate_(opts, '2026-12-31', '2027-12-31', events, dates);
  assert.equal(result.used, 2);
  assert.equal(result.booked, 1);
  assert.equal(result.trips[0].skipped, 2);
  api.holidaysForTrips_(opts, '2027-12-31', events);
  api.holidaysForTrips_({...opts, country: 'NO'}, '2027-12-31', [vacation('2026-12-20', '2027-01-01')]);
  api.holidaysForTrips_(settings, '2027-12-31', events);
  api.holidaysForTrips_(opts, '2027-12-31', []);
  assert.deepEqual(requests, ['SE/2026', 'SE/2027', 'NO/2026'].map(path => 'https://nagerholidays.com/api/v4/Holidays/' + path));
});

test('unavailable or malformed years cannot silently charge holidays', () => {
  for (const bad of [response([], 503), response([]), response([{}]), response([holiday('2026-02-31')])]) {
    const api = holidayApi(() => [bad]);
    assert.throws(() => api.holidaysForTrips_({...settings, country: 'SE'}, '2027-12-31',
      [vacation('2026-01-01', '2026-01-02')]));
  }
});

test('Apps Script setup, paginated reads, refresh and invalid settings with fake services', () => {
  let saved;
  let deleted = false;
  let unavailable = true;
  let pages = 0;
  const calls = [];
  const builder = new Proxy({}, {get: (_, name) => (...args) => {
    calls.push([name, args[0]]);
    return builder;
  }});
  const app = vm.runInNewContext(source + '\n({vacationHome, saveVacationSettings, refreshVacation, editVacationSettings})', {
    CardService: builder,
    CacheService: {getScriptCache: () => ({get: () => null, put: () => {}})},
    UrlFetchApp: {fetchAll: () => [unavailable ? response([], 503) : response([holiday('2026-03-04')])]},
    Utilities: {formatDate: () => '2026-03-04'},
    PropertiesService: {getUserProperties: () => ({
      getProperty: () => saved, setProperty: (_, json) => { saved = json; }
    })},
    Calendar: {Events: {list: (id, opts) => {
      assert.equal(id, 'primary');
      if (opts.fields === 'timeZone') return {timeZone: 'Europe/Stockholm'};
      pages++;
      assert.equal(opts.q, 'Vacation');
      assert.equal(opts.singleEvents, true);
      if (!opts.pageToken) return {nextPageToken: 'next'};
      assert.equal(opts.pageToken, 'next');
      return deleted ? {} : {items: [vacation('2026-03-04', '2026-03-06', {location: 'A & B'})]};
    }}}
  });
  const saw = text => calls.some(([_, value]) => typeof value === 'string' && value.includes(text));
  app.vacationHome();
  assert.ok(saw('Set up vacation days'));
  assert.ok(calls.some(([name, value]) => name === 'setValueInMsSinceEpoch' && value === Date.UTC(2026, 0, 1)));
  assert.ok(saw('href="https://nagerholidays.com/api"'));
  assert.deepEqual(calls.filter(([name]) => name === 'addItem').map(([,value]) => value),
    ['Weekends only', 'Denmark', 'Faroe Islands', 'Finland', 'Greenland', 'Iceland', 'Norway', 'Sweden', 'Åland Islands']);
  calls.length = 0;
  app.saveVacationSettings({commonEventObject: {formInputs: form('2026-01-01', '5')}});
  assert.equal(pages, 2);
  assert.ok(saw('9 days left to book'));
  assert.ok(saw('Before expiry  <b>27 days</b>'));
  assert.ok(saw('<font color="#D93025"><b>Use by 31 Dec 2026 · 21 days</b></font>'));
  assert.ok(saw('Starting days included  <b>5 days</b>'));
  assert.ok(!saw('Carried from 2025'));
  assert.ok(saw('Projected carryover to 2027  <b>6 days</b>'));
  assert.ok(saw('Settings'));
  for (const hidden of ['2027 year-end forecast', '2027 forecast', 'Opening balance', 'Vacation days per month', 'Holidays', '1 Jan 2026']) {
    assert.ok(!saw(hidden), hidden + ' should be absent from the summary');
  }
  assert.ok(saw('A &amp; B'));
  assert.deepEqual(JSON.parse(saved), {...settings, monthlyRate: 2, country: ''});
  deleted = true;
  app.refreshVacation();
  assert.ok(saw('11 days left to book'));
  app.editVacationSettings();
  app.saveVacationSettings({commonEventObject: {formInputs: form('bad', '5')}});
  assert.ok(saw('valid date'));
  assert.deepEqual(JSON.parse(saved), {...settings, monthlyRate: 2, country: ''});
  deleted = false;
  saved = JSON.stringify({...settings, excluded: ['2026-03-05']});
  app.editVacationSettings();
  assert.ok(saw('manually skipped dates'));
  calls.length = 0;
  app.saveVacationSettings({commonEventObject: {formInputs: form('2026-01-01', '5', '2.5', 'SE')}});
  assert.deepEqual(JSON.parse(saved), {...settings, monthlyRate: 2.5, country: 'SE'});
  assert.ok(saw('Could not load holidays for Sweden'));
  assert.ok(!saw('left to book'));
  unavailable = false;
  app.refreshVacation();
  assert.ok(saw('11.5 days left to book'));
  assert.ok(saw('1 booked · 1 skipped'));
  saved = JSON.stringify({...settings, opening: 0, monthlyRate: 0});
  calls.length = 0;
  app.refreshVacation();
  assert.ok(saw('No vacation days expiring'));
  assert.ok(!saw('#D93025'));
  assert.ok(saw('Projected carryover to 2027  <b>0 days</b>'));
  assert.ok(saw('Shortfall  <b>2 days</b>'));

  saved = JSON.stringify({...settings, start: '2025-12-01', opening: 0});
  calls.length = 0;
  app.refreshVacation();
  assert.ok(saw('Carried from 2025  <b>2 days</b>'));
  assert.ok(saw('Projected carryover to 2027  <b>6 days</b>'));
  assert.ok(!saw('Starting days included'));

  saved = JSON.stringify({...settings, start: '2025-12-01', opening: -3});
  calls.length = 0;
  app.refreshVacation();
  assert.ok(saw('Carried from 2025  <b>0 days</b>'));
  assert.ok(saw('Prior shortfall  <b>1 day</b>'));
});

test('setup preview responds to changes in rate and country', () => {
  const guide = fs.readFileSync(__dirname + '/Setup.html', 'utf8');
  const fields = {opening: {value: '10'}, included: {}, rate: {value: '2'}, sweden: {checked: true},
    book: {checked: true}, remaining: {}, debit: {}, earned: {},
    extra: {value: '0'}, beforeExpiry: {}, expiring: {}, expiryRow: {dataset: {}}, carry: {}, shortfall: {}};
  vm.runInNewContext(guide.split('<script>')[1].split('</script>')[0], {
    document: {querySelectorAll: () => [], getElementById: id => fields[id]}
  });
  assert.equal(fields.remaining.textContent, '12 days');
  assert.equal(fields.included.textContent, 10);
  assert.equal(fields.beforeExpiry.textContent, 30);
  assert.equal(fields.expiring.textContent, 24);
  assert.equal(fields.expiryRow.dataset.warning, 'true');
  assert.equal(fields.carry.textContent, 6);
  fields.rate.value = '2.5';
  fields.rate.oninput();
  assert.equal(fields.remaining.textContent, '13.5 days');
  fields.sweden.checked = false;
  fields.sweden.onchange();
  assert.equal(fields.remaining.textContent, '11.5 days');
  fields.sweden.checked = true;
  fields.opening.value = '0';
  fields.rate.value = '2';
  fields.extra.value = '16';
  fields.extra.oninput();
  assert.equal(fields.expiring.textContent, 0);
  assert.equal(fields.beforeExpiry.textContent, 4);
  assert.equal(fields.included.textContent, 0);
  assert.equal(fields.expiryRow.dataset.warning, 'false');
  assert.equal(fields.carry.textContent, 4);
});
