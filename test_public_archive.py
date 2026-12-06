import unittest
from pathlib import Path
from unittest.mock import patch

import contacts
import local_setup

ROOT = Path(__file__).resolve().parent

class PublicArchiveTests(unittest.TestCase):
    def test_bilingual_network_and_simulation(self):
        for language in ("en", "zh"):
            root = ROOT / "examples" / "jobs" / language
            network = contacts.network(root / "Connections", contacts.snapshot(root / "Connections"))
            self.assertEqual(len(network["people"]), 15)
            self.assertEqual(len(network["events"]), 7)
            self.assertGreaterEqual(len(network["edges"]), 21)
            self.assertTrue(all(edge["sources"] for edge in network["edges"]))
            files = list((root / "Vault/AI 同步/腾讯会议").glob("*.md"))
            self.assertEqual(len(files), 1)
            self.assertIn("Simulated" if language == "en" else "模拟", files[0].name)

    def test_model_discovery_separates_text_from_embedding(self):
        with patch.object(local_setup, "ollama", return_value={"models":[{"name":"qwen-local"}]}), patch.object(local_setup,"compatible",return_value={"data":[{"id":"text-embedding-demo"},{"id":"local-instruct"}]}):
            self.assertEqual(local_setup.models(),["qwen-local","Local API · local-instruct"])

if __name__ == "__main__":
    unittest.main()
