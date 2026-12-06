"""Conservative meeting matching and the local Obsidian note graph."""
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime
from difflib import SequenceMatcher
from functools import lru_cache
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit

import library
from sources import ID, SHANGHAI

REMOTE = {"tencent", "lark"}
LOCAL = {"history", "obsidian"}
URL_RE = re.compile(r"https://[^\s<>\]\)\"']+")
MD_LINK = re.compile(r"(?<!!)\[[^\]]+\]\(([^)\n]+?\.md(?:#[^ )]+)?)\)", re.I)


def normalize_title(title):
    text = library.DATE_IN_TITLE.sub("", str(title))
    text = re.sub(r"^\s*\d{1,3}[_ -]+", "", text)
    text = re.sub(r"^(腾讯会议|飞书会议)[：:· _–—-]*", "", text)
    text = re.sub(r"(会议纪要|会议记录|会议逐字稿|访谈纪要|会谈纪要)$", "", text.strip())
    return "".join(c for c in unicodedata.normalize("NFKC", text).casefold() if c.isalnum())


def provider_links(contents):
    refs = set()
    for raw in URL_RE.findall(contents):
        try:
            u = urlsplit(raw.rstrip(".,，。；"))
            h = u.hostname or ""
        except ValueError:
            continue
        segments = [part for part in unquote(u.path).split("/") if part]
        if len(segments) < 2 or not ID.fullmatch(segments[-1]):
            continue
        slot, key = segments[-2:]
        if (h == "feishu.cn" or h.endswith(".feishu.cn") or h.endswith(".larksuite.com")) and slot in ("minutes", "docx"):
            refs.add(("lark", slot, key))
        if h in ("meeting.tencent.com", "meeting.qq.com") and slot.lower() in ("crm", "ctm", "record", "recording"):
            refs.add(("tencent", slot.lower(), key))
    return refs


@lru_cache(maxsize=8192)
def signals(file, mtime, size, source):
    with Path(file).open("rb") as r:
        prefix = r.read(65536).decode("utf-8", errors="ignore")
    front, _ = library.unpack(prefix)
    links = provider_links(prefix if source == "obsidian" else str(front.get("source_url") or ""))
    platform = "tencent" if source == "history" else source
    file_id = str(front.get("record_file_id") or "")
    if platform == "tencent" and not file_id:
        file_id = str(front.get("source_id") or "")
    if ID.fullmatch(file_id):
        links.add(("tencent", "file", file_id))
    for prop, tag in (("minute_token", "minutes"), ("note_id", "note")):
        key = str(front.get(prop) or "")
        if ID.fullmatch(key):
            links.add(("lark", tag, key))
    if platform == "lark":
        key = str(front.get("source_id") or "")
        if key.startswith("note-"):
            links.add(("lark", "note", key[5:]))
        elif ID.fullmatch(key):
            links.add(("lark", "minutes", key))
    return frozenset(links)


def row_info(path, source, meta, event=None):
    return {"path": path, "title": meta["title"], "event": meta["event"] if event is None else event,
            "source": source, "kind": meta["kind"]}


@lru_cache(maxsize=6)
def match(snapshot, manual, excluded):
    def meeting_rows():
        for file, path, mtime, size, source in snapshot:
            meta = library.metadata(file, mtime, size, source)
            if meta["kind"] == "meeting" and source in (REMOTE | LOCAL):
                yield row_info(path, source, meta), meta["event_kind"], signals(file, mtime, size, source)
    return match_rows(meeting_rows(), manual, excluded)


def match_rows(rows, manual, excluded):
    records = {}
    refs = {}
    normalized, days = {}, {}
    exact_index = defaultdict(set)
    for row, event_kind, evidence in rows:
        path = row["path"]
        records[path] = row
        refs[path] = {tuple(ref) for ref in evidence}
        normalized[path] = normalize_title(row["title"])
        days[path] = datetime.fromtimestamp(row["event"], SHANGHAI).date() if event_kind == "source" else None
        if row["source"] in LOCAL:
            for ref in refs[path]:
                exact_index[ref].add(path)

    remote = {path for path, row in records.items() if row["source"] in REMOTE}
    local = set(records) - remote
    assignments = {}
    paired_local = set()
    omitted = set(excluded)
    for right, left in manual:
        if right in remote and left in local and left not in paired_local:
            assignments[right] = (left, "manual")
            paired_local.add(left)

    local_by_date = defaultdict(list)
    for path in sorted(local - paired_local):
        if days[path]:
            local_by_date[days[path]].append(path)

    candidates, choices = {}, defaultdict(list)
    for right in sorted(remote - assignments.keys()):
        strong = {path for ref in refs[right] for path in exact_index.get(ref, ())}
        strong = {path for path in strong - paired_local if (right, path) not in omitted}
        if strong:
            candidates[right] = [(path, "same_source") for path in sorted(strong)]
        else:
            same_day = [path for path in local_by_date.get(days[right], []) if (right, path) not in omitted]
            exact = [path for path in same_day if len(normalized[right]) >= 4 and normalized[path] == normalized[right]]
            if exact:
                candidates[right] = [(path, "same_title_date") for path in exact]
            elif normalized[right]:
                likely = [(SequenceMatcher(None, normalized[right], normalized[path], autojunk=False).ratio(), path)
                          for path in same_day]
                choices[right] = [path for score, path in sorted(likely, reverse=True)[:5] if score >= .72]
        if right in candidates:
            choices[right] = [path for path, _ in candidates[right]]

    for criterion in ("same_source", "same_title_date"):
        eligible = {right: [(left, reason) for left, reason in items if left not in paired_local]
                    for right, items in candidates.items() if right not in assignments and items[0][1] == criterion}
        claims = Counter(path for items in eligible.values() for path, _ in items)
        for right, matches in eligible.items():
            if len(matches) == 1:
                left, reason = matches[0]
                if claims[left] == 1:
                    assignments[right] = (left, reason)
                    paired_local.add(left)

    pairs = [{"remote": records[right], "local": records[left], "reason": reason}
             for right, (left, reason) in assignments.items()]
    reverse = {left: right for right, (left, _) in assignments.items()}
    return {"records": records, "pairs": pairs, "assignment": assignments, "reverse": reverse,
            "choices": {key: [path for path in values if path not in paired_local]
                        for key, values in choices.items() if key not in assignments}}


