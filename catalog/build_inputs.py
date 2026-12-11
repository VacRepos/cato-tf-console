# Builds catalog/inputs.json: every GraphQL input object and enum used by read queries, so read
# forms can show real fields instead of JSON. Source: catocli 3.3.0 models (unpacked wheel).
#   python3 catalog/build_inputs.py <catocli>/models catalog/inputs.json
import json, glob, sys
types, enums = {}, {}
def unwrap(t):
    kinds = t.get('kind') or []
    if isinstance(kinds, str): kinds = [kinds]
    return {'l': 'LIST' in kinds, 'r': bool(kinds) and kinds[0] == 'NON_NULL', 'k': [k for k in kinds if k not in ('NON_NULL', 'LIST')][-1] if kinds else t.get('kind'), 'n': t.get('name')}
def visit(tdef):
    d = tdef.get('definition') if isinstance(tdef, dict) else None
    if not d: return
    name, kind = d.get('name'), d.get('kind')
    if kind == 'ENUM' and d.get('enumValues'):
        enums[name] = [e['name'] for e in d['enumValues'] if not e.get('isDeprecated')]
    if kind == 'INPUT_OBJECT' and d.get('inputFields'):
        if name in types: return
        fs = {}
        types[name] = fs
        for fname, f in d['inputFields'].items():
            u = unwrap(f.get('type') or {})
            entry = {'t': u['n'], 'k': u['k'], 'l': u['l'], 'r': bool(f.get('required')) or u['r']}
            if f.get('description'): entry['d'] = f['description'][:300]
            if f.get('defaultValue') is not None: entry['def'] = f['defaultValue']
            fs[f.get('name', fname)] = entry
            visit(f.get('type') or {})
def walk(o):
    if isinstance(o, dict):
        if 'type' in o and isinstance(o['type'], dict) and 'definition' in o['type']: visit(o['type'])
        for v in o.values(): walk(v)
    elif isinstance(o, list):
        for x in o: walk(x)
for f in sorted(glob.glob(sys.argv[1] + '/query.*.json')): walk(json.load(open(f)).get('operationArgs'))
json.dump({'source': 'catocli 3.3.0 models', 'types': types, 'enums': enums}, open(sys.argv[2], 'w'), separators=(',', ':'))
print(len(types), 'input types,', len(enums), 'enums')
