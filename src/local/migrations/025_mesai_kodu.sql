-- Karekodla mesai: ekranda değişen kodu imzalayan anahtar. Ayarlar herkese açık olduğu için ayrı tabloda durur.
create table clock_keys (only_one boolean primary key default true check (only_one), key text not null);
insert into clock_keys(key) values (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));
