'use strict';

const { callAIAgent, extractJson } = require('../../api/services/aiClient');
const { writeAudit } = require('../../api/audit');
const { beginTenantTransaction, uuidV7 } = require('../../api/db');
const { createNotificationService } = require('./notification');

function parseAgentJson(text) {
  try {
    return extractJson(text);
  } catch {
    const error = new Error('Model output was not valid JSON');
    error.code = 'MODEL_OUTPUT_INVALID';
    throw error;
  }
}

const FINDING_TYPES = new Set([
  'STUCK_CASES',
  'SCREENING_HIT_SPIKE',
  'CLASSIFICATION_CONFIDENCE_DRIFT',
  'LIST_VERSION_GAP',
  'LICENCE_EXCEPTION_OVERUSE',
  'CECO_REVIEW_BACKLOG',
  'ICP_CRITERION_DEGRADED'
]);
const SEVERITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

function providerError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function withTenantTransaction(poolOrClient, tenantId, operation) {
  const ownsClient = typeof poolOrClient.connect === 'function';
  const client = ownsClient ? await poolOrClient.connect() : poolOrClient;
  try {
    await beginTenantTransaction(client, tenantId);
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
      [tenantId]
    );
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    if (ownsClient) client.release();
  }
}

async function aggregatePortfolio(client, tenantId) {
  const thresholdResult = await client.query(
    `SELECT COALESCE(tt.value, td.platform_default) AS value
       FROM threshold_definitions td
       LEFT JOIN tenant_thresholds tt
         ON tt.code = td.code AND tt.tenant_id = $1
      WHERE td.code = 'CASE_STUCK_HOURS'`,
    [tenantId]
  );
  if (!thresholdResult.rows[0]) {
    throw providerError('THRESHOLD_CONFIGURATION_UNAVAILABLE', 'CASE_STUCK_HOURS is not configured');
  }
  const stuckHours = Number(thresholdResult.rows[0].value);

  const stateCounts = await client.query(
    `SELECT state, count(*)::int AS case_count
       FROM compliance_cases
      WHERE tenant_id = $1
      GROUP BY state
      ORDER BY state`,
    [tenantId]
  );
  const stuckCases = await client.query(
    `SELECT c.case_ref, c.state,
            round((extract(epoch FROM (now() - COALESCE(state_started.occurred_at, c.created_at))) / 3600)::numeric, 2) AS age_hours
       FROM compliance_cases c
       LEFT JOIN LATERAL (
         SELECT occurred_at
           FROM audit_events
          WHERE tenant_id = c.tenant_id
            AND case_id = c.id
            AND event_type = 'CASE_STATE_CHANGED'
            AND after_state->>'state' = c.state
          ORDER BY occurred_at DESC
          LIMIT 1
       ) state_started ON TRUE
      WHERE c.tenant_id = $1
        AND extract(epoch FROM (now() - COALESCE(state_started.occurred_at, c.created_at))) / 3600 > $2
      ORDER BY age_hours DESC, c.case_ref
      LIMIT 500`,
    [tenantId, stuckHours]
  );

  const screeningWindows = await client.query(
    `SELECT
       count(*) FILTER (WHERE screened_at >= now() - interval '7 days')::int AS screened_7d,
       count(*) FILTER (WHERE screened_at >= now() - interval '7 days'
                         AND status IN ('POSSIBLE_HIT', 'CONFIRMED_HIT'))::int AS hits_7d,
       count(*) FILTER (WHERE screened_at >= now() - interval '30 days')::int AS screened_30d,
       count(*) FILTER (WHERE screened_at >= now() - interval '30 days'
                         AND status IN ('POSSIBLE_HIT', 'CONFIRMED_HIT'))::int AS hits_30d
       FROM screening_results
      WHERE tenant_id = $1
        AND screened_at >= now() - interval '30 days'`,
    [tenantId]
  );
  const screeningDaily = await client.query(
    `SELECT screened_at::date AS day,
            count(*)::int AS screened_count,
            count(*) FILTER (WHERE status IN ('POSSIBLE_HIT', 'CONFIRMED_HIT'))::int AS hit_count
       FROM screening_results
      WHERE tenant_id = $1
        AND screened_at >= now() - interval '30 days'
      GROUP BY screened_at::date
      ORDER BY day`,
    [tenantId]
  );

  const classification = await client.query(
    `SELECT
       count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS count_7d,
       round(avg(confidence) FILTER (WHERE created_at >= now() - interval '7 days')::numeric, 2) AS average_7d,
       count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS count_30d,
       round(avg(confidence) FILTER (WHERE created_at >= now() - interval '30 days')::numeric, 2) AS average_30d
       FROM classification_results
      WHERE tenant_id = $1
        AND status IN ('CLASSIFIED', 'EAR99')
        AND created_at >= now() - interval '30 days'`,
    [tenantId]
  );

  const listVersions = await client.query(
    `SELECT source_code, fetched_at, published_at, status, entry_count, added_count, removed_count, changed_count
       FROM list_versions
      WHERE fetched_at >= now() - interval '30 days'
      ORDER BY fetched_at DESC, source_code`
  );
  const listGaps = await client.query(
    `WITH latest_lists AS (
      SELECT source_code, max(fetched_at) AS latest_ingested_at
        FROM list_versions
       WHERE status IN ('ACTIVE', 'SUPERSEDED')
       GROUP BY source_code
    ),
    case_screening AS (
      SELECT c.case_ref, max(sr.screened_at) AS completed_screening_at
        FROM compliance_cases c
        JOIN screening_results sr
          ON sr.case_id = c.id AND sr.tenant_id = c.tenant_id
       WHERE c.tenant_id = $1
       GROUP BY c.id, c.case_ref
    )
    SELECT cs.case_ref, cs.completed_screening_at,
           max(ll.latest_ingested_at) AS latest_list_ingested_at
      FROM case_screening cs
      CROSS JOIN latest_lists ll
     GROUP BY cs.case_ref, cs.completed_screening_at
    HAVING cs.completed_screening_at < max(ll.latest_ingested_at)
     ORDER BY cs.completed_screening_at
     LIMIT 500`,
    [tenantId]
  );

  const licenceExceptions = await client.query(
    `WITH recent_determinations AS (
      SELECT DISTINCT ON (ld.id)
             ld.exception_code,
             ld.outcome,
             ae.occurred_at
        FROM licence_determinations ld
        JOIN audit_events ae
          ON ae.tenant_id = ld.tenant_id
         AND ae.case_id = ld.case_id
         AND ae.event_type = 'ORCHESTRATION_LICENCE_COMPLETED'
         AND ae.after_state->>'determination_id' = ld.id::text
       WHERE ld.tenant_id = $1
         AND ae.occurred_at >= now() - interval '30 days'
       ORDER BY ld.id, ae.occurred_at DESC
    )
    SELECT count(*) FILTER (WHERE outcome <> 'PROHIBITED')::int AS eligible_count,
           count(*) FILTER (WHERE outcome = 'EXCEPTION')::int AS exception_count,
           COALESCE(jsonb_object_agg(exception_code, exception_count)
                    FILTER (WHERE exception_code IS NOT NULL), '{}'::jsonb) AS by_exception
      FROM (
        SELECT rd.*,
               count(*) OVER (PARTITION BY exception_code)::int AS exception_count
          FROM recent_determinations rd
      ) counted`,
    [tenantId]
  );

  const cecoBacklog = await client.query(
    `SELECT c.case_ref,
            round((extract(epoch FROM (now() - COALESCE(state_started.occurred_at, c.created_at))) / 3600)::numeric, 2) AS age_hours
       FROM compliance_cases c
       LEFT JOIN LATERAL (
         SELECT occurred_at
           FROM audit_events
          WHERE tenant_id = c.tenant_id
            AND case_id = c.id
            AND event_type = 'CASE_STATE_CHANGED'
            AND after_state->>'state' = 'AWAITING_CECO_REVIEW'
          ORDER BY occurred_at DESC
          LIMIT 1
       ) state_started ON TRUE
      WHERE c.tenant_id = $1
        AND c.state = 'AWAITING_CECO_REVIEW'
        AND extract(epoch FROM (now() - COALESCE(state_started.occurred_at, c.created_at))) / 3600 > 48
      ORDER BY age_hours DESC, c.case_ref
      LIMIT 500`,
    [tenantId]
  );

  const { calculateHealth } = require('../../api/icp');
  const currentHealth = await calculateHealth(client, tenantId);
  const previousHealth = await client.query(
    `SELECT after_state->'icp_health_snapshot' AS snapshot
       FROM audit_events
      WHERE tenant_id = $1
        AND event_type = 'AUDIT_MONITOR_RUN'
        AND after_state ? 'icp_health_snapshot'
      ORDER BY occurred_at DESC
      OFFSET 1
      LIMIT 1`,
    [tenantId]
  );
  const agent = await client.query(
    `SELECT id, agent_code, version_label, model_id, system_prompt, max_tokens,
            temperature, timeout_seconds, max_retries
       FROM agent_versions
      WHERE agent_code = 'AUDIT' AND status = 'PUBLISHED'
      ORDER BY published_at DESC, id DESC
      LIMIT 1`
  );
  if (!agent.rows[0]) throw providerError('AGENT_CONFIGURATION_UNAVAILABLE', 'No published AUDIT agent version exists');

  const screening = screeningWindows.rows[0] || {};
  const refs = [
    ...stuckCases.rows.map((row) => row.case_ref),
    ...listGaps.rows.map((row) => row.case_ref),
    ...cecoBacklog.rows.map((row) => row.case_ref)
  ];
  const knownCaseRefs = [...new Set(refs)];

  return {
    agent: agent.rows[0],
    knownCaseRefs,
    input: {
      portfolio_case_counts_by_state: stateCounts.rows,
      stuck_case_threshold_hours: stuckHours,
      stuck_cases: stuckCases.rows,
      screening: {
        last_7_days: {
          screened_count: screening.screened_7d || 0,
          hit_count: screening.hits_7d || 0,
          hit_rate: screening.screened_7d ? Number((screening.hits_7d / screening.screened_7d).toFixed(4)) : 0
        },
        last_30_days: {
          screened_count: screening.screened_30d || 0,
          hit_count: screening.hits_30d || 0,
          hit_rate: screening.screened_30d ? Number((screening.hits_30d / screening.screened_30d).toFixed(4)) : 0
        },
        daily_counts: screeningDaily.rows
      },
      classification_confidence: classification.rows[0] || {
        count_7d: 0, average_7d: null, count_30d: 0, average_30d: null
      },
      list_versions_ingested_last_30_days: listVersions.rows,
      cases_screened_before_latest_list_version: listGaps.rows,
      licence_exception_usage_last_30_days: licenceExceptions.rows[0] || {
        eligible_count: 0, exception_count: 0, by_exception: {}
      },
      ceco_review_backlog: cecoBacklog.rows,
      icp_health: {
        current: currentHealth.criteria,
        previous: previousHealth.rows[0]?.snapshot || null
      }
    }
  };
}

