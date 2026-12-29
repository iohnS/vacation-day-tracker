const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const source = fs.readFileSync(__dirname + '/Code.gs', 'utf8');
const load = (services = {}) => vm.runInNewContext(source + `
  ({defaultPolicy_, calculate_, parseSettings_, changePolicy_, holidaysForTrips_,
    planningPeriod_, validateTimeline_, editVacationSettings, showVacationPolicies, refreshVacationPolicyFields,
    addVacationPolicy, editVacationPolicy, saveVacationPolicy, saveVacationSettings,
    confirmVacationPolicyRemoval, refreshVacation, storeSettings_})`, services);
const api = load();
const start = '2026-01-01';
const calendarList = {get: () => ({timeZone: 'Europe/Stockholm'}), list: () => ({items: []})};
const policy = (date, overrides = {}) => ({...api.defaultPolicy_(date), ...overrides});
const options = (first, ...later) => api.validateTimeline_({
  start: first.effectiveFrom, opening: 0, policies: [first, ...later]
});
const trip = (from, until) => ({
  id: from, summary: 'Vacation', start: {date: from}, end: {date: until}
});
const run = (settings, today, trips = [], holidays = []) => {
  const end = api.planningPeriod_(settings.policies, today).end;
  return api.calculate_(settings, today, end, trips, holidays);
};
const input = value => ({stringInputs: {value: [].concat(value).map(String)}});
const picker = date => ({dateInput: {msSinceEpoch: String(Date.parse(date))}});
function form(overrides = {}) {
  const p = policy(start, overrides);
  const fields = {...p, borrowing: p.borrow ? 'yes' : 'no', carryMonths: p.carryMonths.join(', '),
    opening: '0', keywords: 'PTO, Vacation', calendarIds: 'primary'};
  return {...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, input(v)])), start: picker(start)};
}

test('rate snapshots pay for the month worked, including the final grant at rollover', () => {
  const s = options(policy(start), policy('2026-07-01', {monthlyRate: 2.5}),
    policy('2027-01-01', {monthlyRate: 3}));
  assert.equal(run(s, '2026-06-30').balance, 10);
  assert.equal(run(s, '2026-07-01').balance, 12);
  assert.equal(run(s, '2026-08-01').balance, 14.5);
  assert.equal(run(s, '2026-08-01').currentYear.earned, 27);
  assert.equal(run(s, '2027-01-01').balance, 7.5);
  assert.equal(run(s, '2027-02-01').balance, 10.5);
  const r = run(s, '2027-02-01', [trip('2026-01-05', '2026-01-07')]);
  assert.equal(r.trips[0].unpaid, 2);
  assert.equal(r.balance, 10.5);
});

test('a change from monthly to annual pays once at the custom reset, including across a trip', () => {
  const initial = {yearStart: '04-01', carryover: 'none'};
  const s = options(policy('2025-04-01', initial),
    policy('2026-04-01', {...initial, method: 'annual', annualDays: 20}),
    policy('2026-04-15', {...initial, method: 'annual', annualDays: 20, workdays: [1, 2]}));
  const result = run(s, '2026-04-16', [trip('2026-03-31', '2026-04-03')]);
  assert.equal(result.trips[0].paid, 3);
  assert.equal(result.currentYear.paidUsed, 2);
  assert.equal(result.currentYear.end, '2027-03-31');
  assert.equal(result.earnedThisYear, 20);
  assert.equal(result.balance, 18);
  assert.equal(run(s, '2027-04-01').balance, 20);
});

test('mid-month reset, leap day and partial first year grant no month twice', () => {
  const s = options(policy('2024-02-15', {yearStart: '02-20', carryover: 'all'}));
  assert.equal(run(s, '2024-02-19').currentYear.earned, 0);
  assert.equal(run(s, '2024-02-29').balance, 0);
  assert.equal(run(s, '2024-03-01').balance, 2);
  assert.equal(run(s, '2025-02-20').balance, 24);
  const moved = options(policy(start), policy('2027-01-01', {yearStart: '04-01'}));
  assert.equal(run(moved, '2027-01-01').currentYear.end, '2027-03-31');
  assert.equal(run(moved, '2027-04-01').currentYear.earned, 24);
});

