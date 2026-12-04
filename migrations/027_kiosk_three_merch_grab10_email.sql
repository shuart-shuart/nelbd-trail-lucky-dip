BEGIN;
ALTER TABLE goodie_bag_merch_consolations
  ADD COLUMN IF NOT EXISTS merch_third text REFERENCES prizes(id),
  ADD COLUMN IF NOT EXISTS grab_recipient_email text,
  ADD COLUMN IF NOT EXISTS grab_award_draw_id uuid REFERENCES draws(id);
CREATE UNIQUE INDEX IF NOT EXISTS goodie_bag_consolations_grab_draw_unique
  ON goodie_bag_merch_consolations(grab_award_draw_id)
  WHERE grab_award_draw_id IS NOT NULL;
COMMIT;
