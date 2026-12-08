# Local models and agents · 本地模型与 Agent

## Ask the active library

1. In **Roles & libraries → Components & CLIs**, connect Ollama or LM Studio. If needed, download the vendor installer, open it and start the service. For Ollama, install a model such as Qwen 2.5 1.5B. In LM Studio, load a model and enable its local server.
2. Open **Models & agents**, choose **Local model**, select a detected model and save. Ollama uses loopback port 11434; LM Studio defaults to port 1234. The component panel can change the LM Studio port.
3. Open **Knowledge chat** or select a note and open **Orbit**. Ask about a person, decision or document. Click a reference beneath the answer to inspect the passage yourself. Use the sidebar’s **Full conversation** button to continue in the same thread.
4. **Offline passage search** works without weights. For optional DeepSeek or OpenAI cloud inference, supply your own key and model ID. Review and confirm each request before sending excerpts off the computer.

Choose **MCP JSON** or **CLI** in **Models & agents** to give another app read-only access to the current role. For DeepSeek Harness, open **Channels & sync → Local models & agent channels** and select a local model. The desktop app can launch an installed Harness using the generated configuration. Other tools separately enabled in Harness retain their own permissions.

[Watch local Q&A](../showcase/en/README.md#tour-10-local-ai) · [See the model and MCP settings](../showcase/en/README.md#tour-11-runtimes)

## 使用本地模型与知识库对话

1. 在「角色与知识库 → 组件与 CLI」连接 Ollama 或 LM Studio。需要时可下载厂商安装程序，打开后启动服务。Ollama 可下载 Qwen 2.5 1.5B；LM Studio 需要加载模型并打开本地服务器。
2. 在「模型与 Agent 配置」选择本地模型，选中已检测到的模型并保存。Ollama 使用本机 11434 端口，LM Studio 默认使用 1234，可在组件页调整。
3. 打开「知识库对话」，或在笔记旁打开「星伴」。点回答下方的引用核对原文，再从「完整对话」继续追问。
4. 刚安装时即可离线检索原文。若选用 DeepSeek 或 OpenAI 云端模型，需要自己的密钥和模型 ID，每次发送前均会确认。

在模型页选择「MCP JSON」或「CLI」可连接其他工具，只读查询当前角色的资料。在「渠道与同步 → 本地模型与 Agent 渠道」可为 DeepSeek Harness 选择模型并从桌面端启动。Harness 自行启用的其他工具按各自权限运行。

[本机问答实录](../showcase/zh-CN/README.md#tour-10-local-ai) · [模型与 MCP 配置实录](../showcase/zh-CN/README.md#tour-11-runtimes)
