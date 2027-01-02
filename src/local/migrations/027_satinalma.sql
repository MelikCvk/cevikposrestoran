-- Satın alma: istek, tedarikçi teklifleri, onay ve mal kabul. Sayım kayıtları dönem raporu için saklanır.
create table purchase_orders (
  id uuid primary key default gen_random_uuid(), status text not null default 'open' check (status in ('open', 'approved', 'received', 'rejected')),
  items jsonb not null, note text not null default '', need_by date, user_id uuid references users(id), created_at timestamptz not null default now(),
  supplier_id uuid references suppliers(id), prices jsonb, total int, decided_by text, decided_at timestamptz, reason text not null default '', purchase_id uuid references purchases(id)
);
create index purchase_orders_status on purchase_orders(status, created_at);
-- prices: malzeme numarası -> o satırın toplam tutarı (kuruş). Tedarikçide olmayan malzeme yazılmaz.
create table purchase_offers (
  order_id uuid not null references purchase_orders(id) on delete cascade, supplier_id uuid not null references suppliers(id),
  prices jsonb not null, total int not null, note text not null default '', created_at timestamptz not null default now(), primary key (order_id, supplier_id)
);
-- items: malzeme, sayımdan önce kayıtta görünen, sayılan ve birim maliyet.
create table stock_counts (id uuid primary key default gen_random_uuid(), day date not null, items jsonb not null, complete boolean not null, diff int not null, user_id uuid references users(id), created_at timestamptz not null default now());
create index stock_counts_at on stock_counts(created_at);
