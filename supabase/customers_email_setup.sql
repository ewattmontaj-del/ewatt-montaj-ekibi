-- Müşteri e-postasının teknik servis kaydıyla birlikte saklanması için nullable kolon.
-- Mevcut kayıtlar UPDATE edilmez; yalnızca yeni/düzenlenen kayıtlarda doldurulur.
alter table customers add column if not exists email text;
