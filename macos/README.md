# CosmoSelf for Apple Silicon

Keep the extracted directory in a stable user-owned location and use Python 3.11+. Double-click **macos/Start Demo.command** for the English Steve Jobs archive, or **macos/中文分身演示.command** for the Chinese example. The bundle at the root is the prebuilt native window for macOS 14+ on Apple Silicon, signed locally (ad hoc). Copy it to your user Applications directory; from the extracted folder run:

```sh
python3 quickstart.py --vault "/absolute/path/to/your/vault" --install
open "$HOME/Applications/我为宇宙.app"
```

If your Mac requires a notarized app, the browser workspace runs the same local service and graphs. To build the native window for your own Mac, use the instructions in the main README.
