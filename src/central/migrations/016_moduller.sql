-- Temel modüller de şube şube açılıp kapanır. base: fiyatı 0 iken ücretsiz verilebilir.
alter table price_items add column base boolean not null default false;
insert into price_items(key, kind, name, sort, base) values
  ('crm', 'module', 'Müşteri (CRM) ve sadakat', 5, true), ('delivery', 'module', 'Paket servis', 6, true), ('reservations', 'module', 'Rezervasyon', 7, true),
  ('finance', 'module', 'Alış ve gider', 8, true), ('staff', 'module', 'Personel, vardiya ve bordro', 9, true);
alter table branch_modules drop constraint branch_modules_price_check, add check (price >= 0);
-- Daha önce satış yapılmış şubelerde hiçbir şey kapanmaz.
insert into branch_modules(restaurant_id, key, price, bill_from) select r.id, p.key, 0, current_date from restaurants r cross join price_items p where r.device_rights is not null and p.base;
