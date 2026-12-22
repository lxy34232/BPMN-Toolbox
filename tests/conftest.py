"""在每个测试的临时目录生成独立的输入，允许导入测试直接修改。"""
from pathlib import Path

import pytest

from bpmn2graphml.model import BPMN_NS, BPMNDI_NS, DC_NS


@pytest.fixture
def samples(tmp_path: Path) -> list[Path]:
    root = tmp_path / "inputs"
    root.mkdir()
    first, second, third = [root / f"测试{name}.bpmn" for name in "甲乙丙"]

    # 甲包含空子流程、空名称、回路、长标签以及部分布局信息。
    first.write_text(f"""<bpmn2:definitions xmlns:bpmn2="{BPMN_NS}"
    xmlns:di="{BPMNDI_NS}" xmlns:dc="{DC_NS}" id="sample-diagram"
    targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn2:process id="Process_1">
    <bpmn2:exclusiveGateway id="Choice" name=""/>
    <bpmn2:startEvent id="Start" name="甲开始"/>
    <bpmn2:task id="Draft" name="准备"/>
    <bpmn2:manualTask id="Shared" name="共同检查"/>
    <bpmn2:userTask id="LongLabel" name="用于测试自动调整节点宽度的长标签"/>
    <bpmn2:task id="Check" name="校验"/>
    <bpmn2:task id="Retry" name="重试"/>
    <bpmn2:task id="Optional" name="可选步骤"/>
    <bpmn2:parallelGateway id="Fork"/>
    <bpmn2:parallelGateway id="Join"/>
    <bpmn2:endEvent id="Done" name="甲结束"/>
    <bpmn2:subProcess id="Sub" name="测试乙"/>
    <bpmn2:sequenceFlow id="ToDraft" sourceRef="Start" targetRef="Draft"/>
    <bpmn2:sequenceFlow id="A2" sourceRef="Draft" targetRef="Shared"/>
    <bpmn2:sequenceFlow id="A3" sourceRef="Shared" targetRef="Fork"/>
    <bpmn2:sequenceFlow id="A4" sourceRef="Fork" targetRef="LongLabel"/>
    <bpmn2:sequenceFlow id="A5" sourceRef="Fork" targetRef="Optional"/>
    <bpmn2:sequenceFlow id="A6" sourceRef="LongLabel" targetRef="Join"/>
    <bpmn2:sequenceFlow id="A7" sourceRef="Optional" targetRef="Join"/>
    <bpmn2:sequenceFlow id="A8" sourceRef="Join" targetRef="Check"/>
    <bpmn2:sequenceFlow id="ToChoice" sourceRef="Check" targetRef="Choice" name="检查结果"/>
    <bpmn2:sequenceFlow id="A10" sourceRef="Choice" targetRef="Retry"/>
    <bpmn2:sequenceFlow id="A11" sourceRef="Retry" targetRef="Check"/>
    <bpmn2:sequenceFlow id="A12" sourceRef="Choice" targetRef="Done"/>
    <bpmn2:sequenceFlow id="ToSub" sourceRef="Choice" targetRef="Sub"/>
  </bpmn2:process>
  <di:BPMNDiagram id="BPMNDiagram_1">
    <di:BPMNPlane id="BPMNPlane_1" bpmnElement="Process_1">
      <di:BPMNShape id="Start_di" bpmnElement="Start">
        <dc:Bounds x="312" y="162" width="56" height="56"/>
      </di:BPMNShape>
    </di:BPMNPlane>
  </di:BPMNDiagram>
</bpmn2:definitions>""", encoding="utf-8")

    # 乙换用另一种前缀，和甲共享一个任务，和丙共享一个事件名称。
    second.write_text(f"""<bpmn:definitions xmlns:bpmn="{BPMN_NS}" xmlns:ext="http://example.com/ext">
  <bpmn:process id="Process_B">
    <bpmn:startEvent id="StartEvent_1" name="乙开始"/>
    <bpmn:userTask id="Task_1" name="输入数据" ext:owner="测试组">
      <bpmn:extensionElements><ext:info value="test"/></bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:exclusiveGateway id="Gateway_1"/>
    <bpmn:manualTask id="Task_2" name="共同检查"/>
    <bpmn:endEvent id="EndEvent_1" name="交接"/>
    <bpmn:sequenceFlow id="B1" sourceRef="StartEvent_1" targetRef="Task_1"/>
    <bpmn:sequenceFlow id="B2" sourceRef="Task_1" targetRef="Gateway_1"/>
    <bpmn:sequenceFlow id="B3" sourceRef="Gateway_1" targetRef="Task_2" name="通过"/>
    <bpmn:sequenceFlow id="B4" sourceRef="Gateway_1" targetRef="Task_1"/>
    <bpmn:sequenceFlow id="B5" sourceRef="Task_2" targetRef="EndEvent_1"/>
  </bpmn:process>
</bpmn:definitions>""", encoding="utf-8")

    # 丙故意复用乙中的 ID，且没有图形坐标。
    third.write_text(f"""<bpmn2:definitions xmlns:bpmn2="{BPMN_NS}">
  <bpmn2:process id="Process_C">
    <bpmn2:startEvent id="Start_C" name="交接"/>
    <bpmn2:task id="Task_1" name="数据处理"/>
    <bpmn2:exclusiveGateway id="Gateway_1"/>
    <bpmn2:endEvent id="End_C" name="数据处理完成"/>
    <bpmn2:sequenceFlow id="Flow_1" sourceRef="Start_C" targetRef="Task_1"/>
    <bpmn2:sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="Gateway_1"/>
    <bpmn2:sequenceFlow id="Flow_3" sourceRef="Gateway_1" targetRef="End_C"/>
  </bpmn2:process>
</bpmn2:definitions>""", encoding="utf-8")
    return [first, second, third]
