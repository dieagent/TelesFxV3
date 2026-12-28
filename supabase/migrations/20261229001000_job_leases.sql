-- Overlap-safe market tick lease. Works with pooled serverless connections.

create table if not exists job_leases (
  name text primary key,
  holder text,
  lease_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

insert into job_leases (name)
values ('market-tick')
on conflict (name) do nothing;

alter table job_leases enable row level security;
