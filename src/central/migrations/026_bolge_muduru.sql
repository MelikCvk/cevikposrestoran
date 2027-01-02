-- Boşsa kullanıcı firmasının bütün şubelerini görür; doluysa (bölge müdürü) yalnız bunları.
alter table panel_users add column branch_ids uuid[];
