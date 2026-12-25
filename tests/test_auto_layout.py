"""测试 bpmn2graphml.auto_layout（ELK 自动布局 Python 封装与 CLI 入口）。"""
from __future__ import annotations

import shutil
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from bpmn2graphml.auto_layout import (
    AutoLayoutError,
    apply_layout_to_tree,
    extract_semantic_model,
    find_node,
    layout_bpmn_file,
)
from bpmn2graphml.cli import main
from bpmn2graphml.model import BPMN_NS, BPMNDI_NS, DC_NS, DI_NS

PURE_SEMANTIC_SWIMLANE = """<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:b2g="https://github.com/lxy34232/BPMN2GraphML/properties"
    id="Defs_PyLayout">
  <bpmn:collaboration id="Collab_1">
    <bpmn:participant id="Pool_1" name="业务中心" processRef="Proc_1"/>
    <bpmn:participant id="Pool_2" name="客户"/>
    <bpmn:messageFlow id="MF_1" name="发起" sourceRef="Pool_2" targetRef="S1"/>
  </bpmn:collaboration>
  <bpmn:process id="Proc_1" name="审批主流程" isExecutable="false">
    <bpmn:laneSet id="LS_1">
      <bpmn:lane id="Lane_A" name="前端受理">
        <bpmn:flowNodeRef>S1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>T1</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_B" name="后台审核">
        <bpmn:childLaneSet id="CLS_1">
          <bpmn:lane id="Lane_B1" name="风控子组">
            <bpmn:flowNodeRef>Sub_1</bpmn:flowNodeRef>
            <bpmn:flowNodeRef>E1</bpmn:flowNodeRef>
          </bpmn:lane>
        </bpmn:childLaneSet>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="S1" name="开始"/>
    <bpmn:userTask id="T1" name="受理">
      <bpmn:extensionElements>
        <b2g:properties>
          <b2g:property name="负责人" value="李四"/>
        </b2g:properties>
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:subProcess id="Sub_1" name="多层审查">
      <bpmn:startEvent id="Sub_S" name="进入"/>
      <bpmn:serviceTask id="Sub_T" name="自动核验"/>
      <bpmn:endEvent id="Sub_E" name="退出"/>
      <bpmn:sequenceFlow id="Sub_F1" sourceRef="Sub_S" targetRef="Sub_T"/>
      <bpmn:sequenceFlow id="Sub_F2" sourceRef="Sub_T" targetRef="Sub_E"/>
    </bpmn:subProcess>
    <bpmn:endEvent id="E1" name="结束"/>
    <bpmn:sequenceFlow id="F1" sourceRef="S1" targetRef="T1"/>
    <bpmn:sequenceFlow id="F2" sourceRef="T1" targetRef="Sub_1"/>
    <bpmn:sequenceFlow id="F3" sourceRef="Sub_1" targetRef="E1"/>
  </bpmn:process>
</bpmn:definitions>
"""


def test_extract_semantic_model_handles_collaboration_nested_lanes_and_subprocesses():
    root = ET.fromstring(PURE_SEMANTIC_SWIMLANE)
    model = extract_semantic_model(root)
    assert model["collaboration"]["id"] == "Collab_1"
    assert len(model["collaboration"]["participants"]) == 2
    assert len(model["collaboration"]["messageFlows"]) == 1

    proc = model["processes"][0]
    assert proc["id"] == "Proc_1"
    assert len(proc["lanes"]) == 2
    assert proc["lanes"][1]["children"][0]["id"] == "Lane_B1"
    sub = next(n for n in proc["nodes"] if n["id"] == "Sub_1")
    assert len(sub["nodes"]) == 3
    assert len(sub["edges"]) == 2


