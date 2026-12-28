# Vacation days

Open [Setup.html](Setup.html) in a browser for a working example and installation steps. The only files needed in Google Apps Script are [Code.gs](Code.gs) and [appsscript.json](appsscript.json). Use a new project with the default Google Cloud project. The manifest enables [Calendar API v3](https://developers.google.com/apps-script/guides/services/advanced). If you use a custom Cloud project, enable that API there as well.

## Updating an existing installation

If you already use the Nordic holiday version, replace only `Code.gs` in your existing Apps Script project. For older versions, also replace `appsscript.json`. Save, reload Google Calendar and reopen the add-on. Calendar access remains read-only.

Open **Settings**. Your start date and opening balance carry over. Existing manual exclusions remain active until you save the new form. Saving replaces all manual exclusions with the selected country's holiday rules for the entire tracking period.

## Language and holiday calendar

Open **Settings**, choose **Language** and **Holiday calendar** separately and save. For example, choose **Svenska** for Swedish labels and event titles, and **Finland** for Finnish public holidays. Åland has its own holiday calendar and uses the same Swedish language option. The language defaults to English on existing installations.

| Language | Recognized title words |
| --- | --- |
| English | Vacation |
| Svenska | Semester |
| Dansk | Ferie |
| Norsk bokmål | Ferie |
| Suomi | Loma, Vuosiloma |
| Íslenska | Orlof, Frí, Sumarfrí |
| Føroyskt | Frítíð, Feria |
| Kalaallisut | Sulinngiffeqarneq, Sulinngiffik |

The tracker searches for the selected language's words and always accepts `Vacation`. With **Svenska**, use `Semester`, `Semester: Paris`, `Semester - Paris` or `[Semester] Paris`. Switching languages recalculates all years. An event with a word specific to the previous language stops counting until you switch back or rename it. Calendar entries remain unchanged. The add-on name in Google's toolbar stays **Vacation days**.

## Start date, monthly vacation days and holidays

- **Start date** uses a calendar picker. A future date keeps today's balance at zero and shows the start year's bookings and year-end forecast. The opening balance takes effect on the selected date.
- **Vacation days earned per month** defaults to 2. Enter zero or a positive number with up to six decimal places. Both `2.5` and `2,5` work. The rate applies retroactively from the tracking start date and to projections.
- **Holiday calendar** offers Denmark, the Faroe Islands, Finland, Greenland, Iceland, Norway, Sweden and Åland. Select **Weekends only** to count all weekdays. If your old location is no longer listed, choose a new option and save. This applies across all years regardless of each trip's location.
- The [Nager.Holidays API](https://nagerholidays.com/api) supplies nationwide holidays classified as public. Regional holidays and workplace-specific days off can differ. The app sends only the country code and year for years containing vacation. Holiday dates are cached for up to six hours. If lookup fails, press **Retry**. The app hides the balance until all required years load.
- The [service terms](https://nagerholidays.com/legal/termsofservice) cover private use and require sponsorship for commercial use.

## What counts

Create an all-day event on your primary calendar. Use `Vacation`, `Vacation: Paris`, `Vacation - Paris` or `[Vacation] Paris`. Matching ignores case. For each matching trip the sidebar shows the title, dates, optional location and weekday deductions. Click a trip to open its Calendar entry.

The tracker counts Monday through Friday and excludes applicable public holidays. It skips timed events, declined invitations and cancellations. Recurring events count per occurrence. When trips overlap, the earliest trip gets the shared date. Events spanning a boundary show their original dates with only the qualifying days charged.

## Paid and unpaid vacation

Each trip shows the number of paid and unpaid days in the sidebar. Unpaid time appears in red. These are estimates based on your settings. Calendar events stay unchanged.

The tracker processes each eligible day in date order. It uses opening days or carryover plus vacation days available by that date, less paid leave already taken or booked for earlier dates. An event spanning the first of a month can use the previous month's earnings from that date onward. The tracker allows fractional days. Once the balance runs out, remaining time is unpaid and leaves later earnings untouched.

For example, with a January 1 start, zero opening days and 2.5 days earned each month, all ten weekdays of a January trip are unpaid. On February 1 you have 2.5 days available. Moving or canceling earlier events recalculates how many paid days are available for later trips.

## How the balance works

Enter your opening balance as the days already available on the start date, before using any leave that day. Each month's earnings become available on the first of the following month. A partial starting month earns the full monthly amount on the next first. The primary calendar’s time zone determines today.

The tracker uses the opening balance and January–September vacation days first. Any of these days left after December 31 expire. Only unused vacation days earned in October–December of that year carry into the next year. Carried days expire at the end of that next year. Only a manually entered negative opening balance can cause a shortfall. Trips spanning New Year are split by the actual dates taken.

For example, at two days per month over a full year with no opening balance, you earn 24 days. Taking 15 paid days leaves three to use by December 31 and six to carry over. Taking 20 paid days leaves four to carry over.

| Sidebar figure | Calculation |
| --- | --- |
| Balance today | Opening balance + vacation days earned − paid days used − expired days |
| Left to book | Today's balance after reserving paid bookings this calendar year, with a minimum of zero. Each trip's own estimate also accounts for earnings by its dates. |
| Starting days | The previous year's carryover or shortfall. The first tracking year uses the opening amount you entered. |
| Total earned in the year | All monthly earnings for the tracking period in that year, excluding starting days. December counts toward the annual forecast and becomes available once, in the next January 1 opening balance. |
| Use by 31 Dec | Days still to take after allowing for paid leave already used or booked and the October–December carryover rule. The deadline and amount appear in red when days are at risk. |

The summary shows earned, used and booked days for the displayed year. The event list still includes upcoming trips through the following December. Open **Settings** to review your start date, opening balance, monthly rate and holiday calendar.

Negative values show a shortfall. No time-based job runs. Click **Refresh** after editing Calendar or when a new month begins. Only settings are stored. Rebuilding the totals from events means editing or deleting old events also changes the balance.

## Development

Run `node --test vacation.test.cjs` to test calculations and simulated Apps Script interactions. Run `node build-guide.cjs` after changing either source file to refresh the embedded copies in Setup.html. No package installation is needed.

For a live check after [personal installation](https://developers.google.com/workspace/add-ons/how-tos/testing-workspace-addons), add an all-day Vacation event on an unbooked weekday within the reporting window. Choose a day that isn't a holiday. Refresh and verify that the paid and unpaid amounts add up to one day. Move it to an unbooked weekday public holiday and verify that the day is skipped. Delete the test event and refresh.
