from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
import json
import re

from lxml import etree as ET
from PIL import Image, ImageOps
from pypdf import PdfReader

from update_spec import FINAL, HERE, NS, SOURCE, SOURCE_HASH, q, text, write_package, xml

WORKBOOK = FINAL.with_name('DOORS模块字段模板_v0.4_简版（修订）.xlsx')
OLD_WORKBOOK = SOURCE.with_name('DOORS模块字段模板_v0.4_简版.xlsx')
FIELD_SETS = {
    'M01_需求': ['优先级', '规划周期', '备注'],
    'M02_大纲': [],
    'M03_规划': ['规划周期'],
    'M04_修订意见': [],
    'M05_指南': [],
    'M06_项目台账': ['项目编号'],
    'M07_实施评估': ['评估类型', '评估期间'],
}
COMMON = ['ID', 'Object Number', 'Object Text', 'Object Heading', '追溯查询标识']
S = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}


def workbook_rows(package, worksheet):
    shared = []
    if 'xl/sharedStrings.xml' in package.namelist():
        shared = [''.join(x.xpath('.//s:t/text()', namespaces=S)) for x in
                  ET.fromstring(package.read('xl/sharedStrings.xml')).findall('s:si', S)]
    root = ET.fromstring(package.read(f'xl/worksheets/sheet{worksheet}.xml'))
    values = {}
    for c in root.findall('.//s:c', S):
        assert c.get('t') != 'e'
        value = c.findtext('s:v', '', S)
        if c.get('t') == 's':
            value = shared[int(value)]
        elif c.get('t') == 'inlineStr':
            value = ''.join(c.xpath('.//s:t/text()', namespaces=S))
        if value:
            values[c.get('r')] = value
    return values


def verify_workbook():
    assert sha256(OLD_WORKBOOK.read_bytes()).hexdigest() == '32e7ae2f1e4a58c6eaff625df7e24a32a9e4c9026355a3b9e58d21db141f7340'
    with ZipFile(WORKBOOK) as revised, ZipFile(OLD_WORKBOOK) as source:
        assert revised.testzip() is None
        names = ET.fromstring(revised.read('xl/workbook.xml')).xpath('./s:sheets/s:sheet/@name', namespaces=S)
        assert names == ['使用说明', *FIELD_SETS]
        all_text = []
        for index, (name, own) in enumerate(FIELD_SETS.items(), 2):
            rows = workbook_rows(revised, index)
            original = workbook_rows(source, index)
            fields = [value for k, value in rows.items() if re.fullmatch(r'A\d+', k) and int(k[1:]) >= 8]
            assert fields == COMMON + own, (name, fields)
            assert all(original[f'{c}{i}'] == rows[f'{c}{i}'] for i in range(8, 12) for c in 'ABCDE')
            assert [rows[f'{c}12'] for c in 'BCD'] == ['字符串', '对象', '选填']
            assert '默认留空' in rows['E12'] and '大写 N' in rows['E12']
            if name in {'M01_需求', 'M03_规划'}:
                cycle_row = fields.index('规划周期') + 8
                assert rows[f'C{cycle_row}'] == '模块'
            all_text.extend(rows.values())
        all_text.extend(workbook_rows(revised, 1).values())
        assert not any(x in ''.join(all_text) for x in ['M08', 'M09', '指南年度', '标为是', '标为否', '空值按待确认'])
        assert sum(len(fs) + 1 for fs in FIELD_SETS.values()) == 14


