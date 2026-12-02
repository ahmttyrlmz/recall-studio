import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, newLibrary, sampleLibrary, createDeck, createCard, updateCard, updateDeck, deleteCard, deleteDeck, schedule, reviewCard, dueCards, stats, validateLibrary, parseBackup, exportLibrary, mergeLibrary, replaceLibrary } from './core.mjs';
const NOW = Date.parse('2026-12-02T12:00:00.000Z');
const card = () => sampleLibrary(NOW).cards[0];
test('sample deck is explicitly labeled and all six cards are initially due', () => {
  const state = sampleLibrary(NOW);
  assert.equal(state.decks[0].sample, true);
  assert.equal(dueCards(state, NOW).length, 6);
  assert.deepEqual(validateLibrary(state), state);
});
test('successful reviews progress from one day to six days then ease-scaled intervals', () => {
  let c = card();
  c = { ...c, ...schedule(c, 'good', NOW) }; assert.equal(c.intervalDays, 1); assert.equal(c.dueAt, new Date(NOW + DAY).toISOString());
  c = { ...c, ...schedule(c, 'good', NOW + DAY) }; assert.equal(c.intervalDays, 6);
  c = { ...c, ...schedule(c, 'good', NOW + 7 * DAY) }; assert.equal(c.intervalDays, 15); assert.equal(c.reviews, 3);
});
test('Again schedules a ten-minute retry and resets the successful run', () => {
  const result = schedule({ ...card(), repetitions: 5, intervalDays: 100, reviews: 5, ease: 1.3 }, 'again', NOW);
  assert.equal(result.dueAt, new Date(NOW + 600000).toISOString()); assert.equal(result.repetitions, 0); assert.equal(result.lapses, 1); assert.equal(result.ease, 1.3); assert.equal(result.reviews, 6);
});
test('Hard and Easy have distinct bounded schedules', () => {
  assert.equal(schedule(card(), 'hard', NOW).intervalDays, 1);
  assert.equal(schedule(card(), 'easy', NOW).intervalDays, 4);
  assert.equal(schedule({ ...card(), intervalDays: 3650, repetitions: 10, ease: 3.5 }, 'easy', NOW).intervalDays, 3650);
  assert.equal(schedule({ ...card(), ease: 3.5 }, 'easy', NOW).ease, 3.5);
  assert.throws(() => schedule(card(), 'unknown', NOW), /valid review rating/);
});
test('review mutation records history and prevents stale cross-tab reviews', () => {
  const original = sampleLibrary(NOW);
  const next = reviewCard(original, 'sample-card-1', 'good', 'review-one', NOW, 0);
  assert.equal(next.history.length, 1); assert.equal(next.cards[0].reviews, 1); assert.equal(original.history.length, 0);
  assert.throws(() => reviewCard(next, 'sample-card-1', 'good', 'review-two', NOW, 0), /another tab/);
  assert.throws(() => reviewCard(next, 'sample-card-2', 'good', 'review-one', NOW), /already saved/);
  assert.equal(dueCards(next, NOW).length, 5);
});
test('card and deck changes preserve schedules without mutating inputs', () => {
  let state = createDeck(sampleLibrary(NOW), { id: 'new-deck', name: '  Language  ', color: 'mint' }, NOW);
  state = reviewCard(state, 'sample-card-1', 'easy', 'review-one', NOW);
  const next = updateCard(state, 'sample-card-1', { deckId: 'new-deck', front: 'New prompt', back: 'New answer' }, NOW + 1000);
  assert.equal(next.cards[0].intervalDays, 4); assert.equal(next.cards[0].deckId, 'new-deck'); assert.equal(state.cards[0].deckId, 'sample-cs');
  assert.equal(updateDeck(next, 'new-deck', { name: '  Español  ', color: 'blue' }).decks[1].name, 'Español');
});
test('deleting a moved card or its destination deck removes all dependent history', () => {
  let state = createDeck(sampleLibrary(NOW), { id: 'destination', name: 'Destination', color: 'mint' }, NOW);
  state = reviewCard(state, 'sample-card-1', 'good', 'r1', NOW);
  state = updateCard(state, 'sample-card-1', { deckId: 'destination', front: 'Question', back: 'Answer' }, NOW);
  const withoutDeck = deleteDeck(state, 'destination');
  assert.equal(withoutDeck.history.length, 0); assert.equal(withoutDeck.cards.length, 5); validateLibrary(withoutDeck);
  const withoutCard = deleteCard(state, 'sample-card-1'); assert.equal(withoutCard.history.length, 0); validateLibrary(withoutCard);
});
test('duplicates and missing deck references fail before import', () => {
  const duplicate = sampleLibrary(NOW); duplicate.cards.push({ ...duplicate.cards[0] });
  assert.throws(() => validateLibrary(duplicate), /duplicate/);
  const orphan = sampleLibrary(NOW); orphan.cards[0].deckId = 'missing'; assert.throws(() => validateLibrary(orphan), /missing deck/);
  const blank = sampleLibrary(NOW); blank.cards[0].front = '   '; assert.throws(() => validateLibrary(blank), /question or answer/);
});
test('import rejects invalid calendar dates, non-finite numbers and unsupported formats', () => {
  const impossible = sampleLibrary(NOW); impossible.cards[0].dueAt = '2026-02-30T00:00:00.000Z'; assert.throws(() => validateLibrary(impossible), /date/);
  const bad = sampleLibrary(NOW); bad.cards[0].ease = Infinity; assert.throws(() => validateLibrary(bad), /schedule/);
  assert.throws(() => parseBackup('{no'), /not valid JSON/);
  assert.throws(() => parseBackup(JSON.stringify({ format: 'other', version: 1 })), /version 1/);
});
test('JSON backup round-trips Unicode and untrusted text as text', () => {
  let state = createDeck(newLibrary(NOW), { id: 'unicode', name: 'Türkçe 日本語', color: 'rose' }, NOW);
  state = createCard(state, { id: 'card', deckId: 'unicode', front: '<img src=x onerror=alert(1)>', back: 'İstanbul — こんにちは 🧠' }, NOW);
  assert.deepEqual(parseBackup(exportLibrary(state, NOW)), state);
});
test('unexpected imported object properties are not retained', () => {
  const state = sampleLibrary(NOW); state.cards[0].dangerousExtra = { anything: true }; state.unexpected = true;
  const validated = validateLibrary(state); assert.equal('unexpected' in validated, false); assert.equal('dangerousExtra' in validated.cards[0], false);
});
test('merge is idempotent and never rolls back an existing card or schedule', () => {
  const initial = sampleLibrary(NOW);
  const current = reviewCard(initial, 'sample-card-1', 'easy', 'current-review', NOW);
  let incoming = createDeck(initial, { id: 'additional-deck', name: 'New ideas', color: 'blue' }, NOW);
  incoming = createCard(incoming, { id: 'additional-card', deckId: 'additional-deck', front: 'Q', back: 'A' }, NOW);
  incoming = reviewCard(incoming, 'additional-card', 'good', 'incoming-review', NOW);
  const merged = mergeLibrary(current, incoming);
  assert.equal(merged.cards[0].intervalDays, 4); assert.equal(merged.cards.length, 7); assert.equal(merged.history.length, 2);
  assert.deepEqual(mergeLibrary(merged, incoming), merged);
});
test('a conflicting imported history cannot contradict a retained current card', () => {
  const current = sampleLibrary(NOW), incoming = reviewCard(current, 'sample-card-1', 'easy', 'imported-review', NOW);
  const merged = mergeLibrary(current, incoming); assert.equal(merged.cards[0].reviews, 0); assert.equal(merged.history.length, 0);
});
test('due queues respect deck and exact due time', () => {
  const state = reviewCard(sampleLibrary(NOW), 'sample-card-1', 'again', 'review', NOW);
  assert.equal(dueCards(state, NOW + 599999).length, 5); assert.equal(dueCards(state, NOW + 600000).length, 6);
  assert.equal(dueCards(state, NOW, 'not-a-deck').length, 0);
});
test('statistics count real history and never manufacture streaks', () => {
  const state = reviewCard(sampleLibrary(NOW), 'sample-card-1', 'easy', 'review', NOW);
  const result = stats(state, NOW); assert.equal(result.total, 1); assert.equal(result.today, 1); assert.equal(result.streak, 1); assert.equal(result.reviewed, 1); assert.equal(result.longInterval, 0);
  assert.equal(result.days.reduce((sum, day) => sum + day.count, 0), 1); assert.equal(stats(state, NOW + 3 * DAY).streak, 0);
});
test('stale card edits and reviews cannot overwrite a newer edit', () => {
  const original = sampleLibrary(NOW), change = { deckId: 'sample-cs', front: 'Updated prompt', back: 'Updated answer' };
  const current = updateCard(original, 'sample-card-1', change, NOW + 1000, original.cards[0].updatedAt);
  assert.throws(() => updateCard(current, 'sample-card-1', { ...change, front: 'Stale prompt' }, NOW + 2000, original.cards[0].updatedAt), /another tab/);
  assert.throws(() => reviewCard(current, 'sample-card-1', 'good', 'review-stale', NOW + 2000, 0, original.cards[0].updatedAt), /edited in another tab/);
});
test('stale deck edits and destructive backup replacement require fresh state', () => {
  const original = sampleLibrary(NOW), current = updateDeck(original, 'sample-cs', { name: 'Renamed', color: 'mint' });
  assert.throws(() => updateDeck(current, 'sample-cs', { name: 'Stale', color: 'blue' }, original.decks[0]), /another tab/);
  assert.throws(() => replaceLibrary({ ...current, revision: 2 }, original, 1), /library changed/);
  assert.deepEqual(replaceLibrary({ ...current, revision: 2 }, original, 2), original);
});
test('deletion rejects revisions changed after a confirmation was opened', () => {
  const original = sampleLibrary(NOW);
  const updated = { ...createCard(original, { id: 'unseen-card', deckId: 'sample-cs', front: 'A new card in another tab', back: 'Must survive a stale deletion' }, NOW), revision: 2 };
  assert.throws(() => deleteDeck(updated, 'sample-cs', 1), /deletion dialog/);
  assert.throws(() => deleteCard(updated, 'sample-card-1', 1), /deletion dialog/);
  assert.equal(updated.cards.length, 7);
  assert.equal(deleteDeck(updated, 'sample-cs', 2).cards.length, 0);
});
