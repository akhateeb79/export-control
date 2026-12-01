'use strict';

const cron = require('node-cron');
const { evaluatePortfolioActions } = require('./recommendedActionsEngine');
const { beginTenantTransaction } = require('../../api/db');
const { writeAudit } = require('../../api/audit');
const { run: runIngestion } = require('../../jobs/ingest');
const { runAuditMonitor } = require('./auditMonitor');
const { runRetentionCheck } = require('./retentionService');

async function auditTenant(pool) {
  const result = await pool.query(
    `SELECT t.id
       FROM tenants t
       LEFT JOIN users u
         ON u.tenant_id = t.id AND u.role = 'SUPER_ADMIN' AND u.status = 'ACTIVE'
      WHERE t.status = 'ACTIVE'
      ORDER BY (u.id IS NOT NULL) DESC, t.created_at, t.id
      LIMIT 1`
  );
  return result.rows[0]?.id || null;
}

async function auditRun(pool, source, result) {
  const tenantId = await auditTenant(pool);
  if (!tenantId) {
    console.log(JSON.stringify({ type: 'sanctions_ingestion', source: source.code, result, audited: false }));
    return;
  }
  const client = await pool.connect();
  try {
    await beginTenantTransaction(client, tenantId);
    await writeAudit(client, {
      tenantId,
      eventType: result.outcome === 'FAILED' ? 'LIST_SYNC_FAILED' : 'LIST_SYNC_COMPLETED',
      actorType: 'SYSTEM',
      afterState: {
        source_code: source.code,
        schedule: source.sync_cron,
        outcome: result.outcome,
        version_id: result.versionId || result.previousVersionId || null,
        added: result.added || 0,
        removed: result.removed || 0,
        changed: result.changed || 0,
        error: result.error || null
      }
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function createSanctionsScheduler({ pool, ingestion = runIngestion } = {}) {
  const scheduled = new Map();
  const running = new Set();

  async function execute(source) {
    if (running.has(source.code)) return;
    running.add(source.code);
    try {
      const results = await ingestion({ sourceCode: source.code });
      const result = results[0] || {
        source: source.code,
        outcome: 'FAILED',
        error: 'Ingestion returned no result'
      };
      await auditRun(pool, source, result);
      console.log(JSON.stringify({ type: 'sanctions_ingestion', source: source.code, outcome: result.outcome }));
    } catch (error) {
      const result = { source: source.code, outcome: 'FAILED', error: error.message };
      await auditRun(pool, source, result).catch((auditError) => {
        console.error(`Scheduler audit failed for ${source.code}: ${auditError.message}`);
      });
      console.error(`Scheduled ingestion failed for ${source.code}: ${error.message}`);
    } finally {
      running.delete(source.code);
    }
  }

  async function start() {
    const result = await pool.query(
      `SELECT code, sync_cron
         FROM list_sources
        WHERE is_active = TRUE AND sync_cron IS NOT NULL
        ORDER BY code`
    );
    for (const source of result.rows) {
      if (!cron.validate(source.sync_cron)) {
        console.error(`Invalid ingestion schedule for ${source.code}: ${source.sync_cron}`);
        continue;
      }
      scheduled.set(
        source.code,
        cron.schedule(source.sync_cron, () => execute(source), {
          timezone: process.env.SCHEDULER_TIMEZONE || 'UTC'
        })
      );
    }
    return scheduled.size;
  }

  function stop() {
    for (const task of scheduled.values()) task.stop();
    scheduled.clear();
  }

  return { execute, start, stop };
}

function createAuditMonitorScheduler({
  pool,
  config = {},
  monitor = runAuditMonitor,
  modelClient,
  notification
} = {}) {
  let scheduled = null;
  let running = false;

  async function execute({ tenantId } = {}) {
    if (running) return { skipped: true, results: [] };
    running = true;
    const results = [];
    try {
      const tenants = await pool.query(
        `SELECT id
           FROM tenants
          WHERE status = 'ACTIVE'
            AND ($1::uuid IS NULL OR id = $1::uuid)
          ORDER BY id`,
        [tenantId || null]
      );
      for (const tenant of tenants.rows) {
        try {
          const monitorResult = await monitor(tenant.id, pool, { config, modelClient, notification });
          const recommendedActions = config.recommendedActionsEnabled === false
            ? { skipped: true }
            : await evaluatePortfolioActions(tenant.id, pool);
          results.push({ ...monitorResult, recommended_actions: recommendedActions });
        } catch (error) {
          results.push({ tenantId: tenant.id, error: error.message });
          console.error(`Scheduled AUDIT monitor failed for ${tenant.id}: ${error.message}`);
        }
      }
      console.log(JSON.stringify({
        type: 'audit_monitor',
        tenants: tenants.rowCount,
        completed: results.filter((result) => !result.error).length,
        failed: results.filter((result) => result.error).length
      }));
      return { skipped: false, results };
    } finally {
      running = false;
    }
  }

  async function start() {
    if (config.schedulersEnabled === false) return false;
    if (config.auditMonitorEnabled === false) return false;
    if (!cron.validate(config.auditMonitorCron || '0 * * * *')) {
      throw new Error(`Invalid AUDIT monitor schedule: ${config.auditMonitorCron}`);
    }
    scheduled = cron.schedule(
      config.auditMonitorCron || '0 * * * *',
      () => execute().catch((error) => console.error(`AUDIT monitor scheduler failed: ${error.message}`)),
      { timezone: process.env.SCHEDULER_TIMEZONE || 'UTC' }
    );
    return true;
  }

  function stop() {
    if (scheduled) scheduled.stop();
    scheduled = null;
  }

  return { execute, start, stop };
}

function createDailyDigestScheduler({
  pool,
  config = {},
  notification
} = {}) {
  let scheduled = null;
  let running = false;
  const cronExpression = config.dailyDigestCron || '0 8 * * *';

  async function execute() {
    if (running) return { skipped: true };
    running = true;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const findings = await client.query(
        `SELECT tenant_id, finding_type, severity, affected_count,
                recommendation, detail, created_at
           FROM icp_audit_agent_findings
          WHERE severity IN ('HIGH', 'CRITICAL')
            AND created_at >= now() - interval '24 hours'
          ORDER BY created_at DESC, tenant_id`
      );
      const result = notification?.notifySuperAdminDigest
        ? await notification.notifySuperAdminDigest(client, {
          findings: findings.rows,
          digestDate: new Date().toISOString().slice(0, 10)
        })
        : { sent: false, reason: 'NO_NOTIFICATION_SERVICE' };
      await client.query('COMMIT');
      return { skipped: false, findingCount: findings.rowCount, ...result };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
      running = false;
    }
  }

  async function start() {
    if (config.schedulersEnabled === false) return false;
    if (!cron.validate(cronExpression)) throw new Error(`Invalid daily digest schedule: ${cronExpression}`);
    scheduled = cron.schedule(cronExpression, () => execute().catch((error) => {
      console.error(`Daily digest scheduler failed: ${error.message}`);
    }), { timezone: 'UTC' });
    return true;
  }

  function stop() {
    if (scheduled) scheduled.stop();
    scheduled = null;
  }

  return { execute, start, stop };
}

function createRetentionScheduler({
  pool,
  config = {},
  retention = runRetentionCheck,
  notification
} = {}) {
  let scheduled = null;
  let running = false;
  const cronExpression = config.retentionCheckCron || '0 2 * * *';

  async function execute() {
    if (running) return { skipped: true };
    running = true;
    try {
      return { skipped: false, ...(await retention({ pool, notification })) };
    } finally {
      running = false;
    }
  }

  async function start() {
    if (config.schedulersEnabled === false) return false;
    if (!cron.validate(cronExpression)) throw new Error(`Invalid retention schedule: ${cronExpression}`);
    scheduled = cron.schedule(cronExpression, () => execute().catch((error) => {
      console.error(`Retention check scheduler failed: ${error.message}`);
    }), { timezone: 'UTC' });
    return true;
  }

  function stop() {
    if (scheduled) scheduled.stop();
    scheduled = null;
  }

  return { execute, start, stop };
}

// Ensures audit_events range partitions exist for the current and next 3 months.
// Safe to call repeatedly — uses IF NOT EXISTS.
async function ensureAuditPartitions(pool) {
  const now = new Date();
  const stmts = [];
  for (let offset = 0; offset < 4; offset++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
    const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const name = `audit_events_${d.getUTCFullYear()}_${mm}`;
    const from = d.toISOString().slice(0, 10);
    const to = next.toISOString().slice(0, 10);
    stmts.push(
      `CREATE TABLE IF NOT EXISTS ${name} PARTITION OF audit_events FOR VALUES FROM ('${from}') TO ('${to}')`
    );
  }
  const client = await pool.connect();
  try {
    for (const sql of stmts) await client.query(sql);
  } finally {
    client.release();
  }
}

function createPartitionScheduler({ pool }) {
  let scheduled = null;
  async function execute() {
    try {
      await ensureAuditPartitions(pool);
      process.stdout.write('Partition check: audit_events partitions OK\n');
    } catch (error) {
      process.stderr.write(`Partition check failed: ${error.message}\n`);
    }
  }
  function start() {
    // Run immediately on startup, then on the 1st of every month at 00:05 UTC
    execute();
    scheduled = cron.schedule('5 0 1 * *', execute, { timezone: 'UTC' });
    return true;
  }
  function stop() {
    if (scheduled) { scheduled.stop(); scheduled = null; }
  }
  return { execute, start, stop };
}

module.exports = {
  auditRun,
  createAuditMonitorScheduler,
  createDailyDigestScheduler,
  createPartitionScheduler,
  createRetentionScheduler,
  createSanctionsScheduler
};