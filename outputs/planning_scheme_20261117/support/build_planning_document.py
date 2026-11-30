from pathlib import Path
from copy import deepcopy
from zipfile import ZipFile
import hashlib
import json
import sys
from lxml import etree as E

ROOT=Path(__file__).resolve().parents[3]
OUT=Path(__file__).resolve().parents[1]
SUPPORT=OUT/'support'
REFERENCE=ROOT/'CRRC技术文件模板.docx'
SOURCE=ROOT/'端到端流程/BPMN/从科技需求到科技指南发布v0.4.bpmn'
FINAL=OUT/'科技发展规划编制策划方案_模板.docx'
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
NS={'w':W}
def q(n):return '{'+W+'}'+n
def sha(b):return hashlib.sha256(b).hexdigest()

# Each description states what the eventual plan should contain. No actual
# appointments, programme dates, targets or approvals are invented.
CHAPTERS=[
 ('编制背景与依据',[
  ('编制背景','说明本轮科技发展规划编制任务的来源、规划周期及总体时间要求，概述公司战略部署、业务发展与科技创新面临的新要求，以及上一周期实施情况对本轮编制工作的影响。'),
  ('编制依据','列明科技规划编制任务通知、上一周期科技发展规划和公司科研管理制度等直接依据，并明确国家及行业政策、集团战略规划、公司发展规划等资料的收集范围、版本确认和使用要求。'),
 ]),
 ('编制目标与范围',[
  ('编制目标','明确本轮编制应形成的规划成果及其用途，说明规划对战略目标、技术与产品布局、创新体系建设和实施保障的指导作用，提出规划成果可分解、可追溯、可评价的总体要求。'),
  ('编制范围与周期','界定纳入规划的业务领域、技术方向、组织单位和规划期限，明确与上位规划、专项规划及年度科研安排的边界和衔接关系，说明本方案统筹需求分析、规划编制及后续实施管理的范围。'),
  ('工作原则','说明上位要求承接、需求与问题导向、技术和产品协同、目标任务与资源匹配等编制原则，明确技术架构应用、数据口径统一以及成果受控管理应遵循的要求。'),
 ]),
 ('组织机构与职责分工',[
  ('统筹管理与编制工作组','明确科技管理部门在工作方案制定、组织组建和资源协调中的职责，说明规划编制工作组在进度统筹、需求研判、文本统稿、成果管理及跨部门协调中的任务和工作机制。'),
  ('专题组与协作分工','按规划主题、章节或重点技术领域规划专题组设置，明确各组牵头单位、编写责任、协作关系和交付要求。安排业务单位及分子公司、相关职能部门提供需求、基础资料、指标口径和实施条件。'),
  ('评审审议职责','明确专家组、技术委员会、公司党委会和总经理办公会在专业评审、综合评审、前置研究及审议中的职责边界，说明会议组织、材料准备、意见反馈和落实确认的责任安排。'),
 ]),
 ('总体工作路线与阶段安排',[
  ('前期策划与条件准备','安排工作方案编制、工作组与专题组组建、专题分工确认、DOORS规划数据管理规范制定及模块模板和链接规则配置，明确进入需求收集前应具备的组织、资料和系统条件。'),
  ('需求收集与研判','规划国家及行业政策、集团战略规划、公司战略部署与领导讲话、历史评估问题、业务单位与市场用户需求等五类输入的收集工作，安排文本结构化、导入核查、主题标注、关键需求识别及需求基线确认。'),
  ('大纲编制与审查','安排需求研判、规划主题归纳、大纲框架确定和条目编写，明确大纲至需求追溯关系、关键需求覆盖检查、研讨审查、补充调整及大纲基线发布的工作顺序和完成条件。'),
  ('规划编制与统稿','按发展基础与形势要求、总体要求、关键技术布局、重点产品开发、科技创新体系建设、规划实施保障六部分安排文本编写，组织指标测算、重点任务汇总、统稿及大纲承接性检查。'),
  ('修订评审与审议发布','统筹征求意见、修订处理、追溯复核、一级和二级评审、送审材料准备、党委会前置研究、总经理办公会审议及正式印发，安排对应版本基线、规划宣贯和任务分解成果的形成。'),
 ]),
 ('重点编制内容与方法',[
  ('发展基础与形势研判','明确上一周期成效、未完成任务和主要问题的分析范围，安排外部形势、战略要求、技术趋势及现有能力的研判方法，说明发展差距和重点问题如何为目标设定与任务布局提供依据。'),
  ('总体要求与指标体系','规划指导思想、基本原则和发展目标的形成方法，明确主要指标的选取、基期数据核实、目标测算及阶段分解要求。对统计定义、数据来源、计算口径和评价方法作出统一安排。'),
  ('关键技术与重点产品布局','明确基础共性技术、关键技术攻关和前沿技术储备的研究范围，安排技术能力差距识别、重点产品布局和成果承接分析，说明技术方向、产品需求与工程应用之间的衔接方法。'),
  ('创新体系与实施保障','规划治理协同、研发管理、成果转化及支撑能力建设等内容的研究任务，安排人才、投入、基础条件、协同机制、风险应对和滚动调整措施的编写，明确其与重点任务的匹配要求。'),
  ('重点任务与年度分解','明确重点任务的识别、整合和分解方法，要求任务对应发展目标与主要指标，并说明阶段成果、计划时序、责任分工和资源需求。安排形成规划重点任务清单、任务分解表及年度任务清单。'),
 ]),
 ('计划进度与成果交付',[
  ('里程碑与任务依赖','规划需求确认、大纲审查、规划初稿、征求意见、两级评审、送审及正式发布等里程碑，明确各节点的计划时间、前置条件、责任主体和延期协调机制。具体日期由本轮任务要求确定。'),
  ('阶段成果与交付要求','列明各阶段应交付的方案、名单和分工表、需求与研判成果、大纲和规划文本、指标及任务清单、意见处理和评审材料、正式文件及受控基线，明确格式、内容深度、审核责任与交接要求。'),
  ('阶段检查与完成条件','规定导入内容完整准确、关键需求充分覆盖、大纲有效承接、意见逐项处理及正式文件与基线一致等检查要求，明确检查证据、问题整改、例外确认和退回补充的安排。'),
 ]),
 ('技术架构与规划数据管理',[
  ('技术架构应用安排','明确公司技术架构及TechArchi技术地图在需求研判、技术布局、产品规划、年度指南和实施评估中的使用场景，安排技术节点引用、统计数据获取、架构版本确认和业务解释责任。'),
  ('数据组织与追溯要求','规划需求、大纲、规划、修订意见、指南、科研项目和实施评估等成果的数据组织方式，明确对象粒度、必要属性、来源依据和模块间追溯关系。将具体字段与配置规则纳入配套数据管理规范。'),
  ('协同维护与版本控制','明确DOORS、TechArchi、OA及外部业务台账的职责分工，安排权限、导入核验、协同维护、业务记录和基线管理，说明内容变更后的影响分析、疑似链接复核及历史证据保留要求。'),
 ]),
 ('征求意见与评审审议组织',[
  ('意见征集与逐项处理','规划征求意见的范围、关注重点、反馈时限和收集渠道，要求意见对应具体条目及被评版本。明确采纳、部分采纳、不采纳等处理结论及理由、责任、修改对照和落实复核的记录要求。'),
  ('专业评审与综合评审','安排一级专业评审和二级综合评审的组织方式、材料范围及审查重点，明确一般修改与实质性问题的处理要求，以及退回修订、重新评审和送审稿确认的条件。'),
  ('决策审议与正式发布','安排上会议案编制、党委会前置研究和总经理办公会审议的材料准备与意见落实，明确印发前最终核对、正式基线建立、文件归档、规划宣贯及任务交接的工作要求。'),
 ]),
 ('年度指南与实施评估衔接',[
  ('年度科研指南衔接','明确正式规划向年度任务和科研指南的转化安排，规划在研项目、年度需求、实施评估建议和科技投入预算的使用方法，提出指南条目规划承接、已有基础、预期增量、重复性分析及成果评价要求。'),
  ('实施评估与数据采集','规划年度、中期和总结评估的组织与时间衔接，明确任务完成、科研项目、工程化应用、平台模块复用、人才梯队、重大成果、科研投入和质量攻关等八类数据的采集、核验与追溯安排。'),
  ('偏差反馈与滚动修编','明确完成度分析、偏差原因研判和调整建议的形成方式，说明一般实施偏差如何反馈年度任务与指南安排，以及规划目标、重大方向或任务需实质调整时如何启动修编、复核和重新确认。'),
 ]),
 ('保障措施与方案调整',[
  ('人员资源与协同保障','安排编制所需人员、工作时间、研究资料、系统环境、经费及外部专家支持，明确专题协调、信息沟通、成果交接和重大问题提请研究的机制。'),
  ('质量控制与风险应对','识别资料不完整、口径不一致、关键需求遗漏、专题交叉、进度延误及版本失配等编制风险，明确检查责任、预防措施和问题处置方式，保证各阶段成果满足后续工作使用要求。'),
  ('方案调整与档案管理','规定编制范围、组织分工、进度和成果要求发生变化时的方案调整、影响评估及确认要求，明确方案版本、会议材料、审议意见、成果文件和基线记录的归档范围与责任。'),
 ]),
]

