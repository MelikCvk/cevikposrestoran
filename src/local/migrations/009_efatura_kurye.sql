-- Dış servis anahtarları (e-fatura, kurye). Ayarlardan ayrı durur: ekrana ve merkeze gönderilmez.
create table integrations (id text primary key, config jsonb not null, updated_at timestamptz not null default now());

-- id aynı zamanda faturanın ETTN'sidir; aynı fatura yeniden gönderilse de ikinci kez kesilmez. Merkeze gitmez.
create table invoices (
  id uuid primary key,
  order_id uuid not null references orders(id),
  customer jsonb not null,
  lines jsonb not null,
  total int not null check (total > 0),
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'cancelled')),
  kind text check (kind in ('efatura', 'earsiv')),
  number text, error text, test boolean not null,
  tries int not null default 0, next_try_at timestamptz not null default now(),
  user_id uuid not null references users(id),
  created_at timestamptz not null default now(), sent_at timestamptz
);
create unique index invoices_order on invoices(order_id) where status <> 'cancelled';
create index invoices_queue on invoices(next_try_at) where status = 'queued';

-- Kurye firmasına verilen paketler.
create table courier_jobs (
  id uuid primary key,
  order_id uuid not null references orders(id),
  order_number text not null unique,
  external_id text,
  status text not null default 'new' check (status in ('new', 'active', 'delivered', 'cancelled', 'returned')),
  state text, courier_name text, tracking_url text, error text,
  user_id uuid not null references users(id),
  created_at timestamptz not null default now(), checked_at timestamptz
);
create unique index courier_jobs_order on courier_jobs(order_id) where status in ('new', 'active', 'delivered');
