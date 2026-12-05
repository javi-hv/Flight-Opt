-- Flight-Opt schema: one row per project, the mission itself stored as JSONB documents.
-- Run once in the Supabase SQL editor (locally, docker-compose runs it on first start).

create extension if not exists pgcrypto;  -- gen_random_uuid() on Postgres < 13

create table if not exists projects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 120),
  origin      jsonb not null,                    -- {lat, lon}: local frame anchor
  takeoff     jsonb,                             -- {lat, lon} | null → origin
  settings    jsonb not null default '{}',       -- {drones, battery_min, speed_ms, vspeed_ms, reserve_pct, hover_s}
  waypoints   jsonb not null default '[]',       -- [{id, name, lat, lon, alt, heading}]
  columns     jsonb not null default '[]',       -- [{id, name, lat, lon, base_alt, floors, spacing, heading}]
  route       jsonb,                             -- last optimizer result | null (cleared when inputs change)
  version     integer not null default 1,        -- optimistic concurrency
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint chk_waypoints_array check (jsonb_typeof(waypoints) = 'array'),
  constraint chk_columns_array   check (jsonb_typeof(columns) = 'array')
);

create index if not exists idx_projects_updated_at on projects (updated_at desc);

create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_projects_updated_at on projects;
create trigger trg_projects_updated_at
  before update on projects
  for each row execute function set_updated_at();

-- Supabase exposes tables through its public REST API. RLS on with no policies closes that door:
-- only the backend, connecting as the database owner, can read and write.
alter table projects enable row level security;
