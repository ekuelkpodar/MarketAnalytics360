-- Access control. Written for Supabase, and safe on plain Postgres.
--
-- Supabase exposes the public schema through its Data API to anyone holding the publishable
-- key. Row level security with no policy denies that access by default. The web app and the
-- pipeline connect as the table owner, which is not subject to these policies.

alter table sources                 enable row level security;
alter table datasets                enable row level security;
alter table ingestion_runs          enable row level security;
alter table raw_records             enable row level security;
alter table naics_codes             enable row level security;
alter table industry_naics          enable row level security;
alter table industry_mapping_notes  enable row level security;
alter table series                  enable row level security;
alter table observations            enable row level security;
alter table audit_log               enable row level security;
alter table schema_migrations       enable row level security;

-- Views otherwise run with their owner's rights and would bypass the policies above.
alter view latest_observations set (security_invoker = true);
alter view dataset_freshness   set (security_invoker = true);

-- User profiles and roles. Only created where Supabase Auth exists.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users') then
    create table public.profiles (
      id          uuid primary key references auth.users (id) on delete cascade,
      role        text not null default 'viewer' check (role in ('viewer', 'analyst', 'admin')),
      created_at  timestamptz not null default now()
    );
    alter table public.profiles enable row level security;

    -- A signed-in user can read their own profile. Nobody can change a role through the API.
    create policy "Users read their own profile" on public.profiles
      for select to authenticated using ((select auth.uid()) = id);

    create function public.handle_new_user() returns trigger
      language plpgsql security definer set search_path = ''
    as $f$
    begin
      insert into public.profiles (id) values (new.id);
      return new;
    end
    $f$;

    create trigger on_auth_user_created
      after insert on auth.users for each row execute function public.handle_new_user();

    -- Users who signed up before this migration.
    insert into public.profiles (id) select id from auth.users on conflict do nothing;
  end if;
end
$$;
