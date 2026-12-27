// 测试 bpmn2graphml/viewer/hierarchy.js（分层透视引擎）与内置示例。运行：npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const { DOMParser, XMLSerializer } = require("@xmldom/xmldom");

global.DOMParser = DOMParser;
global.XMLSerializer = XMLSerializer;

const P = require("../../bpmn2graphml/viewer/properties.js");
const H = require("../../bpmn2graphml/viewer/hierarchy.js");
const EXAMPLES = require("../../bpmn2graphml/viewer/examples.js");

const BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";

function parseXml(xml) {
  return new DOMParser().parseFromString(xml, "application/xml");
}

function collectDuplicateIds(doc) {
  const seen = new Set();
  const dupes = [];
  (function walk(el) {
    if (el.nodeType === 1) {
      const id = el.getAttribute("id");
      if (id) {
        if (seen.has(id)) dupes.push(id);
        seen.add(id);
      }
    }
    for (let i = 0; i < (el.childNodes ? el.childNodes.length : 0); i++) walk(el.childNodes[i]);
  })(doc.documentElement);
  return dupes;
}

function primaryPlaneShapes(doc) {
  const planes = doc.getElementsByTagNameNS(BPMNDI_NS, "BPMNPlane");
  assert.ok(planes.length > 0);
  const shapes = {};
  const plane = planes[0];
  for (let i = 0; i < plane.childNodes.length; i++) {
    const ch = plane.childNodes[i];
    if (ch.nodeType === 1 && ch.localName === "BPMNShape") {
      const ref = ch.getAttribute("bpmnElement");
      const b = ch.getElementsByTagNameNS(DC_NS, "Bounds")[0];
      shapes[ref] = {
        x: Number(b.getAttribute("x")),
        y: Number(b.getAttribute("y")),
        width: Number(b.getAttribute("width")),
        height: Number(b.getAttribute("height")),
        isExpanded: ch.getAttribute("isExpanded") === "true"
      };
    }
  }
  return shapes;
}

function primaryPlaneEdges(doc) {
  const planes = doc.getElementsByTagNameNS(BPMNDI_NS, "BPMNPlane");
  const edges = {};
  const plane = planes[0];
  for (let i = 0; i < plane.childNodes.length; i++) {
    const ch = plane.childNodes[i];
    if (ch.nodeType === 1 && ch.localName === "BPMNEdge") {
      const ref = ch.getAttribute("bpmnElement");
      const wps = [];
      const nodes = ch.getElementsByTagNameNS(DI_NS, "waypoint");
      for (let j = 0; j < nodes.length; j++) {
        wps.push({ x: Number(nodes[j].getAttribute("x")), y: Number(nodes[j].getAttribute("y")) });
      }
      edges[ref] = wps;
    }
  }
  return edges;
}

function assertOrthogonal(points, label) {
  assert.ok(points.length >= 2, label);
  for (let i = 1; i < points.length; i++) {
    const dx = Math.abs(points[i].x - points[i - 1].x);
    const dy = Math.abs(points[i].y - points[i - 1].y);
    assert.ok(dx <= 1 || dy <= 1, `${label}: non-orthogonal segment ${JSON.stringify([points[i - 1], points[i]])}`);
  }
}

test("flat diagram without subprocesses reports hasHierarchy = false", () => {
  const flat = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${BPMN_NS}" xmlns:bpmndi="${BPMNDI_NS}" xmlns:dc="${DC_NS}" xmlns:di="${DI_NS}" id="Flat">
  <bpmn:process id="P_Flat" name="简单流程">
    <bpmn:startEvent id="S"/><bpmn:task id="T" name="审批"/><bpmn:endEvent id="E"/>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="T"/>
    <bpmn:sequenceFlow id="F2" sourceRef="T" targetRef="E"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D1"><bpmndi:BPMNPlane id="Pl1" bpmnElement="P_Flat">
    <bpmndi:BPMNShape id="S_di" bpmnElement="S"><dc:Bounds x="20" y="62" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="T_di" bpmnElement="T"><dc:Bounds x="110" y="40" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="E_di" bpmnElement="E"><dc:Bounds x="260" y="62" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="F1_di" bpmnElement="F1"><di:waypoint x="56" y="80"/><di:waypoint x="110" y="80"/></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="F2_di" bpmnElement="F2"><di:waypoint x="210" y="80"/><di:waypoint x="260" y="80"/></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
  const h = H.analyzeHierarchy(parseXml(flat));
  assert.equal(h.hasHierarchy, false);
  assert.equal(h.totalExpandable, 0);
  assert.equal(h.rootName, "简单流程");
});

