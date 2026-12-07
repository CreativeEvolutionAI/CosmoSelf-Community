import argparse
import hashlib
import json
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from datetime import timedelta
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

import sources
import desktop_platform
import library
import vault_chat
import local_setup
import codex_source
import history_source
import relationships
import contacts
import artifacts
import file_exports

ROOT = Path(__file__).resolve().parent
VAULT = Path(os.getenv("KNOWLEDGE_VAULT", Path.home() / "Documents/Obsidian/Knowledge Base")).resolve()
CONTACTS = Path(os.getenv("KNOWLEDGE_CONTACTS", VAULT.parent / "Connections")).resolve()
CONTACT_VAULTS = {p.name:p for p in (CONTACTS, VAULT, VAULT.parent / "Project_Knowledge_Vault")}
DATA = Path(os.getenv("KNOWLEDGE_STATE", desktop_platform.state_home()))
PORT = int(os.getenv("KNOWLEDGE_PORT", "8769"))
MANAGED = "AI 同步"
HOST = f"127.0.0.1:{PORT}"
URL = f"http://{HOST}"
GUARD = threading.RLock()
SYNC = threading.Lock()
SNAPSHOT_LOCK = threading.Lock()
GRAPH_LOCK = threading.Lock()
LIBRARY_LOCK = threading.Lock()
NOTE_CACHE = None
NOTE_GENERATION = 0
TOKEN = secrets.token_urlsafe(32)
STATE = DATA / "state.json"
MAX_BODY = 32 * 1024 * 1024
SYNC_INTERVAL_MINUTES = 30
INTERVALS = dict.fromkeys(("codex", "lark", "tencent", "history"), SYNC_INTERVAL_MINUTES * 60)
LOOKBACK_DAYS = 7
LOOKBACK_OPTIONS = (7, 14, 30)
TITLES = {**sources.SOURCES, "history": "会议历史", "imports": "其他渠道"}
CONNECTORS = json.loads((ROOT / "web/connectors.json").read_text(encoding="utf-8"))
IMPORT_PROVIDERS = {entry["id"] for entry in CONNECTORS["providers"]} | {"other"}
DEMO = os.environ.get("COSMOS_DEMO") == "1"
SETTINGS = DATA / "connections.json"
ARTIFACTS = artifacts.Artifacts(VAULT, DATA, [] if DEMO or os.getenv("COSMOSELF_DESKTOP") else artifacts.local_roots(ROOT.parent),
                                DATA / "Downloads" if DEMO else None)


def enabled_connections():
    if DEMO:
        return []
    try:
        return json.loads(SETTINGS.read_bytes())["enabled"]
    except FileNotFoundError:
        # Installations predating the setup guide already have scheduled jobs.
        return list(local_setup.SCHEDULES) if STATE.exists() else []


def agent_snapshot():
    for row in note_snapshot():
        yield row
    for relative,stamp,size in contacts.snapshot(CONTACTS):
        yield str(CONTACTS / relative), "people:"+relative, stamp, size, "contacts"


def agent_note(path):
    if path.startswith("people:"):
        relative=path[7:]
        if not any(key==relative for key,_,_ in contacts.snapshot(CONTACTS)):
            raise ValueError("Unknown profile")
        file=CONTACTS/relative
        return {"path":path,"title":file.stem,"text":file.read_text(encoding="utf-8-sig")}
    return get_note(path)


def setup_status():
    return {"product": "CosmoSelf", "model_port": os.getenv("COSMOSELF_MODEL_PORT","1234"), "harness_cli": bool(shutil.which("dsh")), "vault": str(VAULT), "demo": DEMO, "demo_language": os.getenv("COSMOS_DEMO_LANGUAGE") if DEMO else None, "enabled": enabled_connections(),
            "cli": {key: bool(shutil.which(tool)) for key, tool in local_setup.TOOLS.items()},
            "mcp": {"command": sys.executable,
                    "args": ["-X", "utf8", str(ROOT / "mcp_archive.py")],
                    "env": {"KNOWLEDGE_VAULT": str(VAULT), "KNOWLEDGE_STATE": str(DATA), "KNOWLEDGE_CONTACTS":str(CONTACTS)}}}



def checksum(data):
    return hashlib.sha256(data).hexdigest()


def changed_notes():
    global NOTE_GENERATION
    NOTE_GENERATION += 1


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".knowledge-", delete=False) as out:
        tmp = Path(out.name)
        try:
            out.write(data)
            out.close()
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


def read_state():
    if not STATE.exists():
        return {"installed": sources.now().isoformat(), "files": {}, "reports": {}}
    return json.loads(STATE.read_text(encoding="utf-8"))


def save_state(state):
    atomic(STATE, json.dumps(state, ensure_ascii=False).encode())


def note_path(value):
    if not isinstance(value, str):
        raise ValueError("无效笔记路径")
    p = Path(value)
    if p.is_absolute() or p.suffix.lower() != ".md" or any(v.startswith(".") for v in p.parts):
        raise ValueError("无效笔记路径")
    target = VAULT / p
    if target.resolve() != target or not target.is_relative_to(VAULT):
        raise ValueError("目录不在知识库内")
    return target


def safe_title(value):
    clean = re.sub(r'[\x00-\x1f\\/:*?"<>|\[\]#^]', " ", value).strip(" .")
    return clean[:68].encode("utf-8", errors="replace")[:212].decode("utf-8", errors="ignore").strip() or "未命名"


def trash_file(identity):
    folder = VAULT / ".information-manager-trash"
    if not re.fullmatch(r"[0-9a-f]{32}", identity) or folder.resolve() != folder:
        raise ValueError("无效的回收站路径")
    return folder / (identity + ".md")


def trashed_keys(state):
    return {key for item in state.get("trash", {}).values() for key in item["keys"]}


def trash_records(records, *, single=False):
    if not isinstance(records,list):
        raise ValueError("无效的记录选择")
    with GUARD:
        state = read_state()
        by_path = {}
        for key,entry in state["files"].items():
            by_path.setdefault(entry["path"],set()).add(key)
        trash = state.setdefault("trash",{})
        plans, skipped = [], 0
        for selection in records:
            relative = selection["path"]
            target = note_path(relative)
            try:
                stat = target.stat()
                stamp = f"{stat.st_mtime_ns}:{stat.st_size}"
                if single:
                    raw = target.read_bytes()
                    if not secrets.compare_digest(checksum(raw),str(selection["version"])):
                        raise FileExistsError("记录在 Obsidian 中已更新，请重新打开后再移除。")
                else:
                    if selection.get("revision") not in (stamp,f"{stat.st_mtime.hex()}:{stat.st_size}"):
                        skipped += 1
                        continue
                    with target.open("rb") as stream:
                        raw = stream.read(32768)
            except FileNotFoundError:
                if single:
                    raise
                skipped += 1
                continue
            front,_ = library.unpack(raw.decode(errors="replace"))
            kind = source_from(target.relative_to(VAULT))
            meta = library.metadata(str(target),stat.st_mtime,stat.st_size,kind)
            keys = by_path.get(relative,set()).copy()
            if kind!="obsidian" and isinstance(front.get("source_id"),str):
                keys.add(f"{kind}:{front['source_id']}")
            if kind=="lark":
                for field,prefix in (("minute_token",""),("note_id","note-"),("meeting_id","meeting-")):
                    if sources.ID.fullmatch(str(front.get(field) or "")):
                        keys.add(f"lark:{prefix}{front[field]}")
            if kind=="tencent":
                occurrence = str(front.get("sub_meeting_id") or front.get("meeting_id") or "")
                if sources.ID.fullmatch(occurrence):
                    keys.add(f"tencent:meeting-{occurrence}")
            identity = secrets.token_hex(16)
            dest = trash_file(identity)
            dest.parent.mkdir(mode=0o700,exist_ok=True)
            plans.append((identity,target,dest,stamp))
            trash[identity] = {"path":relative,"keys":sorted(keys),"title":meta["title"],"kind":meta["kind"],
                               "source":kind,"provider":meta["provider"],"removed":sources.now().isoformat()}
        if not plans:
            return {"changed":0,"skipped":skipped}
        save_state(state)
        changed = 0
        failure = None
        for identity,target,dest,revision in plans:
            try:
                st = target.stat()
                if f"{st.st_mtime_ns}:{st.st_size}" != revision:
                    raise FileExistsError("笔记已更新")
                os.replace(target,dest)
                changed += 1
            except OSError as exc:
                trash.pop(identity)
                skipped += 1
                failure = exc
        if failure:
            save_state(state)
            if single:
                raise failure
        if changed:
            changed_notes()
        return {"changed":changed,"skipped":skipped}


def remove_record(relative, version):
    return trash_records([{"path":relative,"version":version}],single=True)


def restore_records(identities, *, single=False):
    if not isinstance(identities,list) or not all(isinstance(i,str) and re.fullmatch(r"[0-9a-f]{32}",i) for i in identities):
        raise ValueError("无效的记录选择")
    with GUARD:
        state = read_state()
        trash = state.get("trash",{})
        restored,skipped = [],0
        for identity in dict.fromkeys(identities):
            source = trash_file(identity)
            try:
                if identity not in trash or not source.is_file() or source.is_symlink():
                    raise FileNotFoundError()
                relative = trash[identity]["path"]
                target = note_path(relative)
                target.parent.mkdir(parents=True,exist_ok=True)
                os.link(source,target)
            except OSError:
                if single:
                    raise
                skipped += 1
                continue
            restored.append((source,target,relative))
            trash.pop(identity)
        if restored:
            try:
                save_state(state)
            except OSError:
                for _,target,_ in restored:
                    target.unlink()
                raise
            for source,_,_ in restored:
                source.unlink(missing_ok=True)
            changed_notes()
        return {"changed":len(restored),"skipped":skipped,"paths":[v[2] for v in restored]}


def restore_record(identity):
    return restore_records([identity],single=True)["paths"][0]


def list_trash():
    with GUARD:
        trash = read_state().get("trash", {})
        rows = [{"id": identity, **{k: v for k, v in item.items() if k != "keys"}}
                for identity, item in trash.items() if trash_file(identity).is_file()]
    return {"records": sorted(rows, key=lambda item: item["removed"], reverse=True)}


