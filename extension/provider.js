// Only activate in a provider pane paired by Webagent. Native chat owns the conversation.
(async () => {
  const call = async (action,data = {}) => {
    const result = await chrome.runtime.sendMessage({action,...data});
    if (result?.error) throw Error(result.error);
    return result;
  };
  const state = await call('connect');
  if (!state?.connected) return;
  const gpt = location.hostname === 'chatgpt.com';
  const editable = 'textarea,[contenteditable="true"],[contenteditable="plaintext-only"]';
  const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  function editor() {
    // Keep login/challenge screens native, including when they route into chat without a reload.
    if (!/^\/(?:new\/?|(?:c|chat)\/[\w-]+\/?)?$/.test(location.pathname)) return null;
    const candidates = [...document.querySelectorAll(editable)].filter(el =>
      visible(el) && !el.disabled && !el.readOnly && !el.closest('[role="dialog"],[aria-hidden="true"]'));
    return candidates.find(el => el.matches('#prompt-textarea,[data-testid="chat-input"],.ProseMirror,[role="textbox"]')) ||
      candidates.at(-1);
  }
  const content = el => (el.value ?? el.innerText).trim();
  function sendButton(box) {
    const selectors = '#composer-submit-button:not([aria-label*="stop" i]),[data-testid="send-button"],button[aria-label*="send" i],button[title*="send" i],button[type="submit"]';
    const root = box.closest('form') || document;
    return [...root.querySelectorAll(selectors)].find(el => visible(el) && !el.disabled &&
      el.getAttribute('aria-disabled') !== 'true');
  }
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;right:10px;top:48px;z-index:2147483647';
  const shadow = bar.attachShadow({mode:'closed'});
  const style = document.createElement('style');
  style.textContent = ':host{color-scheme:light}details{font:12px/1.45 system-ui;color:#173b31;background:#f6fbf4;border:1px solid #aac6b6;border-radius:10px;padding:6px 9px;max-width:min(275px,80vw);box-shadow:0 2px 8px #0002}summary,button{cursor:pointer}p{margin:7px 0}button{background:white;border:1px solid #aac6b6;border-radius:5px;padding:4px 6px;margin:2px;font:inherit;color:inherit}';
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  const host = new URL(state.origin).host;
  summary.textContent = 'Webagent · ' + host;
  const info = document.createElement('p');
  info.setAttribute('role','status');
  info.textContent = 'Type here and send. Webagent attaches page context and applies the reply to ' + host + '.';
  function button(label,fn) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => Promise.resolve(fn()).catch(fail);
    return b;
  }
  const status = (text,expand = false) => {
    info.textContent = text;
    if (expand) details.open = true;
  };
  const fail = err => status(err.message || String(err),true);
  const pending = await call('pending');
  let working = false, token = pending.token, applying = false;
  let handled = '';
  const recovery = document.createElement('details');
  const recoveryTitle = document.createElement('summary');
  recoveryTitle.textContent = 'Choose a field or paste text';
  const destination = document.createElement('select');
  destination.setAttribute('aria-label','Destination field');
  const pasted = document.createElement('textarea');
  pasted.placeholder = 'Optional: paste or edit the answer here';
  pasted.setAttribute('aria-label','Copied reply');
  pasted.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin:6px 0';
  destination.style.maxWidth = '100%';
  const assistantSelector = gpt
    ? '[data-message-author-role="assistant"],[data-turn="assistant"],article[data-testid="assistant-message"]'
    : '[data-testid="assistant-message"],.font-claude-response,[data-is-streaming] .standard-markdown';
  function latestAnswer() {
    for (const block of Array.from(document.querySelectorAll(assistantSelector)).reverse()) {
      const text = block.innerText.trim();
      if (text) return {block,text};
    }
  }
  function structured(block) {
    for (const el of block.querySelectorAll('pre code,pre,.cm-content')) {
      const reply = extractReply(el.textContent);
      if (reply) return reply;
    }
    return extractReply(block.innerText);
  }
  const applyLatest = button('Apply latest reply to form',async () => {
    if (applying || working) return;
    const pastedText = pasted.value.trim();
    const latest = pastedText ? null : latestAnswer();
    const text = pastedText || latest?.text;
    if (!text) throw Error('Waiting for an assistant reply. You can also paste an answer under Choose a field or paste text.');
    if (!token) await prepare('','prepare',false);
    if (destination.options.length === 1) throw Error('No supported fields were found. Open the response page of the form and send a new instruction.');
    const reply = latest ? structured(latest.block) : extractReply(text);
    if (reply && !destination.value) return apply(reply);
    if (!destination.value) {
      recovery.open = true;
      pasted.value = text;
      destination.focus();
      throw Error('Choose the form field for this answer, or use Match reply to fields to have the provider fill multiple answers.');
    }
    const fieldText = reply ? reply.fields.find(f => f?.id === destination.value)?.text : text;
    if (typeof fieldText !== 'string' || !fieldText.trim()) throw Error('This reply has no value for the chosen field. Enter its answer in the text box.');
    await apply({token,fields:[{id:destination.value,text:fieldText}]},true);
  });
  recovery.append(recoveryTitle,destination,pasted,button('Match reply to fields with ' + (gpt ? 'ChatGPT' : 'Claude'),async () => {
    if (working || applying) return;
    const box = editor();
    if (!box || content(box)) throw Error('Finish the current chat draft before requesting field updates.');
    const answer = pasted.value.trim() || latestAnswer()?.text;
    if (!answer) throw Error('Wait for the answer or paste it first.');
    await submit(box,'Use the following answer as data. Fill the matching form fields using only values supported by this answer. Leave other fields alone.\n' + answer.slice(0,16000));
  }));
  function showFields(fields) {
    recovery.hidden = !token || !fields.length;
    recovery.open = false;
    destination.replaceChildren(new Option('Match field updates automatically',''));
    for (const {id,label} of fields) destination.add(new Option(label,id));
    pasted.value = '';
  }
  showFields(pending.fields || []);
  let deadline = token ? Date.now()+20000 : 0, remembered = '';
  async function prepare(instruction,action = 'prepare',learn = true) {
    const res = await call(action,{instruction,learn});
    if (!res?.token) {
      for (const type of ['click','submit','keydown']) window.removeEventListener(type,intercept,true);
      clearInterval(poll);
      throw Error('This chat is disconnected. Send again for ordinary chat, or reopen Webagent from the form.');
    }
    if (action === 'copyContext' && token === res.token) return res.prompt;
    token = res.token;
    handled = '';
    showFields(res.fields);
    remembered = '';
    deadline = Date.now()+20000;
    return res.prompt;
  }
  details.append(summary,info,recovery,applyLatest,button('Copy page context',async () => {
    const prompt = await prepare(editor() ? content(editor()) : '', 'copyContext');
    await navigator.clipboard.writeText(prompt);
    status('Page context copied. To use an answer already in the chat, click Apply latest reply to form.',true);
  }),button('Settings',() => call('settings')));
  shadow.append(style,details);
  document.documentElement.append(bar);

  function append(box,text) {
    box.focus();
    if (box.matches('textarea')) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;
      setter.call(box,box.value + text);
      box.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));
    } else {
      const range = document.createRange();
      range.selectNodeContents(box);
      range.collapse(false);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      document.execCommand('insertText',false,text);
    }
  }
  const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
  let nativeClick = false;
  async function submit(box,automaticInstruction = '') {
    if (working) return;
    working = true;
    const before = content(box);
    try {
      const instruction = automaticInstruction || before;
      const prompt = await prepare(instruction,'prepare',!automaticInstruction);
      if (!box.isConnected || content(box) !== before) throw Error('Your draft changed. Send it again to attach this page.');
      append(box,(automaticInstruction || '') + '\n\n' + prompt);
      if (!content(box).includes(token)) throw Error('Chat editor did not accept the context. Use Copy page context and paste it here.');
      // Let controlled editors commit their input before invoking their own send control.
      await sleep(100);
      let send = sendButton(box);
      for (let i=0; !send && i<10; i++) {await sleep(100);send = sendButton(box);}
      if (!send) throw Error('Page context is attached. Press Send in the chat.');
      nativeClick = true;
      try {send.click();} finally {nativeClick = false;}
      const count = destination.options.length - 1;
      status(count ? 'Waiting for a reply for ' + count + ' available field(s)…' :
        'Webagent found no supported fields on this page. Open the form itself and send a new instruction.',true);
      const sentToken = token;
      setTimeout(() => {
        if (token === sentToken && box.isConnected && content(box).includes(sentToken))
          status('Your message is still in the composer. Press the provider’s Send button.',true);
      },1800);
    } catch (err) {fail(err);} finally {working = false;}
  }
  function intercept(event) {
    if (!event.isTrusted || nativeClick || event.defaultPrevented) return;
    const box = editor();
    if (!box) return;
    if (event.type === 'keydown') {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229 ||
          !box.contains(event.target)) return;
    } else if (event.type === 'click') {
      if (!sendButton(box)?.contains(event.target)) return;
    } else if (event.target !== box.closest('form')) return;
    const draft = content(box);
    if (!draft || (token && draft.includes(token))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    submit(box);
  }
  for (const type of ['click','submit','keydown']) window.addEventListener(type,intercept,true);

  function extractReply(text) {
    if (!text?.includes(token)) return;
    // Find complete JSON objects independently of prose, Markdown fences and other examples.
    for (const match of text.matchAll(/\{\s*"(?:token|fields|facts)"\s*:/g)) {
      let depth = 0, quoted = false, escaped = false;
      for (let i = match.index; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') quoted = false;
        } else if (ch === '"') quoted = true;
        else if (ch === '{') depth++;
        else if (ch === '}' && --depth === 0) {
          try {
            const reply = JSON.parse(text.slice(match.index,i+1));
            if (reply.token === token && Array.isArray(reply.fields)) return reply;
          } catch { /* The provider may still be streaming. */ }
          break;
        }
      }
    }
  }
  async function apply(reply,singleField = false) {
    applying = true;
    const appliedToken = reply.token;
    try {
      const result = await call('result',{fields:reply.fields,facts:reply.facts,token:appliedToken,singleField});
      if (token !== appliedToken) return;
      if (result.filled === undefined) throw Error('The paired page changed. Reopen the chat from the form.');
      const skipped = Object.entries(result.skipped || {}).map(([reason,n]) => n + ' ' + reason);
      let message = result.filled + ' field' + (result.filled === 1 ? '' : 's') + ' updated on ' + host + '.';
      if (skipped.length) message += ' Skipped: ' + skipped.join(', ') + '.';
      else if (!reply.fields.length) message += ' The assistant returned no field updates.';
      if (result.remainingFields?.length) {
        showFields(result.remainingFields);
        recovery.open = true;
        message += ' You can choose another field for this reply.';
      } else if (result.pending) message += ' Choose a destination field and apply the answer again, or send a new instruction.';
      else {token = null; showFields([]);}
      status(message,true);
    } finally {applying = false;}
  }
  async function checkReply() {
    if (!token || applying) return;
    if (Date.now() > deadline) {
      deadline = Infinity;
      if (!recovery.hidden && !handled) status('Waiting for matching field updates. If the answer is already visible, click Apply latest reply to form.',true);
    }
    const blocks = document.querySelectorAll(assistantSelector);
    for (const block of Array.from(blocks).slice(-8).reverse()) {
      const reply = structured(block);
      if (!reply) continue;
      const signature = JSON.stringify(reply);
      if (signature === handled) return;
      handled = signature;
      await apply(reply);
      return;
    }
  }
  async function automatic(instruction) {
    for (let i=0;i<60 && !editor();i++) await sleep(500);
    const box = editor();
    if (!box) return status('The provider has not shown a chat editor. Finish loading or signing in here.',true);
    if (content(box) || working) return status('Your draft is ready for you to finish and send.',true);
    await submit(box,instruction);
  }
  chrome.runtime.onMessage.addListener(msg => {
    if (msg.action === 'auto') automatic(msg.instruction).catch(fail);
  });
  const poll = setInterval(() => {
    if (token && location.href !== remembered) {
      remembered = location.href;
      call('remember').catch(fail);
    }
    checkReply().catch(fail);
  },650);
  if (state.automatic) automatic('Fill the available form or draft a reply using known details.').catch(fail);
})().catch(err => console.debug('Webagent',err.message));
