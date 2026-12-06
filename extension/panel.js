import {read,write,siteOf} from './shared.js';
const el = id => document.getElementById(id);
let context, revision = 0, opening = false;
const node = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
async function refresh() {
  const turn = ++revision;
  const [active] = await chrome.tabs.query({active:true,currentWindow:true});
  const tab = active && await chrome.runtime.sendMessage({action:'source',tabId:active.id});
  const origin = siteOf(tab?.url);
  const [provider,auto] = await Promise.all([read('provider'),read('auto|' + origin)]);
  if (turn !== revision) return;
  context = {active,tab,origin};
  el('siteName').textContent = origin ? new URL(origin).host : 'Open a website';
  el('pageTitle').textContent = origin ? 'Website connected to this workspace' : 'Select a form or message page to begin.';
  el('provider').value = provider || 'ChatGPT';
  el('auto').checked = Boolean(auto);
  el('open').textContent = 'Open ' + el('provider').value + ' beside page';
  el('sharing').textContent = 'Sending an instruction shares visible page text, field labels and personal knowledge with the selected provider.';
  for (const id of ['open','reset','auto']) el(id).disabled = opening || !origin;
}
async function open(fresh) {
  if (!context?.origin || opening) return;
  opening = true;
  const {active,tab} = context;
  el('feedback').textContent = 'Opening chat…';
  try {
    const res = await chrome.runtime.sendMessage({action:'open',tabId:active.id,url:tab.url,provider:el('provider').value,fresh});
    if (res?.error) throw Error(res.error);
    el('feedback').textContent = '';
    await chrome.sidePanel.close({windowId:active.windowId});
  } catch(err) {el('feedback').textContent = err.message;} finally {opening = false;refresh();}
}
el('open').onclick = () => open(false);
el('reset').onclick = () => open(true);
el('auto').onchange = () => write('auto|' + context.origin,el('auto').checked);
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
  if ((context?.tab?.id === id || context?.active?.id === id) && (change.url || change.title || change.status === 'complete')) refresh();
});
await Promise.all([refresh(),showFacts()]);
