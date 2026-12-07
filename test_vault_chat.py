import sqlite3
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
import uuid

import vault_chat as chat
import sources


class VaultConversation(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.state=Path(self.temp.name)
        self.source=self.state/"Design.md"
        self.source.write_text("# Icons\nThe seminar attributes the early Macintosh icons to Susan Kare.",encoding="utf8")
        self.thread=str(uuid.uuid4())
        self.payload={"request":str(uuid.uuid4()),"thread":self.thread,"question":"Macintosh icons?","language":"en"}
    def snapshot(self):
        return [(str(self.source),"Design.md",self.source.stat().st_mtime,self.source.stat().st_size,"obsidian")]
    def ask(self):
        return chat.ask(self.state,self.payload,self.snapshot,lambda p:None,"Archivist")
    def test_sources_retry_history_and_isolation(self):
        answer=self.ask()
        self.assertEqual(answer["sources"][0]["path"],"Design.md")
        self.assertIn("Susan Kare",answer["answer"])
        self.assertEqual(self.ask()["id"],answer["id"])
        self.assertEqual(len(chat.history(self.state,self.thread)),1)
        with tempfile.TemporaryDirectory() as other:
            self.assertEqual(chat.history(Path(other)),[])
        self.source.unlink()
        self.assertEqual(chat.retrieve(self.state,[],"Macintosh","",None),[])
    def test_cloud_consent_and_request(self):
        chat.configure(self.state,{"provider":"deepseek","model":"test"},lambda p,b:p.write_bytes(b))
        with patch.object(chat, "complete",return_value="A cited answer [1].") as call:
            with self.assertRaises(sources.SourceError):self.ask()
            call.assert_not_called()
            self.payload["consent"]="deepseek"
            self.assertIn("[1]",self.ask()["answer"])
            self.assertIn("Susan Kare",call.call_args.args[1][-1]["content"])
    def test_https_shape_and_key_redaction(self):
        from unittest.mock import MagicMock
        import json
        response=MagicMock(status=200)
        response.read.return_value=b'{"choices":[{"message":{"content":"OK"}}]}'
        for provider in ("openai","deepseek"):
            with patch.dict(chat.KEYS,{provider:"synthetic-test"}),patch("vault_chat.http.client.HTTPSConnection") as client:
                client.return_value.getresponse.return_value=response
                self.assertEqual(chat.complete({"provider":provider,"model":"fake"},[]),"OK")
                self.assertNotIn("synthetic-test",json.dumps(chat.settings(self.state)))
                self.assertEqual(client.return_value.request.call_args.args[1],chat.CLOUD[provider][1])

if __name__=="__main__":unittest.main()
