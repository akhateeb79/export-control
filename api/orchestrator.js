'use strict';

const { writeAudit } = require('./audit');
const { beginTenantTransaction } = require('./db');
const { assertSystemTransition } = require('./workflow');
const { screenCase } = require('./sanctions');
const { detectRedFlags } = require('./red-flags');
const { generateRecommendedActions } = require('../src/services/recommendedActionsEngine');

const CLASSIFICATION_TIMEOUT_MS = 5 * 60 * 1000;
const POLL_INTERVAL_MS = 1_000;
const RISK_LEVELS = Object.freeze(['LOW', 'MEDIUM', 'HIGH', 'BLOCKED']);
const CONFIDENCE_WEIGHTS = Object.freeze({
  CLASSIFIER: 0.20,
  END_USER: 0.25,
  END_USE: 0.25,
  RISK: 0.15,
  LICENCE: 0.15
});

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function riskLevel(score) {
  const value = Number(score || 0);
  return value >= 90 ? 'BLOCKED' : value >= 70 ? 'HIGH' : value >= 40 ? 'MEDIUM' : 'LOW';
}

function boundedConfidence(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.max(0, Math.min(number > 1 ? number / 100 : number, 1));
}

function calculateWeightedConfidence(scores) {
  return Number((
    boundedConfidence(scores.CLASSIFIER) * CONFIDENCE_WEIGHTS.CLASSIFIER
    + boundedConfidence(scores.END_USER) * CONFIDENCE_WEIGHTS.END_USER
    + boundedConfidence(scores.END_USE) * CONFIDENCE_WEIGHTS.END_USE
    + boundedConfidence(scores.RISK) * CONFIDENCE_WEIGHTS.RISK
    + boundedConfidence(scores.LICENCE) * CONFIDENCE_WEIGHTS.LICENCE
  ).toFixed(4));
}

async function inTenantTransaction(poolOrClient, tenantId, operation) {
  const ownsClient = typeof poolOrClient.release !== 'function';
  const client = ownsClient ? await poolOrClient.connect() : poolOrClient;
  try {
    await beginTenantTransaction(client, tenantId);
    // Keep the lock order consistent with writeAudit: tenant audit chain first,
    // then case rows. This prevents polling reads from deadlocking a state step.
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
      [tenantId]
    );
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original failure.
    }
    throw error;
  } finally {
    if (ownsClient) client.release();
  }
}

async function loadCase(client, caseId, tenantId, lock = false) {
  const result = await client.query(
    `SELECT *
       FROM compliance_cases
      WHERE id = $1 AND tenant_id = $2
      ${lock ? 'FOR UPDATE' : ''}`,
    [caseId, tenantId]
  );
  return result.rows[0] || null;
}

async function markFailed({ caseId, tenantId, pgClient, error }) {
  try {
    await inTenantTransaction(pgClient, tenantId, async (client) => {
      const caseRecord = await loadCase(client, caseId, tenantId, true);
      if (!caseRecord || ['BLOCKED', 'APPROVED', 'FAILED', 'CLOSED'].includes(caseRecord.state)) return;
      await assertSystemTransition(client, caseRecord, 'FAILED');
      await client.query(
        `UPDATE compliance_cases
            SET state = 'FAILED'
          WHERE id = $1 AND tenant_id = $2`,
        [caseId, tenantId]
      );
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'ORCHESTRATION_FAILED',
        actorType: 'SYSTEM',
        beforeState: { state: caseRecord.state },
        afterState: {
          state: 'FAILED',
          error_code: error.code || 'ORCHESTRATION_FAILED'
        },
        rationale: String(error.message || 'Case orchestration failed').slice(0, 2000)
      });
    });
  } catch (failureError) {
    console.error(`Unable to mark case ${caseId} as FAILED: ${failureError.message}`);
  }
}

