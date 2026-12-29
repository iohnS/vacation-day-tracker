# VacaTally – Vacation Days Tracker

Open [Setup.html](Setup.html) in a browser for a working example and installation steps. The only files needed in Google Apps Script are [Code.gs](Code.gs) and [appsscript.json](appsscript.json). Use a new project with the default Google Cloud project. The manifest enables [Calendar API v3](https://developers.google.com/apps-script/guides/services/advanced). If you use a custom Cloud project, enable that API there as well.

## Updating an existing installation

Replace [Code.gs](Code.gs) and [appsscript.json](appsscript.json) in the existing Apps Script project, save and reload Google Calendar. Open **Vacation Days Tracker** and approve the new read-only permissions. The [umbrella icon](assets/vacation-tracker-logo/vacation-tracker-128.png) must remain publicly accessible at the manifest's logo URL.

This version requests [read-only access to the calendar list and events](https://developers.google.com/workspace/calendar/api/auth) so you can select shared and subscribed calendars. It replaces `calendar.events.owned.readonly` with `calendar.events.readonly` and `calendar.calendarlist.readonly`. For a Marketplace release, update the OAuth scopes in Google Auth Platform and the Marketplace SDK to match the manifest.

Existing settings become the initial policy. Old manually skipped dates remain active until you save the initial settings.

For publishing, use **VacaTally – Vacation Days Tracker** as the application name in both the [Workspace Marketplace listing](https://developers.google.com/workspace/marketplace/create-listing) and the Google Auth Platform consent screen. Those names are managed separately from the local files.

After deploying the VacaTally site from the Dashboard project, use these Marketplace support links.

| Listing field | URL |
| --- | --- |
| Setup URL | https://vacation.iohn.se/setup/ |
| Support URL | https://vacation.iohn.se/support/ |

## Calendars to track

Only **Primary calendar** is checked by default, including for existing installations. In **Settings → Calendars to track**, check any combination of calendars and select **Save**. To track a dedicated vacation calendar by itself, check it and uncheck the primary calendar. Keep at least one selected.

- You can choose calendars you own and shared or subscribed calendars where you have permission to read event details. Free/busy access is insufficient. A private event with a hidden title cannot match a keyword.
- The selection applies across your entire history. Changing it recalculates past and future trips. The primary calendar still supplies the time zone for today, even when its events are excluded.
- VacaTally stores your calendar selection in your user settings. It reads events only from selected calendars. Copies of the same invitation count once, recurring occurrences remain separate and overlapping trips share each vacation day.
- If a selected calendar becomes inaccessible, restore access or uncheck it in **Settings**. The sidebar hides incomplete balances.

## Policy history

Open **Settings → Policy history & changes**, choose an effective date and select **Add change**. The editor copies the rules in effect on that date. Adjust them, save and select **Done**. Each policy lasts until the next saved policy. You can schedule future changes and enter past ones.

For example, to raise your rate from 2 to 2.5 days in July, add a change dated July 1. June still pays 2 days on July 1. July pays 2.5 days on August 1. With no other changes, the full calendar year earns 27 days. Try this in the [offline preview](Setup.html).

Use **Edit** to correct a policy. **Remove** restores the preceding policy for that interval after confirmation. The initial policy is edited in **Settings**. Corrections can recalculate earlier trips. Later policies are independent copies. Review any later entries if a correction should apply to them too.

| Setting | When it can change |
| --- | --- |
| Workdays, holiday calendar, borrowing | Any date. A trip can span several policies. |
| Monthly rate | First of the month or vacation year. The rate at month-end determines that month's earnings. |
| Annual allowance, monthly vs annual, vacation year start, carryover and expiry | On the existing vacation year's reset date. Changing the reset can create a short period ending just before the new reset. |
| Start date, opening balance, vacation keywords | Global. Start and opening belong to the initial policy. Keywords match events across the whole history. |

To move a policy, select **Edit**, choose a new **Effective from** date and save. The initial policy follows the **Start date** in **Settings**. Dates must be unique. Saving validates the entire sequence, including later changes. A failed validation leaves saved settings intact.

## Holiday calendar and vacation keywords

The sidebar uses English for every country. In **Settings**, start typing a country or territory in **Holiday calendar** and select a suggestion. You can also enter a two-letter code such as `JP`, `SE`, `BR` or `GB`. Clear the field to skip public holidays and count only your selected working days.

**Vacation keywords** shows the [full default list](config/keywords.json) or your saved custom list. All keywords work with every holiday calendar. For example, `Vacation: Paris`, `Semester: Paris` and `[Ferie] Paris` all count by default.

Separate keywords with commas, semicolons or new lines. Adding `PTO` lets you use `PTO: Paris` or `[PTO] Paris`. Saving a custom list replaces the defaults. Clear the field and save to restore the full list. Existing custom lists carry over when you upgrade.

## Allowances and working days

Choose **How days are earned** to show either the monthly rate and borrowing option or the annual grant. Both plans use the vacation year start date.

- **Start date** uses a calendar picker. A future date keeps today's balance at zero and shows the start year's bookings and year-end forecast. The opening balance takes effect on the selected date.
- **Vacation days earned per month** defaults to 2. Enter zero or a positive number with up to six decimal places. Both `2.5` and `2,5` work. A partial starting month earns the full amount. Days become available on the first of the following month.
- **Annual allowance up front** grants the full amount on the first tracking date and each vacation year reset, even in a short period. Enter the opening balance before this grant. If your first allowance is smaller, enter that amount as the initial annual allowance and schedule the normal amount at the next reset.
- **Vacation year starts** takes a recurring `MM-DD` date, default `01-01`. For example, `04-01` runs April 1 through March 31. Recurring dates must exist every year. A mid-month reset assigns the entire month's grant to the period containing the last day of the month.
- **Working days** defaults to Monday through Friday. Select any nonempty combination of weekdays.
- **Holiday calendar** lists only countries and territories in the [Nager.Holidays catalog](config/nager.json). Each vacation date uses its policy's country regardless of trip location. A public holiday only skips a date if it is a working day. Regional holidays and workplace-specific days off can differ.
- The [Nager.Holidays API](https://nagerholidays.com/api) supplies nationwide public holidays for all supported locations. Only the country code and year for years containing vacation are sent. Holiday dates are cached for up to six hours. The [service terms](https://nagerholidays.com/legal/termsofservice) cover private use and require sponsorship for commercial use.
- If a saved country is unavailable, the sidebar lists the affected policies. Edit each one and choose a supported calendar or clear the field to use only your work schedule. Your selections stay unchanged until you save.
- A failed lookup or missing calendar year hides the balance to prevent silently charging a holiday. Retry a temporary failure or check your settings and calendar coverage.

## What counts

Create an all-day event on a selected calendar. Use `Vacation`, `Vacation: Paris`, `Annual leave - Paris` or `[Holiday] Paris`. Matching ignores case and repeated whitespace. A keyword must stand alone, precede a colon or dash, or appear in brackets at the start. `Vacation planning` does not count. Click a trip in the sidebar to open its Calendar entry.

The add-on reads the relevant event fields for the tracking window in pages and checks titles inside Apps Script. It discards unrelated events. No calendar data or custom keywords go to a translation service.

The tracker counts your selected working days and excludes applicable public holidays. It skips timed events, declined invitations and cancellations. Recurring events count per occurrence. When trips overlap, the earliest trip gets the shared date. Events spanning a boundary show their original dates with only the qualifying days charged.

## Paid and unpaid vacation

Each trip shows the number of paid and unpaid days in the sidebar. Unpaid time appears in red. These are estimates based on your settings. Calendar events stay unchanged.

The tracker processes each eligible day in date order. It uses opening days or carryover plus vacation days available by that date, less paid leave already taken or booked for earlier dates. An event spanning the first of a month can use the previous month's earnings from that date onward. The tracker allows fractional days. By default, once the balance runs out, remaining time is unpaid and leaves later earnings untouched.

**Borrow future days** lets a trip use the remaining scheduled earnings in that vacation year. Borrowed days are included in paid days and identified separately on the trip. The balance can go negative until earnings catch up. Extra time beyond that limit is unpaid. Changing a future rate can affect coverage for earlier trips that borrowed against that year's total.

For example, with borrowing off, a January 1 start, zero opening days and 2.5 days earned each month, all ten weekdays of a January trip are unpaid. On February 1 you have 2.5 days available. Moving or canceling earlier events recalculates how many paid days are available for later trips.

## Carryover and expiry

The default policy carries unused October–December earnings into the next calendar year. Opening days and January–September earnings expire on December 31. At two days per month over a full year with no opening balance, you earn 24 days. Taking 15 paid days leaves three to use by December 31 and six to carry over.

Choose a transfer rule to see its settings. **No carryover** hides all extra fields. **All unused days** shows only the expiry field. Each other rule shows its own input and the expiry field.

- **Selected earning months** takes a comma-separated list such as `10, 11, 12`. Eligible earnings are used after other available days. An annual grant belongs to its grant month. Opening days have no earning month.
- **All unused days**, **No carryover**, **Up to a fixed limit** and **Percentage of unused days** apply to unspent days from this period, including the initial opening adjustment.

Under **Last day to use transferred days**, select **End of next vacation year**, **No expiry** or **Custom date**. Only **Custom date** asks for a month and day. For example, `03-31` means the first March 31 after the transfer. Days are usable through that date.

Transferred days keep the original deadline under the granting policy. They cannot transfer again to get a new deadline. Transfers expiring this period are spent first, then current earnings, then longer-lived transfers. A remaining negative adjustment rolls forward.

The last month's grant counts in the closing forecast even if released the next day. Carryover rules apply to it. For example, with no borrowing or carryover, December's grant expires before it can be used. The sidebar separates this loss from days you can still book.

## Reading the sidebar

| Figure | Meaning |
| --- | --- |
| Balance today | Opening balance + days released − paid days used − expired transfers |
| Left to book | Today's balance plus any permitted advance, less paid bookings in this period, with a minimum of zero. Each trip's estimate uses its actual dates. |
| Starting days | Previous carryover or shortfall. The first period uses the opening amount entered. |
| Total earned | All grants belonging to the displayed period, excluding starting days. |
| Use by | Remaining days at risk after planned leave. Multiple deadlines can appear. |
| Expires before release | Part of the final monthly payment lost at reset without a chance to spend it. |

The primary calendar's time zone determines today. Events are shown through the following vacation period. Click **Refresh** after editing Calendar or when a new month begins. Only settings and policy history are saved in user properties. Calendar changes and corrections recalculate totals from scratch. No scheduled job runs.

## Development

Edit the files in [src](src/) and [config](config/). The generated `Code.gs` and `Setup.html` are overwritten on each build. Use Node.js with no package installation.

```sh
node build.cjs
node --test
```

[src/policies.js](src/policies.js) resolves dated policies, periods and grants. [src/calculations.js](src/calculations.js) allocates leave in date order and closes each period. Both files run in the sidebar and the offline example. The settings parser validates the timeline before saving it in one user property. If the history grows too large to save, the previous copy remains intact.

Shared English labels live in [config/messages.json](config/messages.json). Default vacation titles are defined in [config/keywords.json](config/keywords.json).

Normal builds run offline. To refresh the country list from Nager.Holidays, run `node update-catalogs.cjs` and review changes to `config/nager.json` before rebuilding.

Run the build and tests after editing the sources, then copy the generated `Code.gs` into Apps Script. The script includes the country list and retrieves holiday dates from Nager.Holidays at runtime.

For a live check after [personal installation](https://developers.google.com/workspace/add-ons/how-tos/testing-workspace-addons), add an all-day Vacation event on an unbooked weekday within the reporting window. Choose a day that isn't a holiday. Refresh and verify that the paid and unpaid amounts add up to one day. Move it to an unbooked weekday public holiday and verify that the day is skipped. Delete the test event and refresh.
