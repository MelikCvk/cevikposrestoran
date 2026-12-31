-- Cihaz türüne göre tek seferlik lisans + aylık modüller. Fiyatlar kuruş ve KDV hariçtir; 0 = henüz yazılmadı, satılamaz.
create table price_items (key text primary key, kind text not null check (kind in ('device', 'module')), name text not null, price int not null default 0 check (price >= 0), sort int not null);
insert into price_items(key, kind, name, sort) values
  ('main', 'device', 'Ana kasa', 1), ('till', 'device', 'Ek kasa', 2), ('mobile', 'device', 'Garson terminali', 3), ('kitchen', 'device', 'Mutfak ekranı', 4),
  ('qr', 'module', 'QR menü ve masadan sipariş', 11), ('online', 'module', 'Web sipariş ve online rezervasyon', 12), ('stock', 'module', 'Stok, reçete ve alış', 13),
  ('kiosk', 'module', 'Self servis kiosk', 14), ('platform', 'module', 'Yemek platformları', 15), ('invoice', 'module', 'e-Fatura ve e-Arşiv', 16), ('support', 'module', 'Bakım ve destek', 17);
-- null: satış kaydı yok (eski şube veya deneme), her şey açık. Ana kasa her lisansta bir tanedir.
alter table restaurants add column device_rights jsonb;
create table branch_modules (restaurant_id uuid not null references restaurants(id) on delete cascade, key text not null references price_items(key), price int not null check (price > 0), bill_from date not null, primary key (restaurant_id, key));
create table invoices (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants(id), kind text not null check (kind in ('license', 'monthly')), period date,
  lines jsonb not null, discount int not null default 0, net int not null check (net >= 0), vat int not null, total int not null, due_date date not null,
  invoice_no text not null default '', paid_at timestamptz, paid_note text not null default '', cancelled_at timestamptz, created_at timestamptz not null default now(),
  check ((kind = 'monthly') = (period is not null))
);
-- İptal edilen ay yeniden kesilmez.
create unique index invoices_month on invoices(restaurant_id, period) where kind = 'monthly';
create index invoices_branch on invoices(restaurant_id, created_at);
