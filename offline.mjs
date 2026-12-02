// This reports app-shell availability separately from IndexedDB save status.
// The worker activates only after its install event has cached the complete shell.
export function setupOfflineStatus({
  report,
  serviceWorker = globalThis.navigator?.serviceWorker,
  secureContext = globalThis.isSecureContext === true,
  scope = new URL('./', globalThis.location?.href || 'http://localhost/').href,
  timeoutMs = 30000,
  setTimer = globalThis.setTimeout,
  clearTimer = globalThis.clearTimeout,
} = {}) {
  if (!secureContext || !serviceWorker) {
    report('Offline access is unavailable in this browser or context. Open the HTTPS app in a supported browser.');
    return () => {};
  }
  let registration, stopped = false, setupFailed = false, timedOut = false;
  const watchedWorkers = new WeakSet(), activatedWorkers = new WeakSet(), watchedRegistrations = new WeakSet(), removers = [];
  const say = message => { if (!stopped) report(message); };
  const timer = setTimer(() => { timedOut = true; refresh(); }, timeoutMs);
  function listen(target, event, handler) {
    target.addEventListener(event, handler);
    removers.push(() => target.removeEventListener(event, handler));
  }
  function refresh() {
    if (stopped) return;
    const active = registration?.active?.state === 'activated';
    const waiting = registration?.waiting && registration.waiting.state !== 'redundant';
    const installing = registration?.installing && registration.installing.state !== 'redundant';
    if (active) {
      clearTimer(timer);
      if (waiting) say('Offline ready. An update is ready; close all Recall Studio tabs and reopen to apply it.');
      else if (installing) say('Offline ready. Preparing the next app version…');
      else if (setupFailed) say('Offline ready. The app update could not finish; reopen online to retry.');
      else say('Offline ready on this device.');
    } else if (setupFailed) {
      clearTimer(timer);
      say('Offline setup failed. Stay online and reload to retry.');
    } else if (timedOut) say('Offline setup has not finished. Keep this page online, or reload to retry.');
    else say('Preparing offline access. Keep this page online until setup finishes.');
  }
  function watch(worker) {
    if (!worker || watchedWorkers.has(worker)) return;
    watchedWorkers.add(worker);
    if (worker.state === 'activated') activatedWorkers.add(worker);
    listen(worker, 'statechange', () => {
      if (worker.state === 'activated') { activatedWorkers.add(worker); setupFailed = false; }
      // A rejected cache.addAll() makes the installing worker redundant. A
      // previously activated worker becoming redundant is a normal update.
      if (worker.state === 'redundant' && !activatedWorkers.has(worker)) setupFailed = true;
      refresh();
    });
  }
  function attach(candidate) {
    if (stopped || !candidate || candidate.scope !== scope) return;
    registration = candidate;
    watch(candidate.active); watch(candidate.waiting); watch(candidate.installing);
    if (!watchedRegistrations.has(candidate)) {
      watchedRegistrations.add(candidate);
      listen(candidate, 'updatefound', () => { setupFailed = false; watch(candidate.installing); refresh(); });
    }
    refresh();
  }
  refresh();
  try {
    // An already active app worker still provides offline access if an online
    // update check fails. Ignore a broader portfolio worker's ready result.
    Promise.resolve(serviceWorker.ready).then(attach).catch(() => {});
    Promise.resolve(serviceWorker.register('./sw.js')).then(attach).catch(() => { setupFailed = true; refresh(); });
  } catch { setupFailed = true; refresh(); }
  return () => { stopped = true; clearTimer(timer); removers.forEach(remove => remove()); };
}
