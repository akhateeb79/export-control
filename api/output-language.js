'use strict';

const prohibitedPhrases = [
  ['no', 'licence', 'is', 'required'].join(' '),
  ['is', 'compliant'].join(' '),
  ['you', 'may', 'proceed'].join(' '),
  ['the', 'party', 'is', 'clean'].join(' ')
];

function assertPermittedLanguage(value) {
  const visit = (item) => {
    if (typeof item === 'string') {
      const normalised = item
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (prohibitedPhrases.some((phrase) => normalised.includes(phrase))) {
        const error = new Error('Generated output includes prohibited determination language');
        error.code = 'MODEL_OUTPUT_INVALID';
        throw error;
      }
      return;
    }
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    if (item && typeof item === 'object') Object.values(item).forEach(visit);
  };
  visit(value);
}

module.exports = { assertPermittedLanguage };