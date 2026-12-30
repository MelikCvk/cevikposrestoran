-- Her kayıt (restaurant_id, id) ile tekildir; version = restorandaki kuyruk sıra numarası.
create table if not exists restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  api_key_hash text not null unique,
  active boolean not null default true,
  last_seq bigint not null default 0,
  last_entity_id uuid,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists categories (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  name text not null, sort int not null,
  primary key (restaurant_id, id)
);
create table if not exists products (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  category_id uuid not null, name text not null, price int not null, vat_rate int not null, active boolean not null,
  primary key (restaurant_id, id)
);
create table if not exists dining_tables (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  area text not null, name text not null, sort int not null,
  primary key (restaurant_id, id)
);
create table if not exists orders (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  order_no bigint not null, table_id uuid not null, table_name text not null, status text not null,
  opened_at timestamptz not null, closed_at timestamptz, business_day date,
  primary key (restaurant_id, id)
);
create index if not exists orders_day on orders(business_day, restaurant_id);
create table if not exists order_items (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  order_id uuid not null, product_id uuid not null, product_name text not null, unit_price int not null,
  vat_rate int not null, qty int not null, note text not null, status text not null, void_reason text,
  kitchen_status text not null, created_at timestamptz not null, sent_at timestamptz,
  primary key (restaurant_id, id)
);
create index if not exists order_items_order on order_items(restaurant_id, order_id);
create table if not exists payments (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  order_id uuid not null, method text not null, amount int not null,
  created_at timestamptz not null, business_day date not null,
  primary key (restaurant_id, id)
);
create index if not exists payments_day on payments(business_day, restaurant_id);