function normaliseFindings(output, knownCaseRefs) {
  if (!Array.isArray(output)) throw providerError('MODEL_OUTPUT_INVALID', 'AUDIT output must be a JSON array');
  const allowedRefs = new Set(knownCaseRefs);
  return output.map((finding) => {
    const findingType = String(finding?.finding_type || '').trim().toUpperCase();
    const severity = String(finding?.severity || '').trim().toUpperCase();
    const affectedCount = Number(finding?.affected_count);
    const refs = Array.isArray(finding?.affected_case_refs)
      ? finding.affected_case_refs.map((ref) => String(ref).trim()).filter((ref) => allowedRefs.has(ref))
      : null;
    const recommendation = String(finding?.recommendation || '').trim();
    const detail = String(finding?.detail || '').trim();
    if (!FINDING_TYPES.has(findingType) || !SEVERITIES.has(severity)
      || !Number.isInteger(affectedCount) || affectedCount < 0
      || !refs || !recommendation || !detail) {
      throw providerError('MODEL_OUTPUT_INVALID', `Invalid AUDIT finding: ${findingType || 'unknown'}`);
    }
    return {
      finding_type: findingType,
      severity,
      affected_count: affectedCount,
      affected_case_refs: refs,
      recommendation,
      detail
    };
  });
}

