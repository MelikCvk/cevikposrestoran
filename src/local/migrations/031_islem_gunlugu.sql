-- İşlem günlüğü: denetim kaydına (audit_log) girmeyen her değişiklik burada tutulur. Yalnız şubede kalır, 400 gün saklanır.
create table activity_log (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default clock_timestamp(),
  business_day date not null,
  user_id uuid, user_name text not null,
  device text not null default '',
  area text not null, title text not null, detail text not null default '',
  order_id uuid, customer_id uuid
);
create index activity_at on activity_log(at desc);
create index activity_order on activity_log(order_id) where order_id is not null;
create index audit_at on audit_log(at desc);
create index audit_order on audit_log(order_id) where order_id is not null;
create function protect_activity() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.at < now() - interval '400 days' then return old; end if;
  raise exception 'İşlem kaydı değiştirilemez';
end $$;
create trigger activity_immutable before update or delete on activity_log for each row execute function protect_activity();
