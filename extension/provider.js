// Runs in the provider tab. Only the assistant turn containing this request's token can match.
export async function askProvider(provider, prompt, token, expectedPath) {
  const gpt = provider === 'ChatGPT';
  const host = gpt ? 'chatgpt.com' : 'claude.ai';
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  if (location.hostname !== host || location.pathname !== expectedPath)
    return {error:'The chat tab moved. Return to the site and retry.'};
  const composer = () => document.querySelector(gpt ? '#prompt-textarea' :
    '[data-testid="chat-input"],div.ProseMirror[contenteditable="true"]');
  const send = () => document.querySelector(gpt ? 'button[data-testid="send-button"],button[aria-label="Send prompt"]' :
    'button[aria-label="Send message"],button[data-testid="send-button"]');
  for (let i = 0; i < 40 && !composer(); i++) await pause(250);
  const box = composer();
  if (!box) return {error:'Open the provider tab, sign in, then retry from the original site.'};
  if ((box.value || box.textContent).trim()) return {error:'The provider has an unsent draft. Clear or send it before retrying.'};
  if (location.pathname !== expectedPath) return {error:'The conversation changed. Retry from the site.'};
  box.focus();
  if (box.matches('textarea')) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,prompt);
    box.dispatchEvent(new Event('input',{bubbles:true}));
  } else if (!document.execCommand('insertText', false, prompt)) {
    return {error:'Could not enter the instruction in the provider tab.'};
  }
  for (let i = 0; i < 24 && (!send() || send().disabled); i++) await pause(250);
  if (!send() || send().disabled) return {error:'The provider could not send. Inspect the draft in its tab.'};
  send().click();
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    await pause(750);
    const blocks = document.querySelectorAll(gpt ? '[data-message-author-role="assistant"]' :
      '[data-testid="assistant-message"],.font-claude-response');
    const block = blocks[blocks.length - 1];
    for (const raw of [block?.querySelector('pre:last-of-type code')?.textContent, block?.innerText]) {
      if (!raw?.includes(token)) continue;
      try {
        const reply = JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));
        if (reply.token === token && typeof reply.answer === 'string' && Array.isArray(reply.fields))
          return {reply};
      } catch { /* Streaming response is incomplete. */ }
    }
  }
  return {error:'Timed out waiting for a structured reply. Check the provider tab before retrying.'};
}
