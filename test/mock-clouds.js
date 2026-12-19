// Stand-in for the AWS, Azure and Google Cloud APIs the credential test uses.
// Requests arrive as /<real host>/<path> (CTFC_CLOUD_OVERRIDE).
const http = require('http');
const crypto = require('crypto');

function start(port, opts = {}) {
  const calls = [], state = { azureTerms: false };
  const xml = (res, s, body) => { res.writeHead(s, { 'Content-Type': 'text/xml' }); res.end(body); };
  const json = (res, s, body) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', d => body += d); req.on('end', () => {
      const [, host, ...rest] = req.url.split('/'), p = '/' + rest.join('/');
      const form = Object.fromEntries(new URLSearchParams(body));
      calls.push({ host, path: p, method: req.method, form, headers: req.headers, body });
      const auth = String(req.headers.authorization || '');
      if (/amazonaws\.com$/.test(host)) {
        if (!/^AWS4-HMAC-SHA256 Credential=AKIA[A-Z0-9]+\/\d{8}\/[a-z0-9-]+\/[a-z0-9]+\/aws4_request, SignedHeaders=[a-z;-]+, Signature=[0-9a-f]{64}$/.test(auth)) return xml(res, 400, '<Response><Errors><Error><Code>IncompleteSignature</Code><Message>bad auth</Message></Error></Errors></Response>');
        if (/Credential=AKIABADBADBADBADBAD0/.test(auth)) return xml(res, 403, '<ErrorResponse><Error><Code>InvalidClientTokenId</Code><Message>The security token included in the request is invalid.</Message></Error></ErrorResponse>');
        if (host.startsWith('sts.')) return xml(res, 200, '<GetCallerIdentityResponse><GetCallerIdentityResult><Arn>arn:aws:iam::123456789012:user/cato-deployer</Arn><UserId>AIDA</UserId><Account>123456789012</Account></GetCallerIdentityResult></GetCallerIdentityResponse>');
        if (host.startsWith('servicequotas.')) return json(res, 200, { Quota: { Value: 5 } });
        if (host.startsWith('ec2.')) {
          if (form.Action === 'DescribeImages') return xml(res, 200, host.includes('eu-south-2') ? '<DescribeImagesResponse><imagesSet/></DescribeImagesResponse>' : '<DescribeImagesResponse><imagesSet><item><imageId>ami-0cato</imageId><name>VSOCKET_AWS_22</name></item></imagesSet></DescribeImagesResponse>');
          if (form.Action === 'DescribeKeyPairs') return xml(res, 200, '<DescribeKeyPairsResponse><keySet><item><keyName>CatoKeyPair</keyName></item></keySet></DescribeKeyPairsResponse>');
          if (form.Action === 'DescribeAddresses') return xml(res, 200, '<DescribeAddressesResponse><addressesSet>' + '<item><allocationId>eipalloc-1</allocationId></item>'.repeat(4) + '</addressesSet></DescribeAddressesResponse>');
          if (form.Action === 'DescribeAvailabilityZones') return xml(res, 200, '<DescribeAvailabilityZonesResponse><availabilityZoneInfo>' + ['a', 'b', 'c'].map(z => `<item><zoneName>${host.split('.')[1]}${z}</zoneName></item>`).join('') + '</availabilityZoneInfo></DescribeAvailabilityZonesResponse>');
          if (form.Action === 'RebootInstances') return xml(res, 200, '<RebootInstancesResponse><return>true</return></RebootInstancesResponse>');
        }
        return xml(res, 400, '<Response><Errors><Error><Code>Unknown</Code><Message>unknown action</Message></Error></Errors></Response>');
      }
      if (host === 'login.microsoftonline.com') {
        if (form.client_secret === 'wrong-secret-value') return json(res, 401, { error: 'invalid_client', error_description: 'AADSTS7000215: Invalid client secret provided.\r\nTrace ID: x' });
        return json(res, 200, { access_token: 'az-token', expires_in: 3599 });
      }
      if (host === 'management.azure.com') {
        if (auth !== 'Bearer az-token') return json(res, 401, { error: { message: 'no token' } });
        if (/agreements\/current/.test(p)) { if (req.method === 'PUT') { const b = JSON.parse(body); state.azureTerms = !!(b.properties && b.properties.accepted); } return json(res, 200, { id: 'terms', properties: { publisher: 'catonetworks', product: 'cato_socket', plan: 'public-cato-socket', accepted: state.azureTerms } }); }
        if (/Microsoft\.Authorization\/permissions/.test(p)) return json(res, 200, { value: [{ actions: ['*'], notActions: [] }] });
        if (/^\/subscriptions\/[^/]+$/.test(p.split('?')[0])) return json(res, 200, { displayName: 'Lab-Sub', state: 'Enabled' });
      }
      if (host === 'oauth2.googleapis.com') {
        const [h, c, sig] = String(form.assertion || '').split('.');
        const ok = opts.gcpPublicKey && crypto.createVerify('RSA-SHA256').update(h + '.' + c).verify(opts.gcpPublicKey, Buffer.from(sig.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
        return ok ? json(res, 200, { access_token: 'g-token' }) : json(res, 400, { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' });
      }
      if (host === 'compute.googleapis.com') {
        if (auth !== 'Bearer g-token') return json(res, 401, { error: { message: 'no token' } });
        if (/\/projects\/lab-off$/.test(p)) return json(res, 403, { error: { message: 'Compute Engine API has not been used in project lab-off before or it is disabled. Enable it.' } });
        return json(res, 200, { name: 'ok' });
      }
      json(res, 404, { error: 'not mocked: ' + host + p });
    });
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok({ calls, state, close: () => server.close() })));
}
module.exports = { start };
