// Chrome serializes this function into an isolated world in the source document.
export function pageCommand(command, expectedUrl, updates = []) {
  if (location.href !== expectedUrl) return {error: 'The page changed. Run the task again.'};
  function describe(el) {
    const type = el.localName === 'input' ? el.type : el.localName;
    if (!['text','search','email','url','tel','number','date','textarea','select'].includes(type)
        && !el.isContentEditable) return null;
    if (el.matches(':disabled,[readonly],[aria-readonly="true"],[aria-disabled="true"]')
        || el.closest('[inert],[aria-hidden="true"]') || !el.getClientRects().length
        || getComputedStyle(el).visibility !== 'visible') return null;
    const linked = (el.getAttribute('aria-labelledby') || '').split(/\s+/)
      .map(id => document.getElementById(id)?.innerText || '').join(' ').trim();
    const label = linked || el.getAttribute('aria-label') || el.labels?.[0]?.innerText ||
      el.placeholder || el.name || el.id || (el.isContentEditable ? 'Message' : type);
    if (/password|one.time|cc-|card.?number|credit.?card|security.?code|\bcvc\b|\bcvv\b|\botp\b/i.test(
      [label, el.autocomplete, el.name, el.id].join(' '))) return null;
    if (type === 'select' && el.multiple) return null;
    return {type, label: label.trim().slice(0,180), options: type === 'select' ?
      Array.from(el.options).filter(o => !o.matches(':disabled')).slice(0,100).map(o => o.text) : undefined};
  }
  const value = el => el.isContentEditable ? el.innerText : el.value;
  if (command === 'read') {
    const refs = new Map();
    const fields = [];
    for (const el of document.querySelectorAll('input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"]')) {
      const info = describe(el);
      if (!info || fields.length >= 75) continue;
      const id = crypto.randomUUID ? crypto.randomUUID() : String(Math.random());
      refs.set(id, {el, info, original: value(el)});
      fields.push({id, ...info, occupied: Boolean(value(el))});
    }
    globalThis.webagentFields = refs;
    const walker = document.createTreeWalker(document.querySelector('main') || document.body, NodeFilter.SHOW_TEXT);
    const pieces = [];
    let length = 0;
    while (walker.nextNode() && length < 10000) {
      const el = walker.currentNode.parentElement;
      const line = walker.currentNode.textContent.trim();
      if (!line || el.closest('script,style,noscript,textarea,select,[contenteditable],[hidden],[aria-hidden="true"]')
          || !el.getClientRects().length || getComputedStyle(el).visibility !== 'visible') continue;
      pieces.push(line);
      length += line.length + 1;
    }
    return {title: document.title, text: pieces.join('\n').slice(0,10000), fields};
  }
  let filled = 0;
  for (const {id, text} of updates) {
    const ref = globalThis.webagentFields?.get(id);
    if (!ref || !ref.el.isConnected || typeof text !== 'string' || !text || text.length > 16000) continue;
    const {el, info, original} = ref;
    if (JSON.stringify(describe(el)) !== JSON.stringify(info) || value(el) !== original) continue;
    let next = text;
    if (info.type === 'select') {
      const option = Array.from(el.options).find(o => !o.matches(':disabled') && o.text === text);
      if (!option) continue;
      next = option.value;
    }
    if (el.isContentEditable) el.textContent = next;
    else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, next);
    if (value(el) !== next) continue;
    el.dispatchEvent(new Event('input', {bubbles:true}));
    el.dispatchEvent(new Event('change', {bubbles:true}));
    filled++;
  }
  return {filled};
}
