from pathlib import Path
import json
import zipfile
import xml.etree.ElementTree as E
from PIL import Image, ImageOps, ImageDraw

HERE=Path(__file__).resolve().parent
OUT=HERE.parent
d=json.loads((HERE/'schema.json').read_text(encoding='utf-8'))
ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
with zipfile.ZipFile(OUT/'DOORS模块完整字段模板_v0.4.xlsx') as z:
    bad=z.testzip()
    assert bad is None, bad
    root=E.fromstring(z.read('xl/workbook.xml'))
    sheet_names=[x.get('name') for x in root.findall('s:sheets/s:sheet',ns)]
    assert len(sheet_names)==14
    strings=[]
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in E.fromstring(z.read('xl/sharedStrings.xml')).findall('s:si',ns):
            strings.append(''.join(x.text or '' for x in si.iter('{'+ns['s']+'}t')))
    def value(c):
        v=c.find('s:v',ns)
        if c.get('t')=='s':return strings[int(v.text)]
        if c.get('t')=='inlineStr':return ''.join(x.text or '' for x in c.findall('.//s:t',ns))
        return v.text if v is not None else ''
    for n,m in enumerate(d['modules'],3):
        r=E.fromstring(z.read(f'xl/worksheets/sheet{n}.xml'))
        rows=r.findall('s:sheetData/s:row',ns)
        field_rows=[x for x in rows if int(x.get('r'))>=6]
        assert len(field_rows)==len(m['fields']),(m['id'],len(field_rows))
        for row,f in zip(field_rows,m['fields']):
            vals={c.get('r').rstrip('0123456789'):value(c) for c in row.findall('s:c',ns)}
            assert vals['A']==f['code']
            assert vals['B']==f['name']
            assert vals['G']==f['rule']
            assert vals['H']==f['source']
        print(m['id'],len(m['fields']),'fields verified')
    r=E.fromstring(z.read('xl/worksheets/sheet14.xml'))
    rows=[x for x in r.findall('s:sheetData/s:row',ns) if int(x.get('r'))>=6]
    assert len(rows)==345
    for row,expected in zip(rows,d['mapping']):
        values={c.get('r').rstrip('0123456789'):value(c) for c in row.findall('s:c',ns)}
        assert values['B']==expected[1]
        assert values['F']==expected[5]
        assert values['G']==expected[6]
    for name in z.namelist():
        if name.startswith('xl/worksheets/sheet') and name.endswith('.xml'):
            r=E.fromstring(z.read(name))
            assert not any(c.get('t')=='e' for c in r.findall('.//s:c',ns)),name
    print('345 input/output rows preserved; 14 worksheets; ZIP and error-cell checks passed')

for m in d['modules']:
    names={f['name'] for f in m['fields']}
    assert {'规划周期','对象类型','业务条目编号','证据定位','Object Text'} <= names
    codes=[f['code'] for f in m['fields']]
    assert len(set(codes))==len(codes)
assert len({tuple(x[:6]) for x in d['mapping']})==len(d['mapping'])
for prefix in ['preview','detail']:
    images=sorted(HERE.glob(prefix+'_*.png'))
    thumbs=[]
    for p in images:
        im=Image.open(p).convert('RGB')
        newwidth=1250
        im=im.resize((newwidth,round(im.height*newwidth/im.width)))
        canvas=Image.new('RGB',(newwidth,im.height+32),'white')
        ImageDraw.Draw(canvas).text((5,5),p.stem,fill='black')
        canvas.paste(im,(0,32))
        thumbs.append(canvas)
    rowheights=[max(t.height for t in thumbs[i:i+2]) for i in range(0,len(thumbs),2)]
    contact=Image.new('RGB',(2520,sum(rowheights)+20*len(rowheights)), '#E0E4EA')
    y=0
    for i,h in enumerate(rowheights):
        for j,im in enumerate(thumbs[i*2:i*2+2]):contact.paste(im,(j*1260,y))
        y+=h+20
    contact.save(HERE/(prefix+'_contact.png'))
print('Content checks and QA contact sheets completed')
