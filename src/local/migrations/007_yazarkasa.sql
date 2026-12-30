-- Yazarkasaya gönderilen her tahsilat bir satırdır; id aynı zamanda cihazdaki sepet numarasıdır.
-- sale: ödeme, cihaz fişi bastıktan sonra kaydedilir. receipt: önceden alınmış ödemenin yalnızca fişi kesilir.
create table fiscal_jobs (
  id uuid primary key,
  order_id uuid not null references orders(id),
  kind text not null check (kind in ('sale', 'receipt')),
  method text not null, detail text,
  amount int not null check (amount > 0),
  vat jsonb not null,
  basket jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'done', 'failed', 'cancelled', 'refunded', 'conflict', 'resolved')),
  error text,
  payment_ids uuid[] not null default '{}',
  receipt_no text, z_no text, result jsonb,
  user_id uuid not null references users(id),
  created_at timestamptz not null default now(), sent_at timestamptz, done_at timestamptz
);
create unique index fiscal_jobs_active on fiscal_jobs(order_id) where status in ('queued', 'sent');
create index fiscal_jobs_order on fiscal_jobs(order_id);
create index fiscal_jobs_open on fiscal_jobs(status) where status in ('queued', 'sent', 'conflict');
