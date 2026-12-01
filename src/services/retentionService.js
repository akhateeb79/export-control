'use strict';

const RETENTION_YEARS = 5;
const WARNING_DAYS = 90;
const RETENTION_TABLES = [
  ['audit_events', 'occurred_at'],
  ['compliance_cases', 'created_at'],
  ['screening_results', 'screened_at'],
  ['classification_agent_runs', 'created_at']
];

async function runRetentionCheck({ pool, notification } = {}) {
  const client = await pool.connect();
  const results = [];
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE platform_admin');
    const tenants = await client.query(`SELECT id FROM tenants WHERE status = 'ACTIVE' ORDER BY id`);
    for (const tenant of tenants.rows) {
      for (const [tableName, timestampColumn] of RETENTION_TABLES) {
        const aggregate = await client.query(
          `SELECT count(*)::int AS record_count, min(${timestampColumn}) AS oldest_record_at
             FROM ${tableName}
            WHERE tenant_id = $1`,
          [tenant.id]
        );
        const row = aggregate.rows[0] || { record_count: 0, oldest_record_at: null };
        const approaching = Boolean(
          row.oldest_record_at
          && new Date(row.oldest_record_at).getTime()
            <= Date.now() - ((RETENTION_YEARS * 365 - WARNING_DAYS) * 86400000)
        );
        const inserted = await client.query(
          `INSERT INTO audit_retention_log
             (tenant_id, table_name, record_count, oldest_record_at,
              retention_policy_years, warning_threshold_days, approaching_deletion)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, tenant_id, table_name, record_count, oldest_record_at,
                     retention_policy_years, warning_threshold_days,
                     approaching_deletion, checked_at`,
          [tenant.id, tableName, row.record_count, row.oldest_record_at, RETENTION_YEARS, WARNING_DAYS, approaching]
        );
        results.push(inserted.rows[0]);
        if (approaching && notification?.notifyRetentionWarning) {
          await notification.notifyRetentionWarning(client, {
            tenantId: tenant.id,
            tableName,
            recordCount: row.record_count,
            oldestRecordAt: row.oldest_record_at
          });
        }
      }
    }
    await client.query('COMMIT');
    return { checked_tenants: tenants.rowCount, entries: results };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  RETENTION_TABLES,
  RETENTION_YEARS,
  WARNING_DAYS,
  runRetentionCheck
};