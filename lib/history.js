import { STORAGE_KEYS } from './constants.js';

export const MAX_HISTORY_SIZE = 50;
const MAX_TEXT_LENGTH = 4000;

export const HISTORY_KEYS = {
  translation: STORAGE_KEYS.translationHistory,
  polish: STORAGE_KEYS.polishHistory,
  dictionary: STORAGE_KEYS.dictionaryHistory
};

let lastHistoryId = 0;

function nextHistoryId(history, timestamp) {
  let id = Math.max(timestamp, lastHistoryId + 1);
  while (history.some(entry => entry.id === id)) id++;
  lastHistoryId = id;
  return id;
}

/**
 * Put a record back into a list. With the index it had before removal it goes
 * back to exactly that place (clamped to the end of the list); lists are not
 * reliably sorted, since editing a polish variant restamps an entry in place,
 * so the index is the only trustworthy position. Without an index it goes
 * after every record that is at least as new. A record that is already in the
 * list (same id) is left out. Returns a new array, or the same array when
 * nothing was inserted.
 * @param {Array<{ id: any, timestamp?: number }>} list
 * @param {{ id: any, timestamp?: number }} record
 * @param {number} [index] - Position the record had before it was removed
 * @returns {Array}
 */
export function insertAtOriginalPosition(list, record, index) {
  if (list.some(item => item.id === record.id)) return list;

  let position;
  if (Number.isInteger(index) && index >= 0) {
    position = Math.min(index, list.length);
  } else {
    const stamp = record.timestamp || 0;
    const newerEnd = list.findIndex(item => (item.timestamp || 0) < stamp);
    position = newerEnd === -1 ? list.length : newerEnd;
  }
  const next = [...list];
  next.splice(position, 0, record);
  return next;
}

/**
 * Get translation history
 * @returns {Promise<Array>} Array of history entries (newest first)
 */
export async function getHistory() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.translationHistory);
  return result[STORAGE_KEYS.translationHistory] || [];
}

/**
 * Add a translation to history.
 * Accepts an entry object ({ original, translation, direction, mode, result })
 * or the legacy positional form (original, translation, direction).
 * @param {object|string} entryOrOriginal
 * @param {string} [legacyTranslation]
 * @param {string} [legacyDirection]
 */
export async function addToHistory(entryOrOriginal, legacyTranslation, legacyDirection) {
  const input = typeof entryOrOriginal === 'string'
    ? { original: entryOrOriginal, translation: legacyTranslation, direction: legacyDirection }
    : (entryOrOriginal || {});

  const original = String(input.original || '').slice(0, MAX_TEXT_LENGTH);
  const translation = String(input.translation || '').slice(0, MAX_TEXT_LENGTH);
  const history = await getHistory();
  const timestamp = Date.now();

  const entry = {
    id: nextHistoryId(history, timestamp),
    original,
    translation,
    direction: input.direction,
    timestamp
  };
  if (input.mode) entry.mode = input.mode;
  if (input.result && typeof input.result === 'object') entry.result = input.result;

  const existingIndex = history.findIndex(h => h.original.toLowerCase() === original.toLowerCase());
  if (existingIndex !== -1) {
    history.splice(existingIndex, 1);
  }

  history.unshift(entry);
  if (history.length > MAX_HISTORY_SIZE) {
    history.length = MAX_HISTORY_SIZE;
  }

  await chrome.storage.local.set({
    [STORAGE_KEYS.translationHistory]: history
  });
}

/**
 * Put a removed history entry back where it was. The list is not trimmed to
 * the usual cap: the next addition trims it, and trimming here could drop the
 * very entry the user asked to get back.
 * @param {'translation'|'polish'|'dictionary'} kind - Which history list
 * @param {object} record - The stored record, exactly as it was before removal
 * @param {number} [index] - The record's index in its list before removal
 */
export async function restoreHistoryEntry(kind, record, index) {
  const storageKey = HISTORY_KEYS[kind];
  if (!storageKey) throw new Error(`Unknown history kind: ${kind}`);

  const result = await chrome.storage.local.get(storageKey);
  const list = result[storageKey] || [];
  const next = insertAtOriginalPosition(list, record, index);
  if (next === list) return;

  await chrome.storage.local.set({ [storageKey]: next });
}

/**
 * Remove a single history entry
 * @param {number} id - Entry ID to remove
 */
export async function removeFromHistory(id) {
  const history = await getHistory();
  const filtered = history.filter(entry => entry.id !== id);

  await chrome.storage.local.set({
    [STORAGE_KEYS.translationHistory]: filtered
  });
}

/**
 * Clear all translation history
 */
export async function clearHistory() {
  await chrome.storage.local.remove(STORAGE_KEYS.translationHistory);
}

/**
 * Get history count
 * @returns {Promise<number>}
 */
export async function getHistoryCount() {
  const history = await getHistory();
  return history.length;
}

// ============================================
// Polish History Functions
// ============================================

/**
 * Get polish history
 * @returns {Promise<Array>} Array of polish history entries (newest first)
 */
export async function getPolishHistory() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.polishHistory);
  return result[STORAGE_KEYS.polishHistory] || [];
}

