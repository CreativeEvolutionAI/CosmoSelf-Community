"""Index local deliverables and conversation file references without copying file contents."""
import contextlib
import ctypes
import hashlib
import os
import plistlib
import re
import sqlite3
import sys
import threading
import time
import unicodedata
from pathlib import Path
from urllib.parse import unquote, urlsplit

import library

GROUPS = {
    "word": ("Word", "doc docx docm dot dotx odt pages rtf"),
    "pdf": ("PDF", "pdf"),
    "web": ("网页", "html htm xhtml mhtml webarchive"),
    "sheet": ("表格", "xls xlsx xlsm ods numbers csv tsv"),
    "slides": ("演示", "ppt pptx pptm odp key"),
    "image": ("图片", "png jpg jpeg gif heic heif avif webp svg tiff tif bmp ico icns psd ai"),
    "media": ("音视频", "mp3 m4a wav aac flac ogg mp4 mov m4v webm mkv avi"),
    "text": ("文稿", "md markdown txt srt vtt epub tex rst org"),
    "code": ("代码与数据", "py js ts jsx tsx css scss json jsonl yaml yml xml toml sql swift sh go rs java c h cpp ipynb parquet sqlite db"),
    "archive": ("压缩包", "zip 7z tar gz tgz bz2 xz rar dmg"),
    "other": ("其他", ""),
}
EXTENSIONS = {ext: kind for kind, (_, exts) in GROUPS.items() for ext in exts.split()}
IGNORE = {"node_modules", "__pycache__", "venv", "vendor", "Caches", "Cache", "Pods", "DerivedData"}
PACKAGES = {".app",".pages",".numbers",".key",".rtfd",".playground",".band",".logicx"}
ROLES = re.compile(r"^## (ChatGPT|Codex · [^\n]*|你(?: · [^\n]*)?)[ \t]*$", re.M)
DEST = re.compile(r"!?\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|((?:\\.|[^()\n]|\((?:[^()\n]|\([^()\n]*\))*\))+))\s*\)")
CLOUD = re.compile(r"sandbox:/mnt/data/[^\s<>()\]\"']+")
SAFE_SOURCE = re.compile(r"(?:https://chatgpt\.com/(?:c/|g/)[^ \n]+|codex://threads/[a-zA-Z0-9_-]+)\Z")
def category(name):
    return EXTENSIONS.get(Path(name).suffix.lower().lstrip("."), "other")

def is_package(path):
    return path.suffix.lower() in PACKAGES and path.is_dir()

def is_document(path):
    return path.is_file() or is_package(path)

def document_facts(path,st):
    if not is_package(path):
        return st.st_size,st.st_mtime
    size,modified=0,st.st_mtime
    for base,dirs,names in os.walk(path):
        dirs[:]=[d for d in dirs if not (Path(base)/d).is_symlink()]
        for name in names:
            leaf=Path(base)/name
            if not leaf.is_symlink() and leaf.is_file():
                info=leaf.stat()
                size+=info.st_size
                modified=max(modified,info.st_mtime)
    return size,modified

def identity(key):
    return hashlib.sha256(str(key).encode()).hexdigest()[:24]

def normal_name(name):
    return unicodedata.normalize("NFC", name)

def conversation_origin(url):
    if url.hostname in ("chatgpt.com","chat.openai.com"):
        match = re.search(r"/(?:c|conversation)/([a-f0-9-]{32,36})(?:/|$)", url.path, re.I)
        if match:
            return "https://chatgpt.com/c/" + match[1]
    return ""

def download_origins(path):
    attr = "com.apple.metadata:kMDItemWhereFroms"
    try:
        if hasattr(os, "getxattr"):
            blob = os.getxattr(path, attr)
        elif sys.platform == "darwin":
            get = _GETXATTR
            length = get(os.fsencode(path),attr.encode(),None,0,0,0)
            if not 0 < length <= 65536:
                return ()
            buf = ctypes.create_string_buffer(length)
            if get(os.fsencode(path),attr.encode(),buf,length,0,0) != length:
                return ()
            blob = buf.raw
        else:
            return ()
        values = plistlib.loads(blob)
        return tuple(urlsplit(u) for u in values if isinstance(u,str) and u.startswith("https://")) if isinstance(values,list) else ()
    except (OSError,ValueError,plistlib.InvalidFileException):
        return ()

