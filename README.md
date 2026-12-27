# Vacation days

Open [Setup.html](Setup.html) in a browser for a working example and installation steps. The only files needed in Google Apps Script are [Code.gs](Code.gs) and [appsscript.json](appsscript.json). Use a new project with the default Google Cloud project. The manifest enables [Calendar API v3](https://developers.google.com/apps-script/guides/services/advanced). If you use a custom Cloud project, enable that API there as well.

## Updating an existing installation

Replace **both** `Code.gs` and `appsscript.json` in your existing Apps Script project. The manifest allows the new holiday API link. Save, reload Google Calendar and reopen the add-on. Calendar access remains read-only.

Open **Settings**. Your start date and opening balance carry over. Existing manual exclusions remain active until you save the new form. Saving replaces all manual exclusions with the selected country's holiday rules for the entire tracking period.

## Start date, monthly vacation days and holidays

- **Start date** uses a calendar picker. A future date keeps today's balance at zero and shows the start year's bookings and year-end forecast. The opening balance takes effect on the selected date.
- **Vacation days earned per month** defaults to 2. Enter zero or a positive number with up to six decimal places. Both `2.5` and `2,5` work. The rate applies retroactively from the tracking start date and to projections.
- **Work country or region** offers Denmark, the Faroe Islands, Finland, Greenland, Iceland, Norway, Sweden and Åland. Select **Weekends only** to count all weekdays. If your old location is no longer listed, choose a new option and save. This applies across all years regardless of each trip's location.
- The [Nager.Holidays API](https://nagerholidays.com/api) supplies nationwide holidays classified as public. Regional holidays and workplace-specific days off can differ. The app sends only the country code and year for years containing vacation. Holiday dates are cached for up to six hours. If lookup fails, press **Retry**. The app hides the balance until all required years load.
- The [service terms](https://nagerholidays.com/legal/termsofservice) cover private use and require sponsorship for commercial use.

## What counts

Create an all-day event on your primary calendar. Use `Vacation`, `Vacation: Paris`, `Vacation - Paris` or `[Vacation] Paris`. Matching ignores case. For each matching trip the sidebar shows the title, dates, optional location and weekday deductions. Click a trip to open its Calendar entry.

The tracker counts Monday through Friday and excludes applicable public holidays. It skips timed events, declined invitations and cancellations. Recurring events count per occurrence. When trips overlap, the earliest trip gets the shared date. Events spanning a boundary show their original dates with only the qualifying days charged.

## How the balance works

Enter your opening balance before any vacation days are earned or used on the start date. You earn vacation days on each first of the month on or after that date. The primary calendar’s time zone determines today.

The tracker uses the opening balance and January–September vacation days first. Any of these days left after December 31 expire. Only unused vacation days earned in October–December of that year carry into the next year. Carried days expire at the end of that next year. A deficit remains owed. Trips spanning New Year are split by the actual dates taken.

For example, at two days per month over a full year with no opening balance, you earn 24 days. Taking 15 leaves three to use by December 31 and six to carry over. Taking 20 leaves four to carry over.

| Sidebar figure | Calculation |
| --- | --- |
| Balance today | Opening balance + vacation days earned − used days − expired days |
| Left to book | Balance today less remaining bookings this calendar year |
| Carried from the previous year | Days brought into this year at January 1, before any use this year. In the first tracking year, **Starting days included** shows the amount you entered because earlier earnings are unknown. |
| Before expiry | Opening days plus all vacation days earned through December 31, less used and booked days for the year. In later years the opening amount is the previous year's carryover or shortfall. |
| Use by 31 Dec | Days projected to expire after this year's bookings and earnings. The deadline and amount appear in red when days are at risk. |
| Projected carryover | Unused October–December vacation days expected to transfer on January 1. Any shortfall appears separately. |

The summary shows earned, used and booked days for the displayed year. The event list still includes upcoming trips through the following December. Open **Settings** to review your start date, opening balance, monthly rate and holiday calendar.

Negative values show a shortfall. No time-based job runs. Click **Refresh** after editing Calendar or when a new month begins. Only settings are stored. Rebuilding the totals from events means editing or deleting old events also changes the balance.

## Development

Run `node --test vacation.test.cjs` to test calculations and simulated Apps Script interactions. Run `node build-guide.cjs` after changing either source file to refresh the embedded copies in Setup.html. No package installation is needed.

For a live check after [personal installation](https://developers.google.com/workspace/add-ons/how-tos/testing-workspace-addons), note **Left to book**, then add a single all-day Vacation event on an unbooked future weekday within the reporting window. Choose a day that isn't a holiday. Refresh and verify a one-day reduction. Move it to an unbooked weekday public holiday and verify that the total returns to the original amount. Delete the test event and refresh.
