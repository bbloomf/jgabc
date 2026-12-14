// Sanity checks for the psalm and canticle texts that get pointed to psalm tones:
// the files in psalms/, the files in psalms/NovaVulgata/, and the inline texts
// in canticumMap.json.  Each check collects every offending verse, so a failure
// lists all of them as "<source>:<line number>: <verse>".
const { describe, test, expect } = require('bun:test');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const psalmsDir = path.join(root, 'psalms');
const novaDir = path.join(psalmsDir, 'NovaVulgata');
const canticumMap = JSON.parse(fs.readFileSync(path.join(root, 'canticumMap.json'), 'utf8'));
const psalmMap = JSON.parse(fs.readFileSync(path.join(root, 'psalmMap.json'), 'utf8'));

// Split a text into verses the same way verseRef.js does (plus dropping the BOM).
const toLines = text => text.replace(/^﻿/, '').trim().replace(/\r\n?/g, '\n').split('\n');

// psalms/NovaVulgata.txt is the whole psalter in a different format (headings
// and verse numbers), so it is not a one-verse-per-line file.
const textFiles = dir => fs.readdirSync(dir)
  .filter(name => name.endsWith('.txt') && name !== 'NovaVulgata.txt')
  .sort();
// A verse may begin with its verse number (as in "30 Quia vidérunt..."); the
// checks look at the verse without it.
const withoutVerseNumber = line => line.replace(/^\d+[a-z]? (?=\S)/, '');
const readSources = (dir, label) => textFiles(dir).map(name => ({
  name: label + name,
  lines: toLines(fs.readFileSync(path.join(dir, name), 'utf8')).map(withoutVerseNumber)
}));

const liberSources = readSources(psalmsDir, 'psalms/');
const novaSources = readSources(novaDir, 'psalms/NovaVulgata/');
const inlineSources = Object.keys(canticumMap)
  .filter(key => typeof canticumMap[key].text === 'string')
  .map(key => ({ name: 'canticumMap.json "' + key + '"', lines: toLines(canticumMap[key].text) }));

// These two are responsorial: the verse halves and the "R/. Allelúia" style
// responses are on separate lines, so they do not follow the one-verse-per-line
// layout the mediant checks assume.
const responsorial = new Set([
  'psalms/NovaVulgata/Canticum Cf. 1 Tim 3, 16.txt',
  'psalms/NovaVulgata/Canticum Cf. Ap 19,1-2. 5-7.txt'
]);

const count = (line, mark) => line.split(mark).length - 1;

// Each check returns true when the verse is fine.
const checks = {
  'has a mediant (*)': line => count(line, '*') >= 1,
  'has only one mediant (*)': line => count(line, '*') <= 1,
  // A † after the mediant is allowed: there it is sung as a simple pause.
  'has at most one flex (†) before the mediant': line => count(line.split('*')[0], '†') <= 1,
  'has a space on both sides of * and †': line => !/\S[*†]|[*†]\S/.test(line),
  'has words in every part around * and †': line =>
    line.split(/[*†]/).every(part => /[A-Za-zÀ-ÿ]{2}/.test(part)),
  'is not blank': line => line.trim() !== '',
  'has no double spaces or tabs': line => !/ {2}|\t/.test(line.trim()),
  // Catches mojibake, verse numbers, headings like "(Deut 32, 1-12)" and
  // accents typed as combining marks.  The one combining mark allowed is the
  // acute over œ, which has no precomposed form.
  'uses only Latin letters and punctuation': line =>
    /^(?:[A-Za-zÀ-ÖØ-öø-ÿŒœǼǽ ,.;:!?()«»“”*†]|[Œœ]\u0301)*$/.test(line),
  'is in Unicode NFC': line => line.normalize('NFC') === line
};

function offenders(sources, check) {
  const failures = [];
  for (const source of sources) {
    source.lines.forEach((line, index) => {
      if (!check(line)) failures.push(source.name + ':' + (index + 1) + ': ' + line);
    });
  }
  return failures;
}

function describeTexts(title, sources) {
  describe(title, () => {
    test('there are texts to check', () => {
      expect(sources.length).toBeGreaterThan(0);
    });
    for (const [name, check] of Object.entries(checks)) {
      test('every verse ' + name, () => {
        expect(offenders(sources, check)).toEqual([]);
      });
    }
  });
}