if sys.platform == "darwin" and not hasattr(os, "getxattr"):
    _GETXATTR = ctypes.CDLL(None, use_errno=True).getxattr
    _GETXATTR.restype = ctypes.c_ssize_t
    _GETXATTR.argtypes = (ctypes.c_char_p,ctypes.c_char_p,ctypes.c_void_p,ctypes.c_size_t,ctypes.c_uint32,ctypes.c_int)

def local_roots(project):
    home = Path.home()
    return [(home / "Documents/ChatGPT", "ChatGPT"), (home / "Documents/Codex", "Codex"),
            (home / ".codex/generated_images", "Codex"), (home / ".codex/visualizations", "Codex"),
            (project / "交付成果", "项目交付")]

def references(body):
    roles = list(ROLES.finditer(body))
    for i, role in enumerate(roles):
        if role[1].startswith("你"):
            continue
        end = roles[i + 1].start() if i + 1 < len(roles) else len(body)
        # Examples in fenced code are not promises of an actual file.
        reply = re.sub(r"(?ms)^ {0,3}(\x60{3,}|~{3,})[^\n]*\n.*?^ {0,3}\1[ \t]*$", "", body[role.end():end])
        targets = [m[1] or m[2] for m in DEST.finditer(reply)]
        targets.extend(CLOUD.findall(DEST.sub("", reply)))
        for raw in dict.fromkeys(targets):
            dest = unquote(raw.replace(r"\(", "(").replace(r"\)", ")").strip())
            if dest.startswith("sandbox:/mnt/data/"):
                if Path(dest).name and not dest.endswith("/") and len(dest) < 4096:
                    yield "cloud", dest
            elif dest.startswith(("/", "file:///", "~/")) or Path(dest).is_absolute():
                path = Path(re.sub(r":\d+(?::\d+)?$", "", dest.removeprefix("file://"))).expanduser()
                if os.name == "nt" and dest.startswith("file:///"):
                    path = Path(str(path).lstrip("/\\"))
                yield "local", str(path)

def output_manifest(values):
    """Keep only file identities and locators. Never persist signed download URLs."""
    if not isinstance(values,list):
        return []
    clean = {}
    for value in values:
        if not isinstance(value,dict):
            continue
        name = value.get("name") or value.get("filename") or value.get("fileName")
        if not isinstance(name,str) or not name.strip() or len(name)>255 or name in (".","..") or any(c in name for c in "/\\\x00\r\n"):
            continue
        raw = value.get("path") or value.get("localPath") or value.get("sandboxPath")
        target = raw.removeprefix("file://") if isinstance(raw,str) and len(raw)<4096 and (raw.startswith(("/","file:///","sandbox:/mnt/data/")) or Path(raw).is_absolute()) else ""
        if target and raw.startswith(("file:","sandbox:")):
            target=unquote(target)
            if os.name == "nt" and raw.startswith("file:///"):
                target=target.lstrip("/")
        key = value.get("id")
        item = {"name":name}
        if target:
            item["path"] = target
        if isinstance(key,str) and re.fullmatch(r"[A-Za-z0-9_-]{1,150}",key):
            item["id"] = key
        clean[(name,target,item.get("id",""))]=item
    return list(clean.values())

def all_references(front,body):
    links = dict.fromkeys(references(body))
    names = {Path(target).name for _,target in links}
    for f in output_manifest(front.get("output_files")):
        target = f.get("path")
        if target:
            links[("cloud" if target.startswith("sandbox:") else "local",target)] = None
        elif f["name"] not in names:
            links[("cloud","conversation-file/"+f.get("id","file")+"/"+f["name"])] = None
    return links

