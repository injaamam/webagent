// Run with node --test tests/workflow.mjs. Requires Chrome 155+ and OpenSSL.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {X509Certificate,createHash} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

const fixture = `<!doctype html><title>Provider fixture</title>
<form><textarea aria-label="Message"></textarea><button type="submit" aria-label="Send message">Send</button></form>
<script>
let box = document.querySelector('textarea');
if (location.hostname === 'chatgpt.com') {
  const rich = document.createElement('div');
  rich.id = 'prompt-textarea';
  rich.contentEditable = 'true';
  rich.style.minHeight = '35px';
  box.replaceWith(rich);
  box = rich;
}
document.querySelector('form').onsubmit = event => {
  event.preventDefault();
  const message = box.value ?? box.innerText;
  window.lastMessage = message;
  if (box.isContentEditable) box.replaceChildren(); else box.value = '';
  if (location.hostname === 'chatgpt.com' && location.pathname === '/') {
    sessionStorage.setItem('firstMessage',message);
    location.assign('/c/test');
    return;
  }
  renderReply(message);
};
function renderReply(message) {
  const data = JSON.parse(message.slice(message.lastIndexOf('\\n')+1));
  const answer = document.createElement('article');
  answer.setAttribute('data-turn','assistant');
  answer.setAttribute('data-testid','assistant-message');
  const code = document.createElement('pre');
  const fields = [{id:data.page.fields[0].id,text:'Robin'}];
  if (message.startsWith('Use the following answer as data')) {
    for (const field of data.page.fields.filter(f=>f.options)) fields.push({id:field.id,text:field.options[0]});
  }
  code.textContent = JSON.stringify({token:data.token,fields,facts:['My name is Robin']});
  if (message.startsWith('Write a short greeting')) {
    answer.textContent = 'Hello Robin!';
  } else if (location.hostname === 'chatgpt.com') {
    answer.textContent = 'Here is {an example}. ' + code.textContent + ' {done}';
  } else answer.append(code);
  setTimeout(()=>document.body.append(answer,answer.cloneNode(false)),500);
  history.replaceState(null,'',location.hostname === 'claude.ai' ? '/chat/test' : '/c/test');
}
const firstMessage = sessionStorage.getItem('firstMessage');
if (firstMessage) {
  sessionStorage.removeItem('firstMessage');
  window.lastMessage = firstMessage;
  renderReply(firstMessage);
}
</script>`;

