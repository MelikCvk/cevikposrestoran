-- Depolar: ingredients.stock şubenin toplamıdır. Ana depo = toplam - diğer depolar.
create table depots (
  id uuid primary key default gen_random_uuid(), name text not null, active boolean not null default true
);
create unique index depots_name on depots(lower(name)) where active;
create table depot_stock (
  depot_id uuid not null references depots(id), ingredient_id uuid not null references ingredients(id),
  qty numeric(14,3) not null default 0, primary key (depot_id, ingredient_id)
);
create index depot_stock_ingredient on depot_stock(ingredient_id);
alter table categories add column depot_id uuid references depots(id); -- bu kategorinin satışı hangi depodan düşer; boşsa ana depo
alter table stock_moves add column depot_id uuid references depots(id);
create table depot_moves (
  id uuid primary key default gen_random_uuid(), from_depot uuid references depots(id), to_depot uuid references depots(id),
  items jsonb not null, user_id uuid references users(id), created_at timestamptz not null default now()
);
-- Koli barkodu: bir okutma pack_qty kadar malzeme demektir.
alter table ingredients add column barcode text, add column pack_qty numeric(14,3) not null default 1 check (pack_qty > 0);
create unique index ingredients_barcode on ingredients(barcode) where active;

-- Bordro. Yılın oranları kullanıcı onaylamadan hesap yapılmaz.
create table payroll_years (year int primary key check (year between 2026 and 2100), params jsonb not null, updated_at timestamptz not null default now());
create table payroll_profiles (
  user_id uuid primary key references users(id), wage_kind text not null check (wage_kind in ('gross', 'net')), wage int not null check (wage > 0),
  opening_year int, opening_base bigint not null default 0 check (opening_base >= 0) -- yıl içinde başka yerde veya eski programda biriken vergi matrahı
);
create table payslips (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users(id), month date not null,
  input jsonb not null, result jsonb not null, created_by uuid references users(id), created_at timestamptz not null default now(), unique (user_id, month)
);

create table checklist_photos (
  id uuid primary key default gen_random_uuid(), run_id uuid not null references checklist_runs(id) on delete cascade, item int not null, data bytea not null, created_at timestamptz not null default now()
);
create index checklist_photos_run on checklist_photos(run_id);

-- Müşterinin telefondan baktığı bakiye bağlantısı. sent: merkeze en son giden değer.
create table balance_links (token text primary key, customer_id uuid unique references customers(id), sent text);
