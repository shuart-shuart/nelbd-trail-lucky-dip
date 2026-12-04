BEGIN;
ALTER TABLE goodie_bag_merch_consolations ALTER COLUMN merch_second DROP NOT NULL;
COMMIT;
