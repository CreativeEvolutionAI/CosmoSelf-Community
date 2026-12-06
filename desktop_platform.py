"""Host integration for the local desktop service."""
import os
from pathlib import Path
import shutil
import subprocess
import sys


def state_home():
    if os.name == "nt":
        return Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData/Local") / "CosmoSelf"
    return Path.home() / "Library/Application Support/Knowledge Sync"


def open_document(path, mode):
    if os.name == "nt":
        if mode == "reveal":
            subprocess.Popen(["explorer.exe", "/select,", str(path)])
        else:
            # Open documents only. ShellExecute on an arbitrary downloaded executable would run it.
            if path.suffix.lower() not in {".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx",
                    ".ods", ".odt", ".odp", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".mp4",
                    ".mp3", ".wav", ".txt", ".md", ".csv", ".rtf", ".html", ".htm", ".json"}:
                subprocess.Popen(["explorer.exe", "/select,", str(path)])
            else:
                os.startfile(str(path))
    else:
        command = ["/usr/bin/open", "-R"] if mode == "reveal" else ["/usr/bin/qlmanage", "-p"]
        subprocess.Popen([*command, str(path)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def office_binary():
    if os.name == "nt":
        installed = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "LibreOffice/program/soffice.exe"
    else:
        installed = Path("/Applications/LibreOffice.app/Contents/MacOS/soffice")
    return installed if installed.is_file() else Path(shutil.which("soffice") or installed)
