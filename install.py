"""Install the local sync service, visible sign-in launch and quiet daily check."""
import os
import plistlib
import subprocess
import sys
import time
from pathlib import Path

import server

LABEL = "local.knowledge-sync"
DESKTOP_LABEL = "local.knowledge-archive.desktop"
LOGIN_LABEL = "local.knowledge-archive.login"
USER_HOME = Path.home()
AGENTS_DIR = USER_HOME / "Library/LaunchAgents"
ARCHIVE_APP = USER_HOME / "Applications/我为宇宙.app"
CHATGPT_APP = Path("/Applications/ChatGPT.app")
DOMAIN = f"gui/{os.getuid()}"
PYTHON = Path(sys.executable).resolve()
DATA = server.DATA


def launch(*args, check=True):
    return subprocess.run(["/bin/launchctl", *args], check=check, capture_output=True, text=True)


def register(label, job):
    plist = AGENTS_DIR / (label + ".plist")
    launch("bootout", f"{DOMAIN}/{label}", check=False)
    server.atomic(plist, plistlib.dumps({"Label": label, **job}))
    launch("enable", f"{DOMAIN}/{label}")
    for attempt in range(5):
        result = launch("bootstrap", DOMAIN, str(plist), check=False)
        if not result.returncode:
            return
        # launchd may still be unloading the previous job after bootout.
        if result.returncode != 5 or attempt == 4:
            sys.exit(result.stderr)
        time.sleep(0.4 * (attempt + 1))


def open_if_stopped(app, process, *args):
    if not app.is_dir():
        return
    running = subprocess.run(
        ["/usr/bin/pgrep", "-U", str(os.getuid()), "-x", process],
        stdout=subprocess.DEVNULL, check=False,
    )
    if running.returncode == 1:
        subprocess.run(["/usr/bin/open", "-g", "-j", str(app), *args], check=True)
        print(f"Started {app.name} in the background", flush=True)
    elif running.returncode != 0:
        raise RuntimeError(f"Could not check whether {process} is running")


def register_desktop_jobs():
    shared = {
        "EnvironmentVariables": {"PYTHONDONTWRITEBYTECODE": "1"},
        "StandardOutPath": str(DATA / "desktop-startup.log"),
        "StandardErrorPath": str(DATA / "desktop-startup-errors.log"),
        "ProcessType": "Background",
    }
    command = [str(PYTHON), str(server.ROOT / "install.py")]
    register(DESKTOP_LABEL, {**shared, "ProgramArguments": [*command, "--launch-desktop"],
                             "StartCalendarInterval": {"Hour": 9, "Minute": 0}})
    register(LOGIN_LABEL, {**shared, "ProgramArguments": [*command, "--login-desktop"], "RunAtLoad": True})


def main():
    action = sys.argv[1:]
    if action in (["--launch-desktop"], ["--login-desktop"]):
        if action == ["--login-desktop"]:
            subprocess.run(["/usr/bin/open", str(ARCHIVE_APP)], check=True)
        else:
            open_if_stopped(ARCHIVE_APP, "ArchiveDesktop", "--args", "--background")
        # Local ChatGPT scheduled tasks require the desktop host to be running.
        open_if_stopped(CHATGPT_APP, "ChatGPT")
        return 0
    if action == ["--stop"]:
        for label in (LOGIN_LABEL, DESKTOP_LABEL, LABEL):
            launch("bootout", f"{DOMAIN}/{label}", check=False)
        return 0
    if action not in ([], ["--service-only"], ["--install-desktop-jobs"]):
        sys.exit("Usage: install.py [--stop | --service-only | --install-desktop-jobs]")
    if not server.VAULT.is_dir():
        sys.exit("找不到 Obsidian 知识库")
    DATA.mkdir(parents=True, mode=0o700, exist_ok=True)
    AGENTS_DIR.mkdir(parents=True, exist_ok=True)
    if action == ["--install-desktop-jobs"]:
        register_desktop_jobs()
        return 0
    register(LABEL, {
        "ProgramArguments": [str(PYTHON), str(server.ROOT / "server.py")],
        "EnvironmentVariables": {"PATH": os.pathsep.join(dict.fromkeys([str(USER_HOME / ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", *[v for v in os.get_exec_path() if os.path.isabs(v)]])),
                                 "PYTHONDONTWRITEBYTECODE": "1",
                                 "KNOWLEDGE_VAULT": str(server.VAULT), "KNOWLEDGE_STATE": str(DATA),
                                 "KNOWLEDGE_CONTACTS": str(server.CONTACTS)},
        "RunAtLoad": True,
        "KeepAlive": True,
        "ThrottleInterval": 15,
        "StandardOutPath": str(DATA / "service.log"),
        "StandardErrorPath": str(DATA / "errors.log"),
        "ProcessType": "Standard",
    })
    if action != ["--service-only"]:
        register_desktop_jobs()
    print(server.URL)
    return 0


if __name__ == "__main__":
    sys.exit(main())