async function waitForClassification({ caseId, tenantId, pgClient, jobIds }) {
  if (!jobIds.length) return { completed: true, timedOut: false };
  const deadline = Date.now() + CLASSIFICATION_TIMEOUT_MS;
  while (Date.now() <= deadline) {
    const statuses = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const result = await client.query(
        `SELECT id, status
           FROM classification_jobs
          WHERE tenant_id = $1 AND case_id = $2 AND id = ANY($3::uuid[])`,
        [tenantId, caseId, jobIds]
      );
      return result.rows;
    });
    if (statuses.length === jobIds.length && statuses.every((job) => job.status === 'COMPLETED')) {
      return { completed: true, timedOut: false };
    }
    if (statuses.some((job) => job.status === 'FAILED')) {
      return { completed: false, timedOut: false };
    }
    await delay(POLL_INTERVAL_MS);
  }
  return { completed: false, timedOut: true };
}

async function orchestrate(caseId, tenantId, pgClient, services = {}) {
  const {
    config,
    classifier,
    licence,
    notification
  } = services;
  if (!config || !classifier || !licence) {
    throw new Error('Orchestrator services are not configured');
  }

  // Transaction-scoped advisory lock keyed on the case: only one runner drives a
  // case at a time, so the live afterCommit run and the recovery worker never
  // collide. We hold the lock inside an open transaction on a dedicated
  // connection for the whole run. A session-scoped lock would LEAK through the
  // Supabase connection pooler if the process dies mid-run (redeploy / hung
  // model call) — the pooler keeps the server session alive so the lock is never
  // released. A transaction-scoped lock is released automatically when the
  // server aborts the (idle-in-transaction) connection, so it can never leak.
  const canLock = pgClient && typeof pgClient.connect === 'function';
  const lockClient = canLock ? await pgClient.connect() : null;
  let locked = false;
  if (lockClient) {
    try {
      await lockClient.query('BEGIN');
      const r = await lockClient.query('SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS ok', [`orch:${caseId}`]);
      locked = r.rows[0]?.ok === true;
    } catch { locked = false; }
    if (!locked) {
      try { await lockClient.query('ROLLBACK'); } catch { /* connection may be gone */ }
      lockClient.release();
      return { state: 'SKIPPED', reason: 'already_running' };
    }
  }

  try {
    const screening = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const caseRecord = await loadCase(client, caseId, tenantId, true);
      if (!caseRecord) throw new Error('Case not found');
       if (caseRecord.state === 'SUBMITTED') {
         await assertSystemTransition(client, caseRecord, 'SCREENING');
         await client.query(
           `UPDATE compliance_cases SET state = 'SCREENING' WHERE id = $1 AND tenant_id = $2`,
           [caseRecord.id, tenantId]
         );
         await writeAudit(client, {
           tenantId,
           caseId,
           eventType: 'CASE_SUBMITTED_FOR_SCREENING',
           actorType: 'SYSTEM',
           beforeState: { state: 'SUBMITTED' },
           afterState: { state: 'SCREENING' }
         });
         caseRecord.state = 'SCREENING';
       }
       if (caseRecord.state !== 'SCREENING') return { state: caseRecord.state };
      // Skip redundant re-screening: if a prior screening already ran and every
      // potential/possible hit has a FALSE_POSITIVE review decision, proceed
      // straight to classification instead of re-screening (which would churn
      // and re-surface the same name-only fuzzy matches).
      const prior = await client.query(
        `SELECT
            COUNT(*) FILTER (WHERE sr.status IN ('POTENTIAL_HIT','POSSIBLE_HIT','CONFIRMED_HIT')
              AND NOT EXISTS (
                SELECT 1 FROM screening_review_decisions d
                 WHERE d.case_id = sr.case_id AND d.party_id = sr.party_id
                   AND d.source_code = sr.source_code
                   AND d.decision = 'FALSE_POSITIVE_CONFIRMED')) AS unresolved,
            COUNT(*) AS total
           FROM screening_results sr
          WHERE sr.case_id = $1 AND sr.tenant_id = $2`,
        [caseId, tenantId]
      );
      if (Number(prior.rows[0].total) > 0 && Number(prior.rows[0].unresolved) === 0) {
        return { state: 'SCREENING', results: Number(prior.rows[0].total), skipped: true };
      }
      const result = await screenCase(client, config, { tenantId, caseRecord });
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'ORCHESTRATION_SCREENING_COMPLETED',
        actorType: 'SYSTEM',
        beforeState: { state: caseRecord.state },
        afterState: { state: result.state, result_count: result.results },
      });
      return result;
    });
    if (screening.state !== 'SCREENING') return screening;

    const queued = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const caseRecord = await loadCase(client, caseId, tenantId, true);
      if (!caseRecord || caseRecord.state !== 'SCREENING') {
        return { outcomes: [], controlListVersion: null };
      }
      const result = await classifier.enqueue(client, {
        tenantId,
        caseId,
        requestedBy: null
      });
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'ORCHESTRATION_CLASSIFICATION_QUEUED',
        actorType: 'SYSTEM',
        afterState: {
          job_ids: result.outcomes.map((outcome) => outcome.job_id).filter(Boolean),
          cached_count: result.outcomes.filter((outcome) => outcome.cached).length
        }
      });
      return result;
    });
    const jobIds = queued.outcomes.map((outcome) => outcome.job_id).filter(Boolean);
    const classification = await waitForClassification({
      caseId,
      tenantId,
      pgClient,
      jobIds
    });
    if (!classification.completed) {
      const error = new Error(classification.timedOut
        ? 'Classification did not complete within five minutes'
        : 'Classification job failed');
      error.code = classification.timedOut ? 'CLASSIFICATION_TIMEOUT' : 'CLASSIFICATION_FAILED';
      await markFailed({ caseId, tenantId, pgClient, error });
      return { state: 'FAILED', error_code: error.code };
    }

    // Classification can complete yet be inconclusive — e.g. the control-list
    // threshold needs a product attribute the document did not provide. Rather
    // than run the downstream agents on an unclassified product and then fail
    // the final transition, route the case to REVIEW_REQUIRED so a human can
    // resolve the classification.
    const reviewRouted = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const pending = await client.query(
        `SELECT cp.product_id,
                cr.status,
                cr.requires_human_review,
                cr.requires_revalidation
           FROM case_products cp
           LEFT JOIN classification_results cr
             ON cr.case_id = cp.case_id
            AND cr.product_id = cp.product_id
            AND cr.tenant_id = cp.tenant_id
          WHERE cp.case_id = $1 AND cp.tenant_id = $2`,
        [caseId, tenantId]
      );
      const needsReview = pending.rows.length === 0 || pending.rows.some((row) =>
        !['CLASSIFIED', 'EAR99'].includes(row.status)
        || row.requires_human_review === true
        || row.requires_revalidation === true);
      if (!needsReview) return false;

      const caseRecord = await loadCase(client, caseId, tenantId, true);
      if (!caseRecord || caseRecord.state !== 'SCREENING') return false;
      await assertSystemTransition(client, caseRecord, 'REVIEW_REQUIRED', { lowConfidence: true });
      await client.query(
        `UPDATE compliance_cases SET state = 'REVIEW_REQUIRED' WHERE id = $1 AND tenant_id = $2`,
        [caseId, tenantId]
      );
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'ORCHESTRATION_CLASSIFICATION_REVIEW_REQUIRED',
        actorType: 'SYSTEM',
        afterState: {
          state: 'REVIEW_REQUIRED',
          products_pending_review: pending.rows
            .filter((row) => !['CLASSIFIED', 'EAR99'].includes(row.status)
              || row.requires_human_review === true
              || row.requires_revalidation === true)
            .map((row) => ({ product_id: row.product_id, status: row.status || 'UNCLASSIFIED' }))
        },
        rationale: 'Classification was inconclusive and requires human review before the determination can proceed.'
      });
      return true;
    });
    if (reviewRouted) {
      return { state: 'REVIEW_REQUIRED' };
    }

    const assessmentBundle = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const result = await licence.assessEndUserEndUse(client, { tenantId, caseId });
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'ORCHESTRATION_END_USER_END_USE_COMPLETED',
        actorType: 'SYSTEM',
        afterState: {
          end_user_score: result.endUser.score,
          end_use_score: result.endUse.score
        }
      });
      return result;
    });

    const riskBundle = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const result = await licence.assessRisk(client, {
        tenantId,
        caseId,
        context: assessmentBundle.context,
        endUser: assessmentBundle.endUser,
        endUse: assessmentBundle.endUse
      });
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'ORCHESTRATION_RISK_COMPLETED',
        actorType: 'SYSTEM',
        afterState: { risk_score: result.risk.score }
      });
      const endUserLevel = riskLevel(assessmentBundle.endUser.score);
      const endUseLevel = riskLevel(assessmentBundle.endUse.score);
      if (endUserLevel !== endUseLevel) {
        const resolution = RISK_LEVELS[
          Math.max(RISK_LEVELS.indexOf(endUserLevel), RISK_LEVELS.indexOf(endUseLevel))
        ];
        await writeAudit(client, {
          tenantId,
          caseId,
          eventType: 'ORCHESTRATION_RISK_CONFLICT_RESOLVED',
          actorType: 'SYSTEM',
          afterState: {
            signals: { END_USER: endUserLevel, END_USE: endUseLevel },
            resolution,
            rule: 'HIGHER_RISK_WINS'
          },
          rationale: 'Contradictory END_USER and END_USE signals were resolved in favour of the higher risk signal.'
        });
      }
      return result;
    });

    const determination = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const result = await licence.determineLicence(client, {
        tenantId,
        caseId,
        context: assessmentBundle.context,
        endUser: assessmentBundle.endUser,
        endUse: assessmentBundle.endUse,
        risk: {
          ...riskBundle.risk,
          score: Math.max(
            Number(riskBundle.risk.score || 0),
            Number(assessmentBundle.endUser.score || 0),
            Number(assessmentBundle.endUse.score || 0)
          )
        },
        endUserId: assessmentBundle.endUserId,
        endUseId: assessmentBundle.endUseId,
        riskId: riskBundle.riskId
      });
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'ORCHESTRATION_LICENCE_COMPLETED',
        actorType: 'SYSTEM',
        afterState: {
          determination_id: result.determination_id,
          outcome: result.outcome
        }
      });
      return result;
    });

    // Red flag & diversion-risk detection (BAFA ICP §5). Advisory: records which
    // indicators the agent sees so the Red Flags step is evidenced; the officer
    // still adjudicates. A model failure records an empty assessment rather than
    // stalling the pipeline.
    await inTenantTransaction(pgClient, tenantId, async (client) => {
      const result = await detectRedFlags(client, {
        tenantId,
        caseId,
        context: assessmentBundle.context,
        config
      });
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'ORCHESTRATION_RED_FLAG_COMPLETED',
        actorType: 'SYSTEM',
        afterState: {
          flag_count: result.flagCount,
          bafa_notification_required: result.bafaNotificationRequired
        }
      });
      return result;
    });

    const thresholdResult = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const result = await client.query(
        `SELECT COALESCE(tt.value, td.platform_default) AS value
           FROM threshold_definitions td
           LEFT JOIN tenant_thresholds tt
             ON tt.code = td.code AND tt.tenant_id = $1
          WHERE td.code = 'CECO_REVIEW_THRESHOLD'`,
        [tenantId]
      );
      if (!result.rows[0]) throw new Error('CECO_REVIEW_THRESHOLD is not configured');
      return Number(result.rows[0].value);
    });
    const riskScore = Math.max(
      Number(riskBundle.risk.score || 0),
      Number(assessmentBundle.endUser.score || 0),
      Number(assessmentBundle.endUse.score || 0)
    );
    const requiresCecoReview = riskScore >= thresholdResult;
    const overallRisk = riskLevel(riskScore);
    const stateResult = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const caseRecord = await loadCase(client, caseId, tenantId, true);
      if (!caseRecord) throw new Error('Case not found');
      await assertSystemTransition(client, caseRecord, 'PENDING_DECISION', {
        screening_complete: true,
        classification_complete: true
      });
      await client.query(
        `UPDATE compliance_cases
            SET state = 'PENDING_DECISION',
                overall_risk = $2,
                ceco_review_required = $3
          WHERE id = $1 AND tenant_id = $4`,
        [caseId, overallRisk, requiresCecoReview, tenantId]
      );
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'CASE_STATE_CHANGED',
        actorType: 'SYSTEM',
        beforeState: { state: caseRecord.state },
        afterState: {
          state: 'PENDING_DECISION',
          overall_risk: overallRisk,
          risk_score: riskScore
        }
      });
      if (requiresCecoReview) {
        await assertSystemTransition(client, { ...caseRecord, state: 'PENDING_DECISION' }, 'AWAITING_CECO_REVIEW');
        await client.query(
          `UPDATE compliance_cases
              SET state = 'AWAITING_CECO_REVIEW'
            WHERE id = $1 AND tenant_id = $2`,
          [caseId, tenantId]
        );
        await writeAudit(client, {
          tenantId,
          caseId,
          eventType: 'CASE_STATE_CHANGED',
          actorType: 'SYSTEM',
          beforeState: { state: 'PENDING_DECISION' },
          afterState: { state: 'AWAITING_CECO_REVIEW', ceco_review_required: true }
        });
        if (notification) {
          await notification.notifyTransition(client, {
            tenantId,
            caseId,
            fromState: 'PENDING_DECISION',
            toState: 'AWAITING_CECO_REVIEW',
            actor: 'SYSTEM',
            metadata: { risk_score: riskScore, threshold: thresholdResult }
          });
        }
      }
      return {
        state: requiresCecoReview ? 'AWAITING_CECO_REVIEW' : 'PENDING_DECISION',
        risk_score: riskScore,
        threshold: thresholdResult
      };
    });

    const classifierScores = assessmentBundle.context.products
      .map((product) => product.classification_confidence)
      .filter((value) => value !== null && value !== undefined)
      .map(Number);
    const classifierConfidence = classifierScores.length
      ? classifierScores.reduce((sum, value) => sum + value, 0) / classifierScores.length
      : 0;
    const assessmentScores = {
      CLASSIFIER: classifierConfidence,
      END_USER: assessmentBundle.endUser.score,
      END_USE: assessmentBundle.endUse.score,
      RISK: riskBundle.risk.confidence ?? riskScore,
      LICENCE: determination.confidence ?? 1
    };
    const weightedConfidence = calculateWeightedConfidence(assessmentScores);
    const primaryRiskFactor = Object.entries({
      END_USER: Number(assessmentBundle.endUser.score || 0),
      END_USE: Number(assessmentBundle.endUse.score || 0),
      RISK: riskScore
    }).sort(([, left], [, right]) => right - left)[0][0];
    const recommendationCode = determination.outcome === 'PROHIBITED' || overallRisk === 'BLOCKED'
      ? 'BLOCK'
      : requiresCecoReview || determination.outcome === 'REQUIRED'
        ? 'REFER_TO_CECO'
        : 'APPROVE';
    const evidence = await inTenantTransaction(pgClient, tenantId, async (client) => {
      const result = await client.query(
        `SELECT id
           FROM audit_events
          WHERE tenant_id = $1 AND case_id = $2
            AND event_type LIKE 'ORCHESTRATION_%'
          ORDER BY occurred_at DESC
          LIMIT 10`,
        [tenantId, caseId]
      );
      return result.rows.map((row) => row.id);
    });
    const recommendation = {
      recommendation: recommendationCode,
      weighted_confidence: weightedConfidence,
      risk_score: riskScore,
      risk_level: overallRisk,
      primary_risk_factor: primaryRiskFactor,
      evidence_refs: evidence,
      ceco_review_required: requiresCecoReview,
      ceco_review_threshold: thresholdResult,
      assessment_scores: determination.assessment_scores,
      licence_outcome: determination.outcome,
      regulatory_basis: determination.regulatory_basis,
      exception_code: determination.exception_code,
      required_authority: determination.required_authority,
      required_documents: determination.required_documents,
      reasoning: determination.reasoning,
      confirmation_required_statement: determination.confirmation_required_statement,
      generated_at: new Date().toISOString()
    };
    await inTenantTransaction(pgClient, tenantId, async (client) => {
      await client.query(
        `UPDATE compliance_cases
            SET unified_recommendation = $2::jsonb,
                weighted_confidence = $3
          WHERE id = $1 AND tenant_id = $4`,
        [caseId, JSON.stringify(recommendation), weightedConfidence, tenantId]
      );
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'ORCHESTRATION_COMPLETED',
        actorType: 'SYSTEM',
        afterState: {
          state: stateResult.state,
          recommendation: {
            risk_score: riskScore,
            licence_outcome: determination.outcome,
            ceco_review_required: requiresCecoReview
          }
        }
      });
    });
    await inTenantTransaction(pgClient, tenantId, async (client) => {
      const actionResult = await generateRecommendedActions(caseId, tenantId, client);
      const immediate = actionResult.actions.filter((item) =>
        item.urgency === 'IMMEDIATE' && ['OPEN', 'IN_PROGRESS', 'ESCALATED'].includes(item.status)
      );
      if (immediate.length && notification?.notifyRecommendedActions) {
        await notification.notifyRecommendedActions(client, {
          tenantId,
          caseId,
          count: immediate.length,
          actions: immediate
        });
      }
      await writeAudit(client, {
        tenantId,
        caseId,
        eventType: 'RECOMMENDED_ACTIONS_GENERATED',
        actorType: 'SYSTEM',
        afterState: { generated_count: actionResult.generated_count, immediate_count: immediate.length }
      });
    });
    return { state: stateResult.state, recommendation };
  } catch (error) {
    console.error(`Case orchestration failed for ${caseId}: ${error.code || 'ERROR'} ${error.message}`);
    await markFailed({ caseId, tenantId, pgClient, error });
    return { state: 'FAILED', error_code: error.code || 'ORCHESTRATION_FAILED' };
  } finally {
    if (lockClient) {
      // Ending the transaction releases the xact-scoped advisory lock. If the
      // connection is already broken the server will have aborted the
      // transaction (and released the lock) on its own.
      try { await lockClient.query('COMMIT'); } catch { /* server already ended the txn */ }
      lockClient.release();
    }
  }
}

