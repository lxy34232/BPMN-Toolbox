"""生成分层透视示例 BPMN 2.0 流程（examples/*.bpmn）及离线示例包（viewer/examples.js）。"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES_DIR = ROOT / "examples"
VIEWER_EXAMPLES_JS = ROOT / "bpmn2graphml" / "viewer" / "examples.js"

BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL"
BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI"
DC_NS = "http://www.omg.org/spec/DD/20100524/DC"
DI_NS = "http://www.omg.org/spec/DD/20100524/DI"
B2G_NS = "https://github.com/lxy34232/BPMN2GraphML/properties"


@dataclass
class NodeSpec:
    id: str
    kind: str
    name: str
    x: float
    y: float
    w: float
    h: float
    props: dict[str, list[str]] = field(default_factory=dict)
    extra_attrs: dict[str, str] = field(default_factory=dict)
    is_expanded: bool | None = None
    label_bounds: tuple[float, float, float, float] | None = None
    sub_plan: PlaneSpec | None = None


@dataclass
class EdgeSpec:
    id: str
    source: str
    target: str
    waypoints: list[tuple[float, float]]
    name: str = ""
    label_bounds: tuple[float, float, float, float] | None = None


@dataclass
class PlaneSpec:
    element_id: str
    nodes: list[NodeSpec]
    edges: list[EdgeSpec]
    name: str = ""


def _esc(text: str) -> str:
    return escape(text, {'"': "&quot;", "'": "&apos;"})


def _props_xml(props: dict[str, list[str]], indent: str) -> str:
    if not props:
        return ""
    lines = [f"{indent}<bpmn:extensionElements>", f"{indent}  <b2g:properties>"]
    for key, values in props.items():
        for val in values:
            lines.append(f'{indent}    <b2g:property name="{_esc(key)}" value="{_esc(val)}"/>')
    lines.extend([f"{indent}  </b2g:properties>", f"{indent}</bpmn:extensionElements>"])
    return "\n".join(lines) + "\n"


def _render_flow_contents(plane: PlaneSpec, indent: str) -> str:
    incoming: dict[str, list[str]] = {}
    outgoing: dict[str, list[str]] = {}
    for edge in plane.edges:
        outgoing.setdefault(edge.source, []).append(edge.id)
        incoming.setdefault(edge.target, []).append(edge.id)

    parts: list[str] = []
    for node in plane.nodes:
        attrs = [f'id="{_esc(node.id)}"']
        if node.name:
            attrs.append(f'name="{_esc(node.name)}"')
        for k, v in node.extra_attrs.items():
            attrs.append(f'{k}="{_esc(v)}"')
        attr_str = " ".join(attrs)
        body = _props_xml(node.props, indent + "  ")
        for fid in incoming.get(node.id, []):
            body += f"{indent}  <bpmn:incoming>{_esc(fid)}</bpmn:incoming>\n"
        for fid in outgoing.get(node.id, []):
            body += f"{indent}  <bpmn:outgoing>{_esc(fid)}</bpmn:outgoing>\n"
        if node.sub_plan is not None:
            body += _render_flow_contents(node.sub_plan, indent + "  ")
        if body:
            parts.append(f"{indent}<bpmn:{node.kind} {attr_str}>\n{body}{indent}</bpmn:{node.kind}>")
        else:
            parts.append(f"{indent}<bpmn:{node.kind} {attr_str}/>")

    for edge in plane.edges:
        name_attr = f' name="{_esc(edge.name)}"' if edge.name else ""
        parts.append(
            f'{indent}<bpmn:sequenceFlow id="{_esc(edge.id)}" '
            f'sourceRef="{_esc(edge.source)}" targetRef="{_esc(edge.target)}"{name_attr}/>'
        )
    return "\n".join(parts) + "\n"


def _collect_sub_planes(plane: PlaneSpec, out: list[PlaneSpec]) -> None:
    for node in plane.nodes:
        if node.sub_plan is not None:
            out.append(node.sub_plan)
            _collect_sub_planes(node.sub_plan, out)


def _render_diagram(plane: PlaneSpec, index: int) -> str:
    lines = [
        f'  <bpmndi:BPMNDiagram id="BPMNDiagram_{index}">',
        f'    <bpmndi:BPMNPlane id="BPMNPlane_{plane.element_id}" bpmnElement="{_esc(plane.element_id)}">',
    ]
    for node in plane.nodes:
        extra = ""
        if node.kind == "exclusiveGateway":
            extra += ' isMarkerVisible="true"'
        if node.is_expanded is not None:
            extra += f' isExpanded="{"true" if node.is_expanded else "false"}"'
        lines.append(
            f'      <bpmndi:BPMNShape id="{_esc(node.id)}_di" bpmnElement="{_esc(node.id)}"{extra}>'
        )
        lines.append(
            f'        <dc:Bounds x="{node.x:g}" y="{node.y:g}" width="{node.w:g}" height="{node.h:g}"/>'
        )
        if node.label_bounds:
            lx, ly, lw, lh = node.label_bounds
            lines.append("        <bpmndi:BPMNLabel>")
            lines.append(f'          <dc:Bounds x="{lx:g}" y="{ly:g}" width="{lw:g}" height="{lh:g}"/>')
            lines.append("        </bpmndi:BPMNLabel>")
        lines.append("      </bpmndi:BPMNShape>")

    for edge in plane.edges:
        lines.append(f'      <bpmndi:BPMNEdge id="{_esc(edge.id)}_di" bpmnElement="{_esc(edge.id)}">')
        for wx, wy in edge.waypoints:
            lines.append(f'        <di:waypoint x="{wx:g}" y="{wy:g}"/>')
        if edge.label_bounds:
            lx, ly, lw, lh = edge.label_bounds
            lines.append("        <bpmndi:BPMNLabel>")
            lines.append(f'          <dc:Bounds x="{lx:g}" y="{ly:g}" width="{lw:g}" height="{lh:g}"/>')
            lines.append("        </bpmndi:BPMNLabel>")
        lines.append("      </bpmndi:BPMNEdge>")

    lines.extend(["    </bpmndi:BPMNPlane>", "  </bpmndi:BPMNDiagram>"])
    return "\n".join(lines)


def render_definitions(
    doc_id: str,
    main_plane: PlaneSpec,
    extra_processes: list[PlaneSpec] | None = None,
) -> str:
    extra_processes = extra_processes or []
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        f'<bpmn:definitions xmlns:bpmn="{BPMN_NS}"',
        f'    xmlns:bpmndi="{BPMNDI_NS}"',
        f'    xmlns:dc="{DC_NS}"',
        f'    xmlns:di="{DI_NS}"',
        f'    xmlns:b2g="{B2G_NS}"',
        f'    id="{_esc(doc_id)}" targetNamespace="https://lxy34232.github.io/BPMN-Toolbox/examples">',
    ]
    for proc in [main_plane, *extra_processes]:
        lines.append(
            f'  <bpmn:process id="{_esc(proc.element_id)}" name="{_esc(proc.name)}" isExecutable="false">'
        )
        lines.append(_render_flow_contents(proc, "    ").rstrip("\n"))
        lines.append("  </bpmn:process>")

    all_planes: list[PlaneSpec] = [main_plane]
    _collect_sub_planes(main_plane, all_planes)
    for proc in extra_processes:
        all_planes.append(proc)
        _collect_sub_planes(proc, all_planes)

    for idx, plane in enumerate(all_planes, start=1):
        lines.append(_render_diagram(plane, idx))

    lines.append("</bpmn:definitions>\n")
    return "\n".join(lines)


def build_product_lifecycle_xml() -> str:
    """示例 1：智能产品研发与发布全流程（3 层嵌套，含 SubProcess + CallActivity）。"""
    # --- L3-A：安全与合规专项评审 ---
    l3_sec = PlaneSpec(
        element_id="L2A_Sub_Sec",
        name="安全与合规专项评审",
        nodes=[
            NodeSpec("L3S_Start", "startEvent", "提交评审", 40, 122, 36, 36,
                     {"负责部门": ["安全合规部"], "风险等级": ["高"]},
                     label_bounds=(26, 164, 64, 18)),
            NodeSpec("L3S_Threat", "userTask", "威胁建模与攻击面分析", 136, 102, 130, 76,
                     {"负责部门": ["安全合规部"], "信息系统": ["安全评估平台"], "风险等级": ["高"], "交付物": ["威胁模型报告"]}),
            NodeSpec("L3S_Privacy", "businessRuleTask", "数据隐私与合规校验", 326, 102, 130, 76,
                     {"负责部门": ["安全合规部"], "信息系统": ["合规规则引擎"], "风险等级": ["高"], "交付物": ["合规检查清单"]}),
            NodeSpec("L3S_GW", "exclusiveGateway", "风险可控？", 516, 115, 50, 50,
                     {"负责部门": ["安全合规部"], "风险等级": ["高"]},
                     label_bounds=(504, 88, 74, 18)),
            NodeSpec("L3S_Fix", "userTask", "补充加密与鉴权方案", 326, 232, 130, 76,
                     {"负责部门": ["研发部"], "信息系统": ["架构文档库"], "风险等级": ["中"], "交付物": ["安全加固设计"]}),
            NodeSpec("L3S_End", "endEvent", "准入通过", 640, 122, 36, 36,
                     {"负责部门": ["安全合规部"], "交付物": ["安全准入结论"]},
                     label_bounds=(626, 164, 64, 18)),
        ],
        edges=[
            EdgeSpec("F_L3S_1", "L3S_Start", "L3S_Threat", [(76, 140), (136, 140)]),
            EdgeSpec("F_L3S_2", "L3S_Threat", "L3S_Privacy", [(266, 140), (326, 140)]),
            EdgeSpec("F_L3S_3", "L3S_Privacy", "L3S_GW", [(456, 140), (516, 140)]),
            EdgeSpec("F_L3S_Pass", "L3S_GW", "L3S_End", [(566, 140), (640, 140)],
                     name="通过", label_bounds=(585, 120, 34, 18)),
            EdgeSpec("F_L3S_Fail", "L3S_GW", "L3S_Fix",
                     [(541, 165), (541, 270), (456, 270)],
                     name="需加固", label_bounds=(548, 206, 46, 18)),
            EdgeSpec("F_L3S_Loop", "L3S_Fix", "L3S_Threat",
                     [(326, 270), (201, 270), (201, 178)],
                     name="复审", label_bounds=(244, 248, 34, 18)),
        ],
    )

    # --- L2-A：方案设计与架构评审 ---
    l2_design = PlaneSpec(
        element_id="L1_Sub_Design",
        name="方案设计与架构评审",
        nodes=[
            NodeSpec("L2A_Start", "startEvent", "启动设计", 40, 102, 36, 36,
                     {"负责部门": ["产品部"]},
                     label_bounds=(26, 144, 64, 18)),
            NodeSpec("L2A_PRD", "userTask", "编写 PRD 与交互原型", 136, 82, 130, 76,
                     {"负责部门": ["产品部"], "信息系统": ["需求平台", "设计协作平台"], "交付物": ["PRD 文档"], "风险等级": ["低"]}),
            NodeSpec("L2A_Arch", "userTask", "技术架构与接口设计", 326, 82, 130, 76,
                     {"负责部门": ["研发部"], "信息系统": ["架构文档库"], "交付物": ["架构方案书"], "风险等级": ["中"]}),
            NodeSpec("L2A_Sub_Sec", "subProcess", "安全与合规专项评审", 516, 78, 148, 84,
                     {"负责部门": ["安全合规部"], "信息系统": ["安全评估平台"], "风险等级": ["高"], "交付物": ["安全准入结论"]},
                     is_expanded=False, sub_plan=l3_sec),
            NodeSpec("L2A_Signoff", "manualTask", "架构委员会评审签批", 724, 82, 130, 76,
                     {"负责部门": ["架构委员会"], "信息系统": ["OA 审批"], "交付物": ["评审纪要"], "风险等级": ["中"]}),
            NodeSpec("L2A_End", "endEvent", "设计冻结", 914, 102, 36, 36,
                     {"负责部门": ["产品部"]},
                     label_bounds=(900, 144, 64, 18)),
        ],
        edges=[
            EdgeSpec("F_L2A_1", "L2A_Start", "L2A_PRD", [(76, 120), (136, 120)]),
            EdgeSpec("F_L2A_2", "L2A_PRD", "L2A_Arch", [(266, 120), (326, 120)]),
            EdgeSpec("F_L2A_3", "L2A_Arch", "L2A_Sub_Sec", [(456, 120), (516, 120)]),
            EdgeSpec("F_L2A_4", "L2A_Sub_Sec", "L2A_Signoff", [(664, 120), (724, 120)]),
            EdgeSpec("F_L2A_5", "L2A_Signoff", "L2A_End", [(854, 120), (914, 120)]),
        ],
    )

    # --- L3-B：自动化测试与性能压测 ---
    l3_qa = PlaneSpec(
        element_id="L2B_Sub_QA",
        name="自动化测试与性能压测",
        nodes=[
            NodeSpec("L3Q_Start", "startEvent", "触发流水线", 40, 132, 36, 36,
                     {"负责部门": ["测试部"], "信息系统": ["GitLab CI"]},
                     label_bounds=(22, 174, 72, 18)),
            NodeSpec("L3Q_Split", "parallelGateway", "", 130, 125, 50, 50,
                     {"负责部门": ["测试部"]}),
            NodeSpec("L3Q_Unit", "serviceTask", "单元测试与接口回归", 240, 52, 130, 76,
                     {"负责部门": ["测试部"], "信息系统": ["GitLab CI"], "风险等级": ["低"], "交付物": ["单测覆盖率报告"]}),
            NodeSpec("L3Q_Load", "serviceTask", "高并发性能压测", 240, 172, 130, 76,
                     {"负责部门": ["测试部"], "信息系统": ["压测平台"], "风险等级": ["高"], "交付物": ["性能基准报告"]}),
            NodeSpec("L3Q_SecScan", "serviceTask", "依赖漏洞与镜像扫描", 430, 52, 130, 76,
                     {"负责部门": ["安全合规部"], "信息系统": ["安全评估平台", "GitLab CI"], "风险等级": ["高"], "交付物": ["SBOM 扫描报告"]}),
            NodeSpec("L3Q_Join", "parallelGateway", "", 616, 125, 50, 50,
                     {"负责部门": ["测试部"]}),
            NodeSpec("L3Q_Report", "businessRuleTask", "生成质量门禁报告", 726, 112, 130, 76,
                     {"负责部门": ["测试部"], "信息系统": ["质量看板"], "风险等级": ["中"], "交付物": ["质量准出报告"]}),
            NodeSpec("L3Q_End", "endEvent", "门禁完成", 916, 132, 36, 36,
                     {"负责部门": ["测试部"]},
                     label_bounds=(902, 174, 64, 18)),
        ],
        edges=[
            EdgeSpec("F_L3Q_1", "L3Q_Start", "L3Q_Split", [(76, 150), (130, 150)]),
            EdgeSpec("F_L3Q_2", "L3Q_Split", "L3Q_Unit", [(155, 125), (155, 90), (240, 90)]),
            EdgeSpec("F_L3Q_3", "L3Q_Split", "L3Q_Load", [(155, 175), (155, 210), (240, 210)]),
            EdgeSpec("F_L3Q_4", "L3Q_Unit", "L3Q_SecScan", [(370, 90), (430, 90)]),
            EdgeSpec("F_L3Q_5", "L3Q_SecScan", "L3Q_Join", [(560, 90), (641, 90), (641, 125)]),
            EdgeSpec("F_L3Q_6", "L3Q_Load", "L3Q_Join", [(370, 210), (641, 210), (641, 175)]),
            EdgeSpec("F_L3Q_7", "L3Q_Join", "L3Q_Report", [(666, 150), (726, 150)]),
            EdgeSpec("F_L3Q_8", "L3Q_Report", "L3Q_End", [(856, 150), (916, 150)]),
        ],
    )

    # --- L2-B：迭代研发与质量门禁 ---
    l2_dev = PlaneSpec(
        element_id="L1_Sub_Dev",
        name="迭代研发与质量门禁",
        nodes=[
            NodeSpec("L2B_Start", "startEvent", "进入开发", 40, 132, 36, 36,
                     {"负责部门": ["研发部"]},
                     label_bounds=(26, 174, 64, 18)),
            NodeSpec("L2B_Split", "parallelGateway", "", 130, 125, 50, 50,
                     {"负责部门": ["研发部"]}),
            NodeSpec("L2B_FE", "userTask", "前端页面与交互开发", 240, 52, 130, 76,
                     {"负责部门": ["研发部"], "信息系统": ["GitLab CI"], "风险等级": ["低"], "交付物": ["前端构建包"]}),
            NodeSpec("L2B_BE", "userTask", "后端服务与接口实现", 240, 172, 130, 76,
                     {"负责部门": ["研发部"], "信息系统": ["GitLab CI"], "风险等级": ["中"], "交付物": ["服务端镜像"]}),
            NodeSpec("L2B_Join", "parallelGateway", "", 426, 125, 50, 50,
                     {"负责部门": ["研发部"]}),
            NodeSpec("L2B_CR", "manualTask", "代码审查与静态扫描", 536, 112, 130, 76,
                     {"负责部门": ["研发部"], "信息系统": ["GitLab CI"], "风险等级": ["中"], "交付物": ["CR 签核记录"]}),
            NodeSpec("L2B_Sub_QA", "subProcess", "自动化测试与性能压测", 726, 108, 148, 84,
                     {"负责部门": ["测试部"], "信息系统": ["GitLab CI", "压测平台"], "风险等级": ["高"], "交付物": ["质量准出报告"]},
                     is_expanded=False, sub_plan=l3_qa),
            NodeSpec("L2B_End", "endEvent", "候选包就绪", 934, 132, 36, 36,
                     {"负责部门": ["研发部"], "交付物": ["Release Candidate"]},
                     label_bounds=(916, 174, 72, 18)),
        ],
        edges=[
            EdgeSpec("F_L2B_1", "L2B_Start", "L2B_Split", [(76, 150), (130, 150)]),
            EdgeSpec("F_L2B_2", "L2B_Split", "L2B_FE", [(155, 125), (155, 90), (240, 90)]),
            EdgeSpec("F_L2B_3", "L2B_Split", "L2B_BE", [(155, 175), (155, 210), (240, 210)]),
            EdgeSpec("F_L2B_4", "L2B_FE", "L2B_Join", [(370, 90), (451, 90), (451, 125)]),
            EdgeSpec("F_L2B_5", "L2B_BE", "L2B_Join", [(370, 210), (451, 210), (451, 175)]),
            EdgeSpec("F_L2B_6", "L2B_Join", "L2B_CR", [(476, 150), (536, 150)]),
            EdgeSpec("F_L2B_7", "L2B_CR", "L2B_Sub_QA", [(666, 150), (726, 150)]),
            EdgeSpec("F_L2B_8", "L2B_Sub_QA", "L2B_End", [(874, 150), (934, 150)]),
        ],
    )

    # --- L2-C：独立 Process（通过 CallActivity 调用）灰度发布与上线验收 ---
    proc_release = PlaneSpec(
        element_id="Process_ReleaseSub",
        name="灰度发布与上线验收",
        nodes=[
            NodeSpec("L2C_Start", "startEvent", "创建发布单", 40, 122, 36, 36,
                     {"负责部门": ["运维部"], "信息系统": ["发布平台"]},
                     label_bounds=(22, 164, 72, 18)),
            NodeSpec("L2C_Change", "manualTask", "变更审批与窗口确认", 136, 102, 130, 76,
                     {"负责部门": ["运维部"], "信息系统": ["OA 审批"], "风险等级": ["高"], "交付物": ["变更审批单"]}),
            NodeSpec("L2C_Canary", "serviceTask", "5% 流量灰度部署", 326, 102, 130, 76,
                     {"负责部门": ["运维部"], "信息系统": ["发布平台"], "风险等级": ["高"]}),
            NodeSpec("L2C_Check", "exclusiveGateway", "核心指标正常？", 516, 115, 50, 50,
                     {"负责部门": ["运维部"], "信息系统": ["监控平台"], "风险等级": ["高"]},
                     label_bounds=(494, 86, 94, 18)),
            NodeSpec("L2C_Full", "serviceTask", "全量切换与健康检查", 636, 102, 130, 76,
                     {"负责部门": ["运维部"], "信息系统": ["发布平台", "监控平台"], "风险等级": ["中"]}),
            NodeSpec("L2C_Accept", "userTask", "业务验收与签收", 826, 102, 130, 76,
                     {"负责部门": ["产品部"], "信息系统": ["需求平台"], "交付物": ["上线验收单"], "风险等级": ["低"]}),
            NodeSpec("L2C_End", "endEvent", "发布成功", 1016, 122, 36, 36,
                     {"负责部门": ["运维部"]},
                     label_bounds=(1002, 164, 64, 18)),
            NodeSpec("L2C_Rollback", "serviceTask", "自动一键回滚并告警", 636, 232, 130, 76,
                     {"负责部门": ["运维部"], "信息系统": ["发布平台", "监控平台"], "风险等级": ["高"], "交付物": ["故障复盘单"]}),
            NodeSpec("L2C_EndFail", "endEvent", "发布中止", 826, 252, 36, 36,
                     {"负责部门": ["运维部"]},
                     label_bounds=(812, 294, 64, 18)),
        ],
        edges=[
            EdgeSpec("F_L2C_1", "L2C_Start", "L2C_Change", [(76, 140), (136, 140)]),
            EdgeSpec("F_L2C_2", "L2C_Change", "L2C_Canary", [(266, 140), (326, 140)]),
            EdgeSpec("F_L2C_3", "L2C_Canary", "L2C_Check", [(456, 140), (516, 140)]),
            EdgeSpec("F_L2C_Ok", "L2C_Check", "L2C_Full", [(566, 140), (636, 140)],
                     name="正常", label_bounds=(584, 120, 34, 18)),
            EdgeSpec("F_L2C_Fail", "L2C_Check", "L2C_Rollback",
                     [(541, 165), (541, 270), (636, 270)],
                     name="指标异常", label_bounds=(548, 212, 58, 18)),
            EdgeSpec("F_L2C_5", "L2C_Full", "L2C_Accept", [(766, 140), (826, 140)]),
            EdgeSpec("F_L2C_6", "L2C_Accept", "L2C_End", [(956, 140), (1016, 140)]),
            EdgeSpec("F_L2C_7", "L2C_Rollback", "L2C_EndFail", [(766, 270), (826, 270)]),
        ],
    )

    # --- L1 顶层端到端流程 ---
    l1_main = PlaneSpec(
        element_id="Process_ProductLifecycle",
        name="智能产品研发与发布全流程",
        nodes=[
            NodeSpec("L1_Start", "startEvent", "需求提出", 60, 142, 36, 36,
                     {"负责部门": ["产品部"], "风险等级": ["低"]},
                     label_bounds=(46, 184, 64, 18)),
            NodeSpec("L1_Intake", "userTask", "需求立项与价值评估", 156, 122, 130, 76,
                     {"负责部门": ["产品部"], "信息系统": ["需求平台"], "风险等级": ["低"], "交付物": ["立项审批单"]}),
            NodeSpec("L1_Sub_Design", "subProcess", "方案设计与架构评审", 352, 118, 148, 84,
                     {"负责部门": ["产品部", "研发部"], "信息系统": ["架构文档库"], "风险等级": ["高"], "交付物": ["冻结设计方案"]},
                     is_expanded=False, sub_plan=l2_design),
            NodeSpec("L1_Sub_Dev", "subProcess", "迭代研发与质量门禁", 566, 118, 148, 84,
                     {"负责部门": ["研发部", "测试部"], "信息系统": ["GitLab CI"], "风险等级": ["高"], "交付物": ["发布候选包"]},
                     is_expanded=False, sub_plan=l2_dev),
            NodeSpec("L1_GW_Ready", "exclusiveGateway", "达到发布标准？", 780, 135, 50, 50,
                     {"负责部门": ["测试部"], "信息系统": ["质量看板"], "风险等级": ["高"]},
                     label_bounds=(758, 106, 94, 18)),
            NodeSpec("L1_Sub_Release", "callActivity", "灰度发布与上线验收", 904, 118, 148, 84,
                     {"负责部门": ["运维部"], "信息系统": ["发布平台"], "风险等级": ["高"], "交付物": ["上线验收单"]},
                     extra_attrs={"calledElement": "Process_ReleaseSub"}),
            NodeSpec("L1_Ops", "serviceTask", "运营监控与版本复盘", 1118, 122, 130, 76,
                     {"负责部门": ["运维部", "产品部"], "信息系统": ["监控平台"], "风险等级": ["低"], "交付物": ["复盘报告"]}),
            NodeSpec("L1_End", "endEvent", "正式交付", 1308, 142, 36, 36,
                     {"负责部门": ["产品部"]},
                     label_bounds=(1294, 184, 64, 18)),
        ],
        edges=[
            EdgeSpec("F_L1_1", "L1_Start", "L1_Intake", [(96, 160), (156, 160)]),
            EdgeSpec("F_L1_2", "L1_Intake", "L1_Sub_Design", [(286, 160), (352, 160)]),
            EdgeSpec("F_L1_3", "L1_Sub_Design", "L1_Sub_Dev", [(500, 160), (566, 160)]),
            EdgeSpec("F_L1_4", "L1_Sub_Dev", "L1_GW_Ready", [(714, 160), (780, 160)]),
            EdgeSpec("F_L1_Pass", "L1_GW_Ready", "L1_Sub_Release", [(830, 160), (904, 160)],
                     name="准予发布", label_bounds=(838, 138, 56, 18)),
            EdgeSpec("F_L1_Rework", "L1_GW_Ready", "L1_Sub_Dev",
                     [(805, 185), (805, 256), (640, 256), (640, 202)],
                     name="退回整改", label_bounds=(696, 236, 56, 18)),
            EdgeSpec("F_L1_5", "L1_Sub_Release", "L1_Ops", [(1052, 160), (1118, 160)]),
            EdgeSpec("F_L1_6", "L1_Ops", "L1_End", [(1248, 160), (1308, 160)]),
        ],
    )

    return render_definitions("Definitions_ProductLifecycle", l1_main, [proc_release])


def build_ecommerce_fulfillment_xml() -> str:
    """示例 2：电商订单履约与售后主流程（2 层透视，直观清晰）。"""
    l2_risk = PlaneSpec(
        element_id="EC_Sub_Risk",
        name="订单风控与审单",
        nodes=[
            NodeSpec("R_Start", "startEvent", "接收订单", 40, 122, 36, 36,
                     {"负责团队": ["风控团队"]}, label_bounds=(26, 164, 64, 18)),
            NodeSpec("R_Rule", "businessRuleTask", "反欺诈与黑名单校验", 136, 102, 130, 76,
                     {"负责团队": ["风控团队"], "核心系统": ["风控引擎"], "自动化程度": ["全自动"]}),
            NodeSpec("R_GW", "exclusiveGateway", "风险等级？", 326, 115, 50, 50,
                     {"负责团队": ["风控团队"]}, label_bounds=(314, 88, 74, 18)),
            NodeSpec("R_Manual", "manualTask", "人工电话核实复审", 446, 222, 130, 76,
                     {"负责团队": ["风控团队"], "核心系统": ["客服工单"], "自动化程度": ["人工处理"]}),
            NodeSpec("R_Lock", "serviceTask", "扣减可用库存并锁定", 446, 102, 130, 76,
                     {"负责团队": ["订单团队"], "核心系统": ["OMS 订单中心"], "自动化程度": ["全自动"]}),
            NodeSpec("R_End", "endEvent", "审单完成", 640, 122, 36, 36,
                     {"负责团队": ["订单团队"]}, label_bounds=(626, 164, 64, 18)),
        ],
        edges=[
            EdgeSpec("FR_1", "R_Start", "R_Rule", [(76, 140), (136, 140)]),
            EdgeSpec("FR_2", "R_Rule", "R_GW", [(266, 140), (326, 140)]),
            EdgeSpec("FR_Low", "R_GW", "R_Lock", [(376, 140), (446, 140)],
                     name="正常", label_bounds=(394, 120, 34, 18)),
            EdgeSpec("FR_High", "R_GW", "R_Manual", [(351, 165), (351, 260), (446, 260)],
                     name="高风险", label_bounds=(358, 206, 46, 18)),
            EdgeSpec("FR_Pass", "R_Manual", "R_Lock", [(511, 222), (511, 178)],
                     name="核实通过", label_bounds=(518, 192, 56, 18)),
            EdgeSpec("FR_3", "R_Lock", "R_End", [(576, 140), (640, 140)]),
        ],
    )

    l2_wms = PlaneSpec(
        element_id="EC_Sub_WMS",
        name="仓储拣货与物流配送",
        nodes=[
            NodeSpec("W_Start", "startEvent", "下发仓单", 40, 102, 36, 36,
                     {"负责团队": ["仓储团队"]}, label_bounds=(26, 144, 64, 18)),
            NodeSpec("W_Pick", "userTask", "波次拣货与复核打包", 136, 82, 130, 76,
                     {"负责团队": ["仓储团队"], "核心系统": ["WMS 仓储系统"], "自动化程度": ["人机协同"]}),
            NodeSpec("W_Label", "serviceTask", "智能路由与电子面单", 326, 82, 130, 76,
                     {"负责团队": ["物流团队"], "核心系统": ["TMS 物流系统"], "自动化程度": ["全自动"]}),
            NodeSpec("W_Ship", "manualTask", "交接承运商并出库", 516, 82, 130, 76,
                     {"负责团队": ["仓储团队"], "核心系统": ["WMS 仓储系统"], "自动化程度": ["人机协同"]}),
            NodeSpec("W_Track", "serviceTask", "干线运输与末端派送", 706, 82, 130, 76,
                     {"负责团队": ["物流团队"], "核心系统": ["TMS 物流系统"], "自动化程度": ["全自动"]}),
            NodeSpec("W_End", "endEvent", "签收送达", 896, 102, 36, 36,
                     {"负责团队": ["物流团队"]}, label_bounds=(882, 144, 64, 18)),
        ],
        edges=[
            EdgeSpec("FW_1", "W_Start", "W_Pick", [(76, 120), (136, 120)]),
            EdgeSpec("FW_2", "W_Pick", "W_Label", [(266, 120), (326, 120)]),
            EdgeSpec("FW_3", "W_Label", "W_Ship", [(456, 120), (516, 120)]),
            EdgeSpec("FW_4", "W_Ship", "W_Track", [(646, 120), (706, 120)]),
            EdgeSpec("FW_5", "W_Track", "W_End", [(836, 120), (896, 120)]),
        ],
    )

    l2_after = PlaneSpec(
        element_id="EC_Sub_AfterSale",
        name="退换货与退款处理",
        nodes=[
            NodeSpec("A_Start", "startEvent", "售后申请", 40, 122, 36, 36,
                     {"负责团队": ["客服团队"]}, label_bounds=(26, 164, 64, 18)),
            NodeSpec("A_Verify", "userTask", "核验凭证与责任判定", 136, 102, 130, 76,
                     {"负责团队": ["客服团队"], "核心系统": ["客服工单"], "自动化程度": ["人工处理"]}),
            NodeSpec("A_GW", "exclusiveGateway", "是否退货？", 326, 115, 50, 50,
                     {"负责团队": ["客服团队"]}, label_bounds=(314, 88, 74, 18)),
            NodeSpec("A_Return", "manualTask", "逆向物流与入库质检", 446, 222, 130, 76,
                     {"负责团队": ["仓储团队"], "核心系统": ["WMS 仓储系统"], "自动化程度": ["人机协同"]}),
            NodeSpec("A_Refund", "serviceTask", "原路资金退款结算", 640, 102, 130, 76,
                     {"负责团队": ["财务团队"], "核心系统": ["支付结算中心"], "自动化程度": ["全自动"]}),
            NodeSpec("A_End", "endEvent", "售后完结", 830, 122, 36, 36,
                     {"负责团队": ["客服团队"]}, label_bounds=(816, 164, 64, 18)),
        ],
        edges=[
            EdgeSpec("FA_1", "A_Start", "A_Verify", [(76, 140), (136, 140)]),
            EdgeSpec("FA_2", "A_Verify", "A_GW", [(266, 140), (326, 140)]),
            EdgeSpec("FA_Only", "A_GW", "A_Refund", [(376, 140), (640, 140)],
                     name="仅退款", label_bounds=(484, 120, 46, 18)),
            EdgeSpec("FA_Goods", "A_GW", "A_Return", [(351, 165), (351, 260), (446, 260)],
                     name="退货退款", label_bounds=(358, 206, 56, 18)),
            EdgeSpec("FA_Insp", "A_Return", "A_Refund", [(576, 260), (705, 260), (705, 178)],
                     name="质检合格", label_bounds=(612, 238, 56, 18)),
            EdgeSpec("FA_3", "A_Refund", "A_End", [(770, 140), (830, 140)]),
        ],
    )

    l1_ec = PlaneSpec(
        element_id="Process_EcommerceFulfillment",
        name="电商订单履约与售后主流程",
        nodes=[
            NodeSpec("EC_Start", "startEvent", "买家下单", 60, 132, 36, 36,
                     {"负责团队": ["订单团队"]}, label_bounds=(46, 174, 64, 18)),
            NodeSpec("EC_Pay", "serviceTask", "支付校验与生成订单", 156, 112, 130, 76,
                     {"负责团队": ["订单团队"], "核心系统": ["支付结算中心", "OMS 订单中心"], "自动化程度": ["全自动"]}),
            NodeSpec("EC_Sub_Risk", "subProcess", "订单风控与审单", 352, 108, 148, 84,
                     {"负责团队": ["风控团队"], "核心系统": ["风控引擎"], "自动化程度": ["人机协同"]},
                     is_expanded=False, sub_plan=l2_risk),
            NodeSpec("EC_Sub_WMS", "subProcess", "仓储拣货与物流配送", 566, 108, 148, 84,
                     {"负责团队": ["仓储团队", "物流团队"], "核心系统": ["WMS 仓储系统", "TMS 物流系统"], "自动化程度": ["人机协同"]},
                     is_expanded=False, sub_plan=l2_wms),
            NodeSpec("EC_Confirm", "userTask", "客户确认收货", 780, 112, 130, 76,
                     {"负责团队": ["订单团队"], "核心系统": ["OMS 订单中心"], "自动化程度": ["人工处理"]}),
            NodeSpec("EC_GW_After", "exclusiveGateway", "申请售后？", 974, 125, 50, 50,
                     {"负责团队": ["客服团队"]}, label_bounds=(962, 96, 74, 18)),
            NodeSpec("EC_Sub_AfterSale", "subProcess", "退换货与退款处理", 1094, 212, 148, 84,
                     {"负责团队": ["客服团队", "财务团队"], "核心系统": ["客服工单", "支付结算中心"], "自动化程度": ["人机协同"]},
                     is_expanded=False, sub_plan=l2_after),
            NodeSpec("EC_End", "endEvent", "订单归档", 1312, 132, 36, 36,
                     {"负责团队": ["订单团队"]}, label_bounds=(1298, 174, 64, 18)),
        ],
        edges=[
            EdgeSpec("FEC_1", "EC_Start", "EC_Pay", [(96, 150), (156, 150)]),
            EdgeSpec("FEC_2", "EC_Pay", "EC_Sub_Risk", [(286, 150), (352, 150)]),
            EdgeSpec("FEC_3", "EC_Sub_Risk", "EC_Sub_WMS", [(500, 150), (566, 150)]),
            EdgeSpec("FEC_4", "EC_Sub_WMS", "EC_Confirm", [(714, 150), (780, 150)]),
            EdgeSpec("FEC_5", "EC_Confirm", "EC_GW_After", [(910, 150), (974, 150)]),
            EdgeSpec("FEC_No", "EC_GW_After", "EC_End", [(1024, 150), (1312, 150)],
                     name="无售后", label_bounds=(1140, 128, 46, 18)),
            EdgeSpec("FEC_Yes", "EC_GW_After", "EC_Sub_AfterSale",
                     [(999, 175), (999, 254), (1094, 254)],
                     name="发起售后", label_bounds=(1006, 214, 56, 18)),
            EdgeSpec("FEC_Done", "EC_Sub_AfterSale", "EC_End",
                     [(1242, 254), (1330, 254), (1330, 168)]),
        ],
    )

    return render_definitions("Definitions_EcommerceFulfillment", l1_ec)


def generate_all() -> list[dict[str, str]]:
    catalog = [
        {
            "id": "product-lifecycle",
            "title": "智能产品研发与发布全流程（3层透视）",
            "shortTitle": "研发全流程 · 3层",
            "filename": "product-lifecycle-3level.bpmn",
            "description": "演示 L1 → L2 → L3 三级嵌套子流程、CallActivity 跨流程调用与筛选透视命中提示",
            "xml": build_product_lifecycle_xml(),
        },
        {
            "id": "ecommerce-fulfillment",
            "title": "电商订单履约与售后主流程（2层透视）",
            "shortTitle": "电商履约 · 2层",
            "filename": "ecommerce-fulfillment-2level.bpmn",
            "description": "演示风控审单、仓储配送、售后退款三个可独立展开的子流程节点",
            "xml": build_ecommerce_fulfillment_xml(),
        },
    ]

    EXAMPLES_DIR.mkdir(parents=True, exist_ok=True)
    for item in catalog:
        (EXAMPLES_DIR / item["filename"]).write_text(item["xml"], encoding="utf-8")

    js_payload = json.dumps(catalog, ensure_ascii=False, indent=2)
    js_content = (
        "/* 内置分层透视示例流程（由 tools/create_hierarchical_examples.py 生成，离线/在线均可用）。 */\n"
        "(function (root) {\n"
        '  "use strict";\n'
        f"  var EXAMPLES = {js_payload};\n"
        '  if (typeof module === "object" && module.exports) module.exports = EXAMPLES;\n'
        "  else root.B2GExamples = EXAMPLES;\n"
        '})(typeof window !== "undefined" ? window : globalThis);\n'
    )
    VIEWER_EXAMPLES_JS.write_text(js_content, encoding="utf-8")
    return catalog


if __name__ == "__main__":
    items = generate_all()
    for entry in items:
        print(f"已生成 examples/{entry['filename']} ({len(entry['xml'])} 字符)")
    print(f"已写入 {VIEWER_EXAMPLES_JS.relative_to(ROOT)}")
