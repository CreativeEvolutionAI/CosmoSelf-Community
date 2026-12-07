# CosmoSelf · Your personal knowledge universe

A local desktop workspace for notes, people, meetings and files. Follow a connection back to the original record, then ask a model running on your own computer to help you read it.

**[Download for Mac · Apple Silicon](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-Mac-Apple-Silicon.dmg)　·　[Download for Windows · x64](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-Windows-x64-Setup.exe)**

| Your computer | First launch |
| --- | --- |
| Mac · Apple Silicon, macOS 14+ | Open the DMG, drag **CosmoSelf** to Applications and double-click it. Python is bundled. |
| Windows · Intel or AMD x64 | Double-click **CosmoSelf-Windows-x64-Setup.exe**. Open CosmoSelf from Start or your desktop after installation. |

The app opens the Steve Jobs archive on first launch. Choose **Roles & libraries**, enter your name and role, and create a personal library or select an existing Markdown / Obsidian folder. Use **New record** to write your first note. Your last workspace reopens the next time you launch.

Local models and CLIs are optional. Open **Roles & libraries → Components & CLIs** to connect an existing executable, download missing components, inspect progress or retry. [Desktop guide](docs/desktop.md)

[All 11 feature demos](showcase/en/README.md) · [Release notes](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest) · [简体中文](README.zh-CN.md)

### Talk to a role’s library

Open **Knowledge chat** to start or resume a conversation. Orbit finds relevant notes and people cards in the active role and links back to its evidence. From a document or a star map, open the **Orbit** sidebar to ask about the current page. Expand into full chat to continue the same conversation.

**Models & agents** supports offline passage search, Ollama, LM Studio and bring-your-own-key DeepSeek or OpenAI cloud models. Each cloud request asks for confirmation. Copy a read-only MCP configuration or CLI command scoped to the role. The animated first-run guide offers the Jobs sample or a clean personal role.

### Inside the Steve Jobs archive

**Follow a question from a memory to a source, a collaborator and a product.** Why did type matter on the original Macintosh? At Stanford, Jobs recalled studying calligraphy. The Computer History Museum names Susan Kare as the designer of Mac icons and fonts. Open both records in CosmoSelf and follow the links: two perspectives on one machine, each with its own author.

[![Explore clusters of public records on an interactive star map](showcase/en/03-knowledge/preview.png)](showcase/en/03-knowledge/walkthrough.gif)

### Explore the archive

| Open a world | What you can do |
| --- | --- |
| **My Universe** | Zoom from a cluster to a single design question. Follow a link directly to the Markdown note and its source. |
| **People Universe** | Open Susan Kare’s profile, the 1984 Macintosh event and documented professional relationships. Switch between role and organization. |
| **Timeline** | Read 26 dated entries spanning 1955–2011. Move between Apple, NeXT and Pixar, compare adjacent events or follow a collaborator across decades. |
| **Research studio** | Compare recollections with product announcements. Try a clearly labeled fictional seminar, browse a sample transcript and inspect its exportable sections. |
| **Local Library and Files** | Search, edit, favorite and restore Markdown. Filter deliverables to PDF or Word and locate the original. |

[![Selected milestones across Apple, Pixar and NeXT](showcase/timeline.png)](docs/sources.md)

#### From a star to its source

![Selecting a cluster and opening a design note](showcase/en/03-knowledge/walkthrough.gif)

#### From a name to a collaboration

![Opening the original Macintosh designer’s profile](showcase/en/04-people/walkthrough.gif)

#### From a note to a local answer

![Asking a local model who designed the Macintosh icons and fonts](showcase/en/10-local-ai/walkthrough.gif)

### Connect a local model or research agent

Open **Channels & sync → Local models & agent channels**. Choose a provider, detect the available models and select one.

| Channel | Processing path |
| --- | --- |
| **Ollama** | Run a local model with installed weights. CosmoSelf detects the loopback service on port 11434. Open a note and select **Ask a local model**. |
| **LM Studio** | Load an instruction-tuned model and start the local server in Developer. CosmoSelf discovers models through the OpenAI-compatible API on port 1234 by default. |
| **DeepSeek Harness** | Select a detected local model, generate a launch command, and run it with the installed `dsh` CLI. The patch connects the inference provider and the read-only MCP tools for search, reading and related notes. |

![Inspecting local model channels and generating the Harness configuration](showcase/en/11-runtimes/walkthrough.gif)

Model weights and external runtimes are separate downloads. Once weights are installed, note Q&A uses the local service. Harness can have other tools configured independently. [Runtime setup](docs/local-models.md)

### Run from source

With Python 3.11+, run `python3 quickstart.py --demo --demo-language en` and open <http://127.0.0.1:8770>. Chinese uses `--demo-language zh` and port 8771. For your own notes, run `python3 quickstart.py --vault "/path/to/vault"`.

The two demo languages have separate editable copies. Live account sync stays off in both. The historic notes cite public material; the research questions, deliverables and simulated seminar are editorial examples. CosmoSelf is an independent project. [Historical sources](docs/sources.md) · [Reuse and attribution](LICENSE)
