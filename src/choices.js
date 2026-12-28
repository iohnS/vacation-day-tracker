// A SelectionInput is limited to 100 items. Search the complete catalog locally.
function searchKey_(value) {
  return value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function countryLabel_(code) {
  if (!code) return TEXT.noHolidays;
  return (COUNTRIES[code] || 'Unavailable calendar') + ' [' + code + ']';
}

function unavailableCalendar_(policy) {
  return Boolean(policy.country && !COUNTRY_CODES.includes(policy.country));
}

const COUNTRY_ALIASES = {UK:'GB', USA:'US'};

function countryCode_(value) {
  const key = searchKey_(value);
  if (!key || key === 'none' || key === 'weekends only' || key === searchKey_(TEXT.noHolidays)) return '';
  const code = key.toUpperCase();
  if (COUNTRY_CODES.includes(code)) return code;
  if (COUNTRY_CODES.includes(COUNTRY_ALIASES[code])) return COUNTRY_ALIASES[code];
  return COUNTRY_CODES.find(c => searchKey_(COUNTRIES[c]) === key || searchKey_(countryLabel_(c)) === key);
}

function countryInput_(code) {
  return CardService.newTextInput().setFieldName('country').setTitle(TEXT.country)
    .setHint('Search by name or code. Clear to skip public holidays.')
    .setValue(code ? countryLabel_(code) : '')
    .setSuggestionsAction(CardService.newAction().setFunctionName('suggestHolidayCountries'));
}

function suggestHolidayCountries(e) {
  const query = searchKey_(e.commonEventObject?.formInputs?.country?.stringInputs?.value?.[0]
    || e.formInput?.country || '');
  const exact = countryCode_(query);
  const matches = ['', ...COUNTRY_CODES].filter(code => code === exact ||
    searchKey_(countryLabel_(code)).includes(query));
  const rank = code => code === exact ? 0 : searchKey_(countryLabel_(code)).startsWith(query) ? 1 : 2;
  matches.sort((a, b) => rank(a) - rank(b) || countryLabel_(a).localeCompare(countryLabel_(b)));
  const labels = matches.slice(0, 20).map(countryLabel_);
  return CardService.newSuggestionsResponseBuilder()
    .setSuggestions(CardService.newSuggestions().addSuggestions(labels)).build();
}
