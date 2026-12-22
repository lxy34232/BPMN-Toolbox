"""生成一个带布局和属性的虚构流程，供本地体验和兼容性测试使用。"""
from pathlib import Path


def create_demo(path: Path) -> None:
    # 与工具本身的读写器独立，便于在未安装 Python 包时直接运行。
    xml = """<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
    xmlns:b2g="https://github.com/lxy34232/BPMN2GraphML/properties"
    id="Demo" targetNamespace="https://example.org/demo">
  <process id="Process_demo" isExecutable="false">
    <startEvent id="Start" name="开始"><outgoing>F1</outgoing></startEvent>
    <userTask id="Draft" name="起草">
      <extensionElements><b2g:properties>
        <b2g:property name="负责人" value="编辑组"/>
      </b2g:properties></extensionElements>
      <incoming>F1</incoming><outgoing>F2</outgoing>
    </userTask>
    <manualTask id="Review" name="复核">
      <extensionElements><b2g:properties>
        <b2g:property name="负责人" value="校对组"/>
      </b2g:properties></extensionElements>
      <incoming>F2</incoming><outgoing>F3</outgoing>
    </manualTask>
    <endEvent id="End" name="完成"><incoming>F3</incoming></endEvent>
    <sequenceFlow id="F1" sourceRef="Start" targetRef="Draft"/>
    <sequenceFlow id="F2" sourceRef="Draft" targetRef="Review"/>
    <sequenceFlow id="F3" sourceRef="Review" targetRef="End"/>
  </process>
  <bpmndi:BPMNDiagram id="Diagram">
    <bpmndi:BPMNPlane id="Plane" bpmnElement="Process_demo">
"""
    for node, x, w, h in (("Start", 40, 36, 36), ("Draft", 136, 100, 80),
                          ("Review", 296, 100, 80), ("End", 456, 36, 36)):
        xml += (f'      <bpmndi:BPMNShape id="{node}_di" bpmnElement="{node}">'
                f'<dc:Bounds x="{x}" y="{100 - h // 2}" width="{w}" height="{h}"/>'
                '</bpmndi:BPMNShape>\n')
    for flow, x in (("F1", 76), ("F2", 236), ("F3", 396)):
        xml += (f'      <bpmndi:BPMNEdge id="{flow}_di" bpmnElement="{flow}">'
                f'<di:waypoint x="{x}" y="100"/><di:waypoint x="{x + 60}" y="100"/>'
                '</bpmndi:BPMNEdge>\n')
    xml += "    </bpmndi:BPMNPlane>\n  </bpmndi:BPMNDiagram>\n</definitions>\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as output:
        output.write(xml)


if __name__ == "__main__":
    demo = Path("work/demo.bpmn")
    try:
        create_demo(demo)
        print(f"示例已写入 {demo}")
    except FileExistsError:
        print(f"{demo} 已存在，保留原文件。")
