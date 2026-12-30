const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {bundle, checkMarketplaceLogo} = require('./build.cjs');

const source = fs.readFileSync(__dirname + '/Code.gs', 'utf8');
const tracker = vm.runInNewContext(source + '\n({defaultPolicy_, calculate_, earned_, parseSettings_, vacationEvents_, isVacation_, saveVacationSettings, vacationHome, refreshVacation, editVacationSettings})', {});
const settings = {start: '2026-01-01', opening: 5};
const calendarList = {
  get: () => ({timeZone: 'Europe/Stockholm'}),
  list: () => ({items: [{id: 'me@example.com', primary: true}]})
};
const vacation = (start, end, extra = {}) => ({
  summary: 'Vacation: Paris', id: start, start: {date: start}, end: {date: end}, ...extra
});
const report = (events, options = settings) =>
  tracker.calculate_(options, '2026-03-04', '2027-12-31', events);

test('the installed script matches its modular source and is always English', () => {
  assert.equal(bundle().code, source.replace(/\r\n/g, '\n'));
  assert.doesNotMatch(source, /getActiveUserLocale|LanguageApp|\blanguage\b|LANGUAGES/);
  const api = vm.runInNewContext(source + '\n({days_,dateLabel_})', {});
  assert.equal(api.days_(1), '1 day');
  assert.equal(api.days_(2.5), '2.5 days');
  assert.equal(api.dateLabel_('2026-03-04'), '4 Mar 2026');
});

test('every holiday calendar uses the same editable list of vacation keywords', () => {
  const words = require('./config/keywords.json');
  const allowed = vm.runInNewContext(source + '\n({COUNTRY_CODES, vacationMatcher_})', {});
  assert.equal(new Set(words).size, words.length);
  for (const country of ['', ...allowed.COUNTRY_CODES]) {
    const matches = allowed.vacationMatcher_({country});
    for (const word of words) {
      assert.ok(matches(vacation('2026-03-02', '2026-03-03', {summary: word + ': Paris'})), country + ' ' + word);
    }
    assert.ok(!matches(vacation('2026-03-02', '2026-03-03', {summary: 'Vacation planning'})));
  }
});

test('custom keywords replace the defaults, normalize duplicates and match punctuation literally', () => {
  const runtime = vm.runInNewContext(source + '\n({titleHelp_, DEFAULT_KEYWORDS})', {});
  const parse = keywords => tracker.parseSettings_({...form('2026-01-01', '0'),
    keywords: {stringInputs: {value: [keywords]}}});
  const opts = parse(' PTO+, pto+; Time-off\nÅrsledighet\n<Free> & Away ');
  assert.deepEqual([...opts.keywords], ['PTO+', 'Time-off', 'Årsledighet', '<Free> & Away']);
  const item = summary => vacation('2026-03-02', '2026-03-03', {summary});
  for (const title of ['pto+: London', '[Time-off] Oslo', 'Årsledighet'.normalize('NFD')]) {
    assert.equal(report([item(title)], opts).used, 1);
  }
  for (const title of ['Vacation', 'Semester', 'PTOff', 'PTO+ planning', 'Team PTO+']) {
    assert.equal(report([item(title)], opts).used, 0);
  }
  assert.ok(runtime.titleHelp_(parse('<Free> & Away')).includes('&lt;Free&gt; &amp; Away'));
  assert.equal(parse(runtime.DEFAULT_KEYWORDS.join(', ')).keywords, undefined);
  assert.equal(report([item('Semester')], parse('')).used, 1);
  assert.equal(report([item('Vacation')], parse('')).used, 1);
  assert.throws(() => parse('a'.repeat(2100)), /too long/);
});

test('the setup guide matches both source files and permits holiday lookups', () => {
  const manifest = JSON.parse(fs.readFileSync(__dirname + '/appsscript.json', 'utf8'));
  const guide = fs.readFileSync(__dirname + '/Setup.html', 'utf8');
  const {name, universalActions, openLinkUrlPrefixes} = manifest.addOns.common;
  assert.equal(name, require('./config/messages.json').title);
  assert.ok(guide.includes('<title>' + name + ' · Setup</title>'));
  assert.deepEqual(universalActions.map(action => action.openLink),
    ['setup', 'support', 'privacy', 'terms'].map(page => 'https://vacation.iohn.se/' + page + '/'));
  for (const {openLink} of universalActions) {
    assert.ok(openLinkUrlPrefixes.some(prefix => openLink.startsWith(prefix)));
  }
  const embedded = guide.match(/id="appsscript\.json">([\s\S]*?)<\/textarea>/);
  assert.ok(embedded, 'Setup guide must include the manifest');
  assert.deepEqual(JSON.parse(embedded[1].replaceAll('&lt;', '<').replaceAll('&amp;', '&')), manifest);
  const script = guide.match(/id="Code\.gs">([\s\S]*?)<\/textarea>/);
  assert.equal(script[1].replaceAll('&lt;', '<').replaceAll('&amp;', '&'), source);
  assert.deepEqual(manifest.urlFetchWhitelist, ['https://nagerholidays.com/api/v4/Holidays/']);
  assert.ok(manifest.addOns.common.openLinkUrlPrefixes.includes('https://nagerholidays.com/api'));
  assert.deepEqual(manifest.oauthScopes.sort(), [
    'https://www.googleapis.com/auth/calendar.addons.execute',
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/calendar.events.readonly',
    'https://www.googleapis.com/auth/script.external_request'
  ]);
});

