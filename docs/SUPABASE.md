# Running on Supabase

Supabase provides the Postgres database and sign-in. The code has been tested against plain
Postgres 16 and a stand-in for Supabase's auth service, **not against a real Supabase
project**, so treat the first setup as a test run and report anything that differs.

## 1. Create the project

Create a project in the Supabase dashboard. From its **Connect** panel and API settings you need:

| Value | Used for |
|---|---|
| Project URL | `NEXT_PUBLIC_SUPABASE_URL` |
| Publishable (anon) key | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
| Session-mode connection string (port 5432) | `DATABASE_URL` for the pipeline and migrations |
| Transaction-mode connection string (port 6543) | `DATABASE_URL` for the web app when it runs on serverless hosting |

The pipeline must use session mode: it relies on temporary tables and `COPY`, which the
transaction pooler does not support. A long-running web server can use either string.

Never commit the connection string or paste it into chat. It contains the database password.

## 2. Create the schema and load data

```bash
cd pipeline
export DATABASE_URL='postgresql://...:5432/postgres?sslmode=require'
uv run m360 setup
uv run m360 ingest qcew --start 2022Q1
uv run m360 status
```

`setup` applies `db/migrations/`. On Supabase the second migration also creates a `profiles`
table with a role for every user (`viewer` by default) and a trigger that adds a profile at sign-up.

## 3. Configure sign-in

In **Authentication > URL Configuration** set the Site URL to the deployed address and add
`<address>/auth/callback` to the redirect URLs (add `http://localhost:3000/auth/callback` for
local work). Email and password sign-in with email confirmation is what the app uses.

## 4. Configure the web app

Set these where the app runs (`.env.local` locally):

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
DATABASE_URL=...
DATABASE_CA_CERT=...        # optional, see below
OPENROUTER_API_KEY=...
OPENROUTER_MODEL=...
```

The two `NEXT_PUBLIC_` values are read at build time, so rebuild after changing them.

With Supabase configured, the demo session is replaced by real accounts, and the AI route
only answers signed-in users. Each AI request is written to `audit_log` with the user id and
the request size (not the text).

**Encrypted database connection from the web app.** Supabase signs its database certificates
with its own certificate authority. Download that certificate from the database settings and
put its PEM text in `DATABASE_CA_CERT`; the app then verifies the server. Without it the
connection follows whatever `sslmode` the connection string carries.

## 5. Roles

Roles are `viewer`, `analyst` and `admin`. Nothing in the app is restricted by role yet; the
table exists so that restrictions can be added without a data migration. Users cannot change
their own role. To promote someone, run in the SQL editor:

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'person@example.com');
```

## How data is protected

Supabase exposes the `public` schema through its Data API to anyone who has the publishable
key, and that key ships to every browser. Row level security is therefore enabled on every
table, with no policy except "a signed-in user can read their own profile". The result is that
the Data API can read and write nothing else. The web app and the pipeline connect directly as
the database owner, which is not subject to those policies, and the app decides what to show.

`pipeline/tests/test_supabase_access.py` checks this with stand-ins for Supabase's roles.
