-- Merkezden veya müdürden gelen görevler. Merkezden gelenin sonucu geri bildirilir.
create table tasks (
  id uuid primary key default gen_random_uuid(), title text not null, note text not null default '', user_id uuid references users(id), due_day date,
  central boolean not null default false, created_by text not null, status text not null default 'open' check (status in ('open', 'done')),
  done_by text, done_note text not null default '', done_at timestamptz, reported boolean not null default false, created_at timestamptz not null default now()
);
create index tasks_open on tasks(status, due_day);
alter table checklists add column created_at timestamptz not null default now();
