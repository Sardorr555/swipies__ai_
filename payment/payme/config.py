from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse
import os
import re
import stat


@dataclass(frozen=True)
class PaymeConfig:
    merchant_id: str
    secret: str = field(repr=False)
    login: str = "Paycom"
    origin: str = "https://api.swipies.app"
    enabled: bool = False
    checkout_enabled: bool = False

    def __post_init__(self):
        if not re.fullmatch(r"[a-fA-F0-9]{24}", self.merchant_id):
            raise ValueError("Payme merchant identifier is missing or invalid")
        if not isinstance(self.secret, str) or len(self.secret) < 16 or ":" in self.login or not self.login:
            raise ValueError("Payme production credentials are missing or invalid")
        url = urlparse(self.origin)
        if url.scheme != "https" or not url.hostname or url.username or url.password or url.path not in ["", "/"] or url.query or url.fragment:
            raise ValueError("Payme return origin must be HTTPS")


@lru_cache(maxsize=1)
def get_config():
    path = Path(os.environ.get("PAYME_PRODUCTION_CONFIG_PATH", "/etc/swipies-payme/production.env"))
    if os.name != "nt" and stat.S_IMODE(path.stat().st_mode) & 0o077:
        raise ValueError("Payme credentials require private permissions")
    values = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.lstrip().startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip("\"'")
    return PaymeConfig(merchant_id=values.get("PAYME_MERCHANT_ID", ""), secret=values.get("PAYME_PROD_KEY", ""),
                       login=values.get("PAYME_LOGIN", "Paycom"), origin=values.get("PAYME_PUBLIC_ORIGIN", "https://api.swipies.app").rstrip("/"),
                       enabled=values.get("PAYME_ENABLED", "0") == "1", checkout_enabled=values.get("PAYME_CHECKOUT_ENABLED", "0") == "1")
