# AskOrbit 隐私政策 / Privacy Policy

[English](#english)

本政策适用于 AskOrbit Chrome 扩展 0.19.1。AskOrbit 帮助你在多个 AI 网站上提问、比较回答、发起讨论和生成总结。扩展直接使用浏览器中的网站会话。开发者没有用于接收或保存对话的服务器。

## 谁会收到问题和回答

- **普通提问**。你点击发送后，勾选的网站会收到本轮问题。扩展在浏览器中读取当前对话的提问、回答和生成状态，用于并排展示和继续追问。
- **手动或自动总结**。点击总结或启用自动总结后，指定的总结网站会收到总结提示词、原问题、来源网站名称和本轮回答，包括你补录的内容。总结网站可以是本轮提问对象之外的网站。
- **讨论模式**。你确认发起讨论后，各参与网站先独立回答，再分别收到原问题以及其他参与网站的名称和回答。最后，指定的总结网站会收到总结提示词、原问题、来源网站名称和修订后的回答。

内置网站包括 DeepSeek、豆包、Kimi、千问、腾讯元宝、Gemini、Grok、Claude、秘塔 AI 搜索、智谱清言、文心和 ChatGPT。你也可以添加其他 HTTPS 网站。请在发送前核对参与网站和总结网站。

打开面板或连接标签页时，浏览器会直接访问对应网站。即使没有发送问题，网站也可能收到 IP 地址、浏览器信息，并识别已有登录会话。各网站按自己的隐私政策处理和保存会话。AskOrbit 不要求你向扩展提供网站密码或 API 密钥。

## 浏览器中的数据与控制

- **网站访问和标签页**。扩展默认有权访问 DeepSeek 和豆包，其他网站按需申请授权。扩展使用页面内容定位输入框、发送问题并读取回答。连接已有对话时，它在本机筛选匹配的聊天标签页，使用标签页 ID、标题和网址来识别会话。扩展在浏览器会话期间暂存辅助标签页的标识和网站来源，用于管理这些标签页。你可以在 Chrome 的扩展程序详情中管理网站访问权限。
- **对话和剪贴板**。工作台在内存中保留当前提问、回答和补录内容，刷新或关闭工作台会清除这份副本。点击复制时，所选内容会写入系统剪贴板。关闭工作台或卸载扩展不会删除 AI 网站上的记录或剪贴板内容。请分别通过对应网站和设备管理这些数据。
- **本机偏好**。扩展将网站组合、自定义网址、选择器、模板、布局、快捷键和等待时间等设置保存在当前浏览器的扩展本地存储中。你可以在设置中修改这些内容。卸载扩展会清除这些本地设置。

## 使用限制与联系

AskOrbit 对通过 Chrome API 获取的数据的使用和传输遵守 Chrome 应用商店的[有限使用要求](https://developer.chrome.com/docs/webstore/program-policies/limited-use)。开发者不出售用户数据，不将其用于广告、信用评估、贷款或与上述功能无关的用途。扩展不包含第三方分析或广告追踪工具。

如有隐私问题，请通过 [GitHub Issues](https://github.com/jin-lin0/AICompare/issues) 联系维护者。该页面公开可见，请勿提交私人对话、账号凭据或其他敏感信息。

## English

This policy applies to version 0.19.1 of the AskOrbit Chrome extension. AskOrbit helps you ask questions, compare answers, request peer reviews and summarize replies across AI websites. It works directly with website sessions in your browser. The developer runs no server that receives or stores your conversations.

### Who receives your questions and answers

- **Ordinary prompts.** When you send a prompt, the sites selected for that turn receive it. AskOrbit reads questions, replies and generation status from the current conversation in your browser to display answers side by side and support follow-up questions.
- **Manual and automatic summaries.** When you request a summary or enable automatic summaries, the selected summary site receives the summary instructions, original question, source site names and answers for that round, including answers you entered manually. The summary site can be different from the sites you originally asked.
- **Discussions.** After you confirm a discussion, each participating site first answers independently. Each then receives the original question and the names and answers of the other participants. The selected summary site receives the summary instructions, original question, source site names and revised answers.

Built-in sites include DeepSeek, Doubao, Kimi, Qianwen, Tencent Yuanbao, Gemini, Grok, Claude, Metaso, Zhipu Qingyan, Wenxin and ChatGPT. You can also add custom HTTPS sites. Check the participants and summary destination before sending.

Your browser connects directly to each website when you open a panel or connect a tab. Even before you send a prompt, a site may receive your IP address and browser information and recognize an existing sign-in session. Each site processes and retains conversations under its own privacy policy. AskOrbit does not ask you to provide website passwords or API keys to the extension.

### Data in your browser and your controls

- **Site access and tabs.** AskOrbit has access to DeepSeek and Doubao by default and requests access to additional sites as needed. It uses page content to locate the input, send prompts and read replies. When connecting to an existing chat, it filters matching tabs locally and uses tab IDs, titles and URLs to identify conversations. It temporarily stores helper tab identifiers and site origins during the browser session to manage those tabs. You can manage site access in Chrome's extension details.
- **Conversations and clipboard.** The workspace keeps current prompts, replies and manual entries in memory. Reloading or closing the workspace clears this copy. Clicking Copy writes the selected content to your system clipboard. Closing the workspace or uninstalling AskOrbit does not erase website histories or clipboard contents. Manage those records through the relevant website and device.
- **Local preferences.** The extension stores site groups, custom URLs, selectors, templates, layouts, shortcuts and timeout settings in local extension storage in your browser. You can edit them in settings. Uninstalling the extension clears these preferences.

### Limited use and contact

AskOrbit's use and transfer of data obtained through Chrome APIs comply with the Chrome Web Store's [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use). The developer does not sell user data or use it for advertising, credit decisions, lending or purposes unrelated to the features described here. The extension includes no third-party analytics or advertising trackers.

Contact the maintainer through [GitHub Issues](https://github.com/jin-lin0/AICompare/issues) with privacy questions. Issues are public. Please leave out private conversations, account credentials and other sensitive information.
