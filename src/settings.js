const SETTINGS_KEY = 'vacation.settings';

function readSettings_() {
  const value = PropertiesService.getUserProperties().getProperty(SETTINGS_KEY);
  return value ? JSON.parse(value) : null;
}

function field_(inputs, key) {
  return (inputs[key]?.stringInputs?.value?.[0] || '').trim();
}

function selectedDate_(inputs, key) {
  const ms = inputs[key]?.dateInput?.msSinceEpoch;
  if (ms == null || ms === '' || !Number.isFinite(new Date(Number(ms)).getTime())) {
    throw new Error(TEXT.badDate);
  }
  const date = isoDay_(Number(ms) / DAY_MS);
  dayNumber_(date);
  if (date < '1000-01-01' || date > '9996-12-31') throw new Error(TEXT.badDate);
  return date;
}

function recurringDate_(value, name) {
  try {
    dayNumber_('2001-' + value);
    return value;
  } catch (error) {
    throw new Error('Use MM-DD for ' + name + ', with a date that exists every year.');
  }
}

function parsePolicy_(inputs, effectiveFrom) {
  const field = key => field_(inputs, key);
  const number = (key, message) => {
    const value = field(key).replace(',', '.');
    if (!/^\d{1,5}(\.\d{1,6})?$/.test(value)) throw new Error(message);
    return Number(value);
  };
  const choice = (key, options) => {
    if (inputs[key]?.stringInputs?.value?.length !== 1 || !options.includes(field(key))) {
      throw new Error('Select one valid ' + key + ' option.');
    }
    return field(key);
  };
  const p = defaultPolicy_(effectiveFrom);
  p.country = countryCode_(field('country'));
  if (p.country == null) throw new Error(TEXT.badCountry);
  p.method = choice('method', ['monthly', 'annual']);
  if (p.method === 'monthly') {
    p.monthlyRate = number('monthlyRate', TEXT.badRate);
    p.borrow = choice('borrowing', ['yes', 'no']) === 'yes';
  } else {
    p.annualDays = number('annualDays', 'Enter zero or more annual vacation days.');
  }
  p.yearStart = recurringDate_(field('yearStart'), 'vacation year start');
  const days = inputs.workdays?.stringInputs?.value || [];
  p.workdays = [1, 2, 3, 4, 5, 6, 0].filter(day => days.includes(String(day)));
  if (!p.workdays.length) throw new Error('Select at least one workday.');
  p.carryover = choice('carryover', ['none', 'all', 'months', 'limit', 'percent']);
  if (p.carryover === 'none') return p;
  if (p.carryover === 'limit') {
    p.carryLimit = number('carryLimit', 'Enter a carryover limit of zero or more days.');
  } else if (p.carryover === 'percent') {
    p.carryPercent = number('carryPercent', 'Enter a carryover percentage from 0 to 100.');
    if (p.carryPercent > 100) throw new Error('Carryover cannot exceed 100%.');
  } else if (p.carryover === 'months') {
    const months = field('carryMonths').split(/[,\s]+/).filter(Boolean);
    if (!months.length || months.some(m => !/^(0?[1-9]|1[0-2])$/.test(m))) {
      throw new Error('Enter earning months as numbers from 1 to 12, separated by commas.');
    }
    p.carryMonths = [...new Set(months.map(Number))].sort((a, b) => a - b);
  }
  const expiry = choice('expiry', ['next', 'never', 'custom']);
  p.expiry = expiry === 'custom' ? recurringDate_(field('expiryDate'), 'carryover expiry') : expiry;
  return p;
}

