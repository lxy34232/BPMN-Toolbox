from pathlib import Path
from zipfile import ZipFile
import hashlib
import importlib.util
import json
import shutil
import sys
from lxml import etree as E
from PIL import Image,ImageChops

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
REFERENCE=ROOT/'CRRC技术文件模板.docx'
FINAL=HERE.parent/'科技发展规划编制策划方案_模板.docx'
SKILL=Path(r'C:/Users/lxy34/.codex/plugins/cache/openai-primary-runtime/documents/26.1112.11217/skills/documents')
NS={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
sha=lambda b:hashlib.sha256(b).hexdigest()
assert sha(REFERENCE.read_bytes())=='933c16a1c8dd589e6a54f2b563aec3e248c6883a98d3384663e235d791e5da42'
allowed={'word/document.xml','word/settings.xml','docProps/core.xml'}
with ZipFile(REFERENCE) as a,ZipFile(FINAL) as b:
    assert a.testzip() is None and b.testzip() is None
    assert set(a.namelist())==set(b.namelist())
    changed=[name for name in a.namelist() if a.read(name)!=b.read(name)]
    assert set(changed)<=allowed,changed
    ar=E.fromstring(a.read('word/document.xml'));br=E.fromstring(b.read('word/document.xml'))
    for r in [ar,br]:assert len(r.findall('.//w:sectPr',NS))==1
    assert E.tostring(ar.find('.//w:sectPr',NS),method='c14n')==E.tostring(br.find('.//w:sectPr',NS),method='c14n')
    ps=br.findall('w:body/w:p',NS)
    text=lambda p:''.join(p.xpath('.//w:t/text()',namespaces=NS))
    headings={sid:[text(p) for p in ps if p.xpath('./w:pPr/w:pStyle/@w:val',namespaces=NS)==[sid]] for sid in ['af7','10','2']}
    assert headings['af7']==['科技发展规划编制策划方案']
    assert len(headings['10'])==10 and len(headings['2'])==33
    assert len(ps)==77 and not br.findall('.//w:tbl',NS)
    bodytext='\n'.join(map(text,ps))
    for forbidden in ['2025年11月25日','国家重点试验室办公大楼','李彦涌','中车研发数字化专家调研会议议程']:
        assert forbidden not in bodytext
    for word in ['上一周期','科技规划编制任务通知','DOORS','TechArchi','党委会','总经理办公会','一级','二级','年度','中期','总结','八类数据','滚动修编']:
        assert word in bodytext,word
    assert not br.findall('.//w:del',NS) and not br.findall('.//w:ins',NS)
    settings=E.fromstring(b.read('word/settings.xml'))
    assert settings.find('w:updateFields',NS).get('{'+NS['w']+'}val')=='true'
    # Footer fields, its content control and logo relationships stay byte-identical.
    for part in ['word/footer2.xml','word/header2.xml','word/_rels/header2.xml.rels','word/media/image1.jpeg','word/styles.xml','word/numbering.xml']:
        assert a.read(part)==b.read(part)

audit=json.loads((HERE/'planning_word_final.json').read_text(encoding='utf-8-sig'))
assert audit['summary']['pages']==6
nums=[x for x in audit['paragraphs'] if x['number']]
expected=[]
spec=importlib.util.spec_from_file_location('planning_builder',HERE/'build_planning_document.py')
builder=importlib.util.module_from_spec(spec);spec.loader.exec_module(builder)
for i,(h,subs) in enumerate(builder.CHAPTERS,1):
    expected.append((str(i),h))
    expected.extend((f'{i}.{j}',sub[0]) for j,sub in enumerate(subs,1))
assert [(x['number'].replace(' ',''),x['text']) for x in nums]==expected
chapter10=[x for x in audit['paragraphs'] if x['text'] in [builder.CHAPTERS[-1][0]]+[t for sub in builder.CHAPTERS[-1][1] for t in sub]]
assert len({r['page'] for r in chapter10})==1

for page in range(1,7):
    png=HERE/'final_render'/f'page-{page}.png'
    assert png.is_file()
    im=Image.open(png).convert('RGB')
    ref=Image.open(HERE/'reference_render'/'page-1.png').convert('RGB')
    assert im.size==ref.size
    # Compare only recurring header/logo pixels, outside the edited body.
    assert ImageChops.difference(im.crop((130,100,340,174)),ref.crop((130,100,340,174))).getbbox() is None

# Use the packaged visual/text diff with the already-verified Word-rendered
# pages. This avoids invoking its unavailable LibreOffice conversion stage.
spec=importlib.util.spec_from_file_location('render_and_diff',SKILL/'scripts/render_and_diff.py')
diff=importlib.util.module_from_spec(spec);spec.loader.exec_module(diff)
qa=HERE/'template_fidelity_diff_final'
assert not qa.exists(),'Use a fresh QA run directory'
def copy_render(render_py,docx,outdir):
    src=HERE/('reference_render' if Path(docx).resolve()==REFERENCE.resolve() else 'final_render')
    Path(outdir).mkdir(parents=True,exist_ok=True)
    for p in src.glob('page-*.png'):shutil.copyfile(p,Path(outdir)/p.name)
diff._run_render=copy_render
sys.argv=['render_and_diff.py',str(REFERENCE),str(FINAL),'--outdir',str(qa)]
diff.main()
report={'result':'passed','pages':6,'chapters':10,'subsections':33,'body_paragraphs':77,
        'unchanged_package_parts':25-len(changed),'changed_parts':changed,
        'reference_unchanged':True,'page_geometry_unchanged':True,
        'styles_numbering_headers_footers_controls_images_preserved':True,
        'native_Word_numbering_checked':True,
        'content_scope':'chapter structure and main content descriptions only',
        'business_flow_source_sha256':sha((ROOT/'端到端流程/BPMN/从科技需求到科技指南发布v0.4.bpmn').read_bytes()),
        'final_docx_sha256':sha(FINAL.read_bytes())}
(HERE/'validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))
