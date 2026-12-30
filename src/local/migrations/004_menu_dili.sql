alter table categories add column name_en text not null default '';
alter table products add column name_en text not null default '', add column description text not null default '', add column description_en text not null default '';
