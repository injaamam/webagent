import {read,write,siteOf,threadKey} from './shared.js';
const el = id => document.getElementById(id);
const drafts = new Map();
let context, revision = 0, sending = false, notice = '';
const node = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
async function refresh() {
  const turn = ++revision;
  const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
  const origin = siteOf(tab?.url);
  const provider = await read('provider') || 'ChatGPT';
  const key = threadKey(origin,provider);
  const [thread,auto,session] = await Promise.all([read(key),read('auto|' + origin),chrome.storage.session.get('busy|' + key)]);
  if (turn !== revision) return;
  if (context?.key !== key || context?.tab?.url !== tab?.url) {
    if (context) drafts.set(context.key,el('instruction').value);
    el('instruction').value = drafts.get(key) || '';
    notice = '';
  }
  context = {tab,origin,key};
  const busy = Boolean(session['busy|' + key]) || sending;
  el('siteName').textContent = origin ? new URL(origin).host : 'Open a website';
  el('pageTitle').textContent = origin ? tab.title : 'Switch to a webpage to use the assistant.';
  el('provider').value = provider;
  el('auto').checked = Boolean(auto);
  el('sharing').textContent = 'Each run shares visible page text, field labels and personal knowledge with ' + provider + '. Review drafts on the page before submitting.';
  for (const id of ['run','fill','reply','reset','auto','instruction']) el(id).disabled = busy || !origin;
  el('provider').disabled = busy;
  const history = el('history');
  history.replaceChildren();
  for (const item of thread?.history || []) {
    const entry = node('article','');
    entry.className = 'entry';
    entry.append(node('strong',item.instruction),node('p',item.answer),node('small',item.filled + ' fields updated'));
    history.append(entry);
  }
  history.scrollTop = history.scrollHeight;
  el('empty').hidden = Boolean(history.children.length);
  el('feedback').className = !busy && (thread?.error || notice) ? 'error' : '';
  el('feedback').textContent = busy ? 'Working with ' + provider + '…' : notice || thread?.error || '';
}
async function act(action,instruction='') {
  if (sending || !context?.origin) return;
  const {tab,key} = context;
  sending = true;
  notice = '';
  refresh();
  try {
    const res = await chrome.runtime.sendMessage({action,instruction,tabId:tab.id,url:tab.url});
    if (res?.error) throw new Error(res.error);
    drafts.delete(key);
    if (context.key === key) el('instruction').value = '';
  } catch(err) {
    if (context.key === key) notice = err.message;
  } finally { sending = false; refresh(); }
}
el('task').onsubmit = e => {e.preventDefault();act('run',el('instruction').value);};
el('fill').onclick = () => act('run','Fill the form using my known details. Leave uncertain or already filled fields alone.');
el('reply').onclick = () => act('run','Draft a reply in the message field using the page conversation and my preferences.');
el('reset').onclick = () => act('new');
el('auto').onchange = async () => {
  const enabled = el('auto').checked;
  const key = context.key;
  await write('auto|' + context.origin,enabled);
  if (enabled && context.key === key) act('run');
};
el('provider').onchange = () => write('provider',el('provider').value);
for (const section of ['assistant','knowledge']) {
  el(section + 'Tab').onclick = () => {
    for (const name of ['assistant','knowledge']) {
      el(name).hidden = name !== section;
      el(name + 'Tab').setAttribute('aria-pressed',String(name === section));
    }
  };
}
el('notes').value = await read('notes') || '';
el('notesForm').onsubmit = async e => {e.preventDefault();await write('notes',el('notes').value);el('saved').textContent='Notes saved.';};
el('notes').oninput = () => el('saved').textContent = '';
async function showFacts() {
  const list = el('learned');
  const facts = await read('learned') || [];
  list.replaceChildren();
  if (!facts.length) list.append(node('p','No learned details yet.'));
  for (const fact of facts) {
    const row = node('div','');
    row.className = 'fact';
    const remove = node('button','Remove');
    remove.onclick = () => navigator.locks.request('webagent-learned', async () =>
      write('learned',(await read('learned') || []).filter(f => f !== fact)));
    row.append(node('span',fact),remove);
    list.append(row);
  }
}
chrome.storage.onChanged.addListener(changes => {
  if (changes.learned) showFacts();
  refresh();
});
chrome.tabs.onActivated.addListener(refresh);
chrome.tabs.onUpdated.addListener((id,change) => {
  if (context?.tab?.id === id && (change.url || change.title || change.status === 'complete')) refresh();
});
await Promise.all([refresh(),showFacts()]);
