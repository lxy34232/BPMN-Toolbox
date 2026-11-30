from pathlib import Path
from zipfile import ZipFile
import ast
import hashlib
import json
from lxml import etree as E

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
FINAL=HERE.parent/'科技发展规划实施评估报告_模板.docx'
REFERENCE=ROOT/'CRRC技术文件模板.docx'
manifest=json.loads((HERE/'build_manifest.json').read_text(encoding='utf-8'))
sha=lambda b:hashlib.sha256(b).hexdigest()
assert sha(REFERENCE.read_bytes())==manifest['reference_sha256']
assert sha((ROOT/'端到端流程/BPMN/从科技需求到科技指南发布v0.4.bpmn').read_bytes())==manifest['source_sha256']
assert sha(FINAL.read_bytes())==manifest['final_sha256']
tree=ast.parse((HERE/'build_evaluation_report.py').read_text(encoding='utf-8'))
chapters=next(ast.literal_eval(n.value) for n in tree.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='CHAPTERS' for t in n.targets))
ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
with ZipFile(REFERENCE) as a,ZipFile(FINAL) as b:
    assert b.testzip() is None
    assert set(a.namelist())==set(b.namelist())
    changed=[n for n in a.namelist() if a.read(n)!=b.read(n)]
    assert set(changed)=={'word/document.xml','word/settings.xml','docProps/core.xml'}
    ar=E.fromstring(a.read('word/document.xml'));br=E.fromstring(b.read('word/document.xml'))
    assert len(br.findall('.//w:sectPr',ns))==1
    assert E.tostring(ar.find('.//w:sectPr',ns),method='c14n')==E.tostring(br.find('.//w:sectPr',ns),method='c14n')
    paragraphs=br.findall('w:body/w:p',ns)
    text=lambda p:''.join(p.xpath('.//w:t/text()',namespaces=ns))
    expected=[manifest['title']]
    for h,subs in chapters:
        expected.append(h)
        for sub,desc in subs:expected.extend([sub,desc])
    assert list(map(text,paragraphs))==expected
    assert len(paragraphs)==75 and not br.findall('.//w:tbl',ns)
    assert not br.findall('.//w:ins',ns) and not br.findall('.//w:del',ns)
    types=[p.xpath('./w:pPr/w:pStyle/@w:val',namespaces=ns) for p in paragraphs]
    assert types.count(['10'])==10 and types.count(['2'])==32 and types.count(['af7'])==1
    full='\n'.join(expected)
    for stale in ['中车研发数字化专家调研会议议程','李彦涌','2025年11月25日','国家重点试验室办公大楼']:
        assert stale not in full
    groups={'规划任务完成':'规划任务完成情况','项目立项完成':'科研项目立项与完成情况',
            '工程化应用':'科技成果工程化应用情况','平台模块复用':'平台化模块化成果运用情况',
            '人才梯队':'科技人才梯队建设情况','重大成果':'重大科技成果情况',
            '科研经费':'科研经费投入与执行情况','质量攻关':'质量攻关问题与改善情况'}
    subheads={sub for _,subs in chapters for sub,_ in subs}
    assert all(s in subheads for s in groups.values())
    for required in ['年度','中期','总结','科技发展规划正式基线','科研项目指南正式基线','数据截至日','TechArchi','DOORS','审定意见','规划修编需求','评估基线','下一周期']:
        assert required in full,required
audit=json.loads((HERE/'word_audit.json').read_text(encoding='utf-8-sig'))
expected_numbers=[]
for i,(h,subs) in enumerate(chapters,1):
    expected_numbers.append((str(i),h))
    expected_numbers.extend((f'{i}.{j}',s) for j,(s,_) in enumerate(subs,1))
actual_numbers=[(r['number'].replace(' ',''),r['text']) for r in audit['paragraphs'] if r['number']]
assert actual_numbers==expected_numbers
wordtext='\n'.join(r['text'] for r in audit['paragraphs'])
assert all(x in wordtext for x in expected)
pages=audit['summary']['pages']
assert pages>=2
report={'result':'passed','pages':pages,'chapters':10,'subsections':32,'assessment_categories':groups,
        'all_content_and_native_numbering_checked':True,'preserved_package_parts':25-len(changed),
        'template_and_flow_unchanged':True,'sample_pages':[1,pages],
        'visual_scope':'Only first and last page samples per explicit user request; not a full-page visual review'}
(HERE/'validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
