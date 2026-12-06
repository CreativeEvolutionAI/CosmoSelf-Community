"""Read local Codex conversations through the App Server without resuming threads."""
import json
import queue
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

from sources import ID, SourceError, stamp

ENV_CONTEXT = re.compile(r"(?s)<environment_context>.*?</environment_context>")


class AppServer:
    def __enter__(self):
        command = shutil.which("codex")
        if not command:
            raise SourceError("未找到本机 Codex CLI")
        self.inbox = queue.Queue()
        self.request_id = 0
        self.process = subprocess.Popen(
            [command, "app-server", "--stdio", "-c", "analytics.enabled=false"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            text=True, encoding="utf-8", bufsize=1,
        )
        threading.Thread(target=self.read_responses, daemon=True).start()
        try:
            self.request("initialize", {"clientInfo": {"name": "archive-sync", "version": "1.0"}})
            self.send({"method": "initialized"})
        except Exception:
            self.close()
            raise
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self):
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=4)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        self.process.stdin.close()

    def read_responses(self):
        try:
            with self.process.stdout as stream:
                for line in stream:
                    try:
                        value = json.loads(line)
                    except ValueError:
                        continue
                    if isinstance(value, dict) and "id" in value and ("result" in value or "error" in value):
                        self.inbox.put(value)
        finally:
            self.inbox.put(None)

    def send(self, value):
        try:
            self.process.stdin.write(json.dumps(value, ensure_ascii=False) + "\n")
            self.process.stdin.flush()
        except (BrokenPipeError, ValueError):
            raise SourceError("Codex App Server 已断开") from None

    def request(self, method, args):
        self.request_id += 1
        self.send({"id": self.request_id, "method": method, "params": args})
        deadline = time.monotonic() + 45
        while True:
            try:
                reply = self.inbox.get(timeout=max(0, deadline - time.monotonic()))
            except queue.Empty:
                raise SourceError("Codex 会话读取超时") from None
            if reply is None:
                raise SourceError("Codex App Server 已退出")
            if reply["id"] != self.request_id:
                continue
            if "error" in reply:
                code = reply["error"].get("code")
                number = str(code) if isinstance(code, int) else "未知"
                raise SourceError(f"Codex {method} 查询失败（{number}）")
            if not isinstance(reply.get("result"), dict):
                raise SourceError("Codex 返回了无效的会话响应")
            return reply["result"]

    def pages(self, method, args):
        cursor = None
        seen = set()
        while True:
            result = self.request(method, {**args, **({"cursor": cursor} if cursor else {})})
            rows = result.get("data")
            if not isinstance(rows, list):
                raise SourceError("Codex 返回了无效的会话列表")
            yield rows
            cursor = result.get("nextCursor")
            if not cursor:
                return
            if not isinstance(cursor, str) or cursor in seen:
                raise SourceError("Codex 会话分页游标无效")
            seen.add(cursor)


def file_mark(thread):
    # updatedAt can change when a turn starts. File mtime/size also catch its later final reply.
    raw = thread.get("path")
    if not raw:
        return None
    try:
        path = Path(raw)
        if not path.is_file():
            return None
        st = path.stat()
    except OSError:
        return None
    return f"codex-app-v1:{thread.get('updatedAt')}:{st.st_mtime_ns}:{st.st_size}"


def user_text(item):
    # Desktop's ambient workspace instructions are separate from the user's chat text.
    parts = []
    for entry in item.get("content") or ():
        value = entry.get("text")
        if not isinstance(value, str):
            continue
        value = ENV_CONTEXT.sub("", value).strip()
        if value.startswith("# AGENTS.md instructions") and "<INSTRUCTIONS>" in value:
            value = value.partition("</INSTRUCTIONS>")[2].strip()
        if value:
            parts.append(value)
    return "\n\n".join(parts)


def messages_for_turn(turn):
    if turn.get("status") != "completed":
        return []
    reached = stamp(turn.get("completedAt")) or stamp(turn.get("startedAt"))
    if reached is None:
        return []
    displayed_at = stamp(turn.get("startedAt")) or reached
    messages = []
    for item in turn.get("items") or ():
        role = item.get("type")
        if role == "userMessage":
            value = user_text(item)
            label = "你"
        elif role == "agentMessage" and item.get("phase") in ("final_answer", "finalAnswer", None):
            value = item.get("text")
            label = "Codex"
        else:
            continue
        if isinstance(value, str) and value.strip():
            if messages and (label, value) == messages[-1][1:]:
                continue
            messages.append((displayed_at, label, value))
    return messages


def eligible(thread):
    source = thread.get("source")
    return (thread.get("threadSource") in (None, "user") and not thread.get("ephemeral")
            and not thread.get("parentThreadId")
            and not (isinstance(source, dict) and "subagent" in source)
            and isinstance(thread.get("id"), str) and ID.fullmatch(thread["id"]))


def sync(cutoff, checkpoint, emit, on_error, progress):
    checked = {}
    with AppServer() as rpc:
        for archived in (False, True):
            for page in rpc.pages("thread/list", {"limit": 40, "archived": archived, "sortKey": "updated_at"}):
                for thread in page:
                    updated = stamp(thread.get("updatedAt"))
                    if not eligible(thread) or (cutoff and updated and updated < cutoff) or thread["id"] in checked:
                        continue
                    checked[thread["id"]] = thread
                if cutoff and page and (last := stamp(page[-1].get("updatedAt"))) and last < cutoff:
                    break
        progress("reading", 0, len(checked), entries=[
            (key, thread.get("name") or thread.get("preview") or "Codex 对话", stamp(thread.get("updatedAt")))
            for key, thread in checked.items()])
        for i, (key, thread) in enumerate(checked.items(), 1):
            outcome = "unfinished"
            reason = None
            try:
                progress("reading", i - 1, len(checked), key=key, outcome="reading")
                mark = file_mark(thread)
                if mark is not None and checkpoint(key, mark):
                    continue
                turns = [turn for batch in rpc.pages("thread/turns/list", {
                    "threadId": key, "limit": 8, "itemsView": "full",
                }) for turn in batch]
                entries = [(turn, messages_for_turn(turn)) for turn in reversed(turns)]
                entries = [(turn, messages) for turn, messages in entries if messages]
                if not entries:
                    outcome = "empty"
                    continue
                messages = [message for _, conversation in entries for message in conversation]
                latest = entries[-1][0]
                moment = stamp(latest.get("completedAt")) or messages[-1][0]
                title = thread.get("name") or next((v.splitlines()[0] for _, r, v in messages if r == "你"), "Codex 对话")
                body = "\n\n".join(f"## {role} · {date:%m-%d %H:%M}\n\n{value}"
                                   for date, role, value in messages)
                emit(key, title, moment, body, f"codex://threads/{key}", mark)
            except SourceError as exc:
                reason = str(exc)
                outcome = "error"
                on_error(reason)
            finally:
                progress("reading", i, len(checked), key=key, outcome=outcome, reason=reason)
    return len(checked)
