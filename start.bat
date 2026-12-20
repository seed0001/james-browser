@echo off
rem James: the app he lives in (his pages and the browser). Opening it starts him; closing it stops him.
rem Uses the same Discord login as Jarvis local, and the same graphics card: run one of the two at a time.
cd /d "%~dp0"
if not exist node_modules\electron\dist\electron.exe (
  echo Getting what James needs...
  call npm install --no-audit --no-fund
  node node_modules\electron\install.js
)
start "" "node_modules\electron\dist\electron.exe" browser\main.js %*
