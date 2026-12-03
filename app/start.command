#!/bin/bash
# Double-click to run the demo. Close this window to stop it.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
up() { curl -s localhost:11434/api/version >/dev/null; }
up || { ollama serve >/dev/null 2>&1 & }
until up; do sleep 0.5; done
ollama show granite4:micro-h >/dev/null 2>&1 || ollama pull granite4:micro-h
echo "Warming up..."
curl -s localhost:11434/api/chat -d '{"model":"granite4:micro-h","keep_alive":"1h","options":{"num_ctx":4096}}' >/dev/null
(sleep 1; open http://localhost:3000) &
node server.mjs
