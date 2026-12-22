#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ ! -x .venv/bin/python ]]; then
    "${PYTHON:-python3.12}" -m venv .venv
fi
.venv/bin/python setup_voice.py
exec .venv/bin/python voice.py
