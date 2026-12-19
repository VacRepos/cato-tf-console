// Cloud vSocket sites: the clouds, what a credential holds, and the form for each of Cato's
// vSocket modules (vendored in modules/). Shared by the browser and the server: the server
// builds the module inputs from the same spec, so the browser never writes Terraform itself.
(function (root) {
  'use strict';
  const REGIONS = {"aws":[["us-east-1","Ashburn"],["us-east-2","Columbus"],["us-west-1","San Francisco"],["us-west-2","Boardman"],["ca-central-1","Montréal"],["ca-west-1","Calgary"],["mx-central-1","Austin"],["eu-central-1","Frankfurt am Main"],["eu-central-2","Zürich"],["eu-west-1","Dublin"],["eu-west-2","London"],["eu-west-3","Paris"],["eu-north-1","Stockholm"],["eu-south-1","Milan"],["eu-south-2","Madrid"],["ap-east-1","Hong Kong"],["ap-east-2","Taipei"],["ap-south-1","Mumbai"],["ap-south-2","Chennai"],["ap-northeast-1","Tokyo"],["ap-northeast-2","Seoul"],["ap-northeast-3","Osaka"],["ap-southeast-1","Singapore"],["ap-southeast-2","Sydney"],["ap-southeast-3","Jakarta"],["ap-southeast-4","Melbourne"],["ap-southeast-5","Kuala Lumpur"],["ap-southeast-7","Bangkok"],["me-south-1","Manama"],["me-central-1","Dubai"],["il-central-1","Tel Aviv"],["af-south-1","Cape Town"],["sa-east-1","São Paulo"]],"azure":[["eastus","Ashburn"],["eastus2","Ashburn"],["centralus","Des Moines"],["northcentralus","Chicago"],["southcentralus","San Antonio"],["westcentralus","Cheyenne"],["westus","San Francisco"],["westus2","Seattle"],["westus3","Phoenix"],["canadacentral","Toronto"],["canadaeast","Montréal"],["northeurope","Dublin"],["westeurope","Brussels"],["francecentral","Paris"],["francesouth","Marseille"],["germanywestcentral","Frankfurt am Main"],["germanynorth","Berlin"],["norwayeast","Oslo"],["norwaywest","Oslo"],["swedencentral","Stockholm"],["switzerlandnorth","Zürich"],["switzerlandwest","Genève"],["uksouth","London"],["ukwest","Cardiff"],["polandcentral","Warsaw"],["eastasia","Hong Kong"],["southeastasia","Singapore"],["centralindia","Pune"],["southindia","Chennai"],["westindia","Mumbai"],["jioindiacentral","Jamnagar"],["jioindiawest","Jamnagar"],["japaneast","Tokyo"],["japanwest","Osaka"],["koreacentral","Seoul"],["koreasouth","Busan"],["australiaeast","Sydney"],["australiacentral","Canberra"],["australiacentral2","Canberra"],["australiasoutheast","Melbourne"],["uaenorth","Dubai"],["uaecentral","Abu Dhabi"],["qatarcentral","Doha"],["southafricanorth","Johannesburg"],["southafricawest","Cape Town"],["brazilsouth","São Paulo"]],"gcp":[["africa-south1","Johannesburg"],["asia-east1","Chang-hua"],["asia-east2","Hong Kong"],["asia-northeast1","Tokyo"],["asia-northeast2","Osaka"],["asia-northeast3","Seoul"],["asia-south1","Mumbai"],["asia-south2","Delhi"],["asia-southeast1","Singapore"],["asia-southeast2","Jakarta"],["australia-southeast1","Sydney"],["australia-southeast2","Melbourne"],["europe-central2","Warsaw"],["europe-north1","Helsinki"],["europe-southwest1","Madrid"],["europe-west1","Brussels"],["europe-west2","London"],["europe-west3","Frankfurt am Main"],["europe-west4","Brussels"],["europe-west6","Zürich"],["europe-west8","Milan"],["europe-west9","Paris"],["europe-west10","Berlin"],["europe-west12","Turin"],["me-central1","Doha"],["me-central2","Dammam"],["me-west1","Tel Aviv"],["northamerica-northeast1","Montréal"],["northamerica-northeast2","Toronto"],["northamerica-south1","Mexico City"],["southamerica-east1","São Paulo"],["southamerica-west1","Santiago"],["us-central1","Council Bluffs"],["us-east1","Moncks Corner"],["us-east4","Ashburn"],["us-east5","Columbus"],["us-south1","Dallas"],["us-west1","The Dalles"],["us-west2","Los Angeles"],["us-west3","Salt Lake City"],["us-west4","Las Vegas"]]};

  const CLOUDS = {
    aws: { name: 'AWS', long: 'Amazon Web Services', tf: 'aws', source: 'hashicorp/aws', version: '>= 5.98.0, < 7.0.0',
      fields: [
        { k: 'accessKeyId', label: 'Access key ID', req: true, ph: 'AKIA…', check: 'awsKeyId' },
        { k: 'secretAccessKey', label: 'Secret access key', req: true, secret: true },
        { k: 'sessionToken', label: 'Session token', secret: true, hint: 'Only for temporary keys (they start with ASIA). Temporary keys stop working when the session ends.' },
        { k: 'region', label: 'Default region', req: true, type: 'choice', regions: true, def: 'us-east-1', hint: 'Used for the test and as the first choice in new deployments.' }
      ] },
    azure: { name: 'Azure', long: 'Microsoft Azure', tf: 'azurerm', source: 'hashicorp/azurerm', version: '>= 4.71.0, < 5.0.0',
      fields: [
        { k: 'tenantId', label: 'Tenant ID', req: true, ph: '00000000-0000-0000-0000-000000000000', check: 'guid' },
        { k: 'subscriptionId', label: 'Subscription ID', req: true, ph: '00000000-0000-0000-0000-000000000000', check: 'guid' },
        { k: 'clientId', label: 'Client (application) ID', req: true, ph: '00000000-0000-0000-0000-000000000000', check: 'guid' },
        { k: 'clientSecret', label: 'Client secret', req: true, secret: true, hint: 'The secret’s Value, not its Secret ID.' },
        { k: 'expires', label: 'Secret expires', type: 'date', hint: 'From Azure (Certificates & secrets). The console warns 30 days before.' },
        { k: 'region', label: 'Default region', req: true, type: 'choice', regions: true, def: 'eastus' }
      ] },
    gcp: { name: 'Google Cloud', long: 'Google Cloud', tf: 'google', source: 'hashicorp/google', version: '>= 5.0.0, < 8.0.0',
      fields: [
        { k: 'keyJson', label: 'Service account key (JSON file)', req: true, secret: true, type: 'file', hint: 'The whole key file. Project ID and service account are read from it.' },
        { k: 'region', label: 'Default region', req: true, type: 'choice', regions: true, def: 'us-central1' }
      ] }
  };

  const regionOpts = cloud => (REGIONS[cloud] || []).map(([v, city]) => ({ v, l: `${v} (${city})` }));
  const SITE_TYPES = ['CLOUD_DC', 'DATACENTER', 'BRANCH', 'HEADQUARTERS'].map(v => ({ v, l: v === 'CLOUD_DC' ? 'CLOUD_DC (cloud data center)' : v }));
  const AWS_TYPES = ['t3.large', 't3.xlarge', 'c4.xlarge', 'c5.xlarge', 'c5d.xlarge', 'c5n.xlarge', 'c3.xlarge', 'd2.xlarge'].map(v => ({ v, l: v === 'c5.xlarge' ? 'c5.xlarge (Cato default)' : v }));
  const PORTS = ['LAN1', 'LAN2'].map(v => ({ v, l: v }));

  // Field kinds: text, number, choice, bool, lines (a list, one per line), routes (routed networks).
  const F = (k, label, o) => ({ k, label, type: 'text', ...o });
  const site = (types) => [
    F('site_name', 'Site name', { req: true, group: 'Cato site', hint: 'The site’s name in the CMA.' }),
    F('site_description', 'Description', { group: 'Cato site', def: '' }),
    ...(types ? [F('site_type', 'Site type', { type: 'choice', opts: SITE_TYPES, def: 'CLOUD_DC', group: 'Cato site' })] : []),
    F('license_id', 'License ID', { group: 'Cato site', hint: 'Optional. Leave empty on trial accounts. Find it in Read mode with Licensing.' }),
    F('license_bw', 'License bandwidth', { group: 'Cato site', type: 'number', unit: 'Mbps', hint: 'Only for pooled licenses, in steps of 10.' })
  ];
  const region = cloud => F('region', 'Region', { req: true, type: 'choice', opts: regionOpts(cloud), fromCred: 'region', group: 'Cloud', hint: 'The site’s Cato location (nearest PoP) is taken from the region.' });
  const cidr = (k, label, o) => F(k, label, { req: true, check: 'cidr', ph: 'e.g. 10.10.1.0/24', group: 'Network', ...o });
  const ip = (k, label, o) => F(k, label, { req: true, check: 'ip', ph: 'e.g. 10.10.3.5', group: 'Network', ...o });
  const AWS_RESERVED = 'Not one of the first 4 addresses of the subnet: AWS keeps them.';
  const routes = (azure) => F('routed_networks', 'Routed networks behind the vSocket', { type: 'routes', group: 'Routed networks', azure: !!azure,
    hint: 'Networks reached through a router on the vSocket’s LAN. The gateway is the LAN subnet’s first address unless you set one.' });

  const AZ_PHASE2 = ['azurerm_linux_virtual_machine.vsocket_secondary', 'time_sleep.sleep_5_seconds_secondary', 'azurerm_virtual_machine_extension.vsocket-custom-script-secondary',
    'azurerm_virtual_machine_run_command.run_command_ha_primary', 'azurerm_virtual_machine_run_command.run_command_ha_secondary', 'azurerm_role_assignment.secondary_nic_ha_role',
    'azurerm_role_assignment.lan-subnet-role', 'azurerm_role_assignment.primary_nic_ha_role', 'time_sleep.delay', 'azurerm_virtual_machine_run_command.reboot_vsocket_primary',
    'time_sleep.wait_for_primary_reboot', 'azapi_resource.verify_primary_reboot', 'azurerm_virtual_machine_run_command.reboot_vsocket_secondary', 'time_sleep.wait_for_secondary_reboot', 'azapi_resource.verify_secondary_reboot'];
  const MODULES = {
    'aws-vpc': { cloud: 'aws', title: 'AWS vSocket, new VPC', short: 'vSocket + new VPC', dirs: ['vsocket-aws-vpc', 'vsocket-aws'], root: 'vsocket-aws-vpc',
      blurb: 'Creates a VPC with management, WAN and LAN subnets, an internet gateway, route tables, security groups, network interfaces and Elastic IPs, then the vSocket VM, and registers it as a socket site in Cato.',
      creates: { cato: 'socket site, routed ranges, license (if set)', cloud: 'VPC, 3 subnets, internet gateway, route tables, 2 security groups, 3 network interfaces, 2 Elastic IPs, the EC2 instance' },
      fixed: { vpc_id: null, internet_gateway_id: null },
      fields: [region('aws'), ...site(true),
        cidr('vpc_network_range', 'VPC range', { ph: 'e.g. 10.10.0.0/16', hint: 'A range that doesn’t overlap your other networks or sites.' }),
        cidr('subnet_range_mgmt', 'Management subnet', { within: 'vpc_network_range' }), cidr('subnet_range_wan', 'WAN subnet', { within: 'vpc_network_range' }), cidr('subnet_range_lan', 'LAN subnet', { within: 'vpc_network_range' }),
        ip('mgmt_eni_ip', 'vSocket management IP', { within: 'subnet_range_mgmt', aws: true, hint: AWS_RESERVED }), ip('wan_eni_ip', 'vSocket WAN IP', { within: 'subnet_range_wan', aws: true, hint: AWS_RESERVED }), ip('lan_eni_ip', 'vSocket LAN IP', { within: 'subnet_range_lan', aws: true, hint: AWS_RESERVED }),
        F('ingress_cidr_blocks', 'Allowed inbound ranges', { type: 'lines', req: true, check: 'cidr', group: 'Network', ph: 'e.g. 203.0.113.10/32', hint: 'Your office or your public IP with /32. Cato’s current module asks for this but doesn’t apply it: the vSocket only connects out, and its public side has no inbound rules.' }),
        F('instance_type', 'Instance type', { type: 'choice', opts: AWS_TYPES, def: 'c5.xlarge', group: 'vSocket VM' }),
        F('key_pair', 'Key pair', { req: true, group: 'vSocket VM', listFrom: 'keyPairs', hint: 'An EC2 key pair that already exists in the region.' }),
        routes(false)] },
    'aws': { cloud: 'aws', title: 'AWS vSocket, existing VPC', short: 'vSocket in your VPC', dirs: ['vsocket-aws'], root: 'vsocket-aws',
      blurb: 'Deploys the vSocket VM onto three network interfaces you already made in your VPC (management, WAN, LAN), and registers it as a socket site in Cato. Nothing else in the VPC changes.',
      creates: { cato: 'socket site, routed ranges, license (if set)', cloud: 'the EC2 instance, attached to your 3 network interfaces' },
      fields: [region('aws'), ...site(true),
        F('vpc_id', 'VPC ID', { req: true, group: 'Network', ph: 'vpc-…', check: 'awsId:vpc' }),
        F('mgmt_eni_id', 'Management network interface', { req: true, group: 'Network', ph: 'eni-…', check: 'awsId:eni', hint: 'In a public subnet that can reach the internet.' }),
        F('wan_eni_id', 'WAN network interface', { req: true, group: 'Network', ph: 'eni-…', check: 'awsId:eni', hint: 'In a public subnet that can reach the internet.' }),
        F('lan_eni_id', 'LAN network interface', { req: true, group: 'Network', ph: 'eni-…', check: 'awsId:eni', hint: 'In the private subnet your workloads use.' }),
        cidr('subnet_range_lan', 'LAN subnet'), ip('lan_local_ip', 'vSocket LAN IP', { within: 'subnet_range_lan', aws: true, hint: 'The LAN interface’s address. ' + AWS_RESERVED }),
        F('instance_type', 'Instance type', { type: 'choice', opts: AWS_TYPES, def: 'c5.xlarge', group: 'vSocket VM' }),
        F('key_pair', 'Key pair', { req: true, group: 'vSocket VM', listFrom: 'keyPairs', hint: 'An EC2 key pair that already exists in the region.' }),
        F('ebs_disk_size', 'Disk size', { type: 'number', def: '32', unit: 'GB', group: 'vSocket VM' }),
        routes(false)] },
    'azure-vnet': { cloud: 'azure', title: 'Azure vSocket, new VNet', short: 'vSocket + new VNet', dirs: ['vsocket-azure-vnet', 'vsocket-azure'], root: 'vsocket-azure-vnet', parallelism: 1,
      blurb: 'Creates a resource group (or uses yours), a VNet with management, WAN and LAN subnets, public IPs, network interfaces, security groups and route tables, then the vSocket VM, and registers it as a socket site in Cato.',
      creates: { cato: 'socket site, WAN interface, routed ranges, license (if set)', cloud: 'resource group (unless you name one), VNet, 3 subnets, 2 public IPs, 3 network interfaces, 3 security groups, route tables, the VM' },
      regionKey: 'az_location',
      fields: [F('az_location', 'Region', { req: true, type: 'choice', opts: regionOpts('azure'), fromCred: 'region', group: 'Cloud', hint: 'The site’s Cato location (nearest PoP) is taken from the region.' }),
        F('resource_group_name', 'Resource group', { group: 'Cloud', hint: 'Leave empty to create a new one named after the site. An existing one must be in the same region.' }),
        ...site(true),
        cidr('vnet_prefix', 'VNet range', { ph: 'e.g. 10.3.0.0/16', hint: 'A range that doesn’t overlap your other networks or sites.' }),
        cidr('subnet_range_mgmt', 'Management subnet', { within: 'vnet_prefix' }), cidr('subnet_range_wan', 'WAN subnet', { within: 'vnet_prefix' }), cidr('subnet_range_lan', 'LAN subnet', { within: 'vnet_prefix' }),
        ip('lan_ip', 'vSocket LAN IP', { within: 'subnet_range_lan', hint: 'Azure keeps the first 4 addresses of every subnet.' }),
        F('dns_servers', 'DNS servers for the VNet', { type: 'lines', check: 'ip', group: 'Network', def: '10.254.254.1\n168.63.129.16\n1.1.1.1\n8.8.8.8', hint: 'Cato’s DNS (10.254.254.1) first, then Azure’s.' }),
        F('vm_size', 'VM size', { def: 'Standard_D8ls_v5', group: 'vSocket VM', hint: 'Cato’s default. Check Cato’s sizing guide before going smaller.' }),
        F('upstream_bandwidth', 'Upstream bandwidth', { type: 'number', unit: 'Mbps', req: true, def: '100', group: 'vSocket VM' }),
        F('downstream_bandwidth', 'Downstream bandwidth', { type: 'number', unit: 'Mbps', req: true, def: '100', group: 'vSocket VM' }),
        F('enable_static_range_translation', 'Static range translation', { type: 'bool', def: 'false', group: 'Routed networks', hint: 'Only if it is turned on for the account (needed for translated subnets).' }),
        routes(true)] },
    'azure': { cloud: 'azure', title: 'Azure vSocket, existing VNet', short: 'vSocket in your VNet', dirs: ['vsocket-azure'], root: 'vsocket-azure', parallelism: 1,
      blurb: 'Deploys the vSocket VM onto three network interfaces you already made (management, WAN, LAN), and registers it as a socket site in Cato.',
      creates: { cato: 'socket site, WAN interface, routed ranges, license (if set)', cloud: 'the VM and its disk, on your 3 network interfaces' },
      regionKey: 'location',
      fields: [F('location', 'Region', { req: true, type: 'choice', opts: regionOpts('azure'), fromCred: 'region', group: 'Cloud', hint: 'The region of your resource group and network interfaces.' }),
        F('resource_group_name', 'Resource group', { req: true, group: 'Cloud' }),
        ...site(true),
        F('mgmt_nic_name', 'Management network interface', { req: true, group: 'Network', hint: 'Its name in Azure.' }),
        F('wan_nic_name', 'WAN network interface', { req: true, group: 'Network' }),
        F('lan_nic_name', 'LAN network interface', { req: true, group: 'Network' }),
        cidr('native_network_range', 'LAN subnet', { hint: 'The subnet of the LAN network interface.' }),
        ip('lan_ip', 'vSocket LAN IP', { within: 'native_network_range', hint: 'The LAN network interface’s address.' }),
        F('vm_size', 'VM size', { def: 'Standard_D8ls_v5', group: 'vSocket VM' }),
        F('upstream_bandwidth', 'Upstream bandwidth', { type: 'number', unit: 'Mbps', req: true, def: '100', group: 'vSocket VM' }),
        F('downstream_bandwidth', 'Downstream bandwidth', { type: 'number', unit: 'Mbps', req: true, def: '100', group: 'vSocket VM' }),
        F('enable_static_range_translation', 'Static range translation', { type: 'bool', def: 'false', group: 'Routed networks', hint: 'Only if it is turned on for the account (needed for translated subnets).' }),
        routes(true)] },
    'gcp-vpc': { cloud: 'gcp', title: 'GCP vSocket, new VPCs', short: 'vSocket + new VPCs', dirs: ['vsocket-gcp-vpc', 'vsocket-gcp'], root: 'vsocket-gcp-vpc', credInputs: { project: 'project' },
      blurb: 'Creates management, WAN and LAN VPC networks with a subnet and address each, firewall rules, then the vSocket VM, and registers it as a socket site in Cato. Network and VM names are made from the deployment name.',
      creates: { cato: 'socket site, license (if set)', cloud: '3 VPC networks, 3 subnets, 3 addresses, firewall rules, boot disk, the VM' },
      fixed: { site_location: { city: null, country_code: null, state_code: null, timezone: null } },
      derived: n => ({ vpc_mgmt_name: `${n}-mgmt-vpc`, vpc_wan_name: `${n}-wan-vpc`, vpc_lan_name: `${n}-lan-vpc`, subnet_mgmt_name: `${n}-mgmt-subnet`, subnet_wan_name: `${n}-wan-subnet`, subnet_lan_name: `${n}-lan-subnet`,
        ip_mgmt_name: `${n}-mgmt-ip`, ip_wan_name: `${n}-wan-ip`, ip_lan_name: `${n}-lan-ip`, vm_name: `${n}-vsocket`, wan_firewall_rule_name: `${n}-allow-mgmt`, lan_firewall_rule_name: `${n}-allow-lan` }),
      fields: [region('gcp'), F('zone', 'Zone', { req: true, group: 'Cloud', ph: 'e.g. us-central1-a', zoneOf: 'region', hint: 'A zone in the region, for example the region name plus -a.' }),
        F('site_name', 'Site name', { req: true, group: 'Cato site', hint: 'The site’s name in the CMA.' }), F('site_description', 'Description', { group: 'Cato site', def: '' }),
        F('license_id', 'License ID', { group: 'Cato site', hint: 'Optional. Leave empty on trial accounts.' }), F('license_bw', 'License bandwidth', { group: 'Cato site', type: 'number', unit: 'Mbps', hint: 'Only for pooled licenses, in steps of 10.' }),
        cidr('subnet_mgmt_cidr', 'Management subnet'), cidr('subnet_wan_cidr', 'WAN subnet'), cidr('subnet_lan_cidr', 'LAN subnet'),
        ip('mgmt_network_ip', 'vSocket management IP', { within: 'subnet_mgmt_cidr' }), ip('wan_network_ip', 'vSocket WAN IP', { within: 'subnet_wan_cidr' }), ip('lan_network_ip', 'vSocket LAN IP', { within: 'subnet_lan_cidr' }),
        F('management_source_ranges', 'Allowed management ranges', { type: 'lines', req: true, check: 'cidr', group: 'Network', ph: 'e.g. 203.0.113.10/32', hint: 'Who may reach the vSocket’s management address over SSH/HTTPS.' }),
        F('allowed_ports', 'Allowed management ports', { type: 'lines', req: true, group: 'Network', def: '22\n443', check: 'port' }),
        F('create_lan_default_route', 'Default route in the LAN VPC to the vSocket', { type: 'bool', def: 'false', group: 'Network' }),
        F('boot_disk_size', 'Boot disk size', { type: 'number', def: '20', unit: 'GB', group: 'vSocket VM' })] },
    'gcp': { cloud: 'gcp', title: 'GCP vSocket, existing VPCs', short: 'vSocket in your VPCs', dirs: ['vsocket-gcp'], root: 'vsocket-gcp',
      blurb: 'Deploys the vSocket VM onto management, WAN and LAN networks and subnets you already made, and registers it as a socket site in Cato.',
      creates: { cato: 'socket site, license (if set)', cloud: 'boot disk, the VM, firewall rules (optional)' },
      fixed: { site_location: { city: null, country_code: null, state_code: null, timezone: null } },
      fields: [region('gcp'), F('zone', 'Zone', { req: true, group: 'Cloud', ph: 'e.g. us-central1-a', zoneOf: 'region' }), ...site(true),
        F('mgmt_compute_network_id', 'Management network', { req: true, group: 'Network', ph: 'projects/…/global/networks/…' }), F('mgmt_subnet_id', 'Management subnet', { req: true, group: 'Network', ph: 'projects/…/regions/…/subnetworks/…' }),
        F('wan_compute_network_id', 'WAN network', { req: true, group: 'Network' }), F('wan_subnet_id', 'WAN subnet', { req: true, group: 'Network' }),
        F('lan_compute_network_id', 'LAN network', { req: true, group: 'Network' }), F('lan_subnet_id', 'LAN subnet', { req: true, group: 'Network' }),
        F('mgmt_static_ip_address', 'Management static address', { req: true, group: 'Network', hint: 'An external static address you reserved for management.' }),
        F('wan_static_ip_address', 'WAN static address', { req: true, group: 'Network', hint: 'An external static address you reserved for WAN.' }),
        cidr('native_network_range', 'LAN subnet range'),
        ip('mgmt_network_ip', 'vSocket management IP'), ip('wan_network_ip', 'vSocket WAN IP'), ip('lan_network_ip', 'vSocket LAN IP', { within: 'native_network_range' }),
        F('management_source_ranges', 'Allowed management ranges', { type: 'lines', check: 'cidr', group: 'Network', ph: 'e.g. 203.0.113.10/32', hint: 'Who may reach the management address over SSH/HTTPS.' }),
        F('allowed_ports', 'Allowed management ports', { type: 'lines', group: 'Network', def: '22\n443', check: 'port' }),
        F('machine_type', 'Machine type', { def: 'n2-standard-4', group: 'vSocket VM' }),
        F('boot_disk_size', 'Boot disk size', { type: 'number', def: '10', unit: 'GB', group: 'vSocket VM' })] },
    // ---- High availability: two vSockets in one site. Cato's HA modules ran shell steps between
    // resources; the console runs those itself and applies in three steps (server/tf.js, applyCloudHa).
    // ha.phase2: what needs the secondary vSocket in Cato first; ha.phase3: what waits until it's up.
    'aws-ha-vpc': { cloud: 'aws', title: 'AWS HA vSockets, new VPC', short: 'HA vSockets + new VPC', dirs: ['vsocket-aws-ha-vpc'], root: 'vsocket-aws-ha-vpc', eips: 4, zones: 2,
      ha: { kind: 'aws', phase2: ['aws_instance.secondary_vsocket', 'aws_network_interface_attachment.wan-secondary-int', 'aws_network_interface_attachment.lan-secondary-int'], phase3: ['cato_network_range.routedNetworks', 'cato_license.license'] },
      blurb: 'Two vSockets in one Cato site, in two availability zones. Creates a VPC with management, WAN and LAN subnets in each zone, an internet gateway, route tables, security groups, network interfaces, 4 Elastic IPs and an IAM role for failover. The primary comes up first; then the console adds the secondary in Cato and creates it. If the primary fails, the secondary takes over and moves the LAN route to itself.',
      creates: { cato: 'one socket site with 2 vSockets (primary + secondary), routed ranges, license (if set)', cloud: 'VPC, 6 subnets in 2 zones, internet gateway, route tables, 2 security groups, 6 network interfaces, 4 Elastic IPs, IAM role, policy and instance profile, 2 EC2 instances' },
      fixed: { vpc_id: null, internet_gateway_id: null, lan_ingress_cidr_blocks: [] },
      distinct: [['subnet_range_mgmt_primary', 'subnet_range_wan_primary', 'subnet_range_lan_primary', 'subnet_range_mgmt_secondary', 'subnet_range_wan_secondary', 'subnet_range_lan_secondary']],
      fields: [region('aws'), ...site(true),
        cidr('vpc_range', 'VPC range', { ph: 'e.g. 10.20.0.0/16', hint: 'A range that doesn’t overlap your other networks or sites.' }),
        cidr('subnet_range_mgmt_primary', 'Management subnet', { within: 'vpc_range', group: 'Primary vSocket (zone 1)', ph: 'e.g. 10.20.1.0/24' }),
        ip('mgmt_eni_primary_ip', 'Management IP', { within: 'subnet_range_mgmt_primary', aws: true, group: 'Primary vSocket (zone 1)', ph: 'e.g. 10.20.1.5' }),
        cidr('subnet_range_wan_primary', 'WAN subnet', { within: 'vpc_range', group: 'Primary vSocket (zone 1)', ph: 'e.g. 10.20.2.0/24' }),
        ip('wan_eni_primary_ip', 'WAN IP', { within: 'subnet_range_wan_primary', aws: true, group: 'Primary vSocket (zone 1)', ph: 'e.g. 10.20.2.5' }),
        cidr('subnet_range_lan_primary', 'LAN subnet', { within: 'vpc_range', group: 'Primary vSocket (zone 1)', ph: 'e.g. 10.20.3.0/24', hint: 'Also the site’s native range in Cato.' }),
        ip('lan_eni_primary_ip', 'LAN IP', { within: 'subnet_range_lan_primary', aws: true, group: 'Primary vSocket (zone 1)', ph: 'e.g. 10.20.3.5', hint: AWS_RESERVED }),
        cidr('subnet_range_mgmt_secondary', 'Management subnet', { within: 'vpc_range', group: 'Secondary vSocket (zone 2)', ph: 'e.g. 10.20.11.0/24' }),
        ip('mgmt_eni_secondary_ip', 'Management IP', { within: 'subnet_range_mgmt_secondary', aws: true, group: 'Secondary vSocket (zone 2)', ph: 'e.g. 10.20.11.5' }),
        cidr('subnet_range_wan_secondary', 'WAN subnet', { within: 'vpc_range', group: 'Secondary vSocket (zone 2)', ph: 'e.g. 10.20.12.0/24' }),
        ip('wan_eni_secondary_ip', 'WAN IP', { within: 'subnet_range_wan_secondary', aws: true, group: 'Secondary vSocket (zone 2)', ph: 'e.g. 10.20.12.5' }),
        cidr('subnet_range_lan_secondary', 'LAN subnet', { within: 'vpc_range', group: 'Secondary vSocket (zone 2)', ph: 'e.g. 10.20.13.0/24' }),
        ip('lan_eni_secondary_ip', 'LAN IP', { within: 'subnet_range_lan_secondary', aws: true, group: 'Secondary vSocket (zone 2)', ph: 'e.g. 10.20.13.5', hint: AWS_RESERVED }),
        F('instance_type', 'Instance type', { type: 'choice', opts: AWS_TYPES, def: 'c5.xlarge', group: 'vSocket VMs' }),
        F('key_pair', 'Key pair', { req: true, group: 'vSocket VMs', listFrom: 'keyPairs', hint: 'An EC2 key pair that already exists in the region. Both VMs use it.' }),
        F('ebs_disk_size', 'Disk size', { type: 'number', def: '32', unit: 'GB', group: 'vSocket VMs' }),
        routes(false)] },
    'aws-ha': { cloud: 'aws', title: 'AWS HA vSockets, existing VPC', short: 'HA vSockets in your VPC', dirs: ['vsocket-aws-ha'], root: 'vsocket-aws-ha', zones: 2,
      ha: { kind: 'aws', phase2: ['aws_instance.secondary_vsocket', 'aws_network_interface_attachment.wan-secondary-int', 'aws_network_interface_attachment.lan-secondary-int'], phase3: ['cato_network_range.routedNetworks', 'cato_license.license'] },
      distinct: [['mgmt_eni_primary_id', 'wan_eni_primary_id', 'lan_eni_primary_id', 'mgmt_eni_secondary_id', 'wan_eni_secondary_id', 'lan_eni_secondary_id'], ['lan_local_primary_ip', 'lan_local_secondary_ip']],
      blurb: 'Two vSockets in one Cato site, on six network interfaces you already made in your VPC (management, WAN and LAN for each, in two availability zones). Creates an IAM role for failover and the two EC2 instances. The primary comes up first; then the console adds the secondary in Cato and creates it.',
      creates: { cato: 'one socket site with 2 vSockets (primary + secondary), routed ranges, license (if set)', cloud: 'IAM role, policy and instance profile, 2 EC2 instances attached to your 6 network interfaces' },
      fields: [region('aws'), ...site(true),
        F('vpc_id', 'VPC ID', { req: true, group: 'Network', ph: 'vpc-…', check: 'awsId:vpc' }),
        F('mgmt_subnet_id', 'Management subnet ID', { req: true, group: 'Network', ph: 'subnet-…', check: 'awsId:subnet' }),
        F('wan_subnet_id', 'WAN subnet ID', { req: true, group: 'Network', ph: 'subnet-…', check: 'awsId:subnet' }),
        F('lan_route_table_id', 'LAN route table ID', { req: true, group: 'Network', ph: 'rtb-…', check: 'awsId:rtb', hint: 'The route table of your LAN subnets. On failover the secondary moves the default route here to itself.' }),
        F('mgmt_eni_primary_id', 'Management network interface', { req: true, group: 'Primary vSocket (zone 1)', ph: 'eni-…', check: 'awsId:eni' }),
        F('wan_eni_primary_id', 'WAN network interface', { req: true, group: 'Primary vSocket (zone 1)', ph: 'eni-…', check: 'awsId:eni' }),
        F('lan_eni_primary_id', 'LAN network interface', { req: true, group: 'Primary vSocket (zone 1)', ph: 'eni-…', check: 'awsId:eni' }),
        F('lan_subnet_primary_id', 'LAN subnet ID', { req: true, group: 'Primary vSocket (zone 1)', ph: 'subnet-…', check: 'awsId:subnet' }),
        cidr('native_network_range_primary', 'LAN subnet range', { group: 'Primary vSocket (zone 1)', hint: 'Also the site’s native range in Cato.' }),
        ip('lan_local_primary_ip', 'LAN IP', { within: 'native_network_range_primary', aws: true, group: 'Primary vSocket (zone 1)', hint: 'The LAN interface’s address. ' + AWS_RESERVED }),
        F('mgmt_eni_secondary_id', 'Management network interface', { req: true, group: 'Secondary vSocket (zone 2)', ph: 'eni-…', check: 'awsId:eni' }),
        F('wan_eni_secondary_id', 'WAN network interface', { req: true, group: 'Secondary vSocket (zone 2)', ph: 'eni-…', check: 'awsId:eni' }),
        F('lan_eni_secondary_id', 'LAN network interface', { req: true, group: 'Secondary vSocket (zone 2)', ph: 'eni-…', check: 'awsId:eni' }),
        F('lan_subnet_secondary_id', 'LAN subnet ID', { req: true, group: 'Secondary vSocket (zone 2)', ph: 'subnet-…', check: 'awsId:subnet' }),
        cidr('native_network_range_secondary', 'LAN subnet range', { group: 'Secondary vSocket (zone 2)' }),
        ip('lan_local_secondary_ip', 'LAN IP', { within: 'native_network_range_secondary', aws: true, group: 'Secondary vSocket (zone 2)', hint: 'The LAN interface’s address. ' + AWS_RESERVED }),
        F('instance_type', 'Instance type', { type: 'choice', opts: AWS_TYPES, def: 'c5.xlarge', group: 'vSocket VMs' }),
        F('key_pair', 'Key pair', { req: true, group: 'vSocket VMs', listFrom: 'keyPairs', hint: 'An EC2 key pair that already exists in the region. Both VMs use it.' }),
        F('ebs_disk_size', 'Disk size', { type: 'number', def: '32', unit: 'GB', group: 'vSocket VMs' }),
        routes(false)] },
    'azure-ha-vnet': { cloud: 'azure', title: 'Azure HA vSockets, new VNet', short: 'HA vSockets + new VNet', dirs: ['vsocket-azure-ha-vnet', 'vsocket-azure-ha'], root: 'vsocket-azure-ha-vnet', parallelism: 1,
      ha: { kind: 'azure', phase2: AZ_PHASE2, phase3: ['cato_network_range.routedAzure', 'cato_license.license'] },
      blurb: 'Two vSockets in one Cato site. Creates a resource group (or uses yours), a VNet with management, WAN and LAN subnets, an availability set, public IPs, six network interfaces, security groups and route tables, a managed identity for failover, then both VMs. The LAN route points at a floating IP that the active vSocket holds.',
      creates: { cato: 'one socket site with 2 vSockets (primary + secondary), routed ranges, license (if set)', cloud: 'resource group (unless you name one), VNet, 3 subnets, availability set, 4 public IPs, 6 network interfaces, 3 security groups, route tables, managed identity and role assignments, 2 VMs' },
      regionKey: 'location', copy: { native_network_range: 'subnet_range_lan' }, credInputs: { azure_subscription_id: 'subscriptionId' },
      fixed: { vnet_name: null },
      distinct: [['subnet_range_mgmt', 'subnet_range_wan', 'subnet_range_lan'], ['lan_ip_primary', 'lan_ip_secondary', 'floating_ip']],
      fields: [F('location', 'Region', { req: true, type: 'choice', opts: regionOpts('azure'), fromCred: 'region', group: 'Cloud', hint: 'The site’s Cato location (nearest PoP) is taken from the region.' }),
        F('resource_group_name', 'Resource group', { group: 'Cloud', hint: 'Leave empty to create a new one named after the site. An existing one must be in the same region.' }),
        ...site(true),
        cidr('vnet_network_range', 'VNet range', { ph: 'e.g. 10.4.0.0/16', hint: 'A range that doesn’t overlap your other networks or sites.' }),
        cidr('subnet_range_mgmt', 'Management subnet', { within: 'vnet_network_range' }), cidr('subnet_range_wan', 'WAN subnet', { within: 'vnet_network_range' }),
        cidr('subnet_range_lan', 'LAN subnet', { within: 'vnet_network_range', hint: 'Shared by both vSockets. Also the site’s native range in Cato.' }),
        ip('lan_ip_primary', 'Primary LAN IP', { within: 'subnet_range_lan', hint: 'Azure keeps the first 4 addresses of every subnet.' }),
        ip('lan_ip_secondary', 'Secondary LAN IP', { within: 'subnet_range_lan' }),
        ip('floating_ip', 'Floating IP', { within: 'subnet_range_lan', hint: 'A free address in the LAN subnet. The active vSocket holds it, and the LAN route table sends traffic to it.' }),
        F('dns_servers', 'DNS servers for the VNet', { type: 'lines', check: 'ip', group: 'Network', def: '10.254.254.1\n168.63.129.16\n1.1.1.1\n8.8.8.8', hint: 'Cato’s DNS (10.254.254.1) first, then Azure’s.' }),
        F('vm_size', 'VM size', { def: 'Standard_D8ls_v5', group: 'vSocket VMs', hint: 'Cato’s default. Both VMs use it.' }),
        F('enable_static_range_translation', 'Static range translation', { type: 'bool', def: 'false', group: 'Routed networks', hint: 'Only if it is turned on for the account (needed for translated subnets).' }),
        routes(true)] },
    'azure-ha': { cloud: 'azure', title: 'Azure HA vSockets, existing VNet', short: 'HA vSockets in your VNet', dirs: ['vsocket-azure-ha'], root: 'vsocket-azure-ha', parallelism: 1,
      ha: { kind: 'azure', phase2: AZ_PHASE2, phase3: ['cato_network_range.routedAzure', 'cato_license.license'], phase1Extra: ['data.azurerm_network_interface.lan_secondary'] },
      blurb: 'Two vSockets in one Cato site, on six network interfaces you already made (management, WAN and LAN for each) in your VNet. Creates a managed identity for failover with its role assignments, then both VMs. The LAN route should point at the floating IP, which the active vSocket holds.',
      creates: { cato: 'one socket site with 2 vSockets (primary + secondary), routed ranges, license (if set)', cloud: 'managed identity and role assignments, 2 VMs and their disks, on your 6 network interfaces' },
      regionKey: 'location', copy: { native_network_range: 'subnet_range_lan' }, credInputs: { azure_subscription_id: 'subscriptionId' },
      distinct: [['mgmt_nic_name_primary', 'wan_nic_name_primary', 'lan_nic_name_primary', 'mgmt_nic_name_secondary', 'wan_nic_name_secondary', 'lan_nic_name_secondary']],
      fields: [F('location', 'Region', { req: true, type: 'choice', opts: regionOpts('azure'), fromCred: 'region', group: 'Cloud', hint: 'The region of your resource group and network interfaces.' }),
        F('resource_group_name', 'Resource group', { req: true, group: 'Cloud' }),
        ...site(true),
        F('vnet_name', 'VNet', { req: true, group: 'Network', hint: 'Its name in Azure.' }),
        F('lan_subnet_name', 'LAN subnet', { req: true, group: 'Network', hint: 'Its name in Azure. Both LAN network interfaces are in it.' }),
        cidr('subnet_range_lan', 'LAN subnet range', { hint: 'Also the site’s native range in Cato.' }),
        ip('floating_ip', 'Floating IP', { within: 'subnet_range_lan', hint: 'A free address in the LAN subnet. Point your LAN route table’s default route at it.' }),
        F('mgmt_nic_name_primary', 'Management network interface', { req: true, group: 'Primary vSocket', hint: 'Names as in Azure.' }),
        F('wan_nic_name_primary', 'WAN network interface', { req: true, group: 'Primary vSocket' }),
        F('lan_nic_name_primary', 'LAN network interface', { req: true, group: 'Primary vSocket' }),
        F('mgmt_nic_name_secondary', 'Management network interface', { req: true, group: 'Secondary vSocket' }),
        F('wan_nic_name_secondary', 'WAN network interface', { req: true, group: 'Secondary vSocket' }),
        F('lan_nic_name_secondary', 'LAN network interface', { req: true, group: 'Secondary vSocket' }),
        F('vm_size', 'VM size', { def: 'Standard_D8ls_v5', group: 'vSocket VMs', hint: 'Cato’s default. Both VMs use it.' }),
        F('enable_static_range_translation', 'Static range translation', { type: 'bool', def: 'false', group: 'Routed networks', hint: 'Only if it is turned on for the account (needed for translated subnets).' }),
        routes(true)] }
  };
  const ORDER = ['aws-vpc', 'aws', 'azure-vnet', 'azure', 'gcp-vpc', 'gcp'];
  const HA_ORDER = ['aws-ha-vpc', 'aws-ha', 'azure-ha-vnet', 'azure-ha'];

  // ---- checks ----
  const ip4 = s => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s || '').trim()); return m && m.slice(1).every(x => +x < 256) ? ((+m[1] << 24) >>> 0) + (+m[2] << 16) + (+m[3] << 8) + +m[4] : null; };
  const cidr4 = s => { const m = /^([\d.]+)\/(\d{1,2})$/.exec(String(s || '').trim()); const b = m && ip4(m[1]), n = m ? +m[2] : -1; if (b === null || !m || n > 32) return null; const mask = n === 0 ? 0 : (0xffffffff << (32 - n)) >>> 0; return { net: (b & mask) >>> 0, mask, bits: n, base: b }; };
  const inCidr = (ip, c) => { const a = ip4(ip), r = cidr4(c); return a === null || !r ? null : ((a & r.mask) >>> 0) === r.net; };
  const cidrIn = (inner, outer) => { const i = cidr4(inner), o = cidr4(outer); return !i || !o ? null : i.bits >= o.bits && ((i.net & o.mask) >>> 0) === o.net; };
  function checkOne(check, v) {
    if (check === 'cidr') { const c = cidr4(v); return !c ? 'Enter a subnet like 10.10.1.0/24.' : c.base !== c.net ? `That isn’t the start of a subnet. Did you mean ${[c.net >>> 24, (c.net >>> 16) & 255, (c.net >>> 8) & 255, c.net & 255].join('.')}/${c.bits}?` : null; }
    if (check === 'ip') return ip4(v) === null ? 'Enter an IPv4 address like 10.10.1.5.' : null;
    if (check === 'port') return /^\d{1,5}(-\d{1,5})?$/.test(v) ? null : 'Enter a port (443) or a range (1000-2000).';
    if (check === 'guid') return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? null : 'Enter the ID as shown in Azure (8-4-4-4-12 characters).';
    if (check === 'awsKeyId') return /^(AKIA|ASIA)[A-Z0-9]{12,}$/.test(v) ? null : 'An access key ID starts with AKIA (or ASIA for temporary keys).';
    if (/^awsId:/.test(check || '')) { const p = check.slice(6); return new RegExp('^' + p + '-[0-9a-f]{8,17}$').test(v) ? null : `Enter the ID as shown in AWS (${p}-…).`; }
    return null;
  }
  const lines = v => String(v || '').split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
  const NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,40}$/;
  const ROUTE_NAME = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,62}$/;

  // values: flat strings from the form ({k: v}, routes as k[i].name/subnet/...; count k#n).
  // Returns { inputs, errs }: inputs are the module's variables, ready for main.tf.json.
  function buildInputs(modId, values, ctx) {
    const mod = MODULES[modId], errs = {}, inputs = {};
    if (!mod) return { inputs, errs: { _module: 'Unknown cloud module.' } };
    const val = f => { const v = values[f.k]; return v === undefined || v === null ? (f.def ?? '') : String(v); };
    for (const f of mod.fields) {
      const v = val(f).trim();
      if (f.type === 'routes') {
        const n = Math.max(0, Math.min(50, Number(values[f.k + '#n']) || 0)), out = {};
        for (let i = 0; i < n; i++) {
          const g = c => String(values[`${f.k}[${i}].${c}`] ?? '').trim(), name = g('name'), sub = g('subnet');
          if (!name && !sub) continue;
          const at = `${f.k}[${i}]`;
          if (!ROUTE_NAME.test(name)) errs[at + '.name'] = 'Give the network a name (letters, numbers, space, _ . -).';
          else if (out[name]) errs[at + '.name'] = 'Each routed network needs its own name.';
          const e = checkOne('cidr', sub); if (e) errs[at + '.subnet'] = e;
          const r = { subnet: sub }, port = g('interface_index'); if (port) r.interface_index = port;
          if (f.azure) { const gw = g('gateway'), tr = g('translated_subnet'); if (gw) { const e2 = checkOne('ip', gw); if (e2) errs[at + '.gateway'] = e2; else r.gateway = gw; } if (tr) { const e3 = checkOne('cidr', tr); if (e3) errs[at + '.translated_subnet'] = e3; else r.translated_subnet = tr; } }
          if (name) out[name] = r;
        }
        if (Object.keys(out).length) inputs[f.k] = out;
        continue;
      }
      if (!v) { if (f.req) errs[f.k] = 'Required'; continue; }
      if (f.type === 'number') { if (!/^\d+(\.\d+)?$/.test(v)) { errs[f.k] = 'Enter a number.'; continue; } inputs[f.k] = Number(v); continue; }
      if (f.type === 'bool') { inputs[f.k] = v === 'true'; continue; }
      if (f.type === 'lines') { const l = lines(v); const bad = f.check ? l.map(x => checkOne(f.check, x)).find(Boolean) : null; if (bad) { errs[f.k] = bad; continue; } if (!l.length && f.req) { errs[f.k] = 'Required'; continue; } inputs[f.k] = l; continue; }
      if (f.type === 'choice' && f.opts && f.opts.length && !f.opts.some(o => o.v === v)) { errs[f.k] = 'Pick one from the list.'; continue; }
      if (f.check) { const e = checkOne(f.check, v); if (e) { errs[f.k] = e; continue; } }
      inputs[f.k] = v;
    }
    // Addresses must sit inside their subnet, and subnets inside the VPC/VNet range.
    for (const f of mod.fields) {
      if (!f.within || errs[f.k] || errs[f.within] || inputs[f.k] === undefined || inputs[f.within] === undefined) continue;
      const outer = inputs[f.within], label = (mod.fields.find(x => x.k === f.within) || {}).label || f.within;
      if (f.check === 'ip') {
        if (inCidr(inputs[f.k], outer) === false) errs[f.k] = `Not inside the ${label.toLowerCase()} (${outer}).`;
        else if (f.aws) { const c = cidr4(outer), a = ip4(inputs[f.k]); if (c && a - c.net < 4) errs[f.k] = 'AWS keeps the first 4 addresses of the subnet. Use a later one.'; }
      } else if (cidrIn(inputs[f.k], outer) === false) errs[f.k] = `Not inside the ${label.toLowerCase()} (${outer}).`;
    }
    // Addresses and subnets that must differ (two vSockets, a floating IP).
    const lc = t => /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
    const lbl = k => { const f = mod.fields.find(x => x.k === k); if (!f) return k; const g = /^(Primary|Secondary) vSocket/.exec(f.group || ''); return g ? `${g[1].toLowerCase()} vSocket’s ${f.label}` : lc(f.label); };
    for (const group of mod.distinct || []) {
      const seen = [];
      for (const k of group) {
        const v = inputs[k]; if (v === undefined || errs[k]) continue;
        const clash = seen.find(o => /\//.test(v) ? (cidrIn(v, inputs[o]) || cidrIn(inputs[o], v)) : inputs[o] === v);
        if (clash) errs[k] = /\//.test(v) ? `Overlaps the ${lbl(clash)} (${inputs[clash]}).` : `Same as the ${lbl(clash)}. Each needs its own address.`;
        else seen.push(k);
      }
    }
    const z = mod.fields.find(f => f.zoneOf);
    if (z && inputs[z.k] && inputs[z.zoneOf] && !String(inputs[z.k]).startsWith(inputs[z.zoneOf] + '-')) errs[z.k] = `The zone must be in ${inputs[z.zoneOf]} (for example ${inputs[z.zoneOf]}-a).`;
    const name = ctx && ctx.name ? String(ctx.name) : '';
    if (mod.derived && name) Object.assign(inputs, mod.derived(name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, 'c').slice(0, 40).replace(/-+$/, '')));
    Object.assign(inputs, JSON.parse(JSON.stringify(mod.fixed || {})));
    for (const [k, from] of Object.entries(mod.copy || {})) if (inputs[from] !== undefined) inputs[k] = inputs[from];
    for (const [k, from] of Object.entries(mod.credInputs || {})) { if (ctx && ctx.cred && ctx.cred[from]) inputs[k] = ctx.cred[from]; else errs._cred = 'Pick credentials for this cloud first.'; }
    if (inputs.site_description === undefined && mod.fields.some(f => f.k === 'site_description')) inputs.site_description = '';
    return { inputs, errs };
  }
  const regionOf = (modId, values) => { const m = MODULES[modId]; return m ? String(values[m.regionKey || 'region'] || '') : ''; };

  const api = { REGIONS, CLOUDS, MODULES, ORDER, HA_ORDER, buildInputs, regionOf, checkOne, inCidr, cidr4, ip4, NAME_RE };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.CloudModules = api;
})(typeof window !== 'undefined' ? window : this);
