import os
import tempfile
import unittest
from pathlib import Path

from village import config


class ConfigTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.env = Path(self.dir.name) / ".env"

    def write(self, text, mode=0o600):
        self.env.write_text(text, encoding="utf-8")
        os.chmod(self.env, mode)

    def test_reads_keys_and_lists_ready_providers(self):
        self.write("# note\nGROQ_API_KEY=abc123456789xyz\nGEMINI_API_KEY=\n")
        settings = config.load(self.env, environ={})
        self.assertEqual(settings.providers_ready(), ["groq"])

    def test_provider_with_two_keys_needs_both(self):
        self.write("CLOUDFLARE_API_TOKEN=tok_tok_tok_tok\n")
        self.assertEqual(config.load(self.env, environ={}).providers_ready(), [])
        self.write("CLOUDFLARE_API_TOKEN=tok_tok_tok_tok\nCLOUDFLARE_ACCOUNT_ID=acct\n")
        self.assertEqual(
            config.load(self.env, environ={}).providers_ready(), ["cloudflare"]
        )

    def test_refuses_env_file_others_can_read(self):
        self.write("GROQ_API_KEY=abc123456789xyz\n", mode=0o644)
        with self.assertRaises(config.ConfigError):
            config.load(self.env, environ={})

    def test_missing_env_file_is_fine(self):
        settings = config.load(self.env, environ={})
        self.assertEqual(settings.providers_ready(), [])

    def test_real_environment_wins_over_file(self):
        self.write("GROQ_API_KEY=from_file_000000\n")
        settings = config.load(self.env, environ={"GROQ_API_KEY": "from_env_1111111"})
        self.assertEqual(settings.keys["GROQ_API_KEY"], "from_env_1111111")

    def test_keys_never_appear_in_repr_or_mask(self):
        self.write("GROQ_API_KEY=supersecretvalue9876\n")
        settings = config.load(self.env, environ={})
        self.assertNotIn("supersecret", repr(settings))
        self.assertEqual(config.mask("supersecretvalue9876"), "****9876")
        self.assertEqual(config.mask("short"), "****")


if __name__ == "__main__":
    unittest.main()
