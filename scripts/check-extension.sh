#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
for file in extension/*.js; do node --check "$file"; done
glib-compile-schemas --strict --dry-run extension/schemas
python3 - <<'PY'
import json
import xml.etree.ElementTree as ET
from pathlib import Path
metadata = json.loads(Path('extension/metadata.json').read_text())
assert metadata['uuid'] == 'sysbar@nyaco.cn'
assert metadata['shell-version']
ET.parse('interfaces/io.github.Nyakooo.SysBar1.xml')
PY
for file in scripts/*.sh; do sh -n "$file"; done
