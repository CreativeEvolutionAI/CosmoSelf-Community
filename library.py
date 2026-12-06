"""Read Obsidian Markdown and project synchronized payloads into record details."""
import json
import re
from functools import lru_cache
from pathlib import Path

import sources

FRONT = re.compile(r"\A---\r?\n(.*?)\r?\n---\r?\n", re.S)
HEADING = re.compile(r"^## ([^\n]+)\s*$", re.M)
WIKILINK = re.compile(r"(?<!!)\[\[([^\]\n]+)\]\]")
TAG = re.compile(r"(?<![\w#/])#([^\W\d][\w/-]*)\b", re.UNICODE)
SOURCE_TYPE = {"lark": "meeting", "tencent": "meeting", "history": "meeting",
               "codex": "conversation", "chatgpt": "conversation"}
MEETING_TITLE = re.compile(r"会议纪要|会议记录|会议逐字稿|周会纪要|会议深度分析|访谈纪要|访谈记录|会谈纪要")
DATE_IN_TITLE = re.compile(r"(?<!\d)(20\d\d)[-_.年/]?(0?[1-9]|1[0-2])[-_.月/]?(0?[1-9]|[12]\d|3[01])(?!\d)")


def note_date(front, title):
    when = sources.stamp(front.get("meeting_date") or front.get("start_time") or front.get("date") or front.get("created"))
    if not when and (match := DATE_IN_TITLE.search(title)):
        year, month, day = map(int, match.groups())
        when = sources.stamp(f"{year:04}-{month:02}-{day:02}")
    return when


def unpack(content, list_fields=("tags", "aliases")):
    match = FRONT.match(content)
    if not match:
        return {}, content
    properties = {}
    key = None
    for line in match[1].splitlines():
        field = re.match(r"^([\w][\w -]*):\s*(.*)$", line)
        entry = re.match(r"^\s*-\s+(\S.*)$", line)
        if field:
            key = field[1].strip()
            value = field[2]
            try:
                properties[key] = json.loads(value)
            except ValueError:
                properties[key] = value.strip("'\"")
        elif entry and key in list_fields:
            properties.setdefault(key, [])
            if not properties[key]:
                properties[key] = []
            if isinstance(properties[key], list):
                properties[key].append(entry[1].strip("'\""))
    return properties, content[match.end():]


def names(field):
    if isinstance(field, list):
        return [x.strip().lstrip("#") for x in field if isinstance(x, str) and x.strip()]
    if isinstance(field, str):
        return [x.strip(" #'\t\"") for x in field.strip("[]").split(",") if x.strip()]
    return []


def without_code(text):
    text = re.sub(r"(?ms)^ {0,3}(?:```|~~~)[^\n]*\n.*?^ {0,3}(?:```|~~~)[^\n]*$", "", text)
    return re.sub(r"`[^`\n]+`", "", text)


@lru_cache(maxsize=8192)
def metadata(file, modified, size, kind):
    path = Path(file)
    with path.open("rb") as stream:
        prefix = stream.read(32768).decode("utf-8", errors="ignore")
    front, body = unpack(prefix)
    heading = re.search(r"(?m)^#\s+(.+?)\s*$", body)
    fallback = re.sub(r" · [0-9a-f]{10}(?= · |$)", "", path.stem) if kind != "obsidian" else path.stem
    title = heading[1].strip() if heading and kind != "obsidian" else fallback
    if kind == "tencent" and ("的快速会议" in title or title.startswith("转写_")):
        subject = re.search(r"(?m)^\s*\*{0,2}会议主题[：:]\s*(.+?)\s*$", body)
        if subject:
            title = subject[1].strip(" *")
    plain = re.sub(r"^#{1,6}\s+.*$|^>.*$|^```.*$", "", body, flags=re.M)
    snippets = [line.strip() for line in plain.splitlines() if line.strip()]
    snippet = re.sub(r"(\*\*|`|\[\[|\]\])", "", snippets[0])[:145] if snippets else ""
    if snippet.startswith(("{", '"', "[")):
        snippet = ""
    tags = list(dict.fromkeys([*names(front.get("tags")), *TAG.findall(without_code(body))]))[:30] if kind == "obsidian" else names(front.get("tags"))
    captured = note_date(front, path.stem)
    minutes_created = kind == "lark" and not front.get("meeting_id") and front.get("minute_token")
    declared = front.get("record_kind") or front.get("type")
    record_kind = declared if kind == "imports" and declared in ("meeting", "conversation", "note") else SOURCE_TYPE.get(kind, "note")
    if kind == "obsidian" and (declared in ("meeting", "会议", "会议纪要")
                                or (captured and MEETING_TITLE.search(path.stem))):
        record_kind = "meeting"
    return {"title": title[:200], "preview": snippet, "tags": tags, "kind": record_kind, "provider": front.get("provider", ""),
            "aliases": names(front.get("aliases")), "event": captured.timestamp() if captured else modified,
            "event_kind": ("minutes_created" if minutes_created else "source") if captured else "file",
            "source_url": front.get("source_url", ""),
            "evidence_type": front.get("evidence_type", "")}


