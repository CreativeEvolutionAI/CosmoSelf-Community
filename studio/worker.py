"""Start one desktop-owned workspace. The native parent keeps stdin open."""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import threading


def start():
    profile = json.loads(sys.stdin.buffer.readline())
    state = Path(profile["state"])
    language = profile["language"]
    if profile["demo"]:
        if not state.exists():
            state.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(dir=state.parent) as temp:
                work = Path(temp) / "archive"
                shutil.copytree(Path(__file__).resolve().parent / "examples/jobs" / language, work)
                work.rename(state)
        os.environ.update(COSMOS_DEMO="1", COSMOS_DEMO_LANGUAGE=language)
    else:
        os.environ.pop("COSMOS_DEMO", None)
        os.environ.pop("COSMOS_DEMO_LANGUAGE", None)
    os.environ.update(KNOWLEDGE_VAULT=profile["vault"], KNOWLEDGE_STATE=str(state),
                      KNOWLEDGE_CONTACTS=str(state / "Connections"), KNOWLEDGE_PORT=str(profile.get("port",0)),
                      COSMOSELF_DESKTOP="1", PYTHONDONTWRITEBYTECODE="1")
    import vault_chat
    vault_chat.KEYS.update(profile.get("keys",{}))
    os.environ["COSMOSELF_PERSONA"]=profile["name"]+" "+profile.get("role","")
    def watch_parent():
        for line in sys.stdin.buffer:
            update=json.loads(line)
            if "keys" in update:
                vault_chat.KEYS=dict(update["keys"])
        os._exit(0)
    threading.Thread(target=watch_parent, daemon=True).start()
    import server
    server.main()


if __name__ == "__main__":
    start()
