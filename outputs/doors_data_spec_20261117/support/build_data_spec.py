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
SCHEMA=ROOT/'outputs/doors_v04_optimized_20261117/support/schema.json'
FINAL=OUT/'DOORS系统科技发展规划数据管理规范.docx'
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
NS={'w':W}
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
P='http://schemas.openxmlformats.org/package/2006/relationships'
q=lambda n:'{'+W+'}'+n
sha=lambda b:hashlib.sha256(b).hexdigest()

# Normative business text. Corporate responsibilities and decision sequencing
# follow the supplied BPMN; configurable vocabulary remains under business control.
CHAPTERS=[
 ('总则',[
  ('目的与适用范围',[
   '本规范规定科技发展规划在DOORS系统中的数据组织、维护、追溯、审查、版本基线、变更、统计和归档要求，适用于从编制策划、需求收集、大纲制定、规划编制、修订评审和审议发布，到年度科研指南、科研项目关联及规划实施评估的全过程。',
   '本规范以公司科技发展规划业务流程v0.4为业务依据，适用于该流程采用的DOORS 9.7.2环境。系统升级或接口调整时，应验证模块、属性、链接、基线、权限和分析结果的兼容性，并保留验证记录。',
  ]),
  ('文件依据与适用顺序',[
   '数据管理应执行经批准的科技发展规划编制策划方案和公司科研管理制度，并使用本规范配套的受控模块字段模板、对象填写规则、数据字典及链接配置清单。上级及公司规划要求、上一周期规划和评估成果应作为相应业务对象的来源依据。',
   '业务审批权限和程序以公司现行制度为准。本规范明确数据控制要求，不替代专家评审、技术委员会评审、党委会前置研究和总经理办公会审议。字段模板与本规范不一致时，应由规划编制工作组组织确认和修订，不得自行选择有利口径放行。',
  ]),
  ('术语与用语',[
   '正式模块是按同类业务内容组织对象的容器；业务对象是能够独立编写、分类、追溯或评价的一条需求、目标、指标、任务、指南条目、意见、项目或事实记录。模块属性描述模块统一信息，对象属性描述单个对象特征。',
   '原生链接表示对象间的依据、承接、执行、评价或其他明确业务关系。业务记录表示一次需要独立留痕的活动、决定、处理、复核或引用。视图是对权威数据的筛选、关联展示或计算结果，不构成另一套手工主数据。',
   '基线是DOORS对模块内容建立的受控快照；基线集用于协调保存一组模块及其相互关系的阶段状态。版本引用是业务活动对实际模块和基线的定位记录，不能代替原生基线或基线集。',
   '本规范中的“应”表示必须满足的要求，“不得”表示禁止事项，“可”表示按业务需要选用的方式。条款所称确认、批准或发布，均应由公司制度授权的责任主体实施。',
  ]),
 ]),
 ('职责与权限',[
  ('科技管理部门',[
   '科技管理部门应组织本规范及配套模板的制定和修订，统筹规划编制的数据管理职责、组织分工与资源条件，协调跨部门数据争议，并按照公司文件管理程序办理确认和发布。',
  ]),
  ('规划编制工作组与专题组',[
   '规划编制工作组应负责业务数据总体组织、主题与分类字典、导入核查、追溯规则、分析判据、阶段检查及发布材料一致性。专题组应按分工维护对应章节、目标、指标和任务，核实原始依据，处理审查意见并配合跨专题追溯复核。',
   '业务责任人应对业务内容、关系含义和结论负责。不得将已导入、已保存或系统管理员操作成功视为业务内容已获确认。',
  ]),
  ('数据提供单位与审查主体',[
   '各业务单位、分子公司和相关职能部门应按统一模板报送需求、项目及评估数据，明确实际报送主体、统计期间、口径和证明资料，并负责问题补充核实。专家组、技术委员会及有关决策机构的意见和结论应按实际环节、轮次和被评版本记录。',
   '意见经办、处理确认及落实复核应按授权分工执行。业务记录中的真实执行人、确认人和日期不得用DOORS录入账号或系统最后修改时间替代。',
  ]),
  ('系统管理员与运维人员',[
   '系统管理员应依据批准的数据规则配置项目、正式模块、链接模块、属性类型、访问权限、历史及基线功能，并维护配置记录。运维人员应负责备份、恢复验证和系统可用性。管理员和运维人员不得代替业务责任人判断需求是否纳入、意见是否采纳或规划内容是否通过审查。',
  ]),
 ]),
 ('数据组织与设计原则',[
  ('统一权威来源',[
   '每项数据应确定唯一权威来源。规划目标、指标口径及任务安排以相应受控规划内容为准；项目主数据和当前状态以正式项目系统或台账为准；实际投入以财务口径为准；技术架构以TechArchi受控节点及快照为准。DOORS应保存规划管理所需内容及其引用，不替代外部专业系统的全部业务台账。',
  ]),
  ('属性关系与业务记录分工',[
   '自定义属性应服务于明确的识别、分类、分工、判断或统计用途，并明确维护主体和更新条件。对象自身的稳定特征使用对象属性；跨对象依据和承接关系使用原生链接；需要重复发生并独立留痕的活动使用业务记录；普通内容修改使用系统历史。',
   '不得因每次模块间业务交互新增一组对象属性。多轮评审、多次处理、多期目标和多项量值应通过新增相应对象扩展，不得设置“第一轮意见”“第二轮处理”等随次数增长的属性列。',
  ]),
  ('统一模板与按类型填写',[
   '同一类模块在导入、征求意见、送审和正式发布时应使用同一套最终字段模板，阶段差异通过业务记录、视图及原生基线表达。各对象只填写其类型适用的属性；章节对象不得被要求填写全部业务叶子对象字段。',
   'Object Heading应统一承载对象标题，Object Text应承载完整业务陈述。需求表述、意见原文、目标陈述和规划正文不得再建同义长文本属性重复维护；确需拆分以支持统计或评价的内容，应在配套字典中说明用途。',
  ]),
  ('复用系统能力与派生结果',[
   '模块和对象标识、层级、普通修改历史、权限及原生基线应复用DOORS能力。覆盖情况、意见闭环、目标偏差和发布成员等可从权威数据得到的信息，应采用受控视图或分析任务展示，原则上不设置第二套人工维护结果。',
   '不得用逗号分隔的对象编号列表代替原生业务链接。编号显示列仅可用于检索和对账，其对应关系应能够从原生链接恢复。',
  ]),
 ]),
 ('项目模块与对象管理',[
  ('项目与模块实例',[
   '应按规划周期组织项目或文件夹，并在其下配置第13章列明的M01至M09模块。科研指南应按年度建立实例；评估应按批次建立对象层级。相同模块模板的不同实例应具有可区分的名称和原生标识，不得以另建“正式稿模块”代替原模块基线。',
   '资料索引和业务活动记录可按规划周期集中管理，也可在数据规模或权限边界需要时分实例管理。分实例前应明确对象归属、跨实例链接和历史查询方法，避免形成互相覆盖的重复主数据。',
  ]),
  ('对象粒度与层级',[
   '一条需求应表达一个可独立识别和判断的要求；一条大纲对象应表达一个编写要点；目标、指标、重点任务及年度任务应独立建对象。规划文本应保留六章层级，指标下应分别建立基期和年度、阶段或期末目标，任务下应建立必要的年度任务和里程碑。',
   '一条指南对象应能够独立申报和评价，其多个成果指标应建成果评价要求子对象。一个科研项目应按源系统稳定编号唯一建对象。评估批次下应区分八类事实、指标实绩、度量值和调整建议，不得将多个无法独立追溯的事实合成一条。',
   '本规范所称年度指标目标，是M03中目标期间类型为年度的指标目标对象；阶段或期末目标按相同对象类型的期间属性区分。链接清单中的业务简称应映射到配套字典实际对象类型后执行校验。',
  ]),
  ('标识与内容变更',[
   '内部定位应采用DOORS原生模块与对象标识。实际发布文件已有目标、任务、指南或项目代码时，应同时保存该业务代码；代码在受控版本间应保持稳定。显示章节号随层级调整而变化，不得作为对象唯一标识。',
   '需求合并、内容废止和任务取消应保留原因、决定及替代关系。已经进入受控基线的业务对象不得通过物理清除方式掩盖历史；无业务价值的测试或误建数据，应在确认未被引用后按管理员受控清理程序处理。',
  ]),
 ]),
 ('属性类型与数据字典',[
  ('属性定义与维护责任',[
   '模块字段字典应逐项定义字段名称、含义、数据类型、适用对象、必填条件、取值范围、权威来源、维护责任及使用目的。规划周期、年度和归口部门等统一信息应在适当的模块或批次层维护，子对象通过上下文展示，不得要求重复填报。',
   '自定义字段的增加、删除、改名或含义变化，应由业务责任人说明必要性和影响，经规划编制工作组确认后由管理员配置。删除字段前应检查现有值、历史查询、导入映射、视图、链接分析和导出文件，不得仅因暂未显示即认定可删除。',
  ]),
  ('类型必填与枚举',[
   '应按实际业务选用String、Text、Integer、Real、Date和Enumeration等属性类型。组织、人员、主题、项目分类、单位、度量代码及统计维度应使用受控词表；多选枚举应明确允许的组合和统计方式。缺失数值应保持缺失，不得以零表示未知。',
   '同一模块内的同一属性只能按实际配置使用一个属性类型。M09业务结论应以合法值并集定义，并按照对象类型和业务环节校验允许子集；条件必填、对象类型限制及部分业务判断须通过经验证的检查工具或检查表落实，不得假定原生枚举自动完成全部规则。',
  ]),
  ('数值口径与时间',[
   '定量目标及实绩应保存为数值，并明确单位、统计范围、计算规则、比较方向和必要容差。区间目标应分别保存上下限，定性目标应保存可复核判据。比例应按配套字典统一采用0至1存储，显示百分比时不得改变实际含义。',
   '日期应区分业务发生、统计期间、数据截至、源快照和系统录入时间。经费统计应区分计划额、批准额、合同额和实际发生额；换算或汇总应保留原始资料、单位、汇率日期及规则。累计值、时点存量和比率不得直接跨期相加。',
  ]),
 ]),
 ('追溯关系管理',[
  ('关系语义与方向',[
   '原生链接应具有明确业务含义，按照第13章的关系方向、对象类型和基数配置。流程步骤前后相邻不构成自动建链依据；不同模块或同一模块内的对象均可在存在实际业务关系时建立链接。不得按同名、同主题或同一责任人批量推断业务关系。',
  ]),
  ('主追溯链路',[
   '应建立大纲至需求、规划至大纲、指南至规划、项目至指南及评估至规划的主链路。意见应关联实际被修订对象；项目级评估事实应关联科研项目。指南原则上应落实对应年度任务，同时可关联相关目标或技术方向；只链接总体方向不能代替年度任务承接检查。',
   '历史或非指南科研项目确无指南来源时，应保留经过确认的例外，并按实际落实关系直接关联规划任务或技术方向，不得为使链路完整而伪造指南来源。需求合并、需求冲突、任务支撑目标及产品依赖技术应使用各自关系类型。',
  ]),
  ('链接配置与核查',[
   '管理员应按正式模块实例配置链接模块和链接集配对，在DOORS支持且已验证的范围内采用默认或强制配对约束。相同源目标模块间存在多种关系语义时，应先验证配置能够按预期工作；对象类型、基数和业务充分性限制应另行校验，不得用一个宽泛配对代替全部检查。',
   '应检查链接端点、类型、方向、重复、失效、依据版本和内容充分性。链接复核记录应明确被复核关系类型及源、目标对象；一条复核记录只评价一条明确关系，批量检查可用活动或报告汇总。',
  ]),
 ]),
 ('来源导入与质量核查',[
  ('来源资料与引用',[
   '国家及行业政策、集团战略规划、公司部署讲话、历史评估问题和业务用户需求等资料，应在M08按具体版本登记标题、来源、日期、有效性及保存位置。相同资料有新版本时应新增版本对象，不得覆盖旧版本地址或内容而使既有引用失效。',
   '每条规划需求应通过M09来源引用定位至一个具体源版本和条款或记录，原文摘录保存在该引用对象，M01保存结构化表达。一条需求有多个来源时应分别建立引用。业务及年度需求应保留真实提出单位、人员和提出日期，不得以汇总文件发布信息代替。',
   '技术节点引用应包含TechArchi稳定节点编码、类型及可用地址，并关联对应架构快照。架构版本、统计规则和源快照日期应能够恢复，不得将本期技术地图统计数不加说明地用于不同版本的历史分析。',
  ]),
  ('导入与更新',[
   '正式导入前应确认模块模板、对象类型、层级、属性映射、编码、单位和源业务键，并先验证代表性数据。导入应保留来源批次，按稳定业务键执行新增或更新，不能以显示顺序、标题或行号作为唯一更新条件。',
   '更新已有数据前应明确是否允许修改其业务状态和受控内容，并保存必要的前后差异。重复运行同一导入任务不得产生重复业务对象或重复量值；导入失败时应隔离失败批次，确认影响范围后再恢复或重试。',
  ]),
  ('核查整改与例外',[
   '导入后应核对对象数量、内容与原文一致性、层级完整性、必填字段、单位口径、业务键和关系端点。评估数据还应核对统计范围、期间、可比性及证据来源。核查人、批次、问题、结论和整改复核应在M09留痕。',
   '来源无法恢复、关键内容失真、主链路缺失或关键统计口径不明的数据不得以一般例外直接确认发布。确需保留的不适用或暂不纳入事项，应明确理由、授权确认和后续处理；未解决问题不得在汇总中被显示为合格。',
  ]),
 ]),
 ('业务阶段数据控制',[
  ('编制策划',[
   '启动需求收集前，应明确规划周期、组织职责、专题分工、阶段进度和成果要求，完成本规范、模块模板、链接规则及权限配置。策划方案、工作组名单、专题分工表和配置验证记录应纳入受控资料或控制记录。',
  ]),
  ('需求收集与基线',[
   '应完成五类来源收集、文本结构化和导入质量核查，对需求维护主题、优先级及关键性判据，并逐条形成纳入、不纳入或合并决定。关键需求清单应由已确认的需求及有效决定生成；确认需求基线前，不得留有影响使用的来源或导入质量问题。',
  ]),
  ('大纲制定与审查',[
   '大纲条目应关联相应需求，并记录新增条目的确认依据。关键需求覆盖分析应识别充分、部分和未覆盖状态；仍在纳入范围内的关键需求未充分覆盖时，不得发布大纲基线。研讨审查意见、调整结果及获准的一般修改安排应能够追溯。',
  ]),
  ('规划编制与统稿',[
   'M03应完整组织发展基础与形势要求、总体要求、关键技术布局、重点产品开发、科技创新体系建设、规划实施保障六部分内容。主要指标应具有定义、来源、基期、目标和统计口径，重点任务应具有目标依据、时间、资源和成果要求。',
   '应建立规划至大纲的承接关系，核查新增内容、关键需求及重点技术方向的落实情况。规划征求意见稿基线应在承接性检查和必要调整后建立，并与本轮需求、大纲及分析依据协调一致。',
  ]),
  ('修订与两级评审',[
   '征求意见、一级评审及二级评审应分别记录实际活动、轮次和被评版本。处理意见时应更新相关内容和追溯关系，保留具体修改、理由及复核证据。实质性问题应按影响范围重新评审；一般修改按照已经确认的落实安排办理。',
   '形成送审稿前，应完成对应评审确认，核查意见处理和追溯复核结果，并建立送审基线。未确认的审查结论、未落实的实质性修改及未解决的关键承接问题不得以“系统已归档”代替关闭。',
  ]),
  ('审议与正式发布',[
   '上会议案、党委会前置研究意见、总经理办公会审议意见及印发文件应保留具体版本和关联。决策修改应反馈M04及M09处理，必要时复核受影响的大纲、指标、任务和链接。',
   '正式基线应与实际印发文本逐条核对一致，并记录发布文件、批准主体、日期和实际基线成员。正式规划发布后，应形成宣贯和任务分解成果，为年度指南及实施评估提供统一依据。',
  ]),
  ('年度科研指南',[
   '年度指南应以正式规划、年度任务、在研项目、年度需求、实施评估建议和投入预算为依据。每个指南条目应明确研究目标、范围、已有基础、预期增量、应用衔接及成果评价要求，并完成年度任务承接和重复性分析。',
   '指南征求意见、修订和评审应采用与规划一致的意见留痕原则。征求意见稿及正式稿分别建立相应用途的基线；正式基线应与发布文件一致。后续科研项目应按实际来源关联指南条目，不得将计划支持等同于已经立项。',
  ]),
  ('实施评估与滚动修编',[
   '年度、中期或总结评估应建立独立批次，明确期间、截至日、范围和所评规划及指南版本。应采集任务完成、科研项目、工程化应用、平台模块复用、人才梯队、重大科技成果、科研投入和质量攻关八类事实，完成核验后再用于分析。',
   '评估结论、偏差原因及调整建议应关联对应任务、指标和项目。一般偏差应反馈后续年度任务和指南安排；需要实质调整规划目标、重大方向或任务时，应形成修编需求并按相应程序处理。总结评估应保留周期收官所需的完整证据与历史版本。',
  ]),
 ]),
 ('业务记录与意见闭环',[
  ('记录触发与必要内容',[
   'M09仅记录需要独立举证的活动、决定、处理、复核、核查、分析、发布和来源或版本引用。普通浏览、编辑、保存及其他无需业务留痕的操作，不要求另建活动对象。业务记录应根据类型保存真实发生日期、执行主体、结论、理由和必要证据。',
   '记录状态应区分草拟与已确认；结论还应区分其业务含义。评审通过、意见采纳、核查合格和发布一致不得统一为一个无法解释的“通过”。关键结论应具有授权确认主体与确认日期。',
  ]),
  ('意见与处理复核',[
   'M04应保存原始意见、提出主体、日期、问题类别、影响等级及理由，并关联实际被评对象和来源活动。原始意见形成后不得用处理摘要覆盖原文；需要更正原始事实时应保留更正依据及历史。',
   '每条意见的每次处理应在M09建立独立处理记录，形成采纳、部分采纳、不采纳或合并处理结论并说明理由。处理记录应指向一条意见；一条意见需要分别决定的多个问题，应先按可独立处理的粒度拆分。',
   '落实复核记录应指向被复核的处理记录，明确已落实、未落实、无需修改已确认或批准后续落实等结论。是否关闭应根据有效处理、复核、复评及授权安排综合判定，不得只以存在一条处理记录或填写完成日期判定关闭。',
  ]),
  ('有效记录与替代',[
   '已确认的决定或处理结论需要改变时，应追加新记录，并通过LM20明确替代关系。是否被替代应从关系推导，不另行维护互相矛盾的替代状态。原记录及其依据应保留，不能覆盖后仅靠最后修改时间恢复批准理由。',
   '同一事项存在多个未相互替代且结论冲突的确认记录时，应显示为待解决并提请业务确认。查询程序不得自行以录入时间、修改时间或对象编号最大值选取有利结论。',
  ]),
 ]),
 ('版本基线与变更管理',[
  ('基线用途与定位',[
   '应按业务需要建立需求确认、大纲确认、规划征求意见、规划送审、规划正式、指南征求意见、指南正式和实施评估等用途的基线。基线号应使用DOORS实际值；人工工作版本、文件名和业务状态不得冒充原生基线号。',
   '版本引用应同时明确原生模块标识、实际基线号、引用角色及所属活动、发布记录或评估批次。仅记录“正式版”“最新版本”或不带模块身份的基线号，不能构成可恢复的版本依据。',
  ]),
  ('协调冻结与发布登记',[
   '需要保存模块间历史关系时，应采用经验证的DOORS基线集操作协调相关模块快照，并在关闭基线集后检查两端内容与链接。分别取基线、填写基线号或导出链接清单，不自动具备相同的原生历史追溯效果。',
   '发布前应核查内容、权限、主链路、意见落实及正式文件一致性；创建成功后应登记实际基线成员和证据，关闭本轮发布记录。基线号只能在创建成功后回填，事后补记应保存在工作版记录中，不得修改冻结内容。',
  ]),
  ('上游依据与历史恢复',[
   '年度指南和实施评估引用既有正式规划时，应保留该正式版本的实际身份。若为本轮协调冻结产生内容一致的快照，应明确其与原正式版本的对应关系，不得将新快照标称为原正式基线。',
   '分析和复核应读取所评版本中的目标、口径及内容，不能默认读取当前工作版。一个对象存在多个可能的依据版本而无法明确本次使用关系时，应停止自动判定；历史恢复路径应在配置验证和发布检查中实际验证。',
  ]),
  ('业务变更与疑似链接',[
   '需求、目标、指标、任务、指南或关键分类发生变化时，应登记业务依据，评估对上下游内容、意见、统计及版本的影响，经授权确认后在工作版实施，并按影响范围重新检查和取基线。一般文字纠错也应保留历史，不能借文字修改改变业务含义。',
   '应根据属性含义配置历史和Affect change dates等变更日期选项。疑似链接是影响复核提示，不能自动等同于关系错误；未出现疑似标志也不能证明所有业务影响均已消除。',
   '复核人应检查实际变更、源目标对象及所评版本，形成保持、补充、调整、删除或待处理结论；完成必要处理后方可清除相应疑似状态。不得以批量清除标志代替业务复核。',
  ]),
  ('模板与工具变更',[
   '字段、词表、对象类型、链接规则、导入程序和分析脚本应与业务模板同步受控。变更前应开展影响分析，在独立验证环境或可恢复副本中验证代表数据、空值、重复键、历史版本及统计边界，经确认后实施迁移并保留映射与验证结果。',
  ]),
 ]),
 ('分析统计与视图管理',[
  ('覆盖与承接分析',[
   '关键需求覆盖分母应为指定需求基线中已确认、适用且纳入的关键需求去重集合；分子应为经有效链接和内容复核确认充分覆盖的对象。部分覆盖、未覆盖及获准不纳入事项应分别展示，分母为零时应显示不适用。',
   '大纲承接与年度任务承接应分别使用对应上游受控对象集合。指南重复性分析应比较研究边界、已有基础、预期增量及在研项目截点，不能仅根据标题或链接数量判断不存在重复。',
  ]),
  ('指标与完成度评价',[
   '定量指标应按照不低于、不高于、等于、区间或批准的专用规则比较，等于判断应使用已确认的容差。定性指标应依据判据和证据确认。实际值减目标值可作为偏差，但正负号不直接代表优劣；不得对所有指标统一采用实际值除目标值。',
   '任务完成比例应具有里程碑、权重或其他已确认规则，不得以项目立项或验收事件简单替代规划任务完成。总体完成度只可在相同范围和有效权重下汇总；缺失、不可比或版本不明的数据应保持无法判定。',
  ]),
  ('事实量值与去重',[
   '评估事实应按批次、对象类型、统计对象编码及受控维度去重；度量值应在所属事实下按度量代码、量值角色和期间性质区分。人才期初与期末人数、经费计划与实际数、平台复用次数及改善前后数值，应分别保存结构化量值。',
   '人才类别、梯队层级、经费对象类别、经费类别和资金来源等已确定的统计维度应分别维护。其他需直接在DOORS筛选汇总的维度，应先按受控字典配置专属属性；不得通过解析自由文本或拼接名称冒充可靠统计。',
   '成果关联多个项目时应按成果稳定编号去重；项目级明细与方向级汇总不得混加。原始财务币种、合同凭证、汇率及其他源明细应在可恢复快照中保留，统一量值转换应能够追溯到源记录。',
  ]),
  ('视图与分析工具控制',[
   '应按角色配置需求纳入、覆盖承接、意见闭环、任务进展、指标实绩、来源追溯和正式发布等视图。派生结果应明确权威来源、版本、范围、计算规则及刷新条件，业务用户不得直接修改只读结果使其与依据不一致。',
   '采用DXL或导出分析实现的检查，应经过代表性数据和边界验证，并显示缺失、冲突、失败或过期状态。计算失败不得转为零问题或通过。使用人工检查表时应记录执行人和证据，不得宣称尚未配置的自动控制已经生效。',
  ]),
 ]),
 ('安全运维与档案管理',[
  ('访问控制与数据保护',[
   '应按维护、审查、确认发布和系统管理职责配置最小必要权限，分别控制模块内容、属性定义、链接规则和基线操作。人员岗位变化时应及时调整权限，使用共享账号形成无法辨认的业务确认记录不得作为有效确认依据。',
   '对外部台账和人才数据，应保存规划管理必要的汇总或事实信息，并遵守原系统访问和公司数据管理要求。文件保存位置应保证授权人员可访问、未授权人员不可访问；失效地址和权限变化应纳入检查。',
  ]),
  ('备份恢复与异常处置',[
   '运维人员应按公司策略建立备份和恢复安排，在重要基线发布、批量导入或重大配置变更前确认存在可恢复备份。应定期验证恢复后模块、链接、基线、属性类型及外部资料定位的完整性；仅确认备份文件生成不等同于恢复有效。',
   '发现数据丢失、误更新、关系批量异常或统计结果失真时，应暂停受影响操作，记录范围和已用版本，组织业务与技术人员核实后恢复或修正，并通知使用相关结果的责任方。不得仅重跑程序掩盖原始错误批次。',
  ]),
  ('归档交接与规范修订',[
   '阶段发布及规划周期收官时，应归档正式文件、原始依据、意见及处理复核、活动与批准记录、分析报告、实际基线成员、数据字典、工具版本和恢复说明。归档材料应能按业务对象及所评版本恢复追溯链路，保存期限依公司档案制度执行。',
   '规划编制工作组应组织数据质量和规则执行检查，科技管理部门负责协调本规范解释与修订。流程、系统或管理要求变化时，应同步评估规范、字段模板、链接清单及培训资料，不得未经确认直接变更既有受控口径。',
  ]),
 ]),
 ('配套配置清单',[
  ('模块配置',[
   '表1规定基础模块的业务职责及实例粒度。对象类型、最终自定义字段和按类型填写要求应使用配套优化字段模板；M08与M09分别承担来源资料和业务过程记录，不能重新混用为一个无明确归属的日志模块。',
   '@MODULE_TABLE',
  ]),
  ('链接配置',[
   '表2规定受控链接类型的方向及业务用途。具体正式模块实例配对、允许对象类型、必要基数与校验方法应在配置时验证。主链路及配套关系均应按业务实际建立，不能为满足统计数量机械补链。',
   '@LINK_TABLE',
  ]),
  ('配套字段文件与实施验证',[
   '配套字段文件应包含M01至M09最终字段表、对象填写规则、原生能力、派生视图、链接规则、基线用途及输入输出映射。实施时应核对其受控版本，保证字段精简后原始依据、审批责任和必要统计信息仍可恢复。',
   '配置完成后，应至少验证需求多来源、同一模块对多关系语义、多轮意见处理、记录替代冲突、历史基线读取、指标区间和零目标、量值缺失及重复导入等场景。验证通过后方可将对应自动控制作为正式使用条件。',
  ]),
 ]),
 ('参考资料',[
  ('业务与配置资料',[
   '科技发展规划业务流程《从科技需求到科技指南发布v0.4》；经批准的《科技发展规划编制策划方案》及公司科研管理制度；本规范配套《DOORS模块完整字段模板v0.4优化版》。',
  ]),
  ('系统功能参考',[
   '以下IBM官方资料用于核实DOORS属性、链接、基线及疑似链接机制。具体业务审批和数据检查要求按本规范及公司制度执行。',
   '@REF_ATTR','@REF_LINK','@REF_BASELINE','@REF_SUSPECT',
  ]),
 ]),
]

