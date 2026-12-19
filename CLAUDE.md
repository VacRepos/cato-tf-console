# Working on Cato TF Console

Read docs/PROJECT.md first. It has the decisions, architecture and roadmap.

## Rules for changes
- **No runtime dependencies.** Node built-ins only on the server, and vanilla JS/CSS in `public/`, with no build step. Node 20+.
- **Primary platform: Windows.** The user works in CMD across two PCs. Keep `.bat` and `.ps1` files in CRLF.
- **Never let a key value leave the server.** Not in API responses, logs, history, files or plan files. Show only the last 4 characters.
- **Read mode stays query-only.** Never send a mutation from Read mode. The only mutations in `cato.js` are the two fixed HA calls (`addSecondaryAwsVSocket`/`addSecondaryAzureVSocket`), sent only while applying an approved HA plan with a write key. Always force the account ID to the selected account.
- **Write mode goes through Terraform only.** Production applies require the typed account name, and the server enforces it too.
- **UI:**
  - green = Read, red = Write
  - environment colors are amber, blue and purple, never red or green
  - account and mode always visible in the top bar
  - things must fit at 390, 768, 1100 and 1440 px widths
  - plain-English labels and messages
- **Site IDs are never auto-filled.** CSV/Excel rows that touch an existing site must be confirmed row by row (Check before planning). IDs nobody can know (e.g. a site's LAN interface) may be looked up from names.
- **Cloud credentials follow the key rules.** AWS/Azure/Google secrets are encrypted with the same master key (server/clouds.js), never returned to the browser, and reach Terraform only as environment variables during a plan or apply; `run()` scrubs them from output. They belong to one Cato account only.
- **Cloud vSocket modules are vendored in `modules/`** (Cato's Apache-2.0 modules). Never add a step that runs a shell command (`null_resource`/`local-exec`): it breaks on Windows. HA modules are applied in three steps by `applyCloudHa` (server/tf.js); their `ha.phase2/phase3` lists in cloud-modules.js must name every resource that needs the secondary in Cato first. Update modules/NOTICE.md (commit and changes) when re-vendoring, and keep public/cloud-modules.js in step with the modules' variables (`test/cloud-tests.js` checks it).
- **Saved configs never hold secrets.** Only form values go in configs.json; `public/saved.js` drops secret-looking keys (`SECRET_KEY`), cloud credentials are referenced by id. Keep it that way when a form gains a sensitive field.
- **No JSON boxes.** Every read and write option must be a form box; `test/coverage-tests.js` enforces it. A new field kind needs a form control, not a JSON fallback.
- **Before committing:** run `npm test` and check the screens at those widths.
- **Commit messages:** short summary, then what changed and why.

- Releasing: bump `version` in package.json and add a `## x.y.z — date` section to CHANGELOG.md. The in-app updater compares versions on main, so a push without a version bump isn't offered as an update. Installers are parked: packaging/release.yml is inactive until moved to .github/workflows/ (decision 2026-12-11: managed devices, signing name issue).
- The macOS app runs the console from ~/Library/Application Support/Cato TF Console/app, never from inside the bundle: keep it that way so updates don't break the signature.
- start.bat/start.sh run server/run.js (restarts after updates). Don't change them unless necessary: Windows reads a running .bat from disk.
