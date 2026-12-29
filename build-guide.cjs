// Generate a portable, offline setup guide with the exact source files embedded.
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
const manifest = read('appsscript.json');
const {name: toolbarName, logoUrl} = JSON.parse(manifest).addOns.common;
const appName = 'VacaTally';
const {title: trackerTitle} = JSON.parse(read('config/messages.json'));
const logoFile = path.basename(logoUrl);
const logo = fs.readFileSync(path.join(__dirname, 'assets', 'vacation-tracker-logo', logoFile), 'base64');

function copyPanel(file, contents) {
  const escaped = contents.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  return `<button data-copy="${file}">Copy ${file}</button>
    <details><summary>View source</summary>
    <textarea readonly spellcheck="false" aria-label="${file}" id="${file}">${escaped}</textarea></details>`;
}

function renderGuide(code, calculations) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${appName} – ${toolbarName} · Setup</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f8f8f2;color:#163d38;font:16px/1.55 "Segoe UI",sans-serif}
main{max-width:1030px;margin:auto;padding:60px 5%}
header{display:flex;align-items:center;gap:12px;font-weight:650;font-size:19px}
h1{font:normal clamp(38px,5vw,58px)/1.08 Georgia,serif;letter-spacing:-.04em;margin:38px 0 16px}
.lede{font-size:18px;color:#496460;max-width:620px;margin-bottom:36px}
article{display:grid;grid-template-columns:1.55fr 1fr;gap:50px;align-items:start}
ol{padding:0;margin:0;list-style:none;counter-reset:steps}
li{counter-increment:steps;position:relative;padding-left:44px;margin:0 0 30px}
li:before{content:counter(steps);position:absolute;left:0;top:0;background:#dcece3;border-radius:50%;width:30px;text-align:center;line-height:30px;font-weight:650}
h2{font-size:19px;line-height:30px;margin:0}
p{margin:7px 0 12px}
a{color:#006859;text-underline-offset:3px}
button{font:600 15px "Segoe UI",sans-serif;border:0;border-radius:8px;padding:11px 18px;background:#006859;color:white;cursor:pointer}
button:hover{background:#154940}
details{margin-top:8px;color:#496460;font-size:14px}
summary{cursor:pointer}
textarea{width:100%;height:220px}
aside{border-radius:20px;background:#123f3a;color:white;padding:26px}
aside h2{color:#ffdc95;font-size:14px;text-transform:uppercase;letter-spacing:.08em}
aside strong{display:block;font:44px Georgia,serif;margin:12px 0 0}
aside p{color:#d4ede6;font-size:15px}
#expiryRow[data-warning="true"],.split[data-warning="true"]{color:#ff9e99;font-weight:650}
label{display:flex;align-items:center;justify-content:space-between;margin:9px 0}
input[type=number]{background:#24514b;color:white;border:1px solid #72938d;font:inherit;width:66px;padding:3px;text-align:center;border-radius:5px}
input[type=checkbox]{accent-color:#ffdc95;width:18px;height:18px;margin:0 8px 0 0}
.trip{justify-content:flex-start;cursor:pointer}
hr{border:0;border-top:1px solid #47726b;margin:20px 0}
footer{color:#496460;font-size:14px;padding-top:20px;border-top:1px solid #c9d6d2}
@media(max-width:760px){article{grid-template-columns:1fr;gap:12px}main{padding-top:26px}aside{grid-row:1;margin-bottom:20px}}
</style></head>
<body><main>
<header><img width="40" height="40" src="data:image/png;base64,${logo}" alt="">${appName} – ${toolbarName}</header>
<h1>Set up your Calendar sidebar</h1>
<p class="lede">Track the days you’ve earned, used and booked. You’ll need a Google account and two files, both included here.</p>
<p><b>Updating an existing installation?</b> Replace both files in steps 2 and 3. Save, reload Calendar and approve the new read-only permissions. Look for ${toolbarName} in the toolbar and ${trackerTitle} in the sidebar.</p>
<article><ol>
<li><h2>Create a private project</h2>
<p>Open <a href="https://script.google.com/home" target="_blank" rel="noopener">Google Apps Script</a> with the account you use for Calendar. Choose <b>New project</b>. Name the project <b>${appName}</b>.</p></li>
<li><h2>Add the tracker</h2>
<p>In the editor, replace everything in <b>Code.gs</b> with the copied code and save.</p>
${copyPanel('Code.gs', code)}</li>
<li><h2>Connect Google Calendar</h2>
<p>In <b>Project Settings</b>, enable <b>Show “appsscript.json” manifest file in editor</b>. Return to the editor, replace the contents of <b>appsscript.json</b> and save.</p>
${copyPanel('appsscript.json', manifest)}</li>
<li><h2>Install for yourself</h2>
<p>Choose <b>Deploy → Test deployments → Install → Done</b>. Refresh <a href="https://calendar.google.com/" target="_blank" rel="noopener">Google Calendar</a>. Click the colorful umbrella with the checkmark on the right. Review permissions to run the add-on, see your calendar list, read events across your calendars and connect to the holiday service.</p>
<details><summary>Already installed and seeing a permissions error?</summary>
<p>If the error mentions <b>calendar.addons.execute</b> or <b>script.external_request</b>, repeat step 3 with the updated manifest, reload Calendar and reopen the add-on. Approve the new permission when prompted. If the error persists, uninstall and reinstall the add-on under <b>Deploy → Test deployments</b>, then reload Calendar.</p></details></li>
<li><h2>Enter your starting balance</h2>
<p>Under <b>Calendars to track</b>, only the primary calendar is selected by default. Check any additional calendars you want to include. To track just a separate vacation calendar, select it and uncheck the primary calendar. Keep at least one selected. Overlapping days count once.</p>
<p>Pick a <b>Start date</b> on the calendar. Future dates work too. Enter your opening days before any new grant. Choose monthly earnings or a full annual allowance up front. Monthly days become available on the first of the following month, even if you start mid-month. Annual days are granted on the start date and each reset.</p>
<p>Enter the vacation year start as <b>MM-DD</b>, for example <b>04-01</b> for April 1. Select the days you work.</p>
<p>Search <b>Holiday calendar</b> by country name or code, such as <b>Japan</b> or <b>JP</b>. Select a suggestion or enter an exact code. Clear the field and save to count all selected workdays. The sidebar stays in English.</p>
<p>All national public holidays come from the <a href="https://nagerholidays.com/api">Nager.Holidays API</a>. If an existing calendar is unavailable, edit the flagged policy and select a supported country or clear the holiday field. Save to recalculate your balance.</p>
<p><b>Vacation keywords</b> lists the titles that count as leave. For example, <b>Vacation: Paris</b> and <b>Semester: Paris</b> work with any holiday calendar. Add or remove keywords using commas or new lines. Clear the field and save to restore the full list.</p>
<p>By default only unused October–December earnings carry over. Choose specific earning months, a fixed limit, a percentage, all or none. For transferred days, select <b>End of next vacation year</b>, <b>No expiry</b> or <b>Custom date</b>. Only the custom option asks for a date like <b>03-31</b>. Check <b>Use by</b> for upcoming deadlines. With no carryover or borrowing, December’s payment expires before release on January 1.</p>
<p>Each event shows how much leave is paid by the balance available on each vacation date. Any uncovered time appears as unpaid. Turn on borrowing to cover shortfalls with future earnings from the same vacation year.</p>
<p>Save your settings. Create an all-day event titled <b>Vacation: Paris</b> on a selected calendar. Select <b>Refresh</b> in the sidebar after adding, changing or deleting events.</p></li>
<li><h2>When your policy changes</h2>
<p>Open <b>Settings → Policy history &amp; changes</b>, choose an effective date, then <b>Add change</b>. Edit the copied policy and save. To move an existing policy, select <b>Edit</b>, change <b>Effective from</b> and save. The initial policy follows the tracking start date. Select <b>Done</b> to see the recalculated forecast.</p>
<p>Change rates on the first of a month or vacation year. Change the annual grant, method, reset or carryover at the existing year boundary.</p></li>
</ol>
<aside><h2>Try an example</h2>
<div aria-live="polite"><strong id="remaining">4 days</strong>left to book</div>
<p>As of March 15, 2026</p>
<hr>
<label>Opening balance <input type="number" step="0.5" value="0" id="opening"></label>
<label>Vacation days per month <input type="number" step="0.1" min="0" value="2.5" id="rate"></label>
<label>New monthly rate from July 1 <input type="number" step="0.1" min="0" placeholder="Same" id="julyRate"></label>
<p>Try a July change. It affects the forecast while January and February keep the original rate.</p>
<label>Earned in January and February <b id="earned">+5</b></label>
<hr>
<h2>January 12–23</h2>
<p class="split" id="january"></p>
<p>Only your opening balance can cover these 10 weekdays. January’s vacation days become available on February 1.</p>
<hr>
<label class="trip"><input id="book" type="checkbox" checked>Vacation: Paris</label>
<p>April 3–7 · Friday to Tuesday</p>
<p class="split" id="april"></p>
<label class="trip"><input id="sweden" type="checkbox" checked>Work country is Sweden</label>
<p>Sweden’s holiday calendar skips Good Friday and Easter Monday. Only Tuesday costs a vacation day. Try changing the rate or unchecking Sweden. This example stays on this page.</p>
<hr>
<label>December weekdays off <input type="number" step="1" min="0" max="17" value="0" id="extra"></label>
<p class="split" id="december"></p>
<hr>
<h2>2026 year-end forecast</h2>
<label>Starting days <b id="included"></b></label>
<label>Total earned in 2026 <b id="periodEarned"></b></label>
<label id="expiryRow">Use by 31 Dec 2026 <b id="expiring"></b></label>
<p>Try changing the opening balance to see how much more of the January trip it covers.</p>
</aside></article>
<footer>The add-on reads events on selected calendars and can’t change events. Your settings, including calendar selections, are saved in Apps Script user properties. Only the country code and year are sent to <a href="https://nagerholidays.com/api">Nager.Holidays</a>. <a href="https://developers.google.com/workspace/add-ons/how-tos/testing-workspace-addons">Google’s install and uninstall instructions</a></footer>
</main>
<script>
${calculations}
const byId = id => document.getElementById(id);
for (const button of document.querySelectorAll('button[data-copy]')) {
  button.onclick = async () => {
    const source = byId(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(source.value);
      button.textContent = 'Copied ' + button.dataset.copy;
    } catch {
      source.parentElement.open = true;
      source.select();
      button.textContent = 'Press Ctrl+C or ⌘C to copy';
    }
  };
}
function preview() {
  const rate = Math.max(0, Number(byId('rate').value));
  const extra = Math.min(17, Math.max(0, Math.floor(Number(byId('extra').value))));
  const opening = Number(byId('opening').value);
  const country = byId('sweden').checked ? 'SE' : '';
  const trip = (id, start, end) => ({id, summary: 'Vacation', start: {date: start}, end: {date: end}});
  const events = [trip('january', '2026-01-12', '2026-01-24')];
  if (byId('book').checked) events.push(trip('april', '2026-04-03', '2026-04-08'));
  if (extra) {
    let end = dayNumber_('2026-12-01');
    for (let count = 0; count < extra; end++) {
      if (new Date(end * DAY_MS).getUTCDay() % 6 !== 0) count++;
    }
    events.push(trip('december', '2026-12-01', isoDay_(end)));
  }
  const start = '2026-01-01';
  const first = {...defaultPolicy_(start), country, monthlyRate: rate};
  const policies = [first];
  const july = byId('julyRate').value;
  if (july !== '') policies.push({...first, effectiveFrom: '2026-07-01', monthlyRate: Math.max(0, Number(july))});
  const report = calculate_({opening, policies, start},
    '2026-03-15', '2026-12-31', events, ['2026-04-03', '2026-04-06']);
  for (const id of ['january', 'april', 'december']) {
    const item = report.trips.find(t => t.event.id === id);
    byId(id).textContent = item ? 'Paid ' + days_(item.paid) + ' · Unpaid ' + days_(item.unpaid) : '';
    byId(id).dataset.warning = String(Boolean(item && item.unpaid));
  }
  byId('earned').textContent = '+' + Number(report.earned.toFixed(2));
  const plan = report.currentYear;
  byId('included').textContent = plan.opening;
  byId('periodEarned').textContent = '+' + Number(plan.earned.toFixed(2));
  byId('expiring').textContent = Number(plan.expiring.toFixed(2));
  byId('expiryRow').dataset.warning = String(plan.expiring > 0);
  const left = report.available;
  byId('remaining').textContent = days_(left);
}
byId('julyRate').oninput = byId('opening').oninput = byId('rate').oninput = byId('extra').oninput = byId('book').onchange = byId('sweden').onchange = preview;
preview();
</script></body></html>`;
}

module.exports = {renderGuide};
if (require.main === module) require('./build.cjs').build();
