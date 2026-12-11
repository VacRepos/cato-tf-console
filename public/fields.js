// Turns the Cato provider schema into form fields: nested objects become grouped fields,
// and string fields get dropdown choices from the Cato API enums (catalog/enums.json)
// or the country/timezone list (catalog/geo.json). Used by the browser and by the tests.
(function (root) {
  'use strict';

  // Which Cato API area each Terraform resource belongs to, used to pick the right enum
  // when the same field name (e.g. "action") means different things in different policies.
  const RES_DOMAIN = {
    account: ['accountManagement'], admin: ['admin'], app_connector: ['ztnaAppConnector'],
    app_tenant_restriction: ['policy.appTenantRestriction'], application_control: ['policy.applicationControl'],
    bgp_peer: ['site', 'sites'], bulk_if: ['policy.internetFirewall'], bulk_lf: ['policy.socketLan'],
    bulk_tls: ['policy.tlsInspect'], bulk_wf: ['policy.wanFirewall'], bulk_wnw: ['policy.wanNetwork'],
    global_ip_ranges: ['container.ipAddressRange'], group: ['groups'], if: ['policy.internetFirewall'],
    ipsec_site: ['site', 'sites'], lan_interface: ['site', 'sites'], lf: ['policy.socketLan'], license: ['licensing'],
    network_range: ['site', 'sites'], private_access: ['policy.privateAccess'], private_app: ['privateApplication'],
    socket_lan: ['policy.socketLan'], socket_site: ['site', 'sites'], static_host: ['site', 'sites'],
    tls: ['policy.tlsInspect'], wan_interface: ['site', 'sites'], wf: ['policy.wanFirewall'], wnw: ['policy.wanNetwork']
  };
  // Field names too generic to match on name alone.
  const GENERIC = new Set(['name', 'id', 'value', 'type', 'description', 'status', 'category', 'ref', 'from', 'to', 'ip', 'subnet', 'address', 'email', 'key', 'mode', 'state']);

  const ACRO = { dhcp: 'DHCP', ip: 'IP', ips: 'IPs', vlan: 'VLAN', bgp: 'BGP', asn: 'ASN', mac: 'MAC', lan: 'LAN', wan: 'WAN', id: 'ID', ids: 'IDs', dns: 'DNS', tls: 'TLS', url: 'URL', cidr: 'CIDR', md5: 'MD5', mdns: 'mDNS', nat: 'NAT', bfd: 'BFD', psk: 'PSK', fqdn: 'FQDN', ztna: 'ZTNA', sku: 'SKU', vrrp: 'VRRP', lag: 'LAG', ipsec: 'IPsec', bw: 'Bandwidth' };
  const humanize = s => String(s).replace(/([a-z])([A-Z])/g, '$1_$2').split('_').filter(Boolean).map((w, i) => ACRO[w.toLowerCase()] || (i ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' ');
  const camel = s => s.replace(/_([a-z0-9])/g, (m, c) => c.toUpperCase());
  function domainsFor(resource) {
    const r = resource.replace(/^cato_/, '');
    const k = Object.keys(RES_DOMAIN).sort((a, b) => b.length - a.length).find(p => r === p || r.startsWith(p + '_'));
    return k ? RES_DOMAIN[k] : null;
  }

  function pickEnum(E, cands, doms) {
    if (!cands) return null;
    let types = Object.keys(cands);
    if (doms) {
      const inDom = types.filter(t => cands[t].some(d => doms.some(x => d === x || d.startsWith(x + '.'))));
      if (inDom.length) types = inDom;
    }
    if (types.length === 1) return types[0];
    const first = JSON.stringify(E.vals[types[0]]);
    return types.every(t => JSON.stringify(E.vals[t]) === first) ? types[0] : null;
  }

  // Socket ports per connection type. The Cato API lists every port ID (SocketInterfaceIDEnum);
  // this narrows it to the ports a model has, with the provider's documented default first.
  const PORTS = {
    SOCKET_X1500: { ports: ['LAN1', 'LAN2', 'WAN1', 'WAN2', 'USB1'], def: 'LAN1' },
    SOCKET_X1600: { ports: ['INT_1', 'INT_2', 'INT_3', 'INT_4', 'INT_5', 'INT_6', 'INT_7', 'INT_8'], def: 'INT_5' },
    SOCKET_X1600_LTE: { ports: ['INT_1', 'INT_2', 'INT_3', 'INT_4', 'INT_5', 'INT_6', 'INT_7', 'INT_8', 'LTE'], def: 'INT_5' },
    SOCKET_X1700: { ports: ['INT_1', 'INT_2', 'INT_3', 'INT_4', 'INT_5', 'INT_6', 'INT_7', 'INT_8', 'INT_9', 'INT_10', 'INT_11', 'INT_12'], def: 'INT_3' }
  };
  function portsFor(conn) {
    if (!conn) return null;
    if (PORTS[conn]) return PORTS[conn];
    if (/^SOCKET_(AWS|AZ|ESX|GCP|KVM)/.test(conn)) return { ports: ['LAN1', 'LAN2', 'WAN1', 'WAN2'], def: 'LAN1' };
    return null;
  }

  // Returns { opts: [{v, l}], strict, src } or null for a string field.
  function choicesFor(ctx, resource, path, attr, values, sib, key) {
    const sibKey = n => (key || path.join('.')).replace(/[^.]+$/, n);
    const { E, G } = ctx, name = path[path.length - 1], desc = attr.description || '';
    if (G && /(^|_)country_code$/.test(name)) return { opts: G.countries.map(([c, n]) => ({ v: c, l: `${n} (${c})` })), strict: true, src: 'country' };
    const hasCountry = sib && sib.includes('country_code');
    const country = hasCountry ? values[sibKey('country_code')] : '';
    if (G && (name === 'timezone' || /_timezone$/.test(name))) {
      if (hasCountry && !country) return { opts: [], strict: true, src: 'timezone', needCountry: true };
      const zs = country && G.zones[country] ? G.zones[country] : Object.values(G.zones).flat().sort();
      const notes = G.notes || {};
      return { opts: zs.map(z => ({ v: z, l: notes[z] ? `${z.replace(/_/g, ' ')} — ${notes[z]}` : z.replace(/_/g, ' ') })), strict: true, src: 'timezone', country: country || '' };
    }
    if (/(^|_)state_code$/.test(name)) {
      // States come live from Cato (entityLookup countryState under the chosen country).
      // Kept next to the country (in the required group) until we know whether Cato has states for it.
      if (hasCountry && !country) return { opts: [], strict: true, src: 'state', needCountry: true, forceReq: true };
      const L = country && ctx.lookup ? ctx.lookup('countryState', country) : null;
      if (!L || L.status === 'loading') return { opts: [], strict: true, src: 'state', loading: true, country, forceReq: true };
      if (L.status === 'ok' && L.items.length) return { opts: L.items, strict: true, src: 'state', country, forceReq: true };
      return L.status === 'err' ? { none: 'Could not load the states from Cato. Type the state code if this country needs one.' } : { none: 'Cato has no states for this country. Leave this empty.' };
    }
    if (name === 'interface_index' && E && E.vals.SocketInterfaceIDEnum) {
      const conn = values.connection_type || '';
      if (!conn && sib && path.length > 1) return { opts: [], strict: false, src: 'port', needFirst: 'the connection type' };
      const p = portsFor(conn), all = E.vals.SocketInterfaceIDEnum;
      const list = p ? p.ports.filter(x => all.includes(x)) : all;
      return { opts: list.map(v => ({ v, l: p && v === p.def ? `${v} (default for ${conn.replace(/^SOCKET_/, '')})` : v })), strict: false, src: 'port', conn };
    }
    if (!E) return null;
    const def = desc.match(/#definition-(\w+)/);
    if (def && E.vals[def[1]]) return { opts: E.vals[def[1]].map(v => ({ v, l: v })), strict: true, src: def[1] };
    const doms = domainsFor(resource), f = camel(name), parent = path.length > 1 ? camel(path[path.length - 2]) : 'input';
    let t = pickEnum(E, E.idx[f + '|' + parent], doms);
    if (!t && !GENERIC.has(name)) t = pickEnum(E, E.idx[f + '|*'], doms);
    if (t && E.vals[t] && E.vals[t].length) return { opts: E.vals[t].map(v => ({ v, l: v })), strict: false, src: t };
    const ex = desc.match(/(?:example values?|possible values?|one of)\s*:?\s*([A-Z][A-Z0-9_]+(?:\s*,\s*[A-Z][A-Z0-9_]+)+)/i);
    if (ex) return { opts: ex[1].split(/\s*,\s*/).map(v => ({ v, l: v })), strict: false, src: 'description' };
    return null;
  }

  // What to type into a free-entry box: placeholder, unit and a one-line instruction.
  function entryHint(name, desc, type) {
    const d = desc || '';
    if (/bandwidth|^bw$/.test(name)) return { unit: 'Mbps', ph: 'e.g. 100', entry: 'Enter the bandwidth in Mbps.' };
    if (/ip_range$/.test(name) || /\d+\.\d+\.\d+\.\d+-\d/.test(d)) return { ph: 'e.g. 192.168.1.10-192.168.1.20', entry: 'Enter a range of IP addresses: first-last.' };
    if (/(subnet|network_range|cidr)$/.test(name) || /CIDR/i.test(d)) return { ph: 'e.g. 10.10.0.0/24', entry: 'Enter a subnet in CIDR notation.' };
    if (/mac_address$/.test(name)) return { ph: 'e.g. 00:11:22:33:44:55', entry: 'Enter a MAC address.' };
    if (/(^|_)(ip|gateway)$/.test(name) || /_ip$/.test(name)) return { ph: 'e.g. 10.10.0.1', entry: /FQDN/.test(d) ? 'Enter an IPv4 address or FQDN.' : 'Enter an IPv4 address.' };
    if (/^vlan$/.test(name)) return { ph: '1-4094', entry: 'Enter a VLAN ID (1-4094).' };
    if (/asn$/.test(name)) return { ph: 'e.g. 65000', entry: 'Enter an AS number.' };
    if (/RFC3339/i.test(d) || /_date$|_at$|effective_from/.test(name)) return { ph: 'e.g. 2026-12-31T23:59:59Z', entry: 'Enter a date and time (RFC3339, UTC).' };
    if (type === 'number' && /millisecond/i.test(d)) return { unit: 'ms', ph: 'e.g. 300', entry: 'Enter a time in milliseconds.' };
    if (type === 'number' && /seconds?\b/i.test(d)) return { unit: 'seconds', ph: 'e.g. 60', entry: 'Enter a time in seconds.' };
    if (/email$/.test(name)) return { ph: 'name@example.com', entry: 'Enter an email address.' };
    if (/^native_network_(lan_interface|range)_id$/.test(name)) return { ph: 'Set by Cato', entry: 'Cato assigns this ID when the site is created, so leave it empty. It identifies the site’s native LAN interface or range, which you need later when adding more network ranges to that interface.' };
    if (/(^|_)id$/.test(name)) return { ph: 'e.g. 123456', entry: 'Enter the Cato ID. Find it in Read mode with Entity Lookup.' };
    if (/(^|_)name$/.test(name)) return { ph: '', entry: 'Enter a name.' };
    if (type === 'number') return { ph: '', entry: 'Enter a number.' };
    return { ph: '', entry: 'Enter a value.' };
  }

  // ID boxes that can be a live list from Cato (entityLookup), by field or parent name.
  const ENTITY_PARENT = { site: 'site', host: 'host', users: 'vpnUser', user: 'vpnUser', vpn_user: 'vpnUser', network_interface: 'networkInterface', site_network_subnet: 'siteRange', admin: 'admin', dhcp_relay_group: 'dhcpRelayGroup' };
  // A network range's interface is one of its site's LAN interfaces: listed per site.
  const ENTITY_IN_SITE = { cato_network_range: { interface_id: 'networkInterface' } };
  function entityFor(path, resource) {
    const n = path[path.length - 1], parent = path[path.length - 2];
    if (path.length === 1 && ENTITY_IN_SITE[resource] && ENTITY_IN_SITE[resource][n]) return ENTITY_IN_SITE[resource][n];
    if (n === 'site_id') return 'site';
    if (n === 'host_id') return 'host';
    if (n === 'id' && parent && ENTITY_PARENT[parent]) return ENTITY_PARENT[parent];
    return null;
  }
  const isComputedOnly = a => a.computed && !a.optional && !a.required;
  const SKIP_TOP = new Set(['id']);
  const MAX_DEPTH = 6;
  const isObjList = t => Array.isArray(t) && (t[0] === 'list' || t[0] === 'set') && Array.isArray(t[1]) && t[1][0] === 'object';
  const objAttrs = t => Object.fromEntries(Object.entries(t[1][1]).map(([n, ty]) => [n, { type: ty, optional: true }]));
  const singular = l => l.replace(/ \(list\)$/, '').replace(/ies$/, 'y').replace(/([^s])s$/, '$1');

  // Flat list of fields in schema order. Single nested objects become groups of fields; lists of
  // objects become "rows" fields (one sub-form per row, + Add / Remove). Field keys are flat
  // strings ("native_range.local_ip", "source.host[0].id"); `rel` is the path inside the
  // field's own object, used to rebuild the nested value.
  function buildFields(ctx, resource, block, values, opt) {
    const o = opt || {}, out = [], kpre = o.kpre ? o.kpre + '.' : '', baseP = o.base || [], depth = o.depth || 0;
    function walkAttrs(attrs, blocks, rel, groupLabel, ancestorsReq) {
      // A group's own fields first, then its sub-groups, so each heading appears once.
      const ent = Object.entries(attrs || {}), isSub = a => a.nested_type && a.nested_type.nesting_mode === 'single';
      for (const [k, a] of [...ent.filter(([, a]) => !isSub(a)), ...ent.filter(([, a]) => isSub(a))]) {
        if ((rel.length === 0 && depth === 0 && SKIP_TOP.has(k) && !o.keepId) || isComputedOnly(a) || (a.deprecated && !a.required)) continue;
        const r = [...rel, k], key = kpre + r.join('.'), req = !!a.required, label = a.x_label || humanize(k);
        const base = { k: key, rel: r, path: [...baseP, ...r], label, group: groupLabel, req: req && ancestorsReq, reqInGroup: req, anc: ancestorsReq, help: a.description || '' };
        // A default is shown prefilled only on top-level required fields; elsewhere it's filled in
        // when the rest of its group (or row) is filled, so an untouched group stays empty.
        if (a.x_def !== undefined) { base.fill = String(a.x_def); if (depth === 0 && req && ancestorsReq) base.def = String(a.x_def); }
        if (a.nested_type) {
          const m = a.nested_type.nesting_mode;
          if (m === 'single') walkAttrs(a.nested_type.attributes, a.nested_type.block_types, r, groupLabel ? groupLabel + ' › ' + label : label, req && ancestorsReq);
          else out.push(rows(base, { attributes: a.nested_type.attributes, block_types: a.nested_type.block_types }, a.min_items, m === 'map'));
          continue;
        }
        if (isObjList(a.type)) { out.push(rows(base, { attributes: objAttrs(a.type) }, 0)); continue; }
        const lf = leaf(base, a, Object.keys(attrs || {}));
        // Provider quirk (cato 0.0.98): an unset description comes back as "" after apply, which
        // Terraform reports as "inconsistent result". Sending "" avoids it.
        if (rel.length === 0 && depth === 0 && k === 'description' && a.type === 'string' && a.optional && !a.computed && !a.x_gql) lf.emptyDefault = '';
        out.push(lf);
      }
      for (const [k, b] of Object.entries(blocks || {})) {
        const r = [...rel, k], label = humanize(k), req = b.min_items > 0;
        if (b.nesting_mode === 'single') walkAttrs(b.block.attributes, b.block.block_types, r, groupLabel ? groupLabel + ' › ' + label : label, req && ancestorsReq);
        else out.push(rows({ k: kpre + r.join('.'), rel: r, path: [...baseP, ...r], label, group: groupLabel, req: req && ancestorsReq, reqInGroup: req, anc: ancestorsReq, help: b.block.description || '' }, b.block, b.min_items, b.nesting_mode === 'map'));
      }
    }
    // A list of objects: each row is its own small form, built on demand.
    // A map of objects is the same, with a Key box first in each row.
    function rows(base, elem, min, isMap) {
      if (depth >= MAX_DEPTH) return { ...base, type: 'json', ph: isMap ? '{}' : '[]', help: base.help + ' Enter as JSON.' };
      const stored = values[base.k + '#n'], count = stored !== undefined && stored !== '' ? Number(stored) || 0 : (base.req ? Math.max(1, min || 0) : 0);
      const f = { ...base, type: 'rows', count, item: singular(base.label), elem, map: !!isMap };
      f.rowFields = i => {
        const kp = `${base.k}[${i}]`, fl = buildFields(ctx, resource, elem, values, { kpre: kp, base: base.path, depth: depth + 1, keepId: true });
        return isMap ? [{ k: kp + '._key', rel: ['_key'], path: [...base.path, '_key'], label: 'Key', group: '', req: true, reqInGroup: true, anc: true, type: 'text', mono: true, ph: '', entry: 'The name this entry is filed under. Each row needs a different key.', help: '' }, ...fl] : fl;
      };
      return f;
    }
    function leaf(base, a, sib) {
      const t = a.type, name = base.path[base.path.length - 1];
      if (a.x_json) return { ...base, type: 'json', ph: a.x_ph || '', help: (base.help ? base.help + ' ' : '') + 'Enter as JSON.' };
      if (a.x_ref) {
        const L = ctx.lookup ? ctx.lookup('entity', a.x_ref) : null;
        const opts = L && L.status === 'ok' ? L.items : [];
        return { ...base, type: 'choice', src: 'ref', ref: a.x_ref, strict: false, opts, loading: !!(L && L.status === 'loading'), wrapRef: true,
          entry: L && L.status === 'err' ? `Couldn't load the list from Cato. Type the ${humanize(a.x_ref).toLowerCase()}'s ID or exact name.` : 'Pick from the list (live from Cato), or choose Other to type an ID or exact name.' };
      }
      if (a.x_enum && (t === 'string')) return { ...base, type: 'choice', opts: a.x_enum.map(v => ({ v, l: v })), strict: true, src: 'enum', entry: 'Pick from the list.' };
      if (a.x_enum && Array.isArray(t)) return { ...base, type: 'multi', opts: a.x_enum, entry: 'Tick all that apply.' };
      const ent = t === 'string' && !a.x_gql && ctx.lookup ? entityFor(base.path, resource) : null;
      if (ent) {
        // Listed per site? Needs the site first (its ID, as a name is resolved by then).
        const inSite = base.path.length === 1 && ENTITY_IN_SITE[resource] && ENTITY_IN_SITE[resource][name];
        const site = inSite ? String(values[(base.k || '').replace(/[^.]+$/, 'site_id')] || '') : '';
        if (inSite && (!/^\d+$/.test(site))) return { ...base, type: 'text', src: 'ref', ref: ent, refSite: true, opts: [], entry: site.startsWith('@link:') ? 'Filled in by the link when this runs, or leave empty and set Interface index instead.' : 'Pick the site first. This list then shows its LAN interfaces. Or leave empty and set Interface index instead.' };
        const L = inSite ? ctx.lookup('entity', ent, 'site', site) : ctx.lookup('entity', ent);
        if (L) return { ...base, type: 'choice', src: 'ref', ref: ent, refSite: !!inSite, strict: false, opts: L.status === 'ok' ? L.items : [], loading: L.status === 'loading', refErr: L.status === 'err',
          entry: L.status === 'err' ? 'Couldn’t load the list from Cato. Choose Other and type the ID.' : 'Pick from the list (live from Cato), or choose Other to type an ID.' };
      }
      if (t === 'string') {
        if (a.x_list) return { ...base, type: 'text', list: a.x_list, ph: a.x_ph || '', entry: a.x_entry || 'Enter a value.' };
        let ch = a.x_gql ? null : choicesFor(ctx, resource, base.path, a, values, sib, base.k), note = '';
        if (ch && ch.none) { note = ch.none; ch = null; }
        if (note) return { ...base, type: 'text', entry: note, ph: '' };
        if (ch) {
          // The list replaces the value lists and schema links in the provider's description.
          const help = base.help.replace(/\s*\((?:https?:[^)]*|[A-Z0-9_]+(?:,\s*[A-Z0-9_.]+)+[^)]*)\)/g, '').replace(/,?\s*(?:example values?|possible values?)\s*:.*$/i, '').replace(/\(can be retrieved? from entityLookup\)/i, '').trim();
          const forced = ch.forceReq ? { req: base.anc, reqInGroup: true } : {};
          const entry = ch.needFirst ? `Pick ${ch.needFirst} first. This list then shows only the options that fit it.` : ch.src === 'port' && ch.conn ? `Showing the ports on the ${ch.conn.replace(/^SOCKET_/, '')}. Choose Other for a port not listed.` : ch.needCountry ? 'Pick the country first. This list then shows only that country.' : ch.loading ? 'Loading the list from Cato…' : ch.src === 'state' ? 'Cato needs a state for this country. Pick from the list.' : ch.src === 'timezone' && ch.country ? 'Showing only time zones in the country you picked.' : ch.strict ? 'Pick from the list.' : 'Pick from the list, or choose Other to type a value.';
          return { ...base, ...forced, help, type: 'choice', opts: ch.opts, strict: ch.strict, src: ch.src, country: ch.country, loading: !!ch.loading, needCountry: !!ch.needCountry, needFirst: ch.needFirst || '', entry };
        }
        return { ...base, ...entryHint(name, a.description, 'string'), type: 'text', mono: /ip|cidr|subnet|range|mac/i.test(name) };
      }
      if (t === 'number') return { ...base, ...entryHint(name, a.description, 'number'), type: 'number' };
      if (t === 'bool') return { ...base, type: 'bool' };
      if (Array.isArray(t) && (t[0] === 'list' || t[0] === 'set') && (t[1] === 'string' || t[1] === 'number')) return { ...base, type: 'lines', elem: t[1], entry: 'Enter one value per line.' };
      if (Array.isArray(t) && t[0] === 'map' && (t[1] === 'string' || t[1] === 'number')) return { ...base, type: 'lines', map: true, entry: 'Enter one key=value per line.' };
      return { ...base, type: 'json', ph: JSON.stringify(placeholderFor(t), null, 2) };
    }
    walkAttrs(block.attributes, block.block_types, [], o.group || '', true);
    return depth === 0 && WHEN[resource] ? applyWhen(WHEN[resource], out, values, kpre) : out;
  }

  // Settings that depend on another setting's value, which the provider schema can't express.
  // need: required for that value. only: shown only for those values (hidden, and not sent, otherwise).
  const WHEN = {
    cato_network_range: { on: 'range_type', label: 'Range type',
      need: { Routed: ['gateway'], VLAN: ['vlan'] },
      only: { gateway: ['Routed'], internet_only: ['Routed'], vlan: ['VLAN'], 'dhcp_settings.': ['Native', 'VLAN'] },
      tips: { gateway: 'The next-hop router: an address inside the range of the LAN it sits on (usually the site’s native/transit range)' },
      // Cato needs to know which LAN interface the range is on: its ID, or its port.
      oneOf: [{ keys: ['interface_id', 'interface_index'], note: 'Set Interface ID or Interface index', msg: 'Say which LAN interface this range is on: Interface ID (or link it to the LAN interface) or Interface index (its port)' }] },
    // A LAN-type interface needs its own IP and subnet; Cato rejects it with them empty.
    cato_lan_interface: { on: 'dest_type', label: 'Destination type',
      need: Object.fromEntries(['LAN', 'VRRP_AND_LAN', 'LAN_LAG_MASTER', 'LAN_LAG_MASTER_AND_VRRP', 'LAN_AND_HA'].map(t => [t, ['local_ip', 'subnet']])),
      only: { lag_min_links: ['LAN_LAG_MASTER', 'LAN_LAG_MASTER_AND_VRRP'] } }
  };
  function applyWhen(w, fields, values, kpre) {
    const pre = kpre ? kpre + '.' : '', v = String(values[pre + w.on] ?? '').trim(), known = v && !v.startsWith('@link:');
    const onlyFor = k => { for (const [p, list] of Object.entries(w.only)) if (k === p || (p.endsWith('.') && k.startsWith(p))) return list; return null; };
    const needFor = k => Object.entries(w.need).filter(([, ks]) => ks.includes(k)).map(([val]) => val);
    const out = [];
    for (const f of fields) {
      const rel = f.rel ? f.rel.join('.') : f.k.slice(pre.length), only = onlyFor(rel), need = needFor(rel);
      if (known && only && !only.includes(v)) continue;                       // not used for this type
      const tip = (w.tips || {})[rel];
      if (known && need.includes(v)) { out.push({ ...f, req: true, reqInGroup: true, whenNote: `Required for ${v} ranges${tip ? '. ' + tip : ''}` }); continue; }
      if (!known && (need.length || only)) { out.push({ ...f, whenNote: (need.length ? `Required when ${w.label} is ${need.length > 3 ? 'a LAN type' : need.join(' or ')}` : `Only used when ${w.label} is ${only.join(' or ')}`) + (tip ? '. ' + tip : '') }); continue; }
      out.push(f);
    }
    for (const g of w.oneOf || []) for (const f of out) { const rel = f.rel ? f.rel.join('.') : f.k.slice(pre.length); if (g.keys.includes(rel)) { f.oneOf = { keys: g.keys, msg: g.msg }; f.whenNote = f.whenNote || g.note; } }
    return out;
  }

  function placeholderFor(t) {
    if (t === 'string') return ''; if (t === 'number') return 0; if (t === 'bool') return false;
    if (Array.isArray(t)) { if (t[0] === 'list' || t[0] === 'set') return [placeholderFor(t[1])].filter(x => x !== '' && x !== 0 && x !== false); if (t[0] === 'map') return {}; if (t[0] === 'object') { const o = {}; for (const [k, v] of Object.entries(t[1])) o[k] = placeholderFor(v); return o; } }
    return null;
  }
  function skeleton(attrs, mode, requiredOnly) {
    const obj = {};
    for (const [k, a] of Object.entries(attrs || {})) { if (isComputedOnly(a) || (requiredOnly && !a.required)) continue; obj[k] = a.nested_type ? skeleton(a.nested_type.attributes, a.nested_type.nesting_mode, requiredOnly) : placeholderFor(a.type); }
    return mode === 'list' || mode === 'set' ? [obj] : mode === 'map' ? { key: obj } : obj;
  }

  // Build the nested values object from the flat form values; report missing/invalid fields.
  function assemble(fields, get, inRow) {
    const vals = {}, errs = {}, set = new Set();
    const relOf = f => f.rel || f.path;
    const put = (path, v) => { let o = vals; for (const s of path.slice(0, -1)) o = o[s] = o[s] || {}; o[path[path.length - 1]] = v; };
    const mark = p => { for (let i = 1; i <= p.length; i++) set.add(p.slice(0, i).join('.')); };
    for (const f of fields) {
      const p = relOf(f);
      if (f.type === 'rows') {
        const arr = [], raw = get(f);
        if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
          // A CSV cell holds the whole list as JSON.
          let v; try { v = JSON.parse(raw); } catch (e) { errs[f.k] = 'Not valid JSON: ' + e.message; continue; }
          if (f.map ? (!v || typeof v !== 'object' || Array.isArray(v)) : !Array.isArray(v)) { errs[f.k] = f.map ? 'Must be a JSON object: { … }' : 'Must be a JSON list: [ … ]'; continue; }
          put(p, v); mark(p); continue;
        }
        for (let i = 0; i < f.count; i++) {
          const sub = assemble(f.rowFields(i), get, true);
          if (!Object.keys(sub.vals).length) continue;          // an untouched row is ignored
          Object.assign(errs, sub.errs); arr.push(sub.vals);
        }
        if (arr.length && f.map) {
          const obj = {};
          arr.forEach((r, i) => { const key = r._key; delete r._key; if (key === undefined) return; if (key in obj) errs[`${f.k}[${i}]._key`] = 'This key is used twice'; obj[key] = r; });
          put(p, obj); mark(p);
        } else if (arr.length) { put(p, arr); mark(p); }
        continue;
      }
      let v = get(f);
      if (v === undefined || v === null || String(v).trim() === '') { if (f.emptyDefault !== undefined) put(p, f.emptyDefault); continue; }
      if (typeof v === 'string' && v.startsWith('@link:')) { put(p, v); mark(p); continue; }
      if (f.type === 'number') { const n = Number(v); if (Number.isNaN(n)) { errs[f.k] = 'Must be a number'; continue; } v = n; }
      else if (f.type === 'bool') v = String(v) === 'true';
      else if (f.type === 'lines' && f.map) { const m = {}; for (const line of String(v).split(/\r?\n/)) { const i = line.indexOf('='); if (i > 0) m[line.slice(0, i).trim()] = line.slice(i + 1).trim(); } v = m; }
      else if (f.type === 'lines' || f.type === 'multi') { v = String(v).split(/\r?\n|,/).map(s => s.trim()).filter(Boolean); if (f.elem === 'number') v = v.map(Number); if (f.type === 'multi') { const bad = v.filter(x => !f.opts.includes(x)); if (bad.length) { errs[f.k] = `Not a valid value: ${bad.join(', ')}`; continue; } } }
      else if (f.type === 'json') { try { v = JSON.parse(v); } catch (e) { errs[f.k] = 'Not valid JSON: ' + e.message; continue; } }
      else v = String(v).trim();
      if (f.wrapRef) { const m = /\(([^()]+)\)\s*$/.exec(v); if (m && (f.opts || []).some(o => o.v === m[1])) v = m[1]; v = { by: /^\d+$/.test(v) || (f.opts || []).some(o => o.v === v) ? 'ID' : 'NAME', input: v }; }
      put(p, v); mark(p);
    }
    const anySet = set.size > 0, doneOne = new Set();
    for (const f of fields) {
      if (!f.oneOf || doneOne.has(f.oneOf.msg)) continue;
      doneOne.add(f.oneOf.msg);
      if (!f.oneOf.keys.some(k => set.has(k))) errs[f.k] = f.oneOf.msg;
    }
    for (const f of fields) {
      const p = relOf(f);
      if (set.has(p.join('.')) || errs[f.k]) continue;
      const parentSet = p.length > 1 ? set.has(p.slice(0, -1).join('.')) : inRow && anySet;
      if (f.fill !== undefined && parentSet) { put(p, f.fill); continue; }
      if (f.req) errs[f.k] = f.type === 'rows' ? `Add at least one ${f.item.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())}` : 'Required';
      else if (f.reqInGroup && p.length > 1 && set.has(p.slice(0, -1).join('.'))) errs[f.k] = `Required when ${f.group} is filled in`;
    }
    return { vals, errs };
  }

  // Read queries: turns a query's GraphQL arguments into the same block format as a Terraform
  // resource, so read and write forms share one form engine. Input objects become groups,
  // lists of input objects become rows, enums dropdowns, "XRefInput" references a picker.
  const REF_LOOKUP = { SiteRefInput: 'site', CountryRefInput: 'country', UserRefInput: 'vpnUser', NetworkConfigDhcpRelayGroupRefInput: 'dhcpRelayGroup' };
  function readBlock(op, I, skipArg) {
    const conv = (f, name, stack) => {
      const a = { description: f.d || '', x_gql: true, x_label: humanize(name) };
      if (f.r) a.required = true; else a.optional = true;
      if (f.def !== undefined && f.k === 'ENUM') a.x_def = String(f.def).replace(/^"|"$/g, '');
      if (stack.length && /RefInput$/.test(stack[stack.length - 1])) { if (name === 'by') a.x_label = 'Find by'; if (name === 'input') a.x_label = 'ID or name'; }
      if (f.k === 'ENUM') { a.type = f.l ? ['list', 'string'] : 'string'; a.x_enum = (I.enums[f.t] || f.e || []); return a; }
      if (f.k === 'INPUT_OBJECT') {
        const T = I.types[f.t];
        if (!T || stack.includes(f.t) || stack.length > 5) return { ...a, type: 'string', x_json: true, x_ph: f.l ? '[]' : '{}' };
        if (!f.l && REF_LOOKUP[f.t] && T.by && T.input) return { ...a, type: 'string', x_ref: REF_LOOKUP[f.t] };
        const attrs = {}; for (const [n, sf] of Object.entries(T)) attrs[n] = conv(sf, n, [...stack, f.t]);
        return { ...a, nested_type: { nesting_mode: f.l ? 'list' : 'single', attributes: attrs } };
      }
      const num = /^(Int|Float|Long)/.test(f.t), bool = f.t === 'Boolean';
      if (f.l) return { ...a, type: ['list', num ? 'number' : 'string'] };
      a.type = num ? 'number' : bool ? 'bool' : 'string';
      if (f.t === 'TimeFrame' || /timeFrame/i.test(name)) Object.assign(a, { x_list: 'tf-list', x_ph: 'last.P1D', x_entry: 'Pick a time frame, or type one: last.PT1H, last.P1D, last.P7D, or utc.2026-11-01/{00:00:00--23:59:59}.' });
      return a;
    };
    const attrs = {};
    for (const arg of op.a) {
      if (skipArg && skipArg(arg.n)) continue;
      attrs[arg.n] = conv({ t: arg.t, k: arg.k, l: arg.l, r: arg.r, d: arg.d, e: arg.e }, arg.n, []);
    }
    return { attributes: attrs };
  }

  const api = { buildFields, assemble, choicesFor, domainsFor, entryHint, humanize, portsFor, readBlock, PORTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CTFC_FIELDS = api;
})(typeof window !== 'undefined' ? window : globalThis);
