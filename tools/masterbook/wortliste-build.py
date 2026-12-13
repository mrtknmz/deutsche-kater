"""Build the source-bound lexical pool from the audited intake, without examples."""
import collections
import fitz
import hashlib
import json
import pathlib
import re

ROOT=pathlib.Path(__file__).resolve().parents[2]
ART=ROOT/'artifacts/r19/P28/sources'

def main():
    rows=json.loads((ART/'lexical-candidates.json').read_text())
    sources=json.loads((ART/'source-index.json').read_text())
    docs={x['id']:fitz.open(ROOT/x['path']) for x in sources}
    whole={k:re.sub(r'\s+',' ',re.sub(r'-\s+(?=[a-zäöüß])','',' '.join(z.get_text() for z in d))) for k,d in docs.items()}
    bank={};dropped=[]
    for row in rows:
        lemma=row['lemma']
        if lemma=='herzlich heute' or not re.search(r'(?<!\w)'+re.escape(lemma).replace(r'\ ',r'\s+')+r'(?!\w)',whole[row['source']]):
            dropped.append(row);continue
        if lemma.startswith('sich '):
            row['lemma']=lemma[5:];row['reflexive']=True;row['kind']='verb'
        key=(row['article'],row['lemma'])
        ref={'source':row['source'],'page':row['page'],'heading':row['sourceHeading']}
        if key in bank:
            record=bank[key];record['refs'].append(ref)
            if row['kind']=='verb':record['kind']='verb'
            record['reflexive']|=row['reflexive']
        else:
            bank[key]={k:v for k,v in row.items() if k not in ['source','page','sourceHeading']}
            bank[key]['refs']=[ref]
    b2miss=[];b2lower=[]
    for ln in (ROOT/'tools/masterbook/wortliste-b2-selection.tsv').read_text().splitlines():
        if not ln or ln.startswith('#'):continue
        lemma,kind,article,surface=ln.split('|');surf=surface or lemma;found=None
        for source in ['b2-adult','b2-youth']:
            for ix in list(range(7,16))+list(range(37,41)):
                text=re.sub(r'\s+',' ',docs[source][ix].get_text())
                m=re.search(r'(?<!\w)'+re.escape(surf)+r'(?!\w)',text)
                if m:found={'source':source,'page':ix+1,'surface':m[0]};break
            if found:break
        if not found:b2miss.append(ln);continue
        lemma=lemma.removeprefix('sich ');key=(article or None,lemma)
        if key in bank:b2lower.append(ln);continue
        bank[key]={'lemma':lemma,'kind':kind,'article':article or None,'reflexive':ln.startswith('sich '),'level':'B2','refs':[found]}
    nonverbs=set('bisschen daneben draußen geboren geschlossen gestern gestorben hinten verboten willkommen zufrieden zusammen drinnen drüben gern modern offen trocken verschieden vorgestern wegen übermorgen betrunken dagegen eben einverstanden einzeln entschlossen erwachsen geschieden mitten selten sondern unentschieden morgen oben unten außen innen neben zwischen gegen inzwischen den denn meinetwegen seinetwegen deswegen außerdem wen wessen dessen'.split())|{'ein bisschen','im Freien'}
    noun_articles={'Achtung':'die','Satz':'der','Abgase':'die','Früchte':'die','Golf':'das','Ratschlag':'der','S-Bahn':'die','Verzeihung':'die','Volleyball':'der'}
    for rec in bank.values():
        lemma=rec['lemma']
        if lemma=='Kursleiter' and rec['article']=='die':
            rec['lemma']='Kursleiterin';lemma='Kursleiterin'
            for ref in rec['refs']:ref['surface']='Kursleiterin'
        if not rec['article'] and lemma in noun_articles:
            rec['article']=noun_articles[lemma];rec['kind']='noun'
        if lemma in {'Sie','Prost'}:rec['kind']='other'
        if rec['kind']=='other' and lemma.endswith(('en','ern','eln')) and lemma not in nonverbs:
            rec['kind']='verb'
        if lemma in nonverbs:rec['kind']='other'
        if lemma in {'an sein','auf sein','aus sein','weg sein','weh tun','zu sein'}:rec['kind']='verb'
        rec['id']='g-'+hashlib.sha256(json.dumps([lemma,rec['article']],ensure_ascii=False).encode()).hexdigest()[:20]
    # Merge corrected article variants; preserve homographs of different gender.
    merged={}
    for rec in bank.values():
        if rec['id'] in merged:
            prev=merged[rec['id']];prev['refs']+=rec['refs'];prev['reflexive']|=rec['reflexive']
        else:merged[rec['id']]=rec
    entries=sorted(merged.values(),key=lambda r:(['A1','A2','B1','B2'].index(r['level']),r['lemma']))
    body={'version':'goethe-v1','sources':[{k:v for k,v in s.items() if k!='path'} for s in sources],'entries':entries}
    body['hash']=hashlib.sha256(json.dumps(body,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    out=ROOT/'content/wortliste';out.mkdir(parents=True,exist_ok=True)
    (out/'bank.json').write_text(json.dumps(body,ensure_ascii=False,separators=(',',':')))
    audit={'counts':dict(collections.Counter(r['level'] for r in entries)),'kinds':dict(collections.Counter(r['kind'] for r in entries)),'unmatchedHeadings':dropped,'b2Unattested':b2miss,'b2AlreadyLower':b2lower,'rawExclusions':len(json.loads((ART/'lexical-exclusions.json').read_text()))}
    (ART/'intake-audit.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2))
    print(json.dumps({'bank':len(entries),**{k:audit[k] for k in ['counts','kinds']}},ensure_ascii=False))

if __name__=='__main__':main()