test('Marketplace release requires a Google-hosted icon, independent of the offline filename', () => {
  checkMarketplaceLogo('https://lh3.googleusercontent.com/opaque-image-id=s128');
  for (const url of ['https://vacation.iohn.se/logo.png', 'http://lh3.googleusercontent.com/icon',
    'https://lh3.googleusercontent.com/', 'https://lh3.googleusercontent.com.example.org/icon']) {
    assert.throws(() => checkMarketplaceLogo(url), /Store Listing/);
  }
});

test('Marketplace copy matches the app, links and scopes', () => {
  const listing = fs.readFileSync(__dirname + '/MARKETPLACE.md', 'utf8');
  const {addOns, oauthScopes} = require('./appsscript.json');
  const fields = [...listing.matchAll(/```text\r?\n([\s\S]*?)\r?\n```/g)].map(match => match[1]);
  const [name, short, details] = fields;
  assert.equal(name, addOns.common.name);
  assert.ok(name.length <= 50 && short.length <= 200 && details.length < 16000);
  assert.doesNotMatch(short + details, /Google Calendar(?!™)/);
  assert.ok(details.includes('Google Calendar™ is a trademark of Google LLC.'));
  for (const {openLink} of addOns.common.universalActions) assert.ok(listing.includes(openLink));
  for (const scope of oauthScopes) assert.ok(listing.includes(scope));
});

test('only completed months add to the spendable balance', () => {
  const {earned_} = tracker;
  assert.equal(earned_('2026-01-01', '2026-01-01'), 0);
  assert.equal(earned_('2026-01-02', '2026-01-31'), 0);
  assert.equal(earned_('2026-01-02', '2026-02-01'), 2);
  assert.equal(earned_('2025-02-01', '2026-01-31'), 22);
  assert.equal(report([]).balance, 9);
  assert.equal(report([]).projected, 30);
  assert.equal(report([]).currentYear.expiring, 23);
  assert.equal(report([]).currentYear.carry, 6);
});

test('2.5 days per month starts on February 1 and December arrives exactly once', () => {
  const opts = {...settings, opening: 0, monthlyRate: 2.5};
  const on = today => tracker.calculate_(opts, today, '2027-12-31', []);
  for (const [date, expected] of Object.entries({
    '2026-01-01': 0, '2026-01-31': 0, '2026-02-01': 2.5, '2026-02-28': 2.5,
    '2026-03-01': 5, '2026-12-01': 27.5, '2026-12-31': 27.5,
    '2027-01-01': 7.5, '2027-01-31': 7.5, '2027-02-01': 10
  })) assert.equal(on(date).balance, expected, date);
  const dec = on('2026-12-31');
  assert.equal(dec.currentYear.earned, 30);
  assert.equal(dec.currentYear.expiring, 22.5);
  assert.equal(on('2027-01-01').earnedThisYear, 0);
  assert.equal(on('2027-01-01').currentYear.opening, 7.5);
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
  assert.equal(result.balance, 6);
  assert.equal(result.available, 4);
  assert.equal(result.projected, 30);
  assert.equal(result.currentYear.expiring, 18);
  assert.equal(report([vacation('2026-02-28', '2026-03-02')]).used, 0);
  assert.equal(report([vacation('2026-03-03', '2026-03-04')]).used, 1);
});

test('overlap, rescheduling and deletion are reflected without double deductions', () => {
  const first = vacation('2026-03-02', '2026-03-05');
  const second = vacation('2026-03-04', '2026-03-07');
  const result = report([second, first]);
  assert.equal(result.available, 4);
  assert.equal(result.trips[1].shared, 1);
  assert.equal(report([second]).available, 6);
  assert.equal(report([vacation('2026-03-05', '2026-03-08')]).available, 7);
  assert.equal(report([]).available, 9);
});

test('dates outside the window are clipped and uncovered dates become unpaid', () => {
  const result = report([vacation('2025-12-24', '2026-01-03'), vacation('2027-12-31', '2028-01-04')]);
  assert.equal(result.used, 2);
  assert.equal(result.booked, 1);
  const limited = report([vacation('2026-03-04', '2026-03-07')], {start: '2026-03-04', opening: 1});
  assert.equal(limited.available, 0);
  assert.equal(limited.currentYear.unpaidBooked, 2);
  assert.equal(limited.currentYear.paidUsed, 1);
});

test('a ten-day January trip cannot draw on January earnings paid in February', () => {
  const opts = {...settings, opening: 0, monthlyRate: 2.5};
  const trip = vacation('2026-01-12', '2026-01-24');
  for (const today of ['2026-01-01', '2026-01-14', '2026-01-31', '2026-02-01']) {
    const r = tracker.calculate_(opts, today, '2027-12-31', [trip]);
    assert.equal(r.trips[0].paid, 0);
    assert.equal(r.trips[0].unpaid, 10);
    assert.equal(r.available, today === '2026-02-01' ? 2.5 : 0);
    assert.equal(r.currentYear.remaining, 30);
    assert.equal(r.currentYear.expiring, 22.5);
    assert.equal(r.currentYear.carry, 7.5);
    if (today === '2026-01-14') {
      assert.equal(r.currentYear.unpaidUsed, 3);
      assert.equal(r.currentYear.unpaidBooked, 7);
      assert.equal(r.balance, 0);
    }
  }
});

