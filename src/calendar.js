const HOLIDAY_URL = 'https://nagerholidays.com/api/v4/Holidays/';

const COUNTRY_CODES = Object.keys(COUNTRIES);

function calendarToday_() {
  const result = Calendar.Events.list('primary', {maxResults: 1, fields: 'timeZone'});
  return Utilities.formatDate(new Date(), result.timeZone, 'yyyy-MM-dd');
}

function vacationEvents_(settings, through) {
  // Pad both ends for calendars east or west of UTC. The ledger clips by date.
  const options = {
    timeMin: isoDay_(dayNumber_(settings.start) - 1) + 'T00:00:00Z',
    timeMax: isoDay_(dayNumber_(through) + 2) + 'T00:00:00Z',
    singleEvents: true,
    showDeleted: false,
    maxResults: 2500,
    fields: 'nextPageToken,items(id,summary,location,start(date),end(date),htmlLink,status,attendees(self,responseStatus))'
  };
  // Scan pages once regardless of keyword count. Discard unrelated events immediately.
  const matches = vacationMatcher_(settings);
  const events = new Map();
  do {
    const page = Calendar.Events.list('primary', options);
    for (const event of page.items || []) {
      if (matches(event)) events.set(event.id || event, event);
    }
    options.pageToken = page.nextPageToken;
  } while (options.pageToken);
  return Array.from(events.values());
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
  const country = settings.country;
  if (!country) return [];
  // Only request years with a vacation inside the reporting window.
  const years = new Set();
  for (const event of events.filter(vacationMatcher_(settings))) {
    const start = event.start.date < settings.start ? settings.start : event.start.date;
    const end = isoDay_(dayNumber_(event.end.date) - 1);
    const last = end > through ? through : end;
    if (start > last) continue;
    for (let year = Number(start.slice(0, 4)); year <= Number(last.slice(0, 4)); year++) {
      years.add(year);
    }
  }
  if (!years.size) return [];
  const calendar = SUPPLEMENTAL.dates[country];
  if (calendar) {
    // Territories with no published calendar are explicitly labelled weekends only.
    if (!calendar.some(Boolean)) return [];
    const dates = [];
    for (const year of years) {
      const packed = calendar[year - SUPPLEMENTAL.first];
      if (!packed) {
        const error = new Error('No bundled holiday dates for ' + country + ' in ' + year);
        error.missingYear = year;
        throw error;
      }
      for (let i = 0; i < packed.length; i += 4) {
        dates.push(year + '-' + packed.slice(i, i + 2) + '-' + packed.slice(i + 2, i + 4));
      }
    }
    return dates;
  }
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
