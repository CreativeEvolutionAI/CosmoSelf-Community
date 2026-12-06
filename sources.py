import json
import re
import shutil
import subprocess
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from html import unescape
from itertools import islice
from pathlib import Path

SHANGHAI = timezone(timedelta(hours=8))
SOURCES = {"codex": "Codex", "chatgpt": "ChatGPT", "lark": "飞书会议", "tencent": "腾讯会议"}
ID = re.compile(r"[a-zA-Z0-9_-]{4,128}")
HISTORY_START = datetime(2016, 1, 1, tzinfo=SHANGHAI)
PARTIAL_RECHECK_SECONDS = 25 * 60


class SourceError(Exception):
    pass


class AuthorizationRequired(SourceError):
    pass


class SourceLimited(SourceError):
    pass


def tencent_credentials():
    """The CLI checks user-info, rotates expiring credentials and reloads its saved session."""
    command = shutil.which("tmeet")
    if not command:
        raise SourceError("未找到腾讯会议 CLI")
    try:
        result = subprocess.run([command, "auth", "status"], capture_output=True, text=True,
                                errors="replace", timeout=45)
    except subprocess.TimeoutExpired:
        raise SourceError("检查腾讯授权时网络超时，下轮会重试") from None
    output = result.stdout + result.stderr
    if re.search(r"not logged in|session has expired|refresh.?token:\s*expired|invalid_grant", output, re.I):
        raise AuthorizationRequired("腾讯会议需要在官方页面重新确认授权")
    if result.returncode:
        raise SourceError("腾讯会议暂时无法检查授权，下轮会重试")
    expiries = {}
    for label, key in (("AccessToken", "access_until"), ("RefreshToken", "refresh_until")):
        match = re.search(label + r":\s*valid\s*\(expires at ([\d-]+ [\d:]+)", output, re.I)
        if match:
            expiries[key] = datetime.fromisoformat(match[1]).astimezone(SHANGHAI).isoformat()
    if "access_until" not in expiries:
        raise SourceError("腾讯会议未能确认访问凭证，稍后会重新连接")
    return {**expiries, "checked": now().isoformat()}


def now():
    return datetime.now(SHANGHAI)


def stamp(value):
    try:
        if isinstance(value, (int, float)) or str(value).isdigit():
            n = float(value)
            return datetime.fromtimestamp(n / 1000 if n > 1e11 else n, SHANGHAI)
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return dt.replace(tzinfo=dt.tzinfo or SHANGHAI).astimezone(SHANGHAI)
    except (ValueError, OverflowError, OSError):
        return None


def markdown(value):
    if not value:
        return ""
    if isinstance(value, str):
        return value.strip()
    return "```json\n" + json.dumps(value, ensure_ascii=False, indent=2) + "\n```"


def sections(*parts):
    return "\n\n".join(f"## {label}\n\n{body}" for label, value in parts if (body := markdown(value)))


