-- İleri tarihli ve toplu fiyat değişikliği. Yeni fiyatlar planlanırken hesaplanır; onaylanan fiyat uygulanır.
create table price_plans (
  id uuid primary key default gen_random_uuid(),
  title text not null, run_at timestamptz not null,
  items jsonb not null, -- [{ id, name, from, to, tfrom, tto }] t: paket fiyatı
  status text not null default 'waiting' check (status in ('waiting', 'done', 'cancelled', 'undone')),
  skipped jsonb not null default '[]', user_id uuid not null, user_name text not null,
  created_at timestamptz not null default now(), done_at timestamptz
);
create index price_plans_waiting on price_plans(run_at) where status = 'waiting';
-- Hesap fişi basılan açık adisyon masada "Hesap istendi" görünür. Merkeze gitmez.
create table bill_prints (order_id uuid primary key references orders(id) on delete cascade, total int not null, at timestamptz not null default now());