def inventory():
    with ZipFile(REFERENCE) as z:
        return [{'part':i.filename,'size':i.file_size,'sha256':sha(z.read(i.filename))} for i in z.infolist()]

def inspect():
    with ZipFile(REFERENCE) as z:
        root=E.fromstring(z.read('word/document.xml'))
        body=root.find('w:body',NS)
        inv=inventory()
        sec=body.find('w:sectPr',NS)
        parts=[x for x in inv if x['part'] not in {'word/document.xml','word/settings.xml','docProps/core.xml'}]
        (SUPPORT/'reference_parts.json').write_text(json.dumps(inv,ensure_ascii=False,indent=2),encoding='utf-8')
        contract=f'''# CRRC 技术文件模板执行约定

参考文件：{REFERENCE}
SHA256：{sha(REFERENCE.read_bytes())}
参考渲染：support/reference_render/page-1.png、page-2.png，已逐页查看。
页面及节：2页、1节，A4纵向，11907×16839 twips。
页边距：上1134、右1134、下1418、左1418 twips；页眉1134、页脚1134；单栏，文档网格行距326 twips。
页眉：保留word/header2.xml及图片/关系，CRRC标识内嵌1.32×0.43英寸。其余first/even页眉也原样保留。
页脚：保留所有页脚，footer2使用NUMPAGES和PAGE域，保留页脚中的内容控件；按Word原生分页更新显示。

## 排版角色

- 标题沿用现有Title样式af7及原标题段落：黑体14pt居中，段前12pt、段后3pt；不另设封面。
- 一级标题沿用样式10：黑体12pt、1.5倍行距、段前后各12pt、与下段同页。
- 二级标题沿用样式2：继承标题1、12pt、1.25倍行距、段前0.5行、段后0；使用原有层级编号。
- 正文沿用Normal a0及源第3段正文模式：宋体12pt、1.5倍行距、两端对齐、首行缩进480 twips。
- 标题编号采用原有numId10（对应1、1.1层级）。原有numId5单级段落覆盖不带入新二级标题。
- 本文不需要表格、图表、引用、脚注、目录或额外内容控件；原有表格为旧会议内容，全部移除。

## 编辑槽及定位

- word/document.xml /w:document/w:body/w:p[1]：标题槽，替换旧会议名称，保留段落和标题样式。
- 原一级标题段落样式10、普通正文段落模式允许克隆；新一级/二级标题及主要内容说明从此模式扩展。
- 原会议正文与三个名单/议程表格为可替换内容槽，全部以策划方案的十章结构替代，不保留旧人员、地点或日期。
- /w:document/w:body/w:sectPr为保留槽，未经版面检查不改动；节数保持1。
- 所有页眉/页脚、图片、styles.xml、numbering.xml、theme、fontTable、customXml、脚注及尾注、关系和内容类型均为仅保留部分。
- settings.xml只允许设置updateFields为true；docProps/core.xml仅更新文档标题，清除旧主题，不伪造编制审批人。

## 内容安排

章节为编制背景依据、目标范围、组织职责、总体路线、重点内容、进度成果、架构数据、评审审议、指南评估衔接、保障与调整。
每个二级标题下只写主要编写内容说明，不填具体计划、指标、任命或执行结果。规划正文六章作为编制对象说明，不直接变成本方案章节全文。
正文保持源模板字体字号，按内容自然分页；如继承的页眉与正文发生重叠，只在记录原因后为新文件修正必要的页面间距，原文件不改动。

## 保真验证

保留部分清单详见reference_parts.json；制作后逐字节校验全部保留部分与关系，节参数比较，核查正文无旧会议残留。
使用本机Word只读导出PDF，再调用文档技能render_docx.py的PNG流水线。Windows依赖未提供LibreOffice，此处只替换PDF转换步骤，不改动技能文件。
Word刷新发生在只读渲染会话，文件中的域/控件不扁平化；最终settings设置updateFields以便打开时更新。参考DOCX须与本约定SHA256一致。
'''
        (SUPPORT/'artifact.md').write_text(contract,encoding='utf-8')
        print(json.dumps({'reference_sha256':sha(REFERENCE.read_bytes()),'parts':len(inv),'preserve_only_parts':len(parts),'chapters':len(CHAPTERS),'subsections':sum(len(x[1]) for x in CHAPTERS)},ensure_ascii=False))

