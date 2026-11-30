from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as ET

HERE = Path(__file__).resolve().parent
OUT = HERE.parent
SOURCE = OUT.parent / 'doors_v04_simple_20261118' / 'DOORS系统科技发展规划数据管理规范（模板）.docx'
FINAL = OUT / 'DOORS系统科技发展规划数据管理规范（修订）.docx'
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
NS = {'w': W}
SOURCE_HASH = 'f29d2dcbd514f4b84d632df8b2100b969c913f7efab57590dd35be42e4deca83'
TITLE = 'DOORS系统科技发展规划数据管理规范'


def q(name):
    return f'{{{W}}}{name}'


def text(node):
    return ''.join(node.xpath('.//w:t/text()', namespaces=NS))


def replace_text(node, value):
    # Keep the original runs, paragraph properties and bookmarks in their slots.
    runs = node.findall('.//w:t', NS)
    if not runs:
        raise ValueError('Expected an existing text slot')
    runs[0].text = value
    for run in runs[1:]:
        run.text = None


def xml(root):
    return ET.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)


def write_package(destination, members, updated):
    with ZipFile(destination, 'w') as result:
        for info, original_bytes in members:
            result.writestr(info, updated.get(info.filename, original_bytes))


# Paragraph positions are anchored to the supplied revision and verified by its SHA-256.
REPLACEMENTS = {
    7: TITLE,
    58: TITLE,
    61: '本规范依据《从科技需求到科技指南发布》v0.4流程，规定科技发展规划在DOORS中的模块、对象、字段、追溯关系、基线和变更管理要求。适用于科技规划需求、大纲、规划、修订意见、科研指南、项目台账和实施评估的数据管理。',
    68: '基线是DOORS对模块建立的受控快照。基线集用于协调保存相关模块及其相互链接在同一阶段的状态。工作版是日常维护版本，发布和复核应明确引用的实际基线。',
    71: '每项数据应有明确来源。规划目标、指标和任务以受控规划文本为准，项目编号与状态以项目系统或正式台账为准，实际投入以财务资料为准。政策文件、来源条款、会议纪要及签审材料可在对象正文注明文件名称、版本和条款位置，也可引用公司受控资料库中的对应文件。',
    73: '对象自身需要单独识别或筛选的信息使用属性，模块间的承接和评价关系使用原生链接。普通修改使用系统历史。审查意见按条录入修订意见模块，处理、复核和发布证据通过受控意见处理表、会签记录或OA文件保留，并注明对应的DOORS对象与版本。',
    75: '同一类模块在导入、征求意见、送审和正式发布时使用同一套字段。阶段版本通过DOORS原生基线区分。对象按字段适用范围填写，例如需求优先级仅适用于实际需求条目，评估类型和评估期间只在批次对象填写。',
    76: 'Object Heading用于章节标题或条目名称，Object Text用于完整业务正文。研究内容、指标目标、成果要求、计划和责任分工按业务需要保存在正文或受控文件中。字段范围按第7章执行。',
    79: '按规划周期组织项目或文件夹，并配置第7章列明的M01至M07正式模块。需求模块与规划模块分别在模块属性填写规划周期，同一规划的周期值应一致。科研指南按年度建实例，年度写入模块名称。评估在模块内按批次组织对象。',
    80: '同类模块的各实例应具有可区分的名称和DOORS原生标识。征求意见稿、送审稿和正式稿通过原生基线区分，正式发布文件和支撑证据纳入公司现有归档渠道。',
    82: '一项可独立追溯的需求或大纲要点对应一个对象。规划按原生层级组织章节，目标、指标、重点任务和年度任务按其业务含义独立建对象。基期、年度或阶段目标及期末要求写入正文，需要单独链接时可拆成子对象。',
    83: '一条可独立申报的科研指南条目对应一个对象，研究与成果评价要求写入正文。一个科研项目按源项目编号建对象。实施评估以批次为父对象，将可独立追溯的事实、指标实绩或调整建议置于批次下。',
    84: '纯目录、章节导语及历史回顾可单独成条。若同一段文字既有背景说明又包含作为需求依据的结论，应将结论拆成可独立关联的对象，便于分别标记查询范围。',
    86: 'ID使用DOORS自带的对象标识。Object Number用于层级定位，随对象移动可能变化。图数据库以源数据库、稳定模块标识与Absolute Number的组合作为对象键，同时保存多个基线时加入基线标识。上述元数据由导出程序取得。',
    90: '各模块共用ID、Object Number、Object Text、Object Heading和追溯查询标识。前四项直接使用DOORS原生数据，追溯查询标识为对象级自定义字段。其他字段按第7章和配套字段表配置。',
    93: '追溯查询标识为选填的字符串字段，默认留空。留空表示纳入业务追溯查询。仅在确定对象无需参与业务追溯时填写大写N。纯历史回顾、纯排版标题和通用说明可填N。其他值应提示校验问题，不能按N排除。',
    94: '需求优先级用单选枚举P1、P2、P3，分别表示高、中、低。评估类型用单选枚举“年度、中期、总结”。规划周期、项目编号和评估期间使用字符串，备注使用文本。必填范围及示例见配套字段表。',
    96: '指标目标和实绩、单位、比较条件、区间范围及评价要求在Object Text或对应的受控资料中表达。评估引用正文中的数值时，应注明依据版本、统计口径及数据来源。',
    97: '评估期间在批次对象填写，统一采用“YYYY-MM-DD 至 YYYY-MM-DD”格式，批次下的明细沿用同一期间。数据截至日、实际投入和相关统计证据按需写入评估正文或引用报告。',
    100: '对象间链接须有明确的业务依据，按第7.2节规定的语义与方向建立。流程步骤相邻、对象同名或处于同一章节，均不能单独作为建链依据。',
    102: '主链路包括大纲依据需求、规划承接大纲、指南落实规划、项目执行指南和评估评价规划。项目级评估事实应关联科研项目，修订意见应关联实际被评或受影响的对象。指南应优先关联对应年度任务，相关目标或技术方向可作为补充依据。',
    105: '按正式模块实例配置链接模块和链接集配对，并验证关系类型、方向与端点。原生链接服务于DOORS内容追溯，图数据库按追溯查询标识计算查询范围。',
    106: '图数据库只排除明确标注N的对象，涉及该对象的链接不参加本次业务追溯，包括该对象位于路径中间的情况。标识不向子对象继承。上级章节填N时，下级留空条目仍可查询。查询应使用实际链接，不跨越被排除的对象补链。标识变更后，应同步更新图中的查询范围和相关链接。',
    110: '受控发布清单、审查记录或评估报告应同时记录实际模块标识和DOORS基线号。意见、分析和发布证据应能定位本次使用的版本。',
    113: '发布前核查内容、主链路、意见落实情况及正式文件一致性。基线创建后，在受控发布清单或归档记录登记实际成员、基线号及发布证据。登记与修订在现行记录中办理，冻结快照用于历史回查。',
    120: '复核人应检查变更内容、链接源目标和所评版本，在受控复核记录中写明结论和处理依据。完成必要处理后方可清除相应疑似状态。',
    122: '字段、枚举、链接规则、导入程序和分析脚本应与配套字段模板同步受控。变更前应验证空值与N、链接端点过滤、重复键及历史版本回查。需要迁移既有数据时，应保留映射与校验结果。',
    125: '表1规定M01至M07的对象粒度及共用字段以外的属性。各模块共用的5项字段见第4章，各字段的配置位置和填写要求见配套简版字段模板。',
    126: '表1 模块配置及专用字段',
    129: '表2给出主要关系和按需配置的关系，方向为源对象至目标对象。配置时应核验实际模块实例、适用对象及链接有效性。',
    133: '配套文件为《DOORS模块字段模板_v0.4_简版（修订）》。各模块应分别核对原生字段、自定义字段、属性位置、填写条件和追溯标识规则。',
    134: '配置完成后，应抽查留空对象可查询、N对象及相关边排除、标N的父章节下留空条目可查询、标N的中间对象不会被跨越补链。还应核验同一规划的规划周期一致、项目编号能对账、评估明细能定位批次，以及历史基线与正式资料可回查。',
}

