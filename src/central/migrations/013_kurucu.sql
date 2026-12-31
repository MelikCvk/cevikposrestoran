-- Kurucu paneli: şube kartı bilgileri, iç notlar, anahtar tarihleri ve panel oturumları.
alter table restaurants add column phone text not null default '', add column address text not null default '',
  add column integration_key_at timestamptz, add column data_key_at timestamptz;
create table branch_notes (id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants(id) on delete cascade, who text not null, body text not null, created_at timestamptz not null default now());
create index branch_notes_branch on branch_notes(restaurant_id, created_at);
-- user_id boşsa kurucu hesabıdır. secret_hash: şifre değişince oturum düşer.
create table panel_sessions (token_hash text primary key, user_id uuid references panel_users(id) on delete cascade, secret_hash text not null, expires_at timestamptz not null);
-- Lisans türü: cihaz hakkı ve aylık ücret önerir. device_limit boşsa sınırsızdır. Fiyatları kurucu yazar.
create table license_plans (id uuid primary key default gen_random_uuid(), name text not null, device_limit int check (device_limit between 1 and 500), monthly_fee int not null default 0 check (monthly_fee >= 0), active boolean not null default true, created_at timestamptz not null default now());
create unique index license_plans_name on license_plans(lower(name));
insert into license_plans(name, device_limit) values ('Standart', 5), ('Geniş', 15), ('Sınırsız', null);
alter table restaurants add column plan_id uuid references license_plans(id), add column device_limit int check (device_limit between 1 and 500),
  add column devices jsonb not null default '[]', add column devices_at timestamptz;