test('carryover applies only to unused days, with distinct modes and no compounding of old transfers', () => {
  for (const [mode, amount] of Object.entries({none: 0, all: 9, limit: 4, percent: 2.25, months: 9})) {
    const s = options(policy(start, {method: 'annual', annualDays: 10, carryover: mode,
      carryLimit: 4, carryPercent: 25, carryMonths: [1]}));
    const trips = [trip('2026-01-05', '2026-01-06')];
    const closing = run(s, '2026-12-31', trips).currentYear;
    assert.equal(closing.carry, amount, mode);
    assert.equal(closing.expiring, 9 - amount, mode);
    assert.equal(run(s, '2027-01-01', trips).balance, 10 + amount);
    assert.ok(run(s, '2028-01-01', trips).balance <= 20);
  }
  const s = options(policy(start, {carryover: 'months', carryMonths: [1]}));
  assert.equal(run(s, '2026-12-31', [trip('2026-02-02', '2026-02-04')]).currentYear.carry, 0);
});

test('transferred days are usable through the deadline and expire before the next trip', () => {
  const s = options(policy(start, {method: 'annual', annualDays: 5, carryover: 'all', expiry: '03-31'}),
    policy('2027-01-01', {method: 'annual', annualDays: 0, carryover: 'none'}));
  const events = [trip('2027-03-31', '2027-04-02')];
  const before = run(s, '2027-03-31', events);
  assert.equal(before.balance, 4);
  assert.equal(before.currentYear.deadlines[0].date, '2027-03-31');
  assert.equal(before.currentYear.expiring, 4);
  assert.equal(before.trips[0].paid, 1);
  assert.equal(before.trips[0].unpaid, 1);
  const after = run(s, '2027-04-01', events);
  assert.equal(after.balance, 0);
  assert.equal(after.expired, 4);
  assert.equal(after.currentYear.expiring, 0);
  assert.equal(run(s, '2028-01-01', events).expired, 4);
});

test('permanent transfers survive later no-carry policies and are spent after expiring days', () => {
  const s = options(policy(start, {method: 'annual', annualDays: 5, carryover: 'all', expiry: 'never'}),
    policy('2027-01-01', {method: 'annual', annualDays: 2, carryover: 'none'}));
  const events = [trip('2027-02-01', '2027-02-04')];
  assert.equal(run(s, '2027-03-01', events).balance, 4);
  assert.equal(run(s, '2029-01-01', events).balance, 6);
});

test('borrowing is date-specific, fractional, limited to scheduled earnings and repaid once', () => {
  const initial = {monthlyRate: 0.25};
  const s = options(policy(start, initial), policy('2026-01-06', {...initial, borrow: true}),
    policy('2026-07-01', {monthlyRate: 0, borrow: true}),
    policy('2027-01-01', {monthlyRate: 50}));
  const events = [trip('2026-01-05', '2026-01-09')];
  assert.equal(run(s, '2026-01-05').available, 0);
  assert.equal(run(s, '2026-01-06').available, 1.5);
  const r = run(s, '2026-01-08', events);
  assert.equal(r.trips[0].paid, 1.5);
  assert.equal(r.trips[0].borrowed, 1.5);
  assert.equal(r.trips[0].unpaid, 2.5);
  assert.equal(r.balance, -1.5);
  assert.equal(r.available, 0);
  assert.equal(run(s, '2026-02-01', events).balance, -1.25);
  assert.equal(run(s, '2026-07-01', events).balance, 0);
  assert.equal(run(s, '2027-01-01', events).balance, 0);
});

test('one trip switches workdays and holiday country on the effective date', () => {
  const s = options(policy(start, {country: 'SE'}), policy('2026-03-06', {country: 'NO', workdays: [5, 6]}));
  const events = [trip('2026-03-04', '2026-03-09')];
  const requests = [];
  const service = load({
    CacheService: {getScriptCache: () => ({get: () => null, put: () => {}})},
    UrlFetchApp: {fetchAll: batch => batch.map(({url}) => {
      requests.push(url);
      const countryCode = url.split('/').at(-2);
      const dates = countryCode === 'SE' ? ['05', '06'] : ['04', '07', '08'];
      return {getResponseCode: () => 200, getContentText: () => JSON.stringify(dates.map(day => ({
        countryCode, date: '2026-03-' + day, nationalHoliday: true, holidayTypes: ['Public']
      })))};
    })}
  });
  const holidays = service.holidaysForTrips_(s, '2026-12-31', events);
  assert.equal(requests.length, 2);
  assert.deepEqual([...holidays], ['2026-03-05', '2026-03-07', '2026-03-08']);
  const r = run(s, '2026-03-10', events, holidays);
  assert.equal(r.used, 2);
  assert.equal(r.trips[0].skipped, 2);
});

