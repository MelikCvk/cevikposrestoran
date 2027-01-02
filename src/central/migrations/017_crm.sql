-- CRM: müşteri kartı firmada ortaktır. Borç ve puan şubede tutulur, buraya özeti gelir.
create sequence customer_rev;
create table customers (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references companies(id),
  name text not null, phone text, note text not null default '', card_no text, birthday date, active boolean not null default true,
  addresses jsonb not null default '[]', erased boolean not null default false,
  rev bigint not null default nextval('customer_rev'), created_at timestamptz not null default now()
);
create unique index customers_phone on customers(company_id, phone) where phone is not null;
create unique index customers_card on customers(company_id, card_no) where card_no is not null;
create index customers_rev on customers(company_id, rev);
-- Şubedeki müşteri numarası -> ortak kart.
create table customer_branches (
  restaurant_id uuid not null references restaurants(id), local_id uuid not null, customer_id uuid not null references customers(id),
  balance int not null default 0, points int not null default 0, credit_limit int not null default 0, updated_at timestamptz not null default now(),
  primary key (restaurant_id, local_id), unique (restaurant_id, customer_id)
);
create index customer_branches_customer on customer_branches(customer_id);
alter table orders add column customer_id uuid;
create index orders_customer on orders(restaurant_id, customer_id) where customer_id is not null;
