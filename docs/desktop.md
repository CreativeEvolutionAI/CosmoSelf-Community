# Getting started · 首次使用

**[Watch the first five clicks](../showcase/en/README.md#tour-00-start) · [观看五步点击导览](../showcase/zh-CN/README.md#tour-00-start)**

After installation, choose the example or create your own role. Click each illuminated navigation item to open the real page. Use Back, skip with Esc, or replay from **Product tour** in the sidebar.

安装后选择浏览示例或新建角色。点击高亮入口即可进入对应页面，也可以上一步、跳过或按 Esc 退出。在侧栏点「产品导览」随时重看。


[Mac · Apple Silicon DMG](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-Mac-Apple-Silicon.dmg) · [Windows x64 installer](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-Windows-x64-Setup.exe)

### 从示例到自己的第一篇笔记

1. **安装。** Apple 芯片 Mac（macOS 14+）打开 DMG，把 CosmoSelf 拖到「应用程序」。Windows x64 双击 EXE，安装后从开始菜单打开。两个版本都内置 Python。Mac 构建采用临时签名，尚未获 Apple 公证。Windows 安装程序尚无 Authenticode 发布者签名。系统或组织策略可能提示确认，或限制运行。
2. **初次体验。** App 窗口直接打开乔布斯示例。中文系统默认中文，其他系统默认英文。点左上角「角色与知识库」可随时在两套公开档案间切换。
3. **创建自己的角色。** 输入名字、身份、关注的问题或偏好，选择新建空白知识库，或通过文件夹选择器接入现有的 Markdown / Obsidian 目录。新库会有一篇可编辑的角色介绍；已有目录沿用原文档。新角色拥有独立的人物卡和人脉空间。可以建立多个角色库。
4. **写下第一篇文档。** 点「新建记录」，填写标题和正文并保存。点「角色与知识库 → 在文件夹中查看当前知识库」能在系统文件管理器中找到 Markdown。退出再打开会回到上次选中的角色。个人笔记和乔布斯示例分别保存。
5. **连接工具。** 「角色与知识库 → 组件与 CLI」会列出检测到的 CLI 路径，也可以用「连接已有 CLI」选择可执行文件。Codex、飞书、腾讯会议和 DeepSeek Harness 可以从 App 下载并配置，缺少的 Node 运行环境会装到本应用的组件目录。账号登录和选择同步范围在个人工作区的「使用引导」中完成。
6. **运行本地模型。** 在组件页下载 Ollama 或 LM Studio，点「打开官方安装包」完成厂商安装并启动服务。Ollama 启动后可以继续下载 Qwen 2.5 1.5B；LM Studio 中加载模型并开启本地服务器，在组件页可设置其本机端口。在「模型与 Agent 配置」选择并保存模型，即可在「知识库对话」或笔记旁的「星伴」提问。DeepSeek Harness 可生成工作区的只读 MCP 配置，从 App 启动本地 Harness。
7. **查看进度。** 文件下载显示已传输字节和已知总量。安装阶段显示当前步骤；失败后可以重试。联网仅在下载组件、使用外部服务等操作时需要。阅读示例、管理角色、写文档均可离线进行。

### From the example to your own library

1. On Apple Silicon macOS 14+, open the DMG and drag CosmoSelf to Applications. On Windows x64, double-click the EXE installer and open the app from Start. Both include Python. The Mac build is ad hoc signed and has not been notarized by Apple. The Windows installer has no Authenticode publisher signature. Device policies may prompt or block launch.
2. The Steve Jobs archive opens inside the desktop window. Use **Roles & libraries** in the sidebar to choose the English or Chinese example.
3. Enter your name and a role description. Create a new library or select an existing Markdown / Obsidian directory. Each role has its own profile and people library. Use **New record** to write a Markdown document. Reopening the app restores the last workspace.
4. **Components & CLIs** detects installed command-line tools. Link one from disk or install Codex, Feishu/Lark, Tencent Meeting or DeepSeek Harness from the app. The installer can download a private Node runtime. Progress, installation stages and retries appear in the component list. Sign in to an external provider from the personal workspace's setup guide.
5. Download an Ollama or LM Studio installer, open it and start the vendor's service. For Ollama, the app can also pull Qwen 2.5 1.5B. For LM Studio, load a model and configure its local port. Select the model in **Models & agents** and open **Knowledge chat** or **Orbit**. The Harness channel can launch the workspace’s read-only MCP connection.

[English product tour](../showcase/en/README.md) · [中文功能导览](../showcase/zh-CN/README.md)

### 星伴 Orbit

**开始与切换角色。** 首次引导可以直接创建角色，也可以先看乔布斯示例。每个角色都有自己的文件夹、知识库、人脉和聊天记录；在左上角可切回示例。新建角色会从一篇自己的角色说明开始。

**两种对话入口。** 「知识库对话」可以新建、查阅历史会话、持续追问或点开来源。「星伴」侧边栏会带入当前笔记、选中的人物或星图节点；移除上下文标签即可只问知识库。点「完整对话」可接着刚才的话题。

**选择模型和连接方式。** 在「模型与 Agent 配置」为当前角色选择离线原文检索、本机模型或云端服务。离线原文检索可在安装后直接体验；本机模型需要启动 Ollama 或 LM Studio。云端需要自己的 API Key 和可用模型，桌面 App 用系统加密保存密钥。云端确认覆盖本次问题、角色说明、最多三轮历史和最多五段命中的原文。可以复制当前角色的 MCP JSON 或 CLI 命令给其他研究工具。

**Orbit in English.** Choose **Knowledge chat** for persistent conversations or open **Orbit** beside a note, person or star map. Click a source to inspect the original. Pick **Models & agents** to change this role’s provider or copy a CLI / MCP connection. Offline search is available immediately. Local inference needs a running model. Cloud processing requires your provider key and confirmation for each request.
