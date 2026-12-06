"""Read the Connections Obsidian vault as a personal network with source-backed relationships."""
import hashlib
import os
import re
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

import library

PEOPLE, ORGS, EVENTS, CATEGORIES, INDEX = "01_人物", "02_组织", "80_互动事件", "05_关系", "00_索引"
FOLDERS = (PEOPLE, ORGS, EVENTS, CATEGORIES, INDEX)
LIST_FIELDS = {"aliases", "tags", "organizations", "related_organizations", "relationship_categories",
               "occupations", "people", "introduced_by", "current_roles", "cities"}
LINK = re.compile(r"(?<!!)\[\[([^\]\n]+)\]\]")
MD_SOURCE = re.compile(r"(?<!!)\[([^\]\n]+)\]\((?:<([^>\n]+)>|([^\s)\n]+))\)")


def snapshot(root):
    rows = []
    for name in FOLDERS:
        folder = root / name
        if folder.is_symlink() or not folder.is_dir():
            continue
        for file in folder.rglob("*.md"):
            relative = file.relative_to(root)
            if any(p.startswith(".") for p in relative.parts) or file.resolve() != file:
                continue
            try:
                st = file.stat()
            except FileNotFoundError:
                continue
            if file.is_file():
                rows.append((relative.as_posix(), st.st_mtime_ns, st.st_size))
    return tuple(sorted(rows))


@lru_cache(maxsize=768)
def document(file, mtime, size):
    return library.unpack(file.read_text(encoding="utf-8-sig"), LIST_FIELDS)


def values(meta, key):
    return library.names(meta.get(key))


def clean_link(raw):
    return raw.replace(r"\|", "|").split("|", 1)[0].split("#", 1)[0].strip().removesuffix(".md")


def refs(text, folder):
    return [value[len(folder)+1:] for m in LINK.finditer(text) if (value := clean_link(m[1])).startswith(folder + "/")]


def sections(text):
    parts = re.split(r"(?m)^## (.+?)[ \t]*\r?$", text)
    return list(zip(["", *parts[1::2]], parts[::2]))


def readable(value):
    value = LINK.sub(lambda m: m[1].replace(r"\|", "|").split("|")[-1].split("/")[-1], value)
    value = MD_SOURCE.sub(lambda m: m[1], value)
    return value.replace("**", "").replace(chr(96), "").strip()


def first_paragraph(body):
    for line in body.splitlines():
        line = line.strip()
        if line and not line.startswith(("#", "|", "<", "!", "---", "来源", "- 来源")):
            return readable(line.lstrip("> -*"))[:440]
    return ""


def cells(line):
    if not line.startswith("|"):
        return []
    return [part.strip() for part in re.split(r"(?<!\\)\|(?![^\[\]]*\]\])", line.strip().strip("|"))]


def unique(items):
    return list(dict.fromkeys(v for v in items if v))


def person_key(path):
    return path.removeprefix(PEOPLE + "/").removesuffix(".md")


