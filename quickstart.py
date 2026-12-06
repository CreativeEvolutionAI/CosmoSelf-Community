"""Start a personal workspace or an isolated, bilingual personal research twin demonstration."""
import argparse
import desktop_platform
import hashlib
import os
from pathlib import Path
import shutil
import sys
import tempfile


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    group = cli.add_mutually_exclusive_group(required=True)
    group.add_argument("--demo", action="store_true")
    group.add_argument("--vault", type=Path, metavar="DIRECTORY")
    cli.add_argument("--demo-language", choices=("zh", "en"), help="Language of the example notes and interface")
    cli.add_argument("--port", type=int)
    cli.add_argument("--install", action="store_true", help="Register the personal workspace with macOS launchd")
    args = cli.parse_args()
    root = Path(__file__).resolve().parent
    base = desktop_platform.state_home()
    if args.demo:
        if args.install:
            cli.error("Use --vault to install a personal workspace.")
        language = args.demo_language or "en"
        state = base / "Steve Jobs Public Archive" / language
        if not state.exists():
            state.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=state.parent) as temporary:
                staged = Path(temporary) / "workspace"
                shutil.copytree(root / "examples/jobs" / language, staged)
                try:
                    staged.rename(state)
                except OSError:
                    if not state.is_dir():
                        raise
        vault = state / "Vault"
        os.environ.update(COSMOS_DEMO="1", COSMOS_DEMO_LANGUAGE=language)
        os.environ["KNOWLEDGE_CONTACTS"] = str(state / "Connections")
    else:
        if args.demo_language:
            cli.error("--demo-language requires --demo")
        vault = args.vault.expanduser().resolve()
        if not vault.is_dir():
            cli.error("Choose an existing Markdown vault directory.")
        standard = (Path.home() / "Documents/Obsidian/Knowledge Base").resolve()
        key = hashlib.sha256(os.fsencode(vault)).hexdigest()[:20]
        state = base if vault == standard else base / "Workspaces" / key
    port = args.port or ({"en": 8770, "zh": 8771}[language] if args.demo else 8769)
    if not 1 <= port <= 65535 or (args.install and port != 8769):
        cli.error("Choose a valid port. The native app uses 8769.")
    os.environ.update(KNOWLEDGE_STATE=str(state), KNOWLEDGE_VAULT=str(vault), KNOWLEDGE_PORT=str(port))
    if args.install and os.name == "nt":
        cli.error("Use windows/Start-CosmoSelf.ps1 -Vault PATH -AtLogin on Windows.")
    target = root / ("install.py" if args.install else "server.py")
    print(f"CosmoSelf · http://127.0.0.1:{port}/", flush=True)
    import runpy
    sys.argv = [str(target)]
    runpy.run_path(str(target), run_name="__main__")


if __name__ == "__main__":
    main()
