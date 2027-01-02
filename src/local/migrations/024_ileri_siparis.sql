-- İleri saatli web siparişi: onaylanınca bekler (planned), saatinden önce mutfağa kendiliğinden düşer.
alter table incoming_orders drop constraint incoming_orders_status_check, add constraint incoming_orders_status_check check (status in ('pending', 'planned', 'accepted', 'rejected'));
alter table incoming_orders add column due_at timestamptz, add column planned_by uuid references users(id);
create index incoming_planned on incoming_orders(due_at) where status = 'planned';
