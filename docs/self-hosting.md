# Self-hosting

Bissbilanz runs as one container next to a Postgres database. The web app works
against any server, and the iOS and Android apps can sign in to yours: on their
sign-in screen, tap **Server** and enter its address.

## What you need

- A machine with Docker and a domain name pointing at it.
- A reverse proxy that terminates TLS (Caddy, Traefik, nginx). The apps only talk
  to `https://` servers.
- A way to sign in: accounts with a username and password on your own server
  (`LOCAL_ACCOUNTS_ENABLED=true`, nothing else to register), or OAuth credentials for
  Google, Infomaniak or Apple (web), or both. The server does not start without one.
  Sign in with Apple in the iOS app needs no further credentials, see below.

## Start it

1. Copy [`self-hosting/compose.yml`](self-hosting/compose.yml) and
   [`self-hosting/env.example`](self-hosting/env.example) into a folder, and rename
   the second one to `.env`.
2. Fill in `.env`: `POSTGRES_PASSWORD` (`openssl rand -hex 24`; it goes into a URL,
   so avoid `@`, `/` and `:`), `SESSION_SECRET` (`openssl rand -base64 32`),
   `PUBLIC_APP_URL` (your https address, no trailing slash) and a way to sign in.
   Anyone who can reach the server gets an account unless you limit it (see
   [Who can sign up](#who-can-sign-up)).
3. `docker compose up -d`. Migrations run when the container starts;
   `curl https://<your domain>/api/health` answers `{"status":"ok","version":"…"}`.
4. Point your reverse proxy at `127.0.0.1:3000`. Caddy:

   ```
   food.example.com {
   	reverse_proxy 127.0.0.1:3000
   	request_body {
   		max_size 250MB
   	}
   }
   ```

   Food package imports are up to 200 MB, so allow large request bodies.

## Accounts on your server

`LOCAL_ACCOUNTS_ENABLED=true` puts a username and password form on the sign-in page
and lets people create an account there. No email address is needed and the server
sends none, so there is no "forgot password" link: you reset passwords on the command
line. Without the variable there are no passwords on the server.

Create the accounts you want, then close the form for new ones with
`LOCAL_SIGNUP_ENABLED=false` and `docker compose up -d`. You can still add an account yourself; the
command prints its first password:

```bash
docker compose exec app bun cli/account.js create anna
docker compose exec app bun cli/account.js reset-password anna   # new password, signs out everywhere
docker compose exec app bun cli/account.js disable-2fa anna      # phone and recovery codes lost
```

`disable-2fa` also takes an email address, for an account that signs in with a
provider.

The iOS and Android apps open your server's sign-in page in the browser for passwords
and passkeys, so a password manager works there as usual.

If you turn local accounts off again, nothing is deleted, but people who only have a
password cannot sign in until you turn them back on. Connect a provider to such an
account first (**Settings › Security**).

## Passkeys and two-factor sign-in

Both are always available, for every account, and set up under **Settings › Security**
in the web app:

- A **passkey** signs in with a fingerprint, face or device PIN instead of a password
  or provider. Passkeys belong to the host name of `PUBLIC_APP_URL`: they need https
  and a real host name (not an IP address), and moving the server to another name makes
  the existing ones useless, so people must sign in another way and add new ones.
- **Two-factor sign-in** asks for a code from an authenticator app after the password
  or the provider, also when the apps sign in. A passkey already is a second factor, so
  no code follows it. Ten recovery codes cover a lost phone.

The authenticator keys are stored encrypted with `SESSION_SECRET`. After changing it,
codes from the authenticator app are refused; the recovery codes and
`disable-2fa` still work.

## Sign-in providers

Register both redirect URIs with each provider you use:

| Provider   | Web                                                              | Apps                                               |
| ---------- | ---------------------------------------------------------------- | -------------------------------------------------- |
| Google     | `https://<domain>/api/auth/callback/google`                      | `https://<domain>/api/auth/mobile/callback/google` |
| Infomaniak | `INFOMANIAK_REDIRECT_URI` (`https://<domain>/api/auth/callback`) | `https://<domain>/api/auth/mobile/callback`        |
| Apple      | `https://<domain>/api/auth/callback/apple`                       | `https://<domain>/api/auth/mobile/callback/apple`  |

The apps sign in through your server's own provider credentials: they open your
server's sign-in page in the browser and come back to the app with a one-time code,
so the apps need nothing from you.

**Sign in with Apple in the iOS app** only needs `APPLE_BUNDLE_ID=com.bissbilanz.ios`.
The phone signs in with Apple itself and the server checks Apple's signature for the
official app; no Apple developer account is involved. The app ties each sign-in to
the address it was given, so that a token made for your server is of no use on any other;
`PUBLIC_APP_URL` must therefore be the address people enter in the app (same scheme, host
and port), or the server refuses the sign-in. Sign in with Apple on the web
and on Android needs the full `APPLE_*` set from your own Apple developer account
(the Android app uses the second Apple redirect URI above). `APPLE_BUNDLE_ID` alone
does not count as a way to sign in: the server still needs local accounts or one web
provider.

## Who can sign up

Anyone who can reach your server and sign in with a configured provider, or fill in
the form for a local account, gets an account. For local accounts,
`LOCAL_SIGNUP_ENABLED=false` closes the form (see
[Accounts on your server](#accounts-on-your-server)). For providers, set
`SIGNUP_ALLOWED_EMAILS` to addresses and domains:

```
SIGNUP_ALLOWED_EMAILS=me@example.com,@family.example
```

Only accounts that do not exist yet are checked, and only with an email address the
provider has verified. Existing accounts keep signing in when you add or change the
list. Sign in with Apple's "Hide My Email" gives a relay address
(`…@privaterelay.appleid.com`) that matches neither an address nor your domain, so
people who use it are refused unless you list that relay address. A local account has
no verified address, so with this list set the form for new ones is closed too, unless
`LOCAL_SIGNUP_ENABLED=true` opens it.

## Admin

The admin page (`/admin`) controls the AI features and merges accounts. Make yourself an admin after your
first sign-in, by username or email address:

```bash
docker compose exec app bun cli/admin.js grant me@example.com
```

It also sets which models answer and in which order, for everyone and per user. With both an
Anthropic and an OpenRouter key, put models of both in the list: the next one answers when the one
before it cannot (no credit left, rate limit, provider down). "Longest chat answer" is the number of
output tokens after which an answer of the chat is cut off.

**Two accounts of one person:** somebody who signs in with Apple first and with Google later
has two accounts. Open the one to keep under **Admin › Users**, choose **Merge accounts** and
pick the other one. Its diary, foods, recipes and sign-in methods move over and it is deleted,
which can't be undone, so back up the database first if in doubt. Make sure both belong to the
same person: every sign-in of either then opens the account that stays. An administrator's
account can only be the one that stays.

## Optional features

Everything below stays off until its variables are set; see the repository's
[`.env.example`](../.env.example) for each one.

| Feature                                | Variables                                        |
| -------------------------------------- | ------------------------------------------------ |
| AI tasks and the assistant chat        | `ANTHROPIC_API_KEY` or `OPENROUTER_API_KEY`      |
| Vitamins and minerals from USDA        | `FDC_API_KEY`                                    |
| Reminders in the web app (Web Push)    | `VAPID_*`                                        |
| MCP for Claude, ChatGPT and other apps | `MCP_ENDPOINT_ENABLED=true`                      |
| Error reports                          | `PUBLIC_SENTRY_DSN`, `PUBLIC_SENTRY_ENVIRONMENT` |

The visit counter of the public site is not part of a self-hosted server: its pages load
no analytics script and report nothing to the developer.

Not available on a self-hosted server: **iOS widget push updates** (`APNS_*`). They
need the app publisher's Apple key, so on your server the iOS widgets refresh on their
own schedule and when the app is opened instead of right after a change on another
device.

## Updates

`docker compose pull && docker compose up -d`. The image tag `latest` follows the
releases; pin a version tag (`ghcr.io/orellbuehler/bissbilanz:2.3.0`, the release
number without the `v`) if you prefer to update on your own schedule. Migrations only
add to the schema, so a backup of the database volume before an update is enough to
go back.

The apps check your server's version when you choose it and on start: they need
**v2.3.0 or newer**, and a newer app release may raise that. Keep the server at
least as new as the apps your users run.

## Moving between servers

In the apps, **Settings › Account › Move to another server** downloads your data to
the phone, signs out of the old server (optionally deleting the account there) and
uploads everything to the new one when you sign in. On the web, **Settings › Export
data** on one server and **Import data** on the other moves foods, recipes,
supplements and the diary, but not goals, preferences or photos
([import formats](import.md)).