def recover_trash(state):
    trash = state.get("trash", {})
    for identity, item in list(trash.items()):
        stored = trash_file(identity)
        target = note_path(item["path"])
        if target.is_file() and not stored.exists():
            trash.pop(identity)
        elif stored.is_file() and target.is_file() and stored.samefile(target):
            target.unlink()


def archive(source, key, title, dt, body, link, mark=None, *, metadata=None, sync_result=None, receipt=None):
    if not sources.ID.fullmatch(key):
        raise ValueError("无效来源 ID")
    title = safe_title(title)
    url = str(link or "")
    original = url if url.startswith(("https://", "codex://")) and not any(c.isspace() or c in "<>" for c in url) else ""
    meta = {"source": source, "source_id": key, "date": dt.isoformat(), "source_url": original, **(metadata or {})}
    prefix = "\n".join(f"{k}: {json.dumps(v, ensure_ascii=False)}" for k, v in meta.items())
    raw = (f"---\n{prefix}\n---\n\n# {title}\n\n{body.strip()}\n").encode()
    sha = checksum(raw)
    with GUARD:
        state = read_state()
        store = state["files"]
        if f"{source}:{key}" in trashed_keys(state):
            return False
        entry = store.get(f"{source}:{key}", {})
        relative = entry.get("path") or f"{MANAGED}/{TITLES[source]}/{dt:%Y-%m-%d} {title} · {checksum(key.encode())[:10]}.md"
        target = note_path(relative)
        if receipt is not None:
            receipt.update(path=relative, operation="unchanged")
        changed = not target.exists() or entry.get("sha") != sha
        conflict = entry.get("conflict", False)
        if changed:
            previous = target.read_bytes() if target.exists() else None
            if previous and source == "tencent" and meta.get("record_file_id") and original.startswith("https://meeting.tencent.com/"):
                archived_url = entry.get("archived_url") or library.unpack(previous.decode())[0].get("source_url", "")
                if isinstance(archived_url, str) and archived_url.startswith("https://meeting.tencent.com/") and archived_url != original:
                    def url_field(value):
                        return ("\nsource_url: " + json.dumps(value, ensure_ascii=False) + "\n").encode()
                    # Tencent can rotate just the share URL between two reads of the same recording.
                    if checksum(raw.replace(url_field(original), url_field(archived_url), 1)) == entry.get("sha"):
                        entry.update(mark=mark, checked=time.time(), archived_url=archived_url, latest_url=original)
                        if sync_result:
                            entry["sync_result"] = sync_result
                        else:
                            entry.pop("sync_result", None)
                        save_state(state)
                        return False
            if (previous and source in ("lark", "tencent") and (mark or "").endswith(":partial")
                    and checksum(previous) == entry.get("sha")):
                old_parts = library.select_sections(library.unpack(previous.decode())[1], source)
                new_parts = library.select_sections(body, source)
                if any(old_parts.get(k) and not new_parts.get(k) for k in ("summary", "transcript")):
                    # A temporarily incomplete response must not remove an already archived artifact.
                    entry.update(mark=mark, checked=time.time(), sync_result=sync_result)
                    save_state(state)
                    return False
            if previous is not None and checksum(previous) != entry.get("sha"):
                stem = target.stem[:88].encode()[:210].decode("utf-8", errors="ignore")
                target = target.with_name(f"{stem} · 来源更新 {sha[:8]}.md")
                conflict = True
                if target.exists() and checksum(target.read_bytes()) != sha:
                    raise ValueError("同名更新文件已被编辑")
            atomic(target, raw)
            changed_notes()
            if receipt is not None:
                receipt.update(path=target.relative_to(VAULT).as_posix(), operation=(
                    "copy" if target != note_path(relative) else "created" if previous is None else "updated"))
        store[f"{source}:{key}"] = {
            "path": target.relative_to(VAULT).as_posix(), "sha": sha, "mark": mark,
            "checked": time.time(), "conflict": conflict,
            **({"sync_result": sync_result} if sync_result else {}),
        }
        save_state(state)
        return changed


def checkpoint(source, key, mark, max_age=None):
    with GUARD:
        state = read_state()
        identity = f"{source}:{key}"
        if identity in trashed_keys(state):
            return {"suppressed": True}
        entry = state["files"].get(identity)
    if not entry or mark != entry.get("mark") or not note_path(entry["path"]).exists():
        return None
    if max_age is not None and time.time() - entry["checked"] >= max_age:
        return None
    return entry


RUNNING = {}
QUEUED = {}
REVIEW = {"partial", "metadata", "error", "blocked", "empty", "unfinished"}
TENCENT_LOGIN = {"status": "idle"}
TENCENT_HEALTH = {}
TENCENT_CONSENT = threading.Event()

def record_tencent_health(health):
    with GUARD:
        if health.get("status") == "ok" and TENCENT_HEALTH.get("access_until"):
            changed = TENCENT_HEALTH["access_until"] != health.get("access_until")
            renewed = health["checked"] if changed else TENCENT_HEALTH.get("renewed")
            if renewed:
                health["renewed"] = renewed
        TENCENT_HEALTH.clear()
        TENCENT_HEALTH.update(health)
        atomic(DATA/"tencent-health.json",json.dumps(health).encode())


def new_run(days, manual=False):
    return {"phase": "listing", "items": {}, "total": None, "changed": 0, "days": days,
            "started": sources.now().isoformat(), "manual": manual, "direction": "incoming", "run_id": secrets.token_hex(12)}


def sync_snapshot(run):
    items = list(run["items"].values())
    counts = {}
    for item in items:
        status = item["status"]
        counts[status] = counts.get(status, 0) + 1
    unprocessed = sum(counts.get(state, 0) for state in ("pending", "reading", "blocked", "unfinished"))
    fields = ("run_id", "direction", "phase", "total", "changed", "days", "started", "manual", "detail")
    return {**{k: run[k] for k in fields if k in run},
            "items": [item.copy() for item in items], "counts": counts, "done": len(items) - unprocessed}


def save_transfer(state, source, result):
    # Keep immutable receipts outside state.json, which is rewritten at each checkpoint.
    batch_id = result.setdefault("run_id", checksum((source + result["started"]).encode())[:24])
    folder = DATA / "Transfers" / source
    atomic(folder / (batch_id + ".json"), json.dumps(result, ensure_ascii=False).encode())
    index = state.setdefault("transfers", {}).setdefault(source, [])
    summary = {k: result.get(k) for k in ("run_id", "started", "finished", "changed", "status", "days", "manual")}
    index[:] = [summary] + [r for r in index if r["run_id"] != batch_id]
    remaining = {True: 30, False: 12}
    kept = []
    for old in index:
        manual = bool(old.get("manual"))
        if remaining[manual]:
            kept.append(old)
            remaining[manual] -= 1
        else:
            (folder / (old["run_id"] + ".json")).unlink(missing_ok=True)
    index[:] = kept


def report(source, status, message, total=0, scanned=None, days=None):
    with GUARD:
        state = read_state()
        previous = state["reports"].get(source, {})
        at = sources.now().isoformat()
        state["reports"][source] = {
            "status": status, "message": message, "time": at, "changed": total,
            **({"scanned": scanned} if scanned is not None else {}),
            "last_ok": at if status in ("ok", "partial", "auto") else previous.get("last_ok"),
        }
        if run := RUNNING.get(source):
            for item in run["items"].values():
                if item["status"] in ("pending", "reading"):
                    item.update(status="blocked" if status == "auth" else "unfinished", reason=message)
            result = sync_snapshot(run)
            result.update(phase="finished", finished=at, status=status, message=message)
            save_transfer(state, source, result)
            state["reports"][source].update(result)
            if run["manual"] and run["days"] is None and (result["items"] or status in ("ok", "auto")):
                state.setdefault("full_reports", {})[source] = result
            if source in INTERVALS and run["manual"] and run["days"] is None and status in ("ok", "partial"):
                state.get("full_pending", {}).pop(source, None)
        elif days is not None:
            state["reports"][source]["days"] = days
        save_state(state)


