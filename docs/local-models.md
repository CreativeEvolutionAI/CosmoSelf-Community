# Local processing · 本地推理

Start in **Channels & sync → Local models & agent channels**. Use either runtime for single-note Q&A. A second step connects the same workspace to DeepSeek Harness for multi-note research.

| Provider | Prepare | Verify |
| --- | --- | --- |
| Ollama | Install Ollama and run `ollama pull qwen2.5:1.5b`. Start its server if needed with `ollama serve`. | Detect the model on port 11434. Select it, open **The Jobs research assistant** and ask who designed the Mac icons and fonts. |
| LM Studio | Download an instruction model in LM Studio. Load it, open Developer and start the local server. | The default base is `http://127.0.0.1:1234/v1`. Select the entry marked **Local API**. A custom loopback port can be supplied with `COSMOSELF_MODEL_PORT` before starting CosmoSelf. For an authenticated server, set `COSMOSELF_MODEL_TOKEN` locally. |
| DeepSeek Harness | Install the official `dsh` CLI and make it available to the terminal. Start your local model service. | Under **DeepSeek Harness** select the local model, generate the command and run it in a terminal (PowerShell on Windows). Ask the assistant to search for Macintosh, read one note and return its source. Inspect the tool calls and the returned note path. |

The note reader sends at most 6,000 characters of the selected note to the chosen loopback service. The Harness patch configures a local model and read-only MCP tools. Install packages and weights before working offline. Review any additional tools already enabled in your Harness profile.

中文使用顺序：先在 Ollama 或 LM Studio 加载模型，再在「渠道与同步」检测服务。单篇问答从笔记阅读器进入；跨笔记检索从 DeepSeek Harness 入口生成命令。示例问题：“请找到 Macintosh 的来源笔记，区分乔布斯的回忆与苏珊·凯尔的设计贡献。”验证时查看工具实际读取的笔记与出处。

[Ollama](https://docs.ollama.com/quickstart) · [LM Studio](https://lmstudio.ai/docs/developer/openai-compat) · [DeepSeek Harness MCP](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/mcp/mcp-client)
