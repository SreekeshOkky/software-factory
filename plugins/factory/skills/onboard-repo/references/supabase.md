# Supabase backend

For repos using Supabase (`supabase/migrations/`, `@supabase/*` or `supabase-py`).
The factory runs a real local stack from `services/supabase.yml`. Combine this
with the app's stack reference (Next, Vite, Python).

## Addresses
| What | Value |
|---|---|
| API URL (auth, REST, storage) | `http://factory-supabase:8000` |
| Postgres | `factory-supabase-db:5432`, database `postgres`, users `postgres` and `supabase_admin` |
| Mail sink | `http://factory-supabase-mail:8025` |
| Secrets | the `x-secrets` block and database password in `services/supabase.yml` |

Not available: Realtime, Edge Functions, image transformation. If the app needs
one, say so and ask.

Differences from a hosted project, which tests here won't catch. List the ones
that matter for this app in the PR:
- The gateway has no API key check. A request without `apikey` is accepted, and
  runs as `anon` unless it has an `Authorization` token. Always send both, as
  the client libraries do.
- Sign-ups are confirmed automatically, so email confirmation isn't exercised.
- Auth's site URL is `http://localhost:4173`. Pass `redirectTo` (or
  `emailRedirectTo`) if the app runs on another port.

## What to add to the repo (e.g. under `tests/supabase/`)
1. **`env`**: the values above as defaults, overridable with `FACTORY_SUPABASE_*`.
   Never read the app's own `.env` or `SUPABASE_*` variables: those may point at
   production. The commands in `factory.yml` get a clean environment, so the
   defaults must work with nothing set.
2. **`reset`**, destructive. Before any write (`seed` too), refuse unless the
   database host is `factory-supabase-db` **and** the API host is
   `factory-supabase`. The one exception: with
   `FACTORY_SUPABASE_ALLOW_RESET=1`, both may be `localhost` or `127.0.0.1` (a
   disposable instance). No other host is ever allowed, including one set through
   the connection string's query (`?host=`) or `PGHOST`/`PGHOSTADDR`.
   - Wait for `/auth/v1/health`, and for `/storage/v1/bucket` called with the
     service key. Give up after 120s, naming the service that didn't answer.
   - The database is shared by every repo and ticket, so remove everything a
     fresh one doesn't have, not only what this repo's current migrations create:
     other schemas, triggers on `auth` and `storage` tables, extensions,
     publications, cron jobs and roles. To know what is Supabase's own, list these
     on a freshly recreated stack (see `services/README.md`) before the first
     migration, and keep that list in the script.
   - As `supabase_admin`: drop schema `public` and recreate it with
     `authorization postgres`; restore its usage grant and the default
     privileges (tables, sequences, functions) to `anon`, `authenticated`,
     `service_role` for roles `postgres` and `supabase_admin`; drop policies in
     schema `storage`; delete `storage.objects` and `storage.buckets` with
     `session_replication_role = replica`; then, back in `origin`, delete
     `auth.users`.
   - As `postgres`: apply `supabase/migrations/*.sql` in name order, one
     transaction per file, naming the file that fails. Fail if there are none.
   - `notify pgrst, 'reload schema'` and wait (again at most 120s) for a table to
     answer over REST.
3. **`seed`**: users through `POST /auth/v1/admin/users` (fixed ids), files
   through the storage API, rows through SQL with fixed ids and dates relative to
   today. Run the app's real promotion or onboarding steps; if the seed needs
   extra inserts to look right, that may be an app bug: report it. Give the users
   fixed test passwords and list them under "Test users" in
   `docs/app-navigation.md`. The factory's Supabase stack counts as local for
   this; a hosted project doesn't.
4. **`start`**: reset, seed, build the web app with the public URL and anon key,
   serve it with its API on the `factory.yml` port. Set every Supabase variable
   the app and its server code read, so a committed `.env*` file can't point them
   at a hosted project.

Add `env` and `reset` to `factory.yml` `protected_paths`, so a ticket can't
weaken the guard. Leave `seed` editable: new features need new data.

## Tests
- Reset and seed once per test run, and once when the e2e server starts. Tests
  must not depend on each other's data.
- Sign in through Supabase Auth to get real tokens.
- Add a row-level security test that calls `/rest/v1/...` with a user's token,
  bypassing the app's own checks.
- An unreachable backend must fail `test`: no skipping, and no falling back to a
  mock. Mocking in the app's stack reference is for unit tests and third parties.

## Self-check
Run `reset` twice in a row, then check that each of these makes `test` fail:
- a broken migration;
- a policy that loosens access;
- no backend (run it in the throwaway container of `SKILL.md` Step 6 without
  `--network`).

Also check that `reset` refuses a host that isn't allowed.

## Locally
The stack publishes no ports. Run the commands in a container on the factory's
network, or set `FACTORY_SUPABASE_*` and `FACTORY_SUPABASE_ALLOW_RESET=1` to use a
disposable `supabase start`. Warn the user that reset wipes it.