class Artifacts:
    def __init__(self, vault, data, defaults, downloads=None):
        self.vault, self.data = vault, data
        self.folder = vault / "产出物链接"
        self.db = data / "artifacts.sqlite3"
        self.defaults = [(str(p), label) for p, label in defaults]
        self.downloads = downloads if downloads is not None else Path.home() / "Downloads"
        self._state = threading.RLock()
        self._writer = threading.RLock()
        self._initialized = False
        self._again = False
        self._last = 0
        self.progress = {"running": False, "checked": 0, "linked": 0, "cloud": 0, "issues": 0}

    @contextlib.contextmanager
    def connect(self):
        self.data.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.db, timeout=30)
        db.row_factory = sqlite3.Row
        try:
            with self._state:
                if not self._initialized:
                    db.execute("PRAGMA journal_mode=WAL")
                    db.executescript("""
                        CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT,
                          path TEXT UNIQUE, source TEXT, size INTEGER DEFAULT 0, mtime REAL, inode TEXT,
                          status TEXT, link TEXT, trash INTEGER DEFAULT 0);
                        CREATE INDEX IF NOT EXISTS files_inode ON files(inode);
                        CREATE TABLE IF NOT EXISTS refs(note TEXT, target TEXT, id TEXT, origin TEXT, PRIMARY KEY(note,target));
                        CREATE INDEX IF NOT EXISTS refs_id ON refs(id);
                        CREATE TABLE IF NOT EXISTS download_sources(id TEXT,origin TEXT,PRIMARY KEY(id,origin));
                        CREATE TABLE IF NOT EXISTS roots(path TEXT PRIMARY KEY,label TEXT,enabled INTEGER);
                        CREATE TABLE IF NOT EXISTS notes(note TEXT PRIMARY KEY,stamp TEXT);
                        CREATE TABLE IF NOT EXISTS scans(id INTEGER PRIMARY KEY, finished REAL,checked INTEGER);
                        CREATE TABLE IF NOT EXISTS changes(batch INTEGER,id TEXT,name TEXT,action TEXT,PRIMARY KEY(batch,id));
                    """)
                    db.executemany("INSERT OR IGNORE INTO roots VALUES(?,?,1)", self.defaults)
                    db.commit()
                    self._initialized = True
            with db:
                yield db
        finally:
            db.close()

    def status(self):
        with self._state:
            return dict(self.progress)

    def start(self, *, after=False, scheduled=False):
        with self._state:
            if self.progress["running"]:
                self._again |= after
                return self.status()
            if scheduled and time.monotonic() - self._last < 1800 and self._last:
                return self.status()
            self.progress = dict(running=True, checked=0, linked=0, cloud=0, issues=0, changed=0, phase="files")
            threading.Thread(target=self._worker, daemon=True, name="file-index").start()
            return self.status()

    def _worker(self):
        while True:
            try:
                self.scan()
            except Exception as exc:
                with self._state:
                    self.progress.update(error=type(exc).__name__)
            with self._state:
                if self._again:
                    self._again = False
                    continue
                self._last = time.monotonic()
                self.progress.update(running=False, finished=time.time(), phase="finished")
                return

    def safe_link(self, relative):
        path = self.folder / relative
        if not path.is_relative_to(self.folder) or len(Path(relative).parts) != 2 or path.parent.resolve() != path.parent:
            raise ValueError("无效的链接目录")
        return path

    @staticmethod
    def shortcut_text(target):
        return "[InternetShortcut]\r\nURL=" + Path(target).as_uri() + "\r\n"

    def matches_link(self, link, target):
        if link.is_symlink():
            return link.resolve(strict=False) == Path(target)
        if os.name == "nt" and link.suffix.lower() == ".url" and link.is_file() and link.stat().st_size < 16384:
            return link.read_bytes() == self.shortcut_text(target).encode()
        return False

    def unlink(self, relative, target):
        if relative and target:
            link = self.safe_link(relative)
            if self.matches_link(link, target):
                link.unlink()

    def ensure_link(self, name, item, target):
        group = GROUPS[category(name)][0]
        stem = Path(name).stem.encode()[:150].decode(errors="ignore")
        suffix = Path(name).suffix.encode()[:32].decode(errors="ignore")
        for n in range(30):
            leaf = stem + " · " + item[:10] + (f"-{n}" if n else "") + suffix
            relative = (Path(group) / (leaf + ".url" if os.name == "nt" else leaf)).as_posix()
            link = self.safe_link(relative)
            link.parent.mkdir(parents=True, exist_ok=True)
            try:
                if os.name == "nt":
                    with link.open("xb") as out:
                        out.write(self.shortcut_text(target).encode())
                else:
                    link.symlink_to(target)
            except FileExistsError:
                if not self.matches_link(link, target):
                    continue
            return relative
        raise ValueError("链接名称冲突")

    def register(self, db, path, source, preferred=None):
        path = path.resolve(strict=True)
        if not is_document(path) or path.is_relative_to(self.folder):
            raise ValueError("需要本机的普通文件")
        st = path.stat()
        size,modified = document_facts(path,st)
        target, inode = str(path), f"{st.st_dev}:{st.st_ino}"
        row = db.execute("SELECT * FROM files WHERE path=?", (target,)).fetchone()
        if row is None:
            old = db.execute("SELECT * FROM files WHERE inode=? AND path IS NOT NULL", (inode,)).fetchall()
            row = next((r for r in old if not os.path.exists(r["path"]) and r["size"] == size
                        and r["mtime"] == modified), None)
        if row is None and preferred:
            row = db.execute("SELECT * FROM files WHERE id=? AND (path IS NULL OR status='missing')", (preferred,)).fetchone()
        item = row["id"] if row else identity("path:" + target)
        if not row and db.execute("SELECT 1 FROM files WHERE id=?", (item,)).fetchone():
            item = identity(target + inode + str(st.st_mtime_ns))
        changed = not row or (row["path"], row["size"], row["mtime"], row["status"]) != (target, size, modified, "local")
        if row and not changed and (not preferred or preferred == item):
            if row["trash"]:
                return item,False
            if row["link"]:
                existing = self.safe_link(row["link"])
                if self.matches_link(existing, target):
                    return item,False
        if row and row["path"] != target:
            self.unlink(row["link"], row["path"])
        link = None if row and row["trash"] else self.ensure_link(path.name, item, target)
        db.execute("""INSERT INTO files(id,name,kind,path,source,size,mtime,inode,status,link)
          VALUES(?,?,?,?,?,?,?,?,'local',?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,
          path=excluded.path,size=excluded.size,mtime=excluded.mtime,inode=excluded.inode,status='local',link=excluded.link""",
                   (item, path.name, category(path.name), target, source, size, modified, inode, link))
        if preferred and item != preferred:
            prior = db.execute("SELECT trash FROM files WHERE id=? AND (path IS NULL OR status='missing')", (preferred,)).fetchone()
            if prior:
                if prior["trash"]:
                    self.unlink(link, target)
                    db.execute("UPDATE files SET trash=1,link=NULL WHERE id=?", (item,))
                db.execute("UPDATE refs SET id=? WHERE id=?", (item, preferred))
                db.execute("INSERT OR IGNORE INTO download_sources SELECT ?,origin FROM download_sources WHERE id=?",(item,preferred))
                db.execute("DELETE FROM download_sources WHERE id=?",(preferred,))
                db.execute("DELETE FROM files WHERE id=?", (preferred,))
        return item, changed

    def scan(self):
        stats = dict(checked=0, changed=0, linked=0, cloud=0, issues=0, phase="files")
        with self._writer, self.connect() as db:
            before = self.file_states(db)
            visited = set()
            dirs = list(db.execute("SELECT path,label FROM roots WHERE enabled=1"))
            for root, source in dirs:
                for base, folders, files in os.walk(root):
                    bundles = {s for s in folders if Path(s).suffix.lower() in PACKAGES}
                    folders[:] = [s for s in folders if not s.startswith(".") and s not in IGNORE and s not in bundles
                                  and not (Path(base) / s).is_symlink() and (Path(base) / s) != self.folder]
                    for name in [*files,*bundles]:
                        p = Path(base) / name
                        if name.startswith((".", "~$")) or p.is_symlink() or not is_document(p):
                            continue
                        try:
                            _, changed = self.register(db, p, source)
                            visited.add(str(p))
                            stats["changed"] += int(changed)
                        except (OSError, ValueError):
                            stats["issues"] += 1
                        stats["checked"] += 1
                        if stats["checked"] % 100 == 0:
                            self._publish(stats)
            stats["phase"] = "references"
            self._publish(stats)
            self.scan_notes(db, dirs, stats)
            stats["phase"] = "downloads"
            self._publish(stats)
            self.match_downloads(db)
            stats["phase"] = "verify"
            self._publish(stats)
            # Follow explicit files and previous targets even outside watched output directories.
            for row in db.execute("SELECT * FROM files WHERE path IS NOT NULL").fetchall():
                if row["path"] in visited:
                    continue
                path = Path(row["path"])
                try:
                    stat = path.stat()
                except FileNotFoundError:
                    stat = None
                except OSError:
                    stats["issues"] += 1
                    continue
                if stat:
                    if is_package(path) or stat.st_mtime != row["mtime"] or row["status"] != "local" or (
                            not row["trash"] and (not row["link"] or not self.matches_link(self.safe_link(row["link"]), row["path"]))):
                        try:
                            self.register(db, path, row["source"])
                        except (ValueError, OSError):
                            stats["issues"] += 1
                elif row["status"] != "missing":
                    self.unlink(row["link"], row["path"])
                    db.execute("UPDATE files SET status='missing',link=NULL WHERE id=?", (row["id"],))
            for status, count in db.execute("SELECT status,COUNT(*) FROM files WHERE trash=0 GROUP BY status"):
                if status in ("local", "cloud"):
                    stats["linked" if status == "local" else "cloud"] = count
            after = self.file_states(db)
            changes = []
            for key, row in after.items():
                old = before.get(key)
                if old == row:
                    continue
                name, path, _, _, state = row
                if old is None:
                    action = "reference" if state=="cloud" else "new"
                elif state=="missing":
                    action = "missing"
                elif old[-1]!="local" and state=="local":
                    action = "linked"
                elif old[1]!=path:
                    action = "moved"
                else:
                    action = "updated"
                changes.append((key,name,action))
            stats["changed"] = len(changes)
            finished = time.time()
            batch = db.execute("INSERT INTO scans(finished,checked) VALUES(?,?)",(finished,stats["checked"])).lastrowid
            db.executemany("INSERT INTO changes VALUES(?,?,?,?)",((batch,*row) for row in changes))
            db.execute("DELETE FROM scans WHERE id NOT IN (SELECT id FROM scans ORDER BY id DESC LIMIT 36)")
            db.execute("DELETE FROM changes WHERE batch NOT IN (SELECT id FROM scans)")
        self._publish(stats)

    @staticmethod
    def file_states(db):
        return {r[0]:tuple(r)[1:] for r in db.execute("SELECT id,name,path,size,mtime,status FROM files WHERE trash=0")}

    def activity(self,batch,offset):
        with self.connect() as db:
            scans=[dict(r) for r in db.execute("""SELECT s.id,s.finished,s.checked,count(c.id) AS changed FROM scans s
                LEFT JOIN changes c ON s.id=c.batch GROUP BY s.id ORDER BY s.id DESC""")]
            selected = batch or (scans[0]["id"] if scans else 0)
            rows=db.execute("""SELECT c.id,c.name,c.action, f.trash FROM changes c LEFT JOIN files f ON f.id=c.id
                WHERE c.batch=? ORDER BY c.name,c.id LIMIT 30 OFFSET ?""",(selected,max(0,offset)))
            return {"scans":scans,"batch":selected,"rows":[dict(r) for r in rows]}

    def _publish(self, values):
        with self._state:
            self.progress.update(values)

    def scan_notes(self, db, dirs, stats):
        allowed = [Path(r).resolve() for r, _ in dirs]
        allowed += [Path.home() / s for s in ("Desktop", "Documents", "Downloads")]
        current = set()
        for source in ("ChatGPT", "Codex"):
            for path in (self.vault / "AI 同步" / source).rglob("*.md"):
                if path.is_symlink() or not path.is_file():
                    continue
                note = path.relative_to(self.vault).as_posix()
                current.add(note)
                st = path.stat()
                stamp = f"{st.st_mtime_ns}:{st.st_size}"
                older = db.execute("SELECT stamp FROM notes WHERE note=?", (note,)).fetchone()
                if older and older[0] == stamp:
                    continue
                front, body = library.unpack(path.read_text(encoding="utf-8", errors="replace"))
                origin = str(front.get("source_url", ""))
                if not SAFE_SOURCE.fullmatch(origin):
                    origin = ""
                old = {r["target"]:r["id"] for r in db.execute("SELECT target,id FROM refs WHERE note=?", (note,))}
                db.execute("DELETE FROM refs WHERE note=?", (note,))
                retry_paths = False
                for kind, target in all_references(front,body):
                    if kind == "cloud":
                        existing = db.execute("SELECT id FROM refs WHERE origin=? AND target=? LIMIT 1",(origin,target)).fetchone() if origin else None
                        item = old.get(target) or (existing[0] if existing else identity((origin or note) + "\n" + target))
                        name = Path(target).name
                        db.execute("""INSERT OR IGNORE INTO files(id,name,kind,source,mtime,status)
                                      VALUES(?,?,?,?,?,'cloud')""", (item, name, category(name), source, st.st_mtime))
                    else:
                        candidate = Path(target)
                        if any(p.startswith(".") for p in candidate.parts) and not any(candidate.is_relative_to(Path(d)) for d,_ in dirs):
                            continue
                        if not any(candidate.is_relative_to(p) for p in allowed):
                            continue
                        try:
                            resolved = candidate.resolve(strict=True)
                            if (not any(resolved.is_relative_to(p) for p in allowed)
                                or resolved.is_relative_to(self.vault) or not is_document(resolved)):
                                continue
                            item, changed = self.register(db, resolved, source)
                            stats["changed"] += int(changed)
                        except (OSError, ValueError, RuntimeError):
                            retry_paths = True
                            continue
                    db.execute("INSERT OR REPLACE INTO refs VALUES(?,?,?,?)", (note, target, item, origin))
                db.execute("INSERT OR REPLACE INTO notes VALUES(?,?)", (note, "" if retry_paths else stamp))
        for (note,) in db.execute("SELECT note FROM notes").fetchall():
            if note not in current:
                db.execute("DELETE FROM refs WHERE note=?", (note,))
                db.execute("DELETE FROM notes WHERE note=?", (note,))
        db.execute("DELETE FROM files WHERE path IS NULL AND trash=0 AND id NOT IN (SELECT id FROM refs)")

    def match_downloads(self, db):
        # Require a matching originating conversation as well as the filename.
        pending = {}
        for row in db.execute("SELECT f.id,f.name,r.origin FROM files f JOIN refs r ON r.id=f.id WHERE f.status='cloud' AND f.trash=0 AND r.origin!=''"):
            pending.setdefault(normal_name(row["name"]), []).append(row)
        if not self.downloads.is_dir():
            return
        for path in self.downloads.iterdir():
            rows = pending.get(normal_name(path.name))
            if path.name.startswith(".") or path.is_symlink() or not is_document(path):
                continue
            try:
                urls = download_origins(path)
                if not any(u.hostname in ("chatgpt.com","chat.openai.com","files.oaiusercontent.com","oaiusercontent.com")
                           or (u.hostname or "").endswith(".oaiusercontent.com") for u in urls):
                    continue
                origins = {origin for u in urls if (origin := conversation_origin(u))}
                matches = {r["id"] for r in rows or () if conversation_origin(urlsplit(r["origin"])) in origins}
                item, _ = self.register(db, path, "ChatGPT", matches.pop() if len(matches)==1 else None)
                db.executemany("INSERT OR IGNORE INTO download_sources VALUES(?,?)",((item,u) for u in origins))
            except (OSError, ValueError):
                continue

    def listing(self, query="", kind="", trash=False, offset=0, ids=False, status="", note=""):
        with self.connect() as db:
            clauses, params = ["trash=?"], [int(trash)]
            if query:
                clauses.append("instr(lower(name),lower(?))>0")
                params.append(query[:300])
            if kind:
                clauses.append("kind=?")
                params.append(kind)
            if status:
                clauses.append("status=?")
                params.append(status)
            if note:
                clauses.append("id IN (SELECT id FROM refs WHERE note=?)")
                params.append(note)
            where = " WHERE " + " AND ".join(clauses)
            if ids:
                return {"ids":[r[0] for r in db.execute("SELECT id FROM files" + where, params)]}
            rows = db.execute("SELECT id,name,kind,source,size,mtime,status FROM files" + where +
                              " ORDER BY mtime DESC,id LIMIT 50 OFFSET ?", [*params, max(0,offset)])
            counts = dict(db.execute("SELECT kind,count(*) FROM files WHERE trash=? GROUP BY kind", (int(trash),)))
            return {"rows":[dict(r) for r in rows], "total":db.execute("SELECT count(*) FROM files"+where,params).fetchone()[0],
                    "categories":counts,"trash":db.execute("SELECT count(*) FROM files WHERE trash=1").fetchone()[0],"scan":self.status()}

    def detail(self, item):
        with self.connect() as db:
            row = db.execute("SELECT * FROM files WHERE id=?", (item,)).fetchone()
            if not row:
                raise FileNotFoundError()
            refs = [dict(r) for r in db.execute("SELECT note,origin FROM refs WHERE id=? GROUP BY note ORDER BY note", (item,))]
            known = {r["origin"] for r in refs}
            refs.extend({"note":"","origin":r[0]} for r in db.execute("SELECT origin FROM download_sources WHERE id=?",(item,)) if r[0] not in known)
            return {**dict(row), "refs":refs}

    def file(self, item):
        row = self.detail(item)
        if row["trash"] or not row["path"] or not is_document(Path(row["path"])):
            raise FileNotFoundError()
        return Path(row["path"])

    def manage(self, ids, trash):
        if not isinstance(ids,list) or not all(isinstance(i,str) and re.fullmatch(r"[a-f0-9]{24}",i) for i in ids):
            raise ValueError("无效文件")
        with self._writer, self.connect() as db:
            count = skipped = 0
            for item in set(ids):
                row = db.execute("SELECT * FROM files WHERE id=? AND trash!=?", (item,int(trash))).fetchone()
                if not row:
                    continue
                try:
                    self.unlink(row["link"],row["path"])
                    link = None
                    if not trash and row["path"] and is_document(Path(row["path"])):
                        link = self.ensure_link(row["name"], item, row["path"])
                except (OSError,ValueError):
                    skipped += 1
                    continue
                db.execute("UPDATE files SET link=?,trash=? WHERE id=?",(link,int(trash),item))
                count += 1
            return {"changed":count,"skipped":skipped}

    def add(self, raw, item=None):
        path = Path(raw).expanduser()
        if not path.is_absolute() or not is_document(path):
            raise ValueError("请选择本机文件")
        with self._writer, self.connect() as db:
            if item and not db.execute("SELECT 1 FROM files WHERE id=? AND (path IS NULL OR status='missing') AND trash=0",(item,)).fetchone():
                raise ValueError("找不到待关联文件")
            item, _ = self.register(db, path, "手动添加", item)
            return {"id":item}

    def watch(self, raw, enabled):
        path = Path(raw).expanduser()
        if not path.is_absolute() or (enabled and not path.is_dir()):
            raise ValueError("请选择本机目录")
        path = path.resolve()
        if path == Path(path.anchor) or path == Path.home() or path.is_relative_to(self.vault) or self.vault.is_relative_to(path):
            raise ValueError("请选定具体的产出目录")
        with self._writer, self.connect() as db:
            db.execute("""INSERT INTO roots VALUES(?,'自定义',?) ON CONFLICT(path)
                          DO UPDATE SET enabled=excluded.enabled""",(str(path),int(enabled)))
        self.start(after=True)

    def folders(self):
        with self.connect() as db:
            return [dict(r) for r in db.execute("SELECT * FROM roots ORDER BY rowid")]