test('history validation covers neighbors, date rules and malformed policy input', () => {
  const s = api.parseSettings_(form());
  const change = (date, p) => api.changePolicy_(s, date, 'add', form(p));
  assert.throws(() => change(start, {}), /new date/);
  assert.throws(() => change('2026-03-02', {monthlyRate: 3}), /first of a month/);
  assert.throws(() => change('2026-05-01', {method: 'annual'}), /boundary/);
  for (const invalid of [{yearStart: '02-29'}, {expiry: 'custom', expiryDate: '04-31'}, {carryMonths: [13]},
    {workdays: []}, {carryover: 'percent', carryPercent: 101}, {method: 'annual', annualDays: -1},
    {carryover: 'limit', carryLimit: -1}]) {
    assert.throws(() => change('2027-01-01', invalid));
  }
  const changed = change('2027-01-01', {yearStart: '04-01'});
  const later = api.changePolicy_(changed, '2027-04-01', 'add', form({yearStart: '04-01', method: 'annual'}));
  assert.throws(() => api.changePolicy_(later, '2027-01-01', 'remove'), /boundary/);
  assert.throws(() => api.parseSettings_({...form(), start: picker('2027-01-02')}, later), /unique/);
  assert.equal(later.policies.length, 3);
});

test('allowance and carryover controls follow both selections in setup, added policies and edits', () => {
  const calls = [];
  const builder = new Proxy({}, {get: (_, name) => name === 'SelectionInputType' ? {RADIO_BUTTON: 'radio'} : (...args) => {
    calls.push([name, ...args]);
    return builder;
  }});
  let saved = null;
  let writes = 0;
  const service = load({
    CardService: builder, Utilities: {formatDate: () => start},
    Calendar: {CalendarList: calendarList},
    PropertiesService: {getUserProperties: () => ({
      getProperty: () => saved, setProperty: () => { writes++; }
    })}
  });
  const check = (action, expected, method = 'monthly') => {
    const fields = calls.filter(([name]) => name === 'setFieldName').map(([, key]) => key);
    assert.deepEqual(fields.filter(key => ['method', 'monthlyRate', 'annualDays', 'borrowing', 'yearStart'].includes(key)),
      method === 'monthly' ? ['method', 'monthlyRate', 'borrowing', 'yearStart'] : ['method', 'annualDays', 'yearStart']);
    assert.deepEqual(fields.filter(key => key.startsWith('carry') || key.startsWith('expiry')),
      ['carryover', ...expected]);
    const showExpiry = expected.includes('expiry');
    assert.equal(calls.filter(([name]) => name === 'setOnChangeAction').length, showExpiry ? 3 : 2);
    assert.equal(calls.some(([name, value]) => name === 'setType' && value === 'radio'), showExpiry);
    const selections = calls.filter(([name, , key, selected]) =>
      name === 'addItem' && ['next', 'never', 'custom'].includes(key) && selected);
    assert.equal(selections.length, showExpiry ? 1 : 0);
    assert.ok(calls.some(([name, value]) => name === 'setPersistValues' && value));
    const [, params] = calls.find(([name, v]) => name === 'setParameters' && v.policyDraft);
    assert.equal(params.action, action);
    return params;
  };
  const toggle = (parameters, mode, edits = {}) => {
    calls.length = 0;
    service.refreshVacationPolicyFields({commonEventObject: {
      parameters, formInputs: {carryover: input(mode), ...edits}
    }});
  };
  service.editVacationSettings();
  toggle(check('settings', ['carryMonths', 'expiry']), 'months', {
    method: input('annual'), monthlyRate: input('2,75'), borrowing: input('yes'), yearStart: input('04-01')
  });
  toggle(check('settings', ['carryMonths', 'expiry'], 'annual'), 'limit', {annualDays: input('27')});
  toggle(check('settings', ['carryLimit', 'expiry'], 'annual'), 'limit', {
    method: input('monthly'), carryLimit: input('9')
  });
  check('settings', ['carryLimit', 'expiry']);
  for (const draft of ['2,75', '04-01', '9']) {
    assert.ok(calls.some(([name, value]) => name === 'setValue' && value === draft));
  }
  assert.ok(calls.some(([name, , value, selected]) => name === 'addItem' && value === 'yes' && selected));
  toggle(check('settings', ['carryLimit', 'expiry']), 'limit', {method: input('annual')});
  assert.ok(calls.some(([name, value]) => name === 'setValue' && value === '27'));
  toggle(check('settings', ['carryLimit', 'expiry'], 'annual'), 'months', {method: input('monthly')});
  toggle(check('settings', ['carryMonths', 'expiry']), 'limit', {carryMonths: input('6, 12')});
  toggle(check('settings', ['carryLimit', 'expiry']), 'limit', {carryLimit: input('3,5'), expiry: input('custom')});
  toggle(check('settings', ['carryLimit', 'expiry', 'expiryDate']), 'limit', {
    expiryDate: input('05-31'), expiry: input('never')
  });
  toggle(check('settings', ['carryLimit', 'expiry']), 'none');
  toggle(check('settings', []), 'all');
  toggle(check('settings', ['expiry']), 'percent');
  toggle(check('settings', ['carryPercent', 'expiry']), 'limit', {expiry: input('custom')});
  check('settings', ['carryLimit', 'expiry', 'expiryDate']);
  for (const draft of ['3,5', '05-31']) {
    assert.ok(calls.some(([name, value]) => name === 'setValue' && value === draft));
  }
  const date = '2027-01-01';
  saved = JSON.stringify(options(policy(start, {carryover: 'none'}),
    policy(date, {method: 'annual', carryover: 'percent', expiry: '03-31'})));
  calls.length = 0;
  service.addVacationPolicy({commonEventObject: {formInputs: {effectiveFrom: picker('2026-07-01')}}});
  toggle(check('add', []), 'months', {method: input('annual')});
  assert.equal(check('add', ['carryMonths', 'expiry'], 'annual').date, '2026-07-01');
  calls.length = 0;
  service.editVacationPolicy({commonEventObject: {parameters: {date}}});
  assert.ok(calls.some(([name, value]) => name === 'setValue' && value === '03-31'));
  toggle(check('edit', ['carryPercent', 'expiry', 'expiryDate'], 'annual'), 'none', {method: input('monthly')});
  assert.equal(check('edit', []).date, date);
  assert.ok(calls.some(([name, key]) => name === 'setFieldName' && key === 'effectiveFrom'));
  assert.equal(writes, 0);
});

