-- PIN ile giriş yapılan bilgisayar, tablet ve telefonlar. Kasa bilgisayarının kendisi tek kayıttır (token_hash = 'ana').
create table devices (
  id uuid primary key default gen_random_uuid(), token_hash text not null unique, name text not null,
  created_at timestamptz not null default now(), last_seen_at timestamptz not null default now()
);
alter table sessions add column device_id uuid references devices(id) on delete cascade;
