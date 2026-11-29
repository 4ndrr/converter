#!/bin/zsh
# Dubbelklik om de converter te starten (opent http://localhost:4390)
cd "${0:A:h}"
[ -d node_modules ] || npm install
if lsof -iTCP:4390 -sTCP:LISTEN >/dev/null 2>&1; then
  open http://localhost:4390
else
  (sleep 1 && open http://localhost:4390) &
  node server.mjs
fi
