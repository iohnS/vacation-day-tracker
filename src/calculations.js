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

function roundDays_(days) {
  return Number(days.toFixed(6));
}

function sumDays_(rows) {
  return roundDays_(rows.reduce((total, row) => total + row.amount, 0));
}

function transferable_(policy, unused, eligible) {
  switch (policy.carryover) {
    case 'none': return 0;
    case 'all': return unused;
    case 'limit': return Math.min(unused, policy.carryLimit);
    case 'percent': return roundDays_(unused * policy.carryPercent / 100);
    case 'months': return Math.min(unused, eligible);
    default: throw new Error('Unknown carryover rule.');
  }
}

// Keep each transfer's original deadline. A later policy cannot extend it or
// transfer it again. The opening adjustment belongs only to the first period.
function settlePeriod_(policies, period, today, dates, adjustment, incoming) {
  const {start, end, next, policy} = period;
  const grants = grants_(policies, period);
  const earned = sumDays_(grants);
  const opening = roundDays_(adjustment + sumDays_(incoming));
  const result = {start, end, opening, earned, released: sumDays_(grants.filter(g => g.date <= today)),
    paidUsed: 0, unpaidUsed: 0, paidBooked: 0, unpaidBooked: 0, expired: 0, deadlines: []};
  let fresh = adjustment;
  let eligible = 0;
  let unreleased = earned;
  let index = 0;

  function release(date) {
    while (index < grants.length && grants[index].date <= date) {
      const grant = grants[index++];
      fresh = roundDays_(fresh + grant.amount);
      unreleased = roundDays_(unreleased - grant.amount);
      if (policy.carryMonths.includes(grant.month)) {
        eligible = Math.max(0, Math.min(fresh, roundDays_(eligible + grant.amount)));
      }
    }
  }

  function expireBefore(date) {
    for (const pool of incoming) {
      if (!pool.amount || !pool.expires || pool.expires >= date) continue;
      if (pool.expires < today) result.expired = roundDays_(result.expired + pool.amount);
      else result.deadlines.push({date: pool.expires, amount: pool.amount});
      pool.amount = 0;
    }
  }

  // Transfers are sorted by last usable date, permanent balances last.
  function spendTransfers(needed, untilEnd) {
    for (const pool of incoming) {
      if (Boolean(pool.expires && pool.expires <= end) !== untilEnd) continue;
      const used = Math.min(needed, pool.amount);
      pool.amount = roundDays_(pool.amount - used);
      needed = roundDays_(needed - used);
    }
    return needed;
  }

  for (const {date, trip, borrow} of dates) {
    expireBefore(date);
    release(date);
    let needed = spendTransfers(1, true);
    const fromFresh = Math.min(needed, Math.max(0, fresh));
    fresh = roundDays_(fresh - fromFresh);
    eligible = Math.min(eligible, Math.max(0, fresh));
    needed = spendTransfers(roundDays_(needed - fromFresh), false);
    const borrowed = borrow ? Math.min(needed, Math.max(0, roundDays_(fresh + unreleased))) : 0;
    fresh = roundDays_(fresh - borrowed);
    const unpaid = roundDays_(needed - borrowed);
    const paid = roundDays_(1 - unpaid);
    trip.borrowed = roundDays_(trip.borrowed + borrowed);
    trip.paid = roundDays_(trip.paid + paid);
    trip.unpaid = roundDays_(trip.unpaid + unpaid);
    const suffix = date <= today ? 'Used' : 'Booked';
    result['paid' + suffix] = roundDays_(result['paid' + suffix] + paid);
    result['unpaid' + suffix] = roundDays_(result['unpaid' + suffix] + unpaid);
  }

  // Close after the last trip. A month ending on the last day belongs to
  // this forecast but cannot fund leave before the next first without borrowing.
  release(end);
  const spendable = Math.max(0, fresh);
  const spendableEligible = eligible;
  release(next);
  expireBefore(end);
  const unused = Math.max(0, fresh);
  const transfer = transferable_(policy, unused, eligible);
  const due = sumDays_(incoming.filter(pool => pool.expires === end));
  const expiring = roundDays_(due + unused - transfer);
  // Some policies forfeit the final payment before it can ever be used.
  // Don't tell someone to book days that won't be available by the deadline.
  const finalPayment = roundDays_(unused - spendable);
  const eligiblePayment = roundDays_(eligible - spendableEligible);
  result.forfeited = policyOn_(policies, end).borrow ? 0 :
    roundDays_(finalPayment - transferable_(policy, finalPayment, eligiblePayment));
  result.deadlines.push({date: end, amount: roundDays_(expiring - result.forfeited)});
  result.expiring = roundDays_(sumDays_(result.deadlines) + result.forfeited);
  result.spent = roundDays_(result.paidUsed + result.paidBooked);
  result.remaining = roundDays_(fresh + sumDays_(incoming));
  result.deficit = Math.max(0, -fresh);
  const outgoing = incoming.filter(pool => pool.amount && pool.expires !== end);
  if (transfer) {
    const expires = policy.expiry === 'next' ? isoDay_(dayNumber_(nextAnniversary_(next, policy.yearStart)) - 1) :
      policy.expiry === 'never' ? null : nextAnniversary_(end, policy.expiry);
    const same = outgoing.find(pool => pool.expires === expires);
    if (same) same.amount = roundDays_(same.amount + transfer);
    else outgoing.push({amount: transfer, expires});
  }
  outgoing.sort((a, b) => (a.expires || 'Z').localeCompare(b.expires || 'Z'));
  result.carry = sumDays_(outgoing);
  return {result, outgoing};
}