// Find cases parked in a transient pipeline state with no audit activity for a
// while — a signal the in-process orchestration run died (redeploy / restart)
// and left them stranded.
async function findStuckCases(pool, { staleSeconds, limit }) {
  const result = await pool.query(
    `SELECT c.id, c.tenant_id
       FROM compliance_cases c
      WHERE c.state IN ('SUBMITTED', 'SCREENING')
        AND NOT EXISTS (
          SELECT 1 FROM audit_events a
           WHERE a.tenant_id = c.tenant_id AND a.case_id = c.id
             AND a.occurred_at > now() - make_interval(secs => $1::int)
        )
      ORDER BY c.created_at
      LIMIT $2`,
    [staleSeconds, limit]
  );
  return result.rows;
}

// Periodic worker that re-drives stuck cases so they self-heal. The per-case
// advisory lock in orchestrate() makes this safe: an actively-running case is
// skipped, only a genuinely stalled one is resumed.
function createOrchestrationRecoveryWorker({ pool, orchestrate: runOrchestration, config }) {
  let timer = null;
  let busy = false;
  const staleSeconds = config.orchestrationStaleSeconds;
  const limit = config.orchestrationRecoveryBatch;

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const stuck = await findStuckCases(pool, { staleSeconds, limit });
      for (const row of stuck) {
        try {
          const outcome = await runOrchestration(row.id, row.tenant_id);
          if (outcome?.state && outcome.state !== 'SKIPPED') {
            process.stdout.write(`Orchestration recovery re-drove case ${row.id} -> ${outcome.state}\n`);
          }
        } catch (error) {
          process.stderr.write(`Orchestration recovery failed for ${row.id}: ${error.message}\n`);
        }
      }
    } finally {
      busy = false;
    }
  }

  return {
    start() {
      if (timer || !config.orchestrationRecoveryEnabled) return;
      timer = setInterval(
        () => tick().catch((error) => process.stderr.write(`Orchestration recovery error: ${error.message}\n`)),
        config.orchestrationRecoveryPollMs
      );
    },
    stop() { if (timer) clearInterval(timer); timer = null; },
    tick
  };
}

module.exports = { orchestrate, findStuckCases, createOrchestrationRecoveryWorker };