alter table restaurants
  add column slug text unique, add column profile jsonb not null default '{}',
  add column pilot boolean not null default false, add column update_error text,
  add column integration_key_hash text unique;
update restaurants set slug = 'sube-' || substr(replace(id::text, '-', ''), 1, 10);
alter table restaurants alter column slug set not null;

alter table products add column sold_out boolean;
alter table users add column is_courier boolean;
alter table payments add column detail text;
alter table order_items add column list_price int, add column campaign text, add column ready_at timestamptz;
alter table orders add column source text, add column courier_id uuid, add column delivery_status text, add column delivered_at timestamptz;
create table ingredients (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  name text not null, unit text not null, stock numeric not null, min_stock numeric not null, avg_cost numeric not null, active boolean not null,
  primary key (restaurant_id, id)
);

-- Şubeye iletilecek siparişler. Müşteri bilgisi, şube siparişi işleyince silinir.
create table web_orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id),
  source text not null, external_ref text, table_id uuid, payload jsonb,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  reason text, order_no bigint, pulled_at timestamptz, created_at timestamptz not null default now(),
  unique (restaurant_id, source, external_ref)
);
create index web_orders_waiting on web_orders(restaurant_id) where status = 'pending';
create table commands (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references restaurants(id),
  type text not null, payload jsonb not null, done_at timestamptz, error text, created_at timestamptz not null default now()
);
create index commands_waiting on commands(restaurant_id) where done_at is null;

create table releases (
  version text primary key, sha256 text not null, signature text not null, package bytea not null,
  stage text not null default 'pilot' check (stage in ('pilot', 'all', 'stopped')), urgent boolean not null default false,
  notes text not null default '', created_at timestamptz not null default now()
);
create table central_settings (key text primary key, value text not null);
