import pytest

from bpmn2graphml.bpmn_reader import read_bpmn
from bpmn2graphml.pipeline import bpmn_to_graphml, graphml_to_bpmn
from bpmn2graphml.prop_table import export_table, import_table
from bpmn2graphml.table_io import read_table, write_table
from tools.create_demo import create_demo


def test_demo_roundtrip_and_edit(tmp_path):
    demo = tmp_path / "demo.bpmn"
    create_demo(demo)
    graphml, split = tmp_path / "demo.graphml", tmp_path / "split"
    assert not bpmn_to_graphml([demo], graphml).warnings
    assert not graphml_to_bpmn(graphml, None, split)
    result = split / demo.name
    graph = read_bpmn(result)
    assert list(graph.nodes) == ["Start", "Draft", "Review", "End"]
    assert all(n.bounds for n in graph.nodes.values())
    assert [(e.source, e.target) for e in graph.edges.values()] == [
        ("Start", "Draft"), ("Draft", "Review"), ("Review", "End")]
    table = tmp_path / "demo.xlsx"
    export_table([result], table)
    rows = read_table(table)
    owner = rows[0].index("负责人")
    review = next(row for row in rows if row[0] == "复核")
    assert review[owner] == "校对组"
    review[owner] = "复核组"
    write_table(table, rows)
    original = result.read_bytes()
    assert import_table(table, [result]).ok
    assert result.with_suffix(".bpmn.bak").read_bytes() == original
    export_table([result], table)
    assert read_table(table) == rows


def test_demo_preserves_existing_file(tmp_path):
    path = tmp_path / "demo.bpmn"
    path.write_bytes(b"existing")
    with pytest.raises(FileExistsError):
        create_demo(path)
    assert path.read_bytes() == b"existing"
