# VacaTally Marketplace submission

Use the existing project **887656570471** throughout. The website is hosted separately. The following fields are for the English [Store Listing](https://console.cloud.google.com/apis/api/appsmarket-component.googleapis.com/googleapps_sdk_publish?project=887656570471). Check any other published languages for the same links and trademark attribution.

## Application name

```text
VacaTally - Vacation Days Tracker
```

## Short description

```text
Track time off in Google Calendar™. See how many vacation days you have left, which trips are paid and when unused days expire.
```

## Detailed description

```text
VacaTally is a vacation tracker for Google Calendar™. Open the umbrella in the side panel to see your balance today, the days you still have available to book and a paid and unpaid breakdown for each trip.

Choose your starting balance, working days and monthly or annual allowance. Set your vacation year, carryover rules and expiry dates. If your allowance changes, add a policy with an effective date to keep earlier calculations under the rules that applied then.

Create an all-day event such as “Vacation: Paris” on a selected calendar and refresh the sidebar. You can customize the keywords, include shared calendars and track overlapping trips without counting the same day twice.

VacaTally reads your calendar list and checks events on the calendars you select. Only your primary calendar is selected by default. The add-on saves your settings and policy history. It cannot change events and does not store copies of them between calculations.

If you select a holiday calendar, VacaTally sends a country or territory code and year to Nager.Holidays to look up national public holidays. It sends no calendar entries or account identifiers to that service.

Balances are estimates. Check your employer’s records before booking time off.

Google Calendar™ is a trademark of Google LLC.
```

## Public links

| Field | URL | Where to enter it |
| --- | --- | --- |
| Homepage | https://vacation.iohn.se/ | OAuth Branding |
| Privacy policy | https://vacation.iohn.se/privacy/ | Store Listing and OAuth Branding |
| Terms of service | https://vacation.iohn.se/terms/ | Store Listing and OAuth Branding |
| Support | https://vacation.iohn.se/support/ | Store Listing |
| Setup | https://vacation.iohn.se/setup/ | Store Listing |

## Icons and deployment

For **Application card banner**, upload the [220 × 140 px PNG](assets/vacatally-card-220x140.png). The [editable SVG](assets/vacatally-card.svg) uses the umbrella from the adjacent `vacation-tracker-logo` folder.

1. In **Store Listing → Graphic assets**, upload the transparent [32 × 32](assets/vacation-tracker-logo/vacation-tracker-32.png) and [128 × 128](assets/vacation-tracker-logo/vacation-tracker-128.png) PNGs. The [48 × 48](assets/vacation-tracker-logo/vacation-tracker-48.png) and [96 × 96](assets/vacation-tracker-logo/vacation-tracker-96.png) sizes apply if a web app is also configured. Save the draft.
2. Copy the uploaded umbrella’s image address. Open it signed out and check the artwork. The [Calendar add-on review criteria](https://developers.google.com/workspace/marketplace/about-app-review) require an address starting with `https://lh3.googleusercontent.com/`. The website logo is for development only.
3. Set `addOns.common.logoUrl` in [appsscript.json](appsscript.json) to that address. Run `node build.cjs --marketplace` and `node --test` from this folder. The release check rejects a website or GitHub address.
4. In the existing Apps Script project linked to **887656570471**, replace [Code.gs](Code.gs) and [appsscript.json](appsscript.json). Test the umbrella, setup and support menus, permissions and refresh. Under **Deploy → Manage deployments**, edit the active Marketplace deployment, select **New version** and deploy. [Keep the current deployment ID](https://developers.google.com/workspace/add-ons/how-tos/update-published-add-on).

## Consent screen and verification

1. In [Branding](https://console.cloud.google.com/auth/branding?project=887656570471), use the application name above, the same 128 px PNG and the three OAuth links. Check the user support email and developer contact email. Verify ownership of the authorized domain `iohn.se` if prompted.
2. In [Data Access](https://console.cloud.google.com/auth/scopes?project=887656570471) and [Marketplace SDK → App Configuration](https://console.cloud.google.com/apis/api/appsmarket-component.googleapis.com/googleapps_sdk?project=887656570471), match the four scopes below. Check that the Workspace add-on integration uses the deployment ID from step 4.
3. In [Audience](https://console.cloud.google.com/auth/audience?project=887656570471), change **Internal** to **External**. If the status is **Testing**, choose **Publish app** and confirm **In production**. This changes who can authorize the app. It does not submit the listing.
4. Complete any required OAuth verification in the [Verification Center](https://console.cloud.google.com/auth/verification?project=887656570471). If a demonstration is requested, show consent, the calendar picker, an all-day sample vacation and a refresh with public holidays enabled. Use test data.
5. Test authorization with an account outside the organization that has access to the draft. Check all public links signed out. Once verification and testing are complete, return to **Store Listing** and submit for review.

### OAuth scopes and purpose

| Scope | Why VacaTally needs it |
| --- | --- |
| `https://www.googleapis.com/auth/calendar.addons.execute` | Run VacaTally in the Google Calendar™ side panel. |
| `https://www.googleapis.com/auth/calendar.calendarlist.readonly` | List readable calendars for selection and get the primary calendar’s time zone. |
| `https://www.googleapis.com/auth/calendar.events.readonly` | Find matching all-day events on selected calendars, including shared calendars, and avoid counting duplicate invitations. Access limited to owned calendars would exclude shared calendars. |
| `https://www.googleapis.com/auth/script.external_request` | Retrieve national public holidays from Nager.Holidays using only country or territory code and year when enabled. |

[Branding guidelines](https://developers.google.com/workspace/marketplace/terms/branding) · [Store listing fields](https://developers.google.com/workspace/marketplace/create-listing) · [OAuth audience](https://support.google.com/cloud/answer/15549945)
