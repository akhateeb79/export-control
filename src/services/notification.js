'use strict';

const { ApiError } = require('../../api/errors');
const { writeAudit } = require('../../api/audit');
const { createNotificationDelivery } = require('./notification-delivery');

const STATE_EVENT_PREFIX = 'CASE_STATE_';

function createNotificationService({ dispatch } = {}) {
  const delivery = dispatch || createNotificationDelivery().deliver;

  async function claimRateLimit(client, tenantId, eventType, windowHours) {
    const lockKey = `notification-rate:${tenantId || 'GLOBAL'}:${eventType}`;
    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`, [lockKey]);
    const current = await client.query(
      `SELECT last_sent_at, sent_count
         FROM notification_rate_limits
        WHERE tenant_id IS NOT DISTINCT FROM $1::uuid
          AND finding_type = $2::text
          AND channel = 'EMAIL'
        FOR UPDATE`,
      [tenantId, eventType]
    );
    const row = current.rows[0];
    const withinWindow = row?.last_sent_at
      && new Date(row.last_sent_at).getTime() > Date.now() - windowHours * 60 * 60 * 1000;
    if (withinWindow) {
      const sentCount = Number(row.sent_count || 0) + 1;
      await client.query(
        `UPDATE notification_rate_limits
            SET sent_count = $3
          WHERE tenant_id IS NOT DISTINCT FROM $1::uuid
            AND finding_type = $2::text
            AND channel = 'EMAIL'`,
        [tenantId, eventType, sentCount]
      );
      console.log(`Rate limited: ${eventType} for tenant ${tenantId}`);
      return { allowed: false, sent_count: sentCount };
    }
    if (row) {
      await client.query(
        `UPDATE notification_rate_limits
            SET last_sent_at = now(), window_start = now(), sent_count = 1
          WHERE tenant_id IS NOT DISTINCT FROM $1::uuid
            AND finding_type = $2::text
            AND channel = 'EMAIL'`,
        [tenantId, eventType]
      );
    } else {
      await client.query(
        `INSERT INTO notification_rate_limits (
           tenant_id, event_type, finding_type, channel, last_sent_at, window_start, sent_count
         ) VALUES ($1::uuid, $2::varchar, $2::text, 'EMAIL', now(), now(), 1)`,
        [tenantId, eventType]
      );
    }
    return { allowed: true, sent_count: 1 };
  }
  async function notifyTransition(client, {
    tenantId, caseId, fromState, toState, actor, metadata = {}
  }) {
    if (!tenantId || !caseId || !fromState || !toState) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['tenantId', 'caseId', 'fromState', 'toState'] });
    }
    const rules = await client.query(
      `SELECT id, event_code, recipient_rule, channels, template_key, is_urgent
         FROM notification_rules
        WHERE is_active = TRUE
          AND event_code IN ('CASE_STATE_CHANGED', $1)
        ORDER BY id`,
      [`${STATE_EVENT_PREFIX}${toState}`]
    );
    const notifications = [];
    for (const rule of rules.rows) {
      for (const channel of rule.channels) {
        const message = {
          rule_id: rule.id,
          event_code: rule.event_code,
          recipient_rule: rule.recipient_rule,
          channel,
          template_key: rule.template_key,
          urgent: rule.is_urgent,
          tenant_id: tenantId,
          case_id: caseId,
          from_state: fromState,
          to_state: toState,
          actor: actor || null,
          metadata
        };
        let deliveryResult;
        try {
          deliveryResult = await delivery(message, client);
        } catch (error) {
          await writeAudit(client, {
            tenantId,
            caseId,
            eventType: 'NOTIFICATION_DELIVERY',
            actorType: 'SYSTEM',
            afterState: {
              event_code: message.event_code,
              channel,
              status: 'FAILED',
              recipients: [],
              error: error.message
            }
          });
          throw error;
        }
        await writeAudit(client, {
          tenantId,
          caseId,
          eventType: 'NOTIFICATION_DELIVERY',
          actorType: 'SYSTEM',
          afterState: {
            event_code: message.event_code,
            channel,
            status: deliveryResult.delivered ? 'SENT' : 'FALLBACK',
            recipients: deliveryResult.recipients || [],
            message_id: deliveryResult.message_id || null
          }
        });
        notifications.push({ ...message, delivery: deliveryResult });
      }
    }
    const caseResult = await client.query(
      `SELECT case_ref FROM compliance_cases WHERE id = $1 AND tenant_id = $2`,
      [caseId, tenantId]
    );
    const caseRef = caseResult.rows[0]?.case_ref || caseId;
    const severity = ['BLOCKED', 'SCREENING_REVIEW', 'AWAITING_CECO_REVIEW'].includes(toState) ? 'HIGH' : 'MEDIUM';
    await client.query(
      `INSERT INTO notification_events (
         tenant_id, user_id, case_id, event_code, title, body, severity, metadata
       )
       SELECT $1, u.id, $2, $3, $4, $5, $6, $7::jsonb
         FROM users u
        WHERE u.tenant_id = $1
          AND u.status = 'ACTIVE'
          AND u.role = ANY($8::text[])`,
      [
        tenantId,
        caseId,
        `${STATE_EVENT_PREFIX}${toState}`,
        `Case ${caseRef} status changed`,
        `${caseRef} moved from ${fromState} to ${toState}.`,
        severity,
        JSON.stringify({ from_state: fromState, to_state: toState, ...metadata }),
        ['COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN', 'COMPLIANCE_VIEWER']
      ]
    );
    return notifications;
  }

  async function notifySuperAdminDigest(client, { findings, digestDate }) {
    if (!findings?.length) return { sent: false, reason: 'NO_FINDINGS' };
    const ruleResult = await client.query(
      `SELECT id, recipient_rule, template_key, is_urgent
         FROM notification_rules
        WHERE is_active = TRUE
          AND event_code = 'AUDIT_FINDING_DAILY_DIGEST'
          AND 'EMAIL' = ANY(channels)
        ORDER BY id
        LIMIT 1`
    );
    if (!ruleResult.rows[0]) return { sent: false, reason: 'NO_ACTIVE_DIGEST_RULE' };
    const rate = await claimRateLimit(client, null, 'SUPER_ADMIN_DAILY_DIGEST', 24);
    console.log(JSON.stringify({
      type: 'notification_rate_limit',
      tenant_id: null,
      event_type: 'SUPER_ADMIN_DAILY_DIGEST',
      allowed: rate.allowed,
      sent_count_today: rate.sent_count_today
    }));
    if (!rate.allowed) return { sent: false, reason: 'RATE_LIMITED' };
    const digest = findings.map((finding) =>
      `${finding.tenant_id}: ${finding.finding_type} (${finding.severity}) — ${finding.recommendation}`
    ).join('\n');
    const result = await delivery({
      rule_id: ruleResult.rows[0].id,
      recipient_rule: ruleResult.rows[0].recipient_rule,
      template_key: ruleResult.rows[0].template_key,
      urgent: ruleResult.rows[0].is_urgent,
      channel: 'EMAIL',
      tenant_id: null,
      global_recipient: true,
      digest,
      digestDate
    }, client);
    await writeAudit(client, {
      tenantId: null,
      eventType: 'NOTIFICATION_DELIVERY',
      actorType: 'SYSTEM',
      afterState: { event_code: 'AUDIT_FINDING_DAILY_DIGEST', channel: 'EMAIL', status: result.delivered ? 'SENT' : 'FALLBACK', recipients: result.recipients || [] }
    });
    return { sent: result.delivered, recipients: result.recipients || [] };
  }

  async function notifyRetentionWarning(client, {
    tenantId, tableName, recordCount, oldestRecordAt
  }) {
    const rules = await client.query(
      `SELECT id, event_code, recipient_rule, channels, template_key, is_urgent
         FROM notification_rules
        WHERE is_active = TRUE
          AND event_code = 'RETENTION_WARNING'
          AND 'IN_APP' = ANY(channels)
        ORDER BY id`
    );
    const notifications = [];
    for (const rule of rules.rows) {
      const message = {
        rule_id: rule.id,
        event_code: rule.event_code,
        recipient_rule: rule.recipient_rule,
        channel: 'IN_APP',
        template_key: rule.template_key,
        urgent: rule.is_urgent,
        tenant_id: tenantId,
        table_name: tableName,
        record_count: recordCount,
        oldest_record_at: oldestRecordAt
      };
      const deliveryResult = await delivery(message, client);
      await writeAudit(client, {
        tenantId,
        eventType: 'NOTIFICATION_DELIVERY',
        actorType: 'SYSTEM',
        afterState: {
          event_code: message.event_code,
          channel: 'IN_APP',
          status: deliveryResult.delivered ? 'SENT' : 'FALLBACK',
          recipients: deliveryResult.recipients || [],
          table_name: tableName
        }
      });
      notifications.push({ ...message, delivery: deliveryResult });
    }
    return notifications;
  }

  async function notifyAuditFinding(client, { tenantId, finding }) {
    if (!tenantId || !finding?.severity || !finding?.id) {
      throw new ApiError(400, 'VALIDATION_FAILED', { fields: ['tenantId', 'finding'] });
    }
    const rules = await client.query(
      `SELECT id, event_code, recipient_rule, channels, template_key, is_urgent
         FROM notification_rules
        WHERE is_active = TRUE
          AND event_code = $1
        ORDER BY id`,
      [`AUDIT_FINDING_${finding.severity}`]
    );
    const emailRules = rules.rows.filter((rule) =>
      rule.channels.includes('EMAIL') && rule.recipient_rule !== 'ROLE:SUPER_ADMIN'
    );
    const emailRuleId = emailRules[0]?.id;
    let emailAllowed = false;
    if (emailRules.length) {
      const rate = await claimRateLimit(client, tenantId, finding.finding_type, 6);
      emailAllowed = rate.allowed;
      console.log(JSON.stringify({
        type: 'notification_rate_limit',
        tenant_id: tenantId,
        event_type: finding.finding_type,
        allowed: rate.allowed,
        sent_count: rate.sent_count
      }));
      if (!rate.allowed) {
        await writeAudit(client, {
          tenantId,
          eventType: 'NOTIFICATION_RATE_LIMIT',
          actorType: 'SYSTEM',
          afterState: { event_type: finding.finding_type, channel: 'EMAIL', status: 'SUPPRESSED' },
          rationale: 'One email per finding type per tenant is permitted in each six-hour window.'
        });
      }
    }
    const notifications = [];
    for (const rule of rules.rows) {
      for (const channel of rule.channels) {
        if (channel === 'EMAIL' && (!emailAllowed || rule.id !== emailRuleId)) continue;
        const message = {
          rule_id: rule.id,
          event_code: rule.event_code,
          recipient_rule: rule.recipient_rule,
          channel,
          template_key: rule.template_key,
          urgent: rule.is_urgent,
          tenant_id: tenantId,
          finding_id: finding.id,
          finding_type: finding.finding_type,
          severity: finding.severity,
          affected_count: finding.affected_count,
          affected_case_refs: finding.affected_case_refs,
          recommendation: finding.recommendation,
          detail: finding.detail
        };
        let deliveryResult;
        try {
          deliveryResult = await delivery(message, client);
        } catch (error) {
          await writeAudit(client, {
            tenantId,
            eventType: 'NOTIFICATION_DELIVERY',
            actorType: 'SYSTEM',
            afterState: {
              event_code: message.event_code,
              channel,
              status: 'FAILED',
              recipients: [],
              error: error.message,
              finding_id: finding.id
            }
          });
          throw error;
        }
        await writeAudit(client, {
          tenantId,
          eventType: 'NOTIFICATION_DELIVERY',
          actorType: 'SYSTEM',
          afterState: {
            event_code: message.event_code,
            channel,
            status: deliveryResult.delivered ? 'SENT' : 'FALLBACK',
            recipients: deliveryResult.recipients || [],
            message_id: deliveryResult.message_id || null,
            finding_id: finding.id
          }
        });
        notifications.push({ ...message, delivery: deliveryResult });
      }
    }
    return notifications;
  }

  async function notifyRecommendedActions(client, { tenantId, caseId, count, actions = [] }) {
    if (!tenantId || !caseId || !count) return [];
    const caseResult = await client.query(
      `SELECT case_ref FROM compliance_cases WHERE id = $1 AND tenant_id = $2`,
      [caseId, tenantId]
    );
    const caseRef = caseResult.rows[0]?.case_ref || caseId;
    const title = `${count} immediate compliance action${count === 1 ? '' : 's'} required`;
    const body = `${caseRef}: ${actions.map((item) => item.title).join('; ')}`;
    await client.query(
      `INSERT INTO notification_events (
         tenant_id, user_id, case_id, event_code, title, body, severity, metadata
       )
       SELECT $1, u.id, $2, 'RECOMMENDED_ACTION_IMMEDIATE', $3, $4, 'CRITICAL', $5::jsonb
         FROM users u
        WHERE u.tenant_id = $1
          AND u.status = 'ACTIVE'
          AND u.role = ANY($6::text[])`,
      [
        tenantId, caseId, title, body,
        JSON.stringify({ action_count: count, action_ids: actions.map((item) => item.id) }),
        ['CECO', 'COMPLIANCE_OFFICER', 'COMPLIANCE_ADMIN']
      ]
    );
    const rules = await client.query(
      `SELECT id, recipient_rule, channels, template_key, is_urgent
         FROM notification_rules
        WHERE event_code = 'RECOMMENDED_ACTION_IMMEDIATE'
          AND is_active = TRUE`
    );
    for (const rule of rules.rows) {
      if (process.env.SMTP_ENABLED !== 'true' || !rule.channels.includes('EMAIL')) continue;
      const rate = await claimRateLimit(client, tenantId, 'RECOMMENDED_ACTION_IMMEDIATE', 6);
      if (!rate.allowed) continue;
      const deliveryResult = await delivery({
        rule_id: rule.id,
        event_code: 'RECOMMENDED_ACTION_IMMEDIATE',
        recipient_rule: rule.recipient_rule,
        channel: 'EMAIL',
        template_key: rule.template_key,
        urgent: rule.is_urgent,
        tenant_id: tenantId,
        case_id: caseId,
        title,
        body,
        metadata: { action_count: count, action_ids: actions.map((item) => item.id) }
      }, client);
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'NOTIFICATION_DELIVERY',
        actorType: 'SYSTEM',
        afterState: {
          event_code: 'RECOMMENDED_ACTION_IMMEDIATE',
          channel: 'EMAIL',
          status: deliveryResult.delivered ? 'SENT' : 'FALLBACK',
          recipients: deliveryResult.recipients || []
        }
      });
    }
    await writeAudit(client, {
      tenantId,
      caseId,
      eventType: 'RECOMMENDED_ACTION_NOTIFICATION',
      actorType: 'SYSTEM',
      afterState: { action_count: count, severity: 'CRITICAL' }
    });
    return { delivered: true, channel: 'IN_APP', count };
  }

  return {
    notifyTransition,
    notifyAuditFinding,
    notifyRecommendedActions,
    notifySuperAdminDigest,
    notifyRetentionWarning
  };
}

module.exports = { createNotificationService };