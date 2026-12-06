BEGIN;
ALTER TABLE goodie_bag_merch_consolations
  ALTER COLUMN merch_first DROP NOT NULL,
  DROP CONSTRAINT IF EXISTS goodie_bag_consolation_requires_reward;
ALTER TABLE goodie_bag_merch_consolations
  ADD CONSTRAINT goodie_bag_consolation_requires_reward
  CHECK (
    merch_first IS NOT NULL OR (
      merch_second IS NULL AND merch_third IS NULL
      AND grab_award_draw_id IS NOT NULL AND grab_recipient_email IS NOT NULL
    )
  );
COMMIT;
