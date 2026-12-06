"""Project the existing Obsidian Tencent evidence corpus into one note per recording."""
import json
from functools import lru_cache
from pathlib import Path

from sources import ID, sections, stamp


def inventory(vault):
    corpus = vault / "个人知识/Agent数字分身语料/腾讯会议语料"
    candidates = (*corpus.glob("**/*本人发言证据.jsonl"), *corpus.glob("**/*本人待办证据.json"))
    keys = []
    for path in sorted(candidates):
        if path.resolve() != path or not path.is_file():
            continue
        stat = path.stat()
        keys.append((str(path), stat.st_mtime_ns, stat.st_size))
    return tuple(keys)


def records_in(path):
    if path.suffix == ".json":
        yield from json.loads(path.read_text(encoding="utf-8"))
    else:
        with path.open(encoding="utf-8") as stream:
            for line in stream:
                if line.strip():
                    yield json.loads(line)


@lru_cache(maxsize=2)
def corpus_records(files, vault):
    recordings = {}
    for name, _, _ in files:
        path = Path(name)
        index = next(iter(sorted(path.parent.glob("*本人证据索引.md"))), None)
        for row in records_in(path):
            key = str(row.get("record_file_id") or "")
            dt = stamp(row.get("date"))
            if not ID.fullmatch(key) or not dt:
                continue
            entry = recordings.setdefault(key, {"date": dt, "title": "", "utterances": {}, "todos": {},
                                                "meeting_id": "", "origins": set()})
            title = row.get("meeting_subject") or row.get("meeting_title")
            if isinstance(title, str) and title.strip() and (not entry["title"] or row.get("meeting_subject")):
                entry["title"] = title.strip()
            entry["meeting_id"] = entry["meeting_id"] or str(row.get("meeting_id") or "")
            if index is not None and index.resolve() == index:
                entry["origins"].add(index.relative_to(vault).with_suffix("").as_posix())
            if path.suffix == ".jsonl":
                passage = row.get("text")
                if isinstance(passage, str) and passage.strip():
                    identity = row.get("evidence_id") or (row.get("paragraph_id"),row.get("start_time"),passage)
                    entry["utterances"][identity] = (row.get("start_time"), row.get("end_time"),
                                                     row.get("speaker_name"), passage.strip())
            elif isinstance(row.get("content"), str) and row["content"].strip():
                who = row.get("executors") or []
                names = [x for x in who if isinstance(x, str)]
                entry["todos"][row["content"].strip()] = "、".join(names)
    return recordings


def sync(vault, checkpoint, emit, progress):
    files = inventory(vault)
    if not files:
        return 0
    all_records = corpus_records(files, vault)
    total = len(all_records)
    progress("reading", 0, total, entries=[
        (key, rec["title"] or "历史腾讯会议", rec["date"]) for key, rec in all_records.items()])
    # Include the corpus revision so updated source evidence is reflected on the next check.
    mark = "history-v1:" + "|".join(f"{mtime}:{size}" for _, mtime, size in files)
    for i, (key, rec) in enumerate(all_records.items(), 1):
        progress("reading", i - 1, total, key=key, outcome="reading")
        if not checkpoint(key, mark):
            passages = []
            for start, end, who, message in rec["utterances"].values():
                time = "–".join(str(value) for value in (start, end) if value)
                header = " · ".join(value for value in (time, who or "本人") if value)
                passages.append(f"**{header}**  \n{message}")
            todos = [f"- {item}" + (f" · {who}" if who else "") for item, who in rec["todos"].items()]
            refs = "\n".join(f"- [[{path}]]" for path in sorted(rec["origins"]))
            label = "来自 Obsidian 既有的腾讯会议语料。此记录保留本人发言片段与待办证据。"
            body = sections(("记录说明", label), ("发言节选", "\n\n".join(passages)), ("待办", "\n".join(todos)),
                            ("资料来源", refs))
            emit(key, rec["title"] or "历史腾讯会议", rec["date"], body, "", mark,
                 metadata={"record_file_id": key, "meeting_id": rec["meeting_id"], "provider": "tencent",
                           "evidence_type": "speaker_excerpt"})
        progress("reading", i, total, key=key)
    return total