@lru_cache(maxsize=2)
def network(root, rows):
    docs = {path: document(root / path, stamp, size) for path, stamp, size in rows}
    people, orgs, events = {}, {}, {}
    aliases, files_by_stem = defaultdict(set), defaultdict(set)
    for path, (meta, body) in docs.items():
        stem = Path(path).stem
        if path.startswith(PEOPLE + "/"):
            key = person_key(path)
            files_by_stem[stem].add(key)
            for alias in values(meta, "aliases"):
                aliases[alias].add(key)
        elif path.startswith(ORGS + "/"):
            orgs[stem] = {"name": meta.get("name") or stem, "type": meta.get("organization_type") or "",
                          "path": path}
        elif path.startswith(EVENTS + "/"):
            events[path] = {"name": meta.get("name") or stem, "date": str(meta.get("date") or meta.get("period") or ""),
                            "people": [], "path": path}

    # An independent note may use an explicitly registered nickname. Keep both source cards.
    # Distinct named records and ambiguous aliases retain their own identities.
    ids, names = {}, defaultdict(set)
    for path, (meta, _) in docs.items():
        if path.startswith(PEOPLE + "/"):
            stem = Path(path).stem
            key = person_key(path)
            owners = aliases.get(stem, set()) - {key}
            nickname = not meta.get("name") and len(owners) == 1 and len(files_by_stem[stem]) == 1
            person = next(iter(owners)) if nickname else key
            ids[key] = person
            for name in (stem, meta.get("name"), *values(meta, "aliases")):
                if name:
                    names[name].add(person)

    def identify(value):
        name = clean_link(str(value).removeprefix("[[").removesuffix("]]")).removeprefix(PEOPLE + "/")
        if name in ids and ("/" in name or len(files_by_stem.get(name, ())) == 1):
            return ids[name]
        matches = names.get(name, set())
        return next(iter(matches)) if len(matches) == 1 else None

    def members(values_):
        return unique(identify(v) for v in values_)

    owner = ""
    person_paths = [p for p in docs if p.startswith(PEOPLE + "/")]
    for path in sorted(person_paths, key=lambda p: ids[person_key(p)] != person_key(p)):
        stem = Path(path).stem
        person = ids[person_key(path)]
        meta, body = docs[path]
        parts = sections(body)
        row = people.setdefault(person, {"id": person, "name": meta.get("name") or stem,
            "role": meta.get("role_model") or "", "status": meta.get("interaction_level") or "",
            "score": meta.get("relationship_strength_score"), "band": meta.get("relationship_band") or "",
            "last": str(meta.get("last_interaction") or ""), "reference": meta.get("tier") == "reference" or
            meta.get("interaction_level") == "referenced", "aliases": [], "labels": [], "orgs": [], "events": [],
            "cards": [], "summary": first_paragraph(parts[0][1])})
        row["cards"].append(path)
        row["aliases"].extend([*values(meta, "aliases"), stem] if stem != person else values(meta, "aliases"))
        row["labels"].extend(values(meta, "relationship_categories"))
        row["orgs"].extend(values(meta, "organizations") + values(meta, "related_organizations"))
        for title, section in parts:
            if title in ("与我的关系", "身份与当前关系", "当前角色"):
                row["labels"].extend(v.removeprefix("关系-") for v in refs(section, CATEGORIES))
                row["orgs"].extend(refs(section, ORGS))
            if title == "角色" and not row["role"]:
                row["role"] = first_paragraph(section)
        row["events"].extend(e for name in refs(body, EVENTS) if (e := EVENTS + "/" + name + ".md") in events)
        if meta.get("tier") == "self" or meta.get("interaction_level") == "self":
            owner = person

    edges = {}
    def connect(a, b, label, evidence, confidence=""):
        if not a or not b or a == b or not label:
            return
        edge = edges.setdefault((a,b,label), {"a": a, "b": b, "label": label, "sources": [], "confidence": confidence})
        if evidence not in edge["sources"]:
            edge["sources"].append(evidence)

    for path, (meta, body) in docs.items():
        folder = path.split("/")[0]
        stem = Path(path).stem
        if folder == INDEX and "人物关系边" in stem:
            for line in body.splitlines():
                fields = cells(line)
                if len(fields) >= 3:
                    a = members(refs(fields[0], PEOPLE) or [fields[0]])
                    b = members(refs(fields[2], PEOPLE) or [fields[2]])
                    if len(a) == len(b) == 1:
                        connect(a[0], b[0], readable(fields[1]), path, fields[3] if len(fields)>3 else "")
        elif folder == INDEX and ("按组织机构" in stem or "按关系分类" in stem):
            on_org = "按组织机构" in stem
            for heading, block in sections(body):
                keys = refs(heading, ORGS if on_org else CATEGORIES)
                for person in members(refs(block, PEOPLE)):
                    people[person]["orgs" if on_org else "labels"].extend(k if on_org else k.removeprefix("关系-") for k in keys)
        elif folder == PEOPLE:
            person = ids[person_key(path)]
            for introducer in members(values(meta, "introduced_by")):
                connect(introducer, person, "引荐", path, meta.get("confidence") or "")
            for head, section in sections(body):
                if head == "关键关系":
                    for line in section.splitlines():
                        fields = cells(line)
                        if len(fields) < 2:
                            continue
                        for peer in members(refs(fields[0], PEOPLE)):
                            a, b = (peer, person) if "←" in fields[1] else (person, peer)
                            connect(a, b, readable(fields[1]).lstrip("←→↔ "), path, fields[2] if len(fields)>2 else "")
        elif folder == ORGS:
            linked = values(meta, "people")
            for title, section in sections(body):
                if title in ("关联人物", "联系线索", "相关人物", "联系人"):
                    linked.extend(refs(section, PEOPLE))
            for person in members(linked):
                people[person]["orgs"].append(stem)
        elif folder == CATEGORIES:
            linked = [n for title, s in sections(body) if title == "人物" for n in refs(s, PEOPLE)]
            for person in members(linked):
                people[person]["labels"].append(meta.get("name") or stem.removeprefix("关系-"))
        elif folder == EVENTS:
            linked = values(meta, "people")
            for title, section in sections(body):
                if title in ("参与人物", "参与人", "与会人"):
                    linked.extend(refs(section, PEOPLE))
            for person in members(linked):
                people[person]["events"].append(path)
                events[path]["people"].append(person)

    for (a, b, label), generic in list(edges.items()):
        if label == "引荐":
            specific = [e for (src, dst, kind), e in edges.items() if src == a and dst == b
                        and kind != label and ("引荐" in kind or "介绍" in kind)]
            if len(specific) == 1:
                specific[0]["sources"] = unique([*specific[0]["sources"], *generic["sources"]])
                del edges[a,b,label]
    owner_peers = {b if a == owner else a for a, b, _ in edges if owner in (a,b)}
    for person, row in people.items():
        if owner and person != owner and person not in owner_peers and row["status"] in ("met", "direct"):
            connect(owner, person, "直接互动", row["cards"][0])
        if not row["labels"] and owner and person != owner:
            row["labels"] = [label for a,b,label in edges if {a,b} == {person,owner}]
        for field in ("aliases", "labels", "orgs", "events"):
            row[field] = unique(row[field])
        for org in row["orgs"]:
            orgs.setdefault(org, {"name":org, "type":"", "path":""})
    return {"vault":root.name, "owner": owner, "people": list(people.values()), "organizations": orgs, "events": events,
            "edges": list(edges.values()), "revision": format(hash(rows) & 0xFFFFFFFFFFFFFFFF, "016x")}


