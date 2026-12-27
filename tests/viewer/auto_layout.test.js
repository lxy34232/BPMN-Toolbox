// 测试 bpmn2graphml/viewer/auto_layout.js（ELK 自动布局：多泳池/嵌套泳道、多层展开子流程、边界事件、消息流）。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DOMParser, XMLSerializer } = require("@xmldom/xmldom");

global.DOMParser = DOMParser;
global.XMLSerializer = XMLSerializer;

const P = require("../../bpmn2graphml/viewer/properties.js");
const H = require("../../bpmn2graphml/viewer/hierarchy.js");
const L = require("../../bpmn2graphml/viewer/auto_layout.js");

const BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
const DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
const DI_NS = "http://www.omg.org/spec/DD/20100524/DI";

function parseXml(xml) {
  return new DOMParser().parseFromString(xml, "application/xml");
}

function shapeMapOf(doc, planeIndex = 0) {
  const planes = doc.getElementsByTagNameNS(BPMNDI_NS, "BPMNPlane");
  assert.ok(planes.length > planeIndex);
  const map = {};
  const plane = planes[planeIndex];
  for (let i = 0; i < plane.childNodes.length; i++) {
    const ch = plane.childNodes[i];
    if (ch.nodeType === 1 && ch.localName === "BPMNShape") {
      const ref = ch.getAttribute("bpmnElement");
      const b = ch.getElementsByTagNameNS(DC_NS, "Bounds")[0];
      map[ref] = {
        x: Number(b.getAttribute("x")),
        y: Number(b.getAttribute("y")),
        width: Number(b.getAttribute("width")),
        height: Number(b.getAttribute("height")),
        isExpanded: ch.getAttribute("isExpanded"),
        isHorizontal: ch.getAttribute("isHorizontal"),
        isMarkerVisible: ch.getAttribute("isMarkerVisible")
      };
    }
  }
  return map;
}

function edgeMapOf(doc, planeIndex = 0) {
  const planes = doc.getElementsByTagNameNS(BPMNDI_NS, "BPMNPlane");
  assert.ok(planes.length > planeIndex);
  const map = {};
  const plane = planes[planeIndex];
  for (let i = 0; i < plane.childNodes.length; i++) {
    const ch = plane.childNodes[i];
    if (ch.nodeType === 1 && ch.localName === "BPMNEdge") {
      const ref = ch.getAttribute("bpmnElement");
      const pts = [];
      const wps = ch.getElementsByTagNameNS(DI_NS, "waypoint");
      for (let j = 0; j < wps.length; j++) {
        pts.push({ x: Number(wps[j].getAttribute("x")), y: Number(wps[j].getAttribute("y")) });
      }
      map[ref] = pts;
    }
  }
  return map;
}

function assertContains(outer, inner, label) {
  assert.ok(outer.x <= inner.x + 1, `${label}: outer.x (${outer.x}) <= inner.x (${inner.x})`);
  assert.ok(outer.y <= inner.y + 1, `${label}: outer.y (${outer.y}) <= inner.y (${inner.y})`);
  assert.ok(outer.x + outer.width >= inner.x + inner.width - 1, `${label}: right bound`);
  assert.ok(outer.y + outer.height >= inner.y + inner.height - 1, `${label}: bottom bound`);
}