def synchronize(source, days, retry_partial=False):
    total = 0
    errors = []
    cutoff = None
    if days is not None:
        cutoff = sources.now().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days - 1)

    def emit(key, title, dt, body, link, mark, *, metadata=None, reason=None, basic=False):
        nonlocal total
        sync_result = {"status": "metadata" if basic else "partial", "reason": reason} if reason else None
        with GUARD:
            if f"{source}:{key}" in trashed_keys(read_state()):
                return
            details = {}
            changed = archive(source, key, title, dt, body, link, mark, metadata=metadata,
                              sync_result=sync_result, receipt=details)
            run = RUNNING[source]
            item = run["items"].setdefault(key, {"id": key})
            if item.get("wrote") and not changed:
                return
            total += int(bool(changed) and not item.get("wrote"))
            if changed and source in ("lark", "tencent", "history"):
                sections = library.select_sections(body, source)
                details["artifacts"] = [k for k in ("summary", "transcript", "todos", "excerpt") if sections.get(k)]
            item.update(title=title, date=dt.isoformat(), wrote=changed, **details,
                        **(sync_result or {"status": "saved" if changed else "unchanged"}))
            run["changed"] = total

    def check(key, mark, *, record=None, **options):
        if retry_partial and mark.endswith(":partial"):
            return False
        with GUARD:
            existing = checkpoint(source, key, mark, **options)
            if existing and existing.get("suppressed"):
                return True
            if existing:
                items = RUNNING[source]["items"]
                if items.get(key, {}).get("wrote"):
                    return True
                if record:
                    title, date = record
                    path = note_path(existing["path"])
                    info = path.stat()
                    meta = library.metadata(str(path), info.st_mtime, info.st_size, source)
                    date = date or sources.stamp(meta["event"])
                    items[key] = {"id": key, "title": meta["title"] or title, "date": date.isoformat()}
                item = items.get(key)
                if item:
                    fallback = {"status": "partial", "reason": "已归档可读内容，仍有产物待补"} if mark.endswith(":partial") else {"status": "unchanged"}
                    item.update(path=existing["path"], **(existing.get("sync_result") or fallback))
            return bool(existing)

    def error(message):
        with GUARD:
            if message not in errors:
                errors.append(message)

    def progress(phase, _done, size, *, entries=None, key=None, outcome="unfinished", detail=None, reason=None):
        with GUARD:
            run = RUNNING[source]
            for record in entries or ():
                record_key, title, *dates = record
                item = run["items"].setdefault(record_key, {"id": record_key, "status": "pending"})
                item["title"] = title
                if dates and dates[0]:
                    item["date"] = dates[0].isoformat()
            if key in run["items"]:
                item = run["items"][key]
                if item["status"] in ("pending", "reading"):
                    item["status"] = outcome
                    if reason:
                        item["reason"] = reason
            if detail:
                run["detail"] = detail
            elif phase != run["phase"]:
                run.pop("detail", None)
            run.update(phase=phase, total=size, changed=total)

    try:
        if source == "codex":
            scanned = codex_source.sync(cutoff, check, emit, error, progress)
        elif source == "lark":
            with GUARD:
                existing = {key.removeprefix("lark:") for key in read_state()["files"] if key.startswith("lark:")}
            scanned = sources.lark(cutoff, check, emit, error, progress, existing)
        elif source == "history":
            scanned = history_source.sync(VAULT, check, emit, progress)
        else:
            def probe():
                progress("listing", 0, None, detail="checkingTencent")
                health = sources.tencent_credentials()
                record_tencent_health({**health,"status":"ok"})

            def read_meetings():
                return sources.tencent(cutoff, check, emit, error, progress)

            try:
                probe()
                try:
                    scanned = read_meetings()
                except sources.AuthorizationRequired:
                    probe()
                    scanned = read_meetings()
            except sources.AuthorizationRequired:
                record_tencent_health({"status":"auth","checked":sources.now().isoformat()})
                progress("listing", 0, None, detail="awaitTencent")
                background = not retry_partial or RUNNING[source].get("scheduled",False)
                authorize_tencent(days, resume_here=True, automatic=background)
                if not TENCENT_CONSENT.wait(325):
                    raise sources.AuthorizationRequired("腾讯会议正在等待官方授权确认") from None
                with GUARD:
                    if TENCENT_LOGIN["status"] != "authorized":
                        raise sources.AuthorizationRequired("腾讯会议授权尚未确认，可点击登录并同步")
                probe()
                scanned = read_meetings()
        with GUARD:
            needs_review = any(item["status"] in REVIEW for item in RUNNING[source]["items"].values())
            if source == "lark":
                scanned = len(RUNNING[source]["items"])
                RUNNING[source]["total"] = scanned
        status = "partial" if errors or needs_review else "ok"
        count = f"检查 {scanned} 条，写入 {total} 条更新" if scanned or total else "没有新的可归档内容"
        report(source, status, " · ".join([count, *errors[:3]]), total, scanned,
               days if source != "history" else None)
    except sources.AuthorizationRequired as exc:
        report(source, "auth", str(exc), total)
    except sources.SourceLimited as exc:
        report(source, "limited", str(exc), total)
    except sources.SourceError as exc:
        report(source, "error", str(exc), total)
    except Exception as exc:
        print(f"{source}: {type(exc).__name__}", file=sys.stderr)
        report(source, "error", "读取或保存来源内容时出错", total)
    finally:
        if source == "codex" and total:
            ARTIFACTS.start(after=True)


def start_sync(requested, days=LOOKBACK_DAYS, retry_partial=False, scheduled=False):
    pending = []
    queued = []
    receipts = {}
    with GUARD:
        if retry_partial and days is None:
            state = read_state()
            tickets = state.setdefault("full_pending", {})
            fresh = [source for source in requested if source not in tickets]
            if fresh:
                tickets.update(dict.fromkeys(fresh, sources.now().isoformat()))
                save_state(state)
        for source in requested:
            scope = None if source == "history" else days
            if source not in RUNNING:
                RUNNING[source] = new_run(scope, retry_partial)
                RUNNING[source]["scheduled"] = scheduled
                pending.append(source)
            elif retry_partial:
                existing = QUEUED.get(source, RUNNING[source])
                if not existing["manual"] or (existing["days"] is not None and
                                              (scope is None or scope > existing["days"])):
                    QUEUED[source] = new_run(scope, True)
                    QUEUED[source]["scheduled"] = scheduled
                if source in QUEUED:
                    queued.append(source)
            receipts[source] = (QUEUED.get(source, RUNNING[source]) if retry_partial else RUNNING[source])["run_id"]

    def worker(source):
        while True:
            with GUARD:
                run = RUNNING[source]
            try:
                synchronize(source, run["days"], run["manual"])
            finally:
                with GUARD:
                    next_run = QUEUED.pop(source, None)
                    if next_run:
                        next_run["started"] = sources.now().isoformat()
                        RUNNING[source] = next_run
                    else:
                        RUNNING.pop(source, None)
            if not next_run:
                return

    for source in pending:
        threading.Thread(target=worker, args=(source,), daemon=True).start()
    return {"queued": queued, "runs": receipts}


