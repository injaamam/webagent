import assert from 'node:assert/strict';
import test from 'node:test';
import {askProvider} from '../extension/provider.js';

function storageArea() {
  const entries = {};
  return {
    get: async key => ({[key]:entries[key]}),
    set: async value => Object.assign(entries,value),
    remove: async key => delete entries[key]
  };
}

test('site tasks use separate conversations, fill recognized fields and retain grounded facts', async () => {
  const local = storageArea(), session = storageArea();
  let handler, created = 0;
  const source = {id:1,url:'https://example.test/form'};
  const tabs = new Map([[1,source]]);
  const listener = {addListener() {}};
  const injected = [];
  const prompts = [];
  globalThis.chrome = {
    sidePanel:{setPanelBehavior() {}},
    runtime:{getURL:path => 'extension://test/'+path,onMessage:{addListener(fn){handler=fn}}},
    tabs:{onUpdated:listener,onActivated:listener,get:async id=>tabs.get(id),
      create:async ({url})=>{
        const tab={id:++created+1,url,status:'complete'};
        tabs.set(tab.id,tab);
        return tab;
      }},
    storage:{local,session},
    scripting:{executeScript:async ({target,func,args})=>{
      let result;
      if (func.name === 'pageCommand') {
        if (args[0]==='read') result={title:'Form',text:'Apply today',fields:[{id:'name',type:'text',label:'Name'}]};
        else {injected.push(args[2]); result={filled:args[2].length};}
      } else if (func === askProvider) {
        prompts.push(args[1]);
        const tab=tabs.get(target.tabId);
        tab.url='https://chatgpt.com/c/chat-'+tab.id;
        result={reply:{answer:'Prepared the form.',fields:[{id:'name',text:'Robin'},{id:'other',text:'Bad'}],
          facts:['My name is Robin','invented']}};
      } else result=source.url;
      return [{result,documentId:'document-1'}];
    }}
  };
  await import('../extension/background.js');
  const send = (action,instruction='My name is Robin') => new Promise(resolve =>
    handler({action,instruction,tabId:1,url:source.url},{url:chrome.runtime.getURL('panel.html')},resolve));
  await local.set({notes:'Prefer short replies'});
  assert.deepEqual(await send('run'),{ok:true});
  assert.deepEqual(injected[0],[{id:'name',text:'Robin'}]);
  assert.match(prompts[0],/Prefer short replies/);
  assert.deepEqual((await local.get('learned')).learned,['My name is Robin']);
  await send('run');
  assert.equal(created,1);
  source.url='https://second.test/form';
  await send('run');
  assert.equal(created,2);
  await send('new');
  await send('run');
  assert.equal(created,3);
});

for (const provider of ['ChatGPT','Claude']) {
  test(provider+' adapter sends a prompt and reads the matching assistant reply', async () => {
    const gpt = provider === 'ChatGPT';
    const pathname = gpt ? '/' : '/new';
    globalThis.location = {hostname:gpt?'chatgpt.com':'claude.ai',pathname};
    const box = {textContent:'',focus(){},matches(){return false}};
    let sent = false;
    const button = {click(){sent=true}};
    const payload = {token:'new-token',answer:'Hello',fields:[]};
    globalThis.document = {
      querySelector(selector){return selector.includes('button')?button:box},
      execCommand(command,unused,text){box.textContent=text;return true},
      querySelectorAll(){return [{innerText:JSON.stringify(payload),querySelector(){return null}}]}
    };
    assert.deepEqual(await askProvider(provider,'Test instruction',payload.token,pathname),{reply:payload});
    assert.equal(sent,true);
    assert.equal(box.textContent,'Test instruction');
  });
}
