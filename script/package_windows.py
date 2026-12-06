"""Package the portable Windows x64 release from the tracked desktop source."""
import argparse
import hashlib
import io
import re
from pathlib import Path
import subprocess
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
URL = "https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip"
SHA256 = "76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0"


def packaged_readme(text):
    project = "https://github.com/CreativeEvolutionAI/CosmoSelf-Community"
    raw = "https://raw.githubusercontent.com/CreativeEvolutionAI/CosmoSelf-Community/main/"
    def link(match):
        path = match.group(1)
        return "(" + (project + "/blob/main/" if path.endswith(".md") else raw) + path + ")"
    return re.sub(r"\((showcase/[^)]+)\)", link, text)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("--runtime", type=Path)
    args = parser.parse_args()
    runtime = args.runtime.read_bytes() if args.runtime else urllib.request.urlopen(URL, timeout=120).read()
    if hashlib.sha256(runtime).hexdigest() != SHA256:
        raise ValueError("Embedded Python checksum mismatch")
    files = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(args.output, "w", zipfile.ZIP_DEFLATED) as out:
        for file in filter(None, files):
            if file == "LICENSE" or file.startswith(("web/", "examples/", "windows/", "docs/")) or ("/" not in file and
                    (file.endswith((".cmd", ".md")) or file.endswith(".py") and not file.startswith(("test_", "install.")))):
                if file in ("README.md", "README.zh-CN.md"):
                    out.writestr(file, packaged_readme((ROOT / file).read_text(encoding="utf-8")))
                else:
                    out.write(ROOT / file, file)
        with zipfile.ZipFile(io.BytesIO(runtime)) as python:
            for info in python.infolist():
                data = python.read(info)
                if info.filename.endswith("._pth"):
                    data += b"\r\n..\r\n"
                out.writestr("runtime/"+info.filename, data)


if __name__ == "__main__":
    main()
