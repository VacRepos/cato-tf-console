// The Guide page: everything in the install and deployment guide (also downloadable as a PDF),
// plus a reference for each of Cato's vSocket modules. Content only; no state is changed here.
'use strict';
const g$ = s => `<code>${esc(s)}</code>`;
const gsteps = items => `<ol class="gol">${items.map(i => `<li>${i}</li>`).join('')}</ol>`;
const glist = items => `<ul class="glist">${items.map(i => `<li>${i}</li>`).join('')}</ul>`;
const gtable = (head, rows) => `<div class="tbl-wrap"><table class="tbl gtbl"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const gcode = t => `<span class="gcmd"><code>${esc(t)}</code><button class="btn ghost sm" data-act="copy-cmd" data-v="${esc(t)}">Copy</button></span>`;
const gnote = (t, warn) => `<div class="callout${warn ? ' warn' : ''}"><p>${t}</p></div>`;
const REPO = 'https://github.com/VacRepos/cato-tf-console';

// Each vSocket module: how it works and what it does (read from Cato's module code, modules/).
const MODREF = [
  { id: 'aws-vpc', cloud: 'aws', name: 'vSocket + new VPC', module: 'vsocket-aws-vpc (calls vsocket-aws)',
    what: 'Builds a complete, separate VPC for the vSocket and deploys it there. Use it for a new cloud site, or when you want the vSocket in its own VPC that you peer or route to.',
    steps: [
      '<b>Network.</b> Creates the VPC from your range, DHCP options (DNS), an internet gateway, and three subnets in one availability zone: management, WAN and LAN.',
      '<b>Security groups.</b> An external group for the management and WAN interfaces that only allows outbound traffic (HTTPS and the ports the vSocket uses to reach Cato), and an internal group for the LAN interface that allows all traffic.',
      '<b>Interfaces and addresses.</b> Three network interfaces with the fixed IPs you chose (source/destination check off on the LAN one, so it can route), and Elastic IPs on the management and WAN interfaces.',
      '<b>Routing.</b> The management and WAN subnets route to the internet gateway; the LAN subnet’s default route points at the vSocket’s LAN interface, so LAN traffic goes through Cato.',
      '<b>Cato site.</b> Creates the socket site (connection type SOCKET_AWS1500) with the LAN subnet as its native range and the vSocket’s LAN IP as its local IP. The site location comes from the region.',
      '<b>VM.</b> Reads the new socket’s serial number from Cato and passes it to the VM as user data (that’s how the vSocket registers itself), then launches the Cato vSocket image from AWS Marketplace on the management interface and attaches the WAN and LAN interfaces. The disk is encrypted.',
      '<b>Reboot.</b> The console reboots the VM once about 15 seconds after it starts, as Cato’s module does, so it picks up all three interfaces.',
      '<b>Optional.</b> Routed networks you list become Routed ranges on the site (gateway: the LAN subnet’s first address unless set); a license ID is assigned to the site.'],
    creates: ['Cato: socket site, routed ranges, license assignment', 'AWS: VPC, DHCP options, internet gateway, 3 subnets, 2 security groups, 3 network interfaces, 2 Elastic IPs, 2 route tables and routes, EC2 instance'],
    inputs: 'Region; site name, type, description; VPC range; management, WAN and LAN subnets; the vSocket’s three IPs; allowed inbound ranges; instance type (c5.xlarge default); key pair; license ID and bandwidth; routed networks.',
    notes: ['None of the vSocket’s IPs can be one of the first 4 addresses of its subnet (AWS keeps them); the form checks this.', 'Cato’s current module asks for “Allowed inbound ranges” but doesn’t apply them: the external security group has no inbound rules, because the vSocket only connects out to Cato. Enter your office IP (/32) anyway.', 'AWS sites have no VLAN or DHCP ranges.'] },
  { id: 'aws', cloud: 'aws', name: 'vSocket in your VPC', module: 'vsocket-aws',
    what: 'Deploys only the vSocket VM into a VPC you already have, onto three network interfaces you created. Use it when your network team owns the VPC, subnets, routing and security groups.',
    steps: [
      '<b>Before you start (in AWS):</b> three network interfaces in the same availability zone: management and WAN in subnets that reach the internet (with a public IP or Elastic IP), LAN in the subnet your workloads use. Turn off the source/destination check on the LAN interface, as Cato’s new-VPC module does, so it can route.',
      '<b>Cato site.</b> Creates the socket site (SOCKET_AWS1500) with your LAN subnet as its native range and the LAN interface’s IP as local IP; location from the region.',
      '<b>VM.</b> Passes the socket’s serial to the VM as user data, launches the Cato vSocket image on your management interface and attaches your WAN and LAN interfaces.',
      '<b>Reboot.</b> The console reboots it once after it starts.',
      '<b>Optional.</b> Routed networks and license, as above.'],
    creates: ['Cato: socket site, routed ranges, license assignment', 'AWS: the EC2 instance and its interface attachments. Nothing else in your VPC changes.'],
    inputs: 'Region; site details; VPC ID; management, WAN and LAN interface IDs (eni-…); LAN subnet and the LAN interface’s IP; instance type; key pair; disk size (32 GB default); license; routed networks.',
    notes: ['Routes in your VPC (for example the LAN subnet’s default route to the vSocket’s LAN interface) are yours to set up.', 'Destroy removes the instance and the Cato site; your interfaces stay.'] },
  { id: 'azure-vnet', cloud: 'azure', name: 'vSocket + new VNet', module: 'vsocket-azure-vnet (calls vsocket-azure)',
    what: 'Builds a resource group (or uses yours) and a complete VNet for the vSocket, then deploys it. Use it for a new Azure site.',
    steps: [
      '<b>Network.</b> Creates the resource group (unless you name one), an availability set, the VNet with your range and DNS servers (Cato’s 10.254.254.1 first), and management, WAN and LAN subnets.',
      '<b>Addresses and interfaces.</b> Public IPs for management and WAN, three network interfaces (IP forwarding on WAN and LAN), and a security group on each: management and WAN allow outbound traffic the vSocket needs; LAN allows inbound traffic from private ranges (10/8, 172.16/12, 192.168/16).',
      '<b>Routing.</b> Route tables send the management and WAN subnets to the internet, and the LAN subnet’s traffic to the vSocket’s LAN IP.',
      '<b>Cato site.</b> Creates the socket site (SOCKET_AZ1500) with the LAN subnet as native range; location from the region.',
      '<b>VM.</b> Creates a Linux VM from the Cato vSocket Marketplace image (publisher catonetworks, offer cato_socket) with a random admin user and password, then a VM extension writes the socket’s serial and the interfaces’ MAC addresses into the vSocket so it registers with Cato.',
      '<b>Cato settings.</b> Sets the site’s WAN interface (WAN 1, active) with your upstream and downstream bandwidth; adds routed networks and the license if given.'],
    creates: ['Cato: socket site, WAN interface bandwidth, routed ranges, license assignment', 'Azure: resource group (optional), availability set, VNet, 3 subnets, 2 public IPs, 3 network interfaces, 3 security groups, route tables, Linux VM, VM extension'],
    inputs: 'Region; resource group (optional); site details; VNet range; three subnets; the vSocket’s LAN IP; DNS servers; VM size (Standard_D8ls_v5 default); upstream and downstream bandwidth; license; routed networks (with gateway and translated subnet); static range translation.',
    notes: ['The Cato image terms must be accepted once in the subscription (Test offers a button).', 'Applied one change at a time, as Cato recommends.', 'The VM’s generated admin password is kept in the deployment’s Terraform state on this computer.'] },
  { id: 'azure', cloud: 'azure', name: 'vSocket in your VNet', module: 'vsocket-azure',
    what: 'Deploys only the vSocket VM onto three network interfaces you already made in your resource group.',
    steps: [
      '<b>Before you start (in Azure):</b> management, WAN and LAN network interfaces in the resource group and region, the management and WAN ones with public IPs, and IP forwarding on the WAN and LAN ones (as Cato’s new-VNet module sets them).',
      '<b>Cato site.</b> Creates the socket site (SOCKET_AZ1500) with your LAN subnet as native range and the LAN interface’s IP as local IP.',
      '<b>VM.</b> Creates the Linux VM from the Cato Marketplace image on your three interfaces, and the extension that gives the vSocket its serial and interface details.',
      '<b>Cato settings.</b> WAN interface bandwidth, routed networks and license, as above.'],
    creates: ['Cato: socket site, WAN interface bandwidth, routed ranges, license assignment', 'Azure: the VM, its disk and the VM extension. Your interfaces and network stay as they are.'],
    inputs: 'Region; resource group; site details; the three interface names; LAN subnet and the LAN interface’s IP; VM size; bandwidth; license; routed networks.',
    notes: ['Image terms and the one-change-at-a-time rule apply here too.'] },
  { id: 'gcp-vpc', cloud: 'gcp', name: 'vSocket + new VPCs', module: 'vsocket-gcp-vpc (calls vsocket-gcp)',
    what: 'Builds three separate VPC networks (Google needs one network per interface), then deploys the vSocket across them.',
    steps: [
      '<b>Networks.</b> Creates management, WAN and LAN VPC networks, a subnet in each, and reserves addresses (external for management and WAN, internal for LAN). Names are made from your deployment name.',
      '<b>Firewall.</b> Allows SSH/HTTPS (your allowed ports) to the management address from your allowed ranges, and all traffic from private ranges on the LAN network.',
      '<b>Cato site.</b> Creates the socket site with the LAN subnet as native range; location from the region.',
      '<b>VM.</b> Creates the boot disk from Cato’s public vSocket image, then the VM (IP forwarding on, three gVNIC interfaces) with the socket’s serial in its metadata so it registers with Cato.',
      '<b>Optional.</b> A default route in the LAN network through the vSocket; a license.'],
    creates: ['Cato: socket site, license assignment', 'Google: 3 VPC networks, 3 subnets, 3 addresses, 2 firewall rules, boot disk, VM, optional route'],
    inputs: 'Region and zone; site name and description; three subnets; the vSocket’s three IPs; allowed management ranges and ports; LAN default route on or off; boot disk size; license. The project comes from the credentials.',
    notes: ['Needs the Compute Engine API on, and Compute Admin plus Service Account User for the service account.'] },
  { id: 'gcp', cloud: 'gcp', name: 'vSocket in your VPCs', module: 'vsocket-gcp',
    what: 'Deploys only the vSocket VM onto three networks and subnets you already have, with static addresses you reserved.',
    steps: [
      '<b>Before you start (in Google Cloud):</b> management, WAN and LAN networks with a subnet each, and two reserved external static addresses (management and WAN).',
      '<b>Firewall.</b> Optional rules for management access and private traffic on the LAN, as above.',
      '<b>Cato site.</b> Creates the socket site with your LAN subnet range as native range.',
      '<b>VM.</b> Boot disk from Cato’s image and the VM on your networks, with the socket’s serial in its metadata.'],
    creates: ['Cato: socket site, license assignment', 'Google: boot disk, VM, firewall rules (optional). Your networks stay as they are.'],
    inputs: 'Region and zone; site details; the three networks and subnets; the two static addresses; LAN subnet range; the vSocket’s three IPs; machine type (n2-standard-4 default); management ranges and ports; disk size; license.',
    notes: [] },
  { id: 'aws-ha-vpc', cloud: 'aws', name: 'HA vSockets + new VPC', module: 'vsocket-aws-ha-vpc',
    what: 'Two vSockets in one Cato site, each in its own availability zone, in a new VPC. If the primary fails, the secondary takes over and moves the LAN default route to itself, so traffic keeps going through Cato.',
    steps: [
      '<b>Network.</b> Creates the VPC, an internet gateway and six subnets: management, WAN and LAN for the primary in the first availability zone, and the same three for the secondary in the second.',
      '<b>Security groups, interfaces, addresses.</b> As for one vSocket, twice: six network interfaces with your fixed IPs (source/destination check off on the LAN ones) and four Elastic IPs (management and WAN of each).',
      '<b>Routing.</b> Management and WAN subnets go to the internet gateway; the LAN route table’s default route points at the primary’s LAN interface.',
      '<b>IAM.</b> A role, policy and instance profile that let the vSockets read and change route tables (ec2:CreateRoute, DescribeRouteTables, ReplaceRoute). This is how the secondary moves the LAN route on failover.',
      '<b>Primary.</b> Creates the Cato site (native range: the primary’s LAN subnet), reads the primary socket’s serial, launches the primary VM with it, attaches its WAN and LAN interfaces. <i>Console:</i> reboots it once, then waits until Cato shows it connected (Cato’s module slept 8 minutes here).',
      '<b>Secondary in Cato.</b> <i>Console:</i> adds the secondary vSocket to the site through the Cato API (addSecondaryAwsVSocket: its LAN IP and subnet, and the LAN route table), then waits for Cato to give it a serial. Cato’s module did this with curl.',
      '<b>Secondary VM.</b> Launches the secondary VM with that serial in the second zone and attaches its interfaces. <i>Console:</i> reboots it once and waits until it’s connected.',
      '<b>Optional.</b> Routed ranges and the license, last.'],
    creates: ['Cato: one socket site with 2 vSockets, routed ranges, license assignment', 'AWS: VPC, internet gateway, 6 subnets, 2 security groups, 6 network interfaces, 4 Elastic IPs, route tables and routes, IAM role, policy and instance profile, 2 EC2 instances'],
    inputs: 'Region; site name, type, description; VPC range; for each vSocket its management, WAN and LAN subnets and IPs; instance type; key pair; disk size; license; routed networks.',
    notes: ['Takes 20–30 minutes. The console applies it in three Terraform steps and shows each step; each one is checked against the plan you approved.', 'Needs 4 free Elastic IPs and a region with at least 2 availability zones. The deployment user needs IAM rights to create the role, policy and instance profile, and to pass the role.', 'If a step fails or the console closes, the deployment shows “Not finished” on States. Finish deployment plans only what’s missing and picks up from there.'] },
  { id: 'aws-ha', cloud: 'aws', name: 'HA vSockets in your VPC', module: 'vsocket-aws-ha',
    what: 'Two vSockets in one Cato site, on six network interfaces you already made in your VPC: management, WAN and LAN for each, in two availability zones.',
    steps: [
      '<b>Before you start (in AWS):</b> the six network interfaces (LAN ones with source/destination check off), Elastic IPs on the management and WAN interfaces, routes to the internet for those subnets, and a LAN route table.',
      '<b>IAM.</b> A role, policy and instance profile so the vSockets can change the LAN route table on failover.',
      '<b>Primary.</b> Creates the Cato site (native range: the primary’s LAN subnet range) and the primary VM on your interfaces. <i>Console:</i> reboots it once and waits until it’s connected.',
      '<b>Secondary.</b> <i>Console:</i> adds the secondary in Cato with its LAN IP, LAN subnet and your LAN route table, waits for its serial; then the secondary VM is created on its interfaces. <i>Console:</i> reboots it once and waits until it’s connected.',
      '<b>Optional.</b> Routed ranges and the license, last.'],
    creates: ['Cato: one socket site with 2 vSockets, routed ranges, license assignment', 'AWS: IAM role, policy and instance profile, 2 EC2 instances. Your network stays as it is.'],
    inputs: 'Region; site details; VPC ID; management and WAN subnet IDs; LAN route table ID; for each vSocket its three network interfaces, LAN subnet ID and range, and LAN IP; instance type; key pair; disk size; license; routed networks.',
    notes: ['Takes 20–30 minutes; the console shows each step.', 'The deployment user needs IAM rights to create the role, policy and instance profile, and to pass the role.'] },
  { id: 'azure-ha-vnet', cloud: 'azure', name: 'HA vSockets + new VNet', module: 'vsocket-azure-ha-vnet (calls vsocket-azure-ha)',
    what: 'Two vSockets in one Cato site in a new VNet. The LAN route table sends traffic to a floating IP that the active vSocket holds; on failover the secondary takes it over.',
    steps: [
      '<b>Network.</b> Creates a resource group (unless you name one), the VNet with DNS servers, management, WAN and LAN subnets, an availability set, four public IPs, six network interfaces with your LAN IPs, security groups and route tables. The LAN route table’s default route points at the floating IP.',
      '<b>Identity.</b> A managed identity for the vSockets, with Virtual Machine Contributor on both LAN interfaces and the LAN subnet, so the active one can move the floating IP.',
      '<b>Primary.</b> Creates the Cato site, reads the primary’s serial, creates the primary VM from Cato’s Marketplace image and writes its network settings with a VM extension. <i>Console:</i> waits until Cato shows it connected (Cato’s module slept 5 minutes here).',
      '<b>Secondary in Cato.</b> <i>Console:</i> adds the secondary through the Cato API (addSecondaryAzureVSocket: floating IP and the secondary’s LAN IP), then waits for its serial. Cato’s module did this with curl.',
      '<b>Secondary VM.</b> Creates the secondary VM, writes the HA settings on both VMs, and reboots them one at a time (inside Terraform, with Azure run commands), checking each came back.',
      '<b>Optional.</b> Routed ranges and the license, last.'],
    creates: ['Cato: one socket site with 2 vSockets, routed ranges, license assignment', 'Azure: resource group (unless you name one), VNet, 3 subnets, availability set, 4 public IPs, 6 network interfaces, 3 security groups, route tables, managed identity and 3 role assignments, 2 VMs and disks, run commands'],
    inputs: 'Region; resource group (optional); site details; VNet range; management, WAN and LAN subnets; primary and secondary LAN IPs; floating IP; DNS servers; VM size; license; routed networks; static range translation.',
    notes: ['Takes 20–30 minutes; the console shows each step.', 'The app needs Owner or User Access Administrator as well as Contributor, because it creates role assignments.', 'Applied one change at a time (Terraform parallelism 1), as Cato recommends for Azure.'] },
  { id: 'azure-ha', cloud: 'azure', name: 'HA vSockets in your VNet', module: 'vsocket-azure-ha',
    what: 'Two vSockets in one Cato site, on six network interfaces you already made in your VNet.',
    steps: [
      '<b>Before you start (in Azure):</b> the six network interfaces (IP forwarding on for WAN and LAN), public IPs on management and WAN, and a LAN route table whose default route points at the floating IP.',
      '<b>Identity, primary, secondary.</b> As in the new-VNet version: managed identity and role assignments, the primary VM, then (console) wait for it to connect and add the secondary in Cato, then the secondary VM, HA settings and one reboot each.',
      '<b>Optional.</b> Routed ranges and the license, last.'],
    creates: ['Cato: one socket site with 2 vSockets, routed ranges, license assignment', 'Azure: managed identity and 3 role assignments, 2 VMs and disks, run commands. Your network stays as it is.'],
    inputs: 'Region; resource group; VNet and LAN subnet names; LAN subnet range; floating IP; the six network interfaces by name; VM size; license; routed networks; static range translation.',
    notes: ['The console reads the secondary’s LAN IP from its network interface before adding it in Cato.', 'The app needs Owner or User Access Administrator as well as Contributor.'] }
];
function modRefHTML() {
  return `<p>All ten are Cato’s own Terraform modules (copied into the console, with the shell-command steps replaced so they work on Windows). Each one creates the vSocket’s site in Cato <i>and</i> the vSocket VM in your cloud. The “+ new” ones also build the network around it; the “in your” ones use a network you already have.</p>
  <p><b>Common to all:</b> the Cato site is created first; the module then reads the new socket’s serial number from Cato and hands it to the VM (user data, a VM extension or metadata), which is how the vSocket registers itself and comes up connected. The site’s location is worked out from the cloud region. Destroy removes the VM, what the module built around it, and the Cato site.</p>
  ${MODREF.map(m => `<section class="gmod" id="mod-${m.id}"><h3><span class="cbadge sm c-${m.cloud}">${CLOUD_ICON[m.cloud]}</span> ${esc(m.name)} <span class="muted mono">${esc(m.module)}</span></h3>
    <p>${m.what}</p><h4>How it works</h4>${gsteps(m.steps)}
    <h4>What it creates</h4>${glist(m.creates.map(esc))}
    <h4>What it asks for</h4><p>${esc(m.inputs)}</p>
    ${m.notes.length ? `<h4>Good to know</h4>${glist(m.notes.map(esc))}` : ''}</section>`).join('')}`;
}

const GSECTIONS = [
  { id: 'start', title: 'Getting started', html: () => `
    <p>Cato TF Console is a small web app that runs on your own computer at ${g$('http://127.0.0.1:8740')}. It has two modes:</p>
    ${glist(['<b class="st-ok">Read</b> runs Cato API queries against an account. It never changes anything.', '<b class="st-bad">Write</b> creates, changes and deletes Cato settings through Terraform. You see a plan of exactly what will change and approve it first.', '<b>Cloud vSocket sites</b> (part of Write) deploy a vSocket VM in your own AWS, Azure or Google Cloud account together with its Cato site.'])}
    <p>Nothing is sent anywhere except to Cato, the Terraform download sites (Write), and the cloud you deploy a vSocket into. API keys and cloud credentials are encrypted on this computer and can’t be read back.</p>
    <h3>What you need</h3>${gtable(['Item', 'Where to get it'], [
      ['A Windows 10/11 or macOS laptop', 'Admin rights aren’t needed for the app; installing Node.js may need them.'],
      ['Node.js 20 or newer (LTS)', `${g$('https://nodejs.org')}: the LTS installer for your system.`],
      ['Internet access', `GitHub (download and updates), Cato’s API; for Write: ${g$('releases.hashicorp.com')} and ${g$('registry.terraform.io')}; for cloud vSocket sites, the cloud’s API.`],
      ['A Cato account ID and API key', 'From the CMA (see First run).'],
      ['For cloud vSocket sites', 'Admin access to the cloud account once, to set it up (see Cloud setup).']])}
    <h3>The parts of the console</h3>${gtable(['Part', 'What it’s for'], [
      ['<b>Run</b>', 'Read mode: pick a query, fill in the form, run it; results as a table, JSON or the exact request, with CSV/Excel batches and downloads. Write mode: pick a Terraform resource (or a cloud vSocket site), fill in its form, plan and apply.'],
      ['<b>Templates</b>', 'Groups of resources you create together, with links between them, run by hand or one deployment per CSV/Excel row.'],
      ['<b>States</b>', 'What Terraform manages in the account: single resources, template deployments and cloud vSocket sites. Edit, destroy or forget them here.'],
      ['<b>Accounts &amp; keys</b>', 'Cato accounts (grouped by reseller), their API keys, and their cloud credentials.'],
      ['<b>History</b>', 'Every query, plan, apply and key or credential change.'],
      ['<b>Setup</b>', 'Terraform, the provider schema, updates, your public IP.'],
      ['<b>Guide</b>', 'This page.']])}` },
  { id: 'windows', title: 'Install on Windows', html: () => `
    <h3>1. Install Node.js</h3>${gsteps([`Download the <b>LTS</b> Windows Installer (.msi) from ${g$('https://nodejs.org')} and run it with the default options.`, `Check it: open <b>Command Prompt</b> and run ${g$('node --version')}. You should see v20 or higher. If it says “not recognized”, open a new Command Prompt.`])}
    <h3>2. Get the app</h3><p><b>Option A: Download ZIP.</b></p>${gsteps([`Open ${g$(REPO)}, click <b>Code → Download ZIP</b>.`, 'Right-click the ZIP → <b>Properties</b> → tick <b>Unblock</b> if shown → OK.', `Right-click → <b>Extract All…</b> into your user folder (${g$('C:\\Users\\<you>')}). Not Downloads, not a OneDrive folder, not Program Files.`])}
    <p><b>Option B: Git</b> (Git for Windows installed):</p>${gcode(`cd /d %USERPROFILE%\ngit clone ${REPO}.git`)}
    <h3>3. Start it</h3><p>Double-click <b>start.bat</b> in the app folder. Leave the black window open while you use the console. If Windows says “Windows protected your PC”, click <b>More info → Run anyway</b>.</p>` },
  { id: 'mac', title: 'Install on a Mac', html: () => `
    <h3>1. Install Node.js</h3><p>Install the <b>LTS</b> macOS installer (.pkg) from ${g$('https://nodejs.org')}, then check with ${g$('node --version')} in Terminal.</p>
    <h3>2. Get the app</h3><p><b>Option A: Git</b> (recommended):</p>${gcode(`git clone ${REPO}.git ~/cato-tf-console`)}<p class="tagline">The first time, macOS may offer to install the command line developer tools: click Install, then run it again.</p>
    <p><b>Option B: Download ZIP</b>, unzip it, then move it to your home folder:</p>${gcode('mv ~/Downloads/cato-tf-console-main ~/cato-tf-console')}
    <h3>3. Start it</h3>${gcode('cd ~/cato-tf-console\nbash start.sh')}<p>Leave the Terminal window open. Use ${g$('bash start.sh')} rather than ${g$('./start.sh')} to avoid “permission denied”.</p>` },
  { id: 'first', title: 'First run: accounts and keys', html: () => `
    <h3>From the Cato Management Application (CMA)</h3>${gtable(['What', 'How to find it'], [
      ['Account ID', `The number after ${g$('/account/')} in the CMA address bar.`],
      ['API key', 'CMA → <b>Administration → API Management → API Keys → New</b>. A <b class="st-ok">View</b> key for Read; an <b class="st-bad">Edit</b> key only if you need Write. Copy it when shown: Cato shows it once.'],
      ['API region', 'Usually <b>Global</b>; <b>US1</b> if your account is hosted there.']])}
    ${gnote('If a key has an <b>IP allowlist</b>, it must include your public IP: <b>Setup → Check my public IP</b>.', true)}
    <h3>In the console</h3>${gsteps(['<b>Accounts &amp; keys → Add account</b>: name, Account ID, environment (Production, Staging, Lab), API region.', 'On the account, <b>+ Add a key</b>: paste it, choose View or Edit, <b>Save and test</b>.', 'For Write mode: <b>Setup → Download Terraform 1.6.6</b> (checked against HashiCorp’s checksum), then <b>Load provider schema</b> the first time you open Write.'])}` },
  { id: 'use', title: 'Read and Write', html: () => `
    <h3>Read (changes nothing)</h3>${gsteps(['Check the top bar is green (Read) and shows the right account.', 'On <b>Run</b>, pick a query (for example Entity Lookup with type site) and click <b>Run query</b>.', 'See the table, JSON or request; download CSV or JSON. Use <b>Generate CSV/Excel</b> to run a query for many rows.'])}
    <h3>Write (changes the account)</h3>${gsteps(['Click <b>Write</b>: the top bar turns red.', 'Pick a resource, fill the boxes marked Required, click <b>Run plan</b>.', 'Read the plan: what will be created, changed or destroyed. Anything you didn’t ask for is flagged. Click <b>Approve and apply</b> only if it’s what you expect. Production accounts ask for the account name.', 'Find it afterwards under <b>States</b>, where you can edit or destroy it.'])}
    <h3>Saved configs (keep what you typed)</h3>${gsteps(['Fill in a Write form (a resource, a cloud vSocket site, or a template run) and click <b>Save config…</b> at the top of it. Give it a name, and choose this account only or any account.', 'Find it under Write › <b>Saved</b>: each one shows whether it’s deployed now, its values and its history. Rename, duplicate or delete it there.', 'Click <b>Deploy again…</b> (or <b>Open in the form…</b>) to open the form with its values. Change what you need, then plan and apply as usual. With “keep it up to date” on, it takes the values that were deployed.', 'Destroying a cloud vSocket site keeps its values in Saved unless you untick the box in the approval dialog.'])}
    ${gnote('Saved configs never hold secrets: keys, passwords and pre-shared keys are left out, and cloud credentials are saved by name. Runs from a CSV aren’t saved: the CSV is the saved copy.')}
    ${gnote('<b>Try Write on a Lab account first.</b> Create something small, check it in the CMA, then destroy it from States.')}` },
  { id: 'cloud', title: 'Cloud setup', html: () => cloudGuideBody() },
  { id: 'creds', title: 'Cloud credentials', html: () => `
    <p>Cloud credentials belong to one Cato account: the one whose sites they deploy. Another account can’t use them.</p>
    ${gsteps(['<b>Accounts &amp; keys</b> → the account → <b>Cloud credentials</b> → <b>+ Add cloud credentials</b>.', 'Pick the tab (AWS, Azure or Google Cloud), name them (for example “Lab AWS deployer”) and fill in the fields below.', '<b>Save and test.</b> Secrets are encrypted like API keys and never shown again; the card shows the last 4 characters and which cloud account they belong to.'])}
    ${gtable(['Cloud', 'Fields', 'Test checks (creates nothing)'], [
      ['AWS', 'Access key ID, secret access key, session token (temporary keys only), default region', 'Who the key belongs to; the Cato image in the region; your key pairs; Elastic IPs in use against your limit'],
      ['Azure', 'Tenant ID, subscription ID, client (application) ID, client secret (its Value), secret expiry, default region', 'Sign-in; the subscription; your rights on it; the Cato image terms (with a button to accept them)'],
      ['Google Cloud', 'The service account key file (.json); project and account are read from it; default region', 'Sign-in; the Compute Engine API; that Cato’s image can be read']])}
    <p>The card shows <b>Ready</b>, <b>Needs attention</b> (with what to fix) or <b>Sign-in failed</b>. <b>Edit</b> changes the name, default region or expiry; <b>Replace values</b> enters new secrets; <b>Remove</b> deletes them from this computer only. Credentials used by a deployment can’t be removed until it’s destroyed.</p>
    ${S.acct ? `<div class="btn-row"><button class="btn" data-act="cl-add" data-acct="${S.acct}">+ Add cloud credentials to ${esc(acct(S.acct).name)}</button></div>` : ''}` },
  { id: 'deploy', title: 'Deploy a vSocket site', html: () => `
    ${gsteps(['Switch to <b class="st-bad">Write</b> (Edit key) and pick the account.', 'Open <b>Cloud vSocket sites</b> in the resource list and pick an entry (see the module reference for which one).', 'Enter a <b>deployment name</b> and pick the <b>credentials</b>; the region is filled in from them.', 'Fill in the site, network and VM boxes. The form checks each address is inside its subnet (and, on AWS, isn’t one of the first 4).', 'Check <b>Before you plan</b>: the last test of those credentials and what will be created. On AWS, test again if you changed the region.', '<b>Run plan</b> (the first one downloads the cloud’s Terraform provider and can take a few minutes), read it, <b>Approve and apply</b>. The VM takes several minutes; the site shows as connected in the CMA a few minutes after that.'])}
    <h3>Afterwards</h3>${glist(['<b>States</b> lists it as one deployment with its resources, region and credentials.', '<b>Destroy all…</b> removes the VM, what was built around it and the Cato site, after you approve the plan.', 'A deployment that fails half way stays listed, so you can destroy it and try again.', 'Each deployment keeps its own copy of Cato’s module: console updates never change a deployed site.'])}
    ${gnote('<b>Your cloud bills you</b> for the VM, disk and public IPs while they exist. Destroy test deployments when you’re done.', true)}` },
  { id: 'modules', title: 'vSocket module reference', html: modRefHTML },
  { id: 'data', title: 'Updates and your data', html: () => `
    <h3>Updates</h3><p>The console checks GitHub at start and every 6 hours. <b>Update available</b> → <b>What’s new</b> → <b>Update now</b>: it updates, restarts and reloads. Accounts, keys, credentials and state are never touched. Check by hand under <b>Setup → Updates</b>.</p>
    <h3>Where your data lives</h3>${gtable(['', 'App (safe to delete)', 'Your data (keep and back up)'], [['Windows', 'Where you put it', g$('%LOCALAPPDATA%\\CatoTFConsole')], ['Mac', g$('~/cato-tf-console'), `${g$('~/.cato-tf-console')} (note the dot)`]])}
    <p>The data folder holds accounts, encrypted keys and cloud credentials, templates, history and Terraform <b>state</b>, including one folder per cloud vSocket site (${g$('tf/<account>/cloud/<name>')}). Without the state, Terraform no longer knows what it created: back it up, and protect it like your keys (state can hold values the cloud returns, such as the Azure VM password).</p>
    ${gnote('<b>New laptop:</b> keys and cloud credentials are tied to your login on the old computer. Copy the data folder across, then use <b>Replace value</b> on each key and <b>Replace values</b> on each set of cloud credentials.')}
    <h3>Stopping</h3><p><b>Stop the console</b> at the bottom of the left menu, or close its window.</p>` },
  { id: 'trouble', title: 'Troubleshooting', html: () => gtable(['What you see', 'What to do'], [
      ['“node” is not recognized / command not found: node', 'Install Node.js LTS, then open a new Command Prompt or Terminal.'],
      ['zsh: permission denied: ./start.sh', `Use ${g$('bash start.sh')}.`],
      ['The console shows an old version', 'An older copy is still running. Stop it, then start again from the new folder.'],
      ['Port 8740 is in use', 'The console is already running: use that one, or stop it first.'],
      ['Key test fails: Unauthorized', 'Check the key, its expiry, and that your public IP is on its allowlist.'],
      ['Download Terraform / Load provider schema fails', `Your network must reach ${g$('releases.hashicorp.com')} and ${g$('registry.terraform.io')} (or set HTTPS_PROXY).`],
      ['AWS: InvalidClientTokenId / SignatureDoesNotMatch', 'Wrong or deactivated access key: Replace values.'],
      ['AWS: Cato vSocket image not found in this region', 'Subscribe to “Cato Networks Virtual Socket” in AWS Marketplace, or use another region.'],
      ['AWS: OptInRequired during apply', 'The Marketplace subscription is missing or pending. Subscribe, wait, destroy what was created on States, deploy again.'],
      ['AWS: Elastic IPs: 4 of 5 in use', 'Release unused Elastic IPs or ask AWS for a higher limit.'],
      ['Azure: AADSTS7000215 Invalid client secret', 'You pasted the Secret ID; paste the secret’s Value (make a new secret if needed).'],
      ['Azure: image terms not accepted', 'Click <b>Accept them now…</b> on the credentials.'],
      ['Azure: secret expired', 'Make a new secret in Azure, then Replace values (and the expiry date).'],
      ['Google: Compute Engine API is off', 'Enable it in the project and test again.'],
      ['Google: iam.serviceAccounts.actAs during apply', 'Give the service account the Service Account User role.'],
      ['Can’t remove credentials: Used by …', 'Destroy that deployment on States first.']]) }
];

function guideViewHTML() {
  const cur = GSECTIONS.find(s => s.id === S.guideSec) || GSECTIONS[0], i = GSECTIONS.indexOf(cur);
  return `<div class="page guide gpage"><div class="g-head"><div><div class="eyebrow">Guide</div><h1>Install and deployment guide</h1><p class="lede">How to install and use the console, set up each cloud, and what each vSocket module does.</p></div>
    <a class="btn ghost sm" href="/guide.pdf" download="Cato-TF-Console-Deployment-Guide.pdf">⬇ Download as PDF</a></div>
    <div class="g-wrap"><nav class="g-toc" aria-label="Guide sections">${GSECTIONS.map((s, n) => `<button data-act="guide-sec" data-v="${s.id}" aria-current="${s.id === cur.id}"><span class="g-n">${n + 1}</span>${esc(s.title)}</button>`).join('')}</nav>
    <article class="g-body"><h2>${i + 1}. ${esc(cur.title)}</h2>${cur.html()}
      <div class="g-pager">${i > 0 ? `<button class="btn ghost sm" data-act="guide-sec" data-v="${GSECTIONS[i - 1].id}">← ${esc(GSECTIONS[i - 1].title)}</button>` : '<span></span>'}${i < GSECTIONS.length - 1 ? `<button class="btn ghost sm" data-act="guide-sec" data-v="${GSECTIONS[i + 1].id}">${esc(GSECTIONS[i + 1].title)} →</button>` : ''}</div></article></div></div>`;
}
Object.assign(ACT, {
  'guide-sec': el => { S.guideSec = el.dataset.v; const m = document.getElementById('main'); if (m) m.scrollTop = 0; window.scrollTo(0, 0); }
});
