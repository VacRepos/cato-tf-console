import json,glob,collections,sys
vals={}; idx=collections.defaultdict(lambda: collections.defaultdict(set))
def walk(o,stack,dom):
    if isinstance(o,dict):
        n=o.get('name'); st=stack+[n] if isinstance(n,str) else stack
        ev=o.get('enumValues')
        if ev and isinstance(n,str):
            vals[n]=[e['name'] for e in ev if not e.get('isDeprecated')]
            low=[]
            for s in st:
                if s and s[0].islower() and (not low or low[-1]!=s): low.append(s)
            if low:
                f=low[-1]; p=low[-2] if len(low)>1 else ''
                idx[f+'|'+p][n].add(dom); idx[f+'|*'][n].add(dom)
        for k,v in o.items():
            if k!='enumValues': walk(v,st,dom)
    elif isinstance(o,list):
        for x in o: walk(x,stack,dom)
for f in sorted(glob.glob(sys.argv[1]+'/mutation.*.json')):
    parts=f.split('/')[-1][:-5].split('.')[1:-1]
    walk(json.load(open(f)),[],'.'.join(parts))
out={'source':'catocli 3.3.0 models (mutations)','vals':vals,
     'idx':{k:{t:sorted(d) for t,d in v.items()} for k,v in sorted(idx.items())}}
json.dump(out,open(sys.argv[2],'w'),separators=(',',':'))
print(len(vals),'enums',len(out['idx']),'keys')