describeTexts('psalms/*.txt', liberSources);
describeTexts('canticumMap.json inline texts', inlineSources);
describeTexts('psalms/NovaVulgata/*.txt', novaSources.filter(source => !responsorial.has(source.name)));

describe('psalms/ has every psalm', () => {
  test('001.txt through 150.txt exist', () => {
    const missing = [];
    for (let psalm = 1; psalm <= 150; ++psalm) {
      const name = ('00' + psalm).slice(-3) + '.txt';
      if (!fs.existsSync(path.join(psalmsDir, name))) missing.push(name);
    }
    expect(missing).toEqual([]);
  });
});

// A verse map has one entry per scripture verse: the index of the line in the
// text where that verse begins.  psalmMap entries may start with nulls for
// title verses that have no line.
function mapProblems(map, lineCount) {
  const problems = [];
  if (!Array.isArray(map) || !map.length) return ['map is missing or empty'];
  const firstNumber = map.findIndex(entry => entry !== null);
  const numbers = map.slice(firstNumber);
  if (firstNumber < 0) return ['map has no line numbers'];
  if (numbers.some(entry => !Number.isInteger(entry) || entry < 0)) {
    problems.push('entries must be non-negative integers (nulls only at the start)');
    return problems;
  }
  if (numbers[0] !== 0) problems.push('first line number is ' + numbers[0] + ', not 0');
  if (numbers.some((entry, i) => i && entry < numbers[i - 1])) problems.push('line numbers decrease');
  const max = Math.max(...numbers);
  if (max >= lineCount) problems.push('points at line index ' + max + ' but the text has only ' + lineCount + ' lines');
  return problems;
}

describe('canticumMap.json', () => {
  const keys = Object.keys(canticumMap);

  test('every entry has a ref of the form "Book chapter: verses"', () => {
    const bad = keys.filter(key => !/^(?:\d )?[A-Za-z]+ \d+: \d+(?:-\d+)?(?:, \d+(?:-\d+)?)*$/.test(canticumMap[key].ref || ''));
    expect(bad).toEqual([]);
  });

  test('every entry without inline text has a file in psalms/', () => {
    const missing = keys.filter(key => typeof canticumMap[key].text !== 'string' &&
      !fs.existsSync(path.join(psalmsDir, key + '.txt')));
    expect(missing).toEqual([]);
  });

  test('every map fits its text', () => {
    const failures = [];
    for (const key of keys) {
      const entry = canticumMap[key];
      let lines;
      if (typeof entry.text === 'string') lines = toLines(entry.text);
      else if (fs.existsSync(path.join(psalmsDir, key + '.txt'))) {
        lines = toLines(fs.readFileSync(path.join(psalmsDir, key + '.txt'), 'utf8'));
      } else continue; // reported by the test above
      for (const problem of mapProblems(entry.map, lines.length)) failures.push(key + ': ' + problem);
    }
    expect(failures).toEqual([]);
  });

  test('every map has one entry per verse from the first to the last verse of its ref', () => {
    const failures = [];
    for (const key of keys) {
      const entry = canticumMap[key];
      const verses = ((entry.ref || '').split(': ')[1] || '').match(/\d+/g);
      if (!verses || !Array.isArray(entry.map)) continue; // reported by the tests above
      const expected = verses[verses.length - 1] - verses[0] + 1;
      if (entry.map.length !== expected) {
        failures.push(key + ' (' + entry.ref + '): ' + entry.map.length + ' map entries for ' + expected + ' verses');
      }
    }
    expect(failures).toEqual([]);
  });
});

describe('psalmMap.json', () => {
  test('has a map for each of the 150 psalms', () => {
    expect(psalmMap.length).toBe(150);
  });

  test('every map fits its psalm', () => {
    const failures = [];
    psalmMap.forEach((map, index) => {
      const name = ('00' + (index + 1)).slice(-3) + '.txt';
      if (!fs.existsSync(path.join(psalmsDir, name))) return; // reported above
      const lines = toLines(fs.readFileSync(path.join(psalmsDir, name), 'utf8'));
      for (const problem of mapProblems(map, lines.length)) failures.push(name + ': ' + problem);
    });
    expect(failures).toEqual([]);
  });
});
