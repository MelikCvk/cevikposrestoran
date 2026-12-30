-- Devreden vergi matrahı yıl yıl saklanır; yeni yılın ücreti yazılınca eski yılınki kaybolmaz.
create table payroll_openings (user_id uuid not null references users(id), year int not null, base bigint not null check (base >= 0), primary key (user_id, year));
insert into payroll_openings select user_id, opening_year, opening_base from payroll_profiles where opening_year is not null;
alter table payroll_profiles drop column opening_year, drop column opening_base;
