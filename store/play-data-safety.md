# Play Console answer sheet

Answers for the Console-only forms, kept in-repo so they stay consistent with the
privacy policy (`/privacy`). Update this file and the policy together.

## Data Safety form

**Does your app collect or share any of the required user data types?** Yes (when signed in; local-only mode sends only crash reports and diagnostics to Sentry).

**Is all of the user data collected by your app encrypted in transit?** Yes.

**Do you provide a way for users to request that their data is deleted?** Yes —
in-app (Settings → Delete account) and https://bissbilanz.orellbuehler.ch/account-deletion

| Data type                                   | Collected | Shared | Optional         | Purpose                                                                                                               |
| ------------------------------------------- | --------- | ------ | ---------------- | --------------------------------------------------------------------------------------------------------------------- |
| Personal info → Name                        | Yes       | No     | Yes (local mode) | Account management                                                                                                    |
| Personal info → Email address               | Yes       | No     | Yes (local mode) | Account management                                                                                                    |
| Personal info → User IDs                    | Yes       | No     | Yes (local mode) | Account management (identifier from the sign-in provider)                                                             |
| Health & fitness → Health info              | Yes       | No     | Yes (local mode) | App functionality (food/water/weight/sleep logs)                                                                      |
| Health & fitness → Fitness info             | Yes       | No     | Yes              | App functionality (activity calories of a day, typed in, from workouts or all of them; logged workouts and exercises) |
| Photos & videos → Photos                    | Yes       | No     | Yes              | App functionality (food/recipe photos, AI estimation)                                                                 |
| App activity → Other user-generated content | Yes       | No     | Yes (local mode) | App functionality (foods, recipes, notes)                                                                             |
| App info & performance → Crash logs         | Yes       | No     | No               | Analytics (Sentry crash reporting); linked to the account via a persistent internal user ID                           |
| App info & performance → Diagnostics        | Yes       | No     | No               | Analytics (Sentry); crash events include an on-device screenshot and view hierarchy of the screen in use              |

Everything else (location, contacts, device or advertising identifiers, financial info, browsing, …):
**not collected**.

Notes:

- "Shared" is No everywhere — Sentry and Open Food Facts act as service
  providers processing data only to provide their service to Bissbilanz;
  nothing is sold or shared for advertising. Sentry does receive a persistent
  internal user ID (to correlate crash reports for the same account, not the
  user's name or email) plus, in the Android app, an on-device screenshot and
  view hierarchy attached to each crash event — not "no personal data",
  but not shared onward or used for advertising either.
- Umami analytics runs only on the web app, not in the Android app — it does
  not belong on this form.
- Sign-in providers: Infomaniak, Google and Apple. Only the provider the user
  picks is involved, and none of them receives app data — so they are not
  "sharing" either.
- Health Connect: values the user imports become normal entries and are covered
  by the Health & fitness rows; nothing read from Health Connect is shared or
  sent to Sentry. Of exercise sessions and active calories (read only) only a
  daily total is kept: the calories burned in workouts or, if the user chooses
  so, all active calories of the day.
- AI meal-photo estimation: if the user connects an AI assistant over MCP, that
  assistant can read a queued task's photo directly, using a token the user
  explicitly grants and can revoke at any time — a deliberate, user-directed
  connection, not a third-party sale or ad-related share.
- Claude on the Bissbilanz server (only for accounts the admin enabled): queued
  meals the user routes to Claude, and everything in the in-app assistant chat
  (the user's messages and photos, the conversation so far, and whatever diary
  data the assistant looks up to answer — potentially any of the user's data:
  food entries, foods, recipes, goals, weight, sleep, supplements, day notes)
  are sent to the AI provider set for the account, which processes them as a
  service provider to provide the feature: Anthropic for Claude, under its
  commercial terms (no training, no onward sharing), or OpenRouter, which
  passes each request to a provider of the chosen model and is told to use only
  providers that do not collect the data (`data_collection: 'deny'`) — so
  "Shared" stays No. These are covered by the Health info, Photos and
  Other user-generated content rows above; the chat itself is stored on the
  server until the user deletes it and is part of the export.
- Data deletion: account deletion removes all server data immediately. A photo
  from a completed or dismissed AI task is otherwise auto-deleted within 30
  days even without account deletion. Assistant chats stay until the user
  deletes them or the account.

## Content rating questionnaire (IARC)

Category: Utility / Productivity. All content questions **No** (no violence,
sexuality, language, controlled substances, gambling). Interactivity: no user
interaction features (no chat, no UGC visible to others), does not share
location. Expected rating: Everyone / PEGI 3.

Note: the app is a self-improvement/food-diary tool; if the questionnaire asks
whether the app provides medical or health advice — answer No (it records
user-entered data, gives no advice). The in-app assistant chat is a conversation
with an AI about the user's own diary, not user-to-user interaction; its system
prompt keeps it to general nutrition information and points to professionals for
medical questions. Re-check this answer before the chat ships in the Android app.

## App content declarations

- **Privacy policy URL:** https://bissbilanz.orellbuehler.ch/privacy
- **App access:** credentials required for sync mode. Provide the demo account
  from `store/review-notes.md`, and point out local-only mode works without
  sign-in.
- **Ads:** No ads.
- **Data safety:** see above.
- **Health apps declaration:** applies — the Android app integrates Health
  Connect (read and write weight and sleep, write nutrition and hydration, read exercise
  and active calories burned, read in the background). The app still makes no
  health claims. Features ticked in step 1: Activity and fitness, Nutrition and
  weight management, Sleep management. Approved on 2026-08-29; on
  2027-01-02 the form listed weight, sleep, nutrition, exercise and active
  calories burned. Hydration and reading
  in the background appear once a bundle with them is uploaded and have to be
  declared then (see `store/RELEASE.md`):
  - `WRITE_HYDRATION`: "Users can log how much they drink with a water counter.
    If they switch on 'Water counter' in the Health Connect settings, the app
    writes the day's total to Health Connect, so their other health apps show it.
    The app does not read hydration."
  - `READ_HEALTH_DATA_IN_BACKGROUND`: "Users can import weight, sleep and active
    calories from Health Connect into their diary. If they also switch on 'Import
    in the background', the app reads new values of the types they chose about
    once an hour, so the diary, the home screen widgets and the watch are up to
    date without opening the app. It is off by default."
- **Target audience:** 18+ (or 13+; do NOT include under-13 — avoids Families
  policy requirements).
- **News app:** No. **COVID-19 app:** No. **Government app:** No.