def authorize_tencent(days, resume_here=False, automatic=False):
    with GUARD:
        if TENCENT_LOGIN["status"] == "waiting":
            if resume_here:
                TENCENT_LOGIN["resume_here"] = True
            return dict(TENCENT_LOGIN)
        state = read_state()
        previous = sources.stamp(state.get("tencent_consent_requested"))
        if automatic and previous and sources.now() - previous < timedelta(hours=6):
            raise sources.AuthorizationRequired("需要腾讯官方确认，可点击登录并同步重新打开授权页面")
        command = shutil.which("tmeet")
        if not command:
            raise sources.SourceError("未找到腾讯会议 CLI")
        process = subprocess.Popen([command, "auth", "login"], stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        TENCENT_LOGIN.clear()
        TENCENT_CONSENT.clear()
        TENCENT_LOGIN.update(status="waiting", started=sources.now().isoformat(), days=days, resume_here=resume_here)
        state["tencent_consent_requested"] = TENCENT_LOGIN["started"]
        save_state(state)
        receipt = dict(TENCENT_LOGIN)

    def finish():
        try:
            ok = process.wait(timeout=315) == 0
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
            ok = False
        with GUARD:
            if ok:
                if TENCENT_LOGIN["resume_here"] and "tencent" in RUNNING:
                    run_id = RUNNING["tencent"]["run_id"]
                else:
                    run_id = start_sync(["tencent"], days, retry_partial=True)["runs"]["tencent"]
                TENCENT_LOGIN.update(status="authorized", run_id=run_id)
            else:
                TENCENT_LOGIN.update(status="expired")
            TENCENT_CONSENT.set()
    threading.Thread(target=finish, daemon=True).start()
    return receipt


def schedule():
    while True:
        enabled = enabled_connections()
        if "files" in enabled:
            ARTIFACTS.start(scheduled=True)
        with GUARD:
            chat_run = RUNNING.get("chatgpt")
            if chat_run and time.monotonic() - chat_run["last_activity"] > 900:
                report("chatgpt", "error", "ChatGPT 桌面任务中断，可在下一轮重试", chat_run["changed"])
                RUNNING.pop("chatgpt")
            state = read_state()
            reports = state["reports"]
            full_pending = state.get("full_pending", {})
            in_flight = set(RUNNING)
        t = sources.now()
        for key, delay in INTERVALS.items():
            report_data = reports.get(key, {})
            previous = sources.stamp(report_data.get("time"))
            if key in enabled and key not in in_flight and (not previous or (t - previous).total_seconds() >= delay):
                if key in full_pending:
                    start_sync([key], None, retry_partial=True,scheduled=True)
                else:
                    last_ok = sources.stamp(report_data.get("last_ok"))
                    days = max(LOOKBACK_DAYS, (t.date() - last_ok.date()).days + 1) if last_ok else LOOKBACK_DAYS
                    start_sync([key], days)
        time.sleep(10)


def vault_entries(directory, prefix=""):
    with os.scandir(directory) as entries:
        for item in entries:
            if item.name.startswith(".") or item.is_symlink():
                continue
            relative = prefix + item.name
            try:
                if item.is_dir(follow_symlinks=False):
                    if prefix or item.name != ARTIFACTS.folder.name:
                        yield from vault_entries(item.path, relative + "/")
                elif item.name.lower().endswith(".md") and item.is_file(follow_symlinks=False):
                    stat = item.stat(follow_symlinks=False)
                    yield (item.path, relative, stat.st_mtime, stat.st_size, source_from(Path(relative)))
            except FileNotFoundError:
                continue


def roots():
    return (Path(row[0]) for row in vault_entries(VAULT))


def source_from(path):
    bits = path.parts
    if len(bits) > 2 and bits[0] == MANAGED:
        return next((key for key, title in TITLES.items() if bits[1] == title), "obsidian")
    return "obsidian"


def note_snapshot():
    global NOTE_CACHE
    with SNAPSHOT_LOCK:
        generation = (VAULT,NOTE_GENERATION)
        if NOTE_CACHE and NOTE_CACHE[0]==generation and time.monotonic()-NOTE_CACHE[1]<4:
            return NOTE_CACHE[2]
        snapshot = vault_entries(VAULT)
        NOTE_CACHE = (generation,time.monotonic(),tuple(sorted(snapshot)))
        return NOTE_CACHE[2]


def meeting_preferences(state):
    links = state.get("meeting_links", {})
    return tuple(sorted(links.get("manual", {}).items())), tuple(sorted(tuple(pair) for pair in links.get("excluded", [])))


def meeting_index(snapshot, preferences=None):
    if preferences is None:
        with GUARD:
            preferences = meeting_preferences(read_state())
    return indexed_meetings(snapshot, preferences, VAULT, DATA)


@lru_cache(maxsize=2)
def indexed_meetings(snapshot, preferences, vault, data):
    records = note_catalog(snapshot, vault, data)
    rows = ((relationships.row_info(row[1], row[4], row[5]), row[5]["event_kind"], row[6])
            for row in records if row[6] is not None)
    return relationships.match_rows(rows, *preferences)


def graph_revision(snapshot, preferences):
    # This opaque value only compares responses from the current local service.
    return format(hash((snapshot, preferences)) & 0xFFFFFFFFFFFFFFFF, "016x")


@lru_cache(maxsize=1)
def graph_catalog(snapshot, vault, cache_path):
    try:
        cache = json.loads(cache_path.read_bytes())
        previous = cache.get("records") if isinstance(cache, dict) and cache.get("vault") == str(vault) else None
    except (OSError, ValueError):
        previous = None
    previous = previous if isinstance(previous, dict) else {}
    records = relationships.graph_records(snapshot, previous)
    if len(records) != len(previous) or any(row is not previous.get(path) for path, row in records.items()):
        try:
            atomic(cache_path, json.dumps({"vault": str(vault), "records": records}, ensure_ascii=False,
                                         separators=(",", ":")).encode())
        except OSError:
            pass  # The graph also works when its optional local cache is read-only.
    return relationships.resolve_graph(records), [
        (relationships.row_info(path, row["source"], row), row["event_kind"], row["meeting_refs"])
        for path, row in records.items() if "meeting_refs" in row
    ]


@lru_cache(maxsize=2)
def graph_material(snapshot, preferences, vault, cache_path):
    index, rows = graph_catalog(snapshot, vault, cache_path)
    pairs = relationships.match_rows(rows, *preferences)["pairs"]
    return index, pairs


def meeting_view(index, path=""):
    if path:
        note_path(path)
        pair = next((item for item in index["pairs"]
                     if path in (item["remote"]["path"], item["local"]["path"])), None)
        return {"eligible": path in index["records"], "pair": pair,
                "candidates": [index["records"][key] for key in index["choices"].get(path, ())]}
    data = {"remote": [], "local": [], "pairs": index["pairs"]}
    for row in index["records"].values():
        collection = "remote" if row["source"] in relationships.REMOTE else "local"
        data[collection].append({**row, "linked": row["path"] in (index["assignment"] if collection == "remote" else index["reverse"]),
                                 **({"candidates": len(index["choices"].get(row["path"], ()))} if collection == "remote" else {})})
    for name in ("local", "remote"):
        data[name].sort(key=lambda r: r["event"], reverse=True)
    return data


def change_meeting_link(remote, local, enabled):
    if not isinstance(enabled, bool):
        raise ValueError("无效的会议关联操作")
    note_path(remote)
    note_path(local)
    with GUARD:
        index = meeting_index(note_snapshot())
        rows = index["records"]
        if (remote not in rows or local not in rows or rows[remote]["source"] not in relationships.REMOTE
                or rows[local]["source"] not in relationships.LOCAL):
            raise ValueError("只能关联平台会议和已有会议笔记")
        state = read_state()
        settings = state.setdefault("meeting_links", {})
        linked = settings.setdefault("manual", {})
        excluded = {tuple(pair) for pair in settings.get("excluded", [])}
        if enabled:
            if any(left == local and right != remote for right, left in linked.items()):
                return False
            linked[remote] = local
            excluded.discard((remote, local))
        else:
            if linked.get(remote) == local:
                del linked[remote]
            excluded.add((remote, local))
        settings["excluded"] = sorted(excluded)
        save_state(state)
        return True


def note_catalog(snapshot, vault, data):
    # Both panels can open while the first index is building.
    with LIBRARY_LOCK:
        return _note_catalog(snapshot, vault, data)


@lru_cache(maxsize=1)
def _note_catalog(snapshot, vault, data):
    index = data / "library-index-v1.json"
    try:
        saved = json.loads(index.read_bytes())
        old = saved["entries"] if saved["vault"] == str(vault) else {}
    except (OSError, ValueError, KeyError, TypeError):
        old = {}
    records, entries = [], {}
    changed = False
    for absolute, name, modified, size, channel in snapshot:
        entry = old.get(name)
        if not (isinstance(entry, list) and len(entry) == 5 and entry[:3] == [modified, size, channel]):
            try:
                meta = library.metadata(absolute, modified, size, channel)
                refs = (sorted(relationships.signals(absolute, modified, size, channel))
                        if meta["kind"] == "meeting" and channel in relationships.REMOTE | relationships.LOCAL else None)
            except OSError:
                continue
            entry = [modified, size, channel, meta, refs]
            changed = True
        entries[name] = entry
        records.append((absolute, name, modified, size, channel, entry[3], entry[4]))
    if changed or len(entries) != len(old):
        try:
            atomic(index, json.dumps({"vault":str(vault), "entries":entries}, ensure_ascii=False, separators=(",", ":")).encode())
        except OSError:
            pass  # An optional index must never prevent reading the vault.
    return records


@lru_cache(maxsize=3)
def ordered_notes(snapshot, sort, vault, data):
    rows = note_catalog(snapshot, vault, data)
    return sorted(rows, key=lambda row: (row[2] if sort == "updated" else row[5]["event"], row[1]), reverse=sort != "oldest")


def list_notes(query="", source="", offset=0, limit=40, *, kind="", folder="",
               recent=0, sort="newest", favorites_only=False, selection=False):
    with GUARD:
        state = read_state()
    favorites = set(state.get("favorites", []))
    threshold = sources.now().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=max(0, recent - 1))
    results = []
    total = 0
    for absolute,name,modified,size,channel,meta,_ in ordered_notes(note_snapshot(), sort, VAULT, DATA):
        if ((source and source != channel) or (folder and not name.startswith(folder.rstrip("/") + "/"))
                or (favorites_only and name not in favorites)):
            continue
        try:
            record_kind = meta["kind"]
            if kind and kind != record_kind:
                continue
            if recent and meta["event"] < threshold.timestamp():
                continue
            if query and query not in " ".join([name, meta["title"], *meta["tags"], *meta["aliases"]]).casefold():
                with Path(absolute).open("rb") as text:
                    if query not in text.read(MAX_BODY).decode("utf-8", errors="replace").casefold():
                        continue
            total += 1
            if not selection and not offset < total <= offset + limit:
                continue
            revision = f"{modified.hex()}:{size}"
            if selection:
                results.append({"path":name,"revision":revision})
                continue
            results.append({"path": name, "revision":revision,"source": channel, "mtime": modified, "kind": record_kind,
                            "favorite": name in favorites, **meta})
        except OSError:
            continue
    if selection:
        return {"records":results}
    return {"notes": results, "total": total}


def visible_report(report, channel, hidden_paths, hidden_keys):
    if not report or not report.get("items") or not hidden_paths:
        return report
    items = [item for item in report["items"] if item.get("path") not in hidden_paths
             and f"{channel}:{item.get('id')}" not in hidden_keys
             and not (channel == "chatgpt" and f"chatgpt:{item.get('id')}-desktop" in hidden_keys)]
    removed = len(report["items"]) - len(items)
    if not removed:
        return report
    counts = {}
    for item in items:
        tag = item["status"]
        counts[tag] = counts.get(tag, 0) + 1
    result = {**report, "items": items, "counts": counts,
              "changed": sum(bool(item.get("wrote", item["status"] == "saved")) for item in items),
              "done": len(items) - sum(counts.get(tag, 0) for tag in ("pending", "reading", "blocked", "unfinished"))}
    if isinstance(result.get("total"), int):
        result["total"] = max(0, result["total"] - removed)
    if isinstance(result.get("scanned"), int):
        result["scanned"] = max(0, result["scanned"] - removed)
    return result


def library_status(compact=False):
    with GUARD:
        state = read_state()
        hidden_keys = set() if compact else trashed_keys(state)
        hidden_paths = {item["path"] for item in state.get("trash", {}).values()}
        def visible(report, channel):
            if compact:
                return {k:report[k] for k in ("status", "total", "done") if k in report}
            return visible_report(report, channel, hidden_paths, hidden_keys)
        running = {key: visible(run if compact else sync_snapshot(run), key) for key, run in RUNNING.items()}
        latest = {key: visible(report, key) for key, report in state["reports"].items()}
        full = {key: visible(report, key) for key, report in state.get("full_reports", {}).items()}
        queued = {key: {"days": run["days"], "run_id": run["run_id"]} for key, run in QUEUED.items()}
        requested = state.get("chatgpt_requested")
        if requested and requested["time"] != RUNNING.get("chatgpt", {}).get("claim"):
            queued["chatgpt"] = {"days": requested["days"], "run_id": requested.get("run_id")}
        login = {**TENCENT_LOGIN, "health": dict(TENCENT_HEALTH)}
    counters = dict.fromkeys((*TITLES, "obsidian"), 0)
    total = 0
    snapshot = note_snapshot()
    for _,_,_,_,kind in snapshot:
        total += 1
        if kind in counters:
            counters[kind] += 1
    return {"vault": VAULT.name, "local_notes": counters["obsidian"], "graph_revision": graph_revision(snapshot, meeting_preferences(state)),
            "transfers": {} if compact else state.get("transfers", {}), "tencent_login": login,
            "file_index":{} if compact else ARTIFACTS.status(), "sources": [
        {"id": key, "name": title, "count": counters[key],
         "interval_minutes": SYNC_INTERVAL_MINUTES if key in INTERVALS or key == "chatgpt" else None,
         **latest.get(key, {"status": "ready" if key != "chatgpt" else "manual",
                                     "message": "等待第一次运行" if key != "chatgpt" else "可手动导入官方导出的记录"}),
         **({"full_report": full[key]} if key in full else {}),
         **({"queued": queued[key]} if key in queued else {}),
         **({"status": "running", "message": "正在检查来源", "progress": running[key]} if key in running else {})}
        for key, title in TITLES.items()], "total": total,
        "conflicts": sum(bool(x.get("conflict")) for x in state["files"].values()),
        "favorites": len(set(state.get("favorites", [])) - hidden_paths),
        "trash": len(hidden_paths)}