REFERENCES={
 '@REF_ATTR':('IBM DOORS Attributes','https://www.ibm.com/docs/en/engineering-lifecycle-management-suite/doors/9.7.2?topic=modules-attributes'),
 '@REF_LINK':('IBM DOORS Link modules linksets and linkset pairings','https://www.ibm.com/docs/en/engineering-lifecycle-management-suite/doors/9.7.2?topic=requirements-link-modules-linksets-linkset-pairings'),
 '@REF_BASELINE':('IBM DOORS Baseline set definitions and baseline sets','https://www.ibm.com/docs/en/engineering-lifecycle-management-suite/doors/9.7.2?topic=requirements-baseline-set-definitions-baseline-sets'),
 '@REF_SUSPECT':('IBM DOORS Suspect links and changed objects','https://www.ibm.com/docs/en/engineering-lifecycle-management-suite/doors/9.7.2?topic=data-suspect-links-changed-objects'),
}

def set_text(p,text):
    first=p.find('w:r',NS)
    rpr=deepcopy(first.find('w:rPr',NS)) if first is not None and first.find('w:rPr',NS) is not None else None
    for n in list(p):
        if n.tag!=q('pPr'):p.remove(n)
    run=E.SubElement(p,q('r'))
    if rpr is not None:run.append(rpr)
    E.SubElement(run,q('t')).text=text

