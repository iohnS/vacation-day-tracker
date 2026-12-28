// Keep "auto" in user settings so an account language change takes effect on refresh.
function languageChoice_(code) {
  return Object.keys(LANGUAGES).includes(code) ? code : 'auto';
}

function language_(choice) {
  if (languageChoice_(choice) !== 'auto') return choice;
  let locale;
  try {
    locale = Session.getActiveUserLocale();
  } catch {
    return 'en';
  }
  const code = String(locale).toLowerCase().split(/[-_]/)[0];
  if (code === 'no' && LANGUAGES.nb) return 'nb';
  return Object.keys(LANGUAGES).includes(code) ? code : 'en';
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

function format_(template, ...values) {
  return template.replace(/\{(\d+)\}/g, (_, index) => String(values[index]));
}

function dateLabel_(iso, language) {
  const month = TEXT[language].months[Number(iso.slice(5, 7)) - 1];
  const separator = ['en', 'sv', 'kl'].includes(language) ? ' ' : '. ';
  return Number(iso.slice(8)) + separator + month + ' ' + iso.slice(0, 4);
}
