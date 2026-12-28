// Refresh the Nager.Holidays country list. Normal builds use the checked-in list offline.
const fs = require('node:fs');
const path = require('node:path');
const save = (name, data) => fs.writeFileSync(path.join(__dirname, 'config', name + '.json'),
  JSON.stringify(data, null, 2) + '\n');

async function page(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + ' returned ' + response.status);
  return response.text();
}

async function refresh() {
  const countries = await page('https://nagerholidays.com/country');
  const rows = [...countries.matchAll(/<td[^>]*>([A-Z]{2})<\/td>\s*<td[^>]*>(\d+)<\/td>/g)];
  const live = rows.filter(row => Number(row[2]) > 0).map(row => row[1]).sort();
  if (live.length < 190 || new Set(live).size !== live.length) throw new Error('Review Nager catalog');

  save('nager', live);
  console.log(live.length, 'live holiday calendars');
}
refresh().catch(error => { console.error(error); process.exitCode = 1; });
