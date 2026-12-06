"""Local text extraction and on-demand exports. The sync index holds no document bytes."""
import html
import io
import base64
import mimetypes
import os
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import desktop_platform
import library

FORMATS = {"txt":"text/plain", "md":"text/markdown", "html":"text/html",
           "docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document", "pdf":"application/pdf"}
SECTIONS = {"summary":"会议总结", "transcript":"逐字稿", "todos":"待办", "excerpt":"发言节选",
            "references":"资料来源", "original":"原文","description":"记录说明","answer":"最后一条答复", "content":"正文"}
NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
WORD = {".docx", ".docm", ".doc", ".rtf", ".odt"}
PLAIN = {".txt", ".md", ".markdown", ".srt", ".vtt", ".csv", ".tsv", ".json", ".py", ".js", ".css",
         ".tex", ".yaml", ".yml", ".xml", ".log", ".rst", ".html", ".htm"}
LIMIT = 32 * 1024 * 1024

class ExportError(ValueError):
    pass

def note_parts(record):
    sections = record.get("sections", {})
    if record["kind"] == "meeting":
        if not sections:
            sections=library.select_sections(library.unpack(record["text"])[1],record.get("source"),"meeting")
        parts = [(k, SECTIONS[k], sections[k]) for k in ("summary","transcript","todos","excerpt","original","description","references") if sections.get(k)]
        if parts:
            return parts
    return [("content", "正文", library.unpack(record["text"])[1].strip())]

def file_parts(path):
    ext = path.suffix.lower()
    if ext not in WORD | PLAIN:
        raise ExportError("此格式可通过系统快速查看")
    if path.stat().st_size > LIMIT:
        raise ExportError("文件较大，请使用系统快速查看")
    if ext in (".docx", ".docm"):
        try:
            with zipfile.ZipFile(path) as archive:
                entry = archive.getinfo("word/document.xml")
                if entry.file_size > LIMIT:
                    raise ExportError("正文超出可转换大小")
                root = ET.fromstring(archive.read(entry))
        except (zipfile.BadZipFile, KeyError, ET.ParseError, RuntimeError):
            raise ExportError("无法读取 Word 正文，可打开原文件查看") from None
        groups, label, lines = [], "正文", []
        for para in root.iter(NS+"p"):
            text = "".join(n.text or "" if n.tag == NS+"t" else "\t" if n.tag == NS+"tab" else "\n"
                           for n in para.iter() if n.tag in (NS+"t",NS+"tab",NS+"br",NS+"cr")).strip()
            if not text:
                continue
            style = para.find(NS+"pPr/"+NS+"pStyle")
            outline = para.find(NS+"pPr/"+NS+"outlineLvl") is not None
            if outline or (style is not None and re.search(r"heading|标题",style.get(NS+"val",""),re.I)):
                if lines:
                    groups.append((str(len(groups)), label, "\n\n".join(lines)))
                label, lines = text, []
            lines.append(text)
        if lines:
            groups.append((str(len(groups)),label,"\n\n".join(lines)))
        return groups or [("original","完整文档","")]
    if ext in WORD and os.name == "nt":
        binary = desktop_platform.office_binary()
        if not binary.is_file():
            raise ExportError("此旧格式需要本机安装 LibreOffice，可先打开原文件。")
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            try:
                result = subprocess.run([str(binary), "-env:UserInstallation="+(root/"profile").as_uri(),
                    "--headless", "--convert-to", "txt:Text (encoded):UTF8", "--outdir", str(root), str(path)],
                    capture_output=True, timeout=30)
            except subprocess.TimeoutExpired:
                raise ExportError("转换超时") from None
            output = root / (path.stem+".txt")
            if result.returncode or not output.is_file():
                raise ExportError("无法提取正文，可打开原文件")
            text = output.read_text(encoding="utf-8-sig", errors="replace")
    elif ext in WORD:
        try:
            proc = subprocess.run(["/usr/bin/textutil","-convert","txt","-encoding","UTF-8","-stdout",str(path)],
                                  capture_output=True, timeout=25)
        except subprocess.TimeoutExpired:
            raise ExportError("转换超时，请用系统快速查看") from None
        if proc.returncode:
            raise ExportError("无法提取正文，可使用系统快速查看")
        text = proc.stdout.decode("utf-8",errors="replace")
    else:
        data = path.read_bytes()
        if data.startswith((b"\xff\xfe", b"\xfe\xff")):
            text = data.decode("utf-16")
        else:
            text = data.decode("utf-8-sig",errors="replace")
    return [("0", "正文", text)] if text.strip() else []

def select(parts, keys):
    allowed = {part[0] for part in parts}
    if keys is None:
        return parts
    if not isinstance(keys, list) or not keys or not all(isinstance(k,str) and k in allowed for k in keys):
        raise ExportError("请选择有效的内容章节")
    return [part for part in parts if part[0] in keys]

def text_content(parts):
    return "\n\n".join(text for _,_,text in parts)

def xml_text(value):
    return html.escape(re.sub(r"[^\x09\x0a\x0d\x20-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]", "", value))

