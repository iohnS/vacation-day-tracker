const PAGE_SIZE = 8;

function escape_(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function titleHelp_(settings = {}) {
  const examples = keywords_(settings).slice(0, 2)
    .map(word => '<b>' + escape_(word) + ': Paris</b>');
  return TEXT.titles + '<br>' + examples.join(' · ');
}

function paragraph_(text) {
  return CardService.newTextParagraph().setText(text);
}

function button_(title, fn, params) {
  const action = CardService.newAction().setFunctionName(fn);
  if (params) action.setParameters(params);
  return CardService.newTextButton().setText(title).setOnClickAction(action);
}

function settingsCard_(settings, today, policyDraft) {
  const initial = settings || {start: today.slice(0, 4) + '-01-01', opening: 0};
  const t = TEXT;
  const first = policyHistory_(initial)[0];
  const header = CardService.newCardHeader().setTitle(settings ? t.settings : t.title);
  if (!settings) header.setSubtitle(t.setup);
  const card = CardService.newCardBuilder().setHeader(header);
  if (settings) {
    const current = policyOn_(policyHistory_(settings), today);
    card.addSection(CardService.newCardSection()
      .setHeader('Policy from ' + dateLabel_(current.effectiveFrom))
      .addWidget(paragraph_(policySummary_(current)))
      .addWidget(button_('Policy history & changes', 'showVacationPolicies'))
      .addWidget(paragraph_('Use policy history to change the rules from a specific date. ' +
        'The fields below correct the initial policy. Keywords apply to all dates.')));
  }
  const section = CardService.newCardSection().setHeader('Initial settings')
    .addWidget(datePicker_('start', t.start, initial.start))
    .addWidget(paragraph_(t.startHelp))
    .addWidget(input_('opening', t.opening, initial.opening))
    .addWidget(input_('keywords', t.keywordsLabel, keywords_(initial).join(', ')).setMultiline(true))
    .addWidget(paragraph_(t.keywordsHelp))
    .addWidget(paragraph_(titleHelp_(initial)));
  if (initial.excluded?.length) section.addWidget(paragraph_('<b>' + t.legacy + '</b>'));
  card.addSection(section);
  policyFields_(card, first, {action: 'settings', today}, policyDraft);
  const actions = CardService.newButtonSet()
    .addButton(button_(t.save, 'saveVacationSettings').setTextButtonStyle(CardService.TextButtonStyle.FILLED));
  if (settings) actions.addButton(button_(t.cancel, 'refreshVacation'));
  return card.addSection(CardService.newCardSection().addWidget(actions)).build();
}

function tripWidget_(trip) {
  const t = TEXT;
  const event = trip.event;
  const start = event.start.date;
  const end = isoDay_(dayNumber_(event.end.date) - 1);
  const dates = dateLabel_(start) + (start === end ? '' : ' – ' + dateLabel_(end));
  const details = [];
  for (const key of ['used', 'booked', 'shared', 'skipped']) {
    if (trip[key]) details.push(format_(t[key], trip[key]));
  }
  if (trip.borrowed) details.push(days_(trip.borrowed) + ' borrowed');
  const unpaid = format_(t.unpaid, days_(trip.unpaid));
  const coverage = format_(t.paid, days_(trip.paid)) + ' · ' +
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
  const policies = policyHistory_(settings);
  if (policies.some(unavailableCalendar_)) {
    return policyHistoryCard_(settings, today);
  }
  const t = TEXT;
  const period = planningPeriod_(policies, today);
  const through = periodFrom_(policies, period.next).end;
  const events = vacationEvents_(settings, through);
  let holidays;
  try {
    holidays = holidaysForTrips_(settings, through, events);
  } catch (error) {
    console.warn('Holiday lookup failed: ' + error.message);
    const buttons = CardService.newButtonSet().addButton(button_(t.retry, 'refreshVacation'));
    const country = escape_(COUNTRIES[error.country]);
    const message = format_(t.holidayError, country);
    return CardService.newCardBuilder().setHeader(CardService.newCardHeader().setTitle(t.title))
      .addSection(CardService.newCardSection()
        .addWidget(paragraph_(message))
        .addWidget(buttons.addButton(button_(t.settings, 'editVacationSettings')))).build();
  }
  const report = calculate_(settings, today, through, events, holidays);
  const future = settings.start > today;
  const plan = report.currentYear;
  const calendarYear = period.policy.yearStart === '01-01' &&
    (plan.start === settings.start || plan.start.endsWith('-01-01'));
  const label = calendarYear ? report.year : dateLabel_(plan.start) + ' – ' + dateLabel_(plan.end);
  const header = CardService.newCardHeader().setTitle(t.title)
    .setSubtitle(future ? t.notStarted : format_(t.left, days_(report.available)));
  const incoming = plan.start === settings.start ? t.initial :
    calendarYear ? format_(t.incoming, report.year - 1) : 'Starting days from last period';
  const expiry = plan.deadlines.map(({date, amount}) => {
    const deadline = format_(t.deadline, dateLabel_(date)) + ' · ' + days_(amount);
    return amount > 0 ? '<font color="#D93025"><b>' + deadline + '</b></font>' : deadline;
  }).join('<br>');
  const summary = CardService.newCardSection()
    .addWidget(paragraph_('<b>' + t.balance + '  ' + days_(report.balance) + '</b><br>' +
      t.earned + '  <b>' + days_(report.earnedThisYear) + '</b><br>' +
      t.paidUsed + '  <b>' + days_(plan.paidUsed) + '</b><br>' +
      t.paidBooked + '  <b>' + days_(plan.paidBooked) + '</b>' +
      (plan.unpaidUsed ? '<br>' + t.unpaidUsed + '  <b>' + days_(plan.unpaidUsed) + '</b>' : '') +
      (plan.unpaidBooked ? '<br>' + t.unpaidBooked + '  <b>' + days_(plan.unpaidBooked) + '</b>' : '')))
    .addWidget(paragraph_('<b>' + (calendarYear ? format_(t.forecast, label) : 'Forecast · ' + label) + '</b><br>' +
      incoming + '  <b>' + days_(plan.opening) + '</b><br>' +
      (calendarYear ? format_(t.annual, label) : 'Total earned in this period') + '  <b>+' + days_(plan.earned) + '</b><br>' +
      (plan.expired ? 'Expired in this period  <b>' + days_(plan.expired) + '</b><br>' : '') +
      (plan.forfeited ? '<font color="#D93025">Expires before release · ' + days_(plan.forfeited) + '</font><br>' : '') +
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
    history.addWidget(paragraph_(t.empty + '<br>' + titleHelp_(settings)));
  }
  for (const trip of ordered.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE)) {
    history.addWidget(tripWidget_(trip));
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

function notifyError_(error) {
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(error.message)).build();
}

function saveVacationSettings(e) {
  const today = calendarToday_();
  try {
    const settings = parseSettings_(e.commonEventObject.formInputs, readSettings_());
    const card = dashboard_(settings, today, 0);
    storeSettings_(settings);
    return update_(card);
  } catch (error) {
    return notifyError_(error);
  }
}