test('saving validates only the selected allowance and annual plans never borrow', () => {
  const monthly = form({monthlyRate: '2,5', borrow: true, annualDays: -1});
  assert.equal(api.parseSettings_(monthly).policies[0].monthlyRate, 2.5);
  delete monthly.annualDays;
  assert.equal(api.parseSettings_(monthly).policies[0].borrow, true);
  const annual = form({method: 'annual', annualDays: 26, monthlyRate: -1, borrow: true});
  assert.equal(api.parseSettings_(annual).policies[0].borrow, false);
  delete annual.monthlyRate;
  delete annual.borrowing;
  assert.equal(run(api.parseSettings_(annual), start).balance, 26);
  delete annual.annualDays;
  assert.throws(() => api.parseSettings_(annual), /annual vacation days/);
});

test('only visible carryover fields are validated on save', () => {
  const invalid = {carryMonths: [13], carryPercent: 101, carryLimit: -1};
  for (const [mode, active] of Object.entries({
    none: {expiry: 'invalid'}, all: {}, months: {carryMonths: [8, 9]},
    limit: {carryLimit: '2,5'}, percent: {carryPercent: 40}
  })) {
    const inputs = form({...invalid, carryover: mode, ...active});
    const p = api.parseSettings_(inputs).policies[0];
    assert.equal(p.carryover, mode);
    if (mode === 'limit') assert.equal(p.carryLimit, 2.5);
    if (mode === 'percent') assert.equal(p.carryPercent, 40);
    if (mode === 'months') assert.deepEqual([...p.carryMonths], [8, 9]);
    if (mode !== 'none') assert.throws(() => api.parseSettings_({
      ...inputs, expiry: input('custom'), expiryDate: input('04-31')
    }), /MM-DD/);
  }
});