def get_note(path):
    p = note_path(path)
    raw = p.read_bytes()
    if len(raw) > MAX_BODY:
        raise ValueError("笔记太大，请在 Obsidian 中打开")
    uri = "obsidian://open?vault=" + quote(VAULT.name, safe="") + "&file=" + quote(path, safe="")
    content = raw.decode("utf-8-sig").replace("\r\n", "\n")
    source_url = ""
    if content.startswith("---\n"):
        meta = content.split("\n---\n", 1)[0]
        match = re.search(r'^source_url: ("[^"\r\n]*")$', meta, re.MULTILINE)
        if match:
            value = json.loads(match[1])
            if value.startswith(("https://", "codex://threads/")) and not any(c.isspace() for c in value):
                source_url = value
    st = p.stat()
    channel = source_from(Path(path))
    front, body = library.unpack(content)
    meta = library.metadata(str(p), st.st_mtime, st.st_size, channel)
    sections = library.select_sections(body, channel, meta["kind"]) if channel != "obsidian" else {}
    with GUARD:
        state = read_state()
    item = state["files"].get(f"{channel}:{front.get('source_id', '')}", {})
    if channel == "tencent" and item.get("path") == path and source_url and source_url == item.get("archived_url"):
        source_url = item.get("latest_url") or source_url
    return {"text": content, "version": checksum(raw), "obsidian": uri, "path": path,
            "sourceUrl": source_url, "source": channel, "mtime": st.st_mtime,
            "synced": item.get("checked"),
            "favorite": path in state.get("favorites", []), "properties": library.properties(front),
            "sections": sections, **meta}


def create_record(payload):
    title = payload.get("title", "")
    text = payload.get("text", "")
    kind = payload.get("kind", "note")
    if not isinstance(title, str) or not title.strip() or not isinstance(text, str) or kind not in ("note", "meeting"):
        raise ValueError("记录标题、正文或类型无效")
    if kind == "meeting":
        when = sources.stamp(payload.get("date"))
        transcript = payload.get("transcript", "")
        if not when or not isinstance(transcript, str):
            raise ValueError("会议时间或逐字稿无效")
        key = "manual-" + secrets.token_hex(16)
        body = sources.sections(("会议信息", sources.meeting_info(when)),
                                ("会议总结", text), ("逐字稿", transcript))
        with GUARD:
            archive("imports", key, title, when, body, "", metadata={"provider": "manual", "record_kind": "meeting"})
            return read_state()["files"]["imports:" + key]["path"]
    folder = payload.get("folder") or ("个人知识" if (VAULT / "个人知识").is_dir() else "")
    if not isinstance(folder, str):
        raise ValueError("无效笔记文件夹")
    title = safe_title(title)
    with GUARD:
        reserved = {item["path"] for item in read_state().get("trash", {}).values()}
        for number in range(1, 1000):
            name = title + (f" {number}" if number > 1 else "") + ".md"
            relative = (Path(folder) / name).as_posix()
            target = note_path(relative)
            if not target.parent.is_dir():
                raise ValueError("不存在的笔记文件夹")
            if relative not in reserved:
                try:
                    with target.open("x", encoding="utf-8") as out:
                        out.write(f"# {title}\n\n{text.strip()}\n")
                    changed_notes()
                    return relative
                except FileExistsError:
                    continue
    raise ValueError("同名笔记过多")


def ingest_records(payload):
    provider = payload.get("provider")
    entries = payload.get("records")
    if provider not in IMPORT_PROVIDERS or not isinstance(entries, list) or not entries or len(entries) > 500:
        raise ValueError("无效渠道或记录批次")
    records = []
    for entry in entries:
        identity, title = entry["id"], entry["title"]
        dt = sources.stamp(entry["time"])
        kind = entry.get("kind", "note")
        url = entry.get("source_url", "")
        if not dt or not isinstance(identity, str) or not identity.strip() or len(identity) > 1024:
            raise ValueError("记录缺少有效 ID 或时间")
        if not isinstance(title, str) or not title.strip() or kind not in ("meeting", "conversation", "note"):
            raise ValueError("记录标题或类型无效")
        fields = [(label, entry.get(key, "")) for key, label in
                  (("summary", "会议总结"), ("todos", "待办"), ("transcript", "逐字稿"), ("content", "原文"))]
        if any(not isinstance(value, str) for _, value in fields):
            raise ValueError("内容字段必须为 Markdown 字符串")
        body = sources.sections(*fields)
        if not body:
            raise ValueError("记录内容不能为空")
        key = provider + "_" + checksum(identity.encode())
        records.append((key, title, dt, body, url, {"provider": provider, "record_kind": kind}))
    run = new_run(None, manual=True)
    # All records are validated before the first write. Each source ID is idempotent.
    for key, title, dt, body, url, metadata in records:
        item = {"id": key, "title": title, "date": dt.isoformat(), "provider": provider}
        wrote = archive("imports", key, title, dt, body, url, metadata=metadata, receipt=item)
        if "path" in item:
            add_import_item(run, key, item, wrote)
    return finish_import("imports", run)


def add_import_item(run, key, item, wrote):
    previous = run["items"].get(key, {})
    if previous.get("wrote") and not wrote:
        item["operation"] = previous.get("operation", "updated")
    item["wrote"] = bool(wrote or previous.get("wrote"))
    item["status"] = "saved" if item["wrote"] else "unchanged"
    run["items"][key] = item


def finish_import(source, run):
    run["direction"] = "import"
    run["total"] = len(run["items"])
    run["changed"] = sum(bool(i["wrote"]) for i in run["items"].values())
    result = sync_snapshot(run)
    at = sources.now().isoformat()
    result.update(phase="finished", status="manual", finished=at, time=at, scanned=run["total"],
                  message=f"导入写入 {run['changed']} 条更新")
    with GUARD:
        state = read_state()
        previous = state["reports"].get(source, {})
        result["last_ok"] = previous.get("last_ok")
        save_transfer(state, source, result)
        state["reports"][source] = result
        save_state(state)
    return {"changed": run["changed"], "run_id": run["run_id"], "scanned": run["total"]}


def note_folders():
    return folders_for(note_snapshot())


@lru_cache(maxsize=1)
def folders_for(snapshot):
    counts = {}
    for _,relative,_,_,_ in snapshot:
        for parent in Path(relative).parents:
            if parent != Path("."):
                key = parent.as_posix()
                counts[key] = counts.get(key, 0) + 1
    return [{"path": path, "count": counts[path]} for path in sorted(counts, key=str.casefold)]


def resolve_wiki(origin, raw):
    p = note_path(origin)
    target = library.reference_target(raw).removesuffix(".md")
    if not target:
        return [{"path": origin, "title": p.stem}]
    for path in (p.parent / (target + ".md"), VAULT / (target + ".md")):
        if path.is_relative_to(VAULT):
            try:
                candidate = note_path(path.relative_to(VAULT).as_posix())
            except ValueError:
                continue
            if candidate.is_file():
                return [{"path": candidate.relative_to(VAULT).as_posix(), "title": candidate.stem}]
    if "/" in target:
        return []
    matches = []
    for path in roots():
        st = path.stat()
        meta = library.metadata(str(path), st.st_mtime, st.st_size, source_from(path.relative_to(VAULT)))
        if target.casefold() in {path.stem.casefold(), *[a.casefold() for a in meta["aliases"]]}:
            matches.append({"path": path.relative_to(VAULT).as_posix(), "title": meta["title"]})
    return matches


def backlinks(origin):
    p = note_path(origin)
    relative = p.relative_to(VAULT).with_suffix("").as_posix()
    st = p.stat()
    meta = library.metadata(str(p), st.st_mtime, st.st_size, source_from(p.relative_to(VAULT)))
    targets = {relative.casefold(), p.stem.casefold(), *[a.casefold() for a in meta["aliases"]]}
    matches = []
    for path in roots():
        if path == p:
            continue
        st = path.stat()
        if targets & library.wiki_targets(str(path), st.st_mtime, st.st_size):
            matches.append({"path": path.relative_to(VAULT).as_posix(), "title": path.stem})
    return matches


def attachment(origin, raw):
    origin = note_path(origin)
    target = library.reference_target(raw)
    mime = mimetypes.guess_type(target)[0]
    if mime not in {"image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"}:
        raise FileNotFoundError(target)
    for candidate in (origin.parent / target, VAULT / target):
        if (candidate.is_relative_to(VAULT) and candidate.resolve() == candidate
                and all(not part.startswith(".") for part in candidate.relative_to(VAULT).parts)
                and candidate.is_file() and candidate.stat().st_size <= MAX_BODY):
            return candidate.read_bytes(), mime
    # Obsidian also resolves a bare attachment name by filename across the vault.
    if "/" not in target:
        matches = [p for p in VAULT.rglob(target) if p.name == target and p.is_file()
                   and p.resolve() == p and all(not x.startswith(".") for x in p.relative_to(VAULT).parts)]
        if len(matches) == 1 and matches[0].stat().st_size <= MAX_BODY:
            return matches[0].read_bytes(), mime
    raise FileNotFoundError(target)


def import_chatgpt(payload):
    if isinstance(payload, dict):
        payload = [payload]
    if not isinstance(payload, list):
        raise ValueError("请选择官方导出的 conversations.json")
    run = new_run(None, manual=True)
    for chat in payload:
        if not isinstance(chat, dict):
            raise ValueError("对话数据格式不正确")
        key = str(chat.get("id") or chat.get("conversation_id") or "")
        if not sources.ID.fullmatch(key):
            continue
        dt = sources.stamp(chat.get("update_time") or chat.get("create_time")) or sources.now()
        messages = chat.get("mapping")
        cursor = chat.get("current_node")
        thread = []
        seen = set()
        outputs = []
        while isinstance(messages, dict) and cursor and cursor not in seen:
            seen.add(cursor)
            node = messages.get(cursor) or {}
            cursor = node.get("parent")
            msg = node.get("message") or {}
            role = (msg.get("author") or {}).get("role")
            if role not in ("user", "assistant") or (msg.get("metadata") or {}).get("is_visually_hidden_from_conversation"):
                continue
            parts = (msg.get("content") or {}).get("parts", [])
            content = "\n\n".join(x for x in parts if isinstance(x, str))
            if role == "assistant":
                outputs.extend(artifacts.output_manifest((msg.get("metadata") or {}).get("attachments")))
                outputs.extend(artifacts.output_manifest(parts))
            if content.strip():
                thread.append(("你" if role == "user" else "ChatGPT", content))
        body = sources.sections(*reversed(thread))
        if body or outputs:
            title = chat.get("title") or "ChatGPT 对话"
            item = {"id": key, "title": title, "date": dt.isoformat()}
            changed = archive("chatgpt", key, title, dt, body or "对话产出物见文件索引。", f"https://chatgpt.com/c/{key}",
                              metadata={"output_files":artifacts.output_manifest(outputs)} if outputs else None,receipt=item)
            if "path" in item:
                add_import_item(run, key, item, changed)
    return finish_import("chatgpt", run)


