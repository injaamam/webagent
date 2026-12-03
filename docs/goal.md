# Goal

My goal is to build an AI agent, as a Chrome extension, that can understand website content and automatically fill in forms or reply to messages. I want to log in using my existing ChatGPT or Claude account instead of using an API.
The app will directly use the ChatGPT or Claude account that is already logged in to the browser. For new website, new chat will open. For same website, same chat will continue until user opens a new chat (there will be option to open new chat).

Chatgpt/claude might be open in a side panel in the same website. User can chat or instruct there. Our app will be just a physical body to execute the commands.

The app will have a personal knowledge section where I can manually add information about myself. It will also automatically collect relevant information from my conversations and gradually update my personal context.

Whenever I visit a website, the app will collect the relevant website content, combine it with my personal context, and send it to a new ChatGPT or Claude chat. The app will then read the generated response and use it to fill the appropriate fields or prepare replies automatically.

Initially, I want a simple, functional MVP that is usable in websites.
