-- Yemek platformu bağlantıları. Anahtarlar şifreli saklanır (PLATFORM_KEY).
create table platform_links (
  restaurant_id uuid not null references restaurants(id), platform text not null,
  credentials text not null, active boolean not null default true,
  prep_minutes int not null default 30 check (prep_minutes between 5 and 120), auto_ready boolean not null default false,
  menu_at timestamptz, last_ok_at timestamptz, last_error text,
  primary key (restaurant_id, platform)
);
-- Platformdaki ürünün şube menüsündeki karşılığı.
create table platform_products (
  restaurant_id uuid not null, platform text not null, external_id text not null, name text not null, price int,
  product_id uuid, manual boolean not null default false, available boolean,
  primary key (restaurant_id, platform, external_id),
  foreign key (restaurant_id, platform) references platform_links on delete cascade
);
alter table web_orders add column platform_data jsonb, add column platform_sent text[] not null default '{}',
  add column platform_error text, add column platform_retry_at timestamptz, add column platform_cancelled boolean not null default false;
create index web_orders_platform on web_orders(restaurant_id, source, created_at) where platform_data is not null;
