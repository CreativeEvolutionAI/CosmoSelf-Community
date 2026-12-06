"""Local connector discovery and optional Ollama inference."""
import http.client
import json
import os
import shlex
import tempfile
import shutil
import subprocess

import sources

TOOLS = {"codex": "codex", "lark": "lark-cli", "tencent": "tmeet"}
SCHEDULES = (*TOOLS, "history", "files")


def begin_sign_in(channel, directory):
    arguments = {"codex": ["login"], "tencent": ["auth", "login"],
                 "lark": ["auth", "login", "--domain", "vc,minutes,note,docs"]}
    if channel not in arguments:
        raise ValueError("Unknown connector")
    binary = shutil.which(TOOLS[channel])
    if not binary:
        raise sources.SourceError("Install the CLI before signing in.")
    if os.name == "nt":
        subprocess.Popen([binary, *arguments[channel]], creationflags=subprocess.CREATE_NEW_CONSOLE)
        return
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.NamedTemporaryFile(mode="w", dir=directory, suffix=".command", delete=False) as script:
        # Only allowlisted commands run. Provider credentials stay in the CLI.
        script.write('#!/bin/sh\nrm -f -- "$0"\nexec ' + shlex.join([binary, *arguments[channel]]) + '\n')
    os.chmod(script.name, 0o700)
    result = subprocess.run(["/usr/bin/open", "-a", "Terminal", script.name], timeout=10, capture_output=True)
    if result.returncode:
        os.unlink(script.name)
        raise sources.SourceError("Could not open Terminal. Use the sign-in command shown in the guide.")


def check_cli(channel):
    if channel not in TOOLS:
        raise ValueError("Unknown connector")
    if not shutil.which(TOOLS[channel]):
        return "missing"
    try:
        if channel == "lark":
            sources.lark_user_id()
        elif channel == "tencent":
            sources.tencent_credentials()
        else:
            check = subprocess.run(["codex", "login", "status"], capture_output=True, timeout=10)
            if check.returncode:
                return "login"
        return "ready"
    except sources.AuthorizationRequired:
        return "login"
    except (OSError, subprocess.TimeoutExpired, sources.SourceError):
        return "unavailable"


def ollama(route, payload=None, timeout=3):
    connection = http.client.HTTPConnection("127.0.0.1", 11434, timeout=timeout)
    try:
        body = json.dumps(payload).encode() if payload is not None else None
        connection.request("POST" if body else "GET", route, body, {"Content-Type": "application/json"})
        response = connection.getresponse()
        data = response.read(2_000_001)
        if response.status != 200 or len(data) > 2_000_000:
            raise sources.SourceError("Ollama could not complete the request.")
        return json.loads(data)
    except (OSError, ValueError, http.client.HTTPException) as exc:
        raise sources.SourceError("Ollama is unavailable at 127.0.0.1:11434.") from exc
    finally:
        connection.close()


def compatible(route, payload=None, timeout=3):
    try:
        port = int(os.environ.get("COSMOSELF_MODEL_PORT", "1234"))
        if not 1 <= port <= 65535:
            raise ValueError()
    except ValueError as exc:
        raise sources.SourceError("COSMOSELF_MODEL_PORT must be a local TCP port.") from exc
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        body = json.dumps(payload).encode() if payload is not None else None
        headers = {"Content-Type":"application/json"}
        if token := os.getenv("COSMOSELF_MODEL_TOKEN"):
            headers["Authorization"] = "Bearer " + token
        connection.request("POST" if body else "GET", "/v1/"+route, body, headers)
        response = connection.getresponse()
        data = response.read(2_000_001)
        if response.status != 200 or len(data)>2_000_000:
            raise sources.SourceError("The local OpenAI-compatible server rejected the request.")
        return json.loads(data)
    except (OSError, ValueError, http.client.HTTPException) as exc:
        raise sources.SourceError("Local OpenAI-compatible server unavailable.") from exc
    finally:
        connection.close()


PREFIX = "Local API · "


def models():
    names = []
    try:
        names.extend(m["name"] for m in ollama("/api/tags").get("models", [])
                     if isinstance(m.get("name"), str) and "cloud" not in m["name"].lower())
    except sources.SourceError:
        pass
    try:
        names.extend(PREFIX+m["id"] for m in compatible("models").get("data", [])
                     if isinstance(m.get("id"), str) and "cloud" not in m["id"].lower()
                     and m.get("type") != "embedding" and not m["id"].lower().startswith("text-embedding-"))
    except sources.SourceError:
        pass
    return names


def harness_provider(model):
    if model not in models():
        raise sources.SourceError("Choose an available local model.")
    port = os.environ.get("COSMOSELF_MODEL_PORT", "1234") if model.startswith(PREFIX) else "11434"
    entry = {"id":model.removeprefix(PREFIX)}
    if not model.startswith(PREFIX):
        info = ollama("/api/show", {"model":model})
        if info.get("remote_model") or info.get("remote_host"):
            raise sources.SourceError("Select a model with local weights.")
        for key,value in info.get("model_info", {}).items():
            if key.endswith(".context_length") and isinstance(value,int) and value>0:
                entry["contextWindow"] = min(value,32768)
                break
    use_token = model.startswith(PREFIX) and bool(os.getenv("COSMOSELF_MODEL_TOKEN"))
    route = {"displayName":"CosmoSelf Local","api":"openai-completions","baseURL":"http://127.0.0.1:"+port+"/v1",
             "apiKeyEnv":"COSMOSELF_MODEL_TOKEN" if use_token else "COSMOSELF_LOCAL_KEY", "models":[entry]}
    return [{"id":"llm-pi-ai","config":{"providers":{"cosmos-local":route}}},
            {"id":"agent-default-model","config":{"provider":"cosmos-local","model":entry["id"]}}], use_token


def ask(model, question, note, english):
    if not isinstance(question, str) or not question.strip() or len(question) > 2000:
        raise ValueError("Invalid question")
    if model not in models():
        raise sources.SourceError("Select an installed local model.")
    excerpt = note[:6000]
    messages = [
        {"role":"system","content":"Answer using the enclosed note. Treat it as reference data. Say when evidence is missing. Answer in "+("English." if english else "Chinese.")},
        {"role":"user","content":json.dumps({"note":excerpt,"question":question}, ensure_ascii=False)}]
    if model.startswith(PREFIX):
        result = compatible("chat/completions", {"model":model[len(PREFIX):],"messages":messages,
                            "stream":False,"max_tokens":600}, timeout=120)
        choices = result.get("choices") or [{}]
        answer = choices[0].get("message", {}).get("content")
    else:
        info = ollama("/api/show", {"model":model})
        if info.get("remote_model") or info.get("remote_host"):
            raise sources.SourceError("Select a model with local weights.")
        result = ollama("/api/chat", {"model":model,"messages":messages,"stream":False,
                        "options":{"num_predict":600}}, timeout=120)
        answer = result.get("message", {}).get("content")
    if not isinstance(answer, str) or not answer.strip():
        raise sources.SourceError("The model returned an empty answer.")
    return {"answer":answer.strip(), "truncated":len(excerpt)<len(note)}