@lru_cache(maxsize=8192)
def targets(file, mtime, size):
    with Path(file).open("rb") as r:
        body = r.read(2 * 1024 * 1024).decode("utf-8", errors="ignore")
    body = library.without_code(body)
    wiki = [library.reference_target(x) for x in library.WIKILINK.findall(body)]
    markdown = [unquote(x.split("#", 1)[0]) for x in MD_LINK.findall(body) if "://" not in x]
    return frozenset(x for x in (*wiki, *markdown) if x)


def canonical_path(path):
    bits = []
    for token in PurePosixPath(path).parts:
        if token == "..":
            if not bits:
                return ""
            bits.pop()
        elif token != ".":
            bits.append(token)
    return "/".join(bits).casefold().removesuffix(".md")


def graph_records(snapshot, previous):
    records = {}
    fields = {"path", "title", "source", "kind", "event", "event_kind", "aliases", "targets"}
    for file, path, mtime, size, source in snapshot:
        old = previous.get(path)
        if (isinstance(old, dict) and fields <= old.keys() and old["path"] == path
                and (old.get("modified"), old.get("bytes"), old["source"]) == (mtime, size, source)):
            records[path] = old
            continue
        meta = library.metadata(file, mtime, size, source)
        row = row_info(path, source, meta) | {
            "bytes": size, "modified": mtime, "aliases": meta["aliases"], "event_kind": meta["event_kind"],
            "targets": sorted(targets(file, mtime, size)),
        }
        if meta["kind"] == "meeting" and source in (REMOTE | LOCAL):
            row["meeting_refs"] = sorted(signals(file, mtime, size, source))
        records[path] = row
    return records


def resolve_graph(records):
    notes, targets_by_name, pathmap = {}, defaultdict(set), {}
    for path, row in records.items():
        notes[path] = row_info(path, row["source"], row) | {
            "group": path.split("/")[0] if "/" in path else "", "bytes": row["bytes"], "modified": row["modified"],
        }
        pathmap[canonical_path(path)] = path
        for name in [PurePosixPath(path).stem, *row["aliases"]]:
            targets_by_name[name.casefold()].add(path)

    edges = set()
    for path, row in records.items():
        for value in row["targets"]:
            token = canonical_path(value.lstrip("/"))
            sibling = canonical_path((PurePosixPath(path).parent / value.lstrip("/")).as_posix())
            destination = pathmap.get(sibling) or pathmap.get(token)
            if not destination and "/" not in value:
                possible = targets_by_name.get(token, set())
                if len(possible) == 1:
                    destination = next(iter(possible))
            if destination and destination != path:
                edges.add((path, destination))
    return notes, frozenset(edges)


def graph(snapshot, pairs, **options):
    return graph_view(resolve_graph(graph_records(snapshot, {})), pairs, **options)


def graph_view(index, pairs, *, folder="", focus="", include_isolated=False, depth=1):
    notes, wikilinks = index
    matches = {tuple(sorted((pair["remote"]["path"], pair["local"]["path"]))) for pair in pairs}
    keys = matches | {tuple(sorted(link)) for link in wikilinks}
    active = set(notes)
    if folder:
        active = {key for key in active if key.startswith(folder.rstrip("/") + "/")}
    keys = {(a, b) for a, b in keys if a in active and b in active and a != b}
    if focus:
        if focus not in active:
            return {"nodes": [], "edges": [], "all_notes": len(notes)}
        neighbors = defaultdict(set)
        for a, b in keys:
            neighbors[a].add(b)
            neighbors[b].add(a)
        active = {focus}
        frontier = {focus}
        for _ in range(max(1, min(2, depth))):
            frontier = {target for note in frontier for target in neighbors[note]} - active
            active.update(frontier)
        keys = {(a, b) for a, b in keys if a in active and b in active}
    count = Counter(end for key in keys for end in key)
    if not include_isolated and not focus:
        active &= count.keys()
    edges = []
    for a, b in sorted(keys):
        forward, reverse = (a, b) in wikilinks, (b, a) in wikilinks
        source, target = (b, a) if reverse and not forward else (a, b)
        edges.append({"source": source, "target": target, "type": "meeting" if (a, b) in matches else "link",
                      "linked": forward or reverse, "mutual": forward and reverse})
    return {"nodes": [notes[key] | {"degree": count[key]} for key in sorted(active)],
            "edges": edges, "all_notes": len(notes)}

def compact_graph(view):
    """Index edge endpoints in the response's node table instead of repeating vault paths."""
    ids = {node["path"]: i for i, node in enumerate(view["nodes"])}
    edges = [[ids[e["source"]], ids[e["target"]], int(e["linked"]) | (int(e["mutual"]) << 1)
              | (int(e["type"] == "meeting") << 2)] for e in view["edges"]]
    return {**view, "edges": edges, "encoding": "indexed-edges-v1"}
