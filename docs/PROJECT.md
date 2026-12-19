# Cato TF Console: project brief

## What it is
A local web console for Cato Networks:
- **Read mode** queries the Cato GraphQL API.
- **Write mode** changes the account through the Cato Terraform provider.

It's meant for Cato employees and customers on their own work devices, so nobody has to set up the Terraform and catocli command-line tools by hand.

## Decisions so far
- **Single user.** One person per install. No user roles, approvers or shared keys.
- **Local install.** Runs on the user's own computer at `127.0.0.1`, with no phone access. A Docker/server build can come later.
- **Internal use only, with Terraform.** Terraform 1.6.6 is downloaded into `bin` and checked against HashiCorp's checksums. Terraform's BUSL license allows internal use.
- **Local state.** One engineer per account, with Terraform state kept locally. A second engineer brings an account in by importing it (planned for 0.3).
- **Colors: green = Read, red = Write.** The account, environment and mode are always shown in the top bar.
- **Environment colors stay off red and green:** Production = amber, Staging = blue, Lab = purple.
- **Keys:**
  - Encrypted at rest (DPAPI on Windows, Keychain on macOS) and never readable after they're entered. Only the last 4 characters are shown.
  - Can be set to never expire.
  - Color-coded by permission: View = read-only (green), Edit = write (red).
- **Read is query-only.** The server only runs queries from the catalog, and always forces the account ID to the account you picked.
- **Write forms come from the real provider schema** (`terraform providers schema -json`), so field names always match the installed provider.
- **Accounts are grouped by reseller.** A parent (reseller) account sits above its customer accounts.
- **UI rules:** things must always fit (nothing runs off the screen or overlaps), and wording is plain English.

## Architecture
```
public/        browser app (vanilla JS + CSS, no build step)
server/
  index.js     HTTP server on 127.0.0.1, routes, Host-header + session-token checks
  store.js     JSON files in %LOCALAPPDATA%\CatoTFConsole (or ~/.cato-tf-console)
  secrets.js   AES-256-GCM key encryption, master key protected by DPAPI / Keychain
  cato.js      GraphQL client, catalog-only queries, key test (accountSnapshot.id)
  tf.js        Terraform runner: one workspace per account, res_<name>.tf.json per resource;
               cloud vSocket deployments in <account>/cloud/<name>
  clouds.js    cloud credentials (AWS/Azure/Google), their tests, the AWS reboot step
  configs.js   saved configs (named Write form values, configs.json)
catalog/read.json   163 queries generated from catocli 3.3.0 (PyPI)
catalog/inputs.json every GraphQL input type and enum the queries use (catalog/build_inputs.py)
modules/       Cato's vSocket Terraform modules (vendored, see modules/NOTICE.md)
public/cloud-modules.js  the cloud module forms and their checks (browser + server)
test/          stand-in Cato API, stand-in AWS/Azure/Google APIs and stand-in Terraform (npm test)
```
- **Write flow:** write `pending.tf.json` → `terraform plan -out` → show the plan and flag any change you didn't ask for → apply → keep the resource as `res_<name>.tf.json`.
- **Plan files are deleted after apply or discard, and on startup,** because they hold variable values, including the key.

## Roadmap
- **0.1.0 (done):**
  - accounts and keys, Test key
  - Read mode: all queries, CSV batch, results table/JSON/request, downloads
  - Write mode: schema-driven forms, plan/apply/destroy
  - history and the Setup page
- **0.2 (in progress):**
  - done: dropdowns from Cato API enums, live state list, country/time zone pickers with favourites
  - done: write templates (shared by all accounts), prefilled values, links between resources (`@link:<item>` becomes `${type.<run>_<item>.id}`)
  - done: template runs by hand or one deployment per CSV row, planned and applied together (`dep_<name>.tf.json`)
  - done: States page per account (reads terraform.tfstate), edit a resource in place, destroy a resource or a deployment
  - done: CSV for single resources in Write mode (one deployment, rows checked incl. dropdown values)
  - done (0.2.0): in-app updates from GitHub. server/update.js checks main's package.json + CHANGELOG.md; applies with git pull (git installs) or the main tarball (ZIP installs); server/run.js restarts on exit 75. Bump package.json version and add a CHANGELOG.md section with every release.
  - next: read templates
- **0.3:**
  - import existing accounts using catocli export/import, bundled with an embedded Python
  - "plan shows no changes" check after an import
