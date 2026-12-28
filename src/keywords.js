function normalizeKeyword_(word) {
  return word.trim().normalize('NFC').replace(/\s+/g, ' ').toLowerCase();
}

function uniqueKeywords_(words) {
  const seen = new Set();
  const result = [];
  for (const word of words) {
    const key = normalizeKeyword_(word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(word.trim());
  }
  return result;
}

const DEFAULT_KEYWORDS = uniqueKeywords_(Object.values(KEYWORDS_BY_LANGUAGE).flat());

function keywords_(settings) {
  return settings.keywords?.length ? settings.keywords : DEFAULT_KEYWORDS;
}

function vacationMatcher_(settings) {
  const words = keywords_(settings).map(normalizeKeyword_);
  return event => isVacation_(event, words);
}

function isVacation_(event, words = DEFAULT_KEYWORDS.map(normalizeKeyword_)) {
  if (event.status === 'cancelled' || !event.start || !event.start.date ||
      !event.end || !event.end.date) return false;
  if ((event.attendees || []).some(a => a.self && a.responseStatus === 'declined')) return false;
  const title = normalizeKeyword_(event.summary || '');
  // User keywords are literal, including punctuation such as PTO+ or Time-off.
  return words.some(word => title === word || title.startsWith('[' + word + ']') ||
    (title.startsWith(word) && /^\s*[:–—-]/.test(title.slice(word.length))));
}