function assertNoOverlap(a, b, label) {
  const sep = a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1;
  assert.ok(sep, `${label}: boxes overlap ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
}

function assertOrthogonal(pts, label) {
  assert.ok(pts.length >= 2, `${label}: expected >= 2 waypoints`);
  for (let i = 1; i < pts.length; i++) {
    const dx = Math.abs(pts[i].x - pts[i - 1].x);
    const dy = Math.abs(pts[i].y - pts[i - 1].y);
    assert.ok(dx <= 1 || dy <= 1, `${label}: non-orthogonal segment ${JSON.stringify([pts[i - 1], pts[i]])}`);
  }
}

function assertCardinalTip(pt, box, label) {
  const tips = [
    { x: box.x, y: box.y + box.height / 2 },
    { x: box.x + box.width, y: box.y + box.height / 2 },
    { x: box.x + box.width / 2, y: box.y },
    { x: box.x + box.width / 2, y: box.y + box.height }
  ];
  const hit = tips.some((t) => Math.abs(pt.x - t.x) <= 1.5 && Math.abs(pt.y - t.y) <= 1.5);
  assert.ok(hit, `${label}: point ${JSON.stringify(pt)} does not dock on a cardinal tip of ${JSON.stringify(box)}`);
}

function assertAllGatewaysAndEventsDockedAtTips(doc, planeIndex = 0) {
  const shapes = shapeMapOf(doc, planeIndex);
  const edges = edgeMapOf(doc, planeIndex);
  const typeById = {};
  const edgeEnds = {};
  (function walk(el) {
    if (el.nodeType === 1 && el.namespaceURI === "http://www.omg.org/spec/BPMN/20100524/MODEL") {
      const id = el.getAttribute("id");
      if (id) {
        typeById[id] = el.localName;
        if (el.localName === "sequenceFlow" || el.localName === "messageFlow") {
          edgeEnds[id] = { src: el.getAttribute("sourceRef"), tgt: el.getAttribute("targetRef") };
        }
      }
    }
    for (let i = 0; i < (el.childNodes ? el.childNodes.length : 0); i++) walk(el.childNodes[i]);
  })(doc.documentElement);

  const isTipType = (t) => /Gateway$|Event$/.test(t || "");
  Object.keys(edges).forEach((eid) => {
    const ends = edgeEnds[eid];
    if (!ends) return;
    const pts = edges[eid];
    if (isTipType(typeById[ends.src]) && shapes[ends.src]) {
      assertCardinalTip(pts[0], shapes[ends.src], `${eid} start -> ${ends.src}`);
    }
    if (isTipType(typeById[ends.tgt]) && shapes[ends.tgt]) {
      assertCardinalTip(pts[pts.length - 1], shapes[ends.tgt], `${eid} end -> ${ends.tgt}`);
    }
  });
}

const PURE_SEMANTIC_SWIMLANE_3LEVEL = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:b2g="https://github.com/lxy34232/BPMN2GraphML/properties"
    id="Defs_Swim3">
  <bpmn:collaboration id="Collab_Main">
    <bpmn:participant id="Pool_Internal" name="企业内部审批" processRef="Proc_Internal"/>
    <bpmn:participant id="Pool_Client" name="外部客户"/>
    <bpmn:messageFlow id="MF_Submit" name="提交申请" sourceRef="Pool_Client" targetRef="S1"/>
    <bpmn:messageFlow id="MF_Reply" name="反馈结果" sourceRef="T_Notify" targetRef="Pool_Client"/>
  </bpmn:collaboration>
  <bpmn:process id="Proc_Internal" name="内部审批流程" isExecutable="false">
    <bpmn:laneSet id="LS_Root">
      <bpmn:lane id="Lane_Biz" name="业务部">
        <bpmn:flowNodeRef>S1</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>T_Draft</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>T_Notify</bpmn:flowNodeRef>
        <bpmn:flowNodeRef>E1</bpmn:flowNodeRef>
      </bpmn:lane>
      <bpmn:lane id="Lane_Review" name="评审中心">
        <bpmn:childLaneSet id="CLS_Review">
          <bpmn:lane id="Lane_Tech" name="技术评审组">
            <bpmn:flowNodeRef>Sub_L2</bpmn:flowNodeRef>
            <bpmn:flowNodeRef>B_Timeout</bpmn:flowNodeRef>
          </bpmn:lane>
          <bpmn:lane id="Lane_Fin" name="财务审批组">
            <bpmn:flowNodeRef>GW_Approve</bpmn:flowNodeRef>
            <bpmn:flowNodeRef>T_Escalate</bpmn:flowNodeRef>
          </bpmn:lane>
        </bpmn:childLaneSet>
      </bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="S1" name="收到需求"/>
    <bpmn:userTask id="T_Draft" name="整理需求单">
      <bpmn:extensionElements>
        <b2g:properties>
          <b2g:property name="负责人" value="产品经理"/>
        </b2g:properties>
      </bpmn:extensionElements>
    </bpmn:userTask>
    <bpmn:subProcess id="Sub_L2" name="技术可行性与安全评估">
      <bpmn:startEvent id="L2_S" name="开始评估"/>
      <bpmn:subProcess id="Sub_L3" name="深度安全扫描">
        <bpmn:startEvent id="L3_S" name="启动扫描"/>
        <bpmn:serviceTask id="L3_T1" name="代码静态扫描"/>
        <bpmn:serviceTask id="L3_T2" name="合规规则校验"/>
        <bpmn:endEvent id="L3_E" name="扫描完成"/>
        <bpmn:sequenceFlow id="L3_F1" sourceRef="L3_S" targetRef="L3_T1"/>
        <bpmn:sequenceFlow id="L3_F2" sourceRef="L3_T1" targetRef="L3_T2"/>
        <bpmn:sequenceFlow id="L3_F3" sourceRef="L3_T2" targetRef="L3_E"/>
      </bpmn:subProcess>
      <bpmn:userTask id="L2_T2" name="输出架构评审意见"/>
      <bpmn:endEvent id="L2_E" name="评估完成"/>
      <bpmn:sequenceFlow id="L2_F1" sourceRef="L2_S" targetRef="Sub_L3"/>
      <bpmn:sequenceFlow id="L2_F2" sourceRef="Sub_L3" targetRef="L2_T2"/>
      <bpmn:sequenceFlow id="L2_F3" sourceRef="L2_T2" targetRef="L2_E"/>
    </bpmn:subProcess>
    <bpmn:boundaryEvent id="B_Timeout" name="超时升级" attachedToRef="Sub_L2"/>
    <bpmn:exclusiveGateway id="GW_Approve" name="审批是否通过？"/>
    <bpmn:userTask id="T_Escalate" name="异常升级处理"/>
    <bpmn:sendTask id="T_Notify" name="通知客户结果"/>
    <bpmn:endEvent id="E1" name="归档结束"/>
    <bpmn:sequenceFlow id="F1" sourceRef="S1" targetRef="T_Draft"/>
    <bpmn:sequenceFlow id="F2" sourceRef="T_Draft" targetRef="Sub_L2"/>
    <bpmn:sequenceFlow id="F3" sourceRef="Sub_L2" targetRef="GW_Approve"/>
    <bpmn:sequenceFlow id="F4" name="通过" sourceRef="GW_Approve" targetRef="T_Notify"/>
    <bpmn:sequenceFlow id="F5" name="驳回修改" sourceRef="GW_Approve" targetRef="T_Draft"/>
    <bpmn:sequenceFlow id="F6" sourceRef="B_Timeout" targetRef="T_Escalate"/>
    <bpmn:sequenceFlow id="F7" sourceRef="T_Escalate" targetRef="T_Notify"/>
    <bpmn:sequenceFlow id="F8" sourceRef="T_Notify" targetRef="E1"/>
  </bpmn:process>
</bpmn:definitions>`;

test("auto-layouts pure-semantic collaboration with nested lanes, 3-level expanded subprocesses, boundary events, and message flows", async () => {
  const beforeDoc = parseXml(PURE_SEMANTIC_SWIMLANE_3LEVEL);
  assert.equal(P.hasDiagram(beforeDoc), false);

  const res = await L.layoutBpmnXml(PURE_SEMANTIC_SWIMLANE_3LEVEL, {
    direction: "RIGHT",
    subProcessMode: "expanded"
  });
  const doc = parseXml(res.xml);
  assert.equal(P.hasDiagram(doc), true);

  // 扩展属性完整保留
  const nodes = P.extractNodes(doc);
  const draft = nodes.find((n) => n.id === "T_Draft");
  assert.deepEqual(draft.props, { "负责人": ["产品经理"] });

  const shapes = shapeMapOf(doc, 0);
  const edges = edgeMapOf(doc, 0);

  // 泳池与嵌套泳道几何包含与对齐
  assert.equal(shapes.Pool_Internal.isHorizontal, "true");
  assert.equal(shapes.Pool_Client.isHorizontal, "true");
  assert.equal(shapes.Pool_Internal.width, shapes.Pool_Client.width);
  assertContains(shapes.Pool_Internal, shapes.Lane_Biz, "Pool contains Lane_Biz");
  assertContains(shapes.Pool_Internal, shapes.Lane_Review, "Pool contains Lane_Review");
  assertContains(shapes.Lane_Review, shapes.Lane_Tech, "Lane_Review contains Lane_Tech");
  assertContains(shapes.Lane_Review, shapes.Lane_Fin, "Lane_Review contains Lane_Fin");
  assertNoOverlap(shapes.Lane_Biz, shapes.Lane_Review, "Lane_Biz vs Lane_Review");
  assertNoOverlap(shapes.Lane_Tech, shapes.Lane_Fin, "Lane_Tech vs Lane_Fin");
  assertNoOverlap(shapes.Pool_Internal, shapes.Pool_Client, "Pool_Internal vs Pool_Client");

  // 多层展开子流程严格包含，无越界
  assert.equal(shapes.Sub_L2.isExpanded, "true");
  assert.equal(shapes.Sub_L3.isExpanded, "true");
  assert.equal(shapes.GW_Approve.isMarkerVisible, "true");
  assertContains(shapes.Lane_Tech, shapes.Sub_L2, "Lane_Tech contains Sub_L2");
  assertContains(shapes.Sub_L2, shapes.Sub_L3, "Sub_L2 contains Sub_L3");
  ["L3_S", "L3_T1", "L3_T2", "L3_E"].forEach((id) => {
    assertContains(shapes.Sub_L3, shapes[id], `Sub_L3 contains ${id}`);
  });
  ["L2_S", "Sub_L3", "L2_T2", "L2_E"].forEach((id) => {
    assertContains(shapes.Sub_L2, shapes[id], `Sub_L2 contains ${id}`);
  });
  ["S1", "T_Draft", "T_Notify", "E1"].forEach((id) => {
    assertContains(shapes.Lane_Biz, shapes[id], `Lane_Biz contains ${id}`);
  });
  ["GW_Approve", "T_Escalate"].forEach((id) => {
    assertContains(shapes.Lane_Fin, shapes[id], `Lane_Fin contains ${id}`);
  });

  // 同泳道流节点无重叠且从左到右推进
  assertNoOverlap(shapes.S1, shapes.T_Draft, "S1 vs T_Draft");
  assertNoOverlap(shapes.T_Draft, shapes.T_Notify, "T_Draft vs T_Notify");
  assertNoOverlap(shapes.T_Notify, shapes.E1, "T_Notify vs E1");
  assertNoOverlap(shapes.GW_Approve, shapes.T_Escalate, "GW_Approve vs T_Escalate");
  assert.ok(shapes.S1.x < shapes.T_Draft.x && shapes.T_Draft.x < shapes.Sub_L2.x);
  assert.ok(shapes.Sub_L2.x < shapes.GW_Approve.x && shapes.GW_Approve.x < shapes.T_Notify.x);
  assert.ok(shapes.T_Notify.x < shapes.E1.x);

  // 边界事件贴附于宿主子流程底部边框
  assert.ok(Math.abs((shapes.B_Timeout.y + shapes.B_Timeout.height / 2) - (shapes.Sub_L2.y + shapes.Sub_L2.height)) <= 1);

  // 所有顺序流和消息流严格正交，所有网关/事件均严格从四向尖端接入，且同轨道相邻节点直连为 2 点
  Object.keys(edges).forEach((eid) => assertOrthogonal(edges[eid], eid));
  assertAllGatewaysAndEventsDockedAtTips(doc, 0);
  assert.equal(edges.F1.length, 2);
  assert.equal(edges.F8.length, 2);
  assert.ok(edges.MF_Submit && edges.MF_Reply);

  // 输出可直接交给 hierarchy.js 做分层透视（全收起与逐层收起均保持泳池/泳道齐平且无重叠）
  const h = H.analyzeHierarchy(doc);
  assert.equal(h.hasHierarchy, true);
  assert.equal(h.maxDepth, 2);
  assert.deepEqual(h.order, ["Sub_L2", "Sub_L3"]);
  const collapsedView = H.buildViewXML(res.xml, { expandedIds: [] });
  const collapsedShapes = shapeMapOf(parseXml(collapsedView.xml), 0);
  assert.equal(collapsedShapes.Sub_L2.isExpanded, "false");
  assert.equal(collapsedShapes.Pool_Internal.x + collapsedShapes.Pool_Internal.width,
    collapsedShapes.Lane_Biz.x + collapsedShapes.Lane_Biz.width);

  const partialSwim = H.buildViewXML(res.xml, { expandedIds: ["Sub_L2"] });
  const psShapes = shapeMapOf(parseXml(partialSwim.xml), 0);
  assert.equal(psShapes.Sub_L2.isExpanded, "true");
  assert.equal(psShapes.Sub_L3.isExpanded, "false");
  assertContains(psShapes.Lane_Tech, psShapes.Sub_L2, "Lane_Tech contains shrunken Sub_L2");
  assertContains(psShapes.Sub_L2, psShapes.L2_E, "Shrunken Sub_L2 contains L2_E");
  assert.ok(psShapes.Sub_L2.x + psShapes.Sub_L2.width + 16 < psShapes.GW_Approve.x,
    "GW_Approve stays cleanly outside shrunken Sub_L2");
  assert.equal(psShapes.Pool_Internal.x + psShapes.Pool_Internal.width,
    psShapes.Lane_Biz.x + psShapes.Lane_Biz.width);
});

test("supports vertical (DOWN) swimlane layout direction", async () => {
  const res = await L.layoutBpmnXml(PURE_SEMANTIC_SWIMLANE_3LEVEL, {
    direction: "DOWN",
    subProcessMode: "expanded"
  });
  const doc = parseXml(res.xml);
  const shapes = shapeMapOf(doc, 0);
  const edges = edgeMapOf(doc, 0);

  assert.equal(shapes.Pool_Internal.isHorizontal, "false");
  assert.equal(shapes.Lane_Biz.isHorizontal, "false");
  assert.equal(shapes.Lane_Tech.isHorizontal, "false");
  // 纵向泳道按横向并排，流程沿 Y 轴向下推进
  assert.ok(shapes.Lane_Biz.x < shapes.Lane_Review.x);
  assert.ok(shapes.S1.y < shapes.T_Draft.y && shapes.T_Draft.y < shapes.Sub_L2.y);
  assert.ok(shapes.T_Notify.y < shapes.E1.y);
  Object.keys(edges).forEach((eid) => assertOrthogonal(edges[eid], eid));
});

test("supports collapsed subprocess mode with separate BPMNDiagram planes", async () => {
  const res = await L.layoutBpmnXml(PURE_SEMANTIC_SWIMLANE_3LEVEL, {
    direction: "RIGHT",
    subProcessMode: "collapsed"
  });
  const doc = parseXml(res.xml);
  const planes = doc.getElementsByTagNameNS(BPMNDI_NS, "BPMNPlane");
  assert.equal(planes.length, 3); // Collaboration + Sub_L2 + Sub_L3
  const primary = shapeMapOf(doc, 0);
  assert.equal(primary.Sub_L2.isExpanded, "false");
  assert.equal(primary.L2_S, undefined);
  const h = H.analyzeHierarchy(doc);
  assert.equal(h.hasHierarchy, true);
  assert.equal(h.nodes.Sub_L2.sourceKind, "plane");
  assert.equal(h.nodes.Sub_L3.sourceKind, "plane");
});

test("re-layouts 3-level hierarchical example with top-level alignment, unified sibling heights, and clean L/U routing", async () => {
  const examplePath = path.join(__dirname, "../../examples/product-lifecycle-3level.bpmn");
  const xml = fs.readFileSync(examplePath, "utf8");
  const res = await L.layoutBpmnXml(xml, { direction: "RIGHT", subProcessMode: "expanded" });
  const doc = parseXml(res.xml);
  const planes = doc.getElementsByTagNameNS(BPMNDI_NS, "BPMNPlane");
  assert.equal(planes.length, 2); // 主流程 + 被 CallActivity 调用的独立子流程
  const shapes = shapeMapOf(doc, 0);
  const edges = edgeMapOf(doc, 0);
  Object.keys(edges).forEach((eid) => assertOrthogonal(edges[eid], eid));
  assertAllGatewaysAndEventsDockedAtTips(doc, 0);

  // 顶层主干所有 8 个元素严格共享同一水平中心线，不会被回边拉偏
  const topIds = ["L1_Start", "L1_Intake", "L1_Sub_Design", "L1_Sub_Dev", "L1_GW_Ready", "L1_Sub_Release", "L1_Ops", "L1_End"];
  const trunkCy = shapes.L1_Start.y + shapes.L1_Start.height / 2;
  topIds.forEach((id) => {
    const cy = shapes[id].y + shapes[id].height / 2;
    assert.ok(Math.abs(cy - trunkCy) <= 1, `${id} cy (${cy}) should match top trunk (${trunkCy})`);
  });

  // 同排兄弟子流程统一高度且上下对齐，消除参差不齐
  assert.equal(shapes.L1_Sub_Design.y, shapes.L1_Sub_Dev.y);
  assert.equal(shapes.L1_Sub_Design.height, shapes.L1_Sub_Dev.height);

  // 并行分支镜像对称且全部采用 3 点单拐点 L 形，无微小错位折线
  ["F_L2B_2", "F_L2B_3", "F_L2B_4", "F_L2B_5", "F_L3Q_2", "F_L3Q_3", "F_L3Q_5", "F_L3Q_6"].forEach((eid) => {
    assert.equal(edges[eid].length, 3, `${eid} should be a clean 3-point L-shape`);
  });
  // 返工循环形成规整矩形与独立底部 U 形通道
  assert.equal(edges.F_L3S_Fail.length, 3);
  assert.equal(edges.F_L3S_Loop.length, 3);
  assert.equal(edges.F_L1_Rework.length, 4);

  const h = H.analyzeHierarchy(doc);
  assert.equal(h.hasHierarchy, true);
  assert.ok(h.totalExpandable >= 4);

  // 回归测试：自动布局后仅展开 L2「方案设计与架构评审」、收起 L3 与其余 L2 时，外框须正确收缩且不吞并右侧兄弟节点，回边标签居中跟随
  const partial1 = H.buildViewXML(res.xml, { expandedIds: ["L1_Sub_Design"] });
  const p1Doc = parseXml(partial1.xml);
  const p1Shapes = shapeMapOf(p1Doc, 0);
  const p1Edges = edgeMapOf(p1Doc, 0);
  assert.equal(p1Shapes.L1_Sub_Design.isExpanded, "true");
  assert.equal(p1Shapes.L2A_Sub_Sec.isExpanded, "false");
  assert.equal(p1Shapes.L1_Sub_Dev.isExpanded, "false");
  assertContains(p1Shapes.L1_Sub_Design, p1Shapes.L2A_End, "L1_Sub_Design contains L2A_End");
  assert.ok(p1Shapes.L1_Sub_Design.x + p1Shapes.L1_Sub_Design.width + 20 < p1Shapes.L1_Sub_Dev.x,
    "L1_Sub_Dev must stay cleanly to the right of shrunken L1_Sub_Design");
  assertNoOverlap(p1Shapes.L1_Sub_Design, p1Shapes.L1_Sub_Dev, "L1_Sub_Design vs L1_Sub_Dev");
  assertNoOverlap(p1Shapes.L1_Sub_Design, p1Shapes.L1_GW_Ready, "L1_Sub_Design vs L1_GW_Ready");
  Object.keys(p1Edges).forEach((eid) => assertOrthogonal(p1Edges[eid], eid));
  // 验证 F_L1_Rework 标签严格保持在回边水平段范围内，而非飘到右侧
  const reworkEdgeEl = Array.from(p1Doc.getElementsByTagNameNS(BPMNDI_NS, "BPMNEdge"))
    .find((el) => el.getAttribute("bpmnElement") === "F_L1_Rework");
  const reworkLblBounds = reworkEdgeEl.getElementsByTagNameNS(DC_NS, "Bounds")[0];
  const lblCenterX = Number(reworkLblBounds.getAttribute("x")) + Number(reworkLblBounds.getAttribute("width")) / 2;
  const rwXs = p1Edges.F_L1_Rework.map((pt) => pt.x);
  assert.ok(lblCenterX >= Math.min(...rwXs) && lblCenterX <= Math.max(...rwXs),
    `F_L1_Rework label center x=${lblCenterX} must lie within [${Math.min(...rwXs)}, ${Math.max(...rwXs)}]`);

  // 回归测试：仅展开 L2「迭代研发与质量门禁」、收起 L3「自动化测试与性能压测」
  const partial2 = H.buildViewXML(res.xml, { expandedIds: ["L1_Sub_Dev"] });
  const p2Shapes = shapeMapOf(parseXml(partial2.xml), 0);
  assert.equal(p2Shapes.L1_Sub_Dev.isExpanded, "true");
  assert.equal(p2Shapes.L2B_Sub_QA.isExpanded, "false");
  assertContains(p2Shapes.L1_Sub_Dev, p2Shapes.L2B_FE, "L1_Sub_Dev still wraps parallel branch L2B_FE");
  assertContains(p2Shapes.L1_Sub_Dev, p2Shapes.L2B_BE, "L1_Sub_Dev still wraps parallel branch L2B_BE");
  assert.ok(p2Shapes.L1_Sub_Dev.x + p2Shapes.L1_Sub_Dev.width + 20 < p2Shapes.L1_GW_Ready.x,
    "L1_GW_Ready must stay cleanly to the right of shrunken L1_Sub_Dev");

  // 回归测试：纵向布局（DOWN）下全收起与仅展开 L2 时，所有顶层节点与内联子节点严格保持同一垂直中心线，回边绕行右侧不穿盒
  const downRes = await L.layoutBpmnXml(xml, { direction: "DOWN", subProcessMode: "expanded" });
  const downCollapsed = H.buildViewXML(downRes.xml, { expandedIds: [] });
  const dcDoc = parseXml(downCollapsed.xml);
  const dcShapes = shapeMapOf(dcDoc, 0);
  const dcEdges = edgeMapOf(dcDoc, 0);
  const spineCx = dcShapes.L1_Start.x + dcShapes.L1_Start.width / 2;
  topIds.forEach((id) => {
    const cx = dcShapes[id].x + dcShapes[id].width / 2;
    assert.ok(Math.abs(cx - spineCx) <= 1, `DOWN collapsed ${id} cx (${cx}) should match spine (${spineCx})`);
  });
  assert.equal(dcEdges.F_L1_2.length, 2);
  assert.equal(dcEdges.F_L1_3.length, 2);
  assert.equal(dcEdges.F_L1_4.length, 2);
  // 回边全部位于 L1_Sub_Dev 右侧外沿，绝不向左穿回节点内部
  const devRight = dcShapes.L1_Sub_Dev.x + dcShapes.L1_Sub_Dev.width;
  assert.ok(dcEdges.F_L1_Rework[1].x > devRight + 10 && dcEdges.F_L1_Rework[2].x > devRight + 10,
    "DOWN F_L1_Rework return channel must stay cleanly to the right of L1_Sub_Dev");

  const downPartial = H.buildViewXML(downRes.xml, { expandedIds: ["L1_Sub_Design"] });
  const dpShapes = shapeMapOf(parseXml(downPartial.xml), 0);
  const dpSpine = dpShapes.L1_Start.x + dpShapes.L1_Start.width / 2;
  ["L1_Sub_Design", "L2A_Start", "L2A_Sub_Sec", "L2A_End", "L1_Sub_Dev", "L1_GW_Ready", "L1_End"].forEach((id) => {
    const cx = dpShapes[id].x + dpShapes[id].width / 2;
    assert.ok(Math.abs(cx - dpSpine) <= 1, `DOWN partial ${id} cx (${cx}) should match spine (${dpSpine})`);
  });
  assert.ok(dpShapes.L1_Sub_Design.y + dpShapes.L1_Sub_Design.height + 20 < dpShapes.L1_Sub_Dev.y);
});

test("re-layouts 2-level ecommerce example keeping bypass trunk straight and optional branches cleanly below", async () => {
  const examplePath = path.join(__dirname, "../../examples/ecommerce-fulfillment-2level.bpmn");
  const xml = fs.readFileSync(examplePath, "utf8");
  const res = await L.layoutBpmnXml(xml, { direction: "RIGHT", subProcessMode: "expanded" });
  const doc = parseXml(res.xml);
  const shapes = shapeMapOf(doc, 0);
  const edges = edgeMapOf(doc, 0);
  Object.keys(edges).forEach((eid) => assertOrthogonal(edges[eid], eid));
  assertAllGatewaysAndEventsDockedAtTips(doc, 0);

  // 顶层直通主干（含 EC_End）严格对齐，同排子流程高度统一
  const trunkCy = shapes.EC_Start.y + shapes.EC_Start.height / 2;
  ["EC_Pay", "EC_Sub_Risk", "EC_Sub_WMS", "EC_Confirm", "EC_GW_After", "EC_End"].forEach((id) => {
    assert.equal(shapes[id].y + shapes[id].height / 2, trunkCy, `${id} should align with trunk`);
  });
  assert.equal(shapes.EC_Sub_Risk.height, shapes.EC_Sub_WMS.height);
  assert.equal(edges.FEC_No.length, 2);
  assert.equal(edges.FR_Low.length, 2);
  assert.equal(edges.FEC_Yes.length, 3);
  assert.equal(edges.FEC_Done.length, 3);
  assert.equal(edges.FR_High.length, 3);
  assert.equal(edges.FR_Pass.length, 3);
});

test("layouts data objects, text annotations, and associations cleanly", async () => {
  const withArtifacts = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" id="Defs_Art">
  <bpmn:process id="P_Art" isExecutable="false">
    <bpmn:startEvent id="S" name="开始"/>
    <bpmn:userTask id="T" name="填写表单">
      <bpmn:dataOutputAssociation id="DOA_1">
        <bpmn:targetRef>DO_1</bpmn:targetRef>
      </bpmn:dataOutputAssociation>
    </bpmn:userTask>
    <bpmn:dataObjectReference id="DO_1" name="审批单"/>
    <bpmn:textAnnotation id="Ann_1"><bpmn:text>需附件证明</bpmn:text></bpmn:textAnnotation>
    <bpmn:association id="Assoc_1" sourceRef="T" targetRef="Ann_1"/>
    <bpmn:endEvent id="E" name="结束"/>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="T"/>
    <bpmn:sequenceFlow id="F2" sourceRef="T" targetRef="E"/>
  </bpmn:process>
</bpmn:definitions>`;
  const res = await L.layoutBpmnXml(withArtifacts);
  const doc = parseXml(res.xml);
  const shapes = shapeMapOf(doc, 0);
  const edges = edgeMapOf(doc, 0);
  assert.ok(shapes.DO_1 && shapes.Ann_1);
  assert.ok(edges.DOA_1 && edges.Assoc_1);
  Object.keys(edges).forEach((eid) => assertOrthogonal(edges[eid], eid));
});