def build():
    schema=json.loads(SCHEMA.read_text(encoding='utf-8'))
    contract=(SUPPORT/'artifact.md').read_text(encoding='utf-8')
    assert sha(REFERENCE.read_bytes()) in contract
    with ZipFile(REFERENCE) as z:
        blobs={n:z.read(n) for n in z.namelist()}
        root=E.fromstring(blobs['word/document.xml'])
        body=root.find('w:body',NS)
        original=list(body)
        title=deepcopy(original[0]);h_pattern=deepcopy(original[1]);p_pattern=deepcopy(original[2])
        table_pattern=deepcopy(next(n for n in original if n.tag==q('tbl')))
        sect=deepcopy(body.find('w:sectPr',NS))
        for n in list(body):body.remove(n)
        rels=E.fromstring(blobs['word/_rels/document.xml.rels'])
        existing_ids={x.get('Id') for x in rels}

        def paragraph(text,level=None,center=False):
            p=deepcopy(h_pattern if level is not None else p_pattern)
            pr=p.find('w:pPr',NS)
            if level is not None:
                pr.find('w:pStyle',NS).set(q('val'),'10' if level==0 else '2')
                num=pr.find('w:numPr',NS)
                if num is None:num=E.SubElement(pr,q('numPr'))
                for x in list(num):num.remove(x)
                E.SubElement(num,q('ilvl')).set(q('val'),str(level))
                E.SubElement(num,q('numId')).set(q('val'),'10')
            else:
                for name in ['keepNext','keepLines','pageBreakBefore','widowControl']:
                    x=pr.find('w:'+name,NS)
                    if x is not None:pr.remove(x)
                E.SubElement(pr,q('widowControl'))
            if center:
                jc=pr.find('w:jc',NS)
                if jc is None:jc=E.SubElement(pr,q('jc'))
                jc.set(q('val'),'center')
                ind=pr.find('w:ind',NS)
                if ind is not None:ind.set(q('firstLine'),'0');ind.set(q('firstLineChars'),'0')
                E.SubElement(pr,q('keepNext'))
            set_text(p,text)
            body.append(p)
            return p

        def table(headers,rows,widths):
            t=deepcopy(table_pattern)
            tpl_rows=t.findall('w:tr',NS)
            header_cell=deepcopy(tpl_rows[0].find('w:tc',NS))
            body_cell=deepcopy(tpl_rows[1].find('w:tc',NS))
            props=t.find('w:tblPr',NS)
            for tag in ['tblpPr','tblInd','tblOverlap']:
                node=props.find('w:'+tag,NS)
                if node is not None:props.remove(node)
            tw=props.find('w:tblW',NS)
            if tw is None:tw=E.SubElement(props,q('tblW'))
            tw.set(q('w'),str(sum(widths)));tw.set(q('type'),'dxa')
            layout=props.find('w:tblLayout',NS)
            if layout is None:layout=E.SubElement(props,q('tblLayout'))
            layout.set(q('type'),'fixed')
            borders=props.find('w:tblBorders',NS)
            if borders is None:borders=E.SubElement(props,q('tblBorders'))
            for n in list(borders):borders.remove(n)
            for edge in ['top','left','bottom','right','insideH','insideV']:
                b=E.SubElement(borders,q(edge));b.set(q('val'),'single');b.set(q('sz'),'4');b.set(q('color'),'808080')
            margins=props.find('w:tblCellMar',NS)
            if margins is None:margins=E.SubElement(props,q('tblCellMar'))
            for n in list(margins):margins.remove(n)
            for side,val in [('top',70),('bottom',70),('left',90),('right',90)]:
                m=E.SubElement(margins,q(side));m.set(q('w'),str(val));m.set(q('type'),'dxa')
            grid=t.find('w:tblGrid',NS)
            for n in list(grid):grid.remove(n)
            for width in widths:E.SubElement(grid,q('gridCol')).set(q('w'),str(width))
            for n in t.findall('w:tr',NS):t.remove(n)
            for ridx,values in enumerate([headers]+rows):
                tr=E.SubElement(t,q('tr'));trpr=E.SubElement(tr,q('trPr'))
                if ridx==0:E.SubElement(trpr,q('tblHeader'))
                E.SubElement(trpr,q('cantSplit'))
                for i,value in enumerate(values):
                    cell=deepcopy(header_cell if ridx==0 else body_cell)
                    tcpr=cell.find('w:tcPr',NS)
                    for tag in ['gridSpan','vMerge','hMerge','shd','tcW']:
                        for node in tcpr.findall('w:'+tag,NS):tcpr.remove(node)
                    w=E.SubElement(tcpr,q('tcW'));w.set(q('w'),str(widths[i]));w.set(q('type'),'dxa')
                    if ridx==0:
                        shd=E.SubElement(tcpr,q('shd'));shd.set(q('fill'),'D9D9D9');shd.set(q('val'),'clear')
                    va=tcpr.find('w:vAlign',NS)
                    if va is None:va=E.SubElement(tcpr,q('vAlign'))
                    va.set(q('val'),'center')
                    p=deepcopy(cell.find('w:p',NS))
                    for n in list(cell):
                        if n.tag!=q('tcPr'):cell.remove(n)
                    pr=p.find('w:pPr',NS)
                    if pr is None:pr=E.SubElement(p,q('pPr'))
                    for n in list(pr):
                        if n.tag in {q('numPr'),q('tabs'),q('keepNext'),q('ind'),q('spacing'),q('jc'),q('pStyle')}:pr.remove(n)
                    ind=E.SubElement(pr,q('ind'));ind.set(q('firstLine'),'0');ind.set(q('firstLineChars'),'0')
                    spacing=E.SubElement(pr,q('spacing'));spacing.set(q('before'),'0');spacing.set(q('after'),'0');spacing.set(q('line'),'260');spacing.set(q('lineRule'),'auto')
                    E.SubElement(pr,q('jc')).set(q('val'),'center' if ridx==0 or i==0 else 'left')
                    set_text(p,str(value))
                    cell.append(p);tr.append(cell)
            body.append(t)

        def hyperlink(key):
            label,url=REFERENCES[key]
            p=paragraph('')
            for n in list(p):
                if n.tag!=q('pPr'):p.remove(n)
            rid='rIdSpecRef'+str(len(rels)+1)
            assert rid not in existing_ids
            rel=E.SubElement(rels,'{'+P+'}Relationship')
            rel.set('Id',rid);rel.set('Type',R+'/hyperlink');rel.set('Target',url);rel.set('TargetMode','External')
            link=E.SubElement(p,q('hyperlink'));link.set('{'+R+'}id',rid)
            run=E.SubElement(link,q('r'));E.SubElement(run,q('t')).text=label

        set_text(title,'DOORS系统科技发展规划数据管理规范')
        body.append(title)
        module_notes={
            'M01':'一条独立需求一对象；来源原文及条款经M09关联M08具体版本。',
            'M02':'章节与主题下逐条管理大纲要点；需求依据由原生链接表达。',
            'M03':'六章正文与目标、指标、任务独立对象；年度目标和任务按层级分解。',
            'M04':'一条原始意见一对象；多次处理与复核另建M09记录。',
            'M05':'按年度建实例；指南条目与多个成果评价要求分别建对象。',
            'M06':'以外部稳定项目编号唯一建对象；历期实施和资金事实归M07。',
            'M07':'批次下组织八类事实、指标实绩、度量值及调整建议，保留历史批次。',
            'M08':'一份受控资料一个版本一对象，保存来源、日期、有效性和位置。',
            'M09':'一次需独立举证的活动、决定、处理、复核或引用一记录。',
        }
        for h1,subs in CHAPTERS:
            paragraph(h1,0)
            for h2,paras in subs:
                paragraph(h2,1)
                for text in paras:
                    if text=='@MODULE_TABLE':
                        paragraph('表1 模块配置及对象粒度',center=True)
                        table(['编号','模块名称','对象粒度及职责'],[[m['id'],m['name'],module_notes[m['id']]] for m in schema['modules']],[700,2550,6100])
                    elif text=='@LINK_TABLE':
                        paragraph('表2 原生链接配置清单',center=True)
                        link_rows=[]
                        for x in schema['links']:
                            endpoints=x[2]+' → '+x[3]
                            if x[0]=='LM05':endpoints='M07任务进展、指标实绩或调整建议 → M03对应任务、指标或指标目标'
                            if x[0]=='LM11':endpoints='M03重点任务或年度任务 → M03主要指标或年度指标目标'
                            link_rows.append([x[0],x[1],endpoints])
                        table(['编号','关系名称','源对象至目标对象'],link_rows,[1000,2500,5850])
                    elif text in REFERENCES:hyperlink(text)
                    else:paragraph(text)
        body.append(sect)
        blobs['word/document.xml']=E.tostring(root,xml_declaration=True,encoding='UTF-8',standalone=True)
        blobs['word/_rels/document.xml.rels']=E.tostring(rels,xml_declaration=True,encoding='UTF-8',standalone=True)
        settings=E.fromstring(blobs['word/settings.xml'])
        up=settings.find('w:updateFields',NS)
        if up is None:up=E.SubElement(settings,q('updateFields'))
        up.set(q('val'),'true')
        blobs['word/settings.xml']=E.tostring(settings,xml_declaration=True,encoding='UTF-8',standalone=True)
        core=E.fromstring(blobs['docProps/core.xml']);dc='http://purl.org/dc/elements/1.1/'
        for prop,val in [('title','DOORS系统科技发展规划数据管理规范'),('subject','')]:
            x=core.find('{'+dc+'}'+prop)
            if x is None:x=E.SubElement(core,'{'+dc+'}'+prop)
            x.text=val
        blobs['docProps/core.xml']=E.tostring(core,xml_declaration=True,encoding='UTF-8',standalone=True)
        with ZipFile(FINAL,'w') as out:
            for i in z.infolist():out.writestr(i,blobs[i.filename])
    manifest={'reference_sha256':sha(REFERENCE.read_bytes()),'source_sha256':sha(SOURCE.read_bytes()),
              'schema_sha256':sha(SCHEMA.read_bytes()),'final_sha256':sha(FINAL.read_bytes()),
              'chapters':len(CHAPTERS),'subsections':sum(len(x[1]) for x in CHAPTERS),'module_rows':len(schema['modules']),
              'link_rows':len(schema['links']),'screenshot_policy':'sample only, per explicit user request'}
    (SUPPORT/'build_manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(manifest,ensure_ascii=False))
    print(str(FINAL))

if __name__=='__main__':build()