def source_target(raw, origin, roots):
    """Resolve only Markdown in configured Obsidian vaults. Never follow hidden files or symlinks."""
    raw = raw.strip()
    url = urlsplit(raw)
    if url.scheme == "obsidian" and url.netloc == "open":
        args = parse_qs(url.query)
        if "path" in args:
            return source_target(args["path"][0], origin, roots)
        vault = args.get("vault", [origin[0]])[0]
        if vault not in roots:
            return None
        target = args.get("file", [""])[0]
    elif url.scheme in ("", "file") and not url.netloc:
        target = unquote(url.path)
        vault = origin[0]
        if Path(target).is_absolute():
            match = next(((key, Path(target).relative_to(root)) for key, root in roots.items()
                          if Path(target).is_relative_to(root)), None)
            if not match:
                return None
            vault, target = match[0], str(match[1])
        elif target.partition("/")[0] in roots:
            vault, _, target = target.partition("/")
    else:
        return None
    if not target or Path(target).is_absolute():
        return None
    if not target.lower().endswith(".md"):
        target += ".md"
    root = roots[vault]
    candidates = [root / target]
    if origin[0] == vault:
        candidates.append(root / Path(origin[1]).parent / target)
    for candidate in candidates:
        try:
            path = Path(candidate).resolve()
            relative = path.relative_to(root)
            if not relative.parts or any(part.startswith(".") for part in relative.parts):
                continue
            if path != Path(os.path.normpath(candidate)) or not path.is_file():
                continue
            if vault == next(iter(roots)) and relative.parts[0] not in FOLDERS:
                continue
            return vault, relative.as_posix()
        except (OSError, RuntimeError, ValueError):
            continue
    return None


