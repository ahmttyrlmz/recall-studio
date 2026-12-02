import test from 'node:test';
import assert from 'node:assert/strict';
import { setupOfflineStatus } from './offline.mjs';

const SCOPE = 'https://example.test/apps/recall/';
class Worker extends EventTarget {
  constructor(state) { super(); this.state = state; }
  transition(state) { this.state = state; this.dispatchEvent(new Event('statechange')); }
}
class Registration extends EventTarget {
  constructor({ active = null, waiting = null, installing = null, scope = SCOPE } = {}) {
    super(); Object.assign(this, { active, waiting, installing, scope });
  }
}
async function monitor(registration, options = {}) {
  const messages = [], timers = new Map(); let timerId = 0;
  const serviceWorker = {
    ready: options.ready ?? new Promise(() => {}),
    register: async path => {
      assert.equal(path, './sw.js');
      if (options.registrationError) throw new Error('Offline or blocked');
      return registration;
    },
  };
  const stop = setupOfflineStatus({
    report: message => messages.push(message), serviceWorker,
    secureContext: true, scope: SCOPE,
    setTimer: callback => { timers.set(++timerId, callback); return timerId; },
    clearTimer: id => timers.delete(id),
  });
  await Promise.resolve(); await Promise.resolve();
  return { messages, last: () => messages.at(-1), stop, timeout: () => [...timers.values()].forEach(callback => callback()) };
}

test('first visit is not offline-ready until the caching worker activates', async () => {
  const worker = new Worker('installing'), registration = new Registration({ installing: worker });
  const status = await monitor(registration);
  assert.match(status.last(), /^Preparing offline access/);
  worker.transition('installed');
  assert.equal(status.messages.some(message => message.startsWith('Offline ready')), false);
  registration.installing = null; registration.active = worker;
  worker.transition('activating');
  assert.equal(status.messages.some(message => message.startsWith('Offline ready')), false);
  worker.transition('activated');
  assert.equal(status.last(), 'Offline ready on this device.');
  status.stop();
});

test('a failed cache installation reports failure after registration resolves', async () => {
  const worker = new Worker('installing'), registration = new Registration({ installing: worker });
  const status = await monitor(registration);
  registration.installing = null; worker.transition('redundant');
  assert.match(status.last(), /^Offline setup failed/);
  assert.equal(status.messages.some(message => message.startsWith('Offline ready')), false);
  status.stop();
});

test('a rejected registration never claims offline availability', async () => {
  const status = await monitor(null, { registrationError: true });
  assert.match(status.last(), /^Offline setup failed/);
  assert.equal(status.messages.some(message => message.startsWith('Offline ready')), false);
  status.stop();
});

test('unsupported or insecure contexts explicitly report unavailable setup', () => {
  const messages = [];
  setupOfflineStatus({ report: message => messages.push(message), serviceWorker: null, secureContext: true });
  setupOfflineStatus({ report: message => messages.push(message), serviceWorker: {}, secureContext: false });
  assert.equal(messages.length, 2);
  assert.ok(messages.every(message => message.startsWith('Offline access is unavailable')));
});

test('a broad portfolio worker cannot make the app claim its own shell is cached', async () => {
  const broad = new Registration({ scope: 'https://example.test/', active: new Worker('activated') });
  const status = await monitor(new Registration(), { ready: Promise.resolve(broad) });
  assert.match(status.last(), /^Preparing offline access/);
  status.timeout();
  assert.match(status.last(), /^Offline setup has not finished/);
  assert.equal(status.messages.some(message => message.startsWith('Offline ready')), false);
  status.stop();
});

test('slow initial setup can recover from timeout when activation completes', async () => {
  const worker = new Worker('installing'), registration = new Registration({ installing: worker });
  const status = await monitor(registration);
  status.timeout(); assert.match(status.last(), /^Offline setup has not finished/);
  registration.installing = null; registration.active = worker; worker.transition('activated');
  assert.equal(status.last(), 'Offline ready on this device.');
  status.stop();
});

test('an active cached version stays available while an update waits or fails', async () => {
  const active = new Worker('activated'), next = new Worker('installing');
  const registration = new Registration({ active });
  const status = await monitor(registration);
  registration.installing = next; registration.dispatchEvent(new Event('updatefound'));
  assert.match(status.last(), /^Offline ready\. Preparing the next app version/);
  registration.installing = null; registration.waiting = next; next.transition('installed');
  assert.match(status.last(), /close all Recall Studio tabs/);
  registration.waiting = null; next.transition('redundant');
  assert.match(status.last(), /^Offline ready\. The app update could not finish/);
  assert.equal(active.state, 'activated');
  status.stop();
});

test('a ready app worker is recognized even when an online update check rejects', async () => {
  const registration = new Registration({ active: new Worker('activated') });
  const status = await monitor(null, { ready: Promise.resolve(registration), registrationError: true });
  assert.match(status.last(), /^Offline ready/);
  status.stop();
});

test('disposed status listeners cannot update the interface later', async () => {
  const worker = new Worker('installing'), registration = new Registration({ installing: worker });
  const status = await monitor(registration), last = status.last();
  status.stop(); registration.active = worker; registration.installing = null; worker.transition('activated'); status.timeout();
  assert.equal(status.last(), last);
});
