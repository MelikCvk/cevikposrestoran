create table panel_users (
  id uuid primary key default gen_random_uuid(), username text not null unique, name text not null, password_hash text not null,
  sections text[] not null default '{}', active boolean not null default true, created_at timestamptz not null default now()
);
create table panel_log (id bigint generated always as identity primary key, at timestamptz not null default now(), who text not null, method text not null, path text not null, status int not null);
create index panel_log_at on panel_log(at);
create table audit_photos (id uuid primary key default gen_random_uuid(), audit_id uuid not null references audits(id) on delete cascade, item int not null, data bytea not null, created_at timestamptz not null default now());
create index audit_photos_audit on audit_photos(audit_id);
-- Ad, telefon veya kart numarası tutulmaz; bağlantının özeti yeterlidir.
create table card_balances (
  restaurant_id uuid not null references restaurants(id), token_hash text not null, balance int not null, points int not null, updated_at timestamptz not null default now(),
  primary key (restaurant_id, token_hash)
);
