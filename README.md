# Cato TF Console

A local web console for Cato Networks:
- **Read mode:** runs any of the 163 queries in the Cato GraphQL API, straight from your computer.
- **Write mode:** creates, changes and destroys Cato resources with Terraform, with a plan you approve first. One at a time, from a CSV, or from templates.

It runs only on your computer (`127.0.0.1`). There is no cloud service, and nothing to `npm install`.

## Install

You need **Node.js 20 or newer** (https://nodejs.org, the LTS version is fine). Get the console one of two ways:

- **Download (no Git needed):** on the GitHub page, press **Code → Download ZIP** and unzip it somewhere you keep tools, for example `C:\Tools\cato-tf-console`.
- **With Git:** `gh repo clone VacRepos/cato-tf-console` (or `git clone https://github.com/VacRepos/cato-tf-console`).

Then, in that folder:

| | Windows | macOS / Linux (Terminal) |
|---|---|---|
| Once: download Terraform | double-click `setup.bat` | `bash setup.sh` |
| Every time: start | double-click `start.bat` | `bash start.sh` |

Your browser opens `http://127.0.0.1:8740`. Add your account and its keys, then press **Test key**. To stop the console, close the start window, press Ctrl+C in it, or use **Stop the console** in the app.

`setup` downloads Terraform 1.6.6 into the console's own `bin` folder and checks it against HashiCorp's published checksum. Read mode works without it.

## Updates

The console checks GitHub when it starts and every 6 hours. When there's a newer version, a bar under the top bar says **Update available**, with **What's new** and **Update now**. Updating:
- **Git copy:** runs `git pull`. It refuses if you've edited the app's files, so nothing of yours is overwritten.
- **Downloaded copy:** downloads the new version from GitHub and replaces the files that changed.

Then the console restarts and the page reloads. Your accounts, keys, templates and Terraform state are never touched: they live in the data folder, not the app folder. Turn automatic checks off, or check now, under **Setup → Updates**.

If the GitHub repository is private, updates need a GitHub sign-in with access to it: run `gh auth login` once, or set a `GITHUB_TOKEN`.

## Installers (not published yet)

`packaging/` can build a Windows Setup.exe and a macOS .dmg with Node included. They aren't published: on managed devices, unsigned installers are usually blocked, and signing needs certificates under the right company name. To switch it on later, move `packaging/release.yml` to `.github/workflows/release.yml` and push a version tag; `packaging/release.yml` explains the signing secrets.

## First run with a lab account

1. **Account ID.** It's the number in the CMA address bar: `https://…/#/account/12345/…`.
2. **Keys.** In the CMA, go to Administration → API Management → API Keys → New. Make two keys:
   - a **View** key, for Read mode
   - an **Edit** key, for Write mode

   If you set an IP allowlist on a key, use the address shown under **Setup → Check my public IP**. With the Cato client connected, that's your Cato egress IP.
3. **Add them in the console.** Go to Accounts & keys → Add account, then add both keys. **Save and test** confirms with Cato that each key belongs to that account.
4. **Try Read.** On the **Run** page, pick **Entity Lookup**, set Type to `site`, then press **Run query**.
5. **Try Write.** Switch the top bar to **Write**. The first time, press **Load provider schema**: the console downloads the Cato provider and builds every form from it. Pick a resource, fill in the required fields, press **Run plan**, read the plan, then press **Approve and apply**.

   Use **States → Destroy…** to clean up anything you created.

## What's in it

- **Accounts and keys.**
  - Reseller and customer grouping, color-coded keys (green = read-only, red = write), keys that never expire, and Test key.
  - Key values are encrypted on save and can't be read back.
  - **Edit details** switches a key between read-only and write, or renames it, without entering the value again.
- **Read mode.**
  - All 163 queries from the Cato schema (catocli 3.3.0), with forms generated from the schema: every option is a box, dropdown, tick box or list with + Add. No JSON to type.
  - Sites are picked from a list loaded from Cato.
  - The account ID is always forced to the account you picked.
  - A CSV option that runs one query per row, with Generate CSV.
  - Results as a table, raw JSON, and the exact request. Download as CSV or JSON, or **Copy all** (pastes into Excel as columns). **Expand** shows them larger, or full screen.
- **Write mode.**
  - Every resource in the Cato Terraform provider, with forms generated from the provider's own schema.
  - Lists of settings (e.g. firewall rule sources) use + Add / Remove. Site and host IDs are picked from a list loaded from Cato.
  - Dropdowns for every value with a known list (from the Cato API), searchable country/state/time zone pickers with starred countries, and a clear prompt for typed values (bandwidth in Mbps, CIDR, IPs).
  - Plan, approve, apply. A warning if a plan changes anything you didn't ask for.
  - Production accounts need the account name typed before an apply.
- **CSV in Write mode.** Switch **Values from** to **CSV file**, tick the optional columns you want (required ones are always included), press **Generate CSV** or **Excel with dropdowns** (every fixed list is a dropdown, with a Help sheet), fill one row per resource, upload it, then plan and apply all rows together. Rows are checked first, including dropdown values like site type and state.
- **Check before planning.** CSV or Excel rows that change an existing site show that site as Cato names it, and the ports. Tick each row to apply.
- **Templates.** Pick resources with check boxes, prefill the values that stay the same, and link ID fields to another resource in the same template (e.g. a static host on the site the template creates). Shared by all accounts.
- **Template runs.** Run a template from Write mode by hand, or once per CSV row (Generate CSV gives the columns). Everything is planned and applied together as one deployment.
- **States.** Everything in each account's Terraform state, grouped by deployment, with Cato IDs. Edit a resource's settings, destroy one resource or a whole deployment.
- **Cloud vSocket sites.** Deploy a vSocket in AWS, Azure or Google Cloud (a new network or an existing one) with Cato's own vSocket modules. Each Cato account has its own **cloud credentials** under Accounts & keys, encrypted like API keys, with a Test that checks sign-in and what the cloud account still needs (the Cato image, key pairs, Elastic IPs, Azure image terms). The deployment shows on States as one item; destroying it removes the VM, its network and the Cato site. **Setup › Cloud guide** lists what to set up in each cloud first.
- **Saved configs.** Save what you typed in any Write form under a name (Save config…), and find it under Write › Saved, with whether it's deployed now. Deploy again opens the form with those values. Destroying a cloud vSocket site keeps its values there. Never holds secrets.
- **HA vSocket sites.** Two vSockets in one Cato site (AWS and Azure, new or existing network), with Cato's HA modules. Cato's modules ran shell steps in the middle (reboots, a curl call that adds the secondary, long sleeps); the console does those itself and applies in steps, showing each one (20–30 minutes). If it stops part way, **Finish deployment** on States picks up from there.
- **History** of every query, change and key update.

### Not in this version yet

- Read templates (saved query combinations).
- Importing resources that already exist in an account (brownfield). They will show up under States when import arrives.
- Signed installers.

## How your keys are protected

- **The browser never sees a key after you save it.** The server only returns the key's name and last 4 characters.
- **Encrypted at rest.** Keys are encrypted with AES-256-GCM. The master key is protected by:
  - **Windows:** DPAPI, tied to your Windows login (through Windows PowerShell)
  - **macOS:** the login Keychain
  - **Linux:** a 0600 file in the data folder
- **Only unlocked while in use.** A key is decrypted in memory only for one API call or Terraform run, and is passed to Terraform as an environment variable.
- **Cloud credentials are kept the same way.** AWS keys, Azure client secrets and Google service account keys are encrypted with the same master key, only their last 4 characters (and the project or account they belong to) are shown, and they reach Terraform only as environment variables (`AWS_*`, `ARM_*`, `GOOGLE_CREDENTIALS`) during a plan or apply. Terraform's output is scrubbed of them.
- **No key left in plan files.** Terraform writes variable values into saved plan files, so plans are deleted after apply or discard, and on every startup.
- **Locked to this computer and this tab.** The server listens on 127.0.0.1 only. It rejects requests from other websites (it checks the Host header and requires a per-session token).

## Where data lives

- Windows: `%LOCALAPPDATA%\CatoTFConsole`
- macOS / Linux: `~/.cato-tf-console`

That folder holds your accounts, encrypted keys and cloud credentials, history, and each account's Terraform workspace and **state** (`tf\<accountId>\terraform.tfstate`). Each cloud vSocket site has its own workspace and state in `tf\<accountId>\cloud\<name>`, with its own copy of Cato's module. Note that Terraform state can hold values the cloud returns (for example the VM admin password Cato's Azure module generates), so protect this folder like the keys. Back it up. If you lose the state, Terraform no longer knows what it created.

To use a different folder, set the `CTFC_DATA_DIR` environment variable before starting.

## Settings (environment variables)

| Variable | What it does |
|---|---|
| `CTFC_PORT` | Port to use instead of 8740 |
| `CTFC_DATA_DIR` | Where data is stored |
| `CTFC_MASTER_KEY` | Use this passphrase as the master key instead of DPAPI or the Keychain. Useful if PowerShell is blocked. Changing it makes existing saved keys unreadable. |
| `CTFC_NO_BROWSER` | Set to `1` to stop the browser opening automatically |
| `TF_VERSION` | Terraform version for `setup.bat` (default 1.6.6) |

## Troubleshooting

- **"Port 8740 is in use"**: the console is probably already running. Close the other window, or set `CTFC_PORT`.
- **`setup.bat` can't download Terraform**: download `terraform_1.6.6_windows_amd64.zip` from https://releases.hashicorp.com/terraform/1.6.6/ yourself and put `terraform.exe` in the `bin` folder. Or point to an existing terraform.exe under **Setup**.
- **"Couldn't check for updates"** under Setup: the console must reach `api.github.com`. If the repository is private, run `gh auth login` once.
- **"Load provider schema" fails**: Terraform must reach `registry.terraform.io`. Behind a proxy, set `HTTPS_PROXY` before running `start.bat`.
- **Key test says "Unauthorized"**, check three things:
  - the key value
  - that it hasn't expired
  - that your public IP is on the key's allowlist
- **Key test says the key belongs to another account**: the account ID you entered doesn't match the key.
- **Keys can't be decrypted after moving to a new PC**: this is by design, since DPAPI ties the master key to your Windows login on that PC. Use **Replace value** to enter the keys again.

## Tests

`npm test` runs the tests against a stand-in Cato API, stand-in AWS/Azure/Google APIs and a stand-in Terraform (in `test/`). No network access is needed.
