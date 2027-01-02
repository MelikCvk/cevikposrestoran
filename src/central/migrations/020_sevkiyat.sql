-- Şubeler arası istek ve sevkiyatın merkezdeki izi. Firma isterse istek önce merkezin onayından geçer.
alter table companies add column approve_orders boolean not null default false;
create table supply_orders (
  id uuid primary key, company_id uuid not null references companies(id) on delete cascade,
  from_id uuid not null references restaurants(id) on delete cascade, to_id uuid not null references restaurants(id) on delete cascade,
  kind text not null check (kind in ('request', 'shipment')), items jsonb not null, approved jsonb, received jsonb, note text not null default '', user_name text not null default '',
  status text not null check (status in ('waiting', 'sent', 'done', 'rejected')), decided_by text, created_at timestamptz not null default now(), decided_at timestamptz, done_at timestamptz
);
create index supply_orders_company on supply_orders(company_id, created_at);
-- Firmanın malzeme listesi: ad ve birim bütün şubelerde aynı olsun diye merkezden dağıtılır.
create table stock_items (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references companies(id) on delete cascade, name text not null, unit text not null check (unit in ('g', 'ml', 'adet')),
  min_stock numeric(14,3), target_stock numeric(14,3), pack_qty numeric(14,3) not null default 1 check (pack_qty > 0)
);
create unique index stock_items_name on stock_items(company_id, lower(name));