def word(title, parts):
    def para(value, style=""):
        props = '<w:pPr><w:pStyle w:val="'+style+'"/></w:pPr>' if style else ""
        return '<w:p>'+props+'<w:r><w:t xml:space="preserve">'+xml_text(value)+'</w:t></w:r></w:p>'
    paragraphs = [para(title,"Title")]
    for _,label,value in parts:
        if len(parts)>1 and not value.startswith(label):
            paragraphs.append(para(label,"Heading1"))
        paragraphs.extend(para(line) for line in value.splitlines())
    word_ns = NS[1:-1]
    relationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
    rels_ns = "http://schemas.openxmlformats.org/package/2006/relationships"
    files = {
      "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
      "_rels/.rels": f'<Relationships xmlns="{rels_ns}"><Relationship Id="rId1" Type="{relationships}officeDocument" Target="word/document.xml"/></Relationships>',
      "word/_rels/document.xml.rels": f'<Relationships xmlns="{rels_ns}"><Relationship Id="rId1" Type="{relationships}styles" Target="styles.xml"/></Relationships>',
      "word/styles.xml": f'<w:styles xmlns:w="{word_ns}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Helvetica" w:hAnsi="Helvetica" w:eastAsia="PingFang SC"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="90" w:line="310" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="38"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="29"/></w:rPr></w:style></w:styles>',
      "word/document.xml": f'<w:document xmlns:w="{word_ns}"><w:body>'+''.join(paragraphs)+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1020" w:right="1100" w:bottom="1020" w:left="1100"/></w:sectPr></w:body></w:document>',
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer,"w",zipfile.ZIP_DEFLATED) as z:
        for name,value in files.items():
            z.writestr(name,'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+value)
    return buffer.getvalue()

def convert(title, parts, fmt):
    if fmt not in FORMATS or not parts:
        raise ExportError("请选择导出格式和内容")
    if fmt == "txt":
        return text_content(parts).encode()
    if fmt == "md":
        return ("# "+title+"\n\n"+"\n\n".join(("## "+label+"\n\n" if len(parts)>1 else "")+value for _,label,value in parts)+"\n").encode()
    if fmt == "html":
        sections = "".join(("<h2>"+html.escape(label)+"</h2>" if len(parts)>1 else "")+
                           "<section>"+html.escape(value)+"</section>" for _,label,value in parts)
        return ('<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+
                html.escape(title)+'</title><style>body{max-width:48rem;margin:3rem auto;padding:0 1.6rem;color:#20232b;font:16px/1.8 system-ui}section{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>'+
                html.escape(title)+'</h1>'+sections+'</html>').encode()
    doc = word(title,parts)
    if fmt == "docx":
        return doc
    return office_convert(doc, "pdf")


def office_convert(doc, fmt):
    binary = desktop_platform.office_binary()
    if not binary.is_file():
        raise ExportError("本机需要安装 LibreOffice 才能转换 Office 文件")
    with tempfile.TemporaryDirectory(prefix="archive-export-") as folder:
        root = Path(folder)
        source = root / "document.docx"
        source.write_bytes(doc)
        target = "pdf:writer_pdf_Export" if fmt == "pdf" else "html:HTML (StarWriter):EmbedImages"
        profile = root / "profile" / "user"
        profile.mkdir(parents=True)
        # The headless macOS converter may otherwise choose a Latin font without CJK glyphs.
        fonts = profile / "fonts"
        fonts.mkdir()
        candidates = (Path.home()/"Library/Fonts/NotoSansCJKsc-Regular.otf",
                      Path.home()/"Library/Fonts/SourceHanSansCN-Regular.otf",
                      Path.home()/"Library/Fonts/SourceHanSansCN-Bold_2.otf",
                      Path("/System/Library/Fonts/Supplemental/Arial Unicode.ttf"),
                      Path("/System/Library/Fonts/STHeiti Medium.ttc"))
        for font in candidates:
            if font.is_file():
                (fonts/font.name).symlink_to(font)
        (profile / "registrymodifications.xcu").write_text(
            '<oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item></oor:items>')
        try:
            run = subprocess.run([str(binary), "-env:UserInstallation="+(root/"profile").as_uri(),"--headless",
                                  "--convert-to",target,"--outdir",str(root),str(source)],
                                 timeout=60,capture_output=True,env={**os.environ,"SAL_FONTPATH_PRIVATE":str(fonts)})
        except subprocess.TimeoutExpired:
            raise ExportError("本机格式转换超时") from None
        result = root / ("document."+fmt)
        if run.returncode or not result.is_file():
            raise ExportError("本机格式转换失败")
        if fmt == "pdf":
            return result.read_bytes()
        text = result.read_text(encoding="utf-8", errors="replace")
        def embed(match):
            filename = match[1]
            if filename.startswith("data:"):
                return match[0]
            image = root / filename
            if image.parent != root or not image.is_file():
                return 'src=""'
            mime = mimetypes.guess_type(filename)[0] or ""
            if not mime.startswith("image/"):
                return 'src=""'
            return 'src="data:'+mime+';base64,'+base64.b64encode(image.read_bytes()).decode('ascii')+'"'
        text = re.sub(r'\bsrc="([^"]*)"',embed,text,flags=re.I)
        policy = """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">"""
        return re.sub(r"<head>", "<head>"+policy, text, count=1,flags=re.I).encode()


def export_file(path, parts, selected, fmt):
    if selected and path.suffix.lower() == ".docx" and len(selected) == len(parts) and fmt in ("docx","html","pdf"):
        data = path.read_bytes()
        return data if fmt == "docx" else office_convert(data,fmt)
    return convert(path.stem,selected,fmt)
