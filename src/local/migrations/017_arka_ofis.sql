-- Arka ofis kilidi: PIN'i girilen yetkili ve kilidin süresi oturumda durur.
alter table sessions add column office_user_id uuid references users(id) on delete set null, add column office_until timestamptz;