MODULE_ROWS = [
    ('M01', '科技规划需求（政策文本）', '一项独立需求一个对象。专用字段为优先级、规划周期、备注。'),
    ('M02', '科技规划大纲', '章节下按要点建立对象，依据用原生链接表达。使用共用字段。'),
    ('M03', '科技发展规划', '目标、指标、任务等按业务需要独立建对象。模块属性中填写规划周期。'),
    ('M04', '修订意见', '一条可独立处理的意见一个对象，处理证据可引用受控记录。使用共用字段。'),
    ('M05', '科研项目指南', '一条可独立申报的指南条目一个对象，年度由模块名称体现。使用共用字段。'),
    ('M06', '科研项目台账', '一个科研项目一个对象。项目编号采用源项目编号。'),
    ('M07', '规划实施评估', '批次下组织评估事实与建议。评估类型和评估期间只在批次对象填写。'),
]


def main():
    if sha256(SOURCE.read_bytes()).hexdigest() != SOURCE_HASH:
        raise ValueError('The supplied Word template has changed since inspection.')
    with ZipFile(SOURCE) as source:
        members = [(info, source.read(info)) for info in source.infolist()]
    original = {info.filename: data for info, data in members}
    doc = ET.fromstring(original['word/document.xml'])
    body = doc.find('w:body', NS)
    tables = (body[127], body[131])
    assert [text(body[i]) for i in (59, 69, 77, 88, 98, 107, 123)] == [
        '总则', '数据组织与设计原则', '项目模块与对象管理', '属性类型与数据字典',
        '追溯关系管理', '版本基线与变更管理', '配套配置清单']
    for index, value in REPLACEMENTS.items():
        replace_text(body[index], value)
    module_table, link_table = tables
    rows = module_table.findall('w:tr', NS)
    replace_text(rows[0].findall('w:tc', NS)[2], '对象粒度及专用字段')
    for row, values in zip(rows[1:8], MODULE_ROWS, strict=True):
        cells = row.findall('w:tc', NS)
        assert text(cells[0]) == values[0]
        for cell, value in zip(cells[1:], values[1:], strict=True):
            replace_text(cell, value)
    for row in rows[8:]:
        module_table.remove(row)

    for row in link_table.findall('w:tr', NS)[1:]:
        code, name, endpoints = row.findall('w:tc', NS)
        if int(text(code)[2:]) > 15:
            link_table.remove(row)
        elif text(code) == 'LM07':
            replace_text(name, '修订意见关联对象')
            replace_text(endpoints, 'M04修订意见 → M01至M03或M05至M07实际被评及受影响对象')

    settings = ET.fromstring(original['word/settings.xml'])
    update = settings.find('w:updateFields', NS)
    if update is None:
        update = ET.Element(q('updateFields'))
        next_element = next((node for node in settings if node.tag in {
            q('hdrShapeDefaults'), q('footnotePr'), q('endnotePr'), q('compat'), q('docVars'),
        }), None)
        if next_element is None:
            settings.append(update)
        else:
            next_element.addprevious(update)
    update.set(q('val'), 'true')

    # The reference has a literal body-page count. Use a section field matching
    # the existing restarted page numbers so the TOC and footer stay correct.
    footer = ET.fromstring(original['word/footer5.xml'])
    count_text = next(node for node in footer.findall('.//w:t', NS) if node.text and node.text.strip() == '8')
    count_run = count_text.getparent()
    field = ET.Element(q('fldSimple'))
    field.set(q('instr'), ' SECTIONPAGES ')
    field.set(q('dirty'), 'true')
    count_run.addprevious(field)
    field.append(count_run)

    core = ET.fromstring(original['docProps/core.xml'])
    dc = 'http://purl.org/dc/elements/1.1/'
    title = core.find(f'{{{dc}}}title')
    if title is None:
        title = ET.SubElement(core, f'{{{dc}}}title')
    title.text = TITLE
    write_package(FINAL, members, {
        'word/document.xml': xml(doc), 'word/settings.xml': xml(settings),
        'word/footer5.xml': xml(footer), 'docProps/core.xml': xml(core),
    })
    print(FINAL)


if __name__ == '__main__':
    main()