test('expiry requires one selection and only custom dates need a valid month and day', () => {
  const parse = (expiry, expiryDate) => api.parseSettings_({
    ...form(), expiry: input(expiry), expiryDate: input(expiryDate)
  }).policies[0].expiry;
  assert.equal(parse('next', 'invalid'), 'next');
  assert.equal(parse('never', 'invalid'), 'never');
  assert.equal(parse('custom', '03-31'), '03-31');
  assert.throws(() => parse('custom', ''), /MM-DD/);
  assert.throws(() => parse([], ''), /one valid expiry/);
  assert.throws(() => parse(['next', 'never'], ''), /one valid expiry/);
});

test('moving an effective date across another policy reorders the timeline and recalculates accrual', () => {
  const april = '2026-04-01';
  const july = '2026-07-01';
  const s = options(policy(start), policy(april, {monthlyRate: 3}), policy(july, {monthlyRate: 4}));
  const move = date => api.changePolicy_(s, april, 'edit', {
    ...form({monthlyRate: 3}), effectiveFrom: picker(date)
  });
  const moved = move('2026-09-01');
  assert.deepEqual(Array.from(moved.policies, p => [p.effectiveFrom, p.monthlyRate]),
    [[start, 2], [july, 4], ['2026-09-01', 3]]);
  assert.equal(run(moved, '2026-10-01').balance, 6 * 2 + 2 * 4 + 3);
  assert.equal(run(move('2026-02-01'), '2026-03-01').balance, 5);
  assert.throws(() => move(start), /after the tracking start/);
  assert.throws(() => move(july), /already starts/);
  assert.throws(() => move('2026-05-04'), /first of a month/);
  assert.throws(() => move('invalid'), /valid date/);
  assert.equal(s.policies[1].effectiveFrom, april);
});

