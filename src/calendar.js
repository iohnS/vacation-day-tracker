const HOLIDAY_URL = 'https://nagerholidays.com/api/v4/Holidays/';

const COUNTRY_CODES = Object.keys(COUNTRIES);

function calendarToday_() {
  // Keep the user's time zone even when the primary calendar is unchecked.
  const result = Calendar.CalendarList.get('primary', {fields: 'timeZone'});
  return Utilities.formatDate(new Date(), result.timeZone, 'yyyy-MM-dd');
}

function lacksEventAccess_(role) {
  return role === 'none' || role === 'freeBusyReader';
}

function readableCalendars_() {
  const calendars = new Map();
  const options = {
    minAccessRole: 'reader', showHidden: true, maxResults: 250,
    fields: 'nextPageToken,items(id,primary,accessRole,summary,summaryOverride)'
  };
  do {
    const page = Calendar.CalendarList.list(options);
    for (const entry of page.items || []) {
      if (!entry.id || entry.primary || lacksEventAccess_(entry.accessRole)) continue;
      calendars.set(entry.id, entry.summaryOverride || entry.summary || entry.id);
    }
    options.pageToken = page.nextPageToken;
  } while (options.pageToken);
  const sorted = [...calendars].sort(([idA, a], [idB, b]) => a.localeCompare(b) || idA.localeCompare(idB));
  return new Map([['primary', TEXT.primaryCalendar], ...sorted]);
}

function trackedCalendars_(settings) {
  return settings.calendarIds?.length ? settings.calendarIds : ['primary'];
}

function vacationEvents_(settings, through) {
  // Pad both ends for calendars east or west of UTC. The ledger clips by date.
  const options = {
    timeMin: isoDay_(dayNumber_(settings.start) - 1) + 'T00:00:00Z',
    timeMax: isoDay_(dayNumber_(through) + 2) + 'T00:00:00Z',
    singleEvents: true,
    showDeleted: false,
    maxResults: 2500,
    fields: 'nextPageToken,summary,accessRole,items(id,iCalUID,originalStartTime(date),summary,location,start(date),end(date),htmlLink,status,attendees(self,responseStatus))'
  };
  // Scan pages once regardless of keyword count. Discard unrelated events immediately.
  const matches = vacationMatcher_(settings);
  const events = new Map();
  const calendars = trackedCalendars_(settings);
  for (const id of calendars) {
    let pageToken;
    do {
      const page = Calendar.Events.list(id, pageToken ? {...options, pageToken} : options);
      if (lacksEventAccess_(page.accessRole)) throw new Error(TEXT.calendarUnavailable);
      for (const event of page.items || []) {
        if (!matches(event)) continue;
        // Copies of an invitation share a UID. Recurring instances also need
        // their original date, and plain event IDs are local to one calendar.
        const key = event.iCalUID
          ? JSON.stringify(['uid', event.iCalUID, event.originalStartTime?.date || event.start.date])
          : event.id ? JSON.stringify(['id', id, event.id]) : event;
        if (events.has(key)) continue;
        const calendarName = calendars.length > 1 && page.summary;
        events.set(key, calendarName ? {...event, calendarName} : event);
      }
      pageToken = page.nextPageToken;
    } while (pageToken);
  }
  return [...events.values()];
}

function holidayDates_(response, country, year) {
  if (response.getResponseCode() !== 200) throw new Error('Holiday request failed');
  const rows = JSON.parse(response.getContentText());
  if (!Array.isArray(rows) || !rows.length) throw new Error('Holiday data unavailable');
  const dates = [];
  for (const row of rows) {
    if (row.countryCode !== country || !row.date.startsWith(year + '-') ||
        typeof row.nationalHoliday !== 'boolean' || !Array.isArray(row.holidayTypes)) {
      throw new Error('Unexpected holiday data');
    }
    if (row.nationalHoliday && row.holidayTypes.includes('Public')) {
      dayNumber_(row.date);
      dates.push(row.date);
    }
  }
  return dates;
}

function holidaysForTrips_(settings, through, events) {
  const policies = policyHistory_(settings);
  const requests = new Map();
  for (const event of events.filter(vacationMatcher_(settings))) {
    const first = event.start.date < settings.start ? settings.start : event.start.date;
    const until = event.end.date;
    for (let i = 0; i < policies.length; i++) {
      const {country, effectiveFrom} = policies[i];
      if (!country || effectiveFrom >= until || effectiveFrom > through) continue;
      const start = effectiveFrom > first ? effectiveFrom : first;
      const next = policies[i + 1]?.effectiveFrom;
      const end = next && next < until ? next : until;
      if (end <= start || start > through) continue;
      const last = isoDay_(dayNumber_(end) - 1);
      const finalYear = Number((last > through ? through : last).slice(0, 4));
      if (!requests.has(country)) requests.set(country, new Set());
      for (let year = Number(start.slice(0, 4)); year <= finalYear; year++) {
        requests.get(country).add(year);
      }
    }
  }
  const holidays = [];
  for (const [country, years] of requests) {
    try {
      for (const date of holidayYears_(country, years)) {
        if (policyOn_(policies, date).country === country) holidays.push(date);
      }
    } catch (error) {
      error.country = country;
      throw error;
    }
  }
  return holidays.sort();
}

function holidayYears_(country, years) {
  if (!COUNTRY_CODES.includes(country)) throw new Error(TEXT.badCountry);
  const cache = CacheService.getScriptCache();
  const key = year => 'holidays:v4:' + country + ':' + year;
  const dates = [];
  const missing = [];
  for (const year of years) {
    const cached = cache.get(key(year));
    if (cached) dates.push(...JSON.parse(cached));
    else missing.push(year);
  }
  if (missing.length) {
    const responses = UrlFetchApp.fetchAll(missing.map(year => ({
      url: HOLIDAY_URL + country + '/' + year,
      followRedirects: false, muteHttpExceptions: true
    })));
    missing.forEach((year, index) => {
      const holidays = holidayDates_(responses[index], country, year);
      cache.put(key(year), JSON.stringify(holidays), 21600);
      dates.push(...holidays);
    });
  }
  return dates;
}
