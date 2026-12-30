-- Personel ve yetki -------------------------------------------------------
create table roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_owner boolean not null default false,
  permissions jsonb not null default '{}',
  discount_limit int not null default 100 check (discount_limit between 0 and 100)
);
create table users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role_id uuid not null references roles(id),
  active boolean not null default true
);
create unique index users_name on users(lower(name)) where active;
-- PIN bilgisi ayrı tabloda: bu tablo merkeze hiçbir zaman gönderilmez.
create table user_credentials (
  user_id uuid primary key references users(id),
  pin_hash text not null,
  failed_count int not null default 0,
  locked_until timestamptz
);
create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id),
  expires_at timestamptz not null
);
create table settings (key text primary key, value jsonb not null);

create table audit_log (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  business_day date not null,
  user_id uuid not null, user_name text not null,
  approver_id uuid, approver_name text,
  action text not null,
  order_id uuid,
  detail jsonb not null default '{}'
);
create index audit_day on audit_log(business_day);
create function protect_audit() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new is not distinct from old then return new; end if; -- yeniden aktarım
  raise exception 'İşlem kaydı değiştirilemez';
end $$;
create trigger audit_immutable before update or delete on audit_log for each row execute function protect_audit();

-- Yazıcılar ---------------------------------------------------------------
create table printers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  host text not null,
  port int not null default 9100,
  width int not null default 42 check (width in (32, 42, 48)),
  active boolean not null default true
);
create table print_jobs (
  id bigint generated always as identity primary key,
  printer_id uuid not null references printers(id),
  title text not null,
  lines jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  last_error text,
  created_at timestamptz not null default now(),
  next_try_at timestamptz not null default now()
);
create index print_pending on print_jobs(printer_id, id) where status = 'pending';

-- Kasa --------------------------------------------------------------------
create table cash_shifts (
  id uuid primary key default gen_random_uuid(),
  business_day date not null,
  opened_at timestamptz not null default now(), opened_by uuid not null references users(id),
  opening_amount int not null check (opening_amount >= 0),
  closed_at timestamptz, closed_by uuid references users(id),
  expected_cash int, counted_cash int, note text not null default ''
);
create unique index one_open_shift on cash_shifts((true)) where closed_at is null;
create table cash_movements (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references cash_shifts(id),
  kind text not null check (kind in ('in', 'out')),
  amount int not null check (amount > 0),
  reason text not null,
  user_id uuid not null references users(id),
  created_at timestamptz not null default now()
);

-- Mevcut tablolara ekler ----------------------------------------------------
alter table categories add column printer_id uuid references printers(id);
alter table products add column options jsonb not null default '[]';
alter table dining_tables add column active boolean not null default true;

alter table orders
  alter column table_id drop not null,
  add column type text not null default 'table' check (type in ('table', 'takeaway')),
  add column discount_kind text check (discount_kind in ('percent', 'amount')),
  add column discount_value int not null default 0 check (discount_value >= 0),
  add column discount_reason text,
  add column subtotal int, add column discount_amount int, add column total int, -- kapanışta yazılır
  add column opened_by uuid references users(id),
  add column closed_by uuid references users(id),
  drop constraint orders_status_check,
  add constraint orders_status_check check (status in ('open', 'paid', 'cancelled', 'merged', 'refunded'));
create index orders_day on orders(business_day);

alter table order_items
  add column options jsonb not null default '[]',
  add column created_by uuid references users(id),
  drop constraint order_items_status_check,
  add constraint order_items_status_check check (status in ('active', 'void', 'comp'));

-- İade, eksi tutarlı ayrı bir satırdır; ilk ödeme hiç değiştirilmez.
alter table payments
  add column shift_id uuid references cash_shifts(id),
  add column created_by uuid references users(id),
  add column refund_of uuid unique references payments(id),
  add column reason text,
  drop constraint payments_amount_check,
  add constraint payments_amount_check check ((refund_of is null and amount > 0) or (refund_of is not null and amount < 0));

create function order_totals(oid uuid, out subtotal int, out discount int, out total int, out paid int)
language sql stable as $$
  select s.sub, d.disc, s.sub - d.disc, p.paid
  from orders o,
    lateral (select coalesce(sum(unit_price * qty), 0)::int sub from order_items where order_id = o.id and status = 'active') s,
    lateral (select case o.discount_kind when 'percent' then round(s.sub * o.discount_value / 100.0)::int
      when 'amount' then least(o.discount_value, s.sub) else 0 end disc) d,
    lateral (select coalesce(sum(amount), 0)::int paid from payments where order_id = o.id) p
  where o.id = oid
$$;

create trigger sync_roles after insert or update on roles for each row execute function enqueue_change();
create trigger sync_users after insert or update on users for each row execute function enqueue_change();
create trigger sync_audit after insert or update on audit_log for each row execute function enqueue_change();
create trigger sync_shifts after insert or update on cash_shifts for each row execute function enqueue_change();
create trigger sync_movements after insert or update on cash_movements for each row execute function enqueue_change();

insert into roles(name, is_owner, discount_limit, permissions) values
  ('Sahip', true, 100, '{}'),
  ('Müdür', false, 100, '{"order":"allow","void_new":"allow","void_sent":"allow","table_move":"allow","discount":"allow","comp":"allow","payment":"allow","refund":"allow","shift":"allow","cash_movement":"allow","menu":"allow","tables":"allow","reports":"allow"}'),
  ('Kasiyer', false, 10, '{"order":"allow","void_new":"allow","void_sent":"approve","table_move":"allow","discount":"allow","comp":"approve","payment":"allow","refund":"approve","shift":"allow","cash_movement":"allow","menu":"deny","tables":"deny","reports":"deny"}'),
  ('Garson', false, 0, '{"order":"allow","void_new":"allow","void_sent":"approve","table_move":"allow","discount":"deny","comp":"deny","payment":"deny","refund":"deny","shift":"deny","cash_movement":"deny","menu":"deny","tables":"deny","reports":"deny"}'),
  ('Mutfak', false, 0, '{}');

-- Önceki sürümde kapanan adisyonların toplamlarını doldur (raporlar bu kolonları kullanır).
update orders o set subtotal = t.subtotal, discount_amount = t.discount, total = t.total
from (select x.id, y.* from orders x, lateral order_totals(x.id) y where x.status = 'paid') t where t.id = o.id;