def relay_chatgpt(payload):
    event = payload.get("event")
    with GUARD:
        state = read_state()
        if event == "start":
            if "chatgpt" in RUNNING:
                return {"busy": True}
            resume_at = sources.stamp(state.get("chatgpt_retry_after"))
            if resume_at and resume_at > sources.now():
                return {"cooldown": True}
            requested = state.get("chatgpt_requested")
            run = new_run(requested["days"] if requested else LOOKBACK_DAYS, bool(requested))
            if requested and requested.get("run_id"):
                run["run_id"] = requested["run_id"]
            run["detail"] = "scanChats"
            RUNNING["chatgpt"] = run
            claim = requested["time"] if requested else None
            run["claim"] = claim
            run["last_activity"] = time.monotonic()
            since = None
            if run["days"] is not None:
                earliest = sources.now().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=run["days"] - 1)
                if not requested:
                    last_ok = sources.stamp(state["reports"].get("chatgpt", {}).get("last_ok"))
                    earliest = min(earliest, last_ok) if last_ok else earliest
                since = earliest.isoformat()
            seen = {}
            for key, stamp in state.get("chatgpt_seen", {}).items():
                entry = state["files"].get(f"chatgpt:{key}-desktop")
                if stamp and entry and note_path(entry["path"]).is_file():
                    seen[key] = stamp
            if requested and requested["days"] is None:
                old = state.get("full_reports", {}).get("chatgpt", {}).get("items", [])
                catalog = {item["id"]: {"id": item["id"], "title": item["title"], "updatedAt": item.get("date")}
                           for item in old if item.get("id")}
                catalog.update(state.get("chatgpt_catalog", {}))
                run["previous"] = list(catalog.values())
            hidden = [key.removeprefix("chatgpt:").removesuffix("-desktop") for key in trashed_keys(state)
                      if key.startswith("chatgpt:") and key.endswith("-desktop")]
            return {"started": run["started"], "since": since, "seen": seen, "hidden": hidden,
                    "priorCount": len(run.get("previous", []))}

        run = RUNNING.get("chatgpt")
        if not run or payload.get("started") != run["started"]:
            raise ValueError("ChatGPT 归档任务已结束")
        run["last_activity"] = time.monotonic()
        if event == "catalog":
            start = payload.get("offset")
            if type(start) is not int or start < 0:
                raise ValueError("无效的归档分页")
            return {"chats": run.get("previous", [])[start:start + 50]}
        if event == "plan":
            catalog = state.setdefault("chatgpt_catalog", {}) if run["manual"] and run["days"] is None else None
            for chat in payload["chats"]:
                key = chat.get("id")
                if not isinstance(key, str) or not sources.ID.fullmatch(key):
                    continue
                date = sources.stamp(chat.get("updatedAt"))
                entry = {"id": key, "title": chat.get("title") or "ChatGPT 对话",
                         "status": "unchanged" if chat.get("cached") else "pending"}
                if date:
                    entry["date"] = date.isoformat()
                archived = state["files"].get(f"chatgpt:{key}-desktop")
                if archived:
                    entry["path"] = archived["path"]
                    if chat.get("cached") and archived.get("sync_result"):
                        entry.update(archived["sync_result"])
                run["items"].setdefault(key, entry)
                if catalog is not None:
                    catalog[key] = {"id": key, "title": entry["title"], "updatedAt": chat.get("updatedAt")}
            if catalog is not None:
                save_state(state)
        elif event == "ready":
            run.update(phase="reading", total=len(run["items"]))
            run.pop("detail", None)
        elif event == "reading":
            if item := run["items"].get(payload.get("key")):
                item["status"] = "reading"
        elif event in ("done", "error", "rate_limited"):
            limited = event == "rate_limited"
            failed = event == "error"
            review = any(item["status"] in REVIEW or item["status"] in ("reading", "pending")
                         for item in run["items"].values())
            message = ("ChatGPT 历史对话读取被限流，进度已保存" if limited else "ChatGPT 桌面归档中断" if failed
                       else "部分 ChatGPT 对话需要处理" if review else "ChatGPT 对话归档已检查")
            status = "limited" if limited else "error" if failed else "partial" if review else "auto"
            report("chatgpt", status, message, run["changed"], len(run["items"]))
            if run["changed"]:
                ARTIFACTS.start(after=True)
            RUNNING.pop("chatgpt")
            requested = state.get("chatgpt_requested")
            if limited:
                state = read_state()
                state["chatgpt_retry_after"] = (sources.now() + timedelta(minutes=SYNC_INTERVAL_MINUTES)).isoformat()
                save_state(state)
            elif not failed and requested and run["claim"] == requested["time"]:
                state = read_state()
                state.pop("chatgpt_retry_after", None)
                retryable = any(item.get("retry") for item in run["items"].values())
                if retryable and requested["days"] is None and requested.get("attempts", 0) < 2:
                    state["chatgpt_requested"]["attempts"] = requested.get("attempts", 0) + 1
                else:
                    state.pop("chatgpt_requested", None)
                    state.pop("chatgpt_catalog", None)
                save_state(state)
        elif event:
            raise ValueError("无效的归档进度事件")
        else:
            return store_chatgpt_snapshot(payload, run, state)
    return {"changed": 0}


def store_chatgpt_snapshot(payload, run, state):
    chat = payload["chat"]
    key, date = chat["id"], sources.stamp(chat["updatedAt"])
    if not isinstance(key, str) or not sources.ID.fullmatch(key) or not date or key not in run["items"]:
        raise ValueError("无效对话")
    if f"chatgpt:{key}-desktop" in trashed_keys(state):
        return {"changed": 0}
    item = run["items"][key]
    store = DATA / "ChatGPT" / (key + ".json")
    snapshot = json.loads(store.read_text(encoding="utf-8")) if store.exists() else {}
    items = snapshot.get("items", {})
    outputs = artifacts.output_manifest([*snapshot.get("files",[]),*artifacts.output_manifest(payload.get("files"))])
    for turn in payload.get("turns", []):
        for order, message in enumerate(turn.get("items", [])):
            role = {"userMessage": "你", "agentMessage": "ChatGPT"}.get(message.get("type"))
            content, item_id = message.get("text", ""), message.get("id")
            if not (role and isinstance(content, str) and content.strip() and isinstance(item_id, str)):
                continue
            previous = items.get(item_id, {})
            truncated = bool(message.get("truncated"))
            if truncated and len(previous.get("text", "")) > len(content):
                continue
            items[item_id] = {"text": content, "role": role, "truncated": truncated,
                              "date": str(turn.get("startedAt") or ""), "order": message.get("order", order)}
    if items or outputs:
        atomic(store, json.dumps({"items": items,"files":outputs}, ensure_ascii=False).encode())
    if not payload.get("final"):
        return {"changed": 0}
    issue = payload.get("issue")
    if issue == "timeout":
        item["retry"] = True
    if not items and not outputs:
        reason = ("ChatGPT 桌面接口无法访问此对话" if issue == "unavailable" else
                  "ChatGPT 桌面接口读取超时" if issue == "timeout" else
                  "ChatGPT 桌面接口读取失败" if issue else "ChatGPT 桌面接口未返回可读正文")
        item.update(status="error" if issue else "empty",
                    reason=reason)
        return {"changed": 0}
    ordered = sorted(items.values(), key=lambda r: (
        sources.stamp(r["date"]) or sources.HISTORY_START, r["order"],
    ))
    sync_result = None
    if issue or any(r["truncated"] for r in ordered):
        sync_result = {"status": "partial", "reason": "部分对话页面读取失败" if issue else "ChatGPT 桌面接口截断了部分消息"}
    chunks = [(r["role"], r["text"] + ("\n\n[此段由 ChatGPT 读取接口截断]" if r["truncated"] else "")) for r in ordered]
    body = "> 由 Codex 桌面端同步可读内容。可通过来源链接查看完整对话。\n\n" + sources.sections(*chunks)
    changed = archive("chatgpt", key + "-desktop", item["title"], date, body, f"https://chatgpt.com/c/{key}",
                      metadata={"output_files":outputs} if outputs else None, sync_result=sync_result)
    run["changed"] += changed
    state = read_state()
    seen = state.setdefault("chatgpt_seen", {})
    if issue:
        seen.pop(key, None)
    else:
        seen[key] = chat["updatedAt"]
    save_state(state)
    item.update(status="saved" if changed else "unchanged", wrote=changed,
                path=state["files"][f"chatgpt:{key}-desktop"]["path"])
    if sync_result:
        item.update(sync_result)
    return {"changed": int(changed)}


def export_parts(kind, key):
    if kind == "record":
        record = get_note(key)
        return record["title"], file_exports.note_parts(record)
    if kind == "file":
        path = ARTIFACTS.file(key)
        return path.stem, file_exports.file_parts(path)
    raise ValueError("无效的导出来源")


