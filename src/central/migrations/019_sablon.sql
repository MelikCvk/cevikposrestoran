-- Firmanın ana menüsü. Şubeler bir şablona bağlanır; şablon "Şubelere gönder" denince iletilir.
create table menu_templates (
  id uuid primary key default gen_random_uuid(), company_id uuid not null references companies(id) on delete cascade, name text not null,
  categories jsonb not null default '[]', updated_at timestamptz not null default now(), published_at timestamptz
);
create unique index menu_templates_name on menu_templates(company_id, lower(name));
alter table restaurants add column template_id uuid references menu_templates(id) on delete set null,
  add column recipes jsonb; -- şubenin kendi reçeteleri, adla: [{product, items: [{name, unit, qty}]}]
