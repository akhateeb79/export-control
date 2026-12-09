'use strict';

const { generateVariants } = require('./variants');
const { retrieveCandidates } = require('./repository');
const { scoreCandidate } = require('./scorer');

const MIN_SIMILARITY = parseFloat(process.env.MATCHING_MIN_SIMILARITY || '0.3');
const MAX_CANDIDATES = parseInt(process.env.MATCHING_MAX_CANDIDATES || '50', 10);
const MIN_SCORE = parseFloat(process.env.MATCHING_MIN_SCORE || '0.0');

async function screen(client, name, script, country = null) {
  const started = Date.now();
  const variants = generateVariants(name, script);
  const retrieved = await retrieveCandidates(client, variants, country, MIN_SIMILARITY, MAX_CANDIDATES);

  const candidates = [];
  for (const row of retrieved) {
    const { score, triggeringVariant, triggeringAlgorithm } = scoreCandidate(
      variants,
      row.matched_name,
      generateVariants
    );
    if (score >= MIN_SCORE) {
      candidates.push({
        sanctions_entry_id: row.sanctions_entry_id,
        score: Math.round(score * 100) / 100,
        triggering_variant: triggeringVariant,
        triggering_algorithm: triggeringAlgorithm,
        matched_name: row.matched_name,
        source_list: row.source_list,
        country_code: row.country_code || null,
        remarks: row.remarks || null,
        identifiers: row.identifiers || [],
      });
    }
  }

  candidates.sort((a, b) =>
    b.score !== a.score ? b.score - a.score :
    a.sanctions_entry_id !== b.sanctions_entry_id ? a.sanctions_entry_id.localeCompare(b.sanctions_entry_id) :
    a.matched_name.localeCompare(b.matched_name)
  );

  return {
    candidates,
    max_score: candidates.length ? candidates[0].score : 0.0,
    screening_duration_ms: Date.now() - started,
  };
}

module.exports = { screen };
