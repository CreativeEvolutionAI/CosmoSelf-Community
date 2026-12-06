# CosmoSelf for Mac · Mac 桌面版

[Download the Mac ZIP · 下载 Mac 桌面包](https://github.com/CreativeEvolutionAI/CosmoSelf-Community/releases/latest/download/CosmoSelf-macOS-arm64.zip)

Apple Silicon (M series), macOS 14 or later, and Python 3.11 or later. The native app has an ad hoc signature and is not notarized by Apple.

### 中文

1. 完整解压 ZIP，把整个目录放在准备长期保留的位置。安装 Python 3.11 或更高版本。
2. **体验示例**：双击目录里的 `macos/中文分身演示.command`。它会启动本机服务，在浏览器打开中文乔布斯档案。英文示例使用 `macos/Start Demo.command`。
3. **把原生 App 用于自己的笔记**：将包内的「我为宇宙.app」复制到个人主目录下的「应用程序」（`~/Applications`）。在解压目录打开终端，运行下方两条命令，先把第一条命令中引号里的路径替换为自己的 Markdown 或 Obsidian 知识库目录。第一条命令注册后台服务和登录启动项，第二条打开 App。

```sh
python3 quickstart.py --vault "/absolute/path/to/your/vault" --install
open "$HOME/Applications/我为宇宙.app"
```

如果设备策略只允许经过 Apple 公证的 App，可从终端在解压目录运行 `python3 quickstart.py --demo --demo-language zh`，在浏览器访问 <http://127.0.0.1:8771>。

### English

1. Extract the entire ZIP to a location you plan to keep. Install Python 3.11 or later.
2. **Try the sample** by opening `macos/Start Demo.command`. It starts the local service and opens the English Steve Jobs archive in your browser. The Chinese sample uses `macos/中文分身演示.command`.
3. **Use the native app with your own notes.** Copy the bundled app to your user Applications folder (`~/Applications`). In a terminal opened in the extracted directory, run the two commands above. Replace the quoted vault path with your Markdown or Obsidian folder. The first command registers the local service and login launch. The second opens the native app.

If your device policy requires a notarized app, run `python3 quickstart.py --demo --demo-language en` in the extracted directory and open <http://127.0.0.1:8770>.
