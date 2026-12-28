const PAGE_SIZE = 8;

function escape_(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function titleHelp_(language, settings = {}) {
  const active = keywords_(settings);
  const preferred = (KEYWORDS_BY_LANGUAGE[language] || []).filter(word => active.includes(word));
  const examples = uniqueKeywords_([...preferred, ...active]).slice(0, 2)
    .map(word => '<b>' + escape_(word) + ': Paris</b>');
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
  const choice = languageChoice_(initial.language);
  const t = TEXT[language];
  const input = (key, title, value) => CardService.newTextInput()
    .setFieldName(key).setTitle(title).setValue(localNumber_(value, language));
  const languages = CardService.newSelectionInput().setFieldName('language')
    .setTitle(t.language).setType(CardService.SelectionInputType.DROPDOWN)
    .addItem(t.automatic, 'auto', choice === 'auto');
  for (const [code, locale] of Object.entries(LANGUAGES)) {
    languages.addItem(locale.name, code, code === choice);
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
    .addWidget(CardService.newTextInput().setFieldName('keywords').setTitle(t.keywordsLabel)
      .setMultiline(true).setValue(keywords_(initial).join(', ')))
    .addWidget(paragraph_(t.keywordsHelp))
    .addWidget(paragraph_(titleHelp_(language, initial)));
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
  const events = vacationEvents_(settings, through);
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
    history.addWidget(paragraph_(t.empty + '<br>' + titleHelp_(language, settings)));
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
