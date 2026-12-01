'use strict';

const nodemailer = require('nodemailer');

function smtpOptions(environment = process.env) {
  if (environment.SMTP_ENABLED !== 'true') return null;
  if (!environment.SMTP_HOST) return null;
  const options = {
    host: environment.SMTP_HOST,
    port: Number(environment.SMTP_PORT || 587),
    secure: environment.SMTP_SECURE === 'true'
  };
  if (environment.SMTP_USER && environment.SMTP_PASSWORD) {
    options.auth = {
      user: environment.SMTP_USER,
      pass: environment.SMTP_PASSWORD
    };
  }
  return options;
}

async function recipientsFor(client, message, environment) {
  if (message.recipient_rule?.startsWith('ROLE:')) {
    const role = message.recipient_rule.slice('ROLE:'.length);
    const result = await client.query(
      `SELECT email, notification_preferences
         FROM users
        WHERE ${message.global_recipient ? 'TRUE' : 'tenant_id = $1'}
          AND role = $2 AND status = 'ACTIVE'
        ORDER BY email`,
      message.global_recipient ? [role] : [message.tenant_id, role]
    );
    return result.rows
      .filter((row) => {
        const preferences = row.notification_preferences || {};
        const preference = preferences[message.event_code] || preferences[message.finding_type] || {};
        return preference.email !== false;
      })
      .map((row) => row.email);
  }
  if (message.recipient_rule === 'PLATFORM_OPS' && environment.PLATFORM_OPS_EMAIL) {
    return [environment.PLATFORM_OPS_EMAIL];
  }
  return [];
}

async function subjectAndBody(client, message) {
  if (message.digest) {
    return {
      subject: `Daily Compliance Alert Digest — ${message.digestDate || new Date().toISOString().slice(0, 10)}`,
      body: message.digest
    };
  }
  if (message.finding_id) {
    return {
      subject: `${message.urgent ? '[URGENT] ' : ''}Audit finding: ${message.finding_type}`,
      body: [
        `Severity: ${message.severity}`,
        `Affected cases: ${message.affected_count}`,
        '',
        message.detail,
        '',
        `Recommended action: ${message.recommendation}`,
        '',
        'AI-generated analysis. Review by a Compliance Officer or CECO is required before action.'
      ].join('\n')
    };
  }
  const template = await client.query(
    `SELECT content
       FROM messages
      WHERE message_key = $1 AND locale = 'en'
      LIMIT 1`,
    [message.template_key]
  );
  const subject = `${message.urgent ? '[URGENT] ' : ''}Compliance case ${message.to_state}`;
  const body = template.rows[0]?.content
    || `Case ${message.case_id} changed from ${message.from_state} to ${message.to_state}.`;
  return { subject, body };
}

function createNotificationDelivery({ environment = process.env, transport } = {}) {
  const options = smtpOptions(environment);
  const transporter = transport || (options ? nodemailer.createTransport(options) : null);

  async function deliver(message, client) {
    if (process.env.SMTP_ENABLED !== 'true') return { delivered: false, fallback: true, disabled: true, recipients: [] };
    const recipients = message.recipients || await recipientsFor(client, message, environment);
    const { subject, body } = await subjectAndBody(client, message);
    if (!transporter || !recipients.length) {
      console.log(JSON.stringify({
        type: 'notification',
        channel: message.channel,
        recipients,
        subject,
        case_id: message.case_id,
        fallback: true
      }));
      return { delivered: false, fallback: true, recipients };
    }
    const info = await transporter.sendMail({
      from: environment.SMTP_FROM || environment.SMTP_USER,
      to: recipients.join(','),
      subject,
      text: body
    });
    return { delivered: true, fallback: false, recipients, message_id: info.messageId };
  }

  return { deliver };
}

module.exports = { createNotificationDelivery, smtpOptions };