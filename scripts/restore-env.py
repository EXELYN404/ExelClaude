#!/usr/bin/env python3
"""Rebuild .env.local and the local dev database role after a sandbox recycle.

Vercel keeps the production environment, but the API only hands back values of
type "encrypted"; "sensitive" entries are write-only and stay unreadable. For
those this script falls back to the source that owns them:

* Supabase keys -> Supabase Management API (`api-keys?reveal=true`)
* DATABASE_URL / DIRECT_URL -> a dedicated `exelyn_dev` role whose password is
  reset here, so the production `postgres` credential is never touched
* ENCRYPTION_KEY -> freshly generated; it cannot be recovered

Needs SUPABASE_ACCESS_TOKEN and VERCEL_TOKEN (OpenHands secrets).
"""

from __future__ import annotations

import json
import os
import secrets
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

VERCEL_TEAM = os.environ.get("EXELYN_VERCEL_TEAM", "team_sofg1c5R1TpGmYUyXcePCAxk")
VERCEL_PROJECT = os.environ.get("EXELYN_VERCEL_PROJECT", "exelyn-ai")
SUPABASE_PROJECT_NAME = os.environ.get("EXELYN_SUPABASE_PROJECT", "exelyn-ai")
DEV_ROLE = "exelyn_dev"
# Supabase moved the pooler to the aws-1 tenant for this project; aws-0 answers
# TCP but closes the connection with P1001.
POOLER_HOST = os.environ.get("EXELYN_POOLER_HOST", "aws-1-ap-southeast-1.pooler.supabase.com")
LOCAL_APP_URL = "http://127.0.0.1:12000"

# Values the app can fall back to, or that only matter on Vercel.
DEFAULTS = {
    "SUPABASE_ASSETS_BUCKET": "project-assets",
    "OPENROUTER_MODEL": "openrouter/auto-free",
}

# Sensitive entries that no API can give back. Listed so the report is explicit.
UNRECOVERABLE = {
    "ADMIN_EMAILS": "usage admin access (optional)",
    "CLOUDFLARE_ACCOUNT_ID": "Workers AI gateway",
    "CLOUDFLARE_API_TOKEN": "Workers AI gateway",
    "ENCRYPTION_KEY": "cannot be recovered; a new one decrypts nothing stored earlier",
    "GITHUB_OAUTH_CLIENT_ID": "GitHub login",
    "GITHUB_OAUTH_CLIENT_SECRET": "GitHub login",
    "GROQ_API_KEY": "Groq gateway",
    "KILO_API_KEY": "Kilo gateway",
    "MISTRAL_API_KEY": "Mistral gateway",
    "OPENCODE_API_KEY": "OpenCode Zen gateway (the lead layer)",
    "OPENROUTER_API_KEY": "OpenRouter gateway",
    "OPENROUTER_DAILY_TOKEN_LIMIT": "quota guard",
    "ZAI_API_KEY": "Z.ai gateway",
}


def die(message: str) -> None:
    print(f"restore-env: {message}", file=sys.stderr)
    raise SystemExit(1)


def api(url: str, token: str, body: dict | None = None) -> object:
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=data, method="POST" if data else "GET")
    request.add_header("Authorization", f"Bearer {token}")
    if data:
        request.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        die(f"{url} -> {error.code} {error.read()[:200]!r}")
    except urllib.error.URLError as error:
        die(f"{url} -> {error.reason}")


def vercel_env(vercel: str) -> dict[str, str]:
    base = "https://api.vercel.com/v1/projects/" + VERCEL_PROJECT + "/env"
    listing = api(
        f"https://api.vercel.com/v9/projects/{VERCEL_PROJECT}/env?teamId={VERCEL_TEAM}&limit=100",
        vercel,
    )
    values: dict[str, str] = {}
    for entry in listing.get("envs", []):
        item = api(f"{base}/{entry['id']}?decrypt=true&teamId={VERCEL_TEAM}", vercel)
        value = (item or {}).get("value") or ""
        # Sensitive entries come back empty; encrypted ones decrypt in place.
        if value:
            values[entry["key"]] = value
    return values