test('a month boundary makes new days available during the same event', () => {
  const opts = {start: '2026-03-15', opening: 0.25, monthlyRate: 1.5};
  const r = tracker.calculate_(opts, '2026-03-31', '2026-12-31', [vacation('2026-03-30', '2026-04-03')]);
  assert.equal(r.trips[0].paid, 1.75);
  assert.equal(r.trips[0].unpaid, 2.25);
  assert.equal(r.currentYear.paidUsed, 0.25);
  assert.equal(r.currentYear.paidBooked, 1.5);
  assert.equal(r.currentYear.unpaidUsed, 1.75);
  assert.equal(r.currentYear.unpaidBooked, 0.5);
});

test('earlier trips take priority and deleting them releases opening days for later trips', () => {
  const opts = {...settings, opening: 2.5, monthlyRate: 2.5, country: 'SE'};
  const first = vacation('2026-01-05', '2026-01-08');
  const later = vacation('2026-01-07', '2026-01-12');
  const run = events => tracker.calculate_(opts, '2026-01-02', '2026-12-31', events, ['2026-01-06']);
  const [a, b] = run([later, first]).trips;
  assert.equal(a.paid, 2);
  assert.equal(a.skipped, 1);
  assert.equal(b.shared, 1);
  assert.equal(b.paid, 0.5);
  assert.equal(b.unpaid, 1.5);
  assert.equal(run([later]).trips[0].paid, 2.5);
  assert.equal(run([later, {...first, status: 'cancelled'}]).trips[0].unpaid, 0.5);
});

test('unpaid December days never consume January earnings, and carryover funds January leave', () => {
  const trip = vacation('2026-12-30', '2027-01-05');
  const run = start => tracker.calculate_({start, opening: 0, monthlyRate: 1.5},
    '2027-01-04', '2028-12-31', [trip]);
  const december = run('2026-12-01');
  assert.equal(december.trips[0].paid, 1.5);
  assert.equal(december.trips[0].unpaid, 2.5);
  assert.equal(december.currentYear.unpaidUsed, 0.5);
  assert.equal(december.currentYear.opening, 1.5);
  const carried = run('2026-10-01');
  assert.equal(carried.trips[0].paid, 4);
  assert.equal(carried.trips[0].unpaid, 0);
  assert.equal(carried.currentYear.opening, 2.5);
  assert.equal(carried.balance, 0.5);
});

test('day counts are stable across DST and leap days', () => {
  assert.equal(report([vacation('2026-03-27', '2026-03-31')]).booked, 2);
  const leap = tracker.calculate_({start: '2024-02-01', opening: 0}, '2024-02-29',
    '2024-03-31', [vacation('2024-02-28', '2024-03-01')]);
  assert.equal(leap.used, 2);
  assert.equal(leap.trips[0].unpaid, 2);
  assert.equal(leap.balance, 0);
  assert.equal(tracker.earned_('2024-02-01', '2024-03-01'), 2);
});

function form(start, opening, monthlyRate = '2', country = '') {
  const values = {opening, monthlyRate, country, calendarIds: ['primary'], method: 'monthly', yearStart: '01-01',
    annualDays: '24', workdays: ['1','2','3','4','5'], borrowing: 'no', carryover: 'months',
    carryMonths: '10, 11, 12', carryLimit: '5', carryPercent: '100', expiry: 'next'};
  const inputs = Object.fromEntries(Object.entries(values)
    .map(([key, value]) => [key, {stringInputs: {value: [].concat(value)}}]));
  inputs.start = {dateInput: {msSinceEpoch: String(Date.parse(start + 'T00:00:00Z'))}};
  return inputs;
}

