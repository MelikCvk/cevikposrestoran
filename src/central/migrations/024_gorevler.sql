create table tasks (
  id uuid primary key default gen_random_uuid(), restaurant_id uuid not null references restaurants(id) on delete cascade, user_id uuid, title text not null, note text not null default '', due_day date,
  created_by text not null, status text not null default 'open' check (status in ('open', 'done', 'cancelled')), done_by text, done_note text not null default '', done_at timestamptz, created_at timestamptz not null default now()
);
create index tasks_branch on tasks(restaurant_id, status);
-- Firmanın uyarı sınırları; boşsa varsayılanlar geçerlidir.
alter table companies add column alert_rules jsonb not null default '{}';