def cited(body, origin, roots):
    result = {}
    wiki = [(clean_link(m[1]), m[1].replace(r"\|", "|").split("|")[-1].split("/")[-1]) for m in LINK.finditer(body)]
    md = [(m[2] or m[3], m[1]) for m in MD_SOURCE.finditer(body)]
    for raw, label in [*wiki, *md]:
        try:
            target = source_target(raw, origin, roots)
        except ValueError:
            continue
        if not target or target == origin:
            continue
        vault, path = target
        key = hashlib.sha256((vault + "/" + path).encode()).hexdigest()[:24]
        row = result.setdefault(key, {"key": key, "vault": vault, "path": path, "title": label or Path(path).stem,
                                     "raw": [], "uri": native_uri(vault, path)})
        if raw not in row["raw"]:
            row["raw"].append(raw)
    return result


def native_uri(vault, path):
    return "obsidian://open?vault=" + quote(vault, safe="") + "&file=" + quote(path, safe="")


def note(roots, path, source=""):
    vault, root = next(iter(roots.items()))
    if Path(path).is_absolute() or not Path(path).parts or Path(path).parts[0] not in FOLDERS:
        raise FileNotFoundError
    if any(s.startswith(".") for s in Path(path).parts) or not path.endswith(".md"):
        raise FileNotFoundError
    file = root / path
    if file.resolve() != file or not file.is_file():
        raise FileNotFoundError
    stat = file.stat()
    meta, body = document(file, stat.st_mtime_ns, stat.st_size)
    sources = cited(body, (vault,path), roots)
    if source:
        if source not in sources:
            raise FileNotFoundError
        vault, path = sources[source]["vault"], sources[source]["path"]
        file = roots[vault] / path
        stat = file.stat()
        meta, body = document(file, stat.st_mtime_ns, stat.st_size)
        sources = cited(body, (vault,path), roots)
    return {"title": meta.get("name") or Path(path).stem, "vault": vault, "path": path, "body": body,
            "uri": native_uri(vault,path), "sources": list(sources.values()), "modified": stat.st_mtime}


def person_detail(roots, person):
    highlights, sources = [], {}
    preferred = re.compile(r"已验证贡献|合作设计|合作内容|合作进展|关系背景与推进|已发生事实|业务价值|合作方向|近期责任|关系判断|下一步|新增互动|当前定位|核心协作|已知事实")
    for path in person["cards"]:
        record = note(roots, path)
        for title, block in sections(record["body"]):
            if preferred.search(title):
                highlights.append({"title":title, "text":block.strip(), "path":path})
            elif not title:
                lines = [line.strip() for line in block.splitlines() if re.match(r"^[-*] (?:可合作点|下一步|合作|已发生)",line)]
                if lines:
                    highlights.append({"title":"合作与下一步", "text":"\n".join(lines), "path":path})
        for source in record["sources"]:
            sources[path,source["key"]] = {"origin":path, **source}
    priority = ("已验证贡献", "已发生事实", "合作内容", "合作进展", "合作设计")
    highlights = sorted((item for item in highlights if item["text"]),
                        key=lambda item: priority.index(item["title"]) if item["title"] in priority else len(priority))
    return {"highlights": highlights, "sources": list(sources.values())}
