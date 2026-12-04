from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlparse
import os
import stat


@dataclass(frozen=True)
class ClickConfig:
    service_id: str
    merchant_id: str
    merchant_user_id: str
    secret: str = field(repr=False)
    origin: str = "https://api.swipies.app"
    enabled: bool = True
    checkout_enabled: bool = False

    def __post_init__(self):
        if not all(str(v).isdigit() and int(v) > 0 for v in [self.service_id, self.merchant_id, self.merchant_user_id]):
            raise ValueError("Click identifiers are missing or invalid")
        if not isinstance(self.secret, str) or len(self.secret) < 8:
            raise ValueError("Click secret is missing or invalid")
        url = urlparse(self.origin)
        if url.scheme != "https" or not url.hostname or url.username or url.password or url.path not in ["", "/"] or url.query or url.fragment:
            raise ValueError("Click public origin must be an HTTPS origin")


@lru_cache(maxsize=1)
def get_config():
    path = Path(os.environ.get("CLICK_CONFIG_PATH", "/etc/swipies-click/click.env"))
    values = {}
    if path.is_file():
        if os.name != "nt" and stat.S_IMODE(path.stat().st_mode) & 0o077:
            raise ValueError("Click runtime configuration must have private permissions")
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip() and not line.lstrip().startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                values[key.strip()] = value.strip().strip("\"'")
    for name in ["CLICK_SERVICE_ID", "CLICK_MERCHANT_ID", "CLICK_MERCHANT_USER_ID", "CLICK_SECRET_KEY", "CLICK_PUBLIC_ORIGIN", "CLICK_ENABLED", "CLICK_CHECKOUT_ENABLED"]:
        if name in os.environ:
            values[name] = os.environ[name]
    return ClickConfig(
        service_id=values.get("CLICK_SERVICE_ID", ""), merchant_id=values.get("CLICK_MERCHANT_ID", ""),
        merchant_user_id=values.get("CLICK_MERCHANT_USER_ID", ""), secret=values.get("CLICK_SECRET_KEY", ""),
        origin=values.get("CLICK_PUBLIC_ORIGIN", "https://api.swipies.app").rstrip("/"),
        enabled=values.get("CLICK_ENABLED", "0") == "1",
        checkout_enabled=values.get("CLICK_CHECKOUT_ENABLED", "0") == "1",
    )
