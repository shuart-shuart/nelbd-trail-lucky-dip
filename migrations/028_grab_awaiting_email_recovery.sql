-- Track verified super-admin recipient recovery without reissuing a voucher.
BEGIN;
CREATE TABLE IF NOT EXISTS grab_awaiting_email_recovery_audit (
 draw_id uuid PRIMARY KEY REFERENCES draws(id),
 recovered_email text NOT NULL,
 recovered_by text NOT NULL,
 recovered_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
