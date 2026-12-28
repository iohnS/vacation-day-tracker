// Dates in the ledger are calendar dates (YYYY-MM-DD), never local timestamps.
const DAY_MS = 86400000;
const DEFAULT_MONTHLY_RATE = 2;

function dayNumber_(iso) {
  const ms = Date.parse(iso + 'T00:00:00Z');
  if (!Number.isFinite(ms) || isoDay_(ms / DAY_MS) !== iso) {
    throw new Error('Use a valid date in YYYY-MM-DD format.');
  }
  return ms / DAY_MS;
}

function isoDay_(day) {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

function earned_(start, through, monthlyRate = DEFAULT_MONTHLY_RATE) {
  // The starting month pays on the following first, even for a mid-month start.
  const monthIndex = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const months = monthIndex(through) - monthIndex(start);
  return roundDays_(Math.max(0, months) * monthlyRate);
}

function planningYear_(start, today) {
  return Number((start > today ? start : today).slice(0, 4));
}

// Match the precision accepted by the monthly rate field.
function roundDays_(days) {
  return Number(days.toFixed(6));
}

// Allocate leave in date order. Unpaid leave never draws on later earnings.
function yearBalances_(settings, today, through, datesByYear) {
  const focusYear = planningYear_(settings.start, today);
  const firstYear = Number(settings.start.slice(0, 4));
  const lastYear = Number(through.slice(0, 4));
  const byYear = {};
  let opening = settings.opening;
  let expired = 0;
  for (let year = firstYear; year <= lastYear; year++) {
    const start = year === firstYear ? settings.start : year + '-01-01';
    const end = year === lastYear ? through : year + '-12-31';
    const october = year + '-10-01';
    // December belongs to this earning year but becomes spendable on January 1.
    // Include it once in the closing forecast and next year's opening balance.
    // Individual trips below can only use days already available on their dates.
    const close = end.endsWith('-12-31') ? (year + 1) + '-01-01' : end;
    const earned = earned_(start, close, settings.monthlyRate);
    const eligible = earned_(start > october ? start : october, close, settings.monthlyRate);
    let paidUsed = 0;
    let paidBooked = 0;
    let unpaidUsed = 0;
    let unpaidBooked = 0;
    const dates = datesByYear[year] || [];
    dates.sort((a, b) => a.date.localeCompare(b.date));
    for (const {date, trip} of dates) {
      const accrued = earned_(start, date, settings.monthlyRate);
      const available = roundDays_(opening + accrued - paidUsed - paidBooked);
      const paid = Math.min(1, Math.max(0, available));
      const unpaid = roundDays_(1 - paid);
      trip.paid = roundDays_(trip.paid + paid);
      trip.unpaid = roundDays_(trip.unpaid + unpaid);
      if (date <= today) {
        paidUsed = roundDays_(paidUsed + paid);
        unpaidUsed = roundDays_(unpaidUsed + unpaid);
      } else {
        paidBooked = roundDays_(paidBooked + paid);
        unpaidBooked = roundDays_(unpaidBooked + unpaid);
      }
    }
    const spent = roundDays_(paidUsed + paidBooked);
    const remaining = roundDays_(opening + earned - spent);
    // Spend expiring days first. Only unused October–December earnings carry.
    const carry = roundDays_(Math.max(0, Math.min(eligible, remaining)));
    const deficit = Math.max(0, -remaining);
    const expiring = Math.max(0, roundDays_(remaining - carry));
    byYear[year] = {opening, earned, spent, paidUsed, paidBooked, unpaidUsed, unpaidBooked,
      remaining, expiring, carry, deficit};
    if (year < focusYear) expired += expiring;
    opening = carry - deficit;
  }
  return {byYear, expired};
}

function calculate_(settings, today, through, events, holidays = []) {
  const first = dayNumber_(settings.start);
  const last = dayNumber_(through);
  const current = dayNumber_(today);
  const taken = new Set();
  // Honor old skip dates until the user explicitly saves the new settings.
  const excluded = new Set((settings.country ? holidays : settings.excluded || []).map(dayNumber_));
  const trips = [];
  const datesByYear = {};
  const year = planningYear_(settings.start, today);
  let bookedThisYear = 0;
  let used = 0;
  let booked = 0;

  // Give shared dates to the earliest trip, independent of API page order.
  const sorted = events.filter(vacationMatcher_(settings)).sort((a, b) =>
    a.start.date.localeCompare(b.start.date) || String(a.id).localeCompare(String(b.id)));
  for (const event of sorted) {
    const from = Math.max(first, dayNumber_(event.start.date));
    // Calendar's all-day end is exclusive.
    const until = Math.min(last + 1, dayNumber_(event.end.date));
    const trip = {event, used: 0, booked: 0, paid: 0, unpaid: 0, shared: 0, skipped: 0};
    for (let day = from; day < until; day++) {
      const date = new Date(day * DAY_MS);
      const weekday = date.getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      if (excluded.has(day)) {
        trip.skipped++;
        continue;
      }
      if (taken.has(day)) {
        trip.shared++;
        continue;
      }
      taken.add(day);
      const eventYear = date.getUTCFullYear();
      if (!datesByYear[eventYear]) datesByYear[eventYear] = [];
      datesByYear[eventYear].push({date: isoDay_(day), trip});
      if (day <= current) {
        trip.used++;
        used++;
      } else {
        trip.booked++;
        booked++;
        if (eventYear === year) bookedThisYear++;
      }
    }
    if (trip.used + trip.booked + trip.shared + trip.skipped > 0) trips.push(trip);
  }
  const earned = earned_(settings.start, today, settings.monthlyRate);
  const {byYear, expired} = yearBalances_(settings, today, through, datesByYear);
  const currentYear = byYear[year];
  const future = settings.start > today;
  const yearStart = year + '-01-01';
  const earnedThisYear = earned_(settings.start > yearStart ? settings.start : yearStart, today, settings.monthlyRate);
  const balance = future ? 0 : roundDays_(currentYear.opening + earnedThisYear - currentYear.paidUsed);
  return {
    earned, earnedThisYear, used, booked, balance, expired, year, currentYear, bookedThisYear,
    available: future ? 0 : Math.max(0, roundDays_(balance - currentYear.paidBooked)),
    projected: byYear[Number(through.slice(0, 4))]?.remaining ?? 0,
    trips
  };
}
