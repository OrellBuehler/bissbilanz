# App Store metadata (en-US primary, de-DE localization)

App Store Connect listing copy. The app is public; every new version starts with the texts of the one before, so change them there too.

## Name

Bissbilanz - Calorie Tracker (de: Bissbilanz — Kalorienzähler)

## Subtitle (30 chars max)

- en: `Calories, macros & barcodes`
- de: `Kalorien, Makros & Barcodes`

## Promotional text (170 chars, editable without review)

- en: `Fast calorie and macro tracking: scan barcodes, read nutrition labels with the camera, log in one tap — offline-ready, no ads, no data selling.`
- de: `Schnelles Kalorien- und Makro-Tracking: Barcodes scannen, Nährwerttabellen mit der Kamera erfassen, mit einem Tipp loggen — offlinefähig, ohne Werbung.`

## Description

Full texts, paste-ready (4000 characters at most): `store/metadata/ios/en-US/description.txt` and
`store/metadata/ios/de-DE/description.txt`. They share most lines with the Play texts in
`store/metadata/android/<locale>/full_description.txt`; change both together. The texts for
"What's New" are in `store/metadata/whats-new.md`.

## Keywords (100 chars)

- en: `counter,macro,food,diary,barcode,scanner,protein,diet,nutrition,fasting,weight,meal,kcal,health`
- de: `kalorien,zähler,makro,tracker,ernährung,tagebuch,barcode,scanner,protein,diät,fasten,gewicht`

## URLs

- Support URL: https://bissbilanz.orellbuehler.ch/support
- Marketing URL: https://bissbilanz.orellbuehler.ch
- Privacy Policy URL: https://bissbilanz.orellbuehler.ch/privacy

## Age rating

All questionnaire answers "No" → 4+.

## App Privacy labels (published in App Store Connect 2026-09-25)

**Keep in sync:** these answers are live on the product page. Any change to what the app sends off
the device — a new SDK, new Sentry options, a new synced data type, push tokens, analytics — must be
reflected here AND re-published under App Store Connect → App Privacy (and in the Play Data Safety
form, `store/play-data-safety.md`) before the release that ships it.

Data used to track you: **none**.
Data linked to you:

| Data type                                                         | Purpose           | Notes                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Name                                                              | App Functionality | From the sign-in provider                                                                                                                                                                                                                                                  |
| Email address                                                     | App Functionality | From the sign-in provider; a relay address when Hide My Email is used                                                                                                                                                                                                      |
| User ID                                                           | App Functionality | The account identifier each linked provider uses for the user                                                                                                                                                                                                              |
| Health & Fitness                                                  | App Functionality | Food, weight, sleep and workout logs and daily activity calories; optional Apple Health (weight/sleep import; workouts and active energy read, kept as a daily calorie total; write of weight, sleep and, per nutrient the user opts into, nutrition, and the day's water) |
| Photos (user photos)                                              | App Functionality | Food/recipe photos, AI meal estimation                                                                                                                                                                                                                                     |
| User content                                                      | App Functionality | Foods, recipes, notes                                                                                                                                                                                                                                                      |
| Diagnostics (Crash Data, Performance Data, Other Diagnostic Data) | App Functionality | Sentry. Linked via a persistent internal account identifier (not name or email); crash events also attach an on-device screenshot and view hierarchy of the screen in use, which can show food-log or account content                                                      |

Sign-in providers: Infomaniak, Google and Sign in with Apple. Only the one the user picks is
involved; where the provider supplies a profile picture (Infomaniak, Google), its URL is stored with
the account.

Assistant (accounts the admin enabled): queued meals routed to Claude and the in-app assistant chat
(messages, photos and the diary data the assistant looks up) are sent from the Bissbilanz server to
the AI provider set for the account (Anthropic for Claude, or OpenRouter and the provider of the
chosen model), which processes them as a service provider. That is already covered by the Health &
Fitness, Photos and User content rows; no new data type and no tracking. Details in
`store/play-data-safety.md`.

The app's `PrivacyInfo.xcprivacy` declares the same ten collected data types; change both together.

Data not linked to you: none.

Local-only mode sends nothing to the Bissbilanz server: data stays on device, mirrored to the user's private iCloud database. Crash reports still go to Sentry (unlinked — no user ID is set without an account) and barcode/food searches go directly to Open Food Facts.

## Export compliance

Already handled: `ITSAppUsesNonExemptEncryption: false` in `mobile/iosApp/project.yml` (HTTPS only — exempt).
