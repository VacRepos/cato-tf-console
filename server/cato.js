'use strict';
const uerr = m => Object.assign(new Error(m), { status: 400 });
// Cato GraphQL API client. Only operations from the read catalog (all queries) can be sent from here.
const fs = require('fs');
const path = require('path');

const REGIONS = {
  Global: 'https://api.catonetworks.com/api/v1/graphql2',
  US1: 'https://api.us1.catonetworks.com/api/v1/graphql2'
};
const CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'catalog', 'read.json'), 'utf8'));
const OPS = new Map(CATALOG.ops.map(o => [o.p, o]));

// CTFC_API_OVERRIDE is for local testing only.
function endpointFor(account) { return process.env.CTFC_API_OVERRIDE || account.baseUrl || REGIONS[account.region] || REGIONS.Global; }

async function gql(url, apiKey, query, variables, operationName) {
  const t0 = Date.now();
  let res, text;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-api-key': apiKey, 'User-Agent': 'cato-tf-console/0.1' },
      body: JSON.stringify({ query, variables, operationName }),
      signal: AbortSignal.timeout(90000)
    });
    text = await res.text();
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - t0, errors: [{ message: `Could not reach ${url}: ${e.cause && e.cause.code || e.message}` }] };
  }
  let body;
  try { body = JSON.parse(text); } catch (e) { return { ok: false, status: res.status, ms: Date.now() - t0, errors: [{ message: `HTTP ${res.status}: ${text.slice(0, 400)}` }] }; }
  const errors = body.errors || (res.ok ? null : [{ message: `HTTP ${res.status}` }]);
  return { ok: res.ok && !body.errors, status: res.status, ms: Date.now() - t0, data: body.data ?? null, errors };
}

// Build the variables for a catalog query: the account the user picked always wins.
function prepare(opPath, variables, account) {
  const op = OPS.get(opPath);
  if (!op || !op.p.startsWith('query.') || !/^\s*query\b/.test(op.q)) throw uerr('Only read queries from the catalog can be run here.');
  const vars = { ...(variables || {}) };
  for (const a of op.a) {
    if (/^account(ID|Id)$/.test(a.n)) vars[a.n] = account.id;
    else if (/^account(IDs|Ids)$/.test(a.n)) vars[a.n] = [account.id];
  }
  const name = (op.q.match(/^\s*query\s+(\w+)/) || [])[1];
  return { op, query: op.q, variables: vars, operationName: name };
}

async function runQuery(opPath, variables, account, apiKey) {
  const p = prepare(opPath, variables, account);
  const r = await gql(endpointFor(account), apiKey, p.query, p.variables, p.operationName);
  return { ...r, sent: { url: endpointFor(account), operationName: p.operationName, variables: p.variables } };
}

// Key test: accountSnapshot with no account ID returns the account the key belongs to.
async function testKey(account, apiKey, parentId) {
  // Cato needs the account ID: without it the API answers "permission denied" (Code106) even for a good key.
  const r = await gql(endpointFor(account), apiKey, 'query ctfcKeyTest($accountID: ID) { accountSnapshot(accountID: $accountID) { id } }', { accountID: String(account.id) }, 'ctfcKeyTest');
  const got = r.data && r.data.accountSnapshot && String(r.data.accountSnapshot.id);
  if (r.ok && got === String(account.id)) {
    return { ok: true, ms: r.ms, message: parentId
      ? `Connected in ${r.ms} ms. Cato confirmed this key can read account ${got} (directly or through its reseller).`
      : `Connected in ${r.ms} ms. Cato confirmed this key can read account ${got}, which matches.` };
  }
  if (r.status === 0) return { ok: false, ms: r.ms, message: (r.errors || []).map(e => e.message).join('; ') };
  const cato = (r.errors || []).map(e => e.message).join('; ') || (got ? `It answered for account ${got} instead.` : 'No details were returned.');
  return { ok: false, ms: r.ms, message: `Cato refused this key for account ${account.id}: ${cato} Check three things: the account ID is right, the key was made in this account${parentId ? ' or its reseller' : ''}, and your public IP is on the key's allowlist.` };
}

module.exports = { REGIONS, CATALOG, endpointFor, runQuery, testKey, prepare };
