'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { statusFor, corroborationFor } = require('../sanctions');

const values = { confirmed: 95, possible: 85, requireCorroboration: true };

test('a generic high-score name without corroboration is a potential hit', () => {
  assert.equal(statusFor(100, values, { hasAny: false }), 'POTENTIAL_HIT');
  assert.equal(statusFor(84.99, values, { hasAny: false }), 'CLEAR');
});

test('country corroboration confirms an otherwise high-score match', () => {
  const evidence = corroborationFor(
    { country: 'AE' },
    { country_code: 'AE', remarks: null, identifiers: [] }
  );
  assert.equal(evidence.countryMatch, true);
  assert.equal(statusFor(100, values, evidence), 'CONFIRMED_HIT');
});

test('two matching address tokens corroborate a high-score match', () => {
  const evidence = corroborationFor(
    { address: '12 King Abdullah Street Amman' },
    { remarks: 'Office at King Abdullah Street Amman', identifiers: [] }
  );
  assert.equal(evidence.addressTokenOverlap >= 2, true);
  assert.equal(statusFor(96, values, evidence), 'CONFIRMED_HIT');
});

test('registration-number corroboration confirms a high-score match', () => {
  const evidence = corroborationFor(
    { registrationNo: 'REG-12345' },
    { identifiers: [{ id_type: 'REGISTRATION', id_value: 'REG-12345' }] }
  );
  assert.equal(evidence.registrationMatch, true);
  assert.equal(statusFor(95, values, evidence), 'CONFIRMED_HIT');
});

test('mid-range scores remain potential hits and do not auto-confirm', () => {
  assert.equal(statusFor(94.99, values, { hasAny: true }), 'POTENTIAL_HIT');
  assert.equal(statusFor(85, values, { hasAny: false }), 'POTENTIAL_HIT');
});