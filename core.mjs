export const DAY = 86_400_000;
export const COLORS = ['violet', 'mint', 'amber', 'blue', 'rose'];
export const RATINGS = ['again', 'hard', 'good', 'easy'];
const iso = value => new Date(value).toISOString();
const clone = value => structuredClone(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const text = (value, max, empty = false) => typeof value === 'string' && value.length <= max && (empty || value.trim().length > 0);
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && iso(value) === value;
const idValid = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
function assert(ok, message) { if (!ok) throw new Error(message); }
function cleanText(value, max, label) {
  const result = String(value ?? '').trim();
  assert(text(result, max), `${label} must contain 1–${max.toLocaleString()} characters.`);
  return result;
}
export function newLibrary(now = Date.now()) {
  return { version: 1, revision: 0, createdAt: iso(now), decks: [], cards: [], history: [], settings: { dailyGoal: 20 } };
}
export function createDeck(state, { id, name, color = 'violet', sample = false }, now = Date.now()) {
  assert(idValid(id) && !state.decks.some(deck => deck.id === id), 'This deck identifier is already in use.');
  assert(COLORS.includes(color), 'Choose a valid deck color.');
  const next = clone(state);
  next.decks.push({ id, name: cleanText(name, 80, 'Deck name'), color, sample: Boolean(sample), createdAt: iso(now) });
  return next;
}
export function updateDeck(state, id, { name, color }, expected) {
  assert(COLORS.includes(color), 'Choose a valid deck color.');
  const next = clone(state), deck = next.decks.find(item => item.id === id);
  assert(deck, 'This deck no longer exists.');
  assert(!expected || (deck.name === expected.name && deck.color === expected.color), 'This deck changed in another tab. Reopen it before saving your edit.');
  Object.assign(deck, { name: cleanText(name, 80, 'Deck name'), color });
  return next;
}
export function deleteDeck(state, id, expectedRevision) {
  assert(expectedRevision === undefined || state.revision === expectedRevision, 'Your library changed while the deletion dialog was open. Refresh the page and review the latest contents before deleting.');
  const next = clone(state);
  const removed = new Set(next.cards.filter(card => card.deckId === id).map(card => card.id));
  next.decks = next.decks.filter(deck => deck.id !== id);
  next.cards = next.cards.filter(card => card.deckId !== id);
  next.history = next.history.filter(item => item.deckId !== id && !removed.has(item.cardId));
  return next;
}
export function createCard(state, { id, deckId, front, back }, now = Date.now()) {
  assert(idValid(id) && !state.cards.some(card => card.id === id), 'This card identifier is already in use.');
  assert(state.decks.some(deck => deck.id === deckId), 'Choose an existing deck.');
  const next = clone(state);
  next.cards.push({ id, deckId, front: cleanText(front, 10000, 'Question'), back: cleanText(back, 20000, 'Answer'), createdAt: iso(now), updatedAt: iso(now), dueAt: iso(now), intervalDays: 0, ease: 2.5, repetitions: 0, lapses: 0, reviews: 0 });
  return next;
}
export function updateCard(state, id, { deckId, front, back }, now = Date.now(), expectedUpdatedAt) {
  assert(state.decks.some(deck => deck.id === deckId), 'Choose an existing deck.');
  const next = clone(state), card = next.cards.find(item => item.id === id);
  assert(card, 'This card no longer exists.');
  assert(expectedUpdatedAt === undefined || card.updatedAt === expectedUpdatedAt, 'This card changed in another tab. Reopen it before saving your edit.');
  // Historical deck attribution is kept even when a card moves to another deck.
  Object.assign(card, { deckId, front: cleanText(front, 10000, 'Question'), back: cleanText(back, 20000, 'Answer'), updatedAt: iso(now) });
  return next;
}
export function deleteCard(state, id, expectedRevision) {
  assert(expectedRevision === undefined || state.revision === expectedRevision, 'Your library changed while the deletion dialog was open. Refresh the page and review the latest contents before deleting.');
  const next = clone(state);
  next.cards = next.cards.filter(card => card.id !== id);
  next.history = next.history.filter(item => item.cardId !== id);
  return next;
}
export function schedule(card, rating, now = Date.now()) {
  assert(RATINGS.includes(rating), 'Choose a valid review rating.');
  assert(Number.isFinite(Number(now)), 'Review time is invalid.');
  let intervalDays, ease = card.ease, repetitions = card.repetitions, lapses = card.lapses;
  if (rating === 'again') {
    intervalDays = 0; repetitions = 0; lapses++; ease = Math.max(1.3, ease - 0.2);
  } else {
    if (rating === 'hard') { intervalDays = Math.max(1, Math.round(card.intervalDays * 1.2)); ease = Math.max(1.3, ease - 0.15); }
    if (rating === 'good') intervalDays = repetitions === 0 ? 1 : repetitions === 1 ? Math.max(6, card.intervalDays) : Math.max(1, Math.round(card.intervalDays * ease));
    if (rating === 'easy') { intervalDays = repetitions === 0 ? 4 : Math.max(6, Math.round(card.intervalDays * ease * 1.3)); ease = Math.min(3.5, ease + 0.15); }
    intervalDays = Math.min(3650, intervalDays); repetitions++;
  }
  return { intervalDays, ease: Math.round(ease * 100) / 100, repetitions, lapses, reviews: card.reviews + 1, dueAt: iso(Number(now) + (rating === 'again' ? 600000 : intervalDays * DAY)), updatedAt: iso(now) };
}
export function reviewCard(state, id, rating, historyId, now = Date.now(), expectedReviews, expectedUpdatedAt) {
  const next = clone(state), card = next.cards.find(item => item.id === id);
  assert(card, 'This card was removed. Refresh your review queue.');
  assert(expectedReviews === undefined || card.reviews === expectedReviews, 'This card was reviewed in another tab. Start a fresh session.');
  assert(expectedUpdatedAt === undefined || card.updatedAt === expectedUpdatedAt, 'This card was edited in another tab. Start a fresh session.');
  assert(idValid(historyId) && !next.history.some(item => item.id === historyId), 'This review was already saved.');
  Object.assign(card, schedule(card, rating, now));
  next.history.push({ id: historyId, cardId: id, deckId: card.deckId, reviewedAt: iso(now), rating, intervalDays: card.intervalDays });
  return next;
}
export function dueCards(state, now = Date.now(), deckId = '') {
  return state.cards.filter(card => (!deckId || card.deckId === deckId) && Date.parse(card.dueAt) <= Number(now)).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || a.id.localeCompare(b.id));
}
export function dayKey(timestamp) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function stats(state, now = Date.now()) {
  const counts = new Map();
  for (const item of state.history) { const key = dayKey(item.reviewedAt); counts.set(key, (counts.get(key) || 0) + 1); }
  const days = Array.from({ length: 7 }, (_, index) => { const d = new Date(now); d.setDate(d.getDate() - (6 - index)); return { date: dayKey(d), label: d.toLocaleDateString('en', { weekday: 'short' }), count: counts.get(dayKey(d)) || 0 }; });
  let streak = 0, cursor = new Date(now);
  if (!counts.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (counts.has(dayKey(cursor))) { streak++; cursor.setDate(cursor.getDate() - 1); }
  const latest = [...state.history].sort((a, b) => Date.parse(b.reviewedAt) - Date.parse(a.reviewedAt));
  const reviewed = state.cards.filter(card => card.reviews > 0).length;
  return { today: counts.get(dayKey(now)) || 0, total: state.history.length, due: dueCards(state, now).length, streak, days, latest: latest.slice(0, 5), reviewed, longInterval: state.cards.filter(card => card.intervalDays >= 21).length };
}
export function validateLibrary(raw) {
  assert(object(raw) && raw.version === 1, 'This backup uses an unsupported library format.');
  assert(Number.isSafeInteger(raw.revision) && raw.revision >= 0 && date(raw.createdAt), 'The library metadata is invalid.');
  assert(Array.isArray(raw.decks) && Array.isArray(raw.cards) && Array.isArray(raw.history), 'The backup is missing a library section.');
  assert(object(raw.settings) && Number.isInteger(raw.settings.dailyGoal) && raw.settings.dailyGoal >= 1 && raw.settings.dailyGoal <= 1000, 'The daily goal is invalid.');
  const deckIds = new Set(), cardIds = new Set(), reviewIds = new Set();
  for (const d of raw.decks) {
    assert(object(d) && idValid(d.id) && !deckIds.has(d.id), 'The backup contains a duplicate or invalid deck identifier.');
    assert(text(d.name, 80) && COLORS.includes(d.color) && typeof d.sample === 'boolean' && date(d.createdAt), 'A deck in the backup is invalid.');
    deckIds.add(d.id);
  }
  for (const c of raw.cards) {
    assert(object(c) && idValid(c.id) && !cardIds.has(c.id), 'The backup contains a duplicate or invalid card identifier.');
    assert(deckIds.has(c.deckId), 'A card refers to a missing deck.');
    assert(text(c.front, 10000) && text(c.back, 20000), 'A card question or answer is invalid.');
    assert(date(c.createdAt) && date(c.updatedAt) && date(c.dueAt), 'A card date is invalid.');
    assert(finite(c.intervalDays, 0, 3650) && Number.isInteger(c.intervalDays) && finite(c.ease, 1.3, 3.5), 'A card schedule is invalid.');
    assert(['repetitions', 'lapses', 'reviews'].every(key => Number.isSafeInteger(c[key]) && c[key] >= 0), 'A card review count is invalid.');
    cardIds.add(c.id);
  }
  for (const h of raw.history) {
    assert(object(h) && idValid(h.id) && !reviewIds.has(h.id), 'The backup contains a duplicate or invalid review identifier.');
    assert(cardIds.has(h.cardId) && deckIds.has(h.deckId) && date(h.reviewedAt) && RATINGS.includes(h.rating) && finite(h.intervalDays, 0, 3650) && Number.isInteger(h.intervalDays), 'A review record is invalid.');
    reviewIds.add(h.id);
  }
  // Rebuild allowed fields only. Never retain arbitrary properties from imported JSON.
  return { version: 1, revision: raw.revision, createdAt: raw.createdAt,
    decks: raw.decks.map(({ id, name, color, sample, createdAt }) => ({ id, name, color, sample, createdAt })),
    cards: raw.cards.map(({ id, deckId, front, back, createdAt, updatedAt, dueAt, intervalDays, ease, repetitions, lapses, reviews }) => ({ id, deckId, front, back, createdAt, updatedAt, dueAt, intervalDays, ease, repetitions, lapses, reviews })),
    history: raw.history.map(({ id, cardId, deckId, reviewedAt, rating, intervalDays }) => ({ id, cardId, deckId, reviewedAt, rating, intervalDays })), settings: { dailyGoal: raw.settings.dailyGoal } };
}
export function exportLibrary(state, now = Date.now()) { return JSON.stringify({ format: 'recall-studio', version: 1, exportedAt: iso(now), library: validateLibrary(state) }, null, 2); }
export function parseBackup(json) {
  let raw;
  try { raw = JSON.parse(json); } catch { throw new Error('This file is not valid JSON. Choose a Recall Studio backup.'); }
  assert(object(raw) && raw.format === 'recall-studio' && raw.version === 1 && date(raw.exportedAt), 'Choose a version 1 Recall Studio backup.');
  return validateLibrary(raw.library);
}
export function mergeLibrary(current, incoming) {
  const left = validateLibrary(current), right = validateLibrary(incoming);
  const maps = Object.fromEntries(['decks', 'cards', 'history'].map(key => [key, new Map(left[key].map(item => [item.id, item]))]));
  // Existing records win: importing an old backup never rolls back newer reviews.
  const existingCardIds = new Set(left.cards.map(card => card.id));
  for (const key of ['decks', 'cards', 'history']) for (const item of right[key]) {
    if (key === 'history' && existingCardIds.has(item.cardId)) continue;
    if (!maps[key].has(item.id)) maps[key].set(item.id, item);
  }
  return validateLibrary({ ...left, decks: [...maps.decks.values()], cards: [...maps.cards.values()], history: [...maps.history.values()] });
}
export function replaceLibrary(current, incoming, expectedRevision) {
  assert(current.revision === expectedRevision, 'Your library changed while this backup was open. Close this dialog and import again before replacing it.');
  return validateLibrary(incoming);
}
export function sampleLibrary(now = Date.now()) {
  let result = createDeck(newLibrary(now), { id: 'sample-cs', name: 'CS essentials', color: 'violet', sample: true }, now);
  const cards = [
    ['What makes a stack a LIFO structure?', 'The last item pushed is the first item popped. Think of a stack of plates.'],
    ['When does binary search run in O(log n) time?', 'When searching a sorted collection with efficient random access, repeatedly halving the remaining search space.'],
    ['How is a queue different from a stack?', 'A queue is first in, first out (FIFO). A stack is last in, first out (LIFO).'],
    ['What does an HTTP 404 response mean?', 'The server could not find a current representation of the requested resource.'],
    ['What is a pure function?', 'A function whose return value depends only on its inputs and that causes no observable side effects.'],
    ['What problem does a database transaction solve?', 'It groups related changes so they can commit together or roll back together, according to the database’s transaction guarantees.']
  ];
  cards.forEach(([front, back], index) => { result = createCard(result, { id: `sample-card-${index + 1}`, deckId: 'sample-cs', front, back }, now); });
  return result;
}
