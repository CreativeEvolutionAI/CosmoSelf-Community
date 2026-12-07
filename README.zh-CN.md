# CosmoSelf · 我为宇宙

一款在电脑上运行的个人知识管理 App。把笔记、人物、会议和文件放进同一个工作区，从一条线索点回原文，也可以让本地模型帮你阅读。

**[下载 Mac 桌面版（Apple 芯片）](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-Mac-Apple-Silicon.dmg)　·　[下载 Windows 桌面版（x64，含 AMD）](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-Windows-x64-Setup.exe)**

| 你的电脑 | 第一次打开 |
| --- | --- |
| Mac · Apple 芯片，macOS 14+ | 打开 DMG，把 **CosmoSelf** 拖进「应用程序」，双击打开。Python 随 App 提供。 |
| Windows · Intel 或 AMD x64 | 双击 **CosmoSelf-Windows-x64-Setup.exe**。安装完成后从开始菜单或桌面打开 CosmoSelf。 |

第一次进入 App 会打开乔布斯公开档案。点左上角「角色与知识库」，输入自己的名字和角色介绍，新建知识库或选择已有 Markdown / Obsidian 文件夹。点「新建记录」写下第一篇笔记。下次打开会回到你上次使用的角色。

本地模型和 CLI 都是可选组件。可在「角色与知识库 → 组件与 CLI」里连接现有工具、下载缺少的组件、查看传输进度并重试。详见[桌面版使用指南](docs/desktop.md)。

[完整更新介绍](docs/desktop.md) · [11 段中文功能导览](showcase/zh-CN/README.md) · [English](README.md)

### 与角色的知识库对话

打开 **知识库对话** 新建或继续一段对话。星伴 Orbit 会找出当前角色的笔记、人物或事件卡，把原文入口放在回答下方。想留在当前笔记或星图里，可以点右下角的 **星伴**，在侧边栏围绕这页追问，再展开为完整对话。

**模型与 Agent 配置** 支持离线原文检索、Ollama、LM Studio，以及自带密钥的 DeepSeek / OpenAI 云端模型。每次发送到云端前都需确认。本页还可复制角色专属的 CLI 命令或只读 MCP 配置。首次打开，可在动画引导中选择体验乔布斯示例，或直接开始自己的角色。

### 先逛逛乔布斯的公开档案

一堂书法课怎样进入了 Macintosh 的故事？乔布斯在斯坦福回忆了旁听书法的经历，计算机历史博物馆则记录了设计图标和字体的苏珊·凯尔。在这里，可以从个人回忆走向团队署名，再回到产品本身。

[![我的宇宙：乔布斯的公开资料星图](showcase/zh-CN/03-knowledge/preview.png)](showcase/zh-CN/03-knowledge/walkthrough.gif)

**从三处进入。**「本地知识库 → 时间线」收录 1955–2011 年间的 26 个生平和产品条目。「人脉宇宙」可查看沃兹尼亚克、凯尔、艾夫、卡特穆尔和库克等人的公开角色与职业关系。「研究练习」则用标明“模拟”的课堂记录，练习区分亲历者的回忆、史料和自己的解释。

![进入 Macintosh 团队，查看设计师和来源笔记](showcase/zh-CN/04-people/walkthrough.gif)

**连接本机模型。** 在「渠道与同步 → 本地模型与 Agent 渠道」，可检测 Ollama 或 LM Studio、选择模型，再打开一篇笔记提问。DeepSeek Harness 入口可生成使用本机推理服务和只读知识库工具的启动命令。[模型连接说明](docs/local-models.md)

![打开本地模型和 DeepSeek Harness 配置](showcase/zh-CN/11-runtimes/walkthrough.gif)

公开版分别保存中英文示例，默认关闭真实账户同步。[史料索引](docs/sources.md)
