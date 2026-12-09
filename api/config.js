'use strict';

function numberSetting(name, fallback) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
  return value;
}

function loadConfig() {
  const jwtSecret = process.env.JWT_SECRET || process.env.SESSION_SECRET;
  if (!jwtSecret) throw new Error('JWT_SECRET or SESSION_SECRET must be configured');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must be configured');
  const nodeEnv = process.env.NODE_ENV || 'development';
  const defaultSanctionsFreshnessHours = nodeEnv === 'production' ? 24 : 720;

  return {
    databaseUrl: process.env.DATABASE_URL,
    jwtSecret,
    refreshSecret: process.env.JWT_REFRESH_SECRET || `${jwtSecret}:refresh`,
    matchingServiceUrl: process.env.MATCHING_SERVICE_URL || 'http://127.0.0.1:5001',
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || null,
    anthropicBaseUrl: process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com/v1/messages',
    groqApiKey: process.env.GROQ_API_KEY || null,
    nodeEnv,
    classificationWorkerEnabled: process.env.CLASSIFICATION_WORKER_ENABLED !== 'false',
    classificationWorkerPollMs: numberSetting('CLASSIFICATION_WORKER_POLL_MS', 2_000),
    orchestrationRecoveryEnabled: process.env.ORCHESTRATION_RECOVERY_ENABLED !== 'false',
    orchestrationRecoveryPollMs: numberSetting('ORCHESTRATION_RECOVERY_POLL_MS', 30_000),
    orchestrationStaleSeconds: numberSetting('ORCHESTRATION_STALE_SECONDS', 120),
    orchestrationRecoveryBatch: numberSetting('ORCHESTRATION_RECOVERY_BATCH', 10),
    schedulersEnabled: process.env.SCHEDULERS_ENABLED !== 'false',
    auditMonitorEnabled: process.env.AUDIT_MONITOR_ENABLED !== 'false',
    auditMonitorCron: process.env.AUDIT_MONITOR_CRON || '0 */6 * * *',
    dailyDigestCron: process.env.DAILY_DIGEST_CRON || '0 8 * * *',
    retentionCheckCron: process.env.RETENTION_CHECK_CRON || '0 2 * * *',
    listFreshnessHours: numberSetting('SANCTIONS_FRESHNESS_HOURS', defaultSanctionsFreshnessHours),
    rateLimitWindowMs: numberSetting('RATE_LIMIT_WINDOW_MS', 60_000),
    rateLimitMax: numberSetting('RATE_LIMIT_MAX', 120),
    accessTokenTtl: '15m',
    refreshTokenTtl: '7d'
  };
}

module.exports = { loadConfig };