def supabase_project(supabase: str) -> tuple[str, dict[str, str]]:
    projects = api("https://api.supabase.com/v1/projects", supabase)
    match = next((p for p in projects if p["name"] == SUPABASE_PROJECT_NAME), None)
    if not match:
        die(f"no Supabase project named {SUPABASE_PROJECT_NAME}")
    ref = match["id"]
    keys = api(f"https://api.supabase.com/v1/projects/{ref}/api-keys?reveal=true", supabase)
    by_name = {key["name"]: key["api_key"] for key in keys}
    return ref, by_name


def prepare_dev_role(supabase: str, ref: str, password: str) -> None:
    sql = f"""
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = '{DEV_ROLE}') then
        create role {DEV_ROLE} login password '{password}';
      end if;
    end $$;
    alter role {DEV_ROLE} with login password '{password}' bypassrls;
    alter role {DEV_ROLE} set search_path to public, extensions;
    grant usage on schema public to {DEV_ROLE};
    grant all on all tables in schema public to {DEV_ROLE};
    grant all on all sequences in schema public to {DEV_ROLE};
    alter default privileges in schema public grant all on tables to {DEV_ROLE};
    alter default privileges in schema public grant all on sequences to {DEV_ROLE};
    """
    api(
        f"https://api.supabase.com/v1/projects/{ref}/database/query",
        supabase,
        {"query": sql},
    )


def main() -> None:
    vercel = os.environ.get("VERCEL_TOKEN", "")
    supabase = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
    if not vercel:
        die("VERCEL_TOKEN is not set")
    if not supabase:
        die("SUPABASE_ACCESS_TOKEN is not set")

    values = vercel_env(vercel)
    ref, keys = supabase_project(supabase)
    password = secrets.token_hex(20)
    prepare_dev_role(supabase, ref, password)

    env = {
        "NEXT_PUBLIC_SUPABASE_URL": values.get("NEXT_PUBLIC_SUPABASE_URL", ""),
        "NEXT_PUBLIC_SUPABASE_ANON_KEY": values.get(
            "NEXT_PUBLIC_SUPABASE_ANON_KEY", keys.get("anon", "")
        ),
        "SUPABASE_SERVICE_ROLE_KEY": keys.get("service_role", ""),
        "SUPABASE_ASSETS_BUCKET": values.get("SUPABASE_ASSETS_BUCKET", DEFAULTS["SUPABASE_ASSETS_BUCKET"]),
        # The transaction pooler pins search_path from the connection URL, so
        # `schema=public` is what keeps unqualified Prisma queries on the real
        # tables instead of the role default.
        "DATABASE_URL": f"postgresql://{DEV_ROLE}.{ref}:{password}@{POOLER_HOST}:6543/postgres"
        "?pgbouncer=true&connection_limit=5&schema=public",
        "DIRECT_URL": f"postgresql://{DEV_ROLE}.{ref}:{password}@{POOLER_HOST}:5432/postgres",
        "ENCRYPTION_KEY": secrets.token_hex(32),
        "NEXT_PUBLIC_APP_URL": LOCAL_APP_URL,
        "DEFAULT_USER_QUOTA_TOKENS": values.get("DEFAULT_USER_QUOTA_TOKENS", ""),
    }
    for key, value in values.items():
        if key in env or key in UNRECOVERABLE:
            continue
        if key.startswith(("E2B_", "SANDBOX_PROVIDER", "HF_SANDBOX_")):
            continue
        env[key] = value

    root = Path(__file__).resolve().parent.parent
    lines = []
    for key, value in env.items():
        if not value:
            continue
        if any(character in value for character in " #"):
            value = f'"{value}"'
        lines.append(f"{key}={value}\n")
    (root / ".env.local").write_text("".join(lines))

    # Prisma CLI reads .env, not .env.local; one symlink keeps both in step.
    link = root / ".env"
    if link.is_symlink() or link.exists():
        link.unlink()
    link.symlink_to(".env.local")

    missing = sorted(key for key in UNRECOVERABLE if key not in env)
    if missing:
        print("restore-env: still needed from the dashboard or a password store:")
        for key in missing:
            print(f"  - {key}: {UNRECOVERABLE[key]}")
    print(f"restore-env: wrote .env.local ({len(lines)} keys), dev role {DEV_ROLE} rotated")


if __name__ == "__main__":
    main()
