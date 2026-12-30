-- Satış ekranı ------------------------------------------------------------------
alter table products
  add column barcode text,
  add column unit text not null default 'adet' check (unit in ('adet', 'kg')), -- kg: fiyat kilo fiyatıdır
  add column channel text not null default 'all' check (channel in ('all', 'table', 'takeaway')),
  add column takeaway_price int check (takeaway_price >= 0), -- paket ve gel-al fiyatı; boşsa price
  add column remaining int check (remaining >= 0); -- geri sayım: kalan porsiyon
create unique index products_barcode on products(barcode) where active;
alter table categories add column course int not null default 1 check (course between 1 and 5);
alter table order_items
  add column weight int check (weight > 0), -- gram
  add column course int not null default 1,
  add column fired boolean not null default true, -- marş bekleyen servis: false
  add column served_at timestamptz,
  add column price_by uuid references users(id); -- fiyatı elle değiştiren
alter table printers add column per_item boolean not null default false; -- etiket: her adet ayrı basılır
alter table orders add column guests int check (guests between 1 and 500), add column on_way_at timestamptz;
create index order_items_ready on order_items(ready_at) where kitchen_status = 'ready' and served_at is null;

create table vouchers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique, name text not null default '',
  kind text not null check (kind in ('percent', 'amount')), value int not null check (value > 0),
  min_total int not null default 0, max_uses int not null default 1 check (max_uses > 0),
  expires_on date, active boolean not null default true, created_at timestamptz not null default now()
);
alter table orders add column voucher_id uuid references vouchers(id);
create index orders_voucher on orders(voucher_id) where voucher_id is not null;

-- Müşteri -------------------------------------------------------------------------
alter table customers add column card_no text unique, add column birthday date;
alter table reservations drop constraint reservations_status_check, drop constraint reservations_kind_check,
  add constraint reservations_status_check check (status in ('requested', 'booked', 'seated', 'cancelled', 'no_show')),
  add constraint reservations_kind_check check (kind in ('table', 'event', 'wait')),
  add column source text not null default 'pos';

-- Tedarikçi, alış, gider ------------------------------------------------------------
create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text not null default '', tax_no text not null default '', note text not null default '',
  active boolean not null default true
);
create unique index suppliers_name on suppliers(lower(name)) where active;
create table purchases (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id), kind text not null default 'purchase' check (kind in ('purchase', 'return')),
  invoice_no text not null default '', day date not null, total int not null check (total >= 0),
  lines jsonb not null, note text not null default '', user_id uuid references users(id), created_at timestamptz not null default now()
);
-- Artı: tedarikçiye borcumuz artar. Eksi: ödeme veya iade.
create table supplier_ledger (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id), amount int not null check (amount <> 0), day date not null,
  method text check (method in ('cash', 'card', 'bank')), purchase_id uuid references purchases(id),
  note text not null default '', user_id uuid references users(id), created_at timestamptz not null default now()
);
create index supplier_ledger_supplier on supplier_ledger(supplier_id);
create table expenses (
  id uuid primary key default gen_random_uuid(),
  category text not null, amount int not null check (amount > 0), day date not null,
  method text not null check (method in ('cash', 'card', 'bank')), note text not null default '',
  user_id uuid references users(id), created_at timestamptz not null default now()
);
create index expenses_day on expenses(day);

-- Üretim ve transfer ------------------------------------------------------------------
alter table ingredients add column target_stock numeric(14,3) not null default 0, add column supplier_id uuid references suppliers(id),
  add column batch_qty numeric(14,3) not null default 0; -- yarı mamul: üretim reçetesinin verdiği miktar
create table ingredient_recipes (
  ingredient_id uuid not null references ingredients(id), component_id uuid not null references ingredients(id),
  qty numeric(14,3) not null check (qty > 0), primary key (ingredient_id, component_id), check (ingredient_id <> component_id)
);
alter table stock_moves drop constraint stock_moves_kind_check,
  add constraint stock_moves_kind_check check (kind in ('purchase', 'sale', 'waste', 'count', 'production', 'transfer'));
-- Şubeler arası istek ve sevkiyat; merkez üzerinden gider gelir.
create table transfers (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('in', 'out')), kind text not null check (kind in ('request', 'shipment')),
  peer_id uuid not null, peer_name text not null, items jsonb not null, note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'done', 'rejected')), received jsonb,
  reported boolean not null default true, user_name text not null default '',
  created_at timestamptz not null default now(), done_at timestamptz
);

-- Personel -----------------------------------------------------------------------------
create table staff_terms (
  user_id uuid primary key references users(id), pay_type text not null check (pay_type in ('monthly', 'hourly')),
  amount int not null check (amount >= 0), sales_target int not null default 0 check (sales_target >= 0)
);
create table staff_payments (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users(id),
  kind text not null check (kind in ('advance', 'salary', 'bonus', 'deduction')), amount int not null check (amount > 0),
  day date not null, method text check (method in ('cash', 'bank')), note text not null default '',
  by_user uuid references users(id), created_at timestamptz not null default now()
);
create table shift_plans (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users(id), day date not null,
  kind text not null check (kind in ('work', 'off', 'annual', 'sick')), start_time time, end_time time, note text not null default '',
  unique (user_id, day), check (kind <> 'work' or (start_time is not null and end_time is not null))
);
create table assets (
  id uuid primary key default gen_random_uuid(), name text not null, serial text not null default '', place text not null default '',
  user_id uuid references users(id), given_on date, note text not null default '', active boolean not null default true
);
create table checklists (
  id uuid primary key default gen_random_uuid(), name text not null, items jsonb not null,
  per_day int not null default 1 check (per_day between 1 and 24), active boolean not null default true
);
create table checklist_runs (
  id uuid primary key default gen_random_uuid(), checklist_id uuid not null references checklists(id), business_day date not null,
  user_id uuid not null references users(id), answers jsonb not null, problems int not null default 0, created_at timestamptz not null default now()
);
create index checklist_runs_day on checklist_runs(business_day);

-- Merkez mesajları ------------------------------------------------------------------------
create table messages (
  id uuid primary key, title text not null, body text not null default '', seen_at timestamptz, created_at timestamptz not null default now()
);
create table support_requests (
  id uuid primary key default gen_random_uuid(), body text not null, user_name text not null, sent boolean not null default false, created_at timestamptz not null default now()
);

-- e-Adisyon: yalnızca Nilvera ayarında açılırsa kullanılır. id = ETTN.
create table ebills (
  id uuid primary key, order_id uuid not null unique references orders(id), lines jsonb not null, total int not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')), number text, error text, test boolean not null,
  tries int not null default 0, next_try_at timestamptz not null default now(), waiter text not null default '', created_at timestamptz not null default now()
);

-- Kişisel alanlar gibi kupon bağı da merkeze gitmez.
create or replace function enqueue_order() returns trigger language plpgsql as $$
begin
  insert into outbox(entity, entity_id, payload)
  values ('orders', new.id, to_jsonb(new) - array['customer_id', 'customer_label', 'phone', 'address', 'delivery_note', 'voucher_id']);
  return null;
end $$;

update roles set permissions = permissions || '{"price":"allow","finance":"allow","staff":"allow"}' where name = 'Müdür';
update roles set permissions = permissions || '{"price":"approve"}' where name in ('Kasiyer', 'Garson');