test('sidebar migrates legacy settings and lets users schedule, correct and remove policies safely', () => {
  const calls = [];
  const builder = new Proxy({}, {get: (_, name) => (...args) => {
    calls.push([name, ...args]);
    return builder;
  }});
  const sees = label => calls.some(([, v]) => typeof v === 'string' && v.includes(label));
  let saved = JSON.stringify({start, monthlyRate: 1.5, opening: 3, keywords: ['PTO']});
  let today = '2026-03-01';
  let events = [];
  const service = load({
    CardService: builder, Utilities: {formatDate: () => today},
    PropertiesService: {getUserProperties: () => ({
      getProperty: () => saved, setProperty: (_, json) => { saved = json; }
    })},
    Calendar: {CalendarList: calendarList, Events: {list: () => ({items: events})}}
  });
  const click = (action, date, formInputs) => ({commonEventObject: {parameters: {date, action}, formInputs}});
  const july = '2026-07-01';
  service.editVacationSettings();
  assert.ok(sees('Policy history & changes'));
  assert.ok(sees('Working days'));
  assert.ok(sees('Annual allowance up front'));
  service.showVacationPolicies();
  assert.ok(sees('Active · 1 Jan 2026'));
  service.addVacationPolicy(click('add', july, {effectiveFrom: picker(july)}));
  assert.ok(sees('New policy'));
  assert.ok(sees('1.5'));
  service.saveVacationPolicy(click('add', july, form({monthlyRate: '2,5'})));
  assert.ok(sees('Scheduled · 1 Jul 2026'));
  const scheduled = JSON.parse(saved);
  assert.equal(scheduled.opening, 3);
  assert.deepEqual(scheduled.keywords, ['PTO']);
  assert.deepEqual(scheduled.policies.map(p => p.monthlyRate), [1.5, 2.5]);
  service.saveVacationPolicy(click('add', july, form()));
  assert.ok(sees('Choose a new date'));
  assert.deepEqual(JSON.parse(saved), scheduled);
  calls.length = 0;
  service.editVacationPolicy(click('edit', july));
  assert.ok(sees('Edit policy'));
  assert.ok(sees('Effective from'));
  assert.ok(calls.some(([name, value]) => name === 'setValueInMsSinceEpoch' && value === Date.parse(july)));
  const edit = date => service.saveVacationPolicy(click('edit', july, {
    ...form({monthlyRate: 3}), effectiveFrom: picker(date)
  }));
  edit('2026-08-03');
  assert.deepEqual(JSON.parse(saved), scheduled);
  edit(july);
  service.saveVacationSettings(click('', start, form({monthlyRate: 1})));
  assert.deepEqual(JSON.parse(saved).policies.map(p => p.monthlyRate), [1, 3]);
  const next = '2027-01-01';
  calls.length = 0;
  service.saveVacationPolicy(click('add', next, form({yearStart: '04-01', borrow: true, carryover: 'none'})));
  const headers = () => calls.filter(([name, title]) => name === 'setHeader' && typeof title === 'string')
    .map(([, title]) => title);
  assert.deepEqual(headers(), ['Scheduled · 1 Jul 2026', 'Scheduled · 1 Jan 2027', 'Active · 1 Jan 2026']);
  today = july;
  calls.length = 0;
  service.showVacationPolicies();
  assert.deepEqual(headers(), ['Scheduled · 1 Jan 2027', 'Active · 1 Jul 2026', 'Past · 1 Jan 2026']);
  const august = '2026-08-01';
  calls.length = 0;
  edit(august);
  assert.deepEqual(headers(), ['Scheduled · 1 Aug 2026', 'Scheduled · 1 Jan 2027', 'Active · 1 Jan 2026']);
  assert.deepEqual(JSON.parse(saved).policies.map(p => p.effectiveFrom), [start, august, next]);
  today = '2027-01-04';
  events = [trip(today, '2027-01-08')];
  calls.length = 0;
  service.refreshVacation();
  assert.ok(sees('1 Jan 2027 – 31 Mar 2027'));
  assert.ok(sees('Total earned in this period'));
  assert.ok(sees('Use by 31 Mar 2027'));
  service.confirmVacationPolicyRemoval(click('remove', august));
  assert.ok(sees('Remove the policy'));
  service.saveVacationPolicy(click('remove', august));
  assert.deepEqual(JSON.parse(saved).policies.map(p => p.effectiveFrom), [start, next]);
  const before = saved;
  service.saveVacationPolicy(click('remove', start));
  assert.equal(saved, before);
  assert.throws(() => service.storeSettings_({keywords: ['å'.repeat(5000)]}), /storage is full/);
  assert.equal(saved, before);
});

test('a future annual plan starts on the selected date and only charges selected workdays', () => {
  const s = api.parseSettings_({...form({workdays: [0, 6], method: 'annual', annualDays: '12,5',
    carryover: 'limit', carryLimit: '2,5'}), start: picker('2026-04-04')});
  const events = [trip('2026-04-03', '2026-04-07')];
  const early = run(s, '2026-04-03', events);
  assert.equal(early.balance, 0);
  assert.equal(early.currentYear.earned, 12.5);
  assert.equal(early.currentYear.paidBooked, 2);
  assert.equal(early.currentYear.carry, 2.5);
  assert.equal(run(s, '2026-04-04', events).balance, 11.5);
  assert.equal(run(s, '2027-01-01', events).balance, 15);
});

test('a closing payment lost before release is separate from actionable expiry warnings', () => {
  for (const [mode, blocked] of Object.entries({none: 2, limit: 1.5, months: 2, percent: 1, all: 0})) {
    const s = options(policy(start, {carryover: mode, carryLimit: 0.5, carryPercent: 50, carryMonths: [2]}));
    const plan = run(s, '2026-12-31').currentYear;
    assert.equal(plan.forfeited, blocked, mode);
    assert.equal(plan.deadlines[0].amount + blocked + plan.carry, 24);
  }
  const s = options(policy(start, {carryover: 'none', borrow: true}));
  assert.equal(run(s, '2026-12-31').currentYear.forfeited, 0);
});

test('changing the year start cannot shorten the previous policy’s promised transfer deadline', () => {
  const s = options(policy(start), policy('2027-01-01', {yearStart: '04-01', monthlyRate: 0}));
  assert.equal(run(s, '2027-04-01').balance, 6);
  assert.equal(run(s, '2027-12-31').currentYear.deadlines[0].date, '2027-12-31');
  assert.equal(run(s, '2028-01-01').balance, 0);
});
