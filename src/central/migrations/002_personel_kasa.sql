-- Yeni kolonlar boş geçilebilir: eski sürümdeki şubeler de veri göndermeye devam eder.
alter table restaurants add column app_version text;
alter table products add column options jsonb;
alter table dining_tables add column active boolean;
alter table orders alter column table_id drop not null,
  add column type text, add column discount_kind text, add column discount_value int, add column discount_reason text,
  add column subtotal int, add column discount_amount int, add column total int,
  add column opened_by uuid, add column closed_by uuid;
alter table order_items add column options jsonb, add column created_by uuid;
alter table payments add column shift_id uuid, add column created_by uuid, add column refund_of uuid, add column reason text;

create table roles (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  name text not null, is_owner boolean not null, permissions jsonb not null, discount_limit int not null,
  primary key (restaurant_id, id)
);
create table users (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  name text not null, role_id uuid not null, active boolean not null,
  primary key (restaurant_id, id)
);
create table audit_log (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  at timestamptz not null, business_day date not null, user_id uuid not null, user_name text not null,
  approver_id uuid, approver_name text, action text not null, order_id uuid, detail jsonb not null,
  primary key (restaurant_id, id)
);
create index audit_day on audit_log(business_day, restaurant_id);
create table cash_shifts (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  business_day date not null, opened_at timestamptz not null, opened_by uuid not null, opening_amount int not null,
  closed_at timestamptz, closed_by uuid, expected_cash int, counted_cash int, note text not null,
  primary key (restaurant_id, id)
);
create index shifts_day on cash_shifts(business_day, restaurant_id);
create table cash_movements (
  restaurant_id uuid not null references restaurants(id), id uuid not null, version bigint not null,
  shift_id uuid not null, kind text not null, amount int not null, reason text not null, user_id uuid not null,
  created_at timestamptz not null,
  primary key (restaurant_id, id)
);
