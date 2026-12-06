// Chrome serializes this function into an isolated world in the source document.
export async function pageCommand(command, expectedUrl, updates = [], snapshotToken) {
  if (location.href !== expectedUrl) return {error: 'The page changed. Run the task again.'};
  const roles = ['radiogroup','checkbox','listbox'];
  const optionName = option => (option.getAttribute('aria-label') || option.getAttribute('data-value') ||
    option.textContent || '').trim();
  function choices(el) {
    const selector = el.role === 'radiogroup' ? '[role="radio"]' : '[role="option"]';
    return [...el.querySelectorAll(selector)].filter(o =>
      o.getAttribute('aria-disabled') !== 'true' && o.getAttribute('data-value') !== '' && optionName(o));
  }
  function question(el) {
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      if (parent.matches('[role="listitem"],fieldset')) {
        const heading = parent.querySelector('[role="heading"],legend');
        if (heading) return heading.innerText.trim();
      }
    }
    return '';
  }
  function describe(el) {
    const type = el.localName === 'input' ? el.type : (roles.includes(el.role) ? el.role : el.localName);
    if (!['text','search','email','url','tel','number','date','textarea','select'].includes(type)
        && !el.isContentEditable && !roles.includes(type)) return null;
    if (el.matches(':disabled,[readonly],[aria-readonly="true"],[aria-disabled="true"]')
        || el.closest('[inert],[aria-hidden="true"]') || !el.getClientRects().length
        || getComputedStyle(el).visibility !== 'visible') return null;
    const linked = (el.getAttribute('aria-labelledby') || '').split(/\s+/)
      .map(id => document.getElementById(id)?.innerText || '').join(' ').trim();
    const title = question(el);
    let label = linked || el.getAttribute('aria-label') || el.labels?.[0]?.innerText ||
      title || el.placeholder || el.name || el.id || (el.isContentEditable ? 'Message' : type);
    if (title && !label.includes(title)) label = title + ' — ' + label;
    if (/password|one.time|cc-|card.?number|credit.?card|security.?code|\bcvc\b|\bcvv\b|\botp\b/i.test(
      [label, el.autocomplete, el.name, el.id].join(' '))) return null;
    if (type === 'select' && el.multiple) return null;
    if (type === 'radiogroup' || type === 'listbox') {
      const options = [...new Set(choices(el).map(optionName))];
      if (!options.length || el.getAttribute('aria-multiselectable') === 'true') return null;
      return {type,label:label.slice(0,180),options};
    }
    return {type, label: label.trim().slice(0,180), options: type === 'select' ?
      Array.from(el.options).filter(o => !o.matches(':disabled')).slice(0,100).map(o => o.text) : (type === 'checkbox' ? ['checked','unchecked'] : undefined)};
  }
  function value(el) {
    if (el.matches('input[type="checkbox"]')) return el.checked ? 'checked' : '';
    if (el.role === 'checkbox') return el.getAttribute('aria-checked') === 'true' ? 'checked' : '';
    if (el.role === 'radiogroup' || el.role === 'listbox') {
      const selected = choices(el).find(o => o.matches('[aria-checked="true"],[aria-selected="true"]'));
      return selected ? optionName(selected) : '';
    }
    return el.isContentEditable ? el.innerText : el.value;
  }
  async function waitFor(test) {
    for (let i = 0; i < 24; i++) {
      if (test()) return true;
      await new Promise(resolve => setTimeout(resolve,30));
    }
    return Boolean(test());
  }
  async function setChoice(el,type,text) {
    if (type === 'checkbox') {
      if (!['checked','unchecked'].includes(text)) return false;
      const checked = text === 'checked';
      if (Boolean(value(el)) !== checked) el.click();
      return waitFor(() => Boolean(value(el)) === checked);
    }
    if (value(el) === text) return true;
    const option = () => choices(el).find(o => optionName(o) === text && o.getClientRects().length &&
      getComputedStyle(o).visibility === 'visible');
    if (!choices(el).some(o => optionName(o) === text)) return false;
    if (type === 'listbox' && el.getAttribute('aria-expanded') === 'false') {
      (el.querySelector('[aria-selected="true"]') || el).click();
      if (!await waitFor(() => el.getAttribute('aria-expanded') === 'true' && option())) return false;
    }
    option()?.click();
    return waitFor(() => value(el) === text);
  }
  if (command === 'read') {
    const refs = new Map();
    const fields = [];
    for (const el of document.querySelectorAll('input,textarea,select,[role="radiogroup"],[role="checkbox"],[role="listbox"],[contenteditable="true"],[contenteditable="plaintext-only"]')) {
      const info = describe(el);
      if (!info || fields.length >= 75) continue;
      const id = 'f' + (fields.length + 1);
      refs.set(id, {el, info, original: value(el)});
      fields.push({id, ...info, occupied: Boolean(value(el))});
    }
    globalThis.webagentFields = refs;
    globalThis.webagentSnapshot = snapshotToken;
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
  if (globalThis.webagentSnapshot && globalThis.webagentSnapshot !== snapshotToken)
    return {error:'The form context was refreshed. Send your instruction again.'};
  let filled = 0;
  const skipped = {};
  const skip = reason => {skipped[reason] = (skipped[reason] || 0) + 1;};
  for (const {id, text} of updates) {
    const ref = globalThis.webagentFields?.get(id);
    if (!ref) {skip('unknown field ID'); continue;}
    if (!ref.el.isConnected) {skip('field replaced'); continue;}
    if (typeof text !== 'string' || !text || text.length > 16000) {skip('unsupported value'); continue;}
    const {el, info, original} = ref;
    if (JSON.stringify(describe(el)) !== JSON.stringify(info) || value(el) !== original) {skip('field changed'); continue;}
    if (roles.includes(info.type)) {
      if (await setChoice(el,info.type,text)) filled++;
      else skip('choice unavailable');
      continue;
    }
    let next = text;
    if (info.type === 'select') {
      const option = Array.from(el.options).find(o => !o.matches(':disabled') && o.text === text);
      if (!option) {skip('option unavailable'); continue;}
      next = option.value;
    }
    if (el.isContentEditable) el.textContent = next;
    else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, next);
    if (value(el) !== next) {skip('value rejected'); continue;}
    el.dispatchEvent(new Event('input', {bubbles:true}));
    el.dispatchEvent(new Event('change', {bubbles:true}));
    if (value(el) === next) filled++;
    else skip('value rejected');
  }
  return {filled,skipped};
}
