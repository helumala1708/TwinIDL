#!/usr/bin/env bash
# Rebuild every derived identity asset from the hashed master (see docs/AVATAR_ENGINE.md). Needs the dump from dump_master.py.
set -e
cd "$(dirname "$0")/.."
PY=.venv/Scripts/python
quiet() { grep -vE "W0000|INFO|WARNING|inference_feedback" || true; }
bench() { (cd desktop && node_modules/.bin/electron qa/bench.mjs "../phase2-output/$1/jobs.json" 2>&1 | grep -E "FAIL|Error:" || true); }
$PY tools/make_test_faces.py && bench faces                      # the average human is needed for landmarks
$PY tools/build_identity_field.py 2>&1 | quiet | grep -E "landmark|centres"
$PY tools/make_test_faces.py && bench faces                      # re-render with the final landmark map
$PY tools/make_test_faces.py calibration && bench calib
$PY tools/calibrate.py 2>&1 | quiet
$PY tools/evaluate_fit.py 2>&1 | quiet