test('calendar choices default to primary, persist across policy changes and support secondary-only tracking', () => {
  const calls = [];
  const reads = [];
  const pages = [];
  let saved;
  let lostAccess = false;
  const builder = new Proxy({}, {get: (_, name) => (...args) => {
    calls.push([name, ...args]);
    return builder;
  }});
  const app = vm.runInNewContext(source + '\n({vacationHome, editVacationSettings, saveVacationSettings, changePolicy_})', {
    CardService: builder,
    Utilities: {formatDate: (_, zone) => {
      assert.equal(zone, 'Europe/Stockholm');
      return '2026-03-04';
    }},
    PropertiesService: {getUserProperties: () => ({
      getProperty: () => saved, setProperty: (_, json) => { saved = json; }
    })},
    Calendar: {
      CalendarList: {
        get: (id, opts) => {
          assert.equal(id, 'primary');
          assert.equal(opts.fields, 'timeZone');
          return {timeZone: 'Europe/Stockholm'};
        },
        list: opts => {
          pages.push(opts.pageToken);
          assert.equal(opts.minAccessRole, 'reader');
          if (!opts.pageToken) return {nextPageToken: 'more', items: [
            {id: 'me@example.com', primary: true, summary: 'Me'},
            {id: 'busy', accessRole: 'freeBusyReader'},
            {id: 'work', accessRole: 'owner', summary: 'Team', summaryOverride: 'My work'}
          ]};
          return {items: lostAccess ? [] : [{id: 'shared', accessRole: 'reader', summary: 'Family'}]};
        }
      },
      Events: {list: id => {
        reads.push(id);
        if (id === 'shared' && lostAccess) throw new Error('Forbidden');
        return {summary: id === 'shared' ? 'Family' : 'Work',
          items: [vacation('2026-03-02', '2026-03-03')]};
      }}
    }
  });
  const choices = () => calls.filter(([name, , value]) =>
    name === 'addItem' && ['primary', 'me@example.com', 'busy', 'work', 'shared'].includes(value));
  const saw = text => calls.some(([, value]) => typeof value === 'string' && value.includes(text));
  const save = ids => {
    const formInputs = form(settings.start, '5');
    if (ids.length) formInputs.calendarIds.stringInputs.value = ids;
    else delete formInputs.calendarIds;
    app.saveVacationSettings({commonEventObject: {formInputs}});
  };
  app.vacationHome();
  assert.deepEqual(pages, [undefined, 'more']);
  assert.deepEqual(choices(), [
    ['addItem', 'Primary calendar', 'primary', true],
    ['addItem', 'Family', 'shared', false],
    ['addItem', 'My work', 'work', false]
  ]);
  assert.deepEqual(reads, []);
  save([]);
  assert.ok(saw('Select at least one calendar'));
  assert.equal(saved, undefined);
  save(['primary', 'shared', 'shared']);
  assert.deepEqual(reads.splice(0), ['primary', 'shared']);
  assert.deepEqual(JSON.parse(saved).calendarIds, ['primary', 'shared']);
  assert.ok(saw('8 days left to book'));
  assert.ok(saw(' · Family'));
  calls.length = 0;
  app.editVacationSettings();
  assert.deepEqual(choices().filter(row => row[3]).map(row => row[2]), ['primary', 'shared']);
  save(['work', 'shared']);
  assert.deepEqual(reads.splice(0), ['work', 'shared']);
  const changed = app.changePolicy_(JSON.parse(saved), '2027-01-01', 'add', form(settings.start, '5'));
  assert.deepEqual(changed.calendarIds, ['work', 'shared']);
  saved = JSON.stringify(changed);
  calls.length = 0;
  lostAccess = true;
  app.vacationHome();
  assert.ok(saw('Could not read all selected calendars'));
  assert.ok(!saw('left to book'));
  app.editVacationSettings();
  assert.ok(saw('Unavailable calendar · shared'));
  const before = saved;
  save(['work', 'shared']);
  assert.equal(saved, before);
  reads.length = 0;
  save(['work']);
  assert.deepEqual(reads, ['work']);
  assert.deepEqual(JSON.parse(saved).calendarIds, ['work']);
  save(['primary']);
  assert.equal(JSON.parse(saved).calendarIds, undefined);
});

test('a calendar that loses event detail access cannot silently return an empty balance', () => {
  for (const accessRole of ['none', 'freeBusyReader']) {
    const app = vm.runInNewContext(source + '\n({vacationEvents_, readableCalendars_, TEXT})', {
      Calendar: {
        CalendarList: {list: () => ({items: [{id: 'shared', accessRole}]})},
        Events: {list: () => ({accessRole, items: []})}
      }
    });
    assert.equal(app.readableCalendars_().has('shared'), false);
    assert.throws(() => app.vacationEvents_({...settings, calendarIds: ['shared']}, '2026-12-31'),
      {message: app.TEXT.calendarUnavailable});
  }
});

test('calendar checkboxes split long lists and accept selections across groups', () => {
  const fields = [];
  const builder = new Proxy({}, {get: (_, name) => (...args) => {
    if (name === 'setFieldName') fields.push([args[0], 0]);
    if (name === 'addItem') fields.at(-1)[1]++;
    return builder;
  }});
  const items = Array.from({length: 106}, (_, i) => ({id: 'c' + i, summary: 'Calendar ' + i}));
  const app = vm.runInNewContext(source + '\n({calendarsSection_})', {
    CardService: builder, Calendar: {CalendarList: {list: () => ({items})}}
  });
  app.calendarsSection_(settings);
  assert.deepEqual(fields, [['calendarIds', 100], ['calendarIds_1', 7]]);
  const inputs = form(settings.start, '5');
  inputs.calendarIds_1 = {stringInputs: {value: ['c99']}};
  assert.deepEqual([...tracker.parseSettings_(inputs).calendarIds], ['primary', 'c99']);
  delete inputs.calendarIds;
  assert.deepEqual([...tracker.parseSettings_(inputs).calendarIds], ['c99']);
});

test('per-calendar paging keeps local IDs distinct and merges copies of each recurring invitation', () => {
  const calls = [];
  const first = vacation('2026-03-02', '2026-03-03', {id: 'invite1', iCalUID: 'weekly'});
  const second = vacation('2026-03-09', '2026-03-10', {id: 'invite2', iCalUID: 'weekly'});
  const app = vm.runInNewContext(source + '\n({vacationEvents_, calculate_})', {
    Calendar: {Events: {list: (id, opts) => {
      calls.push([id, opts.pageToken]);
      if (opts.pageToken) return {items: [vacation(id === 'primary' ? '2026-03-04' : '2026-03-05',
        '2026-03-06', {id: 'same-local-id'})]};
      return {nextPageToken: id + '-next', items: [first, second].map(event =>
        ({...event, id: id + event.id}))};
    }}}
  });
  const opts = {...settings, calendarIds: ['primary', 'shared']};
  const events = app.vacationEvents_(opts, '2026-12-31');
  assert.deepEqual(calls, [
    ['primary', undefined], ['primary', 'primary-next'], ['shared', undefined], ['shared', 'shared-next']
  ]);
  assert.equal(events.length, 4);
  const result = app.calculate_(opts, '2026-03-31', '2026-12-31', events);
  assert.equal(result.used, 4);
  assert.equal(result.trips.reduce((total, trip) => total + trip.shared, 0), 1);
});

