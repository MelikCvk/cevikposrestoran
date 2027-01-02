-- Müşteri kartlarının merkezle eşitlenmesi. base: merkezin bildiği son hal; ondan farklı alanlar gönderilmeyi bekler.
create table customer_sync (
  customer_id uuid primary key references customers(id), central_id uuid unique, base jsonb,
  erased boolean not null default false, erase_wanted boolean not null default false
);
-- Yalnız ekleme yapılır: eşitleme, satışın kilidini beklemez ve bekletmez.
create table customer_changes (seq bigint generated always as identity primary key, customer_id uuid not null);
create index customer_changes_customer on customer_changes(customer_id);

create function touch_customer() returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('pos.from_central', true), '') <> '1' then
    insert into customer_changes(customer_id) values ((to_jsonb(new)->>tg_argv[0])::uuid);
  end if;
  return null;
end $$;
create trigger crm_customers after insert or update on customers for each row execute function touch_customer('id');
create trigger crm_addresses after insert or update on customer_addresses for each row execute function touch_customer('customer_id');
create trigger crm_ledger after insert on customer_ledger for each row execute function touch_customer('customer_id');
create trigger crm_points after insert on points_ledger for each row execute function touch_customer('customer_id');
create trigger crm_order_new after insert on orders for each row when (new.customer_id is not null) execute function touch_customer('customer_id');
create trigger crm_order_customer after update of customer_id on orders for each row when (new.customer_id is not null and new.customer_id is distinct from old.customer_id) execute function touch_customer('customer_id');

-- Siparişle yalnız müşteri numarası gider; ad, telefon ve adres gitmez. Ortak CRM kapalıysa numara da gitmez.
create or replace function enqueue_order() returns trigger language plpgsql as $$
declare doc jsonb := to_jsonb(new) - array['customer_label', 'phone', 'address', 'delivery_note', 'voucher_id'];
begin
  if exists (select 1 from settings where key = 'crm_central' and value = 'false') then doc := doc - 'customer_id'; end if;
  insert into outbox(entity, entity_id, payload) values ('orders', new.id, doc);
  return null;
end $$;

insert into customer_sync(customer_id, erased) select id, true from customers where name = 'Silinen müşteri' and not active and phone is null;
insert into customer_changes(customer_id) select id from customers where id not in (select customer_id from customer_sync);
update orders set id = id where customer_id is not null;
