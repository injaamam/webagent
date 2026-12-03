# Implementation status

## Entry points

- Load `extension/` as an unpacked Manifest V3 extension in Chrome 120+. No build step or API keys. See `README.md` for setup.
- `panel.html`, `panel.css` and `panel.js` implement the side panel, site context, provider picker, task presets, conversation history, per-origin automatic visits and personal knowledge editor.
- `background.js` captures the target document, opens or restores a provider tab, sends the prompt, records results and applies supported field updates. An in-memory per-thread lock prevents overlapping runs. A session marker suppresses repeated automatic runs for the same tab, URL, document and provider.
- `provider.js` enters the prompt in the provider composer, clicks send and waits up to two minutes for a JSON answer carrying the request token. The provider UI lives in a regular browser tab.
- `page.js` reads visible text and field descriptions in the main document. Isolated-world references bind response IDs to the captured controls. Applying an update checks the document, URL, element identity, description and original value. It dispatches input and change events. The user submits the form or reply.
- `shared.js` centralizes provider URLs, origin selection, storage access and conversation keys. Persistent state includes the chosen provider, notes, learned facts, per-origin visit preferences and the last 15 completed exchanges per provider and origin. Browser-session state includes provider tab IDs and visit markers.
- Learned facts are constrained to phrases present in the user's own task instructions. Concurrent fact edits use a Web Lock.

## Verification and limits

- Loaded the unpacked extension in a temporary Chrome profile and exercised panel navigation, saving notes, field capture, filling and preservation of an edit made during a task on a local form.
- `node --test tests/workflow.mjs` checks simulated provider replies, separate and resumed chats, reset, grounded facts and rejection of unrecognized field IDs.
- Live ChatGPT and Claude sessions have not been tested. Composer, send-button and assistant-message selectors in `provider.js` depend on provider UI changes. Signed-in end-to-end testing on both providers is outstanding.
- No cross-frame or shadow-root traversal. Custom controls and rich editors may require site-specific support. Automatic runs require enabling the origin in the panel. Pages can autosave in response to change events.
