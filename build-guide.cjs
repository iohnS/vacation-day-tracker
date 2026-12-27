// Generate a portable, offline setup guide with the exact source files embedded.
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
const code = read('Code.gs');
const manifest = read('appsscript.json');
JSON.parse(manifest);

function copyPanel(file, contents) {
  const escaped = contents.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  return `<button data-copy="${file}">Copy ${file}</button>
    <details><summary>View source</summary>
    <textarea readonly spellcheck="false" aria-label="${file}" id="${file}">${escaped}</textarea></details>`;
}

const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vacation days · Setup</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f8f8f2;color:#163d38;font:16px/1.55 "Segoe UI",sans-serif}
main{max-width:1030px;margin:auto;padding:60px 5%}
header{display:flex;align-items:center;gap:12px;font-weight:650;font-size:19px}
svg{background:#ffcf74;border-radius:50%;padding:7px}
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
#expiryRow[data-warning="true"]{color:#ff9e99;font-weight:650}
label{display:flex;align-items:center;justify-content:space-between;margin:9px 0}
input[type=number]{background:#24514b;color:white;border:1px solid #72938d;font:inherit;width:66px;padding:3px;text-align:center;border-radius:5px}
input[type=checkbox]{accent-color:#ffdc95;width:18px;height:18px;margin:0 8px 0 0}
.trip{justify-content:flex-start;cursor:pointer}
hr{border:0;border-top:1px solid #47726b;margin:20px 0}
footer{color:#496460;font-size:14px;padding-top:20px;border-top:1px solid #c9d6d2}
@media(max-width:760px){article{grid-template-columns:1fr;gap:12px}main{padding-top:26px}aside{grid-row:1;margin-bottom:20px}}
</style></head>
<body><main>
<header><svg width="40" height="40" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 13Q16 -5 29 13ZM16 13V27M3 27H29M10 13Q16 -5 22 13"/></svg>Vacation days</header>
<h1>Set up your Calendar sidebar</h1>
<p class="lede">Track the days you’ve earned, used and booked. You’ll need a Google account and two files, both included here.</p>
<p><b>Updating your existing add-on?</b> Follow steps 2 and 3 in the same project. Reload Calendar, reopen the add-on and review your start date, monthly rate and Nordic holiday calendar in Settings.</p>
<article><ol>
<li><h2>Create a private project</h2>
<p>Open <a href="https://script.google.com/home" target="_blank" rel="noopener">Google Apps Script</a> with the account you use for Calendar. Choose <b>New project</b>. Name the project <b>Vacation days</b>.</p></li>
<li><h2>Add the tracker</h2>
<p>In the editor, replace everything in <b>Code.gs</b> with the copied code and save.</p>
${copyPanel('Code.gs', code)}</li>
<li><h2>Connect Google Calendar</h2>
<p>In <b>Project Settings</b>, enable <b>Show “appsscript.json” manifest file in editor</b>. Return to the editor, replace the contents of <b>appsscript.json</b> and save.</p>
${copyPanel('appsscript.json', manifest)}</li>
<li><h2>Install for yourself</h2>
<p>Choose <b>Deploy → Test deployments → Install → Done</b>. Refresh <a href="https://calendar.google.com/" target="_blank" rel="noopener">Google Calendar</a>. Open the umbrella icon on the right. Review permissions to run the add-on, read events on calendars you own and connect to the holiday service.</p>
<details><summary>Already installed and seeing a permissions error?</summary>
<p>If the error mentions <b>calendar.addons.execute</b> or <b>script.external_request</b>, repeat step 3 with the updated manifest, reload Calendar and reopen the add-on. Approve the new permission when prompted. If the error persists, uninstall and reinstall the add-on under <b>Deploy → Test deployments</b>, then reload Calendar.</p></details></li>
<li><h2>Enter your starting balance</h2>
<p>Pick a <b>Start date</b> on the calendar. Future dates work too. Use your balance before any vacation days are earned or used on that date. Set <b>Vacation days earned per month</b> to your rate, such as 2.5. You earn vacation days on the first of each month from the selected date.</p>
<p>Choose your Nordic <b>Work country or region</b> to skip public holidays from the <a href="https://nagerholidays.com/api">Nager.Holidays API</a>. Choose <b>Weekends only</b> to count all weekdays. Saving replaces any old manual exclusions.</p>
<p>Check <b>Use by 31 Dec</b> for vacation days you still need to take this year. Only unused days earned in October, November and December carry into the next year. The tracker uses days that expire soonest first.</p>
<p>Save your settings. Create an all-day event titled <b>Vacation: Paris</b> on your primary calendar. Select <b>Refresh</b> in the sidebar after adding, changing or deleting events.</p></li>
</ol>
<aside><h2>Try an example</h2>
<div aria-live="polite"><strong id="remaining">12 days</strong>left to book</div>
<p>As of March 15, 2026</p>
<hr>
<label>Opening balance <input type="number" step="0.5" value="10" id="opening"></label>
<label>Vacation days per month <input type="number" step="0.1" min="0" value="2" id="rate"></label>
<label>Earned in 3 months <b id="earned">+6</b></label>
<label>Used in February <b>−3</b></label>
<label>Booked in April <b id="debit">−1</b></label>
<hr>
<label class="trip"><input id="book" type="checkbox" checked>Vacation: Paris</label>
<p>April 3–7 · Friday to Tuesday</p>
<label class="trip"><input id="sweden" type="checkbox" checked>Work country is Sweden</label>
<p>Sweden’s holiday calendar skips Good Friday and Easter Monday. Only Tuesday costs a vacation day. Try changing the rate or unchecking Sweden. This example stays on this page.</p>
<hr>
<h2>2026 year-end forecast</h2>
<label>Starting days included <b id="included"></b></label>
<label>More days to book in 2026 <input type="number" step="1" min="0" value="0" id="extra"></label>
<label>Before expiry <b id="beforeExpiry"></b></label>
<label id="expiryRow">Use by 31 Dec 2026 <b id="expiring"></b></label>
<label>Projected carryover to 2027 <b id="carry"></b></label>
<p id="shortfall"></p>
<p>Try a zero opening balance and 16 more days off. With 2 vacation days per month and Sweden selected, you’ll have used 20 of 24 days and can carry over 4.</p>
</aside></article>
<footer>The add-on reads your primary calendar and can’t change events. Your settings are saved in Apps Script user properties. Only the country code and year are sent to <a href="https://nagerholidays.com/api">Nager.Holidays</a>. <a href="https://developers.google.com/workspace/add-ons/how-tos/testing-workspace-addons">Google’s install and uninstall instructions</a></footer>
</main>
<script>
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
  const booked = byId('book').checked ? (byId('sweden').checked ? 1 : 3) : 0;
  const rate = Math.max(0, Number(byId('rate').value));
  const earned = rate * 3;
  byId('earned').textContent = '+' + Number(earned.toFixed(2));
  const extra = Math.max(0, Number(byId('extra').value));
  const opening = Number(byId('opening').value);
  byId('included').textContent = opening;
  const left = opening + earned - 3 - booked - extra;
  const remaining = left + 9 * rate;
  byId('beforeExpiry').textContent = Number(remaining.toFixed(2));
  const carry = Math.max(0, Math.min(remaining, 3 * rate));
  byId('expiring').textContent = Number(Math.max(0, remaining - carry).toFixed(2));
  byId('expiryRow').dataset.warning = String(remaining > carry);
  byId('carry').textContent = Number(carry.toFixed(2));
  byId('shortfall').textContent = remaining < 0 ? 'Shortfall of ' + Number((-remaining).toFixed(2)) + ' days' : '';
  byId('remaining').textContent = Number(left.toFixed(2)) + (left === 1 ? ' day' : ' days');
  byId('debit').textContent = booked ? '−' + booked : '0';
}
byId('opening').oninput = byId('rate').oninput = byId('extra').oninput = byId('book').onchange = byId('sweden').onchange = preview;
preview();
</script></body></html>`;
fs.writeFileSync(path.join(__dirname, 'Setup.html'), html);
