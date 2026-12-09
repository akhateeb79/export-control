'use strict';

const { normaliseName, generateNameVariants } = require('./normalise');

const TRANSLITERATION_TABLE = {
  'ال': ['al', 'el', 'ul', ''],
  'ة': ['a', 'ah', 'at', 'eh'],
  'ج': ['j', 'g', 'dj'],
  'ق': ['q', 'k', 'g', 'gh'],
  'خ': ['kh', 'ch', 'h', 'x'],
  'غ': ['gh', 'g', 'r'],
  'ث': ['th', 's', 't'],
  'ذ': ['dh', 'z', 'th', 'd'],
  'ض': ['d', 'dh', 'dt'],
  'ظ': ['z', 'dh', 'th'],
  'ع': ['a', 'aa', ''],
  'ح': ['h', 'hh'],
  'ي': ['i', 'y', 'ee', 'ie'],
  'و': ['w', 'u', 'oo', 'ou', 'o'],
  'ئ': [''],
  'ؤ': [''],
  'ء': [''],
  'أ': ['a', ''],
  'إ': ['i', ''],
  'آ': ['a', 'aa'],
  'ا': ['a'],
  'ب': ['b'],
  'ت': ['t'],
  'د': ['d'],
  'ر': ['r'],
  'ز': ['z'],
  'س': ['s'],
  'ش': ['sh'],
  'ص': ['s'],
  'ط': ['t'],
  'ف': ['f'],
  'ك': ['k'],
  'ل': ['l'],
  'م': ['m'],
  'ن': ['n'],
  'ه': ['h'],
  'ى': ['a', 'i', 'y'],
  'پ': ['p'],
  'چ': ['ch'],
  'ژ': ['zh'],
  'گ': ['g'],
};

function latinConsonantKey(value) {
  return value.replace(/(.)\1+/g, '$1').replace(/[aeiou]/g, '');
}

function transliterateArabic(value, maximumVariants = 512) {
  const options = [];
  let pos = 0;
  while (pos < value.length) {
    if (value[pos] === 'ّ' && options.length) {
      const last = options[options.length - 1];
      const doubled = [...new Set([...last, ...last.map(p => p + p)])];
      options[options.length - 1] = doubled;
      pos++;
      continue;
    }
    const pair = value.slice(pos, pos + 2);
    if (TRANSLITERATION_TABLE[pair]) {
      options.push(TRANSLITERATION_TABLE[pair]);
      pos += 2;
    } else if (TRANSLITERATION_TABLE[value[pos]]) {
      options.push(TRANSLITERATION_TABLE[value[pos]]);
      pos++;
    } else {
      options.push([value[pos] === ' ' ? ' ' : value[pos]]);
      pos++;
    }
  }

  let variants = new Set(['']);
  for (const replacements of options) {
    const next = new Set();
    for (const prefix of variants) {
      for (const r of replacements) next.add(prefix + r);
    }
    variants = next;
    if (variants.size > maximumVariants) {
      variants = new Set([...variants].sort().slice(0, maximumVariants));
    }
  }

  return [...new Set([...variants].map(v => normaliseName(v)).filter(Boolean))].sort();
}

function generateVariants(name, script) {
  const variants = new Set(generateNameVariants(name));

  if (script.toLowerCase() === 'arabic') {
    for (const transliteration of transliterateArabic(name)) {
      for (const v of generateNameVariants(transliteration)) variants.add(v);
    }
  }

  for (const v of [...variants]) {
    if (/^[a-z ]+$/.test(v)) variants.add(latinConsonantKey(v));
  }

  return [...variants].filter(Boolean).sort();
}

module.exports = { generateVariants };