test('settings handle decimal commas, Nager.Holidays calendars and calendar dates', () => {
  const parse = (...args) => tracker.parseSettings_(form(...args));
  assert.equal(parse('2026-01-01', '2,5').opening, 2.5);
  assert.equal(parse('2026-01-01', '0', '2,5', 'SE').policies[0].monthlyRate, 2.5);
  for (const code of ['DK', 'FO', 'FI', 'GL', 'IS', 'NO', 'SE', 'AX', 'GB', 'BR', 'AU', 'JP', 'MX', 'ZA']) {
    assert.equal(parse('2026-01-01', '0', '2', code).policies[0].country, code);
  }
  assert.equal(parse('2026-01-01', '0', '0', 'NONE').policies[0].country, '');
  assert.throws(() => parse('2026-01-01', '0', '2', 'ZZ'), /country/);
  for (const invalid of ['', '-1', 'NaN', '1.2.3']) {
    assert.throws(() => parse('2026-01-01', '0', invalid), /monthly rate/);
  }
  assert.throws(() => tracker.parseSettings_({}), /valid date/);
  assert.throws(() => parse('2026-01-01', ''), /number/);
  assert.equal(parse('2032-02-29', '4').start, '2032-02-29');
});

test('custom rates apply to current and future vacation days, including zero and mid-month starts', () => {
  const result = report([], {...settings, monthlyRate: 2.5});
  assert.equal(result.earned, 5);
  assert.equal(result.balance, 10);
  assert.equal(result.projected, 37.5);
  assert.equal(report([], {...settings, monthlyRate: 0}).projected, 0);
  assert.equal(report([], {...settings, monthlyRate: 0}).balance, 5);
  assert.equal(tracker.earned_('2026-01-03', '2026-02-01', 1.75), 1.75);
});

test('January drops unused January–September days and last year’s opening balance', () => {
  const jan = tracker.calculate_(settings, '2027-01-01', '2028-12-31', []);
  assert.equal(jan.expired, 23);
  assert.equal(jan.balance, 6);
  assert.equal(jan.currentYear.opening, 6);
  const later = tracker.calculate_(settings, '2028-01-01', '2029-12-31', []);
  assert.equal(later.expired, 47);
  assert.equal(later.balance, 6);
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
  assert.equal(tracker.calculate_(opts, '2027-01-01', '2028-12-31', many).balance, 4);
});

test('cross-year trips cannot consume expired days or reduce this year twice', () => {
  const trip = vacation('2026-12-31', '2027-01-05');
  const before = tracker.calculate_(settings, '2026-12-30', '2027-12-31', [trip]);
  assert.equal(before.bookedThisYear, 1);
  assert.equal(before.booked, 3);
  assert.equal(before.available, 26);
  assert.equal(before.currentYear.expiring, 22);
  assert.equal(before.projected, 28);
  const after = tracker.calculate_(settings, '2027-01-04', '2028-12-31', [trip]);
  assert.equal(after.balance, 4);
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
  assert.equal(result.currentYear.carry, 7.5);
  assert.equal(result.projected, 37.5);
  assert.equal(tracker.calculate_(future, '2031-10-02', '2032-12-31', []).balance, 5);
});

