#!/bin/sh
# Read-only, hashed copy of the code and shared assets:  sh tools/checkpoint.sh <name>
cd "$(dirname "$0")/.." || exit 1
D=checkpoints/$1; [ -e "$D" ] && { echo "$D exists"; exit 1; }
mkdir -p "$D"
tar --exclude=node_modules --exclude='dist*' --exclude=smoke-output --exclude=__pycache__ -cf - assets/neutral assets/masculine backend contracts desktop docs tools README.md CLAUDE.md .gitignore | tar xf - -C "$D"
cd "$D" && find . -type f ! -name SHA256SUMS -print0 | xargs -0 sha256sum > SHA256SUMS && sha256sum -c --quiet SHA256SUMS && chmod -R a-w . && echo "$D saved"
