BEGIN;
ALTER TABLE goodie_bag_offline_handovers ADD COLUMN IF NOT EXISTS contact_email text;
ALTER TABLE goodie_bag_manual_notes ADD COLUMN IF NOT EXISTS contact_email text;
CREATE TABLE IF NOT EXISTS lucky_dip_phone_change_audit (
 id bigserial PRIMARY KEY,
 participant_id uuid NOT NULL REFERENCES participants(id),
 ticket_number text NOT NULL,
 old_mobile text NOT NULL,
 new_mobile text NOT NULL,
 changed_by text NOT NULL,
 reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
 changed_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