def run(tool, *args, cwd=None):
    command = shutil.which(tool)
    if not command:
        raise SourceError(f"未找到 {tool}")
    try:
        result = subprocess.run([command, *args], capture_output=True, encoding="utf-8", errors="replace",
                                timeout=40, cwd=cwd)
    except subprocess.TimeoutExpired:
        raise SourceError(f"{tool} 请求超时") from None
    try:
        reply = json.loads(result.stdout if result.returncode == 0 else result.stderr)
    except ValueError:
        diagnostic = result.stderr or result.stdout
        if tool == "tmeet" and args[1] == "smart-minutes" and "未生成" in diagnostic:
            raise SourceError("腾讯会议尚未生成智能纪要") from None
        if re.search(r"user config is empty|no credential|please (?:re-)?login|not logged in|"
                     r"(?:access|refresh)[ _]?token.{0,30}(?:invalid|expired)|invalid_grant|session has expired|重新登录|登录状态已过期", diagnostic, re.I):
            raise AuthorizationRequired("腾讯会议本机授权已失效，请重新登录" if tool == "tmeet"
                                        else "飞书 CLI 用户授权缺失或已失效") from None
        if tool == "tmeet":
            if re.search(r"没有权限|无权限|暂无权限|无权|权限不足|permission denied|forbidden", diagnostic, re.I):
                raise SourceError("当前账号没有该腾讯会议产物的读取权限") from None
            if re.search(r"未生成|转写不存在|没有转写|录制文件不存在|录制已删除|录制不存在", diagnostic):
                raise SourceError("腾讯会议产物尚未生成或已失效") from None
            if code := re.search(r'"error_code"\s*:\s*(\d+)', diagnostic):
                if code[1] == "500246":
                    raise SourceLimited("腾讯会议 CLI 调用额度已达上限") from None
                raise SourceError(f"腾讯会议 {args[1]} 查询失败（{code[1]}）") from None
        raise SourceError(f"{tool} {args[0]} 返回了无法读取的结果（{result.returncode}）") from None
    if tool == "lark-cli":
        if reply.get("ok") is not True:
            error = reply.get("error", {})
            if error.get("type") in ("authentication", "authorization"):
                scopes = [s for s in error.get("missing_scopes", []) if re.fullmatch(r"[\w:.]+", s)]
                suffix = " · " + "、".join(scopes) if scopes else ""
                raise AuthorizationRequired("飞书 CLI 用户授权缺失或已失效" + suffix)
            raise SourceError(f"飞书 {args[1]} 查询失败（{error.get('code', result.returncode)}）")
    elif result.returncode or reply.get("code") not in (None, 0) or not isinstance(reply.get("data"), dict):
        detail = reply.get("error_info") or {}
        diagnostic = " ".join(str(reply.get(k) or "") for k in ("message", "msg", "error")) + " " + str(detail)
        if re.search(r"no credential|please (?:re-)?login|not logged in|(?:access|refresh)[ _]token.{0,24}(?:invalid|expired)|重新登录|登录状态已过期", diagnostic, re.I):
            raise AuthorizationRequired("腾讯会议本机授权已失效，请重新登录")
        if "500246" in {str(reply.get("code")), str(detail.get("error_code") if isinstance(detail, dict) else "")}:
            raise SourceLimited("腾讯会议 CLI 调用额度已达上限")
        raise SourceError(f"腾讯会议 {args[1]} 查询失败（{reply.get('code', result.returncode)}）")
    return reply.get("data") or {}


def paginated(fetch, rows, cursor):
    token = None
    seen = set()
    while True:
        response = fetch(token)
        yield from response.get(rows) or []
        next_token = response.get(cursor)
        if not response.get("has_more", bool(next_token)):
            return
        token = next_token
        if not token or token in seen:
            raise SourceError("来源返回了无效的分页游标")
        seen.add(token)



def date_bounds(cutoff, precision="seconds", *, end=None):
    return ["--start", cutoff.isoformat(timespec=precision),
            "--end", (end or now()).isoformat(timespec=precision)]


def indexed_lark_rows(fetch, start, end, cap):
    # The search index can stop at a fixed result count for one query.
    rows = list(fetch(start, end))
    if len(rows) >= cap and end - start > timedelta(minutes=2):
        middle = start + (end - start) / 2
        yield from indexed_lark_rows(fetch, middle, end, cap)
        yield from indexed_lark_rows(fetch, start, middle, cap)
    else:
        yield from rows


def lark_call(*args, cwd=None):
    return run("lark-cli", *args, "--as", "user", "--format", "json", cwd=cwd)


def temporary_text(root, name):
    if not name:
        return ""
    root = Path(root).resolve()
    path = (root / name).resolve()
    if not path.is_relative_to(root):
        raise SourceError("飞书逐字稿路径异常")
    return path.read_text(encoding="utf-8")


def minutes_artifacts(token, *, owner=None):
    metadata = lark_call("minutes", "minutes", "get",
                         "--params", json.dumps({"minute_token": token})).get("minute") or {}
    if owner and metadata.get("owner_id") != owner:
        return None
    with tempfile.TemporaryDirectory(prefix="knowledge-lark-") as folder:
        reply = lark_call("minutes", "+detail", "--minute-tokens", token, "--summary", "--todo",
                          "--transcript", "--output-dir", "./out", cwd=folder)
        detail = next(iter(reply.get("minutes") or []), {})
        artifacts = detail.get("artifacts") or {}
        transcript = temporary_text(folder, artifacts.get("transcript_file"))
    return (detail.get("title") or metadata.get("title"), stamp(metadata.get("create_time")),
            metadata.get("url") or f"https://www.feishu.cn/minutes/{token}",
            {"会议总结": artifacts.get("summary"), "待办": artifacts.get("todos"), "逐字稿": transcript})


