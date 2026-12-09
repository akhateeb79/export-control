'use strict';

const LEGAL_SUFFIXES = [
  'f z l l c', 'f z c o', 'fz llc', 'fzllc', 'fzco', 'fze', 'dmcc',
  'establishment', 'est', 'international', 'limited', 'trading', 'company',
  'gesellschaft mit beschrankter haftung', 'gmbh', 'holding', 'group',
  'gen trdg', 'intl', 'pjsc', 'psc', 'wll', 'spc', 's a', 'b v', 'sa', 'bv',
  'llc', 'l l c', 'ltd', 'corp', 'inc', 'co',
].sort((a, b) => b.length - a.length);

const HONORIFICS = [
  'sheikh', 'sh', 'al haj', 'haji', 'dr', 'eng', 'mr', 'mrs',
  'sayed', 'sayyid', 'prof', 'h e',
].sort((a, b) => b.length - a.length);

const PARTICLE_ALIASES = [
  ['bin', 'ben', 'ibn', 'bn', 'b'],
  ['abu', 'abo', 'abou', 'aboo'],
  ['abd', 'abdul', 'abdel', 'abdal', 'abd al', 'abd el'],
  ['umm', 'om'],
];

function foldDiacritics(value) {
  return value.normalize('NFKD').replace(/\p{Mn}/gu, '');
}

function asTokens(value) {
  return value.split(/\s+/).filter(Boolean);
}

function cleanText(value) {
  const folded = foldDiacritics(String(value || '')).toLowerCase();
  const chars = [];
  for (const c of folded) {
    if ("-''`".includes(c)) {
      chars.push(' ');
    } else if (/[\p{L}\p{N}]/u.test(c)) {
      chars.push(c);
    } else {
      chars.push(' ');
    }
  }
  return asTokens(chars.join('')).join(' ');
}

function removeWholeWordPhrases(value, phrases) {
  let output = value;
  for (const phrase of phrases) {
    const pattern = phrase.split(' ').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    output = output.replace(new RegExp(`\\b${pattern}\\b`, 'g'), ' ');
  }
  return asTokens(output).join(' ');
}

function normaliseName(rawName) {
  let value = cleanText(rawName);
  value = removeWholeWordPhrases(value, HONORIFICS);
  return removeWholeWordPhrases(value, LEGAL_SUFFIXES);
}

function replaceParticleAliases(tokens) {
  const output = [...tokens];
  for (const aliases of PARTICLE_ALIASES) {
    const aliasSet = new Set(aliases);
    for (let i = 0; i < output.length; i++) {
      if (aliasSet.has(output[i])) output[i] = aliases[0];
    }
  }
  return output;
}

function generateNameVariants(rawName) {
  const base = normaliseName(rawName);
  if (!base) return [];

  const variants = new Set([base]);
  const canonicalParticles = replaceParticleAliases(asTokens(base));
  variants.add(canonicalParticles.join(' '));

  if (canonicalParticles.length && ['al', 'el', 'ul'].includes(canonicalParticles[0])) {
    variants.add(canonicalParticles.slice(1).join(' '));
    if (canonicalParticles.length > 1) {
      variants.add(canonicalParticles[0] + canonicalParticles.slice(1).join(''));
    }
  }

  const first = canonicalParticles[0] || '';
  if (['abd', 'abdul', 'abdel', 'abdal'].includes(first) && canonicalParticles.length > 1) {
    variants.add(canonicalParticles.join(' '));
    const fused = canonicalParticles[0] + canonicalParticles[1]
      + (canonicalParticles.length > 2 ? ' ' + canonicalParticles.slice(2).join(' ') : '');
    variants.add(fused);
  }

  for (const aliases of PARTICLE_ALIASES) {
    if (canonicalParticles.includes(aliases[0])) {
      for (const alias of aliases) {
        variants.add(canonicalParticles.map(t => t === aliases[0] ? alias : t).join(' '));
      }
      variants.add(canonicalParticles.filter(t => t !== aliases[0]).join(' '));
    }
  }

  return [...variants].filter(Boolean).sort();
}

module.exports = { normaliseName, generateNameVariants, asTokens, PARTICLE_ALIASES };
