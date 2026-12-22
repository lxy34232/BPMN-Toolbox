import json
import xml.etree.ElementTree as ET

import pytest

from bpmn2graphml.bpmn_reader import read_bpmn
from bpmn2graphml.graphml_writer import write_graphml
from bpmn2graphml.merger import merge
from bpmn2graphml.yed_styles import (SUPPORTED_TYPES, bpmn_type_from_yed,
                                     yed_style_for)

G = "{http://graphml.graphdrawing.org/xmlns}"
Y = "{http://www.yworks.com/xml/graphml}"
BPMN_CONFIGS = {"com.yworks.bpmn.Activity.withShadow", "com.yworks.bpmn.Gateway.withShadow",
                "com.yworks.bpmn.Event.withShadow"}


@pytest.fixture
def written(tmp_path, samples):
    merged, _ = merge([read_bpmn(p) for p in samples])
    path = tmp_path / "m.graphml"
    write_graphml(merged, path)
    return ET.parse(path).getroot()


def _keys(root):
    return {(k.get("for"), k.get("attr.name")): k.get("id") for k in root.iter(G + "key")}


def _data(el, key_id):
    for d in el.findall(G + "data"):
        if d.get("key") == key_id:
            return d.text
    return None


def _node_by_bpmn_id(root, bpmn_id):
    kid = _keys(root)[("node", "bpmn_id")]
    return next(n for n in root.iter(G + "node") if _data(n, kid) == bpmn_id)


def _props(el):
    return {p.get("name"): p.get("value") for p in el.iter(Y + "Property")}


def test_style_roundtrip_table():
    for t in SUPPORTED_TYPES:
        if t == "callActivity":
            continue
        s = yed_style_for(t)
        assert bpmn_type_from_yed(s.configuration, {n: v for _, n, v in s.properties}) == t, t


def test_unknown_shape_is_task():
    assert bpmn_type_from_yed("com.yworks.flowchart.process", {}) == "task"
    assert bpmn_type_from_yed("", {}) == "task"


def test_writer_emits_yed_bpmn_nodes(written):
    for n in written.iter(G + "node"):
        gn = n.find(f".//{Y}GenericNode")
        assert gn is not None and gn.get("configuration") in BPMN_CONFIGS
    gw = _node_by_bpmn_id(written, "Choice")
    assert _props(gw)["com.yworks.bpmn.type"] == "GATEWAY_TYPE_DATA_BASED_EXCLUSIVE"
    task = _node_by_bpmn_id(written, "Shared")
    assert _props(task)["com.yworks.bpmn.taskType"] == "TASK_TYPE_MANUAL"
    assert task.find(f".//{Y}NodeLabel").text == "共同检查"


def test_writer_custom_keys(written):
    keys = _keys(written)
    for k in [("node", "bpmn_id"), ("node", "bpmn_type"), ("node", "bpmn_origins"),
              ("edge", "bpmn_id"), ("edge", "bpmn_origins"), ("edge", "bpmn_endpoints"),
              ("graph", "bpmn_sources")]:
        assert k in keys, k
    graph = written.find(G + "graph")
    sources = json.loads(_data(graph, keys[("graph", "bpmn_sources")]))
    assert [s["file"] for s in sources] == ["测试甲", "测试乙", "测试丙"]


def test_task_width_fits_label(written):
    n = _node_by_bpmn_id(written, "LongLabel")
    label = n.find(f".//{Y}NodeLabel").text
    assert float(n.find(f".//{Y}Geometry").get("width")) >= 14 * len(label) + 20


def test_edges_sequence_flow(written):
    labels = []
    for e in written.iter(G + "edge"):
        ge = e.find(f".//{Y}GenericEdge")
        assert ge.get("configuration") == "com.yworks.bpmn.Connection"
        assert _props(ge)["com.yworks.bpmn.type"] == "CONNECTION_TYPE_SEQUENCE_FLOW"
        lab = ge.find(Y + "EdgeLabel")
        if lab is not None:
            labels.append(lab.text)
    assert "检查结果" in labels


def test_xml_declaration_double_quoted(tmp_path, samples):
    merged, _ = merge([read_bpmn(p) for p in samples])
    write_graphml(merged, tmp_path / "m.graphml")
    assert (tmp_path / "m.graphml").read_bytes().startswith(b'<?xml version="1.0" encoding="UTF-8"?>')


def test_tasks_use_yed325_activity_format(written):
    # yEd 3.25 保存时使用 type=ACTIVITY_TYPE + activityType；旧值会被转换且 taskType 被重置为 ABSTRACT
    props = _props(_node_by_bpmn_id(written, "Shared"))
    assert props["com.yworks.bpmn.type"] == "ACTIVITY_TYPE"
    assert props["com.yworks.bpmn.activityType"] == "ACTIVITY_TYPE_TASK"
    assert props["com.yworks.bpmn.taskType"] == "TASK_TYPE_MANUAL"


def test_reads_yed325_activity_variants():
    act = "com.yworks.bpmn.Activity.withShadow"
    base = {"com.yworks.bpmn.type": "ACTIVITY_TYPE", "com.yworks.bpmn.activityType": "ACTIVITY_TYPE_TASK"}
    assert bpmn_type_from_yed(act, {**base, "com.yworks.bpmn.taskType": "TASK_TYPE_USER"}) == "userTask"
    assert bpmn_type_from_yed(act, {**base, "com.yworks.bpmn.taskType": "TASK_TYPE_ABSTRACT"}) == "task"
    assert bpmn_type_from_yed(act, {**base, "com.yworks.bpmn.marker1": "BPMN_MARKER_CLOSED"}) == "subProcess"
    assert bpmn_type_from_yed(act, {**base, "com.yworks.bpmn.activityType": "ACTIVITY_TYPE_CALL_ACTIVITY"}) == "callActivity"
    assert bpmn_type_from_yed(act, {"com.yworks.bpmn.type": "ACTIVITY_TYPE_SUBPROCESS_PLAIN"}) == "subProcess"