def doc_content(token):
    result = lark_call("docs", "+fetch", "--api-version", "v2", "--doc", token, "--doc-format", "markdown")
    doc = result.get("document") or {}
    return doc.get("content") or ""


def note_sections(body):
    # These embedded blocks link to Feishu's native viewer. The transcript is fetched separately.
    text = re.sub(r"<(?:whiteboard|vc-transcribe-tab)\b[^>]*>(?:</(?:whiteboard|vc-transcribe-tab)>)?", "", body)
    todo = re.search(r"(?m)^#{1,6}[ \t]+(?:待办(?:事项)?|行动项|Action items)[：:]?[ \t]*$", text)
    if not todo:
        return text.strip(), ""
    level = len(todo[0]) - len(todo[0].lstrip("#"))
    rest = text[todo.end():]
    following = re.search(rf"(?m)^#{{1,{level}}}[ \t]+\S", rest)
    end = following.start() if following else len(rest)
    return (text[:todo.start()] + rest[end:]).strip(), rest[:end].strip()


def note_artifacts(key, on_error):
    note = lark_call("note", "+detail", "--note-id", key).get("note") or {}
    primary = note.get("note_doc_token")
    summary, todos, transcript = "", "", ""
    if primary:
        try:
            summary, todos = note_sections(doc_content(primary))
        except SourceError as exc:
            on_error(str(exc))
    try:
        if note.get("note_display_type") == "unified":
            with tempfile.TemporaryDirectory(prefix="knowledge-lark-") as folder:
                lark_call("note", "+transcript", "--note-id", key, "--output", "./transcript.md", cwd=folder)
                transcript = temporary_text(folder, "./transcript.md")
        elif note.get("verbatim_doc_token"):
            transcript = doc_content(note["verbatim_doc_token"])
    except (SourceError, OSError) as exc:
        on_error(str(exc) if isinstance(exc, SourceError) else "飞书智能纪要逐字稿无法读取")
    link = f"https://www.feishu.cn/docx/{primary}" if primary else ""
    return link, {"会议总结": summary, "待办": todos, "逐字稿": transcript}


def display_title(row, fallback):
    title = row.get("topic") or row.get("subject") or row.get("title") or row.get("display_info")
    if isinstance(title, str):
        return re.sub(r"\s+", " ", unescape(re.sub(r"</?em[^>]*>", "", title))).strip() or fallback
    return fallback


def meeting_info(when, end=None):
    lines = [f"- 开始：{when:%Y-%m-%d %H:%M %Z}"] if when else []
    if end:
        lines.append(f"- 结束：{end:%Y-%m-%d %H:%M %Z}")
    return "\n".join(lines)


def lark_user_id():
    command = shutil.which("lark-cli")
    if not command:
        raise SourceError("未找到 lark-cli")
    try:
        result = subprocess.run([command, "auth", "status", "--json"], capture_output=True,
                                encoding="utf-8", timeout=15)
        identity = json.loads(result.stdout).get("identities", {}).get("user", {})
    except (ValueError, subprocess.TimeoutExpired):
        raise SourceError("无法检查飞书本机登录身份") from None
    user_id = identity.get("openId") or ""
    if result.returncode or not identity.get("available") or not re.fullmatch(r"ou_[\w-]+", user_id):
        raise AuthorizationRequired("请登录飞书 CLI 用户账号")
    return user_id


def lark_personal_search(domain, field, user_id, start, end):
    def fetch(lo, hi):
        def page(cursor):
            return lark_call(domain, "+search", field, user_id, *date_bounds(lo, end=hi),
                             "--page-size", "30", *(["--page-token", cursor] if cursor else []))
        return paginated(page, "items", "page_token")
    return indexed_lark_rows(fetch, start, end, 150 if domain == "vc" else 50)


LARK_ARTIFACTS = ("会议总结", "待办", "逐字稿")


