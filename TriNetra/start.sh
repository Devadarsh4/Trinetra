#!/usr/bin/env sh
set -eu

if [ ! -x .venv/bin/python ]; then
  python3 -m venv .venv
fi
.venv/bin/python -m pip install -r backend/requirements.txt

if [ -n "${TRINETRA_SSL_CERTFILE:-}" ] || [ -n "${TRINETRA_SSL_KEYFILE:-}" ]; then
  if [ -z "${TRINETRA_SSL_CERTFILE:-}" ] || [ -z "${TRINETRA_SSL_KEYFILE:-}" ]; then
    echo "Set both TRINETRA_SSL_CERTFILE and TRINETRA_SSL_KEYFILE, or neither." >&2
    exit 1
  fi
  exec .venv/bin/python -m uvicorn main:app --app-dir backend --host 0.0.0.0 --port 8000 \
    --ssl-certfile "$TRINETRA_SSL_CERTFILE" --ssl-keyfile "$TRINETRA_SSL_KEYFILE"
fi
exec .venv/bin/python -m uvicorn main:app --app-dir backend --host 0.0.0.0 --port 8000