test("analyzes 3-level showcase example including collapsed subProcess and callActivity", () => {
  const ex = EXAMPLES.find((e) => e.id === "product-lifecycle");
  assert.ok(ex);
  const h = H.analyzeHierarchy(parseXml(ex.xml));
  assert.equal(h.hasHierarchy, true);
  assert.equal(h.maxDepth, 2);
  assert.equal(h.totalExpandable, 5);
  assert.deepEqual(h.childrenByContainer.Process_ProductLifecycle, ["L1_Sub_Design", "L1_Sub_Dev", "L1_Sub_Release"]);
  assert.deepEqual(h.childrenByContainer.L1_Sub_Design, ["L2A_Sub_Sec"]);
  assert.deepEqual(h.childrenByContainer.L1_Sub_Dev, ["L2B_Sub_QA"]);
  assert.equal(h.nodes.L1_Sub_Release.sourceKind, "callActivity");
  assert.equal(h.nodes.L1_Sub_Release.targetPlaneElementId, "Process_ReleaseSub");
  assert.deepEqual(h.nodes.L2A_Sub_Sec.path, ["Process_ProductLifecycle", "L1_Sub_Design", "L2A_Sub_Sec"]);
});

test("in-place expansion embeds inner shapes inside container, shifts downstream without overlap, and keeps edges orthogonal", () => {
  const ex = EXAMPLES[0];
  const origShapes = primaryPlaneShapes(parseXml(ex.xml));
  const res = H.buildViewXML(ex.xml, { expandedIds: ["L1_Sub_Design"] });
  const doc = parseXml(res.xml);
  assert.deepEqual(collectDuplicateIds(doc), []);

  const shapes = primaryPlaneShapes(doc);
  const edges = primaryPlaneEdges(doc);
  const host = shapes.L1_Sub_Design;
  assert.equal(host.isExpanded, true);
  assert.ok(host.width > origShapes.L1_Sub_Design.width + 400);
  assert.ok(host.height > origShapes.L1_Sub_Design.height + 60);

  // 下游节点向右平移，绝不与展开容器重叠
  const dw = host.width - origShapes.L1_Sub_Design.width;
  assert.equal(shapes.L1_Sub_Dev.x, origShapes.L1_Sub_Dev.x + dw);
  assert.ok(shapes.L1_Sub_Dev.x > host.x + host.width);

  // 内部节点全部位于展开容器边界之内
  for (const innerId of ["L2A_Start", "L2A_PRD", "L2A_Arch", "L2A_Sub_Sec", "L2A_Signoff", "L2A_End"]) {
    const box = shapes[innerId];
    assert.ok(box, `missing inner shape ${innerId}`);
    assert.ok(box.x >= host.x && box.x + box.width <= host.x + host.width, `${innerId} x out of host`);
    assert.ok(box.y >= host.y + 30 && box.y + box.height <= host.y + host.height, `${innerId} y out of host`);
  }

  // 出入连线保持水平正交并紧贴展开容器左右边
  assertOrthogonal(edges.F_L1_2, "F_L1_2");
  assertOrthogonal(edges.F_L1_3, "F_L1_3");
  assertOrthogonal(edges.F_L1_Rework, "F_L1_Rework");
  assert.equal(edges.F_L1_2.at(-1).x, host.x);
  assert.equal(edges.F_L1_3[0].x, host.x + host.width);
});

