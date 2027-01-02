-- Puan ve veresiye firmanın bütün şubelerinde ortak kullanılabilir; firma isterse açar.
alter table companies add column share_points boolean not null default false, add column share_credit boolean not null default false;