async function runAuditMonitor(tenantId, pgClient, dependencies = {}) {
  const aggregate = await withTenantTransaction(pgClient, tenantId, (client) => aggregatePortfolio(client, tenantId));
  const rawOutput = dependencies.modelClient
    ? await dependencies.modelClient({ agent: aggregate.agent, input: aggregate.input })
    : parseAgentJson((await callAIAgent({
      systemPrompt: aggregate.agent.system_prompt,
      userPrompt: JSON.stringify(aggregate.input),
      maxTokens: aggregate.agent.max_tokens,
      model: aggregate.agent.model_id,
      timeoutSeconds: aggregate.agent.timeout_seconds,
      config: dependencies.config || {}
    })).text);
  const findings = normaliseFindings(rawOutput, aggregate.knownCaseRefs);
  const notification = dependencies.notification || createNotificationService();
  const persistedFindings = [];
  await withTenantTransaction(pgClient, tenantId, async (client) => {
    for (const finding of findings) {
      const existing = await client.query(
        `SELECT id
           FROM icp_audit_agent_findings
          WHERE tenant_id = $1
            AND finding_type = $2
            AND created_at >= now() - interval '6 hours'
          ORDER BY created_at DESC
          LIMIT 1
          FOR UPDATE`,
        [tenantId, finding.finding_type]
      );
      const findingId = existing.rows[0]?.id || uuidV7();
      if (existing.rows[0]) {
        await client.query(
          `UPDATE icp_audit_agent_findings
              SET severity = $3, affected_count = $4, affected_case_refs = $5::jsonb,
                  recommendation = $6, detail = $7, agent_version_id = $8
            WHERE id = $1 AND tenant_id = $2`,
          [
            findingId, tenantId, finding.severity, finding.affected_count,
            JSON.stringify(finding.affected_case_refs), finding.recommendation,
            finding.detail, aggregate.agent.id
          ]
        );
      } else {
        await client.query(
          `INSERT INTO icp_audit_agent_findings (
             id, tenant_id, finding_type, severity, affected_count, affected_case_refs,
             recommendation, detail, agent_version_id
           ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9)`,
          [
            findingId, tenantId, finding.finding_type, finding.severity,
            finding.affected_count, JSON.stringify(finding.affected_case_refs),
            finding.recommendation, finding.detail, aggregate.agent.id
          ]
        );
      }
      const persisted = { ...finding, id: findingId, tenant_id: tenantId, updated: Boolean(existing.rows[0]) };
      persistedFindings.push(persisted);
      await notification.notifyAuditFinding(client, {
        tenantId,
        finding: persisted
      });
    }
    await writeAudit(client, {
      tenantId,
      eventType: 'AUDIT_MONITOR_RUN',
      actorType: 'AGENT',
      agentVersionId: aggregate.agent.id,
      afterState: {
        finding_count: findings.length,
        updated_finding_count: persistedFindings.filter((finding) => finding.updated).length,
        severities: findings.reduce((counts, finding) => {
          counts[finding.severity] = (counts[finding.severity] || 0) + 1;
          return counts;
        }, {}),
        icp_health_snapshot: aggregate.input.icp_health.current
      },
      rationale: 'Autonomous tenant portfolio monitoring. The AUDIT agent received aggregated data only; no case party or product PII was supplied.'
    });
  });
  return {
    tenantId,
    agentVersionId: aggregate.agent.id,
    findingCount: findings.length,
    updatedFindingCount: persistedFindings.filter((finding) => finding.updated).length,
    findings: persistedFindings
  };
}

module.exports = { runAuditMonitor };