test("recursive 3-level in-place expansion and CallActivity expansion produce zero duplicate IDs and valid nested containment", () => {
  const ex = EXAMPLES[0];
  const h = H.analyzeHierarchy(parseXml(ex.xml));
  const res = H.buildViewXML(ex.xml, { expandedIds: h.order });
  const doc = parseXml(res.xml);
  assert.deepEqual(collectDuplicateIds(doc), []);
  assert.equal(res.expandedCallActivities.L1_Sub_Release, "Process_ReleaseSub");

  const shapes = primaryPlaneShapes(doc);
  // L3 安全评审容器被 L2 方案设计容器完整包裹，L3 内部节点又被 L3 容器完整包裹
  const l2 = shapes.L1_Sub_Design;
  const l3 = shapes.L2A_Sub_Sec;
  const l3Task = shapes.L3S_Threat;
  assert.ok(l3.isExpanded);
  assert.ok(l3.x > l2.x && l3.x + l3.width < l2.x + l2.width);
  assert.ok(l3Task.x > l3.x && l3Task.x + l3Task.width < l3.x + l3.width);
  // CallActivity 内部任务也成功内联展开
  assert.ok(shapes.L1_Sub_Release.isExpanded);
  assert.ok(shapes.L2C_Canary);
  assert.ok(shapes.L2C_Canary.x > shapes.L1_Sub_Release.x);
});

test("focus drill-down promotes L2, L3, or CallActivity plane cleanly with ancestor breadcrumb trail", () => {
  const ex = EXAMPLES[0];
  const h = H.analyzeHierarchy(parseXml(ex.xml));

  const trail = H.ancestorTrail(h, "L2A_Sub_Sec");
  assert.deepEqual(trail.map((t) => [t.id, t.depth]), [
    [null, 0],
    ["L1_Sub_Design", 1],
    ["L2A_Sub_Sec", 2]
  ]);

  for (const focusId of ["L1_Sub_Design", "L2A_Sub_Sec", "L1_Sub_Release"]) {
    const res = H.buildViewXML(ex.xml, { focusId, expandedIds: [] });
    const doc = parseXml(res.xml);
    assert.deepEqual(collectDuplicateIds(doc), []);
    const shapes = primaryPlaneShapes(doc);
    assert.ok(Object.keys(shapes).length >= 5);
  }
});

test("counts hidden X-ray filter matches inside collapsed multi-level subprocesses", () => {
  const ex = EXAMPLES[0];
  const doc = parseXml(ex.xml);
  const h = H.analyzeHierarchy(doc);
  const allNodes = P.extractNodes(doc);
  const allById = Object.fromEntries(allNodes.map((n) => [n.id, n]));
  // 顶层视图只显示 L1 节点，安全合规部全部隐藏在 L2/L3 子流程内部
  const visibleTop = new Set([
    "L1_Start", "L1_Intake", "L1_Sub_Design", "L1_Sub_Dev",
    "L1_GW_Ready", "L1_Sub_Release", "L1_Ops", "L1_End"
  ]);
  const counts = H.countHiddenMatches(h, allById, "负责部门", ["安全合规部"], visibleTop, P);
  assert.ok(counts.L1_Sub_Design >= 4);
  assert.ok(counts.L2A_Sub_Sec >= 3);
  assert.equal(counts.L1_Sub_Dev, 1);
  assert.equal(counts.L2B_Sub_QA, 1);
  assert.equal(counts.L1_Sub_Release, undefined);
});