- **0.3.0:** installers built but PARKED (not published): managed devices would block unsigned installers, and signing with the Reaper Apple Developer ID would show that name as developer. Keep ZIP/Git installs. Revisit if Cato provides signing certs. Details: Windows: Inno Setup, per-user install in %LOCALAPPDATA%\Programs, bundled Node in runtime\, shortcut runs `Cato TF Console.cmd` (server window). macOS: .app with a small C launcher + universal Node; runs the console from a copy in ~/Library/Application Support/Cato TF Console/app so updates never modify the signed bundle; runs in the background (Stop button). Built by .github/workflows/release.yml on v* tags; mac signing/notarization via secrets (Apple Developer ID from the Reaper account). In-app Terraform download (server/terraform-install.js). Windows signing still open.
- **0.4.0 (done):** no JSON boxes anywhere. catalog/inputs.json (built by catalog/build_inputs.py from catocli models) holds every GraphQL input type; fields.js readBlock() turns a query's arguments into a provider-style block so read and write share one form engine. Lists of objects are "rows" fields (keys `list[i].field`, count `list#n`), maps of objects are rows with a Key box, *RefInput site/country/user/DHCP relay become live entityLookup pickers sent as {by, input}, other refs show "Find by" (filled with ID when the group is used) + "ID or name". Write site_id/host_id and rule site/host/user/interface ids are live pickers. test/coverage-tests.js fails if any read or write field (real provider 0.0.98 schema in test/fixtures) is a JSON box.
- **0.4.1–0.4.9 (done):** Expand/full screen results, Copy all, edit key permission, CSV column picker everywhere (per-resource sections for templates), scroll kept on redraw, Excel with dropdowns (public/xlsx.js: zip writer/reader, no deps; Rows/Help/hidden Lists sheets, named ranges, data validation) and .xlsx upload, ID lookup by name (sites as "Name (ID)", a site's LAN interface by name), "Check before planning" per-row confirmation for rows that touch existing sites (decision: site IDs are never auto-filled, the user confirms each row).
- **0.4.10–0.4.18 (done):** template auto-links (Site ID, a range on the site's native LAN by default), LAN interface/range/port/gateway checks before planning, destroying a site state-rm's its children, Forget… on States, collapsible menu and list column.
- **0.5.0 (done): cloud vSocket sites.**
  - Cloud credentials per Cato account (`clouds.json`, server/clouds.js): AWS access key (+ optional session token), Azure service principal (tenant, subscription, client ID, secret, expiry), Google service account key JSON. Encrypted like keys. Test: AWS STS GetCallerIdentity + EC2 DescribeImages (VSOCKET_AWS in aws-marketplace), DescribeKeyPairs, DescribeAddresses + Service Quotas L-0263D0A3 (SigV4 with Node crypto, checked against AWS's get-vanilla vector); Azure token + subscription + Microsoft.Authorization/permissions + Marketplace terms (accept from the console); Google JWT (RS256) + Compute project + Cato image.
  - Six single-vSocket modules (public/cloud-modules.js spec, shared by browser and server): aws-vpc, aws, azure-vnet, azure, gcp-vpc, gcp. Vendored in modules/ with shell steps removed (AWS reboot is done by the console via EC2 RebootInstances after apply; sleeps became time_sleep).
  - Each deployment is its own workspace `tf/<acct>/cloud/<name>` (main.tf.json with the Cato + cloud provider and `module "vsocket"`, a copy of the module, cloud.json meta, its own state). Same one-pending-plan-per-account flow; pending.json in the account folder carries `cloud` and `credId`. Azure runs with `-parallelism=1`. Destroy plans `-destroy` and removes the workspace when the state is empty. Credentials in use, and accounts with cloud sites, can't be removed.
  - Not verified against real clouds or real Terraform yet (the sandbox can't reach the registry): first lab run in AWS is the real test.
- **0.5.3 (done): HA vSocket sites.** Cato's four HA modules (aws-ha-vpc, aws-ha, azure-ha-vnet, azure-ha) vendored with every shell step removed (modules/NOTICE.md). The console applies them as a job in three Terraform steps (`applyCloudHa`): 1) everything up to the primary (`-target`), then reboot it (AWS), wait until Cato shows it connected, send `addSecondary…VSocket` itself, wait for the secondary's serial; 2) the secondary (`-target`), reboot it (AWS), wait until connected; 3) the rest (routed ranges, license). The approval plan runs with `ctfc_require_secondary=false` and is saved as `ha-approved.json`; each step's plan may only contain changes listed there with the same action. The page follows the job (`/api/tf/job`). A deployment that stopped part way is `complete: false` in cloud.json and shows Finish deployment on States (`/api/cloud/plan-resume`), which plans what's left and re-runs the steps (each skips what's done). Credential test also returns zones and free Elastic IPs. Mocks of the screens as plain HTML in docs/mocks/.
- **0.5.4 (done): saved configs.** `configs.json` (server/configs.js): {id, name, notes, kind single|cloud|template, type, typeName, acct (null = any account), fromAcct, label (Terraform name / deployment name / run name), credId (cloud), values, other, keepUpdated, history, lastDeployed, lastDestroyed, auto}. Form values only, flat `path -> string` (template runs: per item); the browser drops secret-looking keys (psk, md5_auth_key, password, …). Status (deployed now) is worked out from stateView on every list. A plan sent with `configId` + `form` is remembered in memory until its apply; a successful create records the deploy and, with keepUpdated, stores the form. Destroying a cloud deployment with `keepConfig` creates a config from cloud.json `values` if none matches (`auto: true`); any destroy marks matching configs `lastDestroyed`. UI: public/saved.js (Write › Saved tab, Save config dialog, banner on a form opened from a config). Opening a config saved in another account drops `*_id` values (except `@link:`).
- **Next:**
  - auto-update of the catalog and provider
- **Later:**
  - optional Docker image for a shared server install
  - phone access through Cato ZTNA

## Testing
1. `npm test`: stand-ins only, no network needed. Run it before every commit.
2. Lab account, read: run the common queries with the View key.
3. Lab account, write: create a site → check it in the CMA → destroy it from "Managed here".
4. Before touching a production account: read-only key first, then write.

## Prerequisites on a user's machine
Node.js 20+. Run `setup.bat` once (it downloads Terraform), then `start.bat`.
