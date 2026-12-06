"""Ask a running CosmoSelf workspace about one Markdown note using a local model."""
import argparse
import http.client
import json
import sys
from urllib.parse import urlencode


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8769)
    parser.add_argument("--models", action="store_true")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--search", help="Find notes locally and analyze each result with its path")
    parser.add_argument("--limit", type=int, choices=range(1,11), default=3)
    source.add_argument("--note", help="Vault-relative Markdown path")
    parser.add_argument("--question")
    parser.add_argument("--model", help="Exact name returned by --models")
    parser.add_argument("--language", choices=("en","zh"), default="zh")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Choose a valid local port")
    if not args.models and not all([args.note or args.search,args.model,args.question]):
        parser.error("Specify --models, or supply --note or --search, plus --model and --question")
    def request(method, route, payload=None, token=None):
        conn = http.client.HTTPConnection("127.0.0.1",args.port,timeout=135)
        try:
            headers = {"Content-Type":"application/json"}
            if token:
                headers["X-Knowledge-Token"] = token
            conn.request(method,route,json.dumps(payload).encode() if payload is not None else None,headers)
            resp = conn.getresponse()
            data = json.load(resp)
            if resp.status != 200:
                raise SystemExit(data.get("error","Local service error"))
            return data
        finally:
            conn.close()
    try:
        if args.models:
            print(json.dumps(request("GET","/api/models")["models"],ensure_ascii=False))
        else:
            token = request("GET","/api/session")["token"]
            paths = [args.note]
            if args.search:
                result = request("GET","/api/notes?"+urlencode({"q":args.search,"limit":args.limit}))
                paths = [note["path"] for note in result["notes"][:args.limit]]
                if not paths:
                    print("No matching notes.", file=sys.stderr)
            for path in paths:
                if args.search:
                    print("## " + path, flush=True)
                result = request("POST","/api/models/ask",{"path":path,"model":args.model,
                    "question":args.question,"language":args.language},token)
                print(result["answer"], flush=True)
                if result["truncated"]:
                    print("Analyzed the first 6,000 characters.",file=sys.stderr)
    except OSError as exc:
        parser.exit(1,f"Could not reach the local workspace: {exc}\n")


if __name__ == "__main__":
    main()
