# CosmoSelf｜我为宇宙 · 桌面公开版 v1.13.0

[下载 Mac 版（Apple 芯片）](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-macOS-arm64.zip) · [下载 Windows 版（Intel / AMD x64）](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-Windows-x64.zip)

打开 CosmoSelf，不妨从一个问题开始：早期 Macintosh 的图标和字体，是谁设计的？在「我的宇宙」里点开书法笔记，你会读到乔布斯对学习书法的回忆。切到「人脉宇宙」打开苏珊·凯尔的人物卡，你会找到计算机历史博物馆对她设计贡献的记录。这是我为宇宙想让人获得的体验：记起一个故事，也能查清是谁做了什么。[查看史料](sources.md)

### 这次带来了什么

**一份可探索的双语公开档案。** 中文和英文各有一套可独立编辑的示例。每套包含 1955–2011 年间的 26 个时间线条目、15 位人物、6 个组织，以及人脉图中的 7 个事件和 21 条职业关系。可以从 Macintosh 团队转到 NeXT、皮克斯和苹果，沿着同一个人的经历看不同时期的合作。史料标明出处，研究问题和模拟研讨另有标识。公开演示采用公开资料和教学示例，真实账号同步默认关闭。

**两张可以走进去的星图。** 「我的宇宙」按主题组织笔记，放大星群就能打开具体节点、查看关联并跳回原文。「人脉宇宙」支持从角色或组织切入，点击人物后能查看其贡献、关联事件和来源笔记。[知识星图演示](../showcase/zh-CN/03-knowledge/walkthrough.gif) · [人物星图演示](../showcase/zh-CN/04-people/walkthrough.gif)

**研究过程中产生的材料也有去处。** 在全部记录里查线索，在本地知识库里编辑 Markdown；在会议对应页对照模拟研讨的逐字稿和待办，再到产出物按 PDF 或 Word 筛选、定位原文件。值得再看的笔记可以收藏，误移走的草稿可从回收站恢复。渠道与同步页还能查看导入回执。[全部 11 项中文操作](../showcase/zh-CN/README.md)

**接上自己的模型，让笔记参与下一次研究。** 在「渠道与同步 → 本地模型与 Agent 渠道」检测 Ollama 或 LM Studio，选定模型后打开笔记即可提问。阅读器会向选定的本机服务发送当前笔记最多 6,000 个字符。想跨笔记查证，可用 DeepSeek Harness 入口生成启动命令，借助只读 MCP 搜索、读取笔记、查询关联。需要预装相应运行环境和模型权重；基础浏览无需配置模型。[本地模型配置](local-models.md)

**先下载桌面包，再选择示例或个人知识库。** Windows x64 包自带 Python，完整解压后双击「中文分身演示.cmd」即可体验，有 Edge 时会打开独立窗口；「Open My Vault.cmd」可选择自己的笔记目录。Apple 芯片 Mac 需要 macOS 14+ 和 Python 3.11+，包内提供原生 App；双击中文演示脚本会在本机浏览器打开示例。原生 App 接入个人库的步骤见安装指南。Mac 包采用临时签名，尚未经 Apple 公证。[Mac 安装指南](../macos/README.md)

如需离线展示，可单独下载中英文导览包，解压后打开 index.html。两种语言各有 11 段操作 GIF 及对应截图，涵盖记录、知识库、两张星图、会议、文件、收藏、同步、回收站、笔记问答和模型接入。[下载离线导览](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-Steve-Jobs-Tours.zip)
