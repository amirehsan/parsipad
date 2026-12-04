/**
 * Clean-up for plain-text replies, the text and batch modes.
 *
 * The user message wraps every request in <task>...</task> and the source in
 * <text>...</text> (see prompts.js). Now and then a model answers by
 * repeating that header, or by wrapping its translation in the same <text>
 * tags. Word and sentence modes parse JSON and never see this; the text
 * modes show the reply as it is, so the scaffolding is removed here, from
 * the finished reply and from the live stream alike. Nothing here touches
 * the content of a translation: only a header at the very start and a
 * <text> tag at either end are removed.
 */

const LEADING_TASK = /^\s*<task>[\s\S]*?<\/task>\s*/i;
const LEADING_TEXT = /^\s*<text>\s*/i;
const TRAILING_TEXT = /\s*<\/text>\s*$/i;
const CLOSING_TEXT_TAG = '</text>';

// How much of a reply to hold back while waiting for </task>. The header
// is about 150 characters; past this the reply is released as it came.
const HOLD_LIMIT = 600;

/**
 * The reply without an echoed task header or a <text> wrapper.
 * @param {string} reply
 * @returns {string}
 */
export function stripReplyScaffolding(reply) {
  return String(reply || '').replace(LEADING_TASK, '').replace(LEADING_TEXT, '').replace(TRAILING_TEXT, '');
}

function stripLeadingScaffolding(reply) {
  return String(reply || '').replace(LEADING_TASK, '').replace(LEADING_TEXT, '');
}

/**
 * Whether what has streamed so far may still turn out to be scaffolding: a
 * partial tag, a task header that has not closed yet, or a header or <text>
 * tag with nothing after it yet.
 * @param {string} lead - The reply so far, without leading whitespace
 * @returns {boolean}
 */
function undecided(lead) {
  const lower = lead.toLowerCase();
  if (lower.length < 6) return '<task>'.startsWith(lower) || '<text>'.startsWith(lower);
  if (lower.startsWith('<task>')) {
    const close = lower.indexOf('</task>');
    if (close < 0) return lead.length < HOLD_LIMIT;
    return undecided(lead.slice(close + '</task>'.length).replace(/^\s+/, ''));
  }
  if (lower.startsWith('<text>')) return lead.slice('<text>'.length).trim() === '';
  return false;
}

/**
 * Hide echoed headers and wrapper tags from streaming previews. Hold a
 * possible closing tag until more text proves it belongs inside the reply.
 * The final reply is rendered separately, including any held literal text.
 * @param {(text: string) => void} onDelta
 * @returns {(delta: string) => void}
 */
export function createScaffoldingGate(onDelta) {
  let held = '';
  let open = false;
  let tail = '';
  return (delta) => {
    if (!open) {
      held += delta;
      const lead = held.trimStart();
      if (!lead || undecided(lead)) return;
      open = true;
      delta = stripLeadingScaffolding(lead);
      held = '';
    }

    const text = tail + delta;
    const tagStart = text.lastIndexOf('<');
    if (tagStart !== -1) {
      const candidate = text.slice(tagStart).toLowerCase();
      if (CLOSING_TEXT_TAG.startsWith(candidate) || candidate.trimEnd() === CLOSING_TEXT_TAG) {
        tail = text.slice(tagStart);
        if (tagStart > 0) onDelta(text.slice(0, tagStart));
        return;
      }
    }
    tail = '';
    if (text) onDelta(text);
  };
}