def decode_json(value):
    match = re.fullmatch(r"```json\s*\n(.*)\n```\s*", value.strip(), flags=re.S)
    if not match:
        return None
    try:
        return json.loads(match[1])
    except ValueError:
        return None


ENGLISH_SECTIONS = {"summary":"会议总结", "meeting summary":"会议总结", "minutes":"会议纪要", "transcript":"逐字稿",
                    "action items":"待办", "tasks":"待办", "excerpt":"发言节选", "original text":"原文"}


def select_sections(body, kind, record_kind=None):
    record_kind = record_kind or SOURCE_TYPE.get(kind)
    if record_kind == "conversation":
        labels = [m for m in HEADING.finditer(body) if m[1] in ("你", "ChatGPT") or m[1].startswith(("Codex · ", "你 · "))]
    elif record_kind == "meeting":
        labels = [m for m in HEADING.finditer(body) if ENGLISH_SECTIONS.get(m[1].strip().lower(), m[1]) in
                  ("会议纪要", "会议总结", "待办", "逐字稿", "原文", "记录说明", "发言节选", "资料来源")]
    else:
        return {"content": body}
    values = {}
    for index, match in enumerate(labels):
        end = labels[index + 1].start() if index + 1 < len(labels) else len(body)
        value = body[match.end():end].strip()
        label = ENGLISH_SECTIONS.get(match[1].strip().lower(), match[1])
        if label in ("会议纪要", "会议总结"):
            legacy = decode_json(value)
            value = sources.tencent_minutes(legacy) if isinstance(legacy, dict) else value
            todo = re.search(r"(?m)^#{2,3}\s*待办(?:事项)?\s*$", value)
            if todo and not values.get("todos"):
                values["todos"] = value[todo.end():].strip()
                value = value[:todo.start()].strip()
            values["summary"] = value
        elif label == "待办":
            legacy = decode_json(value)
            values["todos"] = render_tasks(legacy) if isinstance(legacy, list) else value
        elif label == "逐字稿":
            legacy = decode_json(value)
            if isinstance(legacy, dict) and isinstance(legacy.get("minutes"), dict):
                paragraphs = legacy["minutes"].get("paragraphs") or []
                value = sources.tencent_paragraphs(paragraphs)
            values["transcript"] = value
        elif label == "ChatGPT" or label.startswith("Codex · "):
            values["answer"] = value
        elif label == "原文":
            values["original"] = value
        elif label in ("记录说明", "发言节选", "资料来源"):
            values[{"记录说明": "description", "发言节选": "excerpt", "资料来源": "references"}[label]] = value
    if record_kind == "meeting":
        clean = sources.sections(("记录说明", values.get("description")), ("总结", values.get("summary")),
                                 ("逐字稿", values.get("transcript")), ("发言节选", values.get("excerpt")),
                                 ("待办", values.get("todos")), ("原文", values.get("original")),
                                 ("资料来源", values.get("references")))
        if any(m[1].strip().lower() in ENGLISH_SECTIONS for m in labels):
            # Preserve the original language and headings for the full-text reader.
            clean = ""
        if clean:
            first = re.search(r"(?m)^# .*$", body)
            body = ((first[0] + "\n\n") if first else "") + clean
    values["content"] = body
    return {key: value for key, value in values.items() if value}


def render_tasks(tasks):
    lines = []
    for item in tasks:
        if isinstance(item, str) and item.strip():
            lines.append("- " + item.strip())
        elif isinstance(item, dict):
            text = next((item[k] for k in ("content", "text", "task", "description", "title")
                         if isinstance(item.get(k), str) and item[k].strip()), "")
            if text:
                lines.append("- " + text)
    return "\n".join(lines) or sources.markdown(tasks)


def reference_target(raw):
    return raw.strip().split("|", 1)[0].split("#", 1)[0].strip().lstrip("/")


def mentioned(body, name, path, aliases):
    targets = {name.casefold(), path.as_posix().casefold(), *[v.casefold() for v in aliases]}
    return any(reference_target(r).removesuffix(".md").casefold() in targets for r in WIKILINK.findall(without_code(body)))


@lru_cache(maxsize=8192)
def wiki_targets(path, modified, size):
    with Path(path).open("rb") as stream:
        text = stream.read(2 * 1024 * 1024).decode("utf-8", errors="ignore")
    return frozenset(reference_target(x).removesuffix(".md").casefold()
                     for x in WIKILINK.findall(without_code(text)))


def properties(front):
    keys = ("source_id", "meeting_id", "record_file_id", "note_id", "status", "project", "projects", "people", "author", "type")
    return {key: front[key] for key in keys if front.get(key) not in (None, "", [], {})}
