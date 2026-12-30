alter table products add column channel text, add column takeaway_price int, add column unit text;
alter table order_items add column weight int;
alter table orders add column guests int;

-- Müşteri değerlendirmesi. İletişim bilgisi isteğe bağlıdır.
create table feedback (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants(id),
  score int not null check (score between 1 and 5), comment text not null default '', contact text not null default '', created_at timestamptz not null default now()
);
create index feedback_branch on feedback(restaurant_id, created_at);

create table tickets (
  id uuid primary key, restaurant_id uuid not null references restaurants(id), user_name text not null, body text not null,
  reply text, closed_at timestamptz, created_at timestamptz not null default now()
);

-- Şube denetimi
create table audit_forms (
  id uuid primary key default gen_random_uuid(), name text not null, items jsonb not null, active boolean not null default true
);
create table audits (
  id uuid primary key default gen_random_uuid(), form_id uuid not null references audit_forms(id), restaurant_id uuid not null references restaurants(id),
  auditor text not null, answers jsonb not null, score int not null, grade text not null, note text not null default '', created_at timestamptz not null default now()
);
alter table restaurants add column royalty_percent numeric(5,2) not null default 0 check (royalty_percent between 0 and 100),
  add column ad_percent numeric(5,2) not null default 0 check (ad_percent between 0 and 100);
-- Muhasebe/BI yazılımı için yalnızca okuyan satış verisi anahtarı.
alter table restaurants add column data_key_hash text unique;
