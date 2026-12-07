#!/bin/sh
# Copy the shared JS into the Apps Script folder (paste these .gs files into the Sheet's Apps Script editor).
cd "$(dirname "$0")/.." || exit 1
cp js/scoring.js apps-script/Scoring.gs
cp js/demo-season.js apps-script/Demo.gs
echo "apps-script/Scoring.gs and Demo.gs updated"
