-- main: kasa bilgisayarı, till: ek kasa, mobile: garson terminali, kitchen: mutfak ekranı
alter table devices add column kind text not null default 'till' check (kind in ('main', 'till', 'mobile', 'kitchen'));
update devices set kind = case when token_hash = 'ana' then 'main' when name ~ '^(Android|iPhone|iPad)' then 'mobile' else 'till' end;
