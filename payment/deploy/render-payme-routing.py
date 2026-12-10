"""Render the private Nginx auth router. Never print credentials or commit its output."""
from pathlib import Path
import base64
import os
import secrets

if os.geteuid() != 0:
    raise SystemExit("Run as root on the prepared payment host")
env = Path("/etc/swipies-payme/payme.env")
values = dict(line.split("=", 1) for line in env.read_text().splitlines() if "=" in line and not line.startswith("#"))
assert values.get("PAYME_MODE") == "sandbox" and len(values.get("PAYME_TEST_KEY", "")) >= 16
auth = base64.b64encode((values.get("PAYME_LOGIN", "Paycom") + ":" + values["PAYME_TEST_KEY"]).encode()).decode()
target = Path("/etc/nginx/conf.d/swipies-payme-routing.conf")
data = ('# Private runtime map: preserves the approved sandbox using its own key.\n'
        'map_hash_bucket_size 128;\n'
        'map $http_authorization $swipies_payme_endpoint {\n'
        '    default http://127.0.0.1:9380/v1/payme/merchant;\n'
        '    "Basic ' + auth + '" http://127.0.0.1:4318/api/payme;\n'
        '}\n')
temp = target.with_name(target.name + ".tmp-" + secrets.token_hex(4))
fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w") as f:
    f.write(data)
    f.flush()
    os.fsync(f.fileno())
os.replace(temp, target)
print("Private Payme routing map rendered. Validate nginx -t before reloading.")
