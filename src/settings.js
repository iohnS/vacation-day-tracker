const SETTINGS_KEY = 'vacation.settings';

function readSettings_() {
  const value = PropertiesService.getUserProperties().getProperty(SETTINGS_KEY);
  return value ? JSON.parse(value) : null;
}

function parseSettings_(inputs) {
  const field = key => (inputs[key]?.stringInputs?.value?.[0] || '').trim();
  const t = TEXT;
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
  const country = countryCode_(field('country'));
  if (country == null) throw new Error(t.badCountry);
  const settings = {start, opening: Number(amount), monthlyRate: Number(rate), country};
  const words = uniqueKeywords_(field('keywords').split(/[,;\r\n]+/));
  // Store only overrides so the default list can be updated in one place.
  if (words.length && JSON.stringify(words) !== JSON.stringify(DEFAULT_KEYWORDS)) {
    if (JSON.stringify(words).length > 2000) throw new Error(t.keywordsError);
    settings.keywords = words;
  }
  return settings;
}
