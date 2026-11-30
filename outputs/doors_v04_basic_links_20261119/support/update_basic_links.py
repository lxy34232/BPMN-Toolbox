from hashlib import sha256
from pathlib import Path
import json
import re
import sys
from zipfile import ZipFile

from lxml import etree as ET
from pypdf import PdfReader

HERE = Path(__file__).resolve().parent
OUT = HERE.parent
SOURCE_DIR = OUT.parent / 'doors_v04_revision_20261119'
SOURCE = SOURCE_DIR / 'DOORS系统科技发展规划数据管理规范（修订）.docx'
FINAL = OUT / 'DOORS系统科技发展规划数据管理规范（基础链接版）.docx'
NS = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
SOURCE_HASH = '5de1cd4b912f227ea1b3605273009e5d53e0a500f721ead7a3a56f1a87462c87'
DOC_PART = 'word/document.xml'
FOOTER_PART = 'word/footer5.xml'
LINK_SECTION_INDEX = 128

# Change the narrative next to the configuration table and preserve the
# reference document's paragraph styles, numbering and table structure.
PARAGRAPHS = {
    100: '对象间应按实际业务关系建立DOORS原生链接。基础链接的类型和方向见第7.2节。',
    102: '主链路由大纲追溯需求、规划追溯大纲、指南追溯规划、项目追溯指南组成。实施评估关联所评价的规划条目，涉及具体项目时关联项目台账。修订意见关联实际被评的大纲、规划或指南对象。',
    103: '间接关系沿现有链接查询。例如，科研项目可经指南条目追溯到规划任务。',
    105: '按表2的方向配置DOORS原生链接，并核对源对象和目标对象是否对应。图数据库按追溯查询标识确定查询范围。',
    129: '表2列出基础模块间链接。箭头由源模块指向目标模块，建链时选择实际对应的对象。',
    130: '表2 基础模块间链接清单',
}

LINKS = [
    ('LM01', '大纲依据需求', 'M02大纲 → M01需求'),
    ('LM02', '规划承接大纲', 'M03规划 → M02大纲'),
    ('LM03', '指南落实规划', 'M05指南 → M03规划'),
    ('LM04', '项目执行指南', 'M06项目台账 → M05指南'),
    ('LM05', '评估评价规划', 'M07实施评估 → M03规划'),
    ('LM06', '评估关联项目', 'M07实施评估 → M06项目台账，仅用于项目相关评估'),
    ('LM07', '意见关联被评对象', 'M04修订意见 → M02大纲、M03规划或M05指南，按实际被评对象选择'),
]


def text(node):
    return ''.join(node.xpath('.//w:t/text()', namespaces=NS))


def replace_text(node, value):
    slots = node.findall('.//w:t', NS)
    assert slots
    slots[0].text = value
    for slot in slots[1:]:
        slot.text = None


def read_package(path):
    with ZipFile(path) as source:
        return [(info, source.read(info)) for info in source.infolist()]


def write_package(path, members, changes):
    with ZipFile(path, 'w') as result:
        for info, original in members:
            node = changes.get(info.filename)
            data = original if node is None else ET.tostring(node, encoding='UTF-8', xml_declaration=True, standalone=True)
            result.writestr(info, data)


def build():
    assert sha256(SOURCE.read_bytes()).hexdigest() == SOURCE_HASH
    members = read_package(SOURCE)
    data = {info.filename: content for info, content in members}
    document = ET.fromstring(data[DOC_PART])
    body = document.find('w:body', NS)
    assert text(body[LINK_SECTION_INDEX]) == '链接配置'
    for index, value in PARAGRAPHS.items():
        replace_text(body[index], value)
    section_style = body[LINK_SECTION_INDEX].find('w:pPr', NS)
    page_break = ET.Element(f'{{{NS["w"]}}}pageBreakBefore')
    section_style.insert(1, page_break)

    table = body[131]
    rows = table.findall('w:tr', NS)
    replace_text(rows[0].findall('w:tc', NS)[2], '源模块至目标模块')
    for row, (code, name, direction) in zip(rows[1:8], LINKS, strict=True):
        cells = row.findall('w:tc', NS)
        assert text(cells[0]) == code
        replace_text(cells[1], name)
        replace_text(cells[2], direction)
    for row in rows[8:]:
        table.remove(row)

    write_package(FINAL, members, {DOC_PART: document})
    print(FINAL)


