-- Yemek platformundan gelen siparişin restoran payındaki indirimi ve onaydan sonra gelen iptali.
alter table incoming_orders add column discount int not null default 0 check (discount >= 0),
  add column cancelled_at timestamptz, add column cancel_seen boolean not null default false;
