@echo off
rem Builds and starts the CURRENT application. release\ holds packaged builds; see docs\FINAL_REFINEMENT_REPORT.md
set ELECTRON_RUN_AS_NODE=
set NODE_OPTIONS=
cd /d "%~dp0desktop"
npm start
