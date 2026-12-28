const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function input_(key, title, value) {
  return CardService.newTextInput().setFieldName(key).setTitle(title).setValue(String(value));
}

function dropdown_(key, title, options, value) {
  const menu = CardService.newSelectionInput().setType(CardService.SelectionInputType.DROPDOWN)
    .setFieldName(key).setTitle(title);
  for (const [id, label] of Object.entries(options)) menu.addItem(label, id, id === value);
  return menu;
}

function datePicker_(key, title, date) {
  return CardService.newDatePicker().setFieldName(key).setTitle(title)
    .setValueInMsSinceEpoch(dayNumber_(date) * DAY_MS);
}

function policyFields_(card, p, context, policyDraft) {
  const customExpiry = !['next', 'never'].includes(p.expiry);
  const draft = policyDraft || {
    method: p.method, monthlyRate: p.monthlyRate, annualDays: p.annualDays,
    borrowing: p.borrow ? 'yes' : 'no', yearStart: p.yearStart,
    carryover: p.carryover, carryMonths: p.carryMonths.join(', '),
    carryLimit: p.carryLimit, carryPercent: p.carryPercent,
    expiry: customExpiry ? 'custom' : p.expiry, expiryDate: customExpiry ? p.expiry : ''
  };
  const action = CardService.newAction().setFunctionName('refreshVacationPolicyFields')
    .setPersistValues(true).setParameters({...context, policyDraft: JSON.stringify(draft)});
  card.addSection(allowanceSection_(action, draft));
  const workdays = CardService.newSelectionInput().setType(CardService.SelectionInputType.CHECK_BOX)
    .setFieldName('workdays').setTitle('Working days');
  for (const day of [1, 2, 3, 4, 5, 6, 0]) {
    workdays.addItem(WEEKDAYS[day], String(day), p.workdays.includes(day));
  }
  card.addSection(CardService.newCardSection().setHeader('Work schedule')
    .addWidget(workdays)
    .addWidget(countryInput_(p.country))
    .addWidget(paragraph_(TEXT.source + ' · <a href="https://nagerholidays.com/api">Nager.Holidays API</a>')));
  card.addSection(carryoverSection_(action, draft));
}

function allowanceSection_(action, draft) {
  const menu = dropdown_('method', 'How days are earned', {
    monthly: 'Monthly accrual', annual: 'Annual allowance up front'
  }, draft.method).setOnChangeAction(action);
  const section = CardService.newCardSection().setHeader('Vacation allowance').addWidget(menu);
  if (draft.method === 'monthly') {
    section.addWidget(input_('monthlyRate', TEXT.rate, draft.monthlyRate))
      .addWidget(paragraph_(TEXT.monthlyRules))
      .addWidget(dropdown_('borrowing', 'Borrow future days', {
        no: 'No, use earned days only', yes: 'Yes, within this vacation year'
      }, draft.borrowing));
  } else {
    section.addWidget(input_('annualDays', 'Vacation days per year', draft.annualDays))
      .addWidget(paragraph_(TEXT.annualRules));
  }
  return section.addWidget(input_('yearStart', 'Vacation year starts (MM-DD)', draft.yearStart));
}

function carryoverSection_(action, draft) {
  const menu = dropdown_('carryover', 'Transfer unused days', {
    months: 'Selected earning months', none: 'No carryover', all: 'All unused days',
    limit: 'Up to a fixed limit', percent: 'Percentage of unused days'
  }, draft.carryover).setOnChangeAction(action);
  const section = CardService.newCardSection().setHeader('Carryover').addWidget(menu);
  if (draft.carryover === 'months') {
    section.addWidget(input_('carryMonths', 'Earning months (1–12)', draft.carryMonths)
      .setHint(draft.method === 'annual' ? 'Annual plans use the grant month.' : 'Separate months with commas.'));
  } else if (draft.carryover === 'limit') {
    section.addWidget(input_('carryLimit', 'Fixed limit in days', draft.carryLimit));
  } else if (draft.carryover === 'percent') {
    section.addWidget(input_('carryPercent', 'Percentage (0–100)', draft.carryPercent));
  }
  if (draft.carryover !== 'none') {
    section.addWidget(CardService.newSelectionInput().setType(CardService.SelectionInputType.RADIO_BUTTON)
      .setFieldName('expiry').setTitle('Last day to use transferred days')
      .addItem('End of next vacation year', 'next', draft.expiry === 'next')
      .addItem('No expiry', 'never', draft.expiry === 'never')
      .addItem('Custom date', 'custom', draft.expiry === 'custom')
      .setOnChangeAction(action));
    if (draft.expiry === 'custom') {
      section.addWidget(input_('expiryDate', 'Last usable date (MM-DD)', draft.expiryDate)
        .setHint('For example, 03-31 for March 31 after the transfer.'));
    }
  }
  return section;
}

function refreshVacationPolicyFields(e) {
  try {
    const {parameters, formInputs} = e.commonEventObject;
    // CardService retains visible inputs. Carry hidden drafts across switches
    // in the action only, without saving or validating the unfinished form.
    const draft = JSON.parse(parameters.policyDraft);
    for (const key of Object.keys(draft)) {
      if (formInputs[key]) draft[key] = field_(formInputs, key);
    }
    const settings = readSettings_();
    if (parameters.action === 'settings') {
      return update_(settingsCard_(settings, parameters.today, draft));
    }
    return policyEditor_(settings, parameters.date, parameters.action, draft);
  } catch (error) {
    return notifyError_(error);
  }
}

