'use strict';

const path = require('path');
// In local dev .env is loaded via --env-file; in production env vars come from the platform
if (process.env.NODE_ENV !== 'production') {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
}

const { createApp } = require('./app');
const { createClassificationWorker } = require('./classification');
const {
  createAuditMonitorScheduler,
  createDailyDigestScheduler,
  createPartitionScheduler,
  createRetentionScheduler,
  createSanctionsScheduler
} = require('../src/services/scheduler');

const port = Number(process.env.API_PORT || 3000);
const app = createApp();
const worker = createClassificationWorker(app.locals.classifier, app.locals.config);
const scheduler = createSanctionsScheduler({ pool: app.locals.pool });
const auditMonitorScheduler = createAuditMonitorScheduler({
  pool: app.locals.pool,
  config: app.locals.config,
  modelClient: app.locals.modelClient,
  notification: app.locals.notification
});
const dailyDigestScheduler = createDailyDigestScheduler({
  pool: app.locals.pool,
  config: app.locals.config,
  notification: app.locals.notification
});
const retentionScheduler = createRetentionScheduler({
  pool: app.locals.pool,
  config: app.locals.config,
  notification: app.locals.notification
});
worker.start();
// Partition maintenance runs unconditionally — it's DB infrastructure, not a business scheduler
createPartitionScheduler({ pool: app.locals.pool }).start();
if (process.env.SMTP_ENABLED !== 'true') {
  process.stdout.write('Email notifications disabled: SMTP_ENABLED is not true; no schedulers will send emails\n');
}
if (process.env.SCHEDULERS_ENABLED === 'false') {
  process.stdout.write('Schedulers disabled; zero cron scheduler registrations\n');
} else {
  scheduler.start().then((count) => {
    process.stdout.write(`Sanctions scheduler loaded ${count} source schedules\n`);
  }).catch((error) => {
    process.stderr.write(`Sanctions scheduler failed to start: ${error.message}\n`);
  });
  auditMonitorScheduler.start().then((started) => {
    if (started) process.stdout.write(`AUDIT monitor scheduler loaded at ${app.locals.config.auditMonitorCron}\n`);
  }).catch((error) => {
    process.stderr.write(`AUDIT monitor scheduler failed to start: ${error.message}\n`);
  });
  dailyDigestScheduler.start().then((started) => {
    if (started) process.stdout.write('DAILY_DIGEST scheduler loaded at 0 8 * * * UTC\n');
  }).catch((error) => {
    process.stderr.write(`DAILY_DIGEST scheduler failed to start: ${error.message}\n`);
  });
  retentionScheduler.start().then((started) => {
    if (started) process.stdout.write(`RETENTION_CHECK scheduler loaded at ${app.locals.config.retentionCheckCron} UTC\n`);
  }).catch((error) => {
    process.stderr.write(`RETENTION_CHECK scheduler failed to start: ${error.message}\n`);
  });
}
// In production, serve the React SPA from the same process
if (process.env.NODE_ENV === 'production') {
  const distPath = path.join(__dirname, '../client/dist');
  app.use(require('express').static(distPath));
  app.get('/{*path}', (req, res) => res.sendFile(path.join(distPath, 'index.html')));
}

app.listen(port, '0.0.0.0', () => {
  process.stdout.write(`Export-control API listening on ${port}\n`);
});