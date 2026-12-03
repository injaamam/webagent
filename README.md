# Webagent

A Chrome side-panel assistant that uses a signed-in ChatGPT or Claude browser tab to fill forms and draft replies.

## Install and use

1. In Chrome 120 or later, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the **extension** folder in this repository.
2. Sign in at chatgpt.com or claude.ai in the same Chrome profile. Open a website and click the Webagent toolbar action.
3. Choose your provider. Open **Personal knowledge** to save details you want it to use.
4. Choose **Fill form**, **Draft reply**, or enter an instruction and click **Run on this page**. Review the result in the page before submitting it.

Webagent opens a provider tab for each website origin and provider. Leave that tab available while a task runs. Returning to an origin resumes its chat. **New chat** clears the panel history for that site and provider and starts a fresh conversation on the next run. The previous chat remains in the provider account.

**Run automatically on visits to this site** enables immediate drafting and subsequent runs when a page on that origin is active. The preference is shared across providers. Turn it off in the panel at any time.

## Data and compatibility

Each run sends the current site's origin, title, up to 10,000 characters of visible page text, supported field descriptions, your instruction and saved personal knowledge to the selected provider. Webagent keeps recent conversation summaries, chat links and notes in this Chrome profile. Providers handle submitted prompts as regular chats in your account. Learned facts come from phrases in your instructions and can be removed in **Personal knowledge**.

The extension handles common text inputs, text areas, single-select menus and editable message boxes in the main document. It skips password fields and common payment and verification fields. Some sites have custom editors, embedded forms or autosave behavior. Provider integration uses the web interface, so sign-in screens, rate limits and UI changes can interrupt a run. Check the provider tab for details.

## Verification

Run `node --test tests/workflow.mjs` with Node 24. The suite exercises conversation routing, learned facts, allowed updates and provider adapters with simulated responses. To verify a signed-in account, use a simple form with a blank name field, save a name in Personal knowledge and choose **Fill form**. Then send a second instruction and check that the same provider conversation receives it.
