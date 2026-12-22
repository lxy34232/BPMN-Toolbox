import pytest

from bpmn2graphml.bpmn_reader import BpmnReadError, read_bpmn
from bpmn2graphml.model import BPMN_NS

START = "Start"
GW = "Choice"
SUB = "Sub"
TASK = "Shared"


@pytest.fixture
def ref(samples):
    return read_bpmn(samples[0])


def test_reads_reference_nodes_and_flows(ref):
    assert len(ref.nodes) == 12 and len(ref.edges) == 13
    assert ref.nodes[START].bpmn_type == "startEvent"
    assert ref.nodes[START].name == "甲开始"
    assert ref.nodes[GW].name == ""
    e = ref.edges["ToChoice"]
    assert (e.source, e.target, e.name) == (
        "Check", GW, "检查结果")


def test_reads_bounds(ref):
    assert ref.nodes[START].bounds == (312, 162, 56, 56)


def test_subprocess_marked_expandable(ref):
    assert ref.nodes[SUB].expandable is True
    assert ref.nodes[TASK].expandable is False


def test_source_info(ref):
    (s,) = ref.sources
    assert s.file == "测试甲"
    assert s.process_attrs["id"] == "Process_1"
    assert s.definitions_attrs["id"] == "sample-diagram"
    assert s.namespaces["bpmn2"] == BPMN_NS
    assert (s.diagram_id, s.plane_id) == ("BPMNDiagram_1", "BPMNPlane_1")


def test_origin_single_and_order(ref):
    elements = list(ref.nodes.values()) + list(ref.edges.values())
    for el in elements:
        assert len(el.origins) == 1
        assert el.origins[0].id == el.id
        assert el.origins[0].file == "测试甲"
    orders = sorted(el.origins[0].order for el in elements)
    assert len(set(orders)) == len(orders)
    # 文档顺序：第一个元素是网关，最后一个是最后一条连线
    assert ref.nodes[GW].origins[0].order == orders[0]
    assert ref.edges["ToSub"].origins[0].order == orders[-1]


def test_flow_origin_has_endpoints(ref):
    o = ref.edges["ToChoice"].origins[0]
    assert (o.source_id, o.target_id) == ("Check", GW)
    assert "sourceRef" not in o.attrs and "name" not in o.attrs


def test_default_prefix_and_extensions(samples):
    g = read_bpmn(samples[1])
    t = g.nodes["Task_1"]
    assert t.bpmn_type == "userTask"
    assert t.origins[0].attrs["{http://example.com/ext}owner"] == "测试组"
    assert len(t.origins[0].children_xml) == 1
    assert "extensionElements" in t.origins[0].children_xml[0]
    assert g.nodes["Gateway_1"].name is None


def test_missing_di(samples):
    g = read_bpmn(samples[2])
    assert len(g.nodes) == 4
    assert all(n.bounds is None for n in g.nodes.values())


def test_invalid_file_raises(tmp_path):
    bad = tmp_path / "bad.bpmn"
    bad.write_text("not xml", encoding="utf-8")
    with pytest.raises(BpmnReadError, match="bad.bpmn"):
        read_bpmn(bad)
    other = tmp_path / "other.bpmn"
    other.write_text("<root/>", encoding="utf-8")
    with pytest.raises(BpmnReadError, match="other.bpmn"):
        read_bpmn(other)


def test_unsupported_elements_warn(tmp_path):
    p = tmp_path / "x.bpmn"
    p.write_text(
        f'<definitions xmlns="{BPMN_NS}" id="d"><process id="P">'
        '<laneSet id="ls"/><task id="t" name="T"/>'
        '<textAnnotation id="a"/></process></definitions>',
        encoding="utf-8")
    g = read_bpmn(p)
    assert list(g.nodes) == ["t"]
    text = " ".join(g.warnings)
    assert "textAnnotation" in text and "laneSet" in text