function policySummary_(p) {
  const allowance = p.method === 'monthly' ? days_(p.monthlyRate) + ' per month' :
    days_(p.annualDays) + ' up front';
  const carry = {none: 'None', all: 'All unused days', limit: 'Up to ' + days_(p.carryLimit),
    percent: p.carryPercent + '%', months: p.carryMonths.map(m => TEXT.months[m - 1]).join(', ')};
  const expiry = {next: 'end of next period', never: 'no expiry'}[p.expiry] || p.expiry;
  return allowance + ' · Resets ' + p.yearStart + '<br>' +
    p.workdays.map(day => WEEKDAYS[day]).join(' ') + ' · ' + escape_(countryLabel_(p.country)) +
    '<br>' + (p.borrow ? 'Borrowing allowed' : 'No borrowing') +
    '<br>Carryover · ' + carry[p.carryover] + (p.carryover === 'none' ? '' : ' · ' + expiry);
}

function policyHistoryCard_(settings, today) {
  const policies = policyHistory_(settings);
  const current = policyOn_(policies, today);
  const unavailable = policies.filter(unavailableCalendar_);
  const card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('Policy history'));
  if (unavailable.length) {
    card.addSection(CardService.newCardSection()
      .addWidget(paragraph_('Update the calendars below to recalculate your balance.')));
  } else {
    const last = policies[policies.length - 1];
    const suggested = nextMonth_(last.effectiveFrom > today ? last.effectiveFrom : today);
    card.addSection(CardService.newCardSection()
      .addWidget(paragraph_('Choose when a new policy starts. Later saved policies stay in place.'))
      .addWidget(datePicker_('effectiveFrom', 'Effective from', suggested))
      .addWidget(CardService.newButtonSet()
        .addButton(button_('Add change', 'addVacationPolicy'))
        .addButton(button_('Done', 'refreshVacation'))));
  }
  const visible = unavailable.length ? unavailable : policies;
  const scheduled = visible.filter(p => p.effectiveFrom > today);
  const history = visible.filter(p => p.effectiveFrom <= today).reverse();
  for (const p of scheduled.concat(history)) {
    const status = p.effectiveFrom > today ? 'Scheduled' : p === current ? 'Active' : 'Past';
    const params = {date: p.effectiveFrom};
    const actions = CardService.newButtonSet();
    if (p === policies[0]) actions.addButton(button_('Edit initial settings', 'editVacationSettings'));
    else actions.addButton(button_('Edit', 'editVacationPolicy', params))
      .addButton(button_('Remove', 'confirmVacationPolicyRemoval', params));
    const section = CardService.newCardSection().setHeader(status + ' · ' + dateLabel_(p.effectiveFrom));
    if (unavailable.length) {
      section.addWidget(paragraph_('<b>' + format_(TEXT.unavailableCalendar, escape_(p.country)) + '</b>'));
    }
    card.addSection(section.addWidget(paragraph_(policySummary_(p))).addWidget(actions));
  }
  return card.build();
}

function showVacationPolicies() {
  return update_(policyHistoryCard_(readSettings_(), calendarToday_()));
}

function policyEditor_(settings, date, action, policyDraft) {
  const policies = policyHistory_(settings);
  const policy = policyOn_(policies, date);
  const adding = action === 'add';
  if (date <= settings.start || adding === (policy.effectiveFrom === date)) {
    throw new Error('Choose a new date after the tracking start, or edit the existing policy.');
  }
  const header = CardService.newCardHeader().setTitle(adding ? 'New policy' : 'Edit policy');
  const section = CardService.newCardSection();
  if (adding) header.setSubtitle('From ' + dateLabel_(date));
  else section.addWidget(datePicker_('effectiveFrom', 'Effective from', date));
  const card = CardService.newCardBuilder().setHeader(header);
  card.addSection(section.addWidget(paragraph_(
    'This policy applies from the selected date until the next policy. ' +
    'Change monthly rates on the first of a month or vacation year. ' +
    'Change allowance type, annual days, reset or carryover at the existing vacation year reset.')));
  policyFields_(card, policy, {date, action}, policyDraft);
  return update_(card.addSection(CardService.newCardSection().addWidget(CardService.newButtonSet()
    .addButton(button_(TEXT.save, 'saveVacationPolicy', {date, action}))
    .addButton(button_(TEXT.cancel, 'showVacationPolicies')))).build());
}

function addVacationPolicy(e) {
  try {
    const date = selectedDate_(e.commonEventObject.formInputs, 'effectiveFrom');
    return policyEditor_(readSettings_(), date, 'add');
  } catch (error) {
    return notifyError_(error);
  }
}

function editVacationPolicy(e) {
  try {
    return policyEditor_(readSettings_(), e.commonEventObject.parameters.date, 'edit');
  } catch (error) {
    return notifyError_(error);
  }
}

function confirmVacationPolicyRemoval(e) {
  const date = e.commonEventObject.parameters.date;
  return update_(CardService.newCardBuilder().addSection(CardService.newCardSection()
    .addWidget(paragraph_('Remove the policy from ' + dateLabel_(date) +
      '? The preceding rules will apply until the next policy. This recalculates past trips.'))
    .addWidget(CardService.newButtonSet()
      .addButton(button_('Remove policy', 'saveVacationPolicy', {date, action: 'remove'}))
      .addButton(button_(TEXT.cancel, 'showVacationPolicies')))).build());
}

function saveVacationPolicy(e) {
  try {
    const {parameters, formInputs} = e.commonEventObject;
    const updated = changePolicy_(readSettings_(), parameters.date, parameters.action, formInputs);
    const card = policyHistoryCard_(updated, calendarToday_());
    storeSettings_(updated);
    return update_(card);
  } catch (error) {
    return notifyError_(error);
  }
}
