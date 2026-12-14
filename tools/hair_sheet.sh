#!/usr/bin/env bash
# Renders every hairstyle asset from three views: phase2-output/n.png
cd "$(dirname "$0")/../desktop"; npm run -s typecheck; npm run -s build; node_modules/.bin/electron qa/bench.mjs --person ../phase2-output/j_n.json 2>&1 | grep -E "FAIL|rror:|locks" | grep -v Security
cd ..; .venv/Scripts/python tools/sheet.py phase2-output/n.png 6 $(for s in short-straight shoulder-straight long-straight short-wavy shoulder-wavy long-wavy short-curly long-curly coily ponytail bun shoulder-bangs; do for y in 0 40 150; do echo phase2-output/n/${s}_$y.png=$s; done; done)