def verify_and_cache():
    audit = json.loads((HERE / 'word_audit.json').read_text(encoding='utf-8-sig'))
    headings = [p for p in audit['paragraphs'] if p['style'] in {'标题 1', '标题 2', 'Heading 1', 'Heading 2'} and p['number']]
    assert len(headings) == 29
    body_start = headings[0]['page']
    pages = [page.extract_text() for page in PdfReader(HERE / 'word.pdf').pages]
    assert len(pages) == audit['summary']['pages']
    body_count = len(pages) - body_start + 1
    for index, page_text in enumerate(pages[body_start - 1:], 1):
        assert f'共{body_count}页第{index}页' in re.sub(r'\s', '', page_text)
    toc_text = '\n'.join(pages[2:body_start - 1])
    page_by_title = {}
    for item in headings:
        page_no = str(item['page'] - body_start + 1)
        assert re.search(re.escape(item['text']) + r'\s*\.{2,}\s*' + page_no + r'\b', toc_text), item
        page_by_title[item['text']] = page_no

    members = read_package(FINAL)
    data = {info.filename: content for info, content in members}
    original = {info.filename: content for info, content in read_package(SOURCE)}
    assert list(data) == list(original)
    assert all(data[name] == original[name] for name in data if name not in {DOC_PART, FOOTER_PART})
    doc = ET.fromstring(data[DOC_PART])
    new_body = doc.find('w:body', NS)
    old_body = ET.fromstring(original[DOC_PART]).find('w:body', NS)
    assert len(new_body) == len(old_body)
    for index, (old, new) in enumerate(zip(old_body, new_body, strict=True)):
        if index not in PARAGRAPHS and index not in {LINK_SECTION_INDEX, 131} and not 27 <= index < 56:
            assert ET.tostring(old, method='c14n') == ET.tostring(new, method='c14n'), index
    assert text(new_body[LINK_SECTION_INDEX]) == text(old_body[LINK_SECTION_INDEX])
    for index in PARAGRAPHS:
        assert text(new_body[index]) == PARAGRAPHS[index]
    rows = new_body[131].findall('w:tr', NS)
    actual = [tuple(text(cell) for cell in row.findall('w:tc', NS)) for row in rows[1:]]
    assert actual == LINKS
    assert '填写大写N' in text(new_body[93]) and '只排除明确标注N' in text(new_body[106])

    for paragraph in new_body[27:56]:
        slots = paragraph.findall('.//w:t', NS)
        heading = ''.join(t.text or '' for t in slots[:-1]).strip()
        title = re.sub(r'^\d+(?:\.\d+)*\s+', '', heading).strip()
        slots[-1].text = page_by_title.pop(title)
    assert not page_by_title
    footer = ET.fromstring(data[FOOTER_PART])
    footer.find('.//w:fldSimple//w:t', NS).text = f' {body_count} '
    write_package(FINAL, members, {DOC_PART: doc, FOOTER_PART: footer})
    with ZipFile(FINAL) as result:
        assert result.testzip() is None
    link_pages = {p['page'] for p in audit['paragraphs'] if p['text'] in {code for code, _, _ in LINKS}}
    assert len(link_pages) == 1, link_pages
    report = {'chapters': 7, 'toc_entries': len(headings), 'basic_link_rules': len(actual),
              'pages': len(pages), 'body_pages': body_count,
              'table_page': next(p['page'] for p in audit['paragraphs'] if p['text'] == PARAGRAPHS[130])}
    (HERE / 'validation.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(report)


if __name__ == '__main__':
    if sys.argv[1:] == ['--verify']:
        verify_and_cache()
    else:
        build()
