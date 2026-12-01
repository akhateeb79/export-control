BEGIN;

-- Extend the previously introduced table additively to the verified contract.
-- tenant_id remains UUID because tenants.id is UUID in this schema.
ALTER TABLE notification_rate_limits
  ADD COLUMN IF NOT EXISTS id BIGSERIAL,
  ADD COLUMN IF NOT EXISTS finding_type TEXT,
  ADD COLUMN IF NOT EXISTS channel TEXT,
  ADD COLUMN IF NOT EXISTS window_start TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sent_count INTEGER NOT NULL DEFAULT 1;

UPDATE notification_rate_limits
   SET finding_type = COALESCE(finding_type, event_type),
       channel = COALESCE(channel, 'EMAIL'),
       window_start = COALESCE(window_start, last_sent_at);

ALTER TABLE notification_rate_limits
  ALTER COLUMN finding_type SET NOT NULL,
  ALTER COLUMN channel SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'notification_rate_limits_pkey'
  ) THEN
    ALTER TABLE notification_rate_limits
      ADD CONSTRAINT notification_rate_limits_pkey PRIMARY KEY (id);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS notification_rate_limits_tenant_finding_channel
  ON notification_rate_limits (tenant_id, finding_type, channel);

COMMIT;