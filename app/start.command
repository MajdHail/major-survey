#!/bin/bash
# Double-click to run the demo. Close this window to stop it.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
up() { curl -s localhost:11434/api/version >/dev/null; }
up || { ollama serve >/dev/null 2>&1 & }
until up; do sleep 0.5; done
ollama show gemma3:4b >/dev/null 2>&1 || ollama pull gemma3:4b
echo "Warming up..."
curl -s localhost:11434/api/chat -d '{"model":"gemma3:4b","keep_alive":"1h","options":{"num_ctx":8192}}' >/dev/null
(sleep 1; open http://localhost:3000) &
node server.mjs
