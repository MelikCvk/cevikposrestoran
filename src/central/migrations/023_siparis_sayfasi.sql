-- Firmanın tek sipariş sayfası (/s/<adres>) ve şubelerin orada görünen bilgileri.
alter table companies add column web_slug text, add column web_open boolean not null default false, add column web_title text not null default '', add column web_note text not null default '';
create unique index companies_web_slug on companies(web_slug) where web_slug is not null;
alter table restaurants add column web_address text not null default '', add column web_phone text not null default '', add column web_areas text not null default '',
  add column web_from time, add column web_to time, add column web_min int not null default 0 check (web_min >= 0), add column web_listed boolean not null default true;
