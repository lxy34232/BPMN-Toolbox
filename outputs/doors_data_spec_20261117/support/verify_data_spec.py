from pathlib import Path
from zipfile import ZipFile
import hashlib
import importlib.util
import json
import re
from lxml import etree as E

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
REFERENCE=ROOT/'CRRC技术文件模板.docx'
FINAL=HERE.parent/'DOORS系统科技发展规划数据管理规范.docx'
schema=json.loads((ROOT/'outputs/doors_v04_optimized_20261117/support/schema.json').read_text(encoding='utf-8'))
manifest=json.loads((HERE/'build_manifest.json').read_text(encoding='utf-8'))
sha=lambda b:hashlib.sha256(b).hexdigest()
assert sha(REFERENCE.read_bytes())==manifest['reference_sha256']
assert sha(FINAL.read_bytes())==manifest['final_sha256']
NS={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
P={'r':'http://schemas.openxmlformats.org/package/2006/relationships'}
with ZipFile(REFERENCE) as a,ZipFile(FINAL) as b:
    assert b.testzip() is None
    assert set(a.namelist())==set(b.namelist())
    changed=[n for n in a.namelist() if a.read(n)!=b.read(n)]
    assert set(changed)=={'word/document.xml','word/settings.xml','docProps/core.xml','word/_rels/document.xml.rels'},changed
    ar=E.fromstring(a.read('word/document.xml'));br=E.fromstring(b.read('word/document.xml'))
    assert len(br.findall('.//w:sectPr',NS))==1
    assert E.tostring(ar.find('.//w:sectPr',NS),method='c14n')==E.tostring(br.find('.//w:sectPr',NS),method='c14n')
    rel_a=E.fromstring(a.read('word/_rels/document.xml.rels'))
    rel_b=E.fromstring(b.read('word/_rels/document.xml.rels'))
    oldrels={n.get('Id'):dict(n.attrib) for n in rel_a}
    newrels={n.get('Id'):dict(n.attrib) for n in rel_b}
    assert all(newrels[k]==v for k,v in oldrels.items())
    added={k:v for k,v in newrels.items() if k not in oldrels}
    assert len(added)==4
    assert all(x['TargetMode']=='External' and x['Target'].startswith('https://www.ibm.com/docs/') for x in added.values())
    tables=br.findall('w:body/w:tbl',NS)
    assert len(tables)==2
    rows=lambda t:[[''.join(c.xpath('.//w:t/text()',namespaces=NS)) for c in r.findall('w:tc',NS)] for r in t.findall('w:tr',NS)]
    modules=rows(tables[0]);links=rows(tables[1])
    assert [r[0] for r in modules[1:]]==[m['id'] for m in schema['modules']]
    assert [r[1] for r in modules[1:]]==[m['name'] for m in schema['modules']]
    assert [r[:2] for r in links[1:]]==[x[:2] for x in schema['links']]
    for t in tables:
        assert t.find('w:tr/w:trPr/w:tblHeader',NS) is not None
        assert not t.findall('.//w:trHeight[@w:hRule="exact"]',NS)
        assert sum(int(n.get('{'+NS['w']+'}w')) for n in t.findall('w:tblGrid/w:gridCol',NS))==9350
    paras=br.findall('w:body/w:p',NS)
    text=lambda p:''.join(p.xpath('.//w:t/text()',namespaces=NS))
    fulltext='\n'.join(br.xpath('//w:t/text()',namespaces=NS))
    for x in ['中车研发数字化专家调研会议议程','李彦涌','2025年11月25日','@MODULE_TABLE','@LINK_TABLE','@REF_']:
        assert x not in fulltext,x
    assert sum(p.xpath('./w:pPr/w:pStyle/@w:val',namespaces=NS)==['10'] for p in paras)==14
    assert sum(p.xpath('./w:pPr/w:pStyle/@w:val',namespaces=NS)==['2'] for p in paras)==51
    assert not br.findall('.//w:ins',NS) and not br.findall('.//w:del',NS)
    assert not any(E.fromstring(b.read(n)).findall('.//w:fldChar',NS) for n in ['word/document.xml'])

spec=importlib.util.spec_from_file_location('builder',HERE/'build_data_spec.py')
builder=importlib.util.module_from_spec(spec);spec.loader.exec_module(builder)
audit=json.loads((HERE/'word_audit.json').read_text(encoding='utf-8-sig'))
actual=[(x['number'].replace(' ',''),x['text']) for x in audit['paragraphs'] if x['number']]
expected=[]
for i,(h,subs) in enumerate(builder.CHAPTERS,1):
    expected.append((str(i),h))
    expected.extend((f'{i}.{j}',sub[0]) for j,sub in enumerate(subs,1))
assert actual==expected
# Verify the complete authored prose survived Word pagination, including table text.
wordtext='\n'.join(x['text'] for x in audit['paragraphs'])
for h,subs in builder.CHAPTERS:
    for s,paras in subs:
        for p in paras:
            if not p.startswith('@'):assert p in wordtext,p
sample_pages=[1,next(x['page'] for x in audit['paragraphs'] if x['text']=='表1 模块配置及对象粒度'),
              next(x['page'] for x in audit['paragraphs'] if x['text']=='LM20')]
assert len(set(sample_pages))==3
(HERE/'sample_pages.json').write_text(json.dumps(sample_pages),encoding='utf-8')
report={'result':'passed','pages':audit['summary']['pages'],'chapters':14,'subsections':51,
        'modules':9,'link_types':20,'unchanged_package_parts':25-len(changed),
        'original_relationships_preserved':True,'IBM_reference_links':4,
        'all_authored_prose_present_in_Word':True,'native_numbering_verified':True,
        'reference_and_page_geometry_unchanged':True,'screenshot_sample_pages':sample_pages,
        'screenshot_policy':'Only 3 representative pages, per user request; not a full-page visual review'}
(HERE/'validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
