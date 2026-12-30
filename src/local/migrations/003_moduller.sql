-- Müşteri, cari ve sadakat. Kişisel veri olduğu için bu tablolar merkeze GÖNDERİLMEZ (KVKK).
create table customers (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text unique, note text not null default '',
  credit_limit int not null default 0 check (credit_limit >= 0),
  active boolean not null default true, created_at timestamptz not null default now()
);
create table customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id),
  label text not null, address text not null, active boolean not null default true
);
-- Artı: müşterinin borcu artar. Eksi: tahsilat.
create table customer_ledger (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id), amount int not null check (amount <> 0),
  order_id uuid references orders(id), method text, shift_id uuid references cash_shifts(id),
  note text not null default '', user_id uuid references users(id), created_at timestamptz not null default now()
);
create index ledger_customer on customer_ledger(customer_id);
create table points_ledger (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id), order_id uuid references orders(id),
  kind text not null check (kind in ('earn', 'spend')), amount int not null, created_at timestamptz not null default now()
);
create index points_customer on points_ledger(customer_id);

-- Stok ----------------------------------------------------------------------
create table ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null, unit text not null check (unit in ('g', 'ml', 'adet')),
  stock numeric(14,3) not null default 0, min_stock numeric(14,3) not null default 0,
  avg_cost numeric(14,4) not null default 0, -- birim başına kuruş
  active boolean not null default true
);
create table recipe_items (
  product_id uuid not null references products(id), ingredient_id uuid not null references ingredients(id),
  qty numeric(14,3) not null check (qty > 0), primary key (product_id, ingredient_id)
);
create table stock_moves (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references ingredients(id),
  kind text not null check (kind in ('purchase', 'sale', 'waste', 'count')),
  qty numeric(14,3) not null, unit_cost numeric(14,4) not null default 0,
  product_id uuid references products(id), note text not null default '',
  user_id uuid references users(id), business_day date not null, created_at timestamptz not null default now()
);
create index stock_moves_day on stock_moves(business_day, kind);

-- Kampanya, rezervasyon, mesai -------------------------------------------------
create table campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null, percent int not null check (percent between 1 and 100),
  category_id uuid references categories(id), days int[] not null, start_time time not null, end_time time not null,
  active boolean not null default true
);
create table reservations (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text not null default '', at timestamptz not null, party int not null check (party > 0),
  table_id uuid references dining_tables(id), note text not null default '',
  status text not null default 'booked' check (status in ('booked', 'seated', 'cancelled', 'no_show')),
  created_at timestamptz not null default now()
);
create index reservations_at on reservations(at);
create table time_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id), in_at timestamptz not null default now(), out_at timestamptz
);
create unique index one_open_entry on time_entries(user_id) where out_at is null;

-- QR, kiosk, web ve platform siparişleri: personel onaylayana kadar burada bekler.
create table incoming_orders (
  id uuid primary key,
  source text not null, external_ref text, type text not null check (type in ('table', 'takeaway', 'delivery')),
  table_id uuid references dining_tables(id), name text not null default '', phone text not null default '',
  address text not null default '', note text not null default '', prepaid boolean not null default false,
  items jsonb not null, total int not null default 0,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  reason text, order_id uuid references orders(id), created_at timestamptz not null default now(),
  reported boolean not null default false
);
create index incoming_pending on incoming_orders(created_at) where status = 'pending';

alter table products add column sold_out boolean not null default false;
alter table users add column is_courier boolean not null default false;
alter table payments add column detail text, drop constraint payments_method_check,
  add constraint payments_method_check check (method in ('cash', 'card', 'meal', 'online', 'account', 'points'));
alter table order_items add column list_price int, add column campaign text, add column ready_at timestamptz;
alter table orders
  add column customer_id uuid references customers(id), add column customer_label text not null default '',
  add column phone text not null default '', add column address text not null default '', add column delivery_note text not null default '',
  add column source text not null default 'pos',
  add column courier_id uuid references users(id),
  add column delivery_status text check (delivery_status in ('preparing', 'on_way', 'delivered')),
  add column delivered_at timestamptz,
  drop constraint orders_type_check, add constraint orders_type_check check (type in ('table', 'takeaway', 'delivery'));

-- Kişisel alanlar merkeze giden kopyadan çıkarılır.
create function enqueue_order() returns trigger language plpgsql as $$
begin
  insert into outbox(entity, entity_id, payload)
  values ('orders', new.id, to_jsonb(new) - array['customer_id', 'customer_label', 'phone', 'address', 'delivery_note']);
  return null;
end $$;
create or replace trigger sync_orders after insert or update on orders for each row execute function enqueue_order();
update orders set customer_label = substr(table_name, 10), table_name = 'Gel-al' where table_name like 'Gel-al: %';
create trigger sync_ingredients after insert or update on ingredients for each row execute function enqueue_change();

update roles set permissions = permissions || '{"customers":"allow","account":"allow","stock":"allow"}' where name = 'Müdür';
update roles set permissions = permissions || '{"customers":"allow","account":"approve"}' where name = 'Kasiyer';
