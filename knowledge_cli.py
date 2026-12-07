"""Read-only CLI for a chosen CosmoSelf vault. Writes JSON to stdout."""
import argparse
import json
import os

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--vault",required=True)
    cli.add_argument("--state",required=True)
    sub=cli.add_subparsers(dest="op",required=True)
    sub.add_parser("search").add_argument("query")
    sub.add_parser("read").add_argument("path")
    sub.add_parser("contact").add_argument("path")
    sub.add_parser("related").add_argument("path")
    sub.add_parser("people").add_argument("query",nargs="?",default="")
    args=cli.parse_args()
    from pathlib import Path
    os.environ.update(KNOWLEDGE_VAULT=args.vault,KNOWLEDGE_STATE=args.state,KNOWLEDGE_CONTACTS=str(Path(args.state)/"Connections"))
    import mcp_archive as m
    if args.op=="search":result=m.search_notes(args.query)
    elif args.op=="people":result=m.search_people(args.query)
    elif args.op=="contact":result=m.read_contact(args.path)
    elif args.op=="related":result=m.related_notes(args.path)
    else:result=m.read_note(args.path)
    print(json.dumps(result,ensure_ascii=False))

if __name__=="__main__":main()