def lark_has_content(value):
    if isinstance(value, dict):
        if value.get("error") or "error_code" in value or value.get("ok") is False:
            return False
        return any(lark_has_content(v) for k, v in value.items()
                   if k not in {"status", "code", "message", "id", "url", "token", "time", "speaker"})
    if isinstance(value, (tuple, list)):
        return any(lark_has_content(piece) for piece in value)
    if not isinstance(value, str):
        return False
    for line in value.splitlines():
        line = re.sub(r"<[^>]*>|!?\[[^\]]*\]\([^)]*\)|https?://\S+", "", line.strip())
        if line.startswith(("#", "```", "~~~", ">")):
            continue
        text = line.strip(" —-*_：:。.!！[]()（）	")
        if (any(c.isalnum() for c in text) and not
                re.fullmatch(r"(?:暂无|没有|无|未生成|未返回|飞书未返回)(?:可读的?)?(?:内容|会议总结|会议纪要|逐字稿|待办事项|待办|数据|会议总结、逐字稿)?|N/A|None|null",
                             text, flags=re.I)
                and not re.search(r"查询失败|读取失败|暂无权限|未找到(?:录制|逐字稿)", text)):
            return True
    return False


def lark_archive_has_content(body):
    headings = list(re.finditer(r"(?m)^## ([^\n]+)\s*$", body))
    for i, heading in enumerate(headings):
        if heading[1].strip() not in LARK_ARTIFACTS:
            continue
        end = headings[i + 1].start() if i + 1 < len(headings) else len(body)
        piece = body[heading.end():end].strip()
        if piece.startswith("```json") and piece.endswith("```"):
            try:
                piece = json.loads(piece[7:-3])
            except ValueError:
                continue
        if lark_has_content(piece):
            return True
    return False


def lark(cutoff, checkpoint, emit, on_error, progress, existing):
    start, end = cutoff or HISTORY_START, now()
    user_id = lark_user_id()
    meetings, tokens, issues, seen = {}, set(), [], set()
    mark = "lark-artifacts-v4"

    progress("listing", 0, None, detail="scanMeetings")
    for field in ("--organizer-ids", "--participant-ids"):
        try:
            entries = lark_personal_search("vc", field, user_id, start, end)
            while batch := list(islice(entries, 30)):
                ids = list(dict.fromkeys(str(row["id"]) for row in batch if str(row.get("id", "")).isdigit()
                                         and str(row["id"]) not in seen))
                if not ids:
                    continue
                result = lark_call("vc", "+detail", "--meeting-ids", ",".join(ids))
                for row in result.get("meetings") or []:
                    meeting_id = str(row.get("meeting_id") or "")
                    if meeting_id not in ids or meeting_id in seen:
                        continue
                    seen.add(meeting_id)
                    token, note = str(row.get("minute_token") or ""), str(row.get("note_id") or "")
                    if not (ID.fullmatch(token) or ID.fullmatch(note)) or not stamp(row.get("start_time")):
                        continue
                    alternatives = [f"meeting-{meeting_id}"]
                    if ID.fullmatch(note):
                        alternatives.append(f"note-{note}")
                    if ID.fullmatch(token):
                        if token in tokens:
                            continue
                        alternatives.append(token)
                        tokens.add(token)
                    key = next((key for key in reversed(alternatives) if key in existing), alternatives[-1])
                    meetings[key] = row
        except SourceError as exc:
            issues.append(exc)

    progress("listing", 0, None, detail="scanMinutes")
    try:
        for row in lark_personal_search("minutes", "--owner-ids", user_id, start, end):
            token = str(row.get("token") or row.get("minute_token") or "")
            if ID.fullmatch(token) and token not in tokens:
                meetings.setdefault(token, {**row, "minute_token": token})
    except SourceError as exc:
        issues.append(exc)
    if len(issues) == 3 and not meetings:
        raise next((issue for issue in issues if isinstance(issue, AuthorizationRequired)), issues[0])
    for issue in issues:
        on_error(str(issue))

    def process(key, row):
        note, token = row.get("note_id"), row.get("minute_token")
        title = display_title(row, "飞书会议")
        when = stamp(row.get("start_time"))
        record = (title, when)
        if (checkpoint(key, mark, max_age=8 * 3600, record=record)
                or checkpoint(key, mark + ":partial", max_age=PARTIAL_RECHECK_SECONDS, record=record)):
            return True
        end_time = stamp(row.get("end_time"))
        meeting = bool(row.get("meeting_id"))
        metadata = {k: str(row[k]) for k in ("meeting_id", "note_id", "minute_token") if row.get(k)}
        if not meeting:
            metadata["source_date_kind"] = "minutes_created"
        if end_time:
            metadata["end_time"] = end_time.isoformat()
        link, pieces = "", {}
        if note:
            try:
                link, pieces = note_artifacts(note, lambda _message: None)
                pieces = {label: value for label, value in pieces.items() if lark_has_content(value)}
            except (SourceError, OSError):
                pass
        if token and any(label not in pieces for label in LARK_ARTIFACTS):
            try:
                result = minutes_artifacts(token, owner=None if meeting else user_id)
                if result:
                    name, created, minutes_link, artifacts = result
                    title, when, link = row.get("topic") or name or title, when or created, minutes_link or link
                    pieces.update({label: value for label, value in artifacts.items()
                                   if label not in pieces and lark_has_content(value)})
            except (SourceError, OSError):
                pass
        if not pieces or not when:
            return False
        missing = [label for label in ("会议总结", "逐字稿") if label not in pieces]
        reason = "飞书未返回" + "、".join(missing) if missing else ""
        info = ("会议信息", meeting_info(when, end_time)) if meeting else ("妙记信息", f"- 创建时间：{when:%Y-%m-%d %H:%M %Z}")
        emit(key, title, when, sections(info, *pieces.items(), ("同步说明", reason)),
             link, mark + (":partial" if reason else ""), metadata=metadata, reason=reason)
        return True

    progress("reading", 0, None, detail="scanLarkContent")
    accepted = 0
    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs = [pool.submit(process, key, row) for key, row in meetings.items()]
        for result in as_completed(jobs):
            try:
                accepted += bool(result.result())
            except (SourceError, OSError, ValueError):
                on_error("一条飞书记录未能写入本机")
    progress("reading", accepted, accepted)
    return accepted


