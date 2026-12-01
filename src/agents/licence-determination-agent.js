'use strict';

const licence = require('../../api/licence');

function createLicenceDeterminationAgent(options) {
  return licence.createLicenceService(options);
}

module.exports = {
  createLicenceDeterminationAgent,
  createLicenceService: createLicenceDeterminationAgent,
  getCaseResults: licence.getCaseResults,
  loadExceptions: licence.loadExceptions,
  publishedAgent: licence.publishedAgent
};