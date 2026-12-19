# Changelog

The console shows the notes for every version newer than yours before you update.

## 0.5.5 — 2026-12-18
- **Save config** stands out: a solid button with an icon at the top of every Write form.
- The groups in Write's resource list (Cloud vSocket sites, Sites, …) start collapsed. The console remembers which ones you opened, and the last resource you picked, the next time you use it (kept in this browser).

## 0.5.4 — 2026-12-18
- **Saved configs.** Every Write form (a single resource, a cloud vSocket site, or a template run) has a **Save config…** button. Name what you typed, add notes, and save it for this account only or for any account. Nothing secret is saved: keys, passwords and pre-shared keys are left out, and cloud credentials are saved by name.
- Write has a new **Saved** tab next to Resource and Template. Each saved config shows whether it's deployed now (worked out from the account's state), its values and its history, with Rename, Duplicate and Delete. **Deploy again…** opens the form with its values; nothing changes until you plan and apply.
- A form opened from (or saved as) a config shows where it came from, with **Save** (put the form's values into it) and **Save as new…**. With "keep it up to date when I apply" on, a successful apply stores the values that were deployed.
- Destroying a cloud vSocket site keeps its values in Saved (a box in the approval dialog, ticked by default), so it can be deployed again later.
- Opened in another account, a config saved for any account leaves out site IDs, interface IDs and credentials for you to fill in.
- Saved configs are in configs.json in the console's data folder, like state: updates don't touch them.
- The Write list's first tab is now called Resource.

## 0.5.3 — 2026-12-18
- **HA vSocket sites.** Cloud vSocket sites has a new section, High availability · two vSockets, with Cato's HA modules: AWS (new VPC or your VPC) and Azure (new VNet or your VNet). One Cato site gets a primary and a secondary vSocket; if the primary fails, the secondary takes over.
- Cato's HA modules ran shell commands in the middle of the deployment (reboots with the AWS CLI, a curl call to the Cato API that adds the secondary with your API key on the command line, and sleeps of up to 8 minutes). The console does all of that itself and applies in steps: the primary, then it waits until Cato shows the primary connected, adds the secondary in Cato, creates the secondary, waits until it's connected, then adds routed ranges and the license. It shows each step while it runs (20–30 minutes). Every step is checked against the plan you approved: anything that plan didn't list stops the run.
- If an HA deployment stops part way (or the console is closed), States marks it **Not finished** with a **Finish deployment** button that plans what's left and picks up where it stopped.
- The HA forms check that the two vSockets don't share a subnet or an address, and that the floating IP (Azure) is its own address.
- Before you plan (HA): availability zones in the region, free Elastic IPs (HA needs 4), and the extra IAM rights (AWS) or role-assignment rights (Azure) it needs. The AWS credential test now also lists the region's availability zones.
- Guide: the module reference covers the four HA modules, and the cloud guide lists what HA needs in each cloud.

## 0.5.2 — 2026-12-14
- **Guide** in the left menu: the whole install and deployment guide inside the console (getting started, install on Windows and Mac, accounts and keys, Read and Write, cloud setup, cloud credentials, deploying a vSocket site, updates and your data, troubleshooting), with a **Download as PDF** button. It also has a **vSocket module reference**: for each of the six modules, what it's for, how it works step by step, what it creates in Cato and in the cloud, what it asks for, and what to know.
- “What do I need?” and Setup's cloud guide button open the Guide at Cloud setup.
- AWS new VPC: the “Allowed inbound ranges” hint now says that Cato's current module asks for them but doesn't apply them (the vSocket's public side has no inbound rules; it only connects out).

## 0.5.1 — 2026-12-14
- Cloud vSocket sites: the list now says what each entry deploys (“vSocket + new VPC”, “vSocket in your VPC”, and the same for Azure and Google). All six deploy a vSocket; the second half says whether the network around it is built for you or already yours.
- Write mode's resource list is in alphabetical order again: Cloud vSocket sites sits between Bulk moves and Global instead of above everything.
- Cloud guide (Google Cloud): the deployment service account also needs the Service Account User role, because the vSocket VM runs as the project’s default compute service account.
- The LAN firewall sub-policy resource (cato_lf_sub_policy) is listed under Sites with the other LAN firewall resources, instead of in a group of its own called “Lf”.

## 0.5.0 — 2026-12-14
- **Cloud vSocket sites.** Write mode has a new group, Cloud vSocket sites, with Cato's six vSocket modules: AWS (new VPC or existing VPC), Azure (new VNet or existing VNet) and Google Cloud (new VPCs or existing VPCs). Each one creates the Cato site and the vSocket VM in your cloud together, and shows on States as one deployment that you can destroy as a whole.
- **Cloud credentials per account.** Accounts & keys has a Cloud credentials section under each account for AWS access keys, Azure app registrations (service principals) and Google service account keys. They are encrypted like API keys, never shown again after saving, and only that account can use them. Test checks the sign-in and what the cloud account still needs: the Cato image, key pairs and Elastic IPs (AWS), rights and the Cato image terms (Azure, which you can accept from the console), the Compute Engine API (Google).
- **Cloud guide** (Setup › Cloud guide): what to set up in each cloud before the first deployment, what the console stores, and what each deployment asks for.
- The forms check addresses before planning: each IP inside its subnet, subnets inside the VPC/VNet range, AWS's 4 reserved addresses, the zone inside the region.
- Cato's modules are copied into the console (modules/, Apache 2.0) with one change: the steps that ran shell commands (`sleep`, `aws ec2 reboot-instances`) now run without a shell, so they work on Windows and without the AWS CLI. modules/NOTICE.md lists the changes.

## 0.4.18 — 2026-12-11
- Template run from a CSV or Excel file: when a Routed range's gateway is in the site's native range but the range sits on a LAN interface, the button to move it to the native LAN is now right under the error, not only at the top of the page. One click moves it, saves the template and checks your file again.

## 0.4.17 — 2026-12-11
- Collapse the left menu (to icons) and the list column (queries, resources, templates) to make room. The arrow buttons at their top do it; your choice is remembered.
- Template run: a network range linked to a LAN interface shows “Put it on the native LAN of site” to move it in one click, and a gateway that's in the site's native range points to it.

## 0.4.16 — 2026-12-11
- Network range in a template can sit on the native LAN of the site the template creates (the transit range), not only on a LAN interface. That's now the default link when the template creates a socket site; change it in the template (Interface ID) to put the range on a LAN interface instead.
- Template runs check addresses before planning: a Routed range's gateway (next hop) must be inside the range of the LAN it's on (the site's native range, or the LAN interface's subnet), and a LAN interface's local IP inside its own subnet. Cato rejects both otherwise, part-way through the apply.

## 0.4.15 — 2026-12-11
- Template CSV errors for a network range with no interface now point to “Link them” on the run page, instead of asking for a column.

## 0.4.14 — 2026-12-11
- Destroying a site (or a deployment with a site) no longer destroys its LAN/WAN interfaces and ranges one by one first. Cato deletes them with the site, and some can't be removed on their own (a socket's native LAN port can't be disabled), which made the destroy fail. Terraform stops tracking them and only the site is deleted. Discarding the plan puts everything back.
- States: Forget… stops managing a resource here (removed from Terraform), without changing anything in Cato.

## 0.4.13 — 2026-12-11
- LAN interface: a LAN-type interface (LAN, VRRP and LAN, LAG master…) now requires Local IP and Subnet. Cato rejects it with them empty. Those columns are in CSV and Excel files by default.
- Network range: must say which LAN interface it is on (Interface ID, or Interface index for its port). In a template with one LAN interface, the range links to it automatically, or with one click on the run page.
- Template runs check ports before planning: a LAN interface on the new site's native LAN port (e.g. LAN1 on an X1500) or two interfaces on the same port are flagged.

## 0.4.12 — 2026-12-11
- Expand and Full screen now also work on the plan when running a template.

## 0.4.11 — 2026-12-11
- CSV and Excel files include columns that some rows will need (e.g. a network range's Gateway for Routed and VLAN ID for VLAN) by default. Untick them if you don't need them.
- If a row needs a column your file doesn't have, the error now says which column to add.

## 0.4.10 — 2026-12-11
- Templates that create a site: adding a resource that needs a Site ID links it to that site automatically. For existing templates, the run page offers “Link them to site” in one click.
- Network range: Routed ranges now require a Gateway (next hop) and VLAN ranges a VLAN ID; settings that don't apply to the chosen range type are hidden and not sent.

## 0.4.9 — 2026-12-11
- Excel with dropdowns: next to every Generate CSV there's now an Excel file. Every column with a fixed list from Cato has a dropdown (socket models, site types, countries, states, time zones, LAN destination types, range types, ports, your sites…), selecting a cell shows what to enter, and a Help sheet explains every column. Upload the .xlsx straight back; CSV still works.
- Sites in a CSV or Excel file are picked as “Name (ID)” from the dropdown, or typed as an ID or exact name. They are never filled in for you.
- Check before planning: rows that change an existing site list the site as Cato names it and the ports they use. Tick each row to apply; unticked rows are left out of the plan.
- IDs nobody can know are looked up: a network range's LAN interface can be given by its name (e.g. LAN 01) and is found in that row's site. In the form, that field lists the site's LAN interfaces.
- The resource and query lists can now collapse a group (e.g. Sites) even when the item you have open is in it.

## 0.4.8 — 2026-12-11
- Template CSVs: the column picker has one section per resource in the template (e.g. site · Socket site), each grouped the same way as a single resource (Basics, Native range, Site location…), with its own Add all optional / Required only.
- The column picker now always starts open, and its blocks show an arrow so it's clear they open and close.

## 0.4.7 — 2026-12-11
- Templates page: a CSV… button on each template (and Generate CSV… in the template editor) opens the template run with Values from CSV ready, so you can pick columns and generate the CSV straight away.

## 0.4.6 — 2026-12-11
- Ticking a CSV column (or any other button) no longer jumps you back to the top of the page. The console keeps your scroll position and the focused control when it redraws the same page; opening another query or resource still starts at the top.

## 0.4.5 — 2026-12-11
- Pick your CSV columns: every Generate CSV (Read queries, single resources in Write, and template runs) now lists the columns as tick boxes. Required columns are always included and locked; tick the optional ones you want. The CSV contains only those, and your choice is remembered for that query, resource or template.
- Template run CSVs can now include any field of the template, not only the required and prefilled ones.

## 0.4.4 — 2026-12-11
- Edit details on a saved key: switch it between read-only (View) and write (Edit), rename it, change its expiry or IP allowlist note. The key value stays as it is. Changes are recorded in History.

## 0.4.3 — 2026-12-11
- Updates no longer stop because start.sh was made runnable on a Mac (chmod +x). A permission change isn't treated as an edit.
- If an update does stop because app files were edited, it now lists the files and the exact command to undo the edits.
- start.sh and setup.sh are marked runnable, so ./start.sh works on a Mac without chmod.

## 0.4.2 — 2026-12-11
- Copy all: copies everything in the results tab. The Results table copies every row and column as columns you can paste into Excel or a sheet; Raw JSON and Request copy their text. In Write, Copy all copies the full Terraform plan or output.
- Ctrl+A (Cmd+A on a Mac) after clicking in the results selects just the results, not the whole page.

## 0.4.1 — 2026-12-11
- Expand the results (Read) or the plan (Write) to almost the whole window, or to full screen, to see everything at once. Esc or Close puts it back. The enlarged view still shows Read/Write and the account.

## 0.4.0 — 2026-12-11
- No more JSON boxes. Every option of every Read query and every Write resource is now a form box.
- Read: options that are groups (filters, sorting, paging) get their own boxes and dropdowns, in sections you open when you need them.
- Read: "which site" options are a list loaded from Cato. Pick a site, or type its ID or name.
- Write: lists (e.g. the sources and destinations of a firewall rule) use + Add and Remove, one card per entry.
- Write: site and host ID boxes are a list loaded from Cato.
- Values that come from a fixed list but allow several (e.g. device categories) are tick boxes.
- Editing an existing resource fills the lists in too.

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
