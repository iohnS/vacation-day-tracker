// A snapshot is complete. Inserting a change never mutates later snapshots.
function defaultPolicy_(effectiveFrom) {
  return {
    effectiveFrom, method: 'monthly', monthlyRate: DEFAULT_MONTHLY_RATE, annualDays: 24,
    yearStart: '01-01', workdays: [1, 2, 3, 4, 5], country: '', borrow: false,
    carryover: 'months', carryMonths: [10, 11, 12], carryLimit: 5, carryPercent: 100,
    expiry: 'next'
  };
}

function policyHistory_(settings) {
  if (settings.policies?.length) return settings.policies;
  // Read pre-history installations without rewriting user properties on refresh.
  const first = defaultPolicy_(settings.start);
  first.monthlyRate = settings.monthlyRate ?? DEFAULT_MONTHLY_RATE;
  first.country = settings.country || '';
  return [first];
}

function policyOn_(policies, date) {
  for (let i = policies.length - 1; i > 0; i--) {
    if (policies[i].effectiveFrom <= date) return policies[i];
  }
  return policies[0];
}

function nextAnniversary_(date, monthDay) {
  const year = Number(date.slice(0, 4));
  return (date.slice(5) < monthDay ? year : year + 1) + '-' + monthDay;
}

function periodFrom_(policies, start) {
  const policy = policyOn_(policies, start);
  const next = nextAnniversary_(start, policy.yearStart);
  return {start, next, end: isoDay_(dayNumber_(next) - 1), policy};
}

function planningPeriod_(policies, today) {
  let period = periodFrom_(policies, policies[0].effectiveFrom);
  while (period.next <= today) period = periodFrom_(policies, period.next);
  return period;
}

function nextMonth_(date) {
  return isoDay_(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 1) / DAY_MS);
}

// Record the earning month separately from the day the balance becomes usable.
function grants_(policies, period) {
  const {start, end, policy} = period;
  if (policy.method === 'annual') {
    return [{date: start, month: Number(start.slice(5, 7)), amount: policy.annualDays}];
  }
  const grants = [];
  for (let date = nextMonth_(start); date <= period.next; date = nextMonth_(date)) {
    const earnedOn = isoDay_(dayNumber_(date) - 1);
    if (earnedOn > end) break;
    grants.push({date, month: Number(earnedOn.slice(5, 7)),
      amount: policyOn_(policies, earnedOn).monthlyRate});
  }
  return grants;
}
