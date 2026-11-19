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
  function choicesFor(ctx, resource, path, attr, values, sib) {
    const { E, G } = ctx, name = path[path.length - 1], desc = attr.description || '';
    if (G && /(^|_)country_code$/.test(name)) return { opts: G.countries.map(([c, n]) => ({ v: c, l: `${n} (${c})` })), strict: true, src: 'country' };
    const hasCountry = sib && sib.includes('country_code');
    const country = hasCountry ? values[[...path.slice(0, -1), 'country_code'].join('.')] : '';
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

  const isComputedOnly = a => a.computed && !a.optional && !a.required;
  const SKIP_TOP = new Set(['id']);

  // Flat list of fields in schema order. Single nested objects become groups of fields;
  // lists/sets/maps of objects stay as one JSON box.
  function buildFields(ctx, resource, block, values) {
    const out = [];
    function walkAttrs(attrs, blocks, path, groupLabel, ancestorsReq) {
      // A group's own fields first, then its sub-groups, so each heading appears once.
      const ent = Object.entries(attrs || {}), isSub = a => a.nested_type && a.nested_type.nesting_mode === 'single';
      for (const [k, a] of [...ent.filter(([, a]) => !isSub(a)), ...ent.filter(([, a]) => isSub(a))]) {
        if ((path.length === 0 && SKIP_TOP.has(k)) || isComputedOnly(a) || (a.deprecated && !a.required)) continue;
        const p = [...path, k], key = p.join('.'), req = !!a.required, label = humanize(k);
        const base = { k: key, path: p, label, group: groupLabel, req: req && ancestorsReq, reqInGroup: req, anc: ancestorsReq, help: a.description || '' };
        if (a.nested_type) {
          if (a.nested_type.nesting_mode === 'single') {
            walkAttrs(a.nested_type.attributes, null, p, groupLabel ? groupLabel + ' › ' + label : label, req && ancestorsReq);
          } else out.push({ ...base, type: 'json', ph: JSON.stringify(skeleton(a.nested_type.attributes, a.nested_type.nesting_mode), null, 2), def: req && ancestorsReq ? JSON.stringify(skeleton(a.nested_type.attributes, a.nested_type.nesting_mode, true), null, 2) : '', help: base.help + ' Enter as JSON.' });
          continue;
        }
        const lf = leaf(base, a, Object.keys(attrs || {}));
        // Provider quirk (cato 0.0.98): an unset description comes back as "" after apply, which
        // Terraform reports as "inconsistent result". Sending "" avoids it.
        if (path.length === 0 && k === 'description' && a.type === 'string' && a.optional && !a.computed) lf.emptyDefault = '';
        out.push(lf);
      }
      for (const [k, b] of Object.entries(blocks || {})) {
        const p = [...path, k], label = humanize(k), req = b.min_items > 0;
        if (b.nesting_mode === 'single') walkAttrs(b.block.attributes, b.block.block_types, p, groupLabel ? groupLabel + ' › ' + label : label, req && ancestorsReq);
        else out.push({ k: p.join('.'), path: p, label: label + ' (list)', group: groupLabel, req: req && ancestorsReq, reqInGroup: req, type: 'json', ph: JSON.stringify(skeleton(b.block.attributes, 'list'), null, 2), def: '', help: (b.block.description || '') + ' Enter as JSON.' });
      }
    }
    function leaf(base, a, sib) {
      const t = a.type;
      if (t === 'string') {
        let ch = choicesFor(ctx, resource, base.path, a, values, sib), note = '';
        if (ch && ch.none) { note = ch.none; ch = null; }
        if (note) return { ...base, type: 'text', entry: note, ph: '' };
        if (ch) {
          // The list replaces the value lists and schema links in the provider's description.
          const help = base.help.replace(/\s*\((?:https?:[^)]*|[A-Z0-9_]+(?:,\s*[A-Z0-9_.]+)+[^)]*)\)/g, '').replace(/,?\s*(?:example values?|possible values?)\s*:.*$/i, '').replace(/\(can be retrieved? from entityLookup\)/i, '').trim();
          const forced = ch.forceReq ? { req: base.anc, reqInGroup: true } : {};
          const entry = ch.needFirst ? `Pick ${ch.needFirst} first. This list then shows only the options that fit it.` : ch.src === 'port' && ch.conn ? `Showing the ports on the ${ch.conn.replace(/^SOCKET_/, '')}. Choose Other for a port not listed.` : ch.needCountry ? 'Pick the country first. This list then shows only that country.' : ch.loading ? 'Loading the list from Cato…' : ch.src === 'state' ? 'Cato needs a state for this country. Pick from the list.' : ch.src === 'timezone' && ch.country ? 'Showing only time zones in the country you picked.' : ch.strict ? 'Pick from the list.' : 'Pick from the list, or choose Other to type a value.';
          return { ...base, ...forced, help, type: 'choice', opts: ch.opts, strict: ch.strict, src: ch.src, country: ch.country, loading: !!ch.loading, needCountry: !!ch.needCountry, needFirst: ch.needFirst || '', entry };
        }
        return { ...base, ...entryHint(base.path[base.path.length - 1], a.description, 'string'), type: 'text', mono: /ip|cidr|subnet|range|mac/i.test(base.path[base.path.length - 1]) };
      }
      if (t === 'number') return { ...base, ...entryHint(base.path[base.path.length - 1], a.description, 'number'), type: 'number' };
      if (t === 'bool') return { ...base, type: 'bool' };
      if (Array.isArray(t) && (t[0] === 'list' || t[0] === 'set') && (t[1] === 'string' || t[1] === 'number')) return { ...base, type: 'lines', elem: t[1], entry: 'Enter one value per line.' };
      return { ...base, type: 'json', ph: JSON.stringify(placeholderFor(t), null, 2) };
    }
    walkAttrs(block.attributes, block.block_types, [], '', true);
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
  function assemble(fields, get) {
    const vals = {}, errs = {}, set = new Set();
    const put = (path, v) => { let o = vals; for (const s of path.slice(0, -1)) o = o[s] = o[s] || {}; o[path[path.length - 1]] = v; };
    for (const f of fields) {
      let v = get(f);
      if (v === undefined || v === null || String(v).trim() === '') { if (f.emptyDefault !== undefined) put(f.path, f.emptyDefault); continue; }
      if (typeof v === 'string' && v.startsWith('@link:')) { put(f.path, v); set.add(f.k); for (let i = 1; i < f.path.length; i++) set.add(f.path.slice(0, i).join('.')); continue; }
      if (f.type === 'number') { const n = Number(v); if (Number.isNaN(n)) { errs[f.k] = 'Must be a number'; continue; } v = n; }
      else if (f.type === 'bool') v = String(v) === 'true';
      else if (f.type === 'lines') { v = String(v).split(/\r?\n|,/).map(s => s.trim()).filter(Boolean); if (f.elem === 'number') v = v.map(Number); }
      else if (f.type === 'json') { try { v = JSON.parse(v); } catch (e) { errs[f.k] = 'Not valid JSON: ' + e.message; continue; } }
      else v = String(v).trim();
      put(f.path, v); set.add(f.k);
      for (let i = 1; i < f.path.length; i++) set.add(f.path.slice(0, i).join('.'));
    }
    for (const f of fields) {
      if (set.has(f.k) || errs[f.k]) continue;
      if (f.req) errs[f.k] = 'Required';
      else if (f.reqInGroup && f.path.length > 1 && set.has(f.path.slice(0, -1).join('.'))) errs[f.k] = `Required when ${f.group} is filled in`;
    }
    return { vals, errs };
  }

  const api = { buildFields, assemble, choicesFor, domainsFor, entryHint, humanize, portsFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CTFC_FIELDS = api;
})(typeof window !== 'undefined' ? window : globalThis);
