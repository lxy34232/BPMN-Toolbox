"""基于 ELK（elkjs）的 BPMN 2.0 自动布局接口。

完整保留原始 BPMN 语义、泳池/泳道（含嵌套子泳道）、多层嵌套子流程、边界事件、
消息流、扩展属性（如 b2g:properties）与命名空间，仅重写或补全 BPMNDI 几何信息。
Python 端使用标准库解析与写回 XML，仅通过系统中的 Node.js 运行随包分发的 elkjs 布局计算。
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .model import BPMN_NS, BPMNDI_NS, DC_NS, DI_NS

_RUNNER_PATH = Path(__file__).parent / "_elk_runner.js"

_EVENT_TYPES = frozenset({
    "startEvent", "endEvent", "intermediateThrowEvent",
    "intermediateCatchEvent", "boundaryEvent",
})
_GATEWAY_TYPES = frozenset({
    "exclusiveGateway", "parallelGateway", "inclusiveGateway",
    "eventBasedGateway", "complexGateway",
})
_ACTIVITY_TYPES = frozenset({
    "task", "manualTask", "userTask", "serviceTask", "scriptTask",
    "sendTask", "receiveTask", "businessRuleTask", "subProcess",
    "callActivity", "adHocSubProcess", "transaction",
})
_ARTIFACT_TYPES = frozenset({
    "dataObjectReference", "dataStoreReference", "textAnnotation",
})
_ALL_NODE_TYPES = _EVENT_TYPES | _GATEWAY_TYPES | _ACTIVITY_TYPES | _ARTIFACT_TYPES
_SUBPROCESS_TYPES = frozenset({"subProcess", "adHocSubProcess", "transaction"})

VALID_DIRECTIONS = ("RIGHT", "DOWN")
VALID_SUBPROCESS_MODES = ("expanded", "collapsed", "preserve")


class AutoLayoutError(Exception):
    pass


@dataclass
class LayoutReport:
    input_path: Path
    output_path: Path
    direction: str
    sub_process_mode: str
    diagrams: int
    shapes: int
    edges: int
    pools: int
    lanes: int
    sub_processes: int
    backup_path: Path | None = None

    def to_text(self) -> str:
        dir_label = "横向（RIGHT）" if self.direction == "RIGHT" else "纵向（DOWN）"
        mode_map = {"expanded": "全部展开", "collapsed": "全部折叠", "preserve": "保持原状"}
        lines = [
            f"输入文件：{self.input_path}",
            f"输出文件：{self.output_path}",
            f"布局方向：{dir_label} · 子流程模式：{mode_map.get(self.sub_process_mode, self.sub_process_mode)}",
            f"生成结果：{self.diagrams} 个画布平面，{self.shapes} 个图形（含 {self.pools} 个泳池、"
            f"{self.lanes} 条泳道、{self.sub_processes} 个子流程），{self.edges} 条正交连线",
        ]
        if self.backup_path is not None:
            lines.append(f"原文件备份：{self.backup_path}")
        return "\n".join(lines)


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _ns(tag: str) -> str:
    return tag[1:].split("}", 1)[0] if tag.startswith("{") else ""


def _fmt(v: float) -> str:
    return f"{round(float(v), 2):.2f}".rstrip("0").rstrip(".")


def _collect_namespaces(path: Path) -> dict[str, str]:
    namespaces: dict[str, str] = {}
    for _event, (prefix, uri) in ET.iterparse(path, events=("start-ns",)):
        namespaces.setdefault(prefix, uri)
    return namespaces


def _register_namespaces(namespaces: dict[str, str]) -> None:
    used_uris = set(namespaces.values())
    for prefix, uri in namespaces.items():
        try:
            ET.register_namespace(prefix, uri)
        except ValueError:
            pass
    for prefix, uri in (("bpmndi", BPMNDI_NS), ("dc", DC_NS), ("di", DI_NS)):
        if uri not in used_uris:
            ET.register_namespace(prefix, uri)


def _read_existing_expanded(root: ET.Element) -> dict[str, bool]:
    expanded: dict[str, bool] = {}
    for el in root.iter(f"{{{BPMNDI_NS}}}BPMNShape"):
        ref = el.get("bpmnElement")
        val = el.get("isExpanded")
        if ref and val in ("true", "false"):
            expanded[ref] = (val == "true")
    return expanded


def _parse_lane_set(lane_set_el: ET.Element) -> list[dict]:
    lanes: list[dict] = []
    for child in lane_set_el:
        if _ns(child.tag) != BPMN_NS or _local(child.tag) != "lane":
            continue
        lane_id = child.get("id", "")
        if not lane_id:
            continue
        flow_refs: list[str] = []
        sub_lanes: list[dict] = []
        for sub in child:
            if _ns(sub.tag) != BPMN_NS:
                continue
            sub_local = _local(sub.tag)
            if sub_local == "flowNodeRef":
                ref = (sub.text or "").strip()
                if ref:
                    flow_refs.append(ref)
            elif sub_local == "childLaneSet":
                sub_lanes.extend(_parse_lane_set(sub))
        lanes.append({
            "id": lane_id,
            "name": child.get("name", ""),
            "flowNodeRefs": flow_refs,
            "children": sub_lanes,
        })
    return lanes


def _parse_container(container_el: ET.Element, expanded_map: dict[str, bool]) -> tuple[list[dict], list[dict], list[dict]]:
    lanes: list[dict] = []
    nodes: list[dict] = []
    edges: list[dict] = []

    for child in container_el:
        if _ns(child.tag) != BPMN_NS:
            continue
        local = _local(child.tag)
        el_id = child.get("id", "")

        if local == "laneSet":
            lanes.extend(_parse_lane_set(child))
            continue

        if local in _ALL_NODE_TYPES and el_id:
            name = child.get("name", "")
            if local == "textAnnotation" and not name:
                text_el = child.find(f"{{{BPMN_NS}}}text")
                if text_el is not None and text_el.text:
                    name = text_el.text.strip()
            node: dict = {"id": el_id, "type": local, "name": name}
            if local == "boundaryEvent":
                node["attachedToRef"] = child.get("attachedToRef", "")
            if local in _SUBPROCESS_TYPES:
                sub_lanes, sub_nodes, sub_edges = _parse_container(child, expanded_map)
                node["lanes"] = sub_lanes
                node["nodes"] = sub_nodes
                node["edges"] = sub_edges
                if el_id in expanded_map:
                    node["wasExpanded"] = expanded_map[el_id]
            for sub in child:
                if _ns(sub.tag) != BPMN_NS:
                    continue
                sub_local = _local(sub.tag)
                if sub_local == "dataInputAssociation":
                    did = sub.get("id", "")
                    src_el = sub.find(f"{{{BPMN_NS}}}sourceRef")
                    src_id = (src_el.text or "").strip() if src_el is not None else ""
                    if did and src_id:
                        edges.append({
                            "id": did, "type": "dataInputAssociation",
                            "name": "", "sourceRef": src_id, "targetRef": el_id,
                        })
                elif sub_local == "dataOutputAssociation":
                    oid = sub.get("id", "")
                    tgt_el = sub.find(f"{{{BPMN_NS}}}targetRef")
                    tgt_id = (tgt_el.text or "").strip() if tgt_el is not None else ""
                    if oid and tgt_id:
                        edges.append({
                            "id": oid, "type": "dataOutputAssociation",
                            "name": "", "sourceRef": el_id, "targetRef": tgt_id,
                        })
            nodes.append(node)
            continue

        if local == "sequenceFlow" and el_id:
            edges.append({
                "id": el_id,
                "type": "sequenceFlow",
                "name": child.get("name", ""),
                "sourceRef": child.get("sourceRef", ""),
                "targetRef": child.get("targetRef", ""),
            })
        elif local == "association" and el_id:
            edges.append({
                "id": el_id,
                "type": "association",
                "name": child.get("name", ""),
                "sourceRef": child.get("sourceRef", ""),
                "targetRef": child.get("targetRef", ""),
            })

    return lanes, nodes, edges


def extract_semantic_model(root: ET.Element) -> dict:
    """将 BPMN 2.0 XML 根元素提取为与 auto_layout.js 一致的语义 JSON 模型。"""
    if root.tag != f"{{{BPMN_NS}}}definitions":
        raise AutoLayoutError(f"不是有效的 BPMN 2.0 文件（根元素为 {_local(root.tag)}）")

    expanded_map = _read_existing_expanded(root)
    collaboration: dict | None = None
    processes: list[dict] = []

    for child in root:
        if _ns(child.tag) != BPMN_NS:
            continue
        local = _local(child.tag)
        if local == "collaboration" and collaboration is None:
            participants: list[dict] = []
            message_flows: list[dict] = []
            for sub in child:
                if _ns(sub.tag) != BPMN_NS:
                    continue
                sub_local = _local(sub.tag)
                if sub_local == "participant" and sub.get("id"):
                    participants.append({
                        "id": sub.get("id", ""),
                        "name": sub.get("name", ""),
                        "processRef": sub.get("processRef", ""),
                    })
                elif sub_local == "messageFlow" and sub.get("id"):
                    message_flows.append({
                        "id": sub.get("id", ""),
                        "name": sub.get("name", ""),
                        "sourceRef": sub.get("sourceRef", ""),
                        "targetRef": sub.get("targetRef", ""),
                    })
            if participants:
                collaboration = {
                    "id": child.get("id", "Collaboration_1"),
                    "participants": participants,
                    "messageFlows": message_flows,
                }
        elif local == "process" and child.get("id"):
            lanes, nodes, edges = _parse_container(child, expanded_map)
            processes.append({
                "id": child.get("id", ""),
                "name": child.get("name", ""),
                "lanes": lanes,
                "nodes": nodes,
                "edges": edges,
            })

    if collaboration is None and not processes:
        raise AutoLayoutError("BPMN 文件中没有找到 process 或 collaboration")

    return {"collaboration": collaboration, "processes": processes}


def apply_layout_to_tree(root: ET.Element, layout_result: dict) -> None:
    """移除旧的 BPMNDiagram，写入新的 ELK 布局 BPMNDI，完整保留全部语义元素。"""
    for child in list(root):
        if _ns(child.tag) == BPMNDI_NS and _local(child.tag) == "BPMNDiagram":
            root.remove(child)

    di_tag = f"{{{BPMNDI_NS}}}"
    dc_tag = f"{{{DC_NS}}}"
    omgdi_tag = f"{{{DI_NS}}}"

    for diag in layout_result.get("diagrams", []):
        diag_el = ET.SubElement(root, di_tag + "BPMNDiagram", id=diag["id"])
        plane_el = ET.SubElement(
            diag_el, di_tag + "BPMNPlane",
            id=diag["planeId"], bpmnElement=diag["bpmnElement"],
        )

        for s in diag.get("shapes", []):
            attrs = {"id": f"{s['bpmnElement']}_di", "bpmnElement": s["bpmnElement"]}
            if s.get("isHorizontal") is not None:
                attrs["isHorizontal"] = "true" if s["isHorizontal"] else "false"
            if s.get("isExpanded") is not None:
                attrs["isExpanded"] = "true" if s["isExpanded"] else "false"
            if s.get("isMarkerVisible") is not None:
                attrs["isMarkerVisible"] = "true" if s["isMarkerVisible"] else "false"
            shape_el = ET.SubElement(plane_el, di_tag + "BPMNShape", attrs)
            b = s["bounds"]
            ET.SubElement(shape_el, dc_tag + "Bounds", {
                "x": _fmt(b["x"]), "y": _fmt(b["y"]),
                "width": _fmt(b["width"]), "height": _fmt(b["height"]),
            })
            lb = s.get("labelBounds")
            if lb:
                label_el = ET.SubElement(shape_el, di_tag + "BPMNLabel")
                ET.SubElement(label_el, dc_tag + "Bounds", {
                    "x": _fmt(lb["x"]), "y": _fmt(lb["y"]),
                    "width": _fmt(lb["width"]), "height": _fmt(lb["height"]),
                })

        for e in diag.get("edges", []):
            edge_el = ET.SubElement(
                plane_el, di_tag + "BPMNEdge",
                id=f"{e['bpmnElement']}_di", bpmnElement=e["bpmnElement"],
            )
            for pt in e.get("waypoints", []):
                ET.SubElement(edge_el, omgdi_tag + "waypoint", {
                    "x": _fmt(pt["x"]), "y": _fmt(pt["y"]),
                })
            lb = e.get("labelBounds")
            if lb:
                label_el = ET.SubElement(edge_el, di_tag + "BPMNLabel")
                ET.SubElement(label_el, dc_tag + "Bounds", {
                    "x": _fmt(lb["x"]), "y": _fmt(lb["y"]),
                    "width": _fmt(lb["width"]), "height": _fmt(lb["height"]),
                })

        ET.indent(diag_el, space="  ", level=1)


def find_node(explicit: str | None = None) -> str:
    node = explicit or shutil.which("node")
    if not node:
        raise AutoLayoutError(
            "命令行自动布局需要本机安装 Node.js（未在 PATH 中找到 node）。\n"
            "你也可以直接运行 `python -m bpmn2graphml view <文件.bpmn>` 在离线浏览器查看器中自动布局并导出 BPMN（无需 Node.js）。"
        )
    return node


def run_elk_layout(
    model: dict,
    *,
    direction: str = "RIGHT",
    sub_process_mode: str = "expanded",
    node_executable: str | None = None,
) -> dict:
    """调用随包分发的 elkjs 引擎计算 BPMN 布局几何。"""
    norm_dir = direction.upper()
    if norm_dir not in VALID_DIRECTIONS:
        raise AutoLayoutError(f"不支持的布局方向：{direction}（可选：RIGHT / DOWN）")
    if sub_process_mode not in VALID_SUBPROCESS_MODES:
        raise AutoLayoutError(f"不支持的子流程模式：{sub_process_mode}（可选：expanded / collapsed / preserve）")

    node = find_node(node_executable)
    payload = json.dumps({
        "model": model,
        "options": {"direction": norm_dir, "subProcessMode": sub_process_mode},
    }, ensure_ascii=False)

    try:
        proc = subprocess.run(
            [node, str(_RUNNER_PATH)],
            input=payload,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=120,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as e:
        raise AutoLayoutError(f"调用 ELK 布局引擎失败：{e}") from e

    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise AutoLayoutError(f"ELK 布局计算失败：{err}")

    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError as e:
        raise AutoLayoutError(f"ELK 布局返回结果格式异常：{e}") from e


def _atomic_write_tree(tree: ET.ElementTree, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".b2g-layout-", suffix=".tmp", dir=str(target.parent))
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        tree.write(tmp_path, encoding="utf-8", xml_declaration=True)
        os.replace(tmp_path, target)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def layout_bpmn_file(
    input_path: str | os.PathLike,
    output_path: str | os.PathLike | None = None,
    *,
    direction: str = "RIGHT",
    sub_process_mode: str = "expanded",
    in_place: bool = False,
    backup: bool = True,
    runner: Callable[..., dict] | None = None,
) -> LayoutReport:
    """对单个 BPMN 文件执行 ELK 自动布局并写出带完整 BPMNDI 的 BPMN 文件。"""
    src = Path(input_path)
    if not src.is_file():
        raise AutoLayoutError(f"找不到文件：{src}")

    if in_place:
        dst = src
    elif output_path is not None:
        dst = Path(output_path)
    else:
        dst = src.with_name(f"{src.stem}.layout{src.suffix or '.bpmn'}")

    try:
        namespaces = _collect_namespaces(src)
        tree = ET.parse(src)
        root = tree.getroot()
    except (ET.ParseError, OSError) as e:
        raise AutoLayoutError(f"{src.name}: 无法解析 XML（{e}）") from e

    model = extract_semantic_model(root)
    layout_fn = runner or run_elk_layout
    layout_result = layout_fn(model, direction=direction, sub_process_mode=sub_process_mode)

    _register_namespaces(namespaces)
    apply_layout_to_tree(root, layout_result)

    backup_path: Path | None = None
    same_file = dst.exists() and dst.resolve() == src.resolve()
    if same_file and backup:
        backup_path = src.with_name(src.name + ".bak")
        shutil.copy2(src, backup_path)

    _atomic_write_tree(tree, dst)

    diagrams = layout_result.get("diagrams", [])
    all_shapes = [s for d in diagrams for s in d.get("shapes", [])]
    all_edges = [e for d in diagrams for e in d.get("edges", [])]
    return LayoutReport(
        input_path=src,
        output_path=dst,
        direction=direction.upper(),
        sub_process_mode=sub_process_mode,
        diagrams=len(diagrams),
        shapes=len(all_shapes),
        edges=len(all_edges),
        pools=sum(1 for s in all_shapes if s.get("type") == "participant"),
        lanes=sum(1 for s in all_shapes if s.get("type") == "lane"),
        sub_processes=sum(1 for s in all_shapes if s.get("type") in _SUBPROCESS_TYPES),
        backup_path=backup_path,
    )
