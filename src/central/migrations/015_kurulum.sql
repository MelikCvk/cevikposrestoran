-- Windows kurulum dosyası panelden yüklenir ve oradan indirilir. Son üç sürüm tutulur, yedeğe girmez.
create table installers (version text primary key, file_name text not null, sha256 text not null, data bytea not null, created_at timestamptz not null default now());
alter table installers alter column data set storage external;