test('September and October earnings are separated even with a fractional monthly rate', () => {
  const result = report([], {start: '2026-09-01', opening: 0, monthlyRate: 2.25});
  assert.equal(result.currentYear.expiring, 2.25);
  assert.equal(result.currentYear.carry, 6.75);
  const debt = tracker.calculate_({start: '2026-12-01', opening: -3}, '2027-01-01', '2028-12-31', []);
  assert.equal(debt.currentYear.opening, -1);
  assert.equal(debt.balance, -1);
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
  const initial = JSON.parse(JSON.stringify(tracker.defaultPolicy_(settings.start)));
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
    Calendar: {CalendarList: calendarList, Events: {list: (id, opts) => {
      assert.equal(id, 'primary');
      pages++;
      assert.equal(opts.q, undefined);
      assert.equal(opts.singleEvents, true);
      if (!opts.pageToken) return {nextPageToken: 'next'};
      assert.equal(opts.pageToken, 'next');
      return deleted ? {} : {items: [vacation('2026-03-04', '2026-03-06', {location: 'A & B'})]};
    }}}
  });
  const saw = text => calls.some(([_, value]) => typeof value === 'string' && value.includes(text));
  app.vacationHome();
  assert.ok(calls.some(([name, value]) => name === 'setTitle' && value === 'VacaTally - Vacation Days Tracker'));
  assert.ok(calls.some(([name, value]) => name === 'setSubtitle' && value === 'Set up VacaTally'));
  assert.ok(calls.some(([name, value]) => name === 'setValueInMsSinceEpoch' && value === Date.UTC(2026, 0, 1)));
  assert.ok(saw('href="https://nagerholidays.com/api"'));
  assert.equal(calls.filter(([name]) => name === 'setSuggestionsAction').length, 1);
  assert.ok(!saw('Language'));
  assert.ok(saw('Clear to skip public holidays'));
  calls.length = 0;
  app.saveVacationSettings({commonEventObject: {formInputs: form('2026-01-01', '5')}});
  assert.equal(pages, 2);
  assert.ok(calls.some(([name, value]) => name === 'setTitle' && value === 'VacaTally - Vacation Days Tracker'));
  assert.ok(calls.some(([name, value]) => name === 'setSubtitle' && value === '7 days left to book'));
  assert.ok(saw('Earned so far  <b>4 days</b>'));
  assert.ok(saw('Total earned in 2026  <b>+24 days</b>'));
  assert.ok(saw('<font color="#D93025"><b>Use by 31 Dec 2026 · 21 days</b></font>'));
  assert.ok(saw('Starting days  <b>5 days</b>'));
  assert.ok(!saw('Starting days from 2025'));
  assert.ok(saw('Settings'));
  for (const hidden of ['Projected carryover', 'Before expiry', '2027', 'Opening balance', 'Vacation days per month', 'Holidays', '1 Jan 2026']) {
    assert.ok(!saw(hidden), hidden + ' should be absent from the summary');
  }
  assert.ok(saw('A &amp; B'));
  assert.ok(saw('Paid 2 days · Unpaid 0 days'));
  assert.deepEqual(JSON.parse(saved), {...settings, policies: [initial]});
  deleted = true;
  app.refreshVacation();
  assert.ok(saw('9 days left to book'));
  app.editVacationSettings();
  app.saveVacationSettings({commonEventObject: {formInputs: form('bad', '5')}});
  assert.ok(saw('valid date'));
  assert.deepEqual(JSON.parse(saved), {...settings, policies: [initial]});
  deleted = false;
  saved = JSON.stringify({...settings, excluded: ['2026-03-05']});
  app.editVacationSettings();
  assert.ok(saw('manually skipped dates'));
  calls.length = 0;
  app.saveVacationSettings({commonEventObject: {formInputs: form('2026-01-01', '5', '2.5', 'SE')}});
  assert.deepEqual(JSON.parse(saved), {...settings, policies: [{...initial, monthlyRate: 2.5, country: 'SE'}]});
  assert.ok(saw('Could not load holidays for Sweden'));
  assert.ok(!saw('left to book'));
  unavailable = false;
  app.refreshVacation();
  assert.ok(saw('9 days left to book'));
  assert.ok(saw('1 booked · 1 skipped'));
  saved = JSON.stringify({...settings, opening: 0, monthlyRate: 0});
  calls.length = 0;
  app.refreshVacation();
  assert.ok(saw('Use by 31 Dec 2026 · 0 days'));
  assert.ok(!saw('<font color="#D93025"><b>Use by 31 Dec'));
  assert.ok(!saw('Projected carryover'));
  assert.ok(saw('Paid 0 days · <font color="#D93025"><b>Unpaid 2 days</b></font>'));
  assert.ok(saw('Unpaid leave used  <b>1 day</b>'));
  assert.ok(saw('Unpaid leave booked  <b>1 day</b>'));
  assert.ok(!saw('Shortfall'));

  saved = JSON.stringify({...settings, start: '2025-12-01', opening: 0});
  calls.length = 0;
  app.refreshVacation();
  assert.ok(saw('Starting days from 2025  <b>2 days</b>'));
  assert.ok(saw('Total earned in 2026  <b>+24 days</b>'));
  assert.ok(saw('Use by 31 Dec 2026 · 18 days'));
  assert.ok(!saw('Projected carryover'));

  saved = JSON.stringify({...settings, start: '2025-12-01', opening: -3});
  calls.length = 0;
  app.refreshVacation();
  assert.ok(saw('Starting days from 2025  <b>-1 day</b>'));
  saved = JSON.stringify({...settings, start: '2026-09-10', monthlyRate: 2.5});
  calls.length = 0;
  app.refreshVacation();
  assert.ok(saw('Total earned in 2026  <b>+10 days</b>'));
  assert.ok(saw('Use by 31 Dec 2026 · 7.5 days'));
});