test("handles inline-expanded subprocess collapse and focus, plus shared CallActivity and cycle protection", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="${BPMN_NS}" xmlns:bpmndi="${BPMNDI_NS}" xmlns:dc="${DC_NS}" xmlns:di="${DI_NS}" id="EdgeCases">
  <bpmn:process id="P_Main" name="主流程">
    <bpmn:subProcess id="InlineSub" name="内联子流程">
      <bpmn:startEvent id="IS_1"/><bpmn:task id="IS_2" name="内部任务"/>
      <bpmn:sequenceFlow id="IF_1" sourceRef="IS_1" targetRef="IS_2"/>
    </bpmn:subProcess>
    <bpmn:callActivity id="Call_1" name="调用1" calledElement="P_Shared"/>
    <bpmn:callActivity id="Call_2" name="调用2" calledElement="P_Shared"/>
    <bpmn:sequenceFlow id="MF_1" sourceRef="InlineSub" targetRef="Call_1"/>
    <bpmn:sequenceFlow id="MF_2" sourceRef="Call_1" targetRef="Call_2"/>
  </bpmn:process>
  <bpmn:process id="P_Shared" name="公共流程">
    <bpmn:task id="SH_Task" name="公共任务"/>
    <bpmn:callActivity id="SH_SelfCycle" name="自循环" calledElement="P_Shared"/>
    <bpmn:sequenceFlow id="SF_1" sourceRef="SH_Task" targetRef="SH_SelfCycle"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D1"><bpmndi:BPMNPlane id="Pl1" bpmnElement="P_Main">
    <bpmndi:BPMNShape id="InlineSub_di" bpmnElement="InlineSub" isExpanded="true"><dc:Bounds x="40" y="40" width="280" height="140"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="IS_1_di" bpmnElement="IS_1"><dc:Bounds x="70" y="92" width="36" height="36"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="IS_2_di" bpmnElement="IS_2"><dc:Bounds x="160" y="70" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="Call_1_di" bpmnElement="Call_1"><dc:Bounds x="380" y="70" width="120" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="Call_2_di" bpmnElement="Call_2"><dc:Bounds x="560" y="70" width="120" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="IF_1_di" bpmnElement="IF_1"><di:waypoint x="106" y="110"/><di:waypoint x="160" y="110"/></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="MF_1_di" bpmnElement="MF_1"><di:waypoint x="320" y="110"/><di:waypoint x="380" y="110"/></bpmndi:BPMNEdge>
    <bpmndi:BPMNEdge id="MF_2_di" bpmnElement="MF_2"><di:waypoint x="500" y="110"/><di:waypoint x="560" y="110"/></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
  <bpmndi:BPMNDiagram id="D2"><bpmndi:BPMNPlane id="Pl2" bpmnElement="P_Shared">
    <bpmndi:BPMNShape id="SH_Task_di" bpmnElement="SH_Task"><dc:Bounds x="40" y="40" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="SH_SelfCycle_di" bpmnElement="SH_SelfCycle"><dc:Bounds x="190" y="40" width="100" height="80"/></bpmndi:BPMNShape>
    <bpmndi:BPMNEdge id="SF_1_di" bpmnElement="SF_1"><di:waypoint x="140" y="80"/><di:waypoint x="190" y="80"/></bpmndi:BPMNEdge>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>`;

  const h = H.analyzeHierarchy(parseXml(xml));
  assert.equal(h.nodes.InlineSub.sourceKind, "inline");
  assert.equal(h.nodes.InlineSub.initiallyExpanded, true);
  assert.deepEqual(H.defaultExpandedIds(h), ["InlineSub"]);
  // 自引用循环被安全截断，不会死循环
  assert.equal(h.nodes.SH_SelfCycle, undefined);

  // 折叠原本内联展开的子流程 + 同时展开两个指向同一 process 的 CallActivity
  const view = H.buildViewXML(xml, { expandedIds: ["Call_1", "Call_2"] });
  const doc = parseXml(view.xml);
  assert.deepEqual(collectDuplicateIds(doc), []);
  const shapes = primaryPlaneShapes(doc);
  assert.equal(shapes.InlineSub.isExpanded, false);
  assert.equal(shapes.IS_2, undefined);
  assert.ok(shapes.Call_1.isExpanded && shapes.Call_2.isExpanded);
  assert.ok(shapes.Call_1__SH_Task && shapes.Call_2__SH_Task);

  // 聚焦到原本内联展开的子流程
  const focused = H.buildViewXML(xml, { focusId: "InlineSub", expandedIds: [] });
  const fdoc = parseXml(focused.xml);
  assert.deepEqual(collectDuplicateIds(fdoc), []);
  assert.ok(primaryPlaneShapes(fdoc).IS_2);
});
