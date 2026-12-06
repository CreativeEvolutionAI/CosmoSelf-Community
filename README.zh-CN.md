# CosmoSelf · 我为宇宙

一款在电脑上运行的个人知识管理 App。把笔记、人物、会议和文件放进同一个工作区，从一条线索点回原文，也可以让本地模型帮你阅读。

**[下载 Mac 桌面版（Apple 芯片）](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-macOS-arm64.zip)　·　[下载 Windows 桌面版（x64，含 AMD）](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-Windows-x64.zip)**

| 你的电脑 | 下载后怎么打开 |
| --- | --- |
| Mac · Apple 芯片，macOS 14 或更高 | 解压，准备 Python 3.11+。首次体验可双击 `macos/中文分身演示.command`，在本机浏览器看乔布斯示例。使用自己的知识库时，按 [Mac 原生 App 安装说明](macos/README.md) 启动包内的「我为宇宙.app」。 |
| Windows · Intel 或 AMD 64 位 | 完整解压，双击 `中文分身演示.cmd`。已内置 Python，优先在 Edge 独立窗口打开。体验后可双击 `Open My Vault.cmd` 选择自己的笔记目录。 |

[完整更新介绍](docs/updates-1.13.zh-CN.md) · [11 段中文功能导览](showcase/zh-CN/README.md) · [English](README.md)

### 先逛逛乔布斯的公开档案

一堂书法课怎样进入了 Macintosh 的故事？乔布斯在斯坦福回忆了旁听书法的经历，计算机历史博物馆则记录了设计图标和字体的苏珊·凯尔。在这里，可以从个人回忆走向团队署名，再回到产品本身。

[![我的宇宙：乔布斯的公开资料星图](showcase/zh-CN/03-knowledge/preview.png)](showcase/zh-CN/03-knowledge/walkthrough.gif)

**从三处进入。**「本地知识库 → 时间线」收录 1955–2011 年间的 26 个生平和产品条目。「人脉宇宙」可查看沃兹尼亚克、凯尔、艾夫、卡特穆尔和库克等人的公开角色与职业关系。「研究练习」则用标明“模拟”的课堂记录，练习区分亲历者的回忆、史料和自己的解释。

![进入 Macintosh 团队，查看设计师和来源笔记](showcase/zh-CN/04-people/walkthrough.gif)

**连接本机模型。** 在「渠道与同步 → 本地模型与 Agent 渠道」，可检测 Ollama 或 LM Studio、选择模型，再打开一篇笔记提问。DeepSeek Harness 入口可生成使用本机推理服务和只读知识库工具的启动命令。[模型连接说明](docs/local-models.md)

![打开本地模型和 DeepSeek Harness 配置](showcase/zh-CN/11-runtimes/walkthrough.gif)

公开版分别保存中英文示例，默认关闭真实账户同步。[史料索引](docs/sources.md)
