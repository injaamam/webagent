export const providers = {ChatGPT:'https://chatgpt.com/', Claude:'https://claude.ai/new'};
export const defaultTask = 'Fill the available form or draft a reply using relevant personal details. Leave unknown fields alone.';
export const read = async key => (await chrome.storage.local.get(key))[key];
export const write = (key, value) => chrome.storage.local.set({[key]:value});
export function siteOf(url) {
  try {
    const parsed = new URL(url);
    if (/^https?:$/.test(parsed.protocol) && !['chatgpt.com','claude.ai','chromewebstore.google.com'].includes(parsed.hostname))
      return parsed.origin;
  } catch {}
  return '';
}
export const threadKey = (origin, provider) => 'thread|' + provider + '|' + origin;
