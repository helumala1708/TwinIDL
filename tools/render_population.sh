#!/usr/bin/env bash
# Synthetic people for calibration: build, render, sheet.  render_population.sh [split ...]   (default: everything except the sealed held-out set)
cd "$(dirname "$0")/.."
export KP_OUT=dist-qa
if [ "$KP_BASE" = masculine ]; then PD=pop_m; MF=--masculine; else PD=pop; MF=; fi
S=${@:-reference train validation}
for s in $S; do rm -rf phase2-output/$PD/$s; done
.venv/Scripts/python tools/build_identity_space.py pop $S
for s in $S; do (cd desktop && node_modules/.bin/electron qa/bench.mjs --person $MF --jobs ../phase2-output/$PD/$s/jobs_*.json 2>&1 | grep -E "FAILED|rror:" | head -3); rm -f phase2-output/$PD/$s/jobs_*.json; done
.venv/Scripts/python tools/sheet.py phase2-output/$PD.png 8 $(for i in 00{1..9} 01{0..9} 02{0..4}; do echo phase2-output/$PD/validation/$i.png; done)
.venv/Scripts/python -c "from PIL import Image; i=Image.open('phase2-output/$PD.png'); i.thumbnail((1800,1800)); i.save('phase2-output/$PD.png')"
