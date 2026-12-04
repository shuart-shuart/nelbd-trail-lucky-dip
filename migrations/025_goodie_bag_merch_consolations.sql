BEGIN;
CREATE TABLE IF NOT EXISTS goodie_bag_merch_consolations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 site text NOT NULL CHECK(site IN ('PDD','PS')),
 mobile_number text NOT NULL UNIQUE CHECK(mobile_number ~ '^[+]65[89][0-9]{7}$'),
 nickname text NOT NULL DEFAULT '',
 draw_id uuid REFERENCES draws(id),
 scenario text NOT NULL CHECK(scenario IN ('17_fresh','17_returning')),
 merch_first text NOT NULL REFERENCES prizes(id),
 merch_second text NOT NULL REFERENCES prizes(id),
 handed_over_at timestamptz NOT NULL DEFAULT now(),
 recorded_at timestamptz NOT NULL DEFAULT now(),
 recorded_by text NOT NULL,
 note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 500)
);
CREATE INDEX IF NOT EXISTS goodie_bag_merch_consolations_time ON goodie_bag_merch_consolations(handed_over_at DESC);
COMMIT;
