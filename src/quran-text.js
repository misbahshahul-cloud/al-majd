// Virtual mushaf model: real Uthmani verse text chunked into browsable pages.
// Each page holds a run of verses from a single surah, like a mushaf spread.
const fs = require('fs');
const path = require('path');
const { SURAHS, surahName } = require('./quran-data');

const VERSES_PER_PAGE = 12;

const BASMALA_NORM = '\u0628\u0633\u0645 \u0627\u0644\u0644\u0647 \u0627\u0644\u0631\u062d\u0645\u0646 \u0627\u0644\u0631\u062d\u064a\u0645';

// Keep only bare Arabic letters so diacritical variants of the Basmala
// compare equal to the plain spelling.
function normalizeChar(ch) {
  const code = ch.codePointAt(0);
  if (code >= 0x064b && code <= 0x065f) return '';   // harakat
  if (code === 0x0670 || code === 0x0640) return ''; // superscript alef, tatweel
  if (code >= 0x06d6 && code <= 0x06ed) return '';   // Quranic annotation marks
  if (code === 0x0671) return '\u0627';             // alef wasla -> alef
  return ch;
}

function normalizeText(t) {
  let out = '';
  for (const ch of String(t)) out += normalizeChar(ch);
  return out;
}

// If the verse starts with the Basmala, return text with it stripped;
// otherwise return null.
function stripBasmala(text) {
  if (normalizeText(text).startsWith(BASMALA_NORM) === false) return null;
  let acc = '';
  let i = 0;
  for (; i < text.length; i++) {
    acc += normalizeChar(text[i]);
    if (acc === BASMALA_NORM) { i++; break; }
    if (acc.length > BASMALA_NORM.length) return null;
  }
  return text.slice(i)
    .replace(/^[\s\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]+/, '')
    .trim();
}

const bismillahSurahs = new Set();

function loadVerses() {
  const file = path.join(__dirname, '..', 'data', 'quran-uthmani.json');
  if (fs.existsSync(file)) {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      const surahs = j && j.data && j.data.surahs;
      if (Array.isArray(surahs) && surahs.length === 114) {
        const verses = [];
        surahs.forEach((s) => {
          s.ayahs.forEach((a) => {
            let text = a.text;
            if (a.numberInSurah === 1 && s.number !== 1) {
              const stripped = stripBasmala(text);
              if (stripped !== null) {
                text = stripped;
                bismillahSurahs.add(s.number);
              }
            }
            verses.push({ s: s.number, a: a.numberInSurah, text });
          });
        });
        return verses;
      }
    } catch (e) { /* fall through to marker-only mode */ }
  }
  // Offline fallback: verse markers without text, counts from the dataset.
  return SURAHS.flatMap((s) => {
    const out = [];
    for (let a = 1; a <= s.ayahs; a++) out.push({ s: s.n, a, text: '' });
    return out;
  });
}

function buildPages() {
  const verses = loadVerses();
  const pages = [];
  let current = null;
  verses.forEach((v) => {
    if (!current || current.surah !== v.s || current.verses.length >= VERSES_PER_PAGE) {
      current = { surah: v.s, from: v.a, to: v.a, verses: [] };
      pages.push(current);
    }
    current.verses.push({ a: v.a, text: v.text });
    current.to = v.a;
  });
  return pages;
}

const PAGES = buildPages();

const { surahAyahs } = require('./quran-data');

function pageMeta() {
  // Include ayahs so the client can split cross-surah ranges correctly.
  return PAGES.map((p, i) => ({ i, surah: p.surah, name: surahName(p.surah), from: p.from, to: p.to, ayahs: surahAyahs(p.surah) }));
}

function pageDetail(i) {
  const p = PAGES[i];
  if (!p) return null;
  return {
    i,
    surah: p.surah,
    name: surahName(p.surah),
    from: p.from,
    to: p.to,
    verses: p.verses,
    bismillah: p.from === 1 && p.surah !== 1 && p.surah !== 9 && bismillahSurahs.has(p.surah),
  };
}

function firstPageOfSurah(n) {
  const idx = PAGES.findIndex((p) => p.surah === n);
  return idx < 0 ? 0 : idx;
}

module.exports = { pageMeta, pageDetail, firstPageOfSurah, totalPages: PAGES.length };