test('old language preferences keep bookings, English UI and editable keywords', () => {
  const queries = [];
  const urls = [];
  const calls = [];
  let saved = JSON.stringify({...settings, country: 'FI', monthlyRate: 2.5, language:'sv'});
  const swedish = vacation('2026-03-02', '2026-03-04', {summary: 'Semester: Vacation in Paris'});
  const english = vacation('2026-03-05', '2026-03-06', {summary: '[Vacation] Oslo'});
  const other = vacation('2026-03-10', '2026-03-11', {summary: 'Ferie: Turku'});
  const builder = new Proxy({}, {get: (_, name) => (...args) => {
    calls.push([name, ...args]);
    return builder;
  }});
  const app = vm.runInNewContext(source + '\n({saveVacationSettings, vacationHome, editVacationSettings})', {
    CardService: builder,
    Utilities: {formatDate: () => '2026-03-04'},
    PropertiesService: {getUserProperties: () => ({
      getProperty: () => saved, setProperty: (_, json) => { saved = json; }
    })},
    Calendar: {CalendarList: calendarList, Events: {list: (_, opts) => {
      queries.push([opts.q, opts.pageToken]);
      if (!opts.pageToken) return {nextPageToken: 'next', items: [swedish, other]};
      return {items: [english, swedish, vacation('2026-03-16', '2026-03-17', {summary: 'PTO: Berlin'})]};
    }}},
    CacheService: {getScriptCache: () => ({get: () => null, put: () => {}})},
    UrlFetchApp: {fetchAll: batch => batch.map(({url}) => {
      urls.push(url);
      return response([holiday('2026-03-03', {countryCode: 'FI'})]);
    })}
  });
  const sees = text => calls.some(([,v]) => typeof v === 'string' && v.includes(text));
  app.editVacationSettings();
  assert.ok(sees('Holiday calendar'));
  const keywords = calls.find(([name, value]) => name === 'setValue' && value.includes('Semester'))[1];
  assert.ok(sees('Finland [FI]'));
  assert.ok(!sees('Language'));
  calls.length = 0;
  const inputs = form('2026-01-01', '5', '2,5', 'FI');
  inputs.keywords = {stringInputs:{value:[keywords]}};
  app.saveVacationSettings({commonEventObject: {formInputs: inputs}});
  assert.equal(JSON.parse(saved).language, undefined);
  assert.equal(JSON.parse(saved).keywords, undefined);
  assert.equal(keywords, require('./config/keywords.json').join(', '));
  assert.deepEqual(queries, [[undefined, undefined], [undefined, 'next']]);
  assert.deepEqual(urls, ['https://nagerholidays.com/api/v4/Holidays/FI/2026']);
  assert.ok(sees('7 days left to book'));
  assert.ok(sees('Balance today'));
  assert.ok(sees('Paid 1 day'));
  assert.ok(sees('1 skipped'));
  assert.ok(sees('[Vacation] Oslo'));
  assert.ok(sees('Ferie: Turku'));
  assert.ok(!sees('PTO: Berlin'));
  assert.equal(calls.filter(([,v]) => typeof v === 'string' && v.includes('Semester: Vacation in Paris')).length, 1);
  calls.length = 0;
  app.vacationHome();
  assert.ok(sees('Settings'));
  calls.length = 0;
  inputs.keywords = {stringInputs: {value: ['PTO, Paid leave']}};
  app.saveVacationSettings({commonEventObject: {formInputs: inputs}});
  assert.deepEqual(JSON.parse(saved).keywords, ['PTO', 'Paid leave']);
  assert.ok(sees('9 days left to book'));
  assert.ok(sees('PTO: Berlin'));
  assert.ok(!sees('Semester: Vacation in Paris'));
  app.editVacationSettings();
  assert.ok(sees('PTO, Paid leave'));
  assert.ok(!sees('Language'));
});

test('the picker matches the Nager.Holidays catalog by name, code or suggestion', () => {
  const calls = [];
  const builder = new Proxy({}, {get: (_, name) => (...args) => {
    if (name === 'addSuggestions') calls.push([...args[0]]);
    return builder;
  }});
  const app = vm.runInNewContext(source +
    '\n({countryCode_,countryLabel_,suggestHolidayCountries,COUNTRY_CODES,COUNTRIES})',
    {CardService:builder});
  assert.deepEqual([...app.COUNTRY_CODES], require('./config/nager.json').slice().sort());
  for (const code of app.COUNTRY_CODES) {
    assert.equal(app.countryCode_(app.countryLabel_(code)), code);
    assert.equal(app.countryCode_(app.COUNTRIES[code]), code);
    assert.equal(app.countryCode_(code.toLowerCase()), code);
  }
  const suggest = value => {
    app.suggestHolidayCountries({commonEventObject:{formInputs:{country:{stringInputs:{value:[value]}}}}});
    return calls.pop();
  };
  assert.ok(suggest('').length <= 20);
  assert.ok(suggest('zimbabwe')[0].endsWith('[ZW]'));
  assert.ok(suggest('aland')[0].endsWith('[AX]'));
  assert.ok(suggest('UK')[0].endsWith('[GB]'));
  assert.deepEqual(suggest('BV'), []);
  assert.equal(app.countryCode_('No public holidays'), '');
  for (const value of ['IN', 'India', 'BV', 'AE', 'UAE', 'Unavailable calendar [IN]']) {
    assert.equal(app.countryCode_(value), undefined);
    assert.throws(() => tracker.parseSettings_(form('2026-01-01', '0', '2', value)), /Nager.Holidays/);
  }
  assert.equal(app.countryCode_('Sweden [JP]'), undefined);
  assert.equal(app.countryCode_('Weekends only'), '');
  assert.equal(tracker.parseSettings_(form('2026-01-01','0','2','Japan')).policies[0].country, 'JP');
});

