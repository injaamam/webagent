# Webagent

Use the signed-in ChatGPT or Claude website alongside the form you are working on. Chrome's native split view keeps both pages visible in one browser window. Drag the divider to adjust the width. Webagent settings and personal knowledge live in Chrome's extension side panel.

## Install or update

1. Use desktop Chrome **155 or later**. You can check your version at `chrome://settings/help`.
2. Open `chrome://extensions`. Enable **Developer mode** and choose **Load unpacked**, then select the **extension** folder. If Webagent is already installed from this folder, click **Reload** on its card. The version should read **0.2.2**.
3. On the website you want to fill, click Webagent in the Extensions menu. Choose your provider and click **Open ChatGPT beside page** or **Open Claude beside page**. The settings panel closes and the provider opens in the right pane. A previous site's chat resumes when available.
4. Type your instruction directly into the provider's message box and press **Send** or **Enter**. Webagent attaches the current page context to your message. The native chat displays the sent message and the model's reply. Webagent reads field updates from the reply and applies them to the website. Review the result before submitting the form.

Open the extension again to switch providers, start a new site chat, or edit personal knowledge. The Webagent badge in the chat pane shows execution status and a Settings button. Each source origin and provider has its own saved conversation link.

## If the reply is visible but the form is still empty

Expand **Webagent** and click **Apply latest reply to form**. Webagent reads the visible assistant answer. If the answer is prose, the badge opens a preview. Choose **Match reply to fields with ChatGPT** (or Claude) to request structured updates for the form. To place the answer in one field yourself, select its question, edit the preview if needed, and click Apply again. You can repeat this for remaining fields. Copying page context preserves the current reply association.

If Webagent finds zero supported fields, open the form itself in the source pane and send a fresh instruction. Fields embedded in another frame are outside the current capture.

## If a message does not go through

- The provider pane uses the current Chrome profile. Complete any sign-in or verification shown by the provider there.
- If the context is visible in the composer and the message is still a draft, click the provider’s own Send button.
- For a changed provider editor, expand **Webagent** in the chat pane and choose **Copy page context**. Paste it alongside your instruction and send. The extension watches for a reply matching that context.
- If the form navigates or reloads during a reply, send another instruction on the current page. Webagent binds field updates to the captured document and preserves fields edited while waiting.
- If the source page is already in an unrelated split, separate that split before opening the chat beside it.

## Data and supported controls

Each attached context includes the site origin, title, up to 10,000 characters of visible page text, up to 75 field descriptions, and saved personal knowledge. Providers handle the full message as an ordinary conversation. Notes, learned phrases and chat links are saved in the current Chrome profile. Learned facts must occur in your instruction and can be removed in Personal knowledge. The per-site automatic visits setting opens the paired chat and sends a default drafting instruction on eligible visits.

Webagent supports common text inputs, text areas, single-select menus, ARIA radio groups, checkboxes, single-choice listboxes and editable message boxes in the main document. It skips password fields and common payment and verification fields. Custom editors, embedded forms and provider interface changes can affect compatibility.

## Browser regression test

Run `node --test tests/workflow.mjs` with Node 24, OpenSSL and desktop Chrome 155+. Set `CHROME_BIN` if the executable is named differently from `google-chrome`. The test uses a temporary browser profile, local HTTPS provider fixtures and a local form to exercise native split creation, typed instructions, submission and field updates.