def tencent_rows(group, action, field, start, end, window, on_error):
    while end > start:
        lo = max(start, end - timedelta(days=window))
        bounds = date_bounds(lo, "minutes", end=end)

        def fetch(token):
            return run("tmeet", group, action, *bounds, "--page-size", "30",
                       *(["--page-token", token] if token else []))

        try:
            yield from paginated(fetch, field, "next_page_token")
        except (AuthorizationRequired, SourceLimited):
            raise
        except SourceError as exc:
            on_error(str(exc))
        end = lo


def tencent(cutoff, checkpoint, emit, on_error, progress):
    end = (now() + timedelta(minutes=1)).replace(second=0, microsecond=0)
    start = cutoff or datetime(2019, 1, 1, tzinfo=SHANGHAI)
    # The dated recording and Yuanbao searches accept at most the past year.
    year_ago = (end - timedelta(days=365)) + timedelta(minutes=2)
    jobs, meetings, identities, listed = {}, {}, {}, set()
    mark = "tencent-artifacts-v4"
    stop = threading.Event()

    def add_record(record, item, *, meeting=None):
        file_id = str(item.get("record_file_id") or "")
        if not ID.fullmatch(file_id):
            return False
        if file_id not in jobs:
            jobs[file_id] = {"record": record, "item": item, "file_id": file_id,
                             "meeting": meeting or {}, "minutes": {}}
        elif meeting:
            jobs[file_id]["meeting"] = meeting
        return True

    def discovery(entries, detail):
        progress("listing", 0, None, entries=entries, detail=detail)

    def job_entry(key, job):
        row, item, meeting = job["record"], job["item"], job["meeting"]
        title = display_title(meeting or row or item, "腾讯会议")
        when = stamp(item.get("record_start_time") or meeting.get("start_time") or row.get("media_start_time"))
        return key, title, when

    discovery([], "scanRecords")
    for row in tencent_rows("record", "list", "record_meetings", max(start, year_ago), end, 30, on_error):
        discovered = []
        for item in row.get("record_files") or []:
            if add_record(row, item):
                key = str(item["record_file_id"])
                discovered.append(job_entry(key, jobs[key]))
        discovery(discovered, "scanRecords")

    discovery([], "scanMeetings")
    for row in tencent_rows("meeting", "list-ended", "meeting_info_list", start, end, 89, on_error):
        raw_id = str(row.get("meeting_id") or "")
        instance = str(row.get("sub_meeting_id") or raw_id)
        if not ID.fullmatch(instance) or instance in meetings:
            continue
        meetings[instance] = row
        candidates = identities.setdefault(raw_id, [])
        candidates.append(instance)
        for item in row.get("records") or []:
            if add_record(row, item, meeting=row):
                file_id = str(item["record_file_id"])
                listed.add(instance)
                discovery([job_entry(file_id, jobs[file_id])], "scanMeetings")

    # Some time-range recording results omit the meeting occurrence identifier.
    for file_id, job in jobs.items():
        if job["meeting"]:
            continue
        row = job["record"]
        candidates = identities.get(str(row.get("meeting_id") or ""), [])
        if len(candidates) == 1:
            instance = candidates[0]
            job["meeting"] = meetings[instance]
            listed.add(instance)

    for instance, row in meetings.items():
        if instance in listed:
            continue
        key = f"meeting-{instance}"
        jobs[key] = {"meeting": row, "record": {}, "item": {}, "file_id": "", "minutes": {}}
        discovery([job_entry(key, jobs[key])], "scanMeetings")

    by_meeting = {}
    for key, job in jobs.items():
        row = job["meeting"]
        job["minutes"].update({str(entry["minute_id"]): entry for entry in row.get("minutes") or []
                               if entry.get("minute_id")})
        raw_id = str(row.get("meeting_id") or job["record"].get("meeting_id") or "")
        if raw_id:
            by_meeting.setdefault(raw_id, []).append(key)

    discovery([], "scanMinutes")
    for row in tencent_rows("minutes", "search", "minutes", max(start, year_ago), end, 364, on_error):
        identifier = str(row.get("minute_id") or "")
        if not ID.fullmatch(identifier):
            continue
        keys = by_meeting.get(str(row.get("meeting_id") or ""), [])
        exact = [key for key in keys if identifier in jobs[key]["minutes"]]
        if exact:
            keys = exact
        elif len(keys) > 1:
            moment = stamp(row.get("minute_start_time"))
            close = [key for key in keys if (d := job_entry(key, jobs[key])[2]) and moment
                     and abs((moment - d).total_seconds()) < 600]
            keys = close[:1]
        if not keys:
            key = f"minute-{identifier}"
            jobs.setdefault(key, {"record": row, "item": {"record_start_time": row.get("minute_start_time")},
                                  "meeting": {}, "file_id": "", "minutes": {}})
            keys = [key]
            discovery([job_entry(key, jobs[key])], "scanMinutes")
        for key in keys:
            jobs[key]["minutes"][identifier] = row

    def process(key, job):
        if stop.is_set():
            return
        progress("reading", 0, len(jobs), key=key, outcome="reading")
        _, title, when = job_entry(key, job)
        row, item, meeting = job["record"], job["item"], job["meeting"]
        file_id = job["file_id"]
        raw_id = str(meeting.get("meeting_id") or row.get("meeting_id") or "")
        sub_id = str(meeting.get("sub_meeting_id") or "")
        end_time = stamp(meeting.get("end_time") or item.get("record_end_time"))
        known_minutes = job["minutes"]
        fingerprint = f"{mark}:{end_time or ''}:{file_id}:{','.join(sorted(known_minutes))}"
        if (checkpoint(key, fingerprint, max_age=8 * 3600)
                or checkpoint(key, fingerprint + ":partial", max_age=PARTIAL_RECHECK_SECONDS)):
            return
        pieces, messages = {}, []
        link = item.get("sharing_url") or item.get("url") or ""
        permission = item.get("permission_status")
        if file_id and permission in ("can_apply", "closed"):
            messages.append("当前账号没有该录制的读取权限")
        elif file_id:
            for label, command, extra in (
                ("会议纪要", "smart-minutes", []),
                ("逐字稿", "transcript-get", ["--meeting-id", raw_id] if raw_id else []),
            ):
                try:
                    data = run("tmeet", "record", command, "--record-file-id", file_id, *extra)
                    value = (tencent_minutes(data.get("meeting_minute")) if label == "会议纪要"
                             else tencent_transcript(data, file_id, extra))
                    if value:
                        pieces[label] = value
                except SourceLimited:
                    stop.set()
                    raise
                except AuthorizationRequired:
                    raise
                except SourceError as exc:
                    messages.append(str(exc))
        if known_minutes and raw_id and not pieces.get("会议纪要"):
            try:
                overview, todos = yuanbao_artifacts(raw_id, sub_id)
                if overview:
                    pieces["会议纪要"] = overview
                if todos:
                    pieces["待办"] = todos
            except SourceLimited:
                stop.set()
                raise
            except AuthorizationRequired:
                raise
            except SourceError as exc:
                messages.append(str(exc))
        missing = [label for label in ("会议纪要", "逐字稿") if not pieces.get(label)]
        if missing:
            messages.append("腾讯会议未返回" + "、".join(missing))
        reason = " · ".join(dict.fromkeys(messages)) if messages and missing else ""
        if reason:
            on_error(reason)
        metadata = {k: v for k, v in {"record_file_id": file_id, "meeting_id": raw_id, "sub_meeting_id": sub_id,
                                      "end_time": end_time.isoformat() if end_time else ""}.items() if v}
        emit(key, title, when or now(), sections(("会议信息", meeting_info(when, end_time)), *pieces.items(),
             ("同步说明", reason)), link, fingerprint + (":partial" if reason else ""),
             metadata=metadata, reason=reason, basic=not pieces)

    progress("reading", 0, len(jobs))
    with ThreadPoolExecutor(max_workers=5) as pool:
        tasks = {pool.submit(process, key, job): key for key, job in jobs.items()}
        for i, result in enumerate(as_completed(tasks), 1):
            reason, outcome = None, "error"
            try:
                result.result()
            except (AuthorizationRequired, SourceLimited):
                stop.set()
                for pending in tasks:
                    pending.cancel()
                raise
            except (SourceError, OSError, ValueError) as exc:
                reason = str(exc) if isinstance(exc, SourceError) else "腾讯会议产物无法写入本机"
                outcome = "blocked" if isinstance(exc, AuthorizationRequired) else "error"
                on_error(reason)
            if stop.is_set():
                continue
            progress("reading", i, len(jobs), key=tasks[result], outcome=outcome, reason=reason)
    return len(jobs)


