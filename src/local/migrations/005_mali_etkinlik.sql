-- Yazarkasa bağlantısı gelene kadar kesilen fişin numarası elle işlenir.
alter table orders add column fiscal_no text, add column fiscal_at timestamptz;
-- Banket ve catering: rezervasyon tablosunu paylaşır.
alter table reservations add column kind text not null default 'table' check (kind in ('table', 'event')),
  add column customer_id uuid references customers(id), add column price int not null default 0 check (price >= 0),
  add column menu text not null default '', add column place text not null default '';
