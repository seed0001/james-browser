@echo off
title Put out a new version of James
cd /d "%~dp0"
node installer\release.mjs %*
pause
