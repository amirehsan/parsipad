/**
 * Delete and restore for LibraryEntry. These are the commit and restore the
 * Library's undo queue is built from. Each entry is routed to its own storage
 * list by source and kind, never by id alone, because the lists number their
 * ids independently and 'translation:1' and 'polish:1' are different records.
 *
 * The raw stored record and its index are read before it is removed and handed
 * back as the receipt, so Undo restores every stored field (a LibraryEntry
 * carries only the ones the Library shows) at the position it had. The index
 * matters because the lists are not reliably sorted by timestamp.
 */
import {
  getHistory, removeFromHistory,
  getPolishHistory, removeFromPolishHistory,
  getDictionaryHistory, removeFromDictionaryHistory,
  restoreHistoryEntry, HISTORY_KEYS, MAX_HISTORY_SIZE
} from './history.js';
import { getFavorites, removeFavorite, restoreFavorite } from './storage.js';
import { STORAGE_KEYS } from './constants.js';

const HISTORY_LISTS = {
  translation: { read: getHistory, remove: removeFromHistory },
  polish: { read: getPolishHistory, remove: removeFromPolishHistory },
  dictionary: { read: getDictionaryHistory, remove: removeFromDictionaryHistory }
};
const FAVORITES_LIST = { read: getFavorites, remove: removeFavorite };

/**
 * Delete an entry from its own list.
 * @param {import('./library-model.js').LibraryEntry} entry
 * @returns {Promise<{ record: object, index: number }|null>} The stored record that was
 *   removed and where it was, or null if it was already gone
 */
export async function removeLibraryEntry(entry) {
  const list = entry.source === 'favorites' ? FAVORITES_LIST : HISTORY_LISTS[entry.kind];
  if (!list) throw new Error(`Unknown library entry kind: ${entry.kind}`);

  const records = await list.read();
  const index = records.findIndex(item => item.id === entry.id);
  if (index === -1) return null;
  const record = records[index];
  await list.remove(entry.id);
  return { record, index };
}

/**
 * Put a deleted entry back in its own list, at its old position.
 * @param {import('./library-model.js').LibraryEntry} entry
 * @param {{ record: object, index: number }|null} receipt - What removeLibraryEntry resolved with
 */
export async function restoreLibraryEntry(entry, receipt) {
  if (!receipt) return;
  const { record, index } = receipt;
  if (entry.source === 'favorites') {
    await restoreFavorite(record, index);
    return;
  }
  await restoreHistoryEntry(entry.kind, record, index);
}

async function clearLibraryHistory(kind) {
  const keys = kind === 'all' ? Object.values(HISTORY_KEYS) : [HISTORY_KEYS[kind]];
  if (kind !== 'all' && !Object.hasOwn(HISTORY_KEYS, kind)) throw new Error(`Unknown history kind: ${kind}`);
  await chrome.storage.local.remove(keys);
}

async function clearLibraryFavorites(ids) {
  const removed = new Set(ids);
  const favorites = await getFavorites();
  await chrome.storage.local.set({
    [STORAGE_KEYS.favorites]: favorites.filter(item => !removed.has(item.id))
  });
}

const BACKUP_LISTS = {
  favorites: STORAGE_KEYS.favorites,
  translationHistory: STORAGE_KEYS.translationHistory,
  polishHistory: STORAGE_KEYS.polishHistory,
  dictionaryHistory: STORAGE_KEYS.dictionaryHistory
};

async function importLibraryBackup(backup, replace) {
  const lists = Object.entries(BACKUP_LISTS).filter(([name]) => backup[name]?.length);
  if (!lists.length) return 0;

  const current = replace ? {} : await chrome.storage.local.get(lists.map(([, key]) => key));
  const updates = {};
  let count = 0;
  for (const [name, key] of lists) {
    const imported = backup[name];
    if (!Array.isArray(imported)) throw new Error('Invalid Library backup');
    count += imported.length;
    if (replace) {
      updates[key] = imported;
      continue;
    }
    const existing = current[key] || [];
    const existingIds = new Set(existing.map(item => item.id));
    const merged = [...imported.filter(item => !existingIds.has(item.id)), ...existing];
    updates[key] = name === 'favorites' ? merged : merged.slice(0, MAX_HISTORY_SIZE);
  }
  await chrome.storage.local.set(updates);
  return count;
}

/** Run a page's Library mutation inside the background write queue. */
export async function applyLibraryWrite(message) {
  switch (message.operation) {
    case 'remove':
      return { receipt: await removeLibraryEntry(message.entry) };
    case 'restore':
      await restoreLibraryEntry(message.entry, message.receipt);
      return { success: true };
    case 'clearHistory':
      await clearLibraryHistory(message.kind);
      return { success: true };
    case 'clearFavorites':
      await clearLibraryFavorites(message.ids);
      return { success: true };
    case 'import':
      return { count: await importLibraryBackup(message.backup, message.replace) };
    default:
      throw new Error(`Unknown Library operation: ${message.operation}`);
  }
}
