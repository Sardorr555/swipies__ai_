from pathlib import Path
import os
import tempfile
import unittest
from unittest.mock import patch
from payment.payme.config import PaymeConfig, get_config


class ConfigTests(unittest.TestCase):
    def test_production_secret_is_not_in_repr(self):
        secret='synthetic-production-key';self.assertNotIn(secret,repr(PaymeConfig('a'*24,secret)))

    def test_return_origin_is_restricted(self):
        for origin in ['http://example.test','https://u:p@example.test','https://example.test/path','https://example.test?x=1','https://example.test#x']:
            with self.assertRaises(ValueError):PaymeConfig('a'*24,'synthetic-production-key',origin=origin)

    def test_actual_file_defaults_to_disabled_and_reads_only_production_key(self):
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder)/'production.env';p.write_text('PAYME_MERCHANT_ID='+'a'*24+'\nPAYME_PROD_KEY=synthetic-production-key\nPAYME_TEST_KEY=another-synthetic-key\n');p.chmod(0o600)
            with patch.dict(os.environ,{'PAYME_PRODUCTION_CONFIG_PATH':str(p)}):
                get_config.cache_clear();cfg=get_config();self.assertFalse(cfg.enabled);self.assertFalse(cfg.checkout_enabled);self.assertEqual(cfg.secret,'synthetic-production-key')
                if os.name!='nt':
                    p.chmod(0o644);get_config.cache_clear()
                    with self.assertRaises(ValueError):get_config()
            get_config.cache_clear()