test('every selectable calendar fetches its holiday dates from Nager.Holidays', () => {
  const requests = [];
  const api = holidayApi(batch => batch.map(({url}) => {
    requests.push(url);
    const countryCode = url.split('/').at(-2);
    return response([holiday('2026-01-01', {countryCode})]);
  }));
  const events = [vacation('2026-01-01', '2026-01-02')];
  const codes = require('./config/nager.json');
  for (const country of codes) {
    const dates = api.holidaysForTrips_({...settings, country}, '2026-12-31', events);
    assert.deepEqual([...dates], ['2026-01-01']);
  }
  assert.throws(() => api.holidaysForTrips_({...settings, country: 'IN'}, '2026-12-31', events), /Nager.Holidays/);
  assert.deepEqual(requests, codes.map(code => 'https://nagerholidays.com/api/v4/Holidays/' + code + '/2026'));
});

test('unsupported saved calendars require an explicit choice on each affected policy', () => {
  const labels = [];
  const builder = new Proxy({}, {get: () => value => {
    if (typeof value === 'string') labels.push(value);
    return builder;
  }});
  const change = '2026-07-01';
  const original = JSON.stringify({...settings, policies: [
    {...tracker.defaultPolicy_(settings.start), country: 'IN'},
    {...tracker.defaultPolicy_(change), country: 'AE'}
  ]});
  let saved = original;
  let reads = 0;
  const app = vm.runInNewContext(source + '\n({vacationHome, editVacationSettings, saveVacationSettings, saveVacationPolicy})', {
    CardService: builder, Utilities: {formatDate: () => '2026-03-01'},
    PropertiesService: {getUserProperties: () => ({
      getProperty: () => saved, setProperty: (_, json) => { saved = json; }
    })},
    Calendar: {CalendarList: calendarList, Events: {list: () => {
      reads++;
      return {};
    }}}
  });
  const sees = label => labels.some(text => text.includes(label));
  app.vacationHome();
  assert.ok(sees('does not cover IN') && sees('does not cover AE'));
  assert.ok(!sees('left to book'));
  app.editVacationSettings();
  assert.ok(sees('Unavailable calendar [IN]'));
  assert.equal(saved, original);
  labels.length = 0;
  app.saveVacationSettings({commonEventObject: {formInputs: form(settings.start, '5', '2', 'SE')}});
  assert.ok(sees('does not cover AE') && !sees('does not cover IN'));
  assert.equal(reads, 0);
  app.saveVacationPolicy({commonEventObject: {
    parameters: {date: change, action: 'edit'}, formInputs: {...form(settings.start, '5', '2', ''),
      effectiveFrom: {dateInput: {msSinceEpoch: String(Date.parse(change))}}}
  }});
  assert.deepEqual(JSON.parse(saved).policies.map(p => p.country), ['SE', '']);
  app.vacationHome();
  assert.ok(sees('left to book'));
  assert.equal(reads, 1);
});

test('setup preview responds to changes in rate and country', () => {
  const guide = fs.readFileSync(__dirname + '/Setup.html', 'utf8');
  const fields = {julyRate: {value: ''}, opening: {value: '10'}, included: {}, rate: {value: '2'}, sweden: {checked: true},
    book: {checked: true}, remaining: {}, earned: {},
    january: {dataset: {}}, april: {dataset: {}}, december: {dataset: {}},
    extra: {value: '0'}, periodEarned: {}, expiring: {}, expiryRow: {dataset: {}}};
  vm.runInNewContext(guide.split('<script>')[1].split('</script>')[0], {
    document: {querySelectorAll: () => [], getElementById: id => fields[id]}
  });
  assert.equal(fields.remaining.textContent, '3 days');
  assert.equal(fields.earned.textContent, '+4');
  assert.equal(fields.january.textContent, 'Paid 10 days · Unpaid 0 days');
  assert.equal(fields.included.textContent, 10);
  assert.equal(fields.periodEarned.textContent, '+24');
  assert.equal(fields.expiring.textContent, 17);
  assert.equal(fields.expiryRow.dataset.warning, 'true');
  fields.julyRate.value = '3';
  fields.julyRate.oninput();
  assert.equal(fields.periodEarned.textContent, '+30');
  assert.equal(fields.earned.textContent, '+4');
  assert.equal(fields.remaining.textContent, '3 days');
  fields.julyRate.value = '';
  fields.rate.value = '2.5';
  fields.rate.oninput();
  assert.equal(fields.periodEarned.textContent, '+30');
  assert.equal(fields.remaining.textContent, '4 days');
  fields.sweden.checked = false;
  fields.sweden.onchange();
  assert.equal(fields.remaining.textContent, '2 days');
  fields.sweden.checked = true;
  fields.opening.value = '0';
  fields.opening.oninput();
  assert.equal(fields.remaining.textContent, '4 days');
  assert.equal(fields.january.textContent, 'Paid 0 days · Unpaid 10 days');
  assert.equal(fields.january.dataset.warning, 'true');
  assert.equal(fields.april.textContent, 'Paid 1 day · Unpaid 0 days');
  fields.rate.value = '2';
  fields.extra.value = '16';
  fields.extra.oninput();
  assert.equal(fields.expiring.textContent, 1);
  assert.equal(fields.periodEarned.textContent, '+24');
  assert.equal(fields.included.textContent, 0);
  assert.equal(fields.expiryRow.dataset.warning, 'true');
  fields.extra.value = '17';
  fields.extra.oninput();
  assert.equal(fields.expiring.textContent, 0);
  assert.equal(fields.expiryRow.dataset.warning, 'false');
});
