-- Siparişi kendisi gönderen platformlarda (Getir) restoran, platformun verdiği kimlikle bulunur.
ALTER TABLE platform_links ADD COLUMN external_id text;
CREATE UNIQUE INDEX platform_links_external ON platform_links(platform, external_id);
