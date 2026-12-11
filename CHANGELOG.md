# Changelog

The console shows the notes for every version newer than yours before you update.

## 0.3.0 — 2026-12-11
- Groundwork for optional Windows and macOS installers (in `packaging/`, not published yet). Install from the ZIP or with Git as before.
- Download Terraform from inside the app (Setup, or the Write page), checked against HashiCorp's checksum. No PowerShell or terminal needed.
- Stop the console from the app (bottom of the left menu).
- Opening the console a second time just opens the running one in the browser.

## 0.2.0 — 2026-12-10
- Updates from GitHub: the console tells you when a new version is out and installs it for you (Git clone or downloaded copy), then restarts.
- CSV for single resources in Write mode: Generate CSV, fill one row per resource, upload, plan and apply them together.
- CSV rows are checked before planning, including dropdown values such as site type and state.
- Templates: pick resources, prefill values, link IDs between resources, run by hand or once per CSV row.
- States page: everything in each account's Terraform state, with edit and destroy.
- Dropdowns for known values, searchable country, state and time zone pickers, interface ports per socket model.

## 0.1.0 — 2026-11-19
- First version: accounts and encrypted keys, Read mode for every Cato API query, Write mode through Terraform.