function calculate_(settings, today, through, events, holidays = []) {
  const first = dayNumber_(settings.start);
  const last = dayNumber_(through);
  const current = dayNumber_(today);
  const policies = policyHistory_(settings);
  const taken = new Set();
  const excluded = new Set(settings.excluded || []);
  const publicDays = new Set(holidays);
  const trips = [];
  const dates = [];
  let used = 0;
  let booked = 0;

  // Give shared dates to the earliest trip, independent of API page order.
  const sorted = events.filter(vacationMatcher_(settings)).sort((a, b) =>
    a.start.date.localeCompare(b.start.date) || String(a.id).localeCompare(String(b.id)));
  for (const event of sorted) {
    const from = Math.max(first, dayNumber_(event.start.date));
    const until = Math.min(last + 1, dayNumber_(event.end.date));
    const trip = {event, used: 0, booked: 0, paid: 0, unpaid: 0, borrowed: 0, shared: 0, skipped: 0};
    for (let day = from; day < until; day++) {
      const date = isoDay_(day);
      const policy = policyOn_(policies, date);
      if (!policy.workdays.includes(new Date(day * DAY_MS).getUTCDay())) continue;
      if ((policy.country ? publicDays : excluded).has(date)) {
        trip.skipped++;
        continue;
      }
      if (taken.has(day)) {
        trip.shared++;
        continue;
      }
      taken.add(day);
      dates.push({date, trip, borrow: policy.borrow});
      if (day <= current) {
        trip.used++;
        used++;
      } else {
        trip.booked++;
        booked++;
      }
    }
    if (trip.used + trip.booked + trip.shared + trip.skipped > 0) trips.push(trip);
  }

  dates.sort((a, b) => a.date.localeCompare(b.date));
  let index = 0;
  let adjustment = settings.opening;
  let incoming = [];
  let earned = 0;
  let expired = 0;
  let currentYear;
  let projected = 0;
  const focus = settings.start > today ? settings.start : today;
  for (let start = settings.start; start <= through;) {
    const period = periodFrom_(policies, start);
    const begin = index;
    while (index < dates.length && dates[index].date < period.next) index++;
    const {result, outgoing} = settlePeriod_(policies, period, today,
      dates.slice(begin, index), adjustment, incoming);
    earned = roundDays_(earned + result.released);
    expired = roundDays_(expired + result.expired + (period.end < today ? result.expiring : 0));
    if (start <= focus && focus < period.next) currentYear = result;
    projected = result.remaining;
    incoming = outgoing;
    adjustment = -result.deficit;
    start = period.next;
  }
  const plan = currentYear;
  const future = settings.start > today;
  const balance = future ? 0 : roundDays_(plan.opening + plan.released - plan.paidUsed - plan.expired);
  const advance = policyOn_(policies, today).borrow ? roundDays_(plan.earned - plan.released) : 0;
  return {
    earned, earnedThisYear: plan.released, used, booked, balance, expired,
    year: Number(plan.start.slice(0, 4)), currentYear,
    bookedThisYear: roundDays_(plan.paidBooked + plan.unpaidBooked),
    available: future ? 0 : Math.max(0, roundDays_(balance + advance - plan.paidBooked)),
    projected, trips
  };
}
