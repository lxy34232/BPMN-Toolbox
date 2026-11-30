from pathlib import Path
from collections import Counter
import hashlib
import json
import re
import zipfile
import xml.etree.ElementTree as E
from PIL import Image, ImageDraw

HERE=Path(__file__).resolve().parent
OUT=HERE.parent
ROOT=HERE.parents[2]
d=json.loads((HERE/'schema.json').read_text(encoding='utf-8'))
old=json.loads((ROOT/'outputs/doors_v04_20261117/support/schema.json').read_text(encoding='utf-8'))
ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
with zipfile.ZipFile(OUT/(d['output_stem']+'.xlsx')) as z:
    assert z.testzip() is None
    workbook=E.fromstring(z.read('xl/workbook.xml'))
    names=[x.get('name') for x in workbook.findall('s:sheets/s:sheet',ns)]
    assert len(names)==19,names
    relns={'r':'http://schemas.openxmlformats.org/package/2006/relationships'}
    rels={x.get('Id'):x.get('Target') for x in E.fromstring(z.read('xl/_rels/workbook.xml.rels')).findall('r:Relationship',relns)}
    sheets={}
    for x in workbook.findall('s:sheets/s:sheet',ns):
        loc=rels[x.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')]
        sheets[x.get('name')]=loc.lstrip('/') if loc.startswith('/') else 'xl/'+loc
    strings=[]
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in E.fromstring(z.read('xl/sharedStrings.xml')).findall('s:si',ns):
            strings.append(''.join(x.text or '' for x in si.iter('{'+ns['s']+'}t')))
    def value(c):
        v=c.find('s:v',ns)
        if c.get('t')=='s':return strings[int(v.text)]
        if c.get('t')=='inlineStr':return ''.join(x.text or '' for x in c.findall('.//s:t',ns))
        return v.text if v is not None else ''
    def rows(sheet):
        rr=E.fromstring(z.read(sheets[sheet]))
        assert not any(c.get('t')=='e' for c in rr.findall('.//s:c',ns)),sheet
        assert not rr.findall('.//s:f',ns), 'This is a configuration design, not executable DOORS calculations'
        return [{re.sub(r'\d+$','',c.get('r')):value(c) for c in r.findall('s:c',ns)}
                for r in rr.findall('s:sheetData/s:row',ns) if int(r.get('r'))>=6]
    for m in d['modules']:
        name=next(n for n in names if n.startswith(m['id']+'_'))
        rr=rows(name)
        assert len(rr)==len(m['fields'])
        assert len({f['name'] for f in m['fields']})==len(m['fields'])
        for r,f in zip(rr,m['fields']):
            assert [r[c] for c in 'ABCDEFGH']==[f[k] for k in ['code','name','scope','type','applies','required','rule','source']]
            assert f['type'] not in {'系统内置','原生历史视图'}
        print(m['id'],len(rr),'custom fields checked')
    for name,key in [('旧字段去向','disposition'),('输入输出映射','mapping'),('链接规则','links'),('对象填写规则','contracts')]:
        rr=rows(name)
        expected=d[key]
        assert len(rr)==len(expected),(name,len(rr),len(expected))
        for row,ex in zip(rr,expected):
            actual=[row.get(chr(65+i),'') for i in range(len(ex))]
            assert actual==list(map(str,ex)),(name,actual,ex)
    for name in names:rows(name)

assert {(x[0],x[1]) for x in d['disposition']}=={(m['id'],f['code']) for m in old['modules'] for f in m['fields']}
assert all(x[3] and x[4] and x[5] for x in d['disposition'])
assert [x[:6] for x in d['mapping']]==[x[:6] for x in old['mapping']]
assert len(d['links'])==20
assert len({x[0] for x in d['links']})==20
alltext=json.dumps(d,ensure_ascii=False)
used=set(re.findall(r'LM\d{2}',alltext))
assert used<={x[0] for x in d['links']},used-{x[0] for x in d['links']}
for forbidden in ['导入核查结论','覆盖分析结论','大纲审查结论','正式发布文号','创建与修改历史','评估目标值','累计实际投入万元']:
    assert all(forbidden not in {f['name'] for f in m['fields']} for m in d['modules']),forbidden
assert {'人才类别','梯队层级','经费类别','资金来源','经费对象类别'}<={f['name'] for f in d['modules'][6]['fields']}
assert sum(len(m['fields']) for m in d['modules'])==d['counts']['fields']==192
assert hashlib.sha256((ROOT/d['sources'][0][1]).read_bytes()).hexdigest()==d['sources'][0][2]
assert sum(f['type'] not in {'系统内置','原生历史视图'} for m in old['modules'] for f in m['fields'])==546

for prefix in ['preview','detail']:
    images=sorted(HERE.glob(prefix+'_*.png'))
    assert len(images)==(19 if prefix=='preview' else 9)
    thumbs=[]
    for p in images:
        im=Image.open(p).convert('RGB')
        assert im.width>100 and im.height>50
        im=im.resize((1200,round(im.height*1200/im.width)))
        box=Image.new('RGB',(1200,im.height+28),'white')
        ImageDraw.Draw(box).text((4,4),p.stem.encode('ascii','replace').decode(),fill='black')
        box.paste(im,(0,28));thumbs.append(box)
    # Several bounded contact sheets retain legibility at normal image zoom.
    for page,offset in enumerate(range(0,len(thumbs),6),1):
        group=thumbs[offset:offset+6]
        heights=[max(t.height for t in group[i:i+2]) for i in range(0,len(group),2)]
        canvas=Image.new('RGB',(2420,sum(heights)+20*len(heights)),'#E0E4EA')
        y=0
        for i,h in enumerate(heights):
            for j,t in enumerate(group[i*2:i*2+2]):canvas.paste(t,(j*1210,y))
            y+=h+20
        canvas.save(HERE/f'{prefix}_contact_{page}.png')

report={'checks':'passed','worksheets':len(names),'custom_fields':d['counts']['fields'],
        'old_fields_accounted_for':len(d['disposition']),'io_rows_preserved':len(d['mapping']),
        'link_types':len(d['links']),'disposition_actions':dict(Counter(x[3] for x in d['disposition']))}
(HERE/'validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
