"""Runs the migrations against a stand-in for Supabase's auth schema and API roles, to check
the profile trigger and that the API roles cannot read or write anything they should not."""

import os
import uuid

import psycopg
import pytest

from m360 import db, registry

TEST_URL = os.environ.get("TEST_DATABASE_URL", "postgresql://m360:m360@localhost:5432/m360_test")


@pytest.fixture()
def supa():
    with psycopg.connect(TEST_URL) as c:
        c.execute("drop schema public cascade; create schema public; drop schema if exists auth cascade;")
        can_create_roles = c.execute("select rolcreaterole or rolsuper from pg_roles where rolname = current_user").fetchone()[0]
        have = {r[0] for r in c.execute("select rolname from pg_roles where rolname in ('anon', 'authenticated')")}
        if have != {"anon", "authenticated"}:
            if not can_create_roles:
                c.rollback()
                pytest.skip("needs the anon and authenticated roles (or permission to create them)")
            for role in {"anon", "authenticated"} - have:
                c.execute(f"create role {role} nologin")
        # Lets this session switch into the API roles, as Supabase's own connection can.
        c.execute("grant anon, authenticated to current_user")
        c.execute(
            """create schema auth;
               create table auth.users (id uuid primary key, email text);
               create function auth.uid() returns uuid language sql stable
                 as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
               grant usage on schema auth to anon, authenticated;"""
        )
        existing = uuid.uuid4()
        c.execute("insert into auth.users (id, email) values (%s, 'early@example.com')", (existing,))
        c.commit()
        db.migrate(c)
        registry.load_registry(c)
        # Supabase's defaults: API roles hold table privileges; RLS is the only guard.
        c.execute("grant usage on schema public to anon, authenticated; grant all on all tables in schema public to anon, authenticated; grant all on all sequences in schema public to anon, authenticated;")
        c.commit()
        yield c, existing
        c.rollback()
        c.execute("drop schema auth cascade")
        c.commit()


def as_role(c, role, sub=None):
    c.execute(f"set local role {role}")
    c.execute("select set_config('request.jwt.claim.sub', %s, true)", (str(sub) if sub else "",))


def test_profiles_are_created_for_existing_and_new_users(supa):
    c, existing = supa
    new = uuid.uuid4()
    c.execute("insert into auth.users (id, email) values (%s, 'new@example.com')", (new,))
    rows = dict(c.execute("select id, role from profiles").fetchall())
    assert rows == {existing: "viewer", new: "viewer"}


def test_api_roles_see_no_data_tables(supa):
    c, _ = supa
    assert c.execute("select count(*) from sources").fetchone()[0] > 0  # owner sees rows
    for role in ("anon", "authenticated"):
        with c.transaction(force_rollback=True):
            as_role(c, role, uuid.uuid4())
            for table in ("sources", "datasets", "series", "observations", "audit_log", "raw_records", "dataset_freshness", "latest_observations"):
                assert c.execute(f"select count(*) from {table}").fetchone()[0] == 0, (role, table)


def test_api_roles_cannot_write(supa):
    c, _ = supa
    with pytest.raises(psycopg.errors.InsufficientPrivilege, match="row-level security"):
        with c.transaction():
            as_role(c, "anon")
            c.execute("insert into audit_log (actor, action, entity) values ('x', 'y', 'z')")
    c.rollback()


def test_user_reads_only_their_own_profile_and_cannot_promote_themselves(supa):
    c, existing = supa
    other = uuid.uuid4()
    c.execute("insert into auth.users (id) values (%s)", (other,))
    c.commit()
    with c.transaction(force_rollback=True):
        as_role(c, "authenticated", existing)
        assert c.execute("select id from profiles").fetchall() == [(existing,)]
        assert c.execute("update profiles set role = 'admin'").rowcount == 0
    with c.transaction(force_rollback=True):
        as_role(c, "anon")
        assert c.execute("select count(*) from profiles").fetchone()[0] == 0
    assert c.execute("select role from profiles where id = %s", (existing,)).fetchone()[0] == "viewer"