def set_text(p,text):
    # Preserve paragraph and first-run formatting; remove old bookmarks/text runs.
    first=p.find('w:r',NS)
    rpr=deepcopy(first.find('w:rPr',NS)) if first is not None and first.find('w:rPr',NS) is not None else None
    for n in list(p):
        if n.tag!=q('pPr'):p.remove(n)
    run=E.SubElement(p,q('r'))
    if rpr is not None:run.append(rpr)
    t=E.SubElement(run,q('t'));t.text=text

def build(title_text='科技发展规划编制策划方案',chapters=None,output_docx=None,contract_dir=None,keep_last=False):
    selected_chapters=CHAPTERS if chapters is None else chapters
    selected_output=FINAL if output_docx is None else Path(output_docx)
    selected_support=SUPPORT if contract_dir is None else Path(contract_dir)
    contract=(selected_support/'artifact.md').read_text(encoding='utf-8')
    assert sha(REFERENCE.read_bytes()) in contract
    with ZipFile(REFERENCE) as z:
        blobs={n:z.read(n) for n in z.namelist()}
        root=E.fromstring(blobs['word/document.xml'])
        body=root.find('w:body',NS)
        old_elements=list(body)
        title=deepcopy(old_elements[0])
        heading_pattern=deepcopy(old_elements[1])
        body_pattern=deepcopy(old_elements[2])
        sect=deepcopy(body.find('w:sectPr',NS))
        for n in list(body):body.remove(n)
        set_text(title,title_text)
        body.append(title)

        def paragraph(text,level=None,keep_next=False):
            p=deepcopy(heading_pattern if level is not None else body_pattern)
            ppr=p.find('w:pPr',NS)
            if ppr is None:ppr=E.SubElement(p,q('pPr'))
            if level is not None:
                style=ppr.find('w:pStyle',NS)
                style.set(q('val'),'10' if level==0 else '2')
                num=ppr.find('w:numPr',NS)
                if num is None:num=E.SubElement(ppr,q('numPr'))
                for child in list(num):num.remove(child)
                E.SubElement(num,q('ilvl')).set(q('val'),str(level))
                E.SubElement(num,q('numId')).set(q('val'),'10')
            else:
                for name in ['keepNext','keepLines','pageBreakBefore']:
                    n=ppr.find('w:'+name,NS)
                    if n is not None:ppr.remove(n)
                # A short description is kept together to avoid a single
                # closing line at a page top, without linking whole sections.
                E.SubElement(ppr,q('widowControl'))
                if keep_next:E.SubElement(ppr,q('keepNext'))
            set_text(p,text)
            body.append(p)

        for chapter_index,(h1,subs) in enumerate(selected_chapters):
            paragraph(h1,0)
            for i,(h2,desc) in enumerate(subs):
                paragraph(h2,1)
                keep_chapter=(h1=='保障措施与方案调整' or (keep_last and chapter_index==len(selected_chapters)-1))
                paragraph(desc,keep_next=(keep_chapter and i<len(subs)-1))
        body.append(sect)
        blobs['word/document.xml']=E.tostring(root,xml_declaration=True,encoding='UTF-8',standalone=True)
        settings=E.fromstring(blobs['word/settings.xml'])
        update=settings.find('w:updateFields',NS)
        if update is None:update=E.SubElement(settings,q('updateFields'))
        update.set(q('val'),'true')
        blobs['word/settings.xml']=E.tostring(settings,xml_declaration=True,encoding='UTF-8',standalone=True)
        core=E.fromstring(blobs['docProps/core.xml'])
        dc='http://purl.org/dc/elements/1.1/'
        for prop,value in [('title',title_text),('subject','')]:
            node=core.find('{'+dc+'}'+prop)
            if node is None:node=E.SubElement(core,'{'+dc+'}'+prop)
            node.text=value
        blobs['docProps/core.xml']=E.tostring(core,xml_declaration=True,encoding='UTF-8',standalone=True)
        with ZipFile(selected_output,'w') as target:
            for info in z.infolist():target.writestr(info,blobs[info.filename])
    print(str(selected_output))

if __name__=='__main__':
    {'inspect':inspect,'build':build}[sys.argv[1]]()
