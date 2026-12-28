# Vacation days

Open [Setup.html](Setup.html) in a browser for a working example and installation steps. The only files needed in Google Apps Script are [Code.gs](Code.gs) and [appsscript.json](appsscript.json). Use a new project with the default Google Cloud project. The manifest enables [Calendar API v3](https://developers.google.com/apps-script/guides/services/advanced). If you use a custom Cloud project, enable that API there as well.

## Updating an existing installation

For the colorful umbrella icon, copy the `addOns.common.logoUrl` value from [appsscript.json](appsscript.json) into your Apps Script manifest. Save and reload Google Calendar. The icon uses the [128 px PNG](assets/vacation-tracker-logo/vacation-tracker-128.png), which must remain publicly accessible at that URL. Only replace `Code.gs` if you also need the latest tracking features. Calendar access remains read-only.

For worldwide settings, replace `Code.gs`, save and reload Calendar. This update keeps the existing manifest and permissions. Open **Settings**. Your start date, opening balance, holiday calendar and custom keywords carry over. Existing manual exclusions remain active until you save the new form. Saving replaces all manual exclusions with the selected country's holiday rules for the entire tracking period.

## Holiday calendar and vacation keywords

The sidebar uses English for every country. In **Settings**, start typing a country or territory in **Holiday calendar** and select a suggestion. You can also enter a two-letter code such as `JP`, `IN`, `BR` or `GB`. Clear the field and save for **Weekends only**.

**Vacation keywords** shows the [full default list](config/keywords.json) or your saved custom list. All keywords work with every holiday calendar. For example, `Vacation: Paris`, `Semester: Paris` and `[Ferie] Paris` all count by default.

Separate keywords with commas, semicolons or new lines. Adding `PTO` lets you use `PTO: Paris` or `[PTO] Paris`. Saving a custom list replaces the defaults. Clear the field and save to restore the full list. Existing custom lists carry over when you upgrade.

## Start date, monthly vacation days and holidays

- **Start date** uses a calendar picker. A future date keeps today's balance at zero and shows the start year's bookings and year-end forecast. The opening balance takes effect on the selected date.
- **Vacation days earned per month** defaults to 2. Enter zero or a positive number with up to six decimal places. Both `2.5` and `2,5` work. The rate applies retroactively from the tracking start date and to projections.
- **Holiday calendar** offers 250 country and territory codes. One calendar applies across the full tracking period, regardless of each trip's location. Weekends remain Saturday and Sunday. Regional holidays and workplace-specific days off can differ.
- The [Nager.Holidays API](https://nagerholidays.com/api) supplies nationwide public holidays for [205 locations](config/nager.json). Only the country code and year for years containing vacation are sent. Holiday dates are cached for up to six hours. The [service terms](https://nagerholidays.com/legal/termsofservice) cover private use and require sponsorship for commercial use.
- For the other 45 codes the add-on includes a snapshot from [Python Holidays](https://holidays.readthedocs.io/en/latest/) under its [MIT license](config/holidays-LICENSE.txt). Dates span 2000–2040 where available. For example, Sri Lanka currently has dates up to 2027. Future holidays, particularly lunar dates, can change. Bouvet Island, Heard Island and McDonald Islands, and British Indian Ocean Territory have no listed dates and are marked **Weekends only**.
- A failed lookup or missing calendar year hides the balance to prevent silently charging a holiday. Retry a temporary failure or check your settings and calendar coverage.

## What counts

Create an all-day event on your primary calendar. Use `Vacation`, `Vacation: Paris`, `Annual leave - Paris` or `[Holiday] Paris`. Matching ignores case and repeated whitespace. A keyword must stand alone, precede a colon or dash, or appear in brackets at the start. `Vacation planning` does not count. Click a trip in the sidebar to open its Calendar entry.

The add-on reads the relevant event fields for the tracking window in pages and checks titles inside Apps Script. It discards unrelated events. No calendar data or custom keywords go to a translation service.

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

Edit the files in [src](src/) and [config](config/). The generated `Code.gs` and `Setup.html` are overwritten on each build. Use Node.js with no package installation.

```sh
node build.cjs
node --test vacation.test.cjs
```

The English interface labels live in [config/messages.json](config/messages.json). Default vacation titles are defined in [config/keywords.json](config/keywords.json).

Normal builds run offline. To refresh the data snapshots, run `node update-catalogs.cjs` to read the public country list, then run `python update-holidays.py` with the Python package `holidays==0.111` installed. Review the coverage report, any changes to the provider lists and the corresponding tests before rebuilding. No Python installation is needed for users.

Run the build and tests after editing the sources, then copy the generated `Code.gs` into Apps Script. The country catalog and offline holidays are included in the script.

For a live check after [personal installation](https://developers.google.com/workspace/add-ons/how-tos/testing-workspace-addons), add an all-day Vacation event on an unbooked weekday within the reporting window. Choose a day that isn't a holiday. Refresh and verify that the paid and unpaid amounts add up to one day. Move it to an unbooked weekday public holiday and verify that the day is skipped. Delete the test event and refresh.
