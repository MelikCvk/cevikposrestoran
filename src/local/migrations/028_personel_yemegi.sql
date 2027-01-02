-- Personel yemeği: adisyona indirim olarak yazılır, kimin hakkından düştüğü burada durur.
create table staff_meals (order_id uuid primary key references orders(id) on delete cascade, user_id uuid not null references users(id));
create index staff_meals_user on staff_meals(user_id);
-- Satış hedefini tutturana ödül. target_month: ödülün ait olduğu ay; aynı aya iki kez yazılamaz.
alter table staff_terms add column target_bonus int not null default 0 check (target_bonus >= 0);
alter table staff_payments add column target_month date;
create unique index staff_payments_target on staff_payments(user_id, target_month) where target_month is not null;
