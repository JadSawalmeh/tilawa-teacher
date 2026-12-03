#!/bin/bash
# Starts the Tilawa tajweed checker on this Mac. Double-click it in Finder; leave the window open while you practise.
cd "$(dirname "$0")" || exit 1

if [ ! -x .venv/bin/python ]; then
  echo "Setting up for the first time. This downloads about 2 GB and takes a while..."
  PY=""
  for c in python3.13 python3.12 python3.11 python3.10 python3; do
    if command -v "$c" >/dev/null 2>&1 && "$c" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' 2>/dev/null; then
      PY="$c"; break
    fi
  done
  if [ -z "$PY" ]; then
    echo
    echo "This needs Python 3.10 or newer. Install it from https://www.python.org/downloads/macos/"
    echo "(the macOS installer), then double-click this file again."
    read -r -p "Press Return to close."
    exit 1
  fi
  "$PY" -m venv .venv || { read -r -p "Setup failed. Press Return to close."; exit 1; }
  .venv/bin/python -m pip install --upgrade pip
  .venv/bin/python -m pip install torch -r requirements.txt || { echo; echo "Setup failed. Ask Claude for help and include the message above."; read -r -p "Press Return to close."; exit 1; }
fi

.venv/bin/python server.py
read -r -p "The checker stopped. Press Return to close."
