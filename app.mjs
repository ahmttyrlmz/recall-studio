import { RATINGS, createDeck, updateDeck, deleteDeck, createCard, updateCard, deleteCard, dueCards, schedule, reviewCard, stats, dayKey, sampleLibrary, parseBackup, exportLibrary, mergeLibrary, replaceLibrary } from './core.mjs';
import { openStorage } from './storage.mjs';
import { setupOfflineStatus } from './offline.mjs';
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const uid = () => crypto.randomUUID();
const element = (tag, className, value) => { const node = document.createElement(tag); if (className) node.className = className; if (value !== undefined) node.textContent = value; return node; };
const icons = {
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 5 5-12 12H4v-5zM13 6l5 5"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6m4-6v6"/></svg>'
};
let library = sampleLibrary(), storage, view = 'today', queue = [], sessionTotal = 0, sessionDone = 0, revealed = false, expectedReviews, expectedUpdatedAt;
let pendingImport = null, pendingImportRevision = null, pendingInstall = null, toastTimer, busy = false;
let libraryLoaded = false, storageStatus = 'loading';
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('recall-studio-library') : null;
function notify(message) { $('#toast').textContent = message; $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 4200); }
function errorMessage(error) { return error?.message || 'Something went wrong. Your previous saved library is unchanged.'; }
function showStorageError(error) { storageStatus = 'error'; $('#storage-error').hidden = false; $('#storage-error').textContent = errorMessage(error); updateConnection(); }
function clearStorageError() { storageStatus = 'ready'; $('#storage-error').hidden = true; updateConnection(); }
function updateConnection() {
  $('#connection').textContent = storageStatus === 'loading' ? 'Opening library…' : storageStatus === 'error' ? 'Storage unavailable' : navigator.onLine ? 'Saved on device' : 'Offline · on device';
  $('#connection').classList.toggle('offline', !navigator.onLine || storageStatus === 'error');
}
function setBusy(value) { busy = value; $$('button[type="submit"], [data-rating], #import-merge, #import-replace').forEach(button => { button.disabled = value; }); }
async function save(change, message) {
  if (busy) return false;
  if (!storage) { notify('Local storage is unavailable. Resolve the message above before editing.'); return false; }
  setBusy(true);
  try { library = await storage.update(change); clearStorageError(); channel?.postMessage({ revision: library.revision }); renderAll(); if (message) notify(message); return true; }
  catch (error) { notify(errorMessage(error)); throw error; }
  finally { setBusy(false); }
}
function populateSelect(select, decks, allLabel) {
  const selected = select.value;
  select.replaceChildren();
  if (allLabel) select.append(new Option(allLabel, ''));
  for (const deck of decks) select.append(new Option(deck.name, deck.id));
  if ([...select.options].some(option => option.value === selected)) select.value = selected;
}
function deckById(id) { return library.decks.find(deck => deck.id === id); }
function intervalLabel(days, rating) { if (rating === 'again') return '10 min'; if (days === 1) return '1 day'; return `${days} days`; }
function relativeDue(card) {
  const distance = Date.parse(card.dueAt) - Date.now();
  if (distance <= 0) return 'Due now';
  if (distance < 3600000) return `In ${Math.ceil(distance / 60000)} min`;
  if (distance < 86400000) return `In ${Math.ceil(distance / 3600000)} hr`;
  return new Date(card.dueAt).toLocaleDateString('en', { month: 'short', day: 'numeric' });
}
function buttonIcon(kind, label, action) {
  const button = element('button'); button.type = 'button'; button.setAttribute('aria-label', label); button.title = label; button.innerHTML = icons[kind]; button.addEventListener('click', action); return button;
}
function makeEmpty(title, description, action) {
  const box = element('div', 'empty-state'); box.append(element('span', 'empty-symbol', '✦'), element('h2', '', title), element('p', '', description));
  if (action) { const button = element('button', 'button primary', action.label); button.type = 'button'; button.addEventListener('click', action.run); box.append(button); }
  return box;
}
function renderToday() {
  const current = stats(library), due = current.due;
  $('#today-date').textContent = new Date().toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' }).toLocaleUpperCase('en');
  $('#due-count').textContent = due;
  $('#session-description').textContent = due ? `${due === 1 ? 'One small step' : 'A few small steps'} for your future self. Your due cards are ready.` : 'You’ve made room for learning. Add a card, or return when your next review is due.';
  $('#start-review').firstChild.textContent = due ? 'Start reviewing ' : 'Check your schedule ';
  $('#today-count').textContent = current.today;
  $('#goal-target').textContent = `/ ${library.settings.dailyGoal} reviews`;
  $('#goal-arc').style.strokeDashoffset = String(333 * (1 - Math.min(1, current.today / library.settings.dailyGoal)));
  $('#goal-caption').textContent = current.today >= library.settings.dailyGoal ? 'Daily goal reached. Nicely done.' : current.today ? `${Math.max(0, library.settings.dailyGoal - current.today)} more to your daily goal.` : 'One card is a good place to start.';
  $('#stat-streak').textContent = `${current.streak} ${current.streak === 1 ? 'day' : 'days'}`;
  $('#stat-cards').textContent = `${library.cards.length} ${library.cards.length === 1 ? 'card' : 'cards'}`;
  $('#stat-reviews').textContent = `${current.total} ${current.total === 1 ? 'review' : 'reviews'}`;
  const holder = $('#today-decks'); holder.replaceChildren();
  for (const deck of library.decks) {
    const cards = library.cards.filter(card => card.deckId === deck.id), due = dueCards(library, Date.now(), deck.id).length;
    const tile = element('button', `deck-tile deck-color-${deck.color}`); tile.type = 'button'; tile.setAttribute('aria-label', `Review ${deck.name}, ${due} cards due`);
    const bottom = element('div', 'deck-bottom'); bottom.append(element('span', 'due-pill', `${due} due`), element('span', 'sample-tag', deck.sample ? 'Sample deck' : 'Your collection'));
    tile.append(element('span', 'deck-symbol', '▤'), element('h3', '', deck.name), element('p', 'small muted', `${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`), bottom);
    tile.addEventListener('click', () => { $('#review-deck').value = deck.id; startSession(); navigate('review', false); }); holder.append(tile);
  }
  const add = element('button', 'deck-tile new-deck-tile'); add.type = 'button'; add.append(element('span', 'plus', '+'), element('span', '', 'A new curiosity'), element('span', 'small muted', 'Create a deck')); add.addEventListener('click', () => openDeck()); holder.append(add);
}
function renderLibrary() {
  const query = $('#search').value.trim().normalize('NFKC').toLocaleLowerCase(), deck = $('#library-deck').value;
  const cards = library.cards.filter(card => (!deck || card.deckId === deck) && `${card.front} ${card.back} ${deckById(card.deckId)?.name || ''}`.normalize('NFKC').toLocaleLowerCase().includes(query));
  $('#library-count').textContent = `${cards.length} of ${library.cards.length} cards`;
  const holder = $('#library-cards'); holder.replaceChildren();
  if (!cards.length) { holder.append(makeEmpty(library.cards.length ? 'Nothing here just yet.' : 'Your next idea starts here.', library.cards.length ? 'Try another search or choose a different deck.' : 'Create a deck and add a question you’d like to remember.', { label: library.decks.length ? 'Add your first card' : 'Create a deck', run: () => library.decks.length ? openCard() : openDeck() })); return; }
  for (const card of cards) {
    const item = element('article', 'library-card'), copy = element('div'), meta = element('div', 'card-meta'), actions = element('div', 'card-actions');
    meta.append(element('span', '', deckById(card.deckId)?.name || 'Deck'), element('span', '', relativeDue(card)), element('span', '', `${card.reviews} ${card.reviews === 1 ? 'review' : 'reviews'}`));
    copy.append(element('h3', '', card.front), element('p', '', card.back), meta);
    actions.append(buttonIcon('edit', `Edit card: ${card.front.slice(0, 65)}`, () => openCard(card)), buttonIcon('trash', `Delete card: ${card.front.slice(0, 65)}`, async () => {
      const revision = library.revision;
      if (await confirmAction('Remove this card?', 'The card and its review history will be removed from this device.', 'Delete card')) try { await save(state => deleteCard(state, card.id, revision), 'Card removed.'); } catch {}
    }));
    item.append(copy, actions); holder.append(item);
  }
}
function startSession() { queue = dueCards(library, Date.now(), $('#review-deck').value).map(card => card.id); sessionTotal = queue.length; sessionDone = 0; revealed = false; renderReview(); }
function currentCard() { while (queue.length && !library.cards.some(card => card.id === queue[0])) queue.shift(); return library.cards.find(card => card.id === queue[0]); }
function renderReview() {
  const card = currentCard(); revealed = false;
  $('#review-empty').hidden = Boolean(card); $('#review-stage').hidden = !card;
  $('#review-progress').textContent = card ? `${sessionDone + 1} of ${sessionTotal}` : sessionDone ? `${sessionDone} ${sessionDone === 1 ? 'card' : 'cards'} reviewed` : 'Ready for a fresh start';
  if (!card) {
    const upcoming = library.cards.filter(card => !$('#review-deck').value || card.deckId === $('#review-deck').value).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))[0];
    $('#review-next').textContent = upcoming && Date.parse(upcoming.dueAt) > Date.now() ? `Next review: ${new Date(upcoming.dueAt).toLocaleString('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Your schedule is saved on this device.` : 'Add a new card, or come back when your next review is due.';
    return;
  }
  expectedReviews = card.reviews;
  expectedUpdatedAt = card.updatedAt;
  $('#review-deck-name').textContent = deckById(card.deckId)?.name || 'Your deck';
  $('#review-card-kind').textContent = card.reviews ? `${card.reviews} past ${card.reviews === 1 ? 'review' : 'reviews'}` : 'New card';
  $('#review-front').textContent = card.front; $('#review-back').textContent = card.back;
  $('#answer-panel').hidden = true; $('#ratings').hidden = true; $('#reveal').hidden = false; $('#review-hint').hidden = false;
  $('#flashcard').setAttribute('aria-label', 'Flashcard question');
  for (const rating of RATINGS) $('#interval-' + rating).textContent = intervalLabel(schedule(card, rating).intervalDays, rating);
}
function reveal() {
  if (!currentCard() || revealed) return;
  revealed = true; $('#answer-panel').hidden = false; $('#ratings').hidden = false; $('#reveal').hidden = true; $('#review-hint').hidden = true;
  $('#flashcard').setAttribute('aria-label', 'Flashcard question and answer');
  $('[data-rating="good"]').focus({ preventScroll: true });
}
async function rate(rating) {
  if (!revealed || busy) return;
  const card = currentCard(); if (!card) return;
  const id = card.id;
  try {
    if (await save(state => reviewCard(state, id, rating, uid(), Date.now(), expectedReviews, expectedUpdatedAt))) {
      queue.shift(); sessionDone++; renderReview();
      if (currentCard()) $('#flashcard').focus({ preventScroll: true }); else $('#review-empty h2').setAttribute('tabindex', '-1'), $('#review-empty h2').focus({ preventScroll: true });
    }
  } catch { if (storage) { try { library = await storage.read(); startSession(); renderAll(); } catch (error) { showStorageError(error); } } }
}
function renderInsights() {
  const current = stats(library), max = Math.max(1, ...current.days.map(day => day.count));
  $('#insight-reviewed').textContent = `${current.reviewed} / ${library.cards.length}`; $('#insight-long').textContent = current.longInterval; $('#insight-due').textContent = current.due;
  const chart = $('#activity-chart'); chart.replaceChildren(); chart.setAttribute('aria-label', current.days.map(day => `${day.label}, ${day.date}: ${day.count} reviews`).join('; '));
  for (const day of current.days) { const column = element('div', 'chart-day'); column.setAttribute('aria-hidden', 'true'); const bar = element('div', 'chart-bar'); bar.style.height = `${Math.max(3, day.count / max * 145)}px`; column.append(element('span', 'chart-count', day.count), bar, element('span', '', day.label)); chart.append(column); }
  const recent = $('#recent-reviews'); recent.replaceChildren();
  if (!current.latest.length) recent.append(element('p', 'recent-empty', 'Your first review will appear here. Start with a card from your library.'));
  for (const history of current.latest) {
    const row = element('div', 'review-row'), copy = element('div'), card = library.cards.find(card => card.id === history.cardId), time = element('time', '', new Date(history.reviewedAt).toLocaleString('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })); time.dateTime = history.reviewedAt;
    copy.append(element('p', '', card?.front || 'Reviewed card'), time); row.append(copy, element('span', 'review-rating', history.rating)); recent.append(row);
  }
}
function renderAll() {
  populateSelect($('#review-deck'), library.decks, 'All decks'); populateSelect($('#library-deck'), library.decks, 'All decks');
  renderToday(); renderLibrary(); renderInsights();
  if (view === 'review') renderReview();
  if ($('#manage-dialog').open) renderManage();
  $('#daily-goal').value = library.settings.dailyGoal;
}
function navigate(next, refreshReview = true) {
  if (!['today', 'review', 'library', 'insights'].includes(next)) next = 'today';
  const changed = view !== next; view = next;
  $$('.view').forEach(section => { section.hidden = section.id !== `view-${view}`; });
  $$('.bottom-nav [data-view]').forEach(button => { if (button.dataset.view === view) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
  if (view === 'review' && refreshReview) startSession();
  if (view === 'library') renderLibrary();
  if (view === 'today') renderToday();
  history.replaceState(null, '', `#${view}`);
  if (changed) { window.scrollTo({ top: 0, behavior: 'instant' }); const heading = $(`#view-${view} h1`); heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
}
function openDeck(deck) {
  if ($('#manage-dialog').open) $('#manage-dialog').close();
  $('#deck-form').reset(); $('#deck-error').textContent = ''; $('#deck-dialog').dataset.editId = deck?.id || '';
  $('#deck-dialog').dataset.originalName = deck?.name || ''; $('#deck-dialog').dataset.originalColor = deck?.color || '';
  $('#deck-dialog-title').textContent = deck ? 'Refine your collection' : 'A new collection';
  $('#deck-name').value = deck?.name || '';
  $(`#deck-form [value="${deck?.color || 'violet'}"]`).checked = true;
  $('#deck-dialog').showModal();
}
function openCard(card) {
  if (!library.decks.length) { notify('Create a deck first, then add your first card.'); openDeck(); return; }
  $('#card-form').reset(); $('#card-error').textContent = ''; $('#card-dialog').dataset.editId = card?.id || '';
  $('#card-dialog').dataset.updatedAt = card?.updatedAt || '';
  $('#card-dialog-title').textContent = card ? 'Refine this idea' : 'Plant an idea';
  populateSelect($('#card-deck'), library.decks); $('#card-deck').value = card?.deckId || $('#library-deck').value || library.decks[0].id;
  $('#card-front').value = card?.front || ''; $('#card-back').value = card?.back || ''; $('#card-dialog').showModal();
}
function renderManage() {
  const list = $('#manage-list'); list.replaceChildren();
  if (!library.decks.length) list.append(element('p', 'small muted', 'Create a collection for your next curiosity.'));
  for (const deck of library.decks) {
    const row = element('div', 'manage-row'), copy = element('div'), count = library.cards.filter(card => card.deckId === deck.id).length, actions = element('div', 'card-actions');
    copy.append(element('h3', '', deck.name), element('p', '', `${count} cards${deck.sample ? ' · Sample deck' : ''}`));
    actions.append(buttonIcon('edit', `Edit ${deck.name}`, () => openDeck(deck)), buttonIcon('trash', `Delete ${deck.name}`, async () => {
      const revision = library.revision;
      if (await confirmAction('Remove this collection?', `Delete “${deck.name}”, its ${count} cards, and the related review history? Keep a backup if you may need them later.`, 'Delete deck')) try { await save(state => deleteDeck(state, deck.id, revision), 'Deck removed.'); } catch {}
    })); row.append(copy, actions); list.append(row);
  }
}
function confirmAction(title, message, label) {
  return new Promise(resolve => {
    const dialog = $('#confirm-dialog'); $('#confirm-title').textContent = title; $('#confirm-message').textContent = message; $('#confirm-yes').textContent = label; let answer = false;
    $('#confirm-yes').onclick = () => { answer = true; dialog.close(); }; $('#confirm-no').onclick = () => dialog.close();
    dialog.addEventListener('close', () => resolve(answer), { once: true }); dialog.showModal(); $('#confirm-no').focus();
  });
}
async function doExport() {
  try {
    if (!storage || !libraryLoaded) throw new Error('Your saved library is unavailable, so no backup was exported. Resolve the storage error and reload first.');
    const snapshot = await storage.read();
    clearStorageError();
    const blob = new Blob([exportLibrary(snapshot)], { type: 'application/json' }), url = URL.createObjectURL(blob), anchor = element('a');
    anchor.href = url; anchor.download = `recall-studio-${dayKey(Date.now())}.json`; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('#last-backup').textContent = `Backup prepared ${new Date().toLocaleString('en')}. Keep the downloaded file somewhere safe.`;
    notify('Backup prepared. Check your downloads.');
  } catch (error) { notify(errorMessage(error)); }
}
async function install() {
  if (pendingInstall) { const request = pendingInstall; pendingInstall = null; await request.prompt(); await request.userChoice; }
  else $('#install-dialog').showModal();
}
async function loadImport(file) {
  if (!file) return;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('Choose a backup smaller than 10 MB. Your current library has not changed.');
    pendingImport = parseBackup(await file.text());
    if (storage) library = await storage.read();
    pendingImportRevision = library.revision;
    $('#import-summary').textContent = `This backup contains ${pendingImport.decks.length} decks, ${pendingImport.cards.length} cards, and ${pendingImport.history.length} reviews.`;
    $('#settings-dialog').close(); $('#import-dialog').showModal();
  } catch (error) { pendingImport = null; notify(errorMessage(error)); }
  finally { $('#import-file').value = ''; }
}
$$('[data-view]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.view)));
$$('[data-new-deck]').forEach(button => button.addEventListener('click', () => openDeck()));
$$('[data-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
$$('[data-export]').forEach(button => button.addEventListener('click', doExport));
$('#new-card').addEventListener('click', () => openCard());
$('#start-review').addEventListener('click', () => { $('#review-deck').value = ''; navigate('review'); });
$('#review-deck').addEventListener('change', startSession);
$('#search').addEventListener('input', renderLibrary); $('#library-deck').addEventListener('change', renderLibrary);
$('#reveal').addEventListener('click', reveal);
$$('[data-rating]').forEach(button => button.addEventListener('click', () => rate(button.dataset.rating)));
$('#manage-decks').addEventListener('click', () => { renderManage(); $('#manage-dialog').showModal(); });
$('#open-settings').addEventListener('click', () => { $('#daily-goal').value = library.settings.dailyGoal; $('#settings-dialog').showModal(); });
$('#install').addEventListener('click', install); $('#install-settings').addEventListener('click', install);
$('#import-trigger').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', event => loadImport(event.target.files[0]));
$('#import-merge').addEventListener('click', async () => { if (!pendingImport) return; try { if (await save(state => mergeLibrary(state, pendingImport), 'Libraries merged. Existing cards and schedules kept.')) { pendingImport = null; $('#import-dialog').close(); startSession(); } } catch {} });
$('#import-replace').addEventListener('click', async () => {
  if (!pendingImport) return;
  if (await confirmAction('Replace this library?', 'Your current decks, cards, and review history will be replaced by the selected backup. This cannot be undone without a backup of your current library.', 'Replace library')) try {
    if (await save(state => replaceLibrary(state, pendingImport, pendingImportRevision), 'Library restored from your backup.')) { pendingImport = null; $('#import-dialog').close(); startSession(); }
  } catch {}
});
$('#deck-form').addEventListener('submit', async event => {
  event.preventDefault(); if (busy) return;
  const data = new FormData(event.currentTarget), input = { name: data.get('name'), color: data.get('color') }, id = $('#deck-dialog').dataset.editId;
  const expected = { name: $('#deck-dialog').dataset.originalName, color: $('#deck-dialog').dataset.originalColor };
  try { if (await save(state => id ? updateDeck(state, id, input, expected) : createDeck(state, { ...input, id: uid() }), id ? 'Deck updated.' : 'A new collection, ready for your ideas.')) $('#deck-dialog').close(); }
  catch (error) { $('#deck-error').textContent = errorMessage(error); }
});
$('#card-form').addEventListener('submit', async event => {
  event.preventDefault(); if (busy) return;
  const data = new FormData(event.currentTarget), input = { deckId: data.get('deckId'), front: data.get('front'), back: data.get('back') }, id = $('#card-dialog').dataset.editId;
  const expected = $('#card-dialog').dataset.updatedAt;
  try { if (await save(state => id ? updateCard(state, id, input, Date.now(), expected) : createCard(state, { ...input, id: uid() }), id ? 'Card updated. Its review schedule is unchanged.' : 'Card saved. Ready for your next review.')) $('#card-dialog').close(); }
  catch (error) { $('#card-error').textContent = errorMessage(error); }
});
$('#goal-form').addEventListener('submit', async event => {
  event.preventDefault(); const value = Number($('#daily-goal').value); if (!Number.isInteger(value) || value < 1 || value > 1000) return;
  try { await save(state => ({ ...state, settings: { ...state.settings, dailyGoal: value } }), 'Your daily goal is saved.'); } catch {}
});
document.addEventListener('keydown', event => {
  if (event.repeat || view !== 'review' || $('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if ((event.key === ' ' || event.key === 'Enter') && document.activeElement.id === 'flashcard') { event.preventDefault(); reveal(); }
  if (event.key === ' ' && !revealed && !/BUTTON/.test(document.activeElement.tagName)) { event.preventDefault(); reveal(); }
});
window.addEventListener('online', updateConnection); window.addEventListener('offline', updateConnection);
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); pendingInstall = event; });
window.addEventListener('appinstalled', () => notify('Recall Studio is ready on your home screen.'));
channel?.addEventListener('message', async event => {
  if (!storage || busy || event.data.revision <= library.revision) return;
  if ($('dialog[open]')) { notify('Your library changed in another tab. Your open form is preserved; saving will check for conflicts.'); return; }
  if (view === 'review' && revealed) { notify('Your library changed in another tab. This card’s review will be checked before saving.'); return; }
  try { library = await storage.read(); renderAll(); } catch (error) { showStorageError(error); }
});
document.addEventListener('visibilitychange', async () => { if (document.hidden || !storage || busy || $('dialog[open]') || (view === 'review' && revealed)) return; try { library = await storage.read(); renderAll(); } catch (error) { showStorageError(error); } });
updateConnection();
try { storage = await openStorage(); library = await storage.read(); libraryLoaded = true; clearStorageError(); }
catch (error) { showStorageError(error); }
renderAll(); navigate(location.hash.slice(1) || 'today');
const reportOffline = message => { $('#offline-status').textContent = message; };
try { setupOfflineStatus({ report: reportOffline }); }
catch { reportOffline('Offline access is unavailable in this browser. Stay online to reopen the app.'); }
