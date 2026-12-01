BEGIN;

-- Emergency safety hold: email delivery stays disabled until tenant-user
-- recipient resolution has been verified in production.
UPDATE notification_rules
   SET is_active = FALSE
 WHERE 'EMAIL' = ANY(channels);

-- Notification rules resolve recipients by tenant-scoped role, never by an
-- address embedded in seed data.
UPDATE notification_rules rules
   SET recipient_rule = 'ROLE:' || users.role
  FROM users
 WHERE lower(rules.recipient_rule) = lower(users.email)
    AND users.status = 'ACTIVE';

COMMIT;