/**
 * Add a polish result to history
 * @param {string} original - Original text
 * @param {string} professional - Professional version
 * @param {string} conversational - Conversational version
 * @param {string} concise - Concise version
 */
export async function addToPolishHistory(original, professional, conversational, concise) {
  const history = await getPolishHistory();
  const timestamp = Date.now();

  // Create new entry
  const entry = {
    id: nextHistoryId(history, timestamp),
    original: original.slice(0, 200), // Truncate long texts
    professional: professional.slice(0, 500),
    conversational: conversational.slice(0, 500),
    concise: concise.slice(0, 500),
    timestamp
  };

  // Check for duplicate (same original text)
  const existingIndex = history.findIndex(
    h => h.original.toLowerCase() === original.slice(0, 200).toLowerCase()
  );

  if (existingIndex !== -1) {
    // Remove existing entry (will be re-added at top)
    history.splice(existingIndex, 1);
  }

  // Add new entry at the beginning
  history.unshift(entry);

  // Keep only the most recent entries
  if (history.length > MAX_HISTORY_SIZE) {
    history.length = MAX_HISTORY_SIZE;
  }

  // Save to storage
  await chrome.storage.local.set({
    [STORAGE_KEYS.polishHistory]: history
  });
}

/**
 * Remove a single polish history entry
 * @param {number} id - Entry ID to remove
 */
export async function removeFromPolishHistory(id) {
  const history = await getPolishHistory();
  const filtered = history.filter(entry => entry.id !== id);

  await chrome.storage.local.set({
    [STORAGE_KEYS.polishHistory]: filtered
  });
}

/**
 * Clear all polish history
 */
export async function clearPolishHistory() {
  await chrome.storage.local.remove(STORAGE_KEYS.polishHistory);
}

/**
 * Get polish history count
 * @returns {Promise<number>}
 */
export async function getPolishHistoryCount() {
  const history = await getPolishHistory();
  return history.length;
}

/**
 * Update a specific variant in a polish history entry
 * @param {number} id - Entry ID to update
 * @param {'professional' | 'conversational' | 'concise'} variant - Variant to update
 * @param {string} newText - New text for the variant
 * @returns {Promise<Object|null>} Updated entry or null if not found
 */
export async function updatePolishVariant(id, variant, newText) {
  const history = await getPolishHistory();
  const entryIndex = history.findIndex(entry => entry.id === id);

  if (entryIndex === -1) {
    return null;
  }

  // Update the specific variant
  history[entryIndex][variant] = newText.slice(0, 500);
  history[entryIndex].timestamp = Date.now();

  // Save to storage
  await chrome.storage.local.set({
    [STORAGE_KEYS.polishHistory]: history
  });

  return history[entryIndex];
}

// ============================================
// Dictionary History Functions
// ============================================

/**
 * Get dictionary lookup history
 * @returns {Promise<Array>} Array of dictionary history entries (newest first)
 */
export async function getDictionaryHistory() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.dictionaryHistory);
  return result[STORAGE_KEYS.dictionaryHistory] || [];
}

/**
 * Add a dictionary lookup to history
 * @param {string} word - The looked up word
 * @param {Object} result - Dictionary result object
 */
export async function addToDictionaryHistory(word, result) {
  const history = await getDictionaryHistory();
  const timestamp = Date.now();

  // Create new entry
  const entry = {
    id: nextHistoryId(history, timestamp),
    word: word.slice(0, 50),
    phonetic: result.phonetic || '',
    partOfSpeech: result.partOfSpeech || '',
    definition: result.definitions?.[0]?.meaning || '',
    translation: result.translation || '',
    sourceLang: result.sourceLang,
    targetLang: result.targetLang,
    timestamp
  };

  // Check for duplicate (same word)
  const existingIndex = history.findIndex(
    h => h.word.toLowerCase() === word.slice(0, 50).toLowerCase()
  );

  if (existingIndex !== -1) {
    // Remove existing entry (will be re-added at top)
    history.splice(existingIndex, 1);
  }

  // Add new entry at the beginning
  history.unshift(entry);

  // Keep only the most recent entries
  if (history.length > MAX_HISTORY_SIZE) {
    history.length = MAX_HISTORY_SIZE;
  }

  // Save to storage
  await chrome.storage.local.set({
    [STORAGE_KEYS.dictionaryHistory]: history
  });
}

/**
 * Remove a single dictionary history entry
 * @param {number} id - Entry ID to remove
 */
export async function removeFromDictionaryHistory(id) {
  const history = await getDictionaryHistory();
  const filtered = history.filter(entry => entry.id !== id);

  await chrome.storage.local.set({
    [STORAGE_KEYS.dictionaryHistory]: filtered
  });
}

/**
 * Clear all dictionary history
 */
export async function clearDictionaryHistory() {
  await chrome.storage.local.remove(STORAGE_KEYS.dictionaryHistory);
}

/**
 * Get dictionary history count
 * @returns {Promise<number>}
 */
export async function getDictionaryHistoryCount() {
  const history = await getDictionaryHistory();
  return history.length;
}
