-- Track Goodie Bags handed over while the kiosk app was unavailable.
BEGIN;
CREATE TABLE IF NOT EXISTS goodie_bag_offline_handovers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 site text NOT NULL CHECK(site IN ('PDD','PS')),
 mobile_number text NOT NULL UNIQUE CHECK(mobile_number ~ '^[+]65[89][0-9]{7}$'),
 nickname text NOT NULL DEFAULT '',
 scenario text NOT NULL CHECK(scenario IN ('17_fresh','17_returning')),
 handover_at timestamptz NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 recorded_by text NOT NULL,
 note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 500)
);
CREATE TABLE IF NOT EXISTS goodie_bag_manual_notes (
 redemption_id uuid PRIMARY KEY REFERENCES goodie_bag_redemptions(id),
 handover_at timestamptz NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 recorded_by text NOT NULL,
 note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 500)
);
CREATE TABLE IF NOT EXISTS goodie_bag_phone_change_audit (
 id bigserial PRIMARY KEY,
 record_type text NOT NULL CHECK(record_type IN ('participant','offline')),
 record_id uuid NOT NULL,
 old_mobile text NOT NULL,
 new_mobile text NOT NULL,
 changed_by text NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
 changed_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
