-- Bir firmanın bir veya çok şubesi olur. Eski şubelerin her biri kendi adıyla ayrı firma olur; panelden birleştirilir.
create table companies (
  id uuid primary key default gen_random_uuid(), name text not null, legal_name text not null default '', tax_no text not null default '', tax_office text not null default '',
  contact text not null default '', phone text not null default '', address text not null default '', active boolean not null default true, created_at timestamptz not null default now()
);
insert into companies(id, name, contact, active) select id, name, contact, active from restaurants;
alter table restaurants add column company_id uuid references companies(id);
update restaurants set company_id = id;
alter table restaurants alter column company_id set not null;
create index restaurants_company on restaurants(company_id);
-- Patron bir firmaya bağlanırsa sonradan açılan şubeleri de görür.
create table owner_companies (owner_id uuid not null references owners(id) on delete cascade, company_id uuid not null references companies(id) on delete cascade, primary key (owner_id, company_id));
create view owner_branches as select owner_id, restaurant_id from owner_restaurants
  union select o.owner_id, r.id from owner_companies o join restaurants r on r.company_id = o.company_id;
-- Dolu ise panel kullanıcısı yalnız bu firmayı görür (firmanın kendi merkez ofisi).
alter table panel_users add column company_id uuid references companies(id);