class Request(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def send(self, value, status=200, content_type="application/json; charset=utf-8", filename=None):
        if content_type.startswith("application/json"):
            value = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(value)))
        if filename:
            self.send_header("Content-Disposition", "attachment; filename*=UTF-8''"+quote(filename, safe=""))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(value)

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def dispatch(self, method):
        if self.headers.get("Host") not in (HOST, f"localhost:{PORT}"):
            self.send({"error": "无效访问地址"}, 403)
            return
        location = urlsplit(self.path)
        params = parse_qs(location.query)
        get = lambda k, default="": params.get(k, [default])[0]
        try:
            if method == "GET":
                self.get(location.path, get)
            else:
                origin = self.headers.get("Origin")
                if not secrets.compare_digest(self.headers.get("X-Knowledge-Token", ""), TOKEN) or (origin and origin not in (URL, f"http://localhost:{PORT}")):
                    self.send({"error": "请求来源无效，请刷新页面"}, 403)
                    return
                if not self.headers.get("Content-Type", "").startswith("application/json"):
                    self.send({"error": "请求内容类型无效"}, 415)
                    return
                length = int(self.headers.get("Content-Length", 0))
                if not 0 < length <= MAX_BODY:
                    self.send({"error": "请求体为空或超出 32 MB"}, 413)
                    return
                self.post(location.path, json.loads(self.rfile.read(length)))
        except FileNotFoundError:
            self.send({"error": "找不到文件或记录"}, 404)
        except (file_exports.ExportError, sources.SourceError) as exc:
            self.send({"error": str(exc)}, 422)
        except (ValueError, TypeError, KeyError, AttributeError):
            self.send({"error": "数据格式或笔记路径无效"}, 400)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except OSError:
            self.send({"error": "知识库读写失败"}, 500)

    def get(self, route, get):
        static = {"/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
                  "/tokens.css": ("tokens.css", "text/css"), "/app.js": ("app.js", "text/javascript"),
                  "/ui.js": ("ui.js", "text/javascript"), "/i18n.js": ("i18n.js", "text/javascript"),
                  "/connectors.js": ("connectors.js", "text/javascript"),
                  "/model-channels.js": ("model-channels.js", "text/javascript"),
                  "/orbit.js": ("orbit.js","text/javascript"), "/orbit.css": ("orbit.css","text/css"),
                  "/desktop-ui.js": ("desktop-ui.js", "text/javascript"), "/desktop-ui.css": ("desktop-ui.css", "text/css"),
                  "/setup.js": ("setup.js", "text/javascript"), "/files.js": ("files.js", "text/javascript"), "/glass.css": ("glass.css", "text/css"),
                  "/graph.js": ("graph.js", "text/javascript"), "/graph-layout.js": ("graph-layout.js", "text/javascript"),
                  "/graph-inspector.js": ("graph-inspector.js", "text/javascript"), "/graph-painter.js": ("graph-painter.js", "text/javascript"),
                  "/graph-sky.js": ("graph-sky.js", "text/javascript"), "/graph-worker.js": ("graph-worker.js", "text/javascript"),
                  "/contacts.js": ("contacts.js", "text/javascript"), "/contacts-sky.js": ("contacts-sky.js", "text/javascript"),
                  "/contacts-layout.js": ("contacts-layout.js", "text/javascript"),
                  "/opening.js": ("opening.js", "text/javascript"), "/opening.css": ("opening.css", "text/css"),
                  "/contacts.css": ("contacts.css", "text/css"),
                  **{"/sky/"+name+".jpg": ("sky/"+name+".jpg","image/jpeg") for name in ("m74","m104","m13","carina")},
                  "/meetings.js": ("meetings.js", "text/javascript"),
                  "/archive-icon.png": ("archive-icon.png", "image/png"),
                  "/vendor/d3.min.js": ("vendor/d3.min.js", "text/javascript"),
                  "/vendor/markdown-it.min.js": ("vendor/markdown-it.min.js", "text/javascript")}
        if route in static:
            file, mime = static[route]
            self.send((ROOT / "web" / file).read_bytes(),
                      content_type=mime if mime.startswith("image/") else mime + "; charset=utf-8")
        elif route == "/api/connectors":
            self.send(CONNECTORS)
        elif route == "/api/contacts/note":
            self.send(contacts.note(CONTACT_VAULTS, get("path"), get("source")))
        elif route in ("/api/contacts", "/api/contacts/person"):
            network = contacts.network(CONTACTS, contacts.snapshot(CONTACTS))
            if route == "/api/contacts":
                self.send({"revision":network["revision"]} if get("since") == network["revision"] else network)
            else:
                person = next((p for p in network["people"] if p["id"] == get("id")), None)
                if not person:
                    raise FileNotFoundError
                self.send(contacts.person_detail(CONTACT_VAULTS, person))
        elif route == "/api/files":
            self.send(ARTIFACTS.listing(get("q"),get("kind"),get("trash")=="1",int(get("offset","0")),
                                        get("ids")=="1",get("status"),get("note")))
        elif route == "/api/files/detail":
            self.send(ARTIFACTS.detail(get("id")))
        elif route == "/api/files/folders":
            self.send({"folders":ARTIFACTS.folders()})
        elif route == "/api/files/status":
            self.send(ARTIFACTS.status())
        elif route == "/api/files/activity":
            self.send(ARTIFACTS.activity(int(get("batch","0")),int(get("offset","0"))))
        elif route == "/api/export/parts":
            title, parts = export_parts(get("type"),get("key"))
            self.send({"title":title,"parts":[{"id":k,"label":label,"text":value} for k,label,value in parts]})
        elif re.fullmatch(r"/brands/[a-z0-9-]+\.png", route):
            self.send((ROOT / "web" / route[1:]).read_bytes(), content_type="image/png")
        elif route == "/api/transfer":
            source, batch = get("source"), get("id")
            if source not in TITLES or not re.fullmatch(r"[a-f0-9]{24}", batch):
                raise ValueError("无效任务")
            with GUARD:
                state = read_state()
                receipt = json.loads((DATA / "Transfers" / source / (batch + ".json")).read_bytes())
                hidden = {item["path"] for item in state.get("trash", {}).values()}
                receipt = visible_report(receipt, source, hidden, trashed_keys(state))
            self.send(receipt)
        elif route == "/api/agent/source":
            self.send(agent_note(get("path")))
        elif route == "/api/agent/config":
            self.send(vault_chat.settings(DATA))
        elif route == "/api/agent/chats":
            self.send(vault_chat.history(DATA, get("thread") or None))
        elif route == "/api/setup":
            self.send(setup_status())
        elif route == "/api/models":
            try:
                self.send({"running": True, "models": local_setup.models()})
            except sources.SourceError:
                self.send({"running": False, "models": []})
        elif route == "/api/session":
            self.send({"token": TOKEN})
        elif route == "/api/status":
            self.send({"token": TOKEN, **library_status(compact=get("compact") == "1")})
        elif route == "/api/notes":
            self.send(list_notes(get("q")[:300].casefold(), get("source"), max(0, int(get("offset", "0"))),
                                 kind=get("kind"), folder=get("folder"), recent=min(366, max(0, int(get("recent", "0")))),
                                 sort=get("sort"), favorites_only=get("favorites") == "1",selection=get("selection")=="1"))
        elif route == "/api/note":
            self.send(get_note(get("path")))
        elif route == "/api/trash":
            self.send(list_trash())
        elif route == "/api/meetings":
            snapshot = note_snapshot()
            with GUARD:
                prefs = meeting_preferences(read_state())
            revision = graph_revision(snapshot, prefs)
            if not get("path") and get("since") == revision:
                self.send({"revision": revision})
            else:
                self.send({**meeting_view(meeting_index(snapshot, prefs), get("path")), "revision": revision})
        elif route == "/api/graph":
            snapshot = note_snapshot()
            # State is published by atomic rename. A read-only map should not queue behind sync writes.
            preferences = meeting_preferences(read_state())
            revision = graph_revision(snapshot, preferences)
            if get("since") == revision:
                self.send({"revision": revision})
                return
            with GRAPH_LOCK:
                index, pairs = graph_material(snapshot, preferences, VAULT, DATA / "graph-index-v1.json")
            data = relationships.graph_view(index, pairs, folder=get("folder"), focus=get("focus"),
                                            include_isolated=get("isolated") == "1", depth=2 if get("depth") == "2" else 1)
            if get("wire") == "compact":
                data = relationships.compact_graph(data)
            self.send({**data, "revision": revision})
        elif route == "/api/folders":
            self.send({"folders": note_folders()})
        elif route == "/api/resolve":
            self.send({"notes": resolve_wiki(get("path"), get("target")[:500])})
        elif route == "/api/backlinks":
            self.send({"notes": backlinks(get("path"))})
        elif route == "/api/attachment":
            value, content_type = attachment(get("path"), get("target")[:500])
            self.send(value, content_type=content_type)
        elif route == "/api/chatgpt-checkpoints":
            with GUARD:
                state = read_state()
            self.send({"installed": state["installed"], "seen": state.get("chatgpt_seen", {})})
        else:
            self.send({"error": "找不到页面"}, 404)

    def post(self, route, payload):
        if DEMO and route in ("/api/sync", "/api/tencent-auth", "/api/files/scan", "/api/files/folder", "/api/files/add", "/api/setup/login", "/api/chatgpt-snapshot"):
            self.send({"error": "External sources are disabled in the demo workspace."}, 403)
            return
        if route == "/api/agent/config":
            self.send(vault_chat.configure(DATA, payload, atomic))
        elif route == "/api/agent/ask":
            self.send(vault_chat.ask(DATA, payload, agent_snapshot, agent_note, os.getenv("COSMOSELF_PERSONA","")))
        elif route == "/api/setup/check":
            key = payload["source"]
            self.send({"status": local_setup.check_cli(key)} if not DEMO else {"status": "demo"})
        elif route == "/api/setup/harness":
            spec = {"serverName":"cosmoself", "transport":"stdio", **setup_status()["mcp"]}
            overlay = [{"insert":[{"id":"cosmoself-mcp","name":"@deepseek-ai/dsh-mcp-client","config":spec}]}]
            local_key = False
            if model := payload.get("model"):
                providers, use_token = local_setup.harness_provider(model)
                overlay.extend(providers)
                local_key = not use_token
            path = DATA / "cosmoself.patch.yml"
            atomic(path, json.dumps(overlay, ensure_ascii=False, indent=2).encode())
            import shlex
            quoted = ("'" + str(path).replace("'", "''") + "'") if os.name == "nt" else shlex.quote(str(path))
            prefix = ("$env:COSMOSELF_LOCAL_KEY='local'; " if os.name == "nt" else "COSMOSELF_LOCAL_KEY=local ") if local_key else ""
            self.send({"path":str(path), "command":prefix+"dsh web --patch " + quoted})
        elif route == "/api/setup/login":
            local_setup.begin_sign_in(payload["source"], DATA / "Sign-in")
            self.send({"opened": True})
        elif route == "/api/setup/schedule":
            key, value = payload["source"], payload["enabled"]
            if DEMO or key not in local_setup.SCHEDULES or not isinstance(value, bool):
                raise ValueError("Invalid source")
            with GUARD:
                enabled = set(enabled_connections())
                if value:
                    enabled.add(key)
                else:
                    enabled.discard(key)
                atomic(SETTINGS, json.dumps({"enabled": sorted(enabled)}).encode())
            self.send(setup_status())
        elif route == "/api/models/ask":
            note = get_note(payload["path"])
            self.send(local_setup.ask(payload["model"], payload["question"], note["text"], payload.get("language") == "en"))
        elif route == "/api/sync":
            source = payload.get("source")
            days = payload.get("days", LOOKBACK_DAYS)
            if days is not None and (type(days) is not int or days not in LOOKBACK_OPTIONS):
                raise ValueError("无效的同步时间范围")
            if source in INTERVALS:
                requested = [source]
            elif source == "all":
                requested = list(INTERVALS)
            elif source == "chatgpt":
                requested = []
            else:
                raise ValueError("无效来源")
            if source in ("all","chatgpt","codex") and "files" in enabled_connections():
                ARTIFACTS.start(after=True)
            result = start_sync(requested, days, retry_partial=True)
            if source in ("chatgpt", "all"):
                with GUARD:
                    state = read_state()
                    previous = state.get("chatgpt_requested")
                    if not previous or (previous["days"] is not None and
                                        (days is None or days > previous["days"])):
                        state["chatgpt_requested"] = {"days": days, "time": sources.now().isoformat(), "run_id": secrets.token_hex(12)}
                        save_state(state)
                    ticket = state["chatgpt_requested"]
                    if not ticket.get("run_id"):
                        live = RUNNING.get("chatgpt", {})
                        ticket["run_id"] = live["run_id"] if live.get("claim") == ticket["time"] else secrets.token_hex(12)
                        save_state(state)
                    result["runs"]["chatgpt"] = ticket["run_id"]
                result["queued"].append("chatgpt")
            self.send({"ok": True, **result}, 202)
        elif route == "/api/records/manage":
            if payload.get("action") == "trash":
                self.send(trash_records(payload["records"]))
            elif payload.get("action") == "restore":
                self.send(restore_records(payload["ids"]))
            else:
                raise ValueError("无效的记录管理操作")
        elif route == "/api/files/scan":
            self.send(ARTIFACTS.start(),202)
        elif route == "/api/files/manage":
            if payload["action"] not in ("trash","restore"):
                raise ValueError("无效操作")
            self.send(ARTIFACTS.manage(payload["ids"],payload["action"]=="trash"))
        elif route == "/api/files/add":
            self.send(ARTIFACTS.add(payload["path"],payload.get("id")))
        elif route == "/api/files/folder":
            if type(payload.get("enabled")) is not bool:
                raise ValueError("无效的目录状态")
            ARTIFACTS.watch(payload["path"],payload["enabled"])
            self.send({"ok":True})
        elif route == "/api/files/open":
            path = ARTIFACTS.file(payload["id"])
            if payload.get("mode") not in ("preview","reveal"):
                raise ValueError("未知操作")
            desktop_platform.open_document(path, payload["mode"])
            self.send({"ok":True})
        elif route == "/api/export":
            title, parts = export_parts(payload["type"],payload["key"])
            fmt = payload["format"]
            chosen = file_exports.select(parts,payload.get("sections"))
            data = (file_exports.export_file(ARTIFACTS.file(payload["key"]),parts,chosen,fmt)
                    if payload["type"] == "file" else file_exports.convert(title,chosen,fmt))
            self.send(data,content_type=file_exports.FORMATS[fmt],filename=safe_title(title)+"."+fmt)
        elif route == "/api/tencent-auth":
            days = payload.get("days", LOOKBACK_DAYS)
            if days is not None and (type(days) is not int or days not in LOOKBACK_OPTIONS):
                raise ValueError("无效的同步时间范围")
            self.send(authorize_tencent(days), 202)
        elif route == "/api/note":
            path = note_path(payload["path"])
            if not isinstance(payload.get("text"), str):
                raise ValueError("无效内容")
            with GUARD:
                before = path.read_bytes()
                if not secrets.compare_digest(checksum(before), str(payload.get("version", ""))):
                    self.send({"error": "Obsidian 中的笔记已更新。请先保留当前编辑，再重新加载。"}, 409)
                    return
                atomic(path, payload["text"].encode())
                changed_notes()
            self.send(get_note(payload["path"]))
        elif route == "/api/import-chatgpt":
            result = import_chatgpt(payload)
            ARTIFACTS.start(after=True)
            self.send(result)
        elif route == "/api/chatgpt-snapshot":
            self.send(relay_chatgpt(payload))
        elif route == "/api/ingest":
            self.send(ingest_records(payload))
        elif route == "/api/meeting-link":
            if change_meeting_link(payload["remote"], payload["local"], payload["enabled"]):
                self.send({"ok": True})
            else:
                self.send({"error": "该笔记已有手动关联，请先解除之前的对应。"}, 409)
        elif route == "/api/favorite":
            path = note_path(payload["path"])
            if not path.is_file() or not isinstance(payload.get("enabled"), bool):
                raise ValueError("无效笔记或收藏状态")
            with GUARD:
                state = read_state()
                paths = set(state.get("favorites", []))
                path = path.relative_to(VAULT).as_posix()
                if payload["enabled"]:
                    paths.add(path)
                else:
                    paths.discard(path)
                state["favorites"] = sorted(paths)
                save_state(state)
            self.send({"favorite": payload["enabled"]})
        elif route == "/api/create-note":
            self.send(get_note(create_record(payload)), 201)
        elif route == "/api/trash":
            try:
                remove_record(payload["path"], payload["version"])
            except FileExistsError as exc:
                self.send({"error": str(exc)}, 409)
            else:
                self.send({"ok": True})
        elif route == "/api/restore":
            try:
                path = restore_record(payload["id"])
            except FileExistsError:
                self.send({"error": "原位置已有同名文件，请先移动该文件再恢复。"}, 409)
            else:
                self.send({"path": path})
        else:
            self.send({"error": "找不到页面"}, 404)


