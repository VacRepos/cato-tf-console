// Stand-in for the Cato GraphQL API used by the test suite.
const http = require('http');
const KEYS = { 'LABREADKEY-0000000000-abcd': { acct: '12345', perm: 'View' }, 'LABWRITEKEY-000000000-wxyz': { acct: '12345', perm: 'Edit' }, 'OTHERACCOUNTKEY-000000-zzzz': { acct: '99999', perm: 'View' } };
function start(port) {
  const calls = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      const body = JSON.parse(b || '{}'), key = KEYS[req.headers['x-api-key']];
      calls.push({ key: req.headers['x-api-key'], op: body.operationName, variables: body.variables, query: body.query });
      const send = (code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
      if (!key) return send(401, { errors: [{ message: 'Unauthorized: invalid API key' }] });
      if (/^\s*mutation/.test(body.query || '')) return send(400, { errors: [{ message: 'mutation not allowed in test' }] });
      if (body.operationName === 'ctfcKeyTest') {
        // Mirrors the real API: no account ID -> Code106, another account -> Code116.
        const id = (body.variables || {}).accountID;
        if (!id) return send(200, { errors: [{ message: 'permission denied', extensions: { code: 'Code106' } }], data: { accountSnapshot: null } });
        if (String(id) !== key.acct) return send(200, { errors: [{ message: 'Access denied: The API key does not have sufficient permissions for this operation.', extensions: { code: 'Code116' } }], data: { accountSnapshot: null } });
        return send(200, { data: { accountSnapshot: { id: key.acct } } });
      }
      if (body.operationName === 'entityLookup') {
        if ((body.variables || {}).accountID !== key.acct) return send(200, { errors: [{ message: 'permission denied for account ' + body.variables.accountID }], data: null });
        if (body.variables.type === 'countryState') {
          // Like the real API: every country's states, parent ignored, paged with limit/from.
          const all = [['US-IL', 'Illinois'], ['US-TX', 'Texas'], ['US-CA', 'California'], ['CA-ON', 'Ontario'], ['CA-QC', 'Quebec'], ['AU-NSW', 'New South Wales']].map(([id, name]) => ({ entity: { id, name, type: 'countryState' } }));
          const from = body.variables.from || 0, lim = body.variables.limit || 1000;
          return send(200, { data: { entityLookup: { items: all.slice(from, from + lim), total: all.length } } });
        }
        if (body.variables.type === 'networkInterface') {
          // A site's LAN interfaces: needs the site as parent; names repeat across sites.
          const site = body.variables.entityInput && body.variables.entityInput.id;
          if (!site) return send(200, { errors: [{ message: 'networkInterface lookup needs a site' }], data: null });
          const items = ['LAN 01', 'LAN 02'].map((n, i) => ({ entity: { id: site + '0' + (i + 1), name: n, type: 'networkInterface' } }));
          return send(200, { data: { entityLookup: { items, total: items.length } } });
        }
        const items = ['LAB-Core', 'LAB-Edge-01', 'LAB-Edge-02'].filter(n => !body.variables.search || n.includes(body.variables.search)).map((n, i) => ({ entity: { id: String(1000 + i), name: n, type: body.variables.type }, description: 'Lab site ' + i }));
        return send(200, { data: { entityLookup: { items, total: items.length } } });
      }
      return send(200, { data: { [body.operationName || 'x']: { ok: true } } });
    });
  });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ srv, calls })));
}
module.exports = { start, KEYS };