def test_apply_layout_to_tree_and_inplace_backup_with_stub_runner(tmp_path):
    src = tmp_path / "raw.bpmn"
    src.write_text(PURE_SEMANTIC_SWIMLANE, encoding="utf-8")

    def fake_runner(model, *, direction="RIGHT", sub_process_mode="expanded"):
        assert direction == "RIGHT"
        assert sub_process_mode == "expanded"
        return {
            "diagrams": [{
                "id": "BPMNDiagram_Collab_1",
                "planeId": "BPMNPlane_Collab_1",
                "bpmnElement": "Collab_1",
                "shapes": [
                    {"bpmnElement": "Pool_1", "type": "participant", "isHorizontal": True,
                     "bounds": {"x": 40, "y": 40, "width": 600, "height": 300}},
                    {"bpmnElement": "Sub_1", "type": "subProcess", "isExpanded": True,
                     "bounds": {"x": 200, "y": 100, "width": 240, "height": 140}},
                ],
                "edges": [
                    {"bpmnElement": "F1", "type": "sequenceFlow",
                     "waypoints": [{"x": 100, "y": 100}, {"x": 200, "y": 100}]},
                ],
            }]
        }

    report = layout_bpmn_file(src, in_place=True, runner=fake_runner)
    assert report.output_path == src
    assert report.backup_path == tmp_path / "raw.bpmn.bak"
    assert report.backup_path.is_file()
    assert report.pools == 1 and report.sub_processes == 1

    root = ET.parse(src).getroot()
    shapes = list(root.iter(f"{{{BPMNDI_NS}}}BPMNShape"))
    assert len(shapes) == 2
    assert any(s.get("bpmnElement") == "Sub_1" and s.get("isExpanded") == "true" for s in shapes)
    # 扩展属性未被破坏
    assert "李四" in src.read_text(encoding="utf-8")


def test_find_node_missing_gives_helpful_error(monkeypatch):
    monkeypatch.setattr(shutil, "which", lambda _name: None)
    with pytest.raises(AutoLayoutError, match="Node.js"):
        find_node()


def test_layout_bad_xml_raises(tmp_path):
    bad = tmp_path / "bad.bpmn"
    bad.write_text("<not-xml", encoding="utf-8")
    with pytest.raises(AutoLayoutError):
        layout_bpmn_file(bad)


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js not installed")
def test_cli_layout_end_to_end_swimlane_and_subprocesses(tmp_path, capsys):
    src = tmp_path / "raw_swimlane.bpmn"
    out = tmp_path / "laid_out.bpmn"
    src.write_text(PURE_SEMANTIC_SWIMLANE, encoding="utf-8")

    rc = main(["layout", str(src), "-o", str(out), "--direction", "right", "--subprocesses", "expanded"])
    assert rc == 0
    stdout = capsys.readouterr().out
    assert "横向（RIGHT）" in stdout
    assert out.is_file()

    root = ET.parse(out).getroot()
    shapes = {s.get("bpmnElement"): s for s in root.iter(f"{{{BPMNDI_NS}}}BPMNShape")}
    assert {"Pool_1", "Pool_2", "Lane_A", "Lane_B", "Lane_B1", "S1", "T1", "Sub_1", "Sub_S", "Sub_T", "Sub_E", "E1"} <= set(shapes)
    assert shapes["Sub_1"].get("isExpanded") == "true"
    assert shapes["Pool_1"].get("isHorizontal") == "true"
    edges = {e.get("bpmnElement"): e for e in root.iter(f"{{{BPMNDI_NS}}}BPMNEdge")}
    assert {"F1", "F2", "F3", "Sub_F1", "Sub_F2", "MF_1"} <= set(edges)
    for eid, edge in edges.items():
        wps = edge.findall(f"{{{DI_NS}}}waypoint")
        assert len(wps) >= 2, eid
    assert "李四" in out.read_text(encoding="utf-8")


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js not installed")
def test_cli_layout_batch_out_dir_and_down_direction(tmp_path):
    a = tmp_path / "a.bpmn"
    b = tmp_path / "b.bpmn"
    out_dir = tmp_path / "batch_out"
    a.write_text(PURE_SEMANTIC_SWIMLANE, encoding="utf-8")
    b.write_text(PURE_SEMANTIC_SWIMLANE, encoding="utf-8")

    assert main(["layout", str(a), str(b), "--out-dir", str(out_dir), "--direction", "down"]) == 0
    assert (out_dir / "a.bpmn").is_file() and (out_dir / "b.bpmn").is_file()
    root = ET.parse(out_dir / "a.bpmn").getroot()
    pool = next(s for s in root.iter(f"{{{BPMNDI_NS}}}BPMNShape") if s.get("bpmnElement") == "Pool_1")
    assert pool.get("isHorizontal") == "false"


def test_cli_layout_argument_validation(tmp_path):
    a = tmp_path / "a.bpmn"
    b = tmp_path / "b.bpmn"
    a.write_text(PURE_SEMANTIC_SWIMLANE, encoding="utf-8")
    b.write_text(PURE_SEMANTIC_SWIMLANE, encoding="utf-8")
    with pytest.raises(SystemExit):
        main(["layout", str(a), "-o", str(tmp_path / "out.bpmn"), "--in-place"])
    with pytest.raises(SystemExit):
        main(["layout", str(a), str(b), "-o", str(tmp_path / "out.bpmn")])
