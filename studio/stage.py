"""Prepare the allowlisted backend and a portable CPython for Electron."""
import argparse
import hashlib
import io
import os
from pathlib import Path
import shutil
import sys
import urllib.request
import zipfile

root = Path(__file__).resolve().parent.parent
target = root / "studio/stage"
parser = argparse.ArgumentParser()
parser.add_argument("--python", type=Path, help="Relocatable macOS arm64 CPython root")
args = parser.parse_args()
if target.exists():
    shutil.rmtree(target)
target.mkdir()
for name in ("knowledge_cli", "vault_chat", "artifacts", "codex_source", "contacts", "desktop_platform", "file_exports",
             "history_source", "library", "local_setup", "mcp_archive", "relationships", "server", "sources"):
    shutil.copyfile(root / (name + ".py"), target / (name + ".py"))
shutil.copyfile(root / "studio/worker.py", target / "worker.py")
for folder in ("web", "examples/jobs"):
    shutil.copytree(root / folder, target / folder, ignore=shutil.ignore_patterns(".*", "__pycache__"))
shutil.copyfile(root / "LICENSE", target / "LICENSE")
if args.python:
    source = args.python.resolve()
    dest = target / "python"
    (dest / "bin").mkdir(parents=True)
    shutil.copy2(source / "bin/python3.13", dest / "bin/python3")
    (dest / "lib").mkdir()
    shutil.copy2(source / "lib/libpython3.13.dylib", dest / "lib/libpython3.13.dylib")
    shutil.copytree(source / "lib/python3.13", dest / "lib/python3.13",
                    ignore=shutil.ignore_patterns("site-packages","__pycache__","*.pyc","test","tests","idlelib","tkinter","ensurepip","_tkinter*"))
    (dest / "lib/python3.13/site-packages").mkdir()
    for license in source.rglob("LICENSE*"):
        if license.is_file() and "site-packages" not in license.parts:
            loc = dest / "notices" / license.relative_to(source)
            loc.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(license,loc)
else:
    sys.path.insert(0,str(root / "script"))
    from package_windows import URL, SHA256
    data = urllib.request.urlopen(URL,timeout=120).read()
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise ValueError("Invalid embedded runtime checksum")
    dest = target / "python"
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        z.extractall(dest)
    with next(dest.glob("*._pth")).open("ab") as f:
        f.write(b"\r\n..\r\n")
