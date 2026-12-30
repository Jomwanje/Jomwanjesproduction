import os
import re
import sys
from pathlib import Path


config_path = Path(__file__).resolve().parents[2] / "client-portal-config.js"
config = config_path.read_text(encoding="utf-8")
values = {}
for name, pattern in {
    "SUPABASE_URL": r'\bsupabaseUrl:\s*"([^"]+)"',
    "SUPABASE_ANON_KEY": r'\bsupabasePublishableKey:\s*"([^"]+)"',
}.items():
    match = re.search(pattern, config)
    if not match:
        raise SystemExit(f"Could not read {name} from {config_path}")
    values[name] = match.group(1)

environment_file = Path(sys.argv[1] if len(sys.argv) > 1 else os.environ["GITHUB_ENV"])
with environment_file.open("a", encoding="utf-8") as output:
    for name, value in values.items():
        output.write(f"{name}={value}\n")