def yuanbao_artifacts(meeting_id, instance_id):
    args = ["--meeting-id", meeting_id]
    if instance_id and instance_id != meeting_id:
        args.extend(["--sub-meeting-id", instance_id])

    def fetch(token):
        return run("tmeet", "minutes", "get", *args, "--page-size", "30",
                   *(["--page-token", token] if token else []))

    content, tasks = [], []
    for minute in paginated(fetch, "minutes", "next_page_token"):
        content.extend(markdown(value) for value in (minute.get("overview"), minute.get("summary_points")) if value)
        if todos := minute.get("todos"):
            tasks.append(markdown(todos))
    return "\n\n".join(content), "\n\n".join(tasks)

def tencent_minutes(value):
    if not isinstance(value, dict):
        return value
    body = [v for v in (value.get("minute"), value.get("todo")) if v]
    if value.get("todos"):
        todos = []
        for item in value["todos"]:
            names = "、".join(person["nick"] for person in item.get("executor_list", []) if person.get("nick"))
            if item.get("content"):
                todos.append(f"- {item['content']}" + (f" · {names}" if names else ""))
        if todos:
            body.extend(["### 待办", "\n".join(todos)])
    return "\n\n".join(body)


def tencent_transcript(data, key, extra):
    if isinstance(data.get("transcript"), str):
        return data["transcript"]
    first = (data.get("minutes") or {}).get("paragraphs")
    if first is None:
        return ""
    paragraphs, seen = {}, set()
    while True:
        items = (data.get("minutes") or {}).get("paragraphs") or []
        for item in items:
            paragraphs[item.get("pid") or f"unknown-{len(paragraphs)}"] = item
        if not data.get("more"):
            break
        cursor = items[-1].get("pid") if items else None
        if not cursor or cursor in seen:
            raise SourceError("腾讯会议逐字稿分页异常")
        seen.add(cursor)
        data = run("tmeet", "record", "transcript-get", "--record-file-id", key, *extra, "--pid", str(cursor))
    return tencent_paragraphs(paragraphs.values())


def tencent_paragraphs(paragraphs):
    lines = []
    for item in paragraphs:
        speaker = (item.get("speaker") or {}).get("user_name") or "发言人"
        words = "".join(str(word.get("text") or "") for sentence in item.get("sentences", []) for word in sentence.get("words", []))
        if words.strip():
            lines.append(f"**{item.get('start_time', '')} {speaker}**  \n{words}")
    return "\n\n".join(lines)
