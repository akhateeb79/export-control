'use strict';

// LCS-based normalized similarity (matches rapidfuzz ratio semantics)
function lcs(s1, s2) {
  const m = s1.length, n = s2.length;
  let prev = new Array(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    const curr = new Array(n + 1).fill(0);
    for (let j = 1; j <= n; j++) {
      curr[j] = s1[i - 1] === s2[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1]);
    }
    prev = curr;
  }
  return prev[n];
}

function ratio(s1, s2) {
  const total = s1.length + s2.length;
  if (!total) return 100;
  return (2 * lcs(s1, s2) / total) * 100;
}

function tokenSortRatio(s1, s2) {
  const sort = s => s.split(/\s+/).filter(Boolean).sort().join(' ');
  return ratio(sort(s1), sort(s2));
}

function tokenSetRatio(s1, s2) {
  const set1 = new Set(s1.split(/\s+/).filter(Boolean));
  const set2 = new Set(s2.split(/\s+/).filter(Boolean));
  const intersection = [...set1].filter(t => set2.has(t)).sort();
  const diff1 = [...set1].filter(t => !set2.has(t)).sort();
  const diff2 = [...set2].filter(t => !set1.has(t)).sort();
  const t0 = intersection.join(' ');
  const t1 = [t0, ...diff1].filter(Boolean).join(' ');
  const t2 = [t0, ...diff2].filter(Boolean).join(' ');
  return Math.max(ratio(t0, t1), ratio(t0, t2), ratio(t1, t2));
}

function jaro(s1, s2) {
  if (s1 === s2) return 1;
  const matchDist = Math.max(Math.floor(Math.max(s1.length, s2.length) / 2) - 1, 0);
  const s1Matches = new Array(s1.length).fill(false);
  const s2Matches = new Array(s2.length).fill(false);
  let matches = 0;
  for (let i = 0; i < s1.length; i++) {
    const start = Math.max(0, i - matchDist);
    const end = Math.min(i + matchDist + 1, s2.length);
    for (let j = start; j < end; j++) {
      if (!s2Matches[j] && s1[i] === s2[j]) {
        s1Matches[i] = true;
        s2Matches[j] = true;
        matches++;
        break;
      }
    }
  }
  if (!matches) return 0;
  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!s1Matches[i]) continue;
    while (!s2Matches[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }
  return (matches / s1.length + matches / s2.length + (matches - transpositions / 2) / matches) / 3;
}

function jaroWinkler(s1, s2, p = 0.1) {
  const j = jaro(s1, s2);
  let prefix = 0;
  for (let i = 0; i < Math.min(4, s1.length, s2.length); i++) {
    if (s1[i] === s2[i]) prefix++;
    else break;
  }
  return j + prefix * p * (1 - j);
}

const ALGORITHMS = [
  ['token_set_ratio', tokenSetRatio],
  ['token_sort_ratio', tokenSortRatio],
  ['jaro_winkler', (a, b) => jaroWinkler(a, b) * 100],
];

function scoreCandidate(variants, matchedName, generateVariantsFn) {
  const candidateVariants = generateVariantsFn(matchedName, 'latin');
  let winningScore = -1, winningVariant = '', winningAlgorithm = '';
  for (const variant of variants) {
    for (const candidateVariant of candidateVariants) {
      for (const [algorithmName, algorithm] of ALGORITHMS) {
        const score = algorithm(variant, candidateVariant);
        if (
          score > winningScore ||
          (score === winningScore && (variant > winningVariant ||
            (variant === winningVariant && algorithmName > winningAlgorithm)))
        ) {
          winningScore = score;
          winningVariant = variant;
          winningAlgorithm = algorithmName;
        }
      }
    }
  }
  return { score: winningScore, triggeringVariant: winningVariant, triggeringAlgorithm: winningAlgorithm };
}

module.exports = { scoreCandidate };