async function until(fn,description) {
  for (let i=0;i<100;i++) {const value=await fn(); if (value) return value; await delay(100);}
  throw Error('Timed out waiting for '+description);
}
test('native split chat sends a typed instruction and applies its matching response', {timeout:60000}, async t => {
  const temp = mkdtempSync(join(tmpdir(),'webagent-test-'));
  const cert = join(temp,'cert.pem'), key = join(temp,'key.pem');
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=chatgpt.com',
    '-addext','subjectAltName=DNS:chatgpt.com,DNS:claude.ai','-out',cert,'-keyout',key],{stdio:'ignore'});
  const spki = new X509Certificate(readFileSync(cert)).publicKey.export({type:'spki',format:'der'});
  const pin = createHash('sha256').update(spki).digest('base64');
  const form = http.createServer((req,res)=>res.end(`<!doctype html><label>Full name<input></label>
    <div role="listitem"><h2 role="heading">Travel</h2><div role="radiogroup">
    <div role="radio" aria-checked="false" aria-label="Canada">Canada</div></div></div>
    <div role="checkbox" aria-label="Swimming" aria-checked="false">Swimming</div>
    <div role="listbox" aria-label="Continent" aria-expanded="false"><span role="option" aria-selected="true" data-value="">Choose</span>
    <span role="option" aria-selected="false" data-value="Europe" hidden>Europe</span></div>
    <script>document.addEventListener('click',e=>{
      const el=e.target;
      if(el.role==='radio'||el.role==='checkbox') setTimeout(()=>el.setAttribute('aria-checked','true'),40);
      if(el.role==='option'){
        const menu=el.parentElement;
        if(menu.getAttribute('aria-expanded')==='false')setTimeout(()=>{menu.setAttribute('aria-expanded','true');menu.lastElementChild.hidden=false},40);
        else {menu.firstElementChild.setAttribute('aria-selected','false');el.setAttribute('aria-selected','true');menu.setAttribute('aria-expanded','false')}
      }
    });</script>`));
  const ai = https.createServer({key:readFileSync(key),cert:readFileSync(cert)},(req,res)=>{
    res.setHeader('content-type','text/html');res.end(fixture);
  });
  for (const server of [form,ai]) {server.listen(0,'127.0.0.1');await once(server,'listening');}
  const url = 'http://127.0.0.1:'+form.address().port+'/';
  const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', ['--headless=new','--no-sandbox','--disable-dev-shm-usage',
    '--disable-gpu','--no-first-run','--disable-background-networking','--no-proxy-server','--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging','--user-data-dir='+join(temp,'profile'),'--ignore-certificate-errors-spki-list='+pin,
    '--host-resolver-rules=MAP chatgpt.com 127.0.0.1:'+ai.address().port+', MAP claude.ai 127.0.0.1:'+ai.address().port+', MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    {stdio:['ignore','ignore','ignore','pipe','pipe']});
  t.after(async () => {
    const exited=once(chrome,'exit');chrome.kill();await exited;
    for (const server of [form,ai]) {server.closeAllConnections();server.close();}
    rmSync(temp,{recursive:true,force:true,maxRetries:3});
  });
  let serial=0,buffer='';
  const pending=new Map();
  function rpc(method,params={},sessionId) {
    return new Promise((resolve,reject)=>{
      const id=++serial;
      pending.set(id,{resolve,reject});
      chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
    });
  }
  chrome.stdio[4].on('data',bytes=>{
    buffer+=bytes;
    let end;
    while ((end=buffer.indexOf('\0'))>=0) {
      const msg=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);
      const job=pending.get(msg.id);
      if (!job) continue;
      pending.delete(msg.id);
      if (msg.error) job.reject(Error(msg.error.message));else job.resolve(msg.result);
    }
  });
  const attach = async targetId => (await rpc('Target.attachToTarget',{targetId,flatten:true})).sessionId;
  async function evaluate(sessionId,expression) {
    const result=await rpc('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId);
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  const {id}=await rpc('Extensions.loadUnpacked',{path:resolve('extension')});
  const source=await attach((await rpc('Target.createTarget',{url})).targetId);
  const panel=await attach((await rpc('Target.createTarget',{url:'chrome-extension://'+id+'/panel.html'})).targetId);
  await until(()=>evaluate(panel,'document.readyState === "complete" && typeof chrome.scripting !== "undefined"'),'settings panel');
  const tab=await until(()=>evaluate(panel,`chrome.tabs.query({}).then(ts=>ts.find(t=>t.url===${JSON.stringify(url)}))`),'source tab');
  await evaluate(panel,'chrome.storage.local.set({notes:"Prefer short replies"})');
  for (const provider of ['ChatGPT','Claude']) {
    await evaluate(source,"document.querySelector('input').value=''");
    const request={action:'open',tabId:tab.id,url,provider};
    const response=await evaluate(panel,'chrome.runtime.sendMessage('+JSON.stringify(request)+')');
    assert.equal(response.error,undefined);
    const host=provider==='ChatGPT'?'chatgpt.com':'claude.ai';
    const peer=await until(async ()=>(await rpc('Target.getTargets')).targetInfos.find(t=>t.url.startsWith('https://'+host+'/')),'provider pane');
    const chat=await attach(peer.targetId);
    await until(()=>evaluate(chat,"Boolean(document.querySelector('textarea,[contenteditable]') && Array.from(document.documentElement.children).some(e=>e.style?.zIndex==='2147483647'))"),'connected native composer');
    // Inspect the extension's own closed shadow UI through its isolated world.
    const chatTab=await evaluate(panel,`chrome.tabs.query({}).then(ts=>ts.find(t=>t.url.startsWith("https://${host}/")).id)`);
    const inBadge=(func,args=[])=>evaluate(panel,`chrome.scripting.executeScript({target:{tabId:${chatTab}},func:${func},args:${JSON.stringify(args)}}).then(entries=>entries[0].result)`);
    const badgeStatus=()=>inBadge(function(){
      const bar=Array.from(document.documentElement.children).find(e=>e.style?.zIndex==='2147483647');
      return chrome.dom.openOrClosedShadowRoot(bar).querySelector('[role=status]').textContent;
    });
    const split=await evaluate(panel,`chrome.tabs.query({}).then(ts=>ts.find(t=>t.id===${tab.id}).splitViewId)`);
    assert.ok(split>=0);
    await evaluate(chat,"document.querySelector('textarea,[contenteditable]').focus()");
    await rpc('Input.insertText',{text:'My name is Robin. Fill this form.'},chat);
    if (provider==='ChatGPT') {
      await rpc('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13},chat);
      await rpc('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter'},chat);
    } else {
      const {x,y}=await evaluate(chat,"document.querySelector('button').getBoundingClientRect().toJSON()");
      for (const type of ['mousePressed','mouseReleased']) await rpc('Input.dispatchMouseEvent',{type,x:x+5,y:y+5,button:'left',clickCount:1},chat);
    }
    const sent=await until(()=>evaluate(chat,'window.lastMessage'),'native send');
    assert.match(sent,/^My name is Robin/);
    assert.match(sent,/Prefer short replies/);
    await until(()=>evaluate(source,"document.querySelector('input').value==='Robin'"),'field application');
    assert.deepEqual(await until(()=>evaluate(panel,"chrome.storage.local.get('learned').then(r=>r.learned)"),'persisted facts'),['My name is Robin']);
    const key=JSON.stringify('thread|'+provider+'|'+new URL(url).origin);
    const saved=await until(()=>evaluate(panel,'chrome.storage.local.get('+key+').then(r=>r['+key+']?.url)'), 'saved conversation');
    assert.ok(saved.includes('/test'));
    // A subsequent turn must preserve any edit made after the new page snapshot.
    await evaluate(chat,"window.lastMessage=''; document.querySelector('textarea,[contenteditable]').focus()");
    await rpc('Input.insertText',{text:'Update the form again.'},chat);
    await rpc('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13},chat);
    await rpc('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter'},chat);
    await until(()=>evaluate(chat,'window.lastMessage'),'second native send');
    await evaluate(source,"document.querySelector('input').value='Edited by user'");
    await until(async ()=>(await badgeStatus()).includes('field changed'),'skipped edit feedback');
    assert.equal(await evaluate(source,"document.querySelector('input').value"),'Edited by user');
    await evaluate(chat,"window.lastMessage=''; document.querySelector('textarea,[contenteditable]').focus()");
    await rpc('Input.insertText',{text:'Write a short greeting.'},chat);
    await rpc('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13},chat);
    await rpc('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter'},chat);
    await until(()=>evaluate(chat,"Array.from(document.querySelectorAll('article')).some(e=>e.textContent==='Hello Robin!')"),'prose reply');
    const pendingToken=()=>evaluate(panel,"chrome.storage.session.get(null).then(s=>Object.entries(s).find(([k])=>k.startsWith('turn|'))?.[1]?.token)");
    const clickBadge=async label=>{
      const point=await inBadge(function(label){
        const bar=Array.from(document.documentElement.children).find(e=>e.style?.zIndex==='2147483647');
        const ui=chrome.dom.openOrClosedShadowRoot(bar);
        ui.querySelector('details').open=true;
        const b=Array.from(ui.querySelectorAll('button')).find(b=>b.textContent===label);
        const r=b.getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2};
      },[label]);
      for (const type of ['mousePressed','mouseReleased'])
        await rpc('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1},chat);
    };
    const beforeCopy=await pendingToken();
    assert.ok(beforeCopy);
    await clickBadge('Copy page context');
    await until(async ()=>(await badgeStatus()).includes('Page context copied'),'copy confirmation');
    assert.equal(await pendingToken(),beforeCopy);
    await clickBadge('Apply latest reply to form');
    await until(async ()=>(await badgeStatus()).includes('Choose the form field'),'destination prompt');
    await inBadge(function(){
      const bar=Array.from(document.documentElement.children).find(e=>e.style?.zIndex==='2147483647');
      const ui=chrome.dom.openOrClosedShadowRoot(bar);
      const select=ui.querySelector('select');
      if (select.options[1].textContent!=='Full name' || ui.querySelector('textarea').value!=='Hello Robin!')
        throw Error('The field and assistant reply should already be available');
      select.selectedIndex=1;
    });
    await clickBadge('Apply latest reply to form');
    await until(()=>evaluate(source,"document.querySelector('input').value==='Hello Robin!'"),'manual plain-text transfer');
    await until(async ()=>(await badgeStatus()).includes('choose another field'),'remaining manual destinations');
    await clickBadge('Match reply to fields with '+provider);
    await until(()=>evaluate(source,"document.querySelector('[role=radio]').getAttribute('aria-checked')==='true' && document.querySelector('[role=checkbox]').getAttribute('aria-checked')==='true' && document.querySelector('[data-value=Europe]').getAttribute('aria-selected')==='true'"),'mapped choice fields');
    await until(async ()=>(await badgeStatus()).includes('4 fields updated'),'multi-field result');
  }
});
