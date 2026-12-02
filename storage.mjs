import { sampleLibrary, validateLibrary } from './core.mjs';
const DB_NAME = 'recall-studio-v1';
const STORE = 'library';
export async function openStorage() {
  if (!globalThis.indexedDB) throw new Error('This browser cannot save a library. Open Recall Studio in a browser with IndexedDB support.');
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(new Error('Your browser could not open local storage. Check its storage permissions and reload.'));
    request.onblocked = () => reject(new Error('Close other Recall Studio tabs, then reload to complete the storage update.'));
    request.onsuccess = () => resolve(request.result);
  });
  database.onversionchange = () => database.close();
  async function transact(change) {
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE, change ? 'readwrite' : 'readonly'), store = tx.objectStore(STORE);
      let result, originalError;
      tx.onerror = () => reject(originalError || new Error('Your changes could not be saved. Keep this page open and export a backup.'));
      tx.onabort = () => reject(originalError || new Error('The save was interrupted. Your previous library is unchanged.'));
      tx.oncomplete = () => resolve(result);
      const read = store.get('main');
      read.onsuccess = () => {
        try {
          const existing = read.result ? validateLibrary(read.result) : sampleLibrary();
          result = change ? validateLibrary(change(existing)) : existing;
          if (change) { result.revision = existing.revision + 1; store.put(result, 'main'); }
        } catch (error) { originalError = error; tx.abort(); }
      };
    });
  }
  await transact(state => state);
  return { read: () => transact(), update: change => transact(change), close: () => database.close() };
}