def main():
    global PORT, HOST, URL
    parser = argparse.ArgumentParser(description="本机 Obsidian 同步服务")
    sub = parser.add_subparsers(dest="command")
    search = sub.add_parser("search")
    search.add_argument("query")
    read = sub.add_parser("read")
    read.add_argument("path")
    export = sub.add_parser("import-chatgpt")
    export.add_argument("file", type=Path)
    adapter = sub.add_parser("import-channel")
    adapter.add_argument("file", type=Path)
    sub.add_parser("relay-chatgpt")
    args = parser.parse_args()
    if not VAULT.is_dir():
        sys.exit("找不到 Obsidian 知识库")
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    if args.command == "search":
        print(json.dumps(list_notes(args.query.casefold(), limit=15), ensure_ascii=False))
    elif args.command == "read":
        print(get_note(args.path)["text"])
    elif args.command in ("import-chatgpt", "import-channel", "relay-chatgpt"):
        if args.command != "relay-chatgpt":
            if args.file.stat().st_size > MAX_BODY:
                sys.exit("导出文件超过 32 MB")
            payload = args.file.read_bytes()
        else:
            payload = sys.stdin.buffer.read(MAX_BODY + 1)
        # Serve mutations through a single process so the scheduled jobs and editor share their lock.
        from http.client import HTTPConnection
        conn = HTTPConnection("127.0.0.1", PORT, timeout=120)
        conn.request("GET", "/api/session")
        token = json.load(conn.getresponse())["token"]
        endpoint = {"import-chatgpt": "/api/import-chatgpt", "import-channel": "/api/ingest",
                    "relay-chatgpt": "/api/chatgpt-snapshot"}[args.command]
        conn.request("POST", endpoint, payload,
                     {"Content-Type": "application/json", "X-Knowledge-Token": token})
        response = conn.getresponse()
        print(response.read().decode())
        sys.exit(response.status >= 400)
    else:
        with GUARD:
            if not SETTINGS.exists():
                atomic(SETTINGS, json.dumps({"enabled": enabled_connections()}).encode())
            state = read_state()
            recover_trash(state)
            for channel, result in state.get("reports", {}).items():
                if result.get("started") and result.get("finished") and not state.get("transfers", {}).get(channel):
                    save_transfer(state, channel, result)
            save_state(state)
            resume = [key for key in state.get("full_pending", {}) if key in INTERVALS and key in enabled_connections()]
        try:
            listener = ThreadingHTTPServer(("127.0.0.1", PORT), Request)
        except OSError:
            if not PORT or not os.getenv("COSMOSELF_DESKTOP"):
                raise
            listener = ThreadingHTTPServer(("127.0.0.1", 0), Request)
        with listener as server:
            PORT = server.server_port
            HOST = f"127.0.0.1:{PORT}"
            URL = f"http://{HOST}"
            if DEMO and os.getenv("COSMOS_DEMO_LANGUAGE") in ("zh", "en"):
                marker = DATA / ".persona-initialized"
                if not marker.exists():
                    for document in sorted((DATA / "Files").iterdir()):
                        ARTIFACTS.add(str(document))
                    ingest_records(json.loads((DATA / "imports.json").read_text(encoding="utf-8")))
                    atomic(marker, b"1")
            try:
                TENCENT_HEALTH.update(json.loads((DATA/"tencent-health.json").read_bytes()))
            except (FileNotFoundError,ValueError):
                pass
            if resume:
                start_sync(resume, None, retry_partial=True,scheduled=True)
            threading.Thread(target=schedule, daemon=True).start()
            if os.getenv("COSMOSELF_DESKTOP"):
                print(json.dumps({"desktop_port": PORT}), flush=True)
            print(f"知识同步管理台 {URL}", flush=True)
            server.serve_forever()


if __name__ == "__main__":
    main()