def verify_and_cache_document():
    assert sha256(SOURCE.read_bytes()).hexdigest() == SOURCE_HASH
    source_audit = json.loads((HERE / 'source_audit.json').read_text(encoding='utf-8-sig'))
    revised_audit = json.loads((HERE / 'revised_audit.json').read_text(encoding='utf-8-sig'))
    def headings(audit):
        return [p for p in audit['paragraphs'] if p['style'] in {'标题 1', '标题 2', 'Heading 1', 'Heading 2'} and p['number']]
    headings_after = headings(revised_audit)
    assert [(p['number'], p['text']) for p in headings(source_audit)] == [(p['number'], p['text']) for p in headings_after]
    assert len(headings_after) == 29
    start_page = headings_after[0]['page']
    all_pages = [p.extract_text() for p in PdfReader(HERE / 'revised.pdf').pages]
    body_pages = len(all_pages) - start_page + 1
    assert body_pages > 0 and len(all_pages) == revised_audit['summary']['pages']
    for i, pdf_page in enumerate(all_pages[start_page - 1:], 1):
        assert f'共{body_pages}页第{i}页' in re.sub(r'\s', '', pdf_page), i
    toc_pdf = '\n'.join(all_pages[2:start_page - 1])
    page_by_title = {}
    for p in headings_after:
        relative_page = p['page'] - start_page + 1
        assert re.search(re.escape(p['text']) + r'\s*\.{2,}\s*' + str(relative_page) + r'\b', toc_pdf), p
        page_by_title[p['text']] = str(relative_page)

    with ZipFile(SOURCE) as source, ZipFile(FINAL) as revised:
        assert revised.testzip() is None
        assert source.namelist() == revised.namelist()
        changed = {name for name in source.namelist() if source.read(name) != revised.read(name)}
        assert changed == {'word/document.xml', 'word/settings.xml', 'word/footer5.xml', 'docProps/core.xml'}
        old = ET.fromstring(source.read('word/document.xml'))
        new = ET.fromstring(revised.read('word/document.xml'))
        def invariant(document, query):
            return [ET.tostring(n, method='c14n') for n in document.xpath(query, namespaces=NS)]
        for query in ['//w:sectPr', '//w:bookmarkStart', '//w:bookmarkEnd', '//w:drawing', '//w:instrText']:
            assert invariant(old, query) == invariant(new, query), query
        body = new.find('w:body', NS)
        assert invariant(old, './w:body/w:tbl[1]') == invariant(new, './w:body/w:tbl[1]')
        assert [text(row.find('w:tc', NS)) for row in body[127].findall('w:tr', NS)[1:]] == [f'M{i:02}' for i in range(1, 8)]
        assert [text(row.find('w:tc', NS)) for row in body[131].findall('w:tr', NS)[1:]] == [f'LM{i:02}' for i in range(1, 16)]
        body_text = text(new)
        assert not re.search(r'(?<!L)M0[89]', body_text)
        assert not any(x in body_text for x in ['第13章', '指南年度', '参考模板'])
        for keyword in ['默认留空', '填写大写N', '标识不向子对象继承', '模块名称', '规划周期', '受控发布清单']:
            assert keyword in body_text
        footer = ET.fromstring(revised.read('word/footer5.xml'))
        members = [(info, revised.read(info)) for info in revised.infolist()]
    for p in body[27:56]:
        cached = p.findall('.//w:t', NS)
        display_text = ''.join(node.text or '' for node in cached[:-1]).strip()
        title = re.sub(r'^\d+(?:\.\d+)*\s+', '', display_text).strip()
        cached[-1].text = page_by_title.pop(title)
    assert not page_by_title
    footer_field = footer.find('.//w:fldSimple', NS)
    assert footer_field.get(q('instr')).strip() == 'SECTIONPAGES'
    footer_field.find('.//w:t', NS).text = f' {body_pages} '
    write_package(FINAL, members, {'word/document.xml': xml(new), 'word/footer5.xml': xml(footer)})
    with ZipFile(FINAL) as z:
        assert z.testzip() is None
    return {'pages': len(all_pages), 'body_pages': body_pages, 'heading_and_TOC_entries': len(headings_after),
            'module_count': 7, 'link_types': 15, 'unchanged_parts': len(members) - len(changed)}


def workbook_contact_sheet():
    images = [ImageOps.contain(Image.open(HERE / f'preview_{i}.png').convert('RGB'), (770, 450)) for i in range(8)]
    row_height = max(im.height for im in images[1:]) + 12
    contact = Image.new('RGB', (1540, 4 * row_height), '#e8edf2')
    for index, im in enumerate(images[1:]):
        contact.paste(im, (index % 2 * 770, index // 2 * row_height))
    contact.save(HERE / 'module_previews.png')


if __name__ == '__main__':
    verify_workbook()
    result = verify_and_cache_document()
    workbook_contact_sheet()
    (HERE / 'validation.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(result)