function validateTimeline_(settings) {
  const policies = settings.policies;
  if (!policies.length || policies[0].effectiveFrom !== settings.start) {
    throw new Error('The first policy must begin on the tracking start date.');
  }
  for (let i = 1; i < policies.length; i++) {
    const previous = policies[i - 1];
    const current = policies[i];
    const date = current.effectiveFrom;
    dayNumber_(date);
    if (date <= previous.effectiveFrom) throw new Error('Each policy needs a unique date after the start.');
    if (date.slice(5) === previous.yearStart) continue;
    const structural = ['yearStart', 'method', 'carryover'];
    if (current.carryover !== 'none') structural.push('expiry');
    const extra = {months: 'carryMonths', limit: 'carryLimit', percent: 'carryPercent'};
    if (extra[current.carryover]) structural.push(extra[current.carryover]);
    if (current.method === 'annual') structural.push('annualDays');
    if (structural.some(k => JSON.stringify(previous[k]) !== JSON.stringify(current[k]))) {
      throw new Error('At ' + date + ', changes to annual days, method, reset or carryover require a ' +
        previous.yearStart + ' vacation year boundary.');
    }
    if (current.method === 'monthly' && current.monthlyRate !== previous.monthlyRate && !date.endsWith('-01')) {
      throw new Error('Monthly rate changes must start on the first of a month or vacation year.');
    }
  }
  return settings;
}

function parseSettings_(inputs, existing) {
  const start = selectedDate_(inputs, 'start');
  const amount = field_(inputs, 'opening').replace(',', '.');
  if (!/^-?\d{1,5}(\.\d{1,2})?$/.test(amount)) throw new Error(TEXT.badOpening);
  const policies = existing ? policyHistory_(existing).slice() : [];
  policies[0] = parsePolicy_(inputs, start);
  const settings = {start, opening: Number(amount), policies};
  const ids = new Set();
  for (const key of Object.keys(inputs)) {
    if (!/^calendarIds(?:_\d+)?$/.test(key)) continue;
    for (const id of inputs[key]?.stringInputs?.value || []) {
      if (id) ids.add(id);
    }
  }
  if (!ids.size) throw new Error(TEXT.selectCalendar);
  // Primary-only settings retain the existing compact storage format.
  if (ids.size > 1 || !ids.has('primary')) settings.calendarIds = [...ids];
  const words = uniqueKeywords_(field_(inputs, 'keywords').split(/[,;\r\n]+/));
  if (words.length && JSON.stringify(words) !== JSON.stringify(DEFAULT_KEYWORDS)) {
    if (JSON.stringify(words).length > 2000) throw new Error(TEXT.keywordsError);
    settings.keywords = words;
  }
  return validateTimeline_(settings);
}

function changePolicy_(settings, date, action, inputs) {
  if (!['edit', 'add', 'remove'].includes(action)) throw new Error('Invalid policy action.');
  const policies = policyHistory_(settings).slice();
  const index = policies.findIndex(p => p.effectiveFrom === date);
  if (date <= settings.start || (action === 'add' ? index >= 0 : index < 1)) {
    throw new Error('Choose a new date after the tracking start, or edit the existing policy.');
  }
  if (action === 'remove') policies.splice(index, 1);
  else {
    // The action date identifies the saved policy even if the picker moves it.
    const effectiveFrom = action === 'edit' ? selectedDate_(inputs, 'effectiveFrom') : date;
    if (effectiveFrom <= settings.start) throw new Error('Choose a date after the tracking start.');
    if (action === 'edit' && policies.some((p, i) => i !== index && p.effectiveFrom === effectiveFrom)) {
      throw new Error('Another policy already starts on this date.');
    }
    const policy = parsePolicy_(inputs, effectiveFrom);
    if (action === 'add') policies.push(policy);
    else policies[index] = policy;
    policies.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  }
  const updated = {start: settings.start, opening: settings.opening, policies};
  if (settings.calendarIds) updated.calendarIds = settings.calendarIds;
  if (settings.keywords) updated.keywords = settings.keywords;
  if (settings.excluded) updated.excluded = settings.excluded;
  return validateTimeline_(updated);
}

function storeSettings_(settings) {
  const data = JSON.stringify(settings);
  if (encodeURIComponent(data).replace(/%../g, 'x').length > 9 * 1024) {
    throw new Error('Settings storage is full. Reduce selected calendars, shorten keywords or remove an unnecessary change.');
  }
  PropertiesService.getUserProperties().setProperty(SETTINGS_KEY, data);
}
