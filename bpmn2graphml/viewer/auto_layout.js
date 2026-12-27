/*
 * BPMN 2.0 自动布局引擎（基于 Eclipse Layout Kernel / elkjs，自顶向下约束分层架构）。
 *
 * 三阶段自顶向下约束布局：
 * 1. 顶层骨架先行：剥离回边得到纯前向 DAG，以统一标准尺寸运行 ELK layered 确定全局列序、
 *    交叉最小化顺序与规范的逻辑行/泳道轨道（保证主干严格水平/垂直对齐、并行分支镜像对称）。
 * 2. 约束下级布局：在顶层方向、对齐基准与紧凑间距约束下，递归布局各级嵌套子流程，并统一同排
 *    兄弟子流程的外框高度，将子流程内部主干中线对齐父级主干中线。
 * 3. 同步扩展与规范正交布线：按顶层列/行/泳道网格同步扩展尺寸（避免参差不齐），并以 BPMN
 *    规范端口（网关菱形与事件圆形严格四向尖端接入、分支单拐点 L 形、回边独立底部/外侧通道、
 *    跨泳道与消息流稀疏正交网格 A* 避障）完成全部连线与标签避让。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(root);
  else root.B2GAutoLayout = factory(root);
})(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";

  var BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
  var BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
  var DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
  var DI_NS = "http://www.omg.org/spec/DD/20100524/DI";
  var XMLNS_NS = "http://www.w3.org/2000/xmlns/";

  var EVENT_TYPES = {
    startEvent: 1, endEvent: 1, intermediateThrowEvent: 1,
    intermediateCatchEvent: 1, boundaryEvent: 1
  };
  var GATEWAY_TYPES = {
    exclusiveGateway: 1, parallelGateway: 1, inclusiveGateway: 1,
    eventBasedGateway: 1, complexGateway: 1
  };
  var ACTIVITY_TYPES = {
    task: 1, manualTask: 1, userTask: 1, serviceTask: 1, scriptTask: 1,
    sendTask: 1, receiveTask: 1, businessRuleTask: 1, subProcess: 1,
    callActivity: 1, adHocSubProcess: 1, transaction: 1
  };
  var ARTIFACT_TYPES = {
    dataObjectReference: 1, dataStoreReference: 1, textAnnotation: 1
  };
  var SUBPROCESS_TYPES = {
    subProcess: 1, adHocSubProcess: 1, transaction: 1
  };
  var FLOW_NODE_TYPES = Object.assign({}, EVENT_TYPES, GATEWAY_TYPES, ACTIVITY_TYPES);
  var ALL_NODE_TYPES = Object.assign({}, FLOW_NODE_TYPES, ARTIFACT_TYPES);

  var POOL_HEADER = 30;
  var LANE_HEADER = 30;
  var POOL_GAP = 64;
  var COLLAPSED_POOL_THICKNESS = 76;
  var LANE_MIN_THICKNESS = 152;
  var LANE_PAD_MAIN = 48;
  var LANE_PAD_CROSS = 34;
  var TRACK_GAP = 48;
  var DIAGRAM_ORIGIN = { x: 40, y: 40 };

  function resolveELK(customElk) {
    if (customElk) return customElk;
    if (root && typeof root.ELK === "function") return root.ELK;
    if (typeof require === "function") {
      try {
        return require("./vendor/elkjs/elk.bundled.js");
      } catch (err) {
        return require("elkjs");
      }
    }
    throw new Error("未找到 ELK 布局引擎（请确认已加载 vendor/elkjs/elk.bundled.js）。");
  }

  function snap(v) {
    return Math.round(v);
  }

  function evenSnap(v) {
    return Math.round(v / 2) * 2;
  }

  function fmt(v) {
    return String(Math.round(v * 100) / 100);
  }

  /* -------------------- 文本与默认图形尺寸估算 -------------------- */

  function measureTextBox(text, maxWidth) {
    var clean = String(text || "").trim();
    if (!clean) return { width: 0, height: 0 };
    var limit = maxWidth || 120;
    var lines = clean.split(/\r?\n/);
    var maxLineW = 0;
    var totalLines = 0;
    lines.forEach(function (line) {
      var w = 0;
      for (var i = 0; i < line.length; i++) {
        w += line.charCodeAt(i) > 255 ? 12.5 : 7.2;
      }
      if (w <= limit) {
        totalLines += 1;
        maxLineW = Math.max(maxLineW, w);
      } else {
        totalLines += Math.ceil(w / limit);
        maxLineW = Math.max(maxLineW, limit);
      }
    });
    return {
      width: Math.max(24, Math.ceil(maxLineW + 10)),
      height: Math.max(16, totalLines * 17 + 4)
    };
  }

  function defaultNodeSize(node) {
    var t = node.type;
    if (EVENT_TYPES[t]) return { width: 36, height: 36 };
    if (GATEWAY_TYPES[t]) return { width: 50, height: 50 };
    if (t === "dataObjectReference") return { width: 36, height: 50 };
    if (t === "dataStoreReference") return { width: 50, height: 50 };
    if (t === "textAnnotation") {
      var tb = measureTextBox(node.name || "", 150);
      return { width: Math.max(110, Math.min(200, tb.width + 16)), height: Math.max(36, tb.height + 12) };
    }
    if (SUBPROCESS_TYPES[t]) return { width: 136, height: 80 };
    var name = String(node.name || "").trim();
    var units = 0;
    for (var i = 0; i < name.length; i++) units += name.charCodeAt(i) > 255 ? 1 : 0.55;
    if (units > 22) return { width: 136, height: 84 };
    if (units > 14) return { width: 118, height: 80 };
    return { width: 100, height: 80 };
  }

  function hasExternalLabel(type) {
    return Boolean(EVENT_TYPES[type] || GATEWAY_TYPES[type] ||
      type === "dataObjectReference" || type === "dataStoreReference");
  }

  function subPaddingForDepth(depth) {
    // 越深层的子流程采用更紧凑规范的内边距，避免多层嵌套过度膨胀
    if (depth >= 2) return { left: 28, right: 28, top: 42, bottom: 26 };
    if (depth === 1) return { left: 32, right: 32, top: 46, bottom: 30 };
    return { left: 36, right: 36, top: 48, bottom: 32 };
  }

  function spacingForDepth(depth, hasLanes) {
    if (hasLanes) return { colGap: 68, rowGap: 44, branchGap: 36 };
    if (depth >= 2) return { colGap: 52, rowGap: 36, branchGap: 30 };
    if (depth === 1) return { colGap: 56, rowGap: 40, branchGap: 34 };
    return { colGap: 64, rowGap: 46, branchGap: 38 };
  }

  /* -------------------- DOM 提取（XML → 语义 JSON 模型） -------------------- */

  function elementChildren(el) {
    var out = [];
    if (!el || !el.childNodes) return out;
    for (var i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 1) out.push(el.childNodes[i]);
    }
    return out;
  }

  function isBpmn(el, localName) {
    return el && el.namespaceURI === BPMN_NS && (!localName || el.localName === localName);
  }

  function walk(el, visit) {
    if (!el) return;
    visit(el);
    elementChildren(el).forEach(function (c) { walk(c, visit); });
  }

  function readExistingExpandedMap(doc) {
    var map = {};
    walk(doc.documentElement, function (el) {
      if (el.namespaceURI === BPMNDI_NS && el.localName === "BPMNShape") {
        var ref = el.getAttribute("bpmnElement");
        var attr = el.getAttribute("isExpanded");
        if (ref && (attr === "true" || attr === "false")) map[ref] = attr === "true";
      }
    });
    return map;
  }

  function parseLaneSet(laneSetEl) {
    var lanes = [];
    elementChildren(laneSetEl).forEach(function (child) {
      if (!isBpmn(child, "lane")) return;
      var id = child.getAttribute("id") || "";
      if (!id) return;
      var flowNodeRefs = [];
      var subLanes = [];
      elementChildren(child).forEach(function (sub) {
        if (isBpmn(sub, "flowNodeRef")) {
          var ref = (sub.textContent || "").trim();
          if (ref) flowNodeRefs.push(ref);
        } else if (isBpmn(sub, "childLaneSet")) {
          subLanes = subLanes.concat(parseLaneSet(sub));
        }
      });
      lanes.push({
        id: id,
        name: child.getAttribute("name") || "",
        flowNodeRefs: flowNodeRefs,
        children: subLanes
      });
    });
    return lanes;
  }

  function parseContainer(containerEl, expandedMap) {
    var lanes = [];
    var nodes = [];
    var edges = [];

    elementChildren(containerEl).forEach(function (child) {
      if (!isBpmn(child)) return;
      var local = child.localName;
      var id = child.getAttribute("id") || "";

      if (local === "laneSet") {
        lanes = lanes.concat(parseLaneSet(child));
        return;
      }

      if (ALL_NODE_TYPES[local] && id) {
        var name = child.getAttribute("name") || "";
        if (local === "textAnnotation" && !name) {
          var textEl = elementChildren(child).find(function (c) { return isBpmn(c, "text"); });
          if (textEl) name = (textEl.textContent || "").trim();
        }
        var node = { id: id, type: local, name: name };
        if (local === "boundaryEvent") node.attachedToRef = child.getAttribute("attachedToRef") || "";
        if (SUBPROCESS_TYPES[local]) {
          var inner = parseContainer(child, expandedMap);
          node.lanes = inner.lanes;
          node.nodes = inner.nodes;
          node.edges = inner.edges;
          if (Object.prototype.hasOwnProperty.call(expandedMap, id)) {
            node.wasExpanded = expandedMap[id];
          }
        }
        elementChildren(child).forEach(function (sub) {
          if (isBpmn(sub, "dataInputAssociation")) {
            var did = sub.getAttribute("id") || "";
            var srcEl = elementChildren(sub).find(function (x) { return isBpmn(x, "sourceRef"); });
            var srcId = srcEl ? (srcEl.textContent || "").trim() : "";
            if (did && srcId) {
              edges.push({ id: did, type: "dataInputAssociation", name: "", sourceRef: srcId, targetRef: id });
            }
          } else if (isBpmn(sub, "dataOutputAssociation")) {
            var oid = sub.getAttribute("id") || "";
            var tgtEl = elementChildren(sub).find(function (x) { return isBpmn(x, "targetRef"); });
            var tgtId = tgtEl ? (tgtEl.textContent || "").trim() : "";
            if (oid && tgtId) {
              edges.push({ id: oid, type: "dataOutputAssociation", name: "", sourceRef: id, targetRef: tgtId });
            }
          }
        });
        nodes.push(node);
        return;
      }

      if ((local === "sequenceFlow" || local === "association") && id) {
        edges.push({
          id: id,
          type: local,
          name: child.getAttribute("name") || "",
          sourceRef: child.getAttribute("sourceRef") || "",
          targetRef: child.getAttribute("targetRef") || ""
        });
      }
    });

    return { lanes: lanes, nodes: nodes, edges: edges };
  }

  function extractSemanticModel(doc) {
    if (!doc || !doc.documentElement) throw new Error("无效的 BPMN XML 文档。");
    var rootEl = doc.documentElement;
    if (rootEl.namespaceURI !== BPMN_NS || rootEl.localName !== "definitions") {
      throw new Error("不是有效的 BPMN 2.0 文件（根元素应为 bpmn:definitions）。");
    }

    var expandedMap = readExistingExpandedMap(doc);
    var collaboration = null;
    var processes = [];

    elementChildren(rootEl).forEach(function (child) {
      if (!isBpmn(child)) return;
      if (child.localName === "collaboration" && !collaboration) {
        var cid = child.getAttribute("id") || "Collaboration_1";
        var participants = [];
        var messageFlows = [];
        elementChildren(child).forEach(function (sub) {
          if (isBpmn(sub, "participant") && sub.getAttribute("id")) {
            participants.push({
              id: sub.getAttribute("id"),
              name: sub.getAttribute("name") || "",
              processRef: sub.getAttribute("processRef") || ""
            });
          } else if (isBpmn(sub, "messageFlow") && sub.getAttribute("id")) {
            messageFlows.push({
              id: sub.getAttribute("id"),
              name: sub.getAttribute("name") || "",
              sourceRef: sub.getAttribute("sourceRef") || "",
              targetRef: sub.getAttribute("targetRef") || ""
            });
          }
        });
        if (participants.length > 0) {
          collaboration = { id: cid, participants: participants, messageFlows: messageFlows };
        }
      } else if (child.localName === "process" && child.getAttribute("id")) {
        var body = parseContainer(child, expandedMap);
        processes.push({
          id: child.getAttribute("id"),
          name: child.getAttribute("name") || "",
          lanes: body.lanes,
          nodes: body.nodes,
          edges: body.edges
        });
      }
    });

    if (!collaboration && processes.length === 0) {
      throw new Error("BPMN 文件中没有找到 process 或 collaboration。");
    }

    return { collaboration: collaboration, processes: processes };
  }

  /* -------------------- 几何工具与规范正交路由引擎 -------------------- */

  function rectsOverlap(a, b, pad) {
    var p = pad || 0;
    return a.x - p < b.x + b.width && a.x + a.width + p > b.x &&
      a.y - p < b.y + b.height && a.y + a.height + p > b.y;
  }

  function segmentIntersectsRect(ax, ay, bx, by, rect, pad) {
    var p = pad || 0;
    var left = rect.x - p;
    var right = rect.x + rect.width + p;
    var top = rect.y - p;
    var bottom = rect.y + rect.height + p;
    if (Math.abs(ay - by) < 0.5) {
      return ay > top && ay < bottom && Math.max(ax, bx) > left && Math.min(ax, bx) < right;
    }
    if (Math.abs(ax - bx) < 0.5) {
      return ax > left && ax < right && Math.max(ay, by) > top && Math.min(ay, by) < bottom;
    }
    return false;
  }

  function polylineHitsObstacles(points, obstacles, pad) {
    for (var i = 1; i < points.length; i++) {
      var a = points[i - 1], b = points[i];
      for (var j = 0; j < obstacles.length; j++) {
        if (segmentIntersectsRect(a.x, a.y, b.x, b.y, obstacles[j], pad)) return true;
      }
    }
    return false;
  }

  function simplifyWaypoints(points) {
    var out = [];
    points.forEach(function (pt) {
      var x = snap(pt.x);
      var y = snap(pt.y);
      var prev = out[out.length - 1];
      if (prev && Math.abs(prev.x - x) < 1 && Math.abs(prev.y - y) < 1) return;
      while (out.length >= 2) {
        var a = out[out.length - 2];
        var b = out[out.length - 1];
        var sameX = Math.abs(a.x - b.x) < 1 && Math.abs(b.x - x) < 1;
        var sameY = Math.abs(a.y - b.y) < 1 && Math.abs(b.y - y) < 1;
        if (!sameX && !sameY) break;
        out.pop();
      }
      out.push({ x: x, y: y });
    });
    return out;
  }

  function offsetPoint(pt, side, dist) {
    if (side === "right") return { x: pt.x + dist, y: pt.y };
    if (side === "left") return { x: pt.x - dist, y: pt.y };
    if (side === "bottom") return { x: pt.x, y: pt.y + dist };
    return { x: pt.x, y: pt.y - dist };
  }

  function oppositeSide(side) {
    if (side === "right") return "left";
    if (side === "left") return "right";
    if (side === "bottom") return "top";
    return "bottom";
  }

  function dockPointOnRect(rect, side, fraction) {
    var f = fraction === undefined ? 0.5 : Math.max(0.18, Math.min(0.82, fraction));
    if (side === "right") return { x: snap(rect.x + rect.width), y: snap(rect.y + rect.height * f), side: "right" };
    if (side === "left") return { x: snap(rect.x), y: snap(rect.y + rect.height * f), side: "left" };
    if (side === "bottom") return { x: snap(rect.x + rect.width * f), y: snap(rect.y + rect.height), side: "bottom" };
    return { x: snap(rect.x + rect.width * f), y: snap(rect.y), side: "top" };
  }

  function uniqueSortedCoords(values, mustKeep, maxCount) {
    var sorted = values.map(snap).sort(function (a, b) { return a - b; });
    var merged = [];
    for (var i = 0; i < sorted.length; i++) {
      if (!merged.length || sorted[i] - merged[merged.length - 1] > 2) merged.push(sorted[i]);
    }
    if (maxCount && merged.length > maxCount) {
      var keepSet = new Set((mustKeep || []).map(snap));
      var thinned = [];
      var step = (merged[merged.length - 1] - merged[0]) / maxCount;
      for (var j = 0; j < merged.length; j++) {
        var v = merged[j];
        if (keepSet.has(v) || !thinned.length || v - thinned[thinned.length - 1] >= step) thinned.push(v);
      }
      return thinned;
    }
    return merged;
  }

  function closestIndex(arr, val) {
    var best = 0;
    var bestDiff = Math.abs(arr[0] - val);
    for (var i = 1; i < arr.length; i++) {
      var d = Math.abs(arr[i] - val);
      if (d < bestDiff) { bestDiff = d; best = i; }
    }
    return best;
  }

  function MinHeap() { this.items = []; }
  MinHeap.prototype.push = function (item) {
    this.items.push(item);
    var i = this.items.length - 1;
    while (i > 0) {
      var p = (i - 1) >> 1;
      if (this.items[p].f <= this.items[i].f) break;
      var tmp = this.items[p]; this.items[p] = this.items[i]; this.items[i] = tmp;
      i = p;
    }
  };
  MinHeap.prototype.pop = function () {
    if (!this.items.length) return null;
    var top = this.items[0];
    var last = this.items.pop();
    if (this.items.length) {
      this.items[0] = last;
      var i = 0;
      var n = this.items.length;
      while (true) {
        var l = (i << 1) + 1;
        var r = l + 1;
        var s = i;
        if (l < n && this.items[l].f < this.items[s].f) s = l;
        if (r < n && this.items[r].f < this.items[s].f) s = r;
        if (s === i) break;
        var tmp = this.items[i]; this.items[i] = this.items[s]; this.items[s] = tmp;
        i = s;
      }
    }
    return top;
  };

  function segmentOverlapPenalty(ax, ay, bx, by, usedSegments) {
    var penalty = 0;
    var horiz = Math.abs(ay - by) < 1;
    var aMin = horiz ? Math.min(ax, bx) : Math.min(ay, by);
    var aMax = horiz ? Math.max(ax, bx) : Math.max(ay, by);
    for (var i = 0; i < usedSegments.length; i++) {
      var s = usedSegments[i];
      if (s.horiz === horiz) {
        var coordDiff = horiz ? Math.abs(ay - s.coord) : Math.abs(ax - s.coord);
        if (coordDiff < 5 && aMax > s.min + 2 && aMin < s.max - 2) penalty += 1800;
      } else {
        var myCoord = horiz ? ay : ax;
        if (myCoord > s.min + 2 && myCoord < s.max - 2 && s.coord > aMin + 2 && s.coord < aMax - 2) {
          penalty += 120;
        }
      }
    }
    return penalty;
  }

  function recordUsedSegments(points, usedSegments) {
    for (var i = 1; i < points.length; i++) {
      var a = points[i - 1], b = points[i];
      if (Math.abs(a.y - b.y) < 1) {
        usedSegments.push({ horiz: true, coord: a.y, min: Math.min(a.x, b.x), max: Math.max(a.x, b.x) });
      } else if (Math.abs(a.x - b.x) < 1) {
        usedSegments.push({ horiz: false, coord: a.x, min: Math.min(a.y, b.y), max: Math.max(a.y, b.y) });
      }
    }
  }

  function routeWithAStar(start, end, activeObs, extraXs, extraYs, usedSegments) {
    var stubDist = 20;
    var sStub = offsetPoint(start, start.side, stubDist);
    var eStub = offsetPoint(end, end.side, stubDist);
    if (start.side === "right" && end.side === "left" && end.x > start.x && end.x - start.x < stubDist * 2 + 4) {
      var hx = Math.max(6, snap((end.x - start.x) / 2));
      sStub = { x: start.x + hx, y: start.y };
      eStub = { x: end.x - hx, y: end.y };
    } else if (start.side === "bottom" && end.side === "top" && end.y > start.y && end.y - start.y < stubDist * 2 + 4) {
      var hy = Math.max(6, snap((end.y - start.y) / 2));
      sStub = { x: start.x, y: start.y + hy };
      eStub = { x: end.x, y: end.y - hy };
    }

    var margin = 18;
    var rawXs = [sStub.x, eStub.x, snap((sStub.x + eStub.x) / 2)];
    var rawYs = [sStub.y, eStub.y, snap((sStub.y + eStub.y) / 2)];
    if (extraXs) rawXs = rawXs.concat(extraXs);
    if (extraYs) rawYs = rawYs.concat(extraYs);

    var minX = Math.min(start.x, end.x, sStub.x, eStub.x);
    var maxX = Math.max(start.x, end.x, sStub.x, eStub.x);
    var minY = Math.min(start.y, end.y, sStub.y, eStub.y);
    var maxY = Math.max(start.y, end.y, sStub.y, eStub.y);
    var scopePad = 140;

    activeObs.forEach(function (o) {
      if (o.x + o.width < minX - scopePad || o.x > maxX + scopePad ||
          o.y + o.height < minY - scopePad || o.y > maxY + scopePad) return;
      rawXs.push(o.x - margin, o.x + o.width + margin);
      rawYs.push(o.y - margin, o.y + o.height + margin);
    });
    rawXs.push(minX - 36, maxX + 36);
    rawYs.push(minY - 36, maxY + 36);

    var xs = uniqueSortedCoords(rawXs, [sStub.x, eStub.x], 72);
    var ys = uniqueSortedCoords(rawYs, [sStub.y, eStub.y], 56);
    [snap(sStub.x), snap(eStub.x)].forEach(function (v) {
      if (xs.indexOf(v) < 0) { xs.push(v); xs.sort(function (a, b) { return a - b; }); }
    });
    [snap(sStub.y), snap(eStub.y)].forEach(function (v) {
      if (ys.indexOf(v) < 0) { ys.push(v); ys.sort(function (a, b) { return a - b; }); }
    });

    var sx = closestIndex(xs, sStub.x);
    var sy = closestIndex(ys, sStub.y);
    var tx = closestIndex(xs, eStub.x);
    var ty = closestIndex(ys, eStub.y);

    var DIRS = [
      { dx: 1, dy: 0, name: "right", opp: 1 },
      { dx: -1, dy: 0, name: "left", opp: 0 },
      { dx: 0, dy: 1, name: "bottom", opp: 3 },
      { dx: 0, dy: -1, name: "top", opp: 2 }
    ];
    var startDir = DIRS.findIndex(function (d) { return d.name === start.side; });
    var targetArrivalDir = DIRS.findIndex(function (d) { return d.name === oppositeSide(end.side); });

    var W = xs.length;
    var H = ys.length;
    var bestG = new Float64Array(W * H * 4);
    bestG.fill(Infinity);
    var parent = new Int32Array(W * H * 4);
    parent.fill(-1);

    function keyOf(ix, iy, d) { return ((iy * W + ix) << 2) + d; }
    function heuristic(ix, iy) { return Math.abs(xs[ix] - xs[tx]) + Math.abs(ys[iy] - ys[ty]); }

    var heap = new MinHeap();
    var initKey = keyOf(sx, sy, startDir);
    bestG[initKey] = 0;
    heap.push({ ix: sx, iy: sy, d: startDir, g: 0, f: heuristic(sx, sy), key: initKey });

    var goalKey = -1;
    var goalCost = Infinity;
    var maxSteps = 12000;
    var steps = 0;

    while (heap.items.length && steps++ < maxSteps) {
      var cur = heap.pop();
      if (cur.g > bestG[cur.key]) continue;
      if (cur.g >= goalCost) break;

      if (cur.ix === tx && cur.iy === ty) {
        var endTurnPenalty = cur.d === targetArrivalDir ? 0 : 75;
        if (cur.g + endTurnPenalty < goalCost) {
          goalCost = cur.g + endTurnPenalty;
          goalKey = cur.key;
        }
        continue;
      }

      var cx = xs[cur.ix], cy = ys[cur.iy];
      for (var nd = 0; nd < 4; nd++) {
        if (nd === DIRS[cur.d].opp) continue;
        var nix = cur.ix + DIRS[nd].dx;
        var niy = cur.iy + DIRS[nd].dy;
        if (nix < 0 || nix >= W || niy < 0 || niy >= H) continue;
        var nx = xs[nix], ny = ys[niy];
        var cost = Math.abs(nx - cx) + Math.abs(ny - cy) + (nd === cur.d ? 0 : 75);
        for (var oi = 0; oi < activeObs.length; oi++) {
          if (segmentIntersectsRect(cx, cy, nx, ny, activeObs[oi], 6)) { cost += 100000; break; }
        }
        cost += segmentOverlapPenalty(cx, cy, nx, ny, usedSegments);
        var ng = cur.g + cost;
        var nkey = keyOf(nix, niy, nd);
        if (ng < bestG[nkey]) {
          bestG[nkey] = ng;
          parent[nkey] = cur.key;
          heap.push({ ix: nix, iy: niy, d: nd, g: ng, f: ng + heuristic(nix, niy), key: nkey });
        }
      }
    }

    var pts;
    if (goalKey >= 0) {
      var gridPts = [];
      var k = goalKey;
      while (k >= 0) {
        var cell = k >> 2;
        gridPts.push({ x: xs[cell % W], y: ys[Math.floor(cell / W)] });
        k = parent[k];
      }
      gridPts.reverse();
      pts = simplifyWaypoints([start].concat(gridPts, [end]));
    } else {
      var midX = snap((sStub.x + eStub.x) / 2);
      pts = simplifyWaypoints([start, sStub, { x: midX, y: sStub.y }, { x: midX, y: eStub.y }, eStub, end]);
    }
    recordUsedSegments(pts, usedSegments);
    return pts;
  }

  // BPMN 规范正交路由：优先 2 点直连、3 点标准单拐点 L 形、规范 U 形回边通道，最后走 A* 避障
  function routeStandardBpmnEdge(start, end, obstacles, extraXs, extraYs, usedSegments, skipIds, options) {
    options = options || {};
    var skip = skipIds || new Set();
    var activeObs = obstacles.filter(function (o) { return !skip.has(o.id); });

    // 1. 完美同轴直连（2 点）
    var alignedHoriz = Math.abs(start.y - end.y) <= 1 &&
      ((start.side === "right" && end.side === "left" && end.x > start.x + 2) ||
       (start.side === "left" && end.side === "right" && start.x > end.x + 2));
    var alignedVert = Math.abs(start.x - end.x) <= 1 &&
      ((start.side === "bottom" && end.side === "top" && end.y > start.y + 2) ||
       (start.side === "top" && end.side === "bottom" && start.y > end.y + 2));
    if (alignedHoriz || alignedVert) {
      var straight = simplifyWaypoints([start, end]);
      if (!polylineHitsObstacles(straight, activeObs, 6)) {
        recordUsedSegments(straight, usedSegments);
        return straight;
      }
    }

    // 2. 规范单拐点 L 形（垂直端口 ↔ 水平端口，典型用于网关上下分叉/合流与跨泳道折角）
    var startVert = start.side === "top" || start.side === "bottom";
    var endHoriz = end.side === "left" || end.side === "right";
    if (startVert && endHoriz) {
      var validV = (start.side === "bottom" && end.y > start.y + 6) ||
                   (start.side === "top" && end.y < start.y - 6);
      var validH = (end.side === "left" && end.x > start.x + 6) ||
                   (end.side === "right" && end.x < start.x - 6);
      if (validV && validH) {
        var l1 = simplifyWaypoints([start, { x: start.x, y: end.y }, end]);
        if (!polylineHitsObstacles(l1, activeObs, 6)) {
          recordUsedSegments(l1, usedSegments);
          return l1;
        }
      }
    }
    var startHoriz = start.side === "left" || start.side === "right";
    var endVert = end.side === "top" || end.side === "bottom";
    if (startHoriz && endVert) {
      var validH2 = (start.side === "right" && end.x > start.x + 6) ||
                    (start.side === "left" && end.x < start.x - 6);
      var validV2 = (end.side === "top" && end.y > start.y + 6) ||
                    (end.side === "bottom" && end.y < start.y - 6);
      if (validH2 && validV2) {
        var l2 = simplifyWaypoints([start, { x: end.x, y: start.y }, end]);
        if (!polylineHitsObstacles(l2, activeObs, 6)) {
          recordUsedSegments(l2, usedSegments);
          return l2;
        }
      }
    }

    // 3. 规范 U 形回边总线（用于同行驳回/返工回边：bottom → returnBusY → bottom 或 right → returnBusX → right）
    if (options.returnBusCoord !== undefined && options.returnBusCoord !== null) {
      var uPts = null;
      if (start.side === "bottom" && end.side === "bottom") {
        uPts = simplifyWaypoints([
          start, { x: start.x, y: options.returnBusCoord }, { x: end.x, y: options.returnBusCoord }, end
        ]);
      } else if (start.side === "top" && end.side === "top") {
        uPts = simplifyWaypoints([
          start, { x: start.x, y: options.returnBusCoord }, { x: end.x, y: options.returnBusCoord }, end
        ]);
      } else if (start.side === "right" && end.side === "right") {
        uPts = simplifyWaypoints([
          start, { x: options.returnBusCoord, y: start.y }, { x: options.returnBusCoord, y: end.y }, end
        ]);
      } else if (start.side === "left" && end.side === "left") {
        uPts = simplifyWaypoints([
          start, { x: options.returnBusCoord, y: start.y }, { x: options.returnBusCoord, y: end.y }, end
        ]);
      }
      if (uPts && !polylineHitsObstacles(uPts, activeObs, 5)) {
        recordUsedSegments(uPts, usedSegments);
        return uPts;
      }
    }

    // 4. 规范 Z 形（水平同向错位，中间竖线干净居中）
    if (start.side === "right" && end.side === "left" && end.x > start.x + 16) {
      var midX = snap((start.x + end.x) / 2);
      var z1 = simplifyWaypoints([start, { x: midX, y: start.y }, { x: midX, y: end.y }, end]);
      if (!polylineHitsObstacles(z1, activeObs, 6) &&
          segmentOverlapPenalty(midX, start.y, midX, end.y, usedSegments) < 1000) {
        recordUsedSegments(z1, usedSegments);
        return z1;
      }
    }
    if (start.side === "bottom" && end.side === "top" && end.y > start.y + 16) {
      var midY = snap((start.y + end.y) / 2);
      var z2 = simplifyWaypoints([start, { x: start.x, y: midY }, { x: end.x, y: midY }, end]);
      if (!polylineHitsObstacles(z2, activeObs, 6) &&
          segmentOverlapPenalty(start.x, midY, end.x, midY, usedSegments) < 1000) {
        recordUsedSegments(z2, usedSegments);
        return z2;
      }
    }

    // 5. 复杂多障碍 / 跨泳道路径：稀疏正交网格 A*
    return routeWithAStar(start, end, activeObs, extraXs, extraYs, usedSegments);
  }

  /* -------------------- 标签防重叠放置 -------------------- */

  function placeEdgeLabel(waypoints, text, obstacles, placedLabels, preferStart) {
    var box = measureTextBox(text, 110);
    if (!box.width || !waypoints || waypoints.length < 2) return null;

    var segs = [];
    for (var i = 1; i < waypoints.length; i++) {
      var a = waypoints[i - 1], b = waypoints[i];
      segs.push({ idx: i, a: a, b: b, len: Math.hypot(b.x - a.x, b.y - a.y) });
    }
    var midIdx = Math.floor((waypoints.length - 1) / 2);
    segs.sort(function (u, v) {
      // 优先选择足够长的水平段放置中文标签，观感最清晰
      var uHoriz = Math.abs(u.a.y - u.b.y) < 1 && u.len >= box.width * 0.8 ? 0 : 1;
      var vHoriz = Math.abs(v.a.y - v.b.y) < 1 && v.len >= box.width * 0.8 ? 0 : 1;
      if (preferStart && u.idx === 1 && u.len >= 32) return -1;
      if (preferStart && v.idx === 1 && v.len >= 32) return 1;
      if (uHoriz !== vHoriz) return uHoriz - vHoriz;
      return Math.abs(u.idx - 1 - midIdx) - Math.abs(v.idx - 1 - midIdx) || v.len - u.len;
    });

    var candidates = [];
    segs.forEach(function (seg, orderIdx) {
      if (seg.len < 8) return;
      var horiz = Math.abs(seg.a.y - seg.b.y) < 1;
      var ts = preferStart && seg.idx === 1 ? [0.42, 0.58, 0.28] : [0.5, 0.35, 0.65];
      ts.forEach(function (t, ti) {
        var px = seg.a.x + (seg.b.x - seg.a.x) * t;
        var py = seg.a.y + (seg.b.y - seg.a.y) * t;
        var offsets = horiz
          ? [{ dx: -box.width / 2, dy: -box.height - 5 }, { dx: -box.width / 2, dy: 6 }]
          : [{ dx: 7, dy: -box.height / 2 }, { dx: -box.width - 7, dy: -box.height / 2 }];
        offsets.forEach(function (off, oi) {
          var rect = {
            x: snap(px + off.dx),
            y: snap(py + off.dy),
            width: box.width,
            height: box.height
          };
          var score = orderIdx * 12 + ti * 5 + oi * 3;
          for (var j = 0; j < obstacles.length; j++) {
            if (rectsOverlap(rect, obstacles[j], 3)) score += 10000;
          }
          for (var k = 0; k < placedLabels.length; k++) {
            if (rectsOverlap(rect, placedLabels[k], 3)) score += 5000;
          }
          candidates.push({ rect: rect, score: score });
        });
      });
    });

    if (!candidates.length) {
      var p0 = waypoints[0], p1 = waypoints[waypoints.length - 1];
      return {
        x: snap((p0.x + p1.x) / 2 - box.width / 2),
        y: snap((p0.y + p1.y) / 2 - box.height - 4),
        width: box.width,
        height: box.height
      };
    }
    candidates.sort(function (u, v) { return u.score - v.score; });
    placedLabels.push(candidates[0].rect);
    return candidates[0].rect;
  }

  function externalNodeLabelBounds(node, bounds, isHoriz) {
    if (!hasExternalLabel(node.type)) return null;
    var box = measureTextBox(node.name || "", 96);
    if (!box.width) return null;
    if (isHoriz === false) {
      // 纵向布局：开始事件放正上方、结束事件放正下方、网关与中间事件放左侧，彻底避开纵向垂直连线！
      if (node.type === "startEvent") {
        return {
          x: snap(bounds.x + bounds.width / 2 - box.width / 2),
          y: snap(bounds.y - box.height - 6),
          width: box.width,
          height: box.height
        };
      }
      if (node.type === "endEvent") {
        return {
          x: snap(bounds.x + bounds.width / 2 - box.width / 2),
          y: snap(bounds.y + bounds.height + 6),
          width: box.width,
          height: box.height
        };
      }
      return {
        x: snap(bounds.x - box.width - 8),
        y: snap(bounds.y + bounds.height / 2 - box.height / 2),
        width: box.width,
        height: box.height
      };
    }
    return {
      x: snap(bounds.x + bounds.width / 2 - box.width / 2),
      y: snap(bounds.y + bounds.height + 6),
      width: box.width,
      height: box.height
    };
  }

  /* -------------------- 阶段一辅助：DFS 回边识别、拓扑分列与对称分行 -------------------- */

  function analyzeFlowTopology(mainNodes, boundaryByHost, edges) {
    var nodeById = {};
    var origIdx = {};
    mainNodes.forEach(function (n, i) { nodeById[n.id] = n; origIdx[n.id] = i; });

    var boundaryHost = {};
    Object.keys(boundaryByHost).forEach(function (hid) {
      boundaryByHost[hid].forEach(function (b) { boundaryHost[b.id] = hid; });
    });

    var validEdges = [];
    var outEdges = {};
    var inDeg = {};
    mainNodes.forEach(function (n) { outEdges[n.id] = []; inDeg[n.id] = 0; });

    edges.forEach(function (e) {
      var srcOk = Boolean(nodeById[e.sourceRef] || boundaryHost[e.sourceRef]);
      var tgtOk = Boolean(nodeById[e.targetRef] || boundaryHost[e.targetRef]);
      if (!srcOk || !tgtOk) return;
      var effSrc = boundaryHost[e.sourceRef] || e.sourceRef;
      var effTgt = boundaryHost[e.targetRef] || e.targetRef;
      if (effSrc === effTgt) return;
      validEdges.push(e);
      if (e.type === "sequenceFlow") {
        outEdges[effSrc].push({ edge: e, target: effTgt });
        inDeg[effTgt] = (inDeg[effTgt] || 0) + 1;
      }
    });

    // 从 startEvent 及零入度节点开始做确定性 DFS，精准识别真正回边（驳回/返工循环）
    var state = {}; // 0=未访问, 1=栈中, 2=已完成
    var backEdgeIds = new Set();

    function dfs(u) {
      state[u] = 1;
      var outs = outEdges[u] || [];
      for (var i = 0; i < outs.length; i++) {
        var v = outs[i].target;
        var eid = outs[i].edge.id;
        if (state[v] === 1) {
          backEdgeIds.add(eid);
        } else if (!state[v]) {
          dfs(v);
        }
      }
      state[u] = 2;
    }

    var seeds = mainNodes.filter(function (n) { return n.type === "startEvent"; })
      .concat(mainNodes.filter(function (n) { return n.type !== "startEvent" && inDeg[n.id] === 0 && !ARTIFACT_TYPES[n.type]; }))
      .concat(mainNodes);
    seeds.forEach(function (n) {
      if (!state[n.id]) dfs(n.id);
    });

    var forwardFlowEdges = [];
    var backFlowEdges = [];
    var auxEdges = [];
    var fwdOut = {};
    var fwdIn = {};
    var backOut = {};
    mainNodes.forEach(function (n) { fwdOut[n.id] = []; fwdIn[n.id] = []; backOut[n.id] = []; });

    validEdges.forEach(function (e) {
      var effSrc = boundaryHost[e.sourceRef] || e.sourceRef;
      var effTgt = boundaryHost[e.targetRef] || e.targetRef;
      if (e.type !== "sequenceFlow") {
        auxEdges.push(e);
        return;
      }
      if (backEdgeIds.has(e.id)) {
        backFlowEdges.push(e);
        backOut[effSrc].push(effTgt);
      } else {
        forwardFlowEdges.push(e);
        fwdOut[effSrc].push(effTgt);
        fwdIn[effTgt].push(effSrc);
      }
    });

    // 标记“纯返工分支节点”：无前向后继、仅通过回边返回上游的普通任务（如 L3S_Fix）
    var isReworkNode = {};
    mainNodes.forEach(function (n) {
      if (!SUBPROCESS_TYPES[n.type] && !EVENT_TYPES[n.type] && !ARTIFACT_TYPES[n.type] &&
          fwdOut[n.id].length === 0 && fwdIn[n.id].length === 1 && backOut[n.id].length >= 1) {
        isReworkNode[n.id] = true;
      }
    });

    return {
      nodeById: nodeById,
      origIdx: origIdx,
      boundaryHost: boundaryHost,
      validEdges: validEdges,
      forwardFlowEdges: forwardFlowEdges,
      backFlowEdges: backFlowEdges,
      auxEdges: auxEdges,
      fwdOut: fwdOut,
      fwdIn: fwdIn,
      backOut: backOut,
      backEdgeIds: backEdgeIds,
      isReworkNode: isReworkNode
    };
  }

  // 在纯前向 DAG 上以标准尺寸跑 ELK layered，获取全局最优交叉最小化顺序与参考层级
  function runCanonicalElkSkeleton(elk, mainNodes, topo, direction, containerId) {
    var flowNodes = mainNodes.filter(function (n) { return !ARTIFACT_TYPES[n.type]; });
    var flowSet = new Set(flowNodes.map(function (n) { return n.id; }));

    var elkChildren = flowNodes.map(function (n) {
      var sz = defaultNodeSize(n);
      var opts = {};
      if (n.type === "startEvent" && topo.fwdIn[n.id].length === 0 && topo.fwdOut[n.id].length > 0) {
        opts["elk.layered.layering.layerConstraint"] = "FIRST";
      } else if (n.type === "endEvent" && topo.fwdOut[n.id].length === 0 && topo.fwdIn[n.id].length > 0) {
        opts["elk.layered.layering.layerConstraint"] = "LAST";
      }
      return { id: n.id, width: sz.width, height: sz.height, layoutOptions: opts };
    });

    var elkEdges = [];
    topo.forwardFlowEdges.forEach(function (e) {
      var src = topo.boundaryHost[e.sourceRef] || e.sourceRef;
      var tgt = topo.boundaryHost[e.targetRef] || e.targetRef;
      if (flowSet.has(src) && flowSet.has(tgt) && src !== tgt) {
        elkEdges.push({ id: e.id, sources: [src], targets: [tgt] });
      }
    });

    var graph = {
      id: "skel_" + (containerId || "root"),
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": direction,
        "elk.spacing.nodeNode": "40",
        "elk.layered.spacing.nodeNodeBetweenLayers": "60",
        "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
        "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF"
      },
      children: elkChildren,
      edges: elkEdges
    };

    return elk.layout(graph).then(function (out) {
      var isHoriz = direction !== "DOWN";
      var elkMain = {};
      var elkCross = {};
      (out.children || []).forEach(function (c) {
        var cx = (c.x || 0) + (c.width || 0) / 2;
        var cy = (c.y || 0) + (c.height || 0) / 2;
        elkMain[c.id] = isHoriz ? cx : cy;
        elkCross[c.id] = isHoriz ? cy : cx;
      });
      return { elkMain: elkMain, elkCross: elkCross };
    });
  }

  // 计算严格拓扑单调的离散列号 col[id]，并将返工节点对齐到回环跨度中点下方
  function assignDiscreteColumns(mainNodes, topo, skel, allowReworkCentering) {
    var col = {};
    var flowNodes = mainNodes.filter(function (n) { return !ARTIFACT_TYPES[n.type]; });
    var flowSet = new Set(flowNodes.map(function (n) { return n.id; }));

    // 拓扑排序（Kahn）
    var inCount = {};
    flowNodes.forEach(function (n) { inCount[n.id] = 0; });
    flowNodes.forEach(function (n) {
      topo.fwdOut[n.id].forEach(function (v) {
        if (flowSet.has(v)) inCount[v] = (inCount[v] || 0) + 1;
      });
    });

    var queue = flowNodes.filter(function (n) { return inCount[n.id] === 0; });
    queue.sort(function (a, b) { return (skel.elkMain[a.id] || 0) - (skel.elkMain[b.id] || 0) || topo.origIdx[a.id] - topo.origIdx[b.id]; });

    var order = [];
    var seen = new Set();
    while (queue.length) {
      var cur = queue.shift();
      if (seen.has(cur.id)) continue;
      seen.add(cur.id);
      order.push(cur);
      topo.fwdOut[cur.id].forEach(function (v) {
        if (!flowSet.has(v)) return;
        inCount[v]--;
        if (inCount[v] <= 0) queue.push(topo.nodeById[v]);
      });
    }
    flowNodes.forEach(function (n) { if (!seen.has(n.id)) order.push(n); });

    // 1. 按最长前向路径分配紧凑列号
    order.forEach(function (n) {
      var preds = topo.fwdIn[n.id].filter(function (p) { return col[p] !== undefined; });
      if (!preds.length) {
        col[n.id] = 0;
      } else {
        var maxP = 0;
        preds.forEach(function (p) { maxP = Math.max(maxP, col[p]); });
        col[n.id] = maxP + 1;
      }
    });

    // 2. 纯返工任务（如 L3S_Fix：从 GW 回流到上游节点）优先放到回环跨度中点列，形成规整矩形闭环
    if (allowReworkCentering) {
      flowNodes.forEach(function (n) {
        if (!topo.isReworkNode[n.id]) return;
        var src = topo.fwdIn[n.id][0];
        var backTarget = topo.backOut[n.id][0];
        if (col[src] !== undefined && col[backTarget] !== undefined && col[backTarget] < col[src]) {
          col[n.id] = Math.floor((col[backTarget] + col[src]) / 2);
        }
      });
    }

    // 3. 附属数据对象与文本注释放在其关联活动的同一列
    mainNodes.forEach(function (n) {
      if (!ARTIFACT_TYPES[n.type]) return;
      var anchor = null;
      topo.auxEdges.forEach(function (e) {
        if (e.sourceRef === n.id && col[e.targetRef] !== undefined) anchor = e.targetRef;
        else if (e.targetRef === n.id && col[e.sourceRef] !== undefined) anchor = e.sourceRef;
      });
      col[n.id] = anchor !== null ? col[anchor] : 0;
    });

    return col;
  }

  // 为无泳道容器（含所有子流程内部）分配规范、对称的逻辑行号 row[id]（主干严格为 0）
  function assignCleanRows(mainNodes, col, topo, skel) {
    var row = {};
    var colsMap = {};
    var maxCol = 0;

    mainNodes.forEach(function (n) {
      if (ARTIFACT_TYPES[n.type]) return;
      var c = col[n.id] || 0;
      maxCol = Math.max(maxCol, c);
      if (!colsMap[c]) colsMap[c] = [];
      colsMap[c].push(n);
    });

    for (var c = 0; c <= maxCol; c++) {
      var list = colsMap[c] || [];
      if (!list.length) continue;

      // 分离正常流节点与已居中的返工节点
      var normal = list.filter(function (n) { return !topo.isReworkNode[n.id]; });
      var rework = list.filter(function (n) { return Boolean(topo.isReworkNode[n.id]); });

      normal.sort(function (a, b) {
        return (skel.elkCross[a.id] || 0) - (skel.elkCross[b.id] || 0) || topo.origIdx[a.id] - topo.origIdx[b.id];
      });

      if (normal.length === 1) {
        var only = normal[0];
        var preds = topo.fwdIn[only.id].filter(function (p) { return row[p] !== undefined; });
        if (!preds.length) {
          row[only.id] = 0;
        } else if (preds.length === 1) {
          var pId = preds[0];
          var pRow = row[pId];
          var pNode = topo.nodeById[pId];
          var pOuts = topo.fwdOut[pId] || [];
          var nonReworkSiblings = pOuts.filter(function (id) { return !topo.isReworkNode[id]; });
          // 检测“直通旁路 + 可选绕行分支”模式（如 GW 直接连向更远列的汇合点，同时另一分支经过当前列的可选任务/子流程）
          var hasFurtherBypass = nonReworkSiblings.some(function (sid) {
            return sid !== only.id && (col[sid] || 0) > c;
          });
          if (pNode && GATEWAY_TYPES[pNode.type] && hasFurtherBypass) {
            row[only.id] = pRow + 1;
          } else if (pNode && GATEWAY_TYPES[pNode.type] && nonReworkSiblings.length >= 2) {
            var idxInSibs = nonReworkSiblings.indexOf(only.id);
            row[only.id] = pRow + (idxInSibs - (nonReworkSiblings.length - 1) / 2);
          } else {
            row[only.id] = pRow;
          }
        } else {
          // 汇聚节点：若存在跨列直通旁路网关前驱（如 R_GW → R_Lock 或 EC_GW_After → EC_End），保持直通主干行号！
          var bypassPreds = preds.filter(function (p) {
            var pn = topo.nodeById[p];
            return (col[p] || 0) < c - 1 && pn && GATEWAY_TYPES[pn.type] && (topo.fwdOut[p] || []).length >= 2;
          });
          if (bypassPreds.length === 1) {
            row[only.id] = row[bypassPreds[0]];
          } else {
            var sum = 0;
            preds.forEach(function (p) { sum += row[p]; });
            var avg = sum / preds.length;
            row[only.id] = Math.abs(avg) < 0.05 ? 0 : Math.round(avg * 2) / 2;
          }
        }
      } else if (normal.length > 1) {
        // 检测是否全部由同一个分叉网关引出
        var commonPred = null;
        var allSameSinglePred = normal.every(function (n) {
          var ps = topo.fwdIn[n.id].filter(function (p) { return row[p] !== undefined; });
          if (ps.length !== 1) return false;
          if (commonPred === null) commonPred = ps[0];
          return ps[0] === commonPred;
        });

        if (allSameSinglePred && commonPred !== null) {
          var baseRow = row[commonPred];
          var k = normal.length;
          normal.forEach(function (n, idx) {
            row[n.id] = baseRow + (idx - (k - 1) / 2);
          });
        } else {
          // 通用多节点列：先求各节点前驱期望行，再按 ELK 顺序消解重叠（间距 >= 1）
          var desired = normal.map(function (n, idx) {
            var ps = topo.fwdIn[n.id].filter(function (p) { return row[p] !== undefined; });
            if (!ps.length) return idx - (normal.length - 1) / 2;
            var s = 0;
            ps.forEach(function (p) { s += row[p]; });
            return Math.round((s / ps.length) * 2) / 2;
          });
          for (var i = 1; i < desired.length; i++) {
            if (desired[i] < desired[i - 1] + 1) desired[i] = desired[i - 1] + 1;
          }
          // 居中到原始期望均值附近
          var shift = 0;
          if (normal.length === 2 && Math.abs((desired[0] + desired[1]) / 2) > 0.01) {
            var wantAvg = 0;
            normal.forEach(function (n) {
              var ps = topo.fwdIn[n.id].filter(function (p) { return row[p] !== undefined; });
              if (ps.length) wantAvg += row[ps[0]];
            });
            wantAvg /= normal.length;
            shift = Math.round((wantAvg - (desired[0] + desired[1]) / 2) * 2) / 2;
          }
          normal.forEach(function (n, idx) { row[n.id] = desired[idx] + shift; });
        }
      }

      // 返工节点统一放到当前列最下方一行（+1）
      var maxRowInCol = normal.length ? Math.max.apply(null, normal.map(function (n) { return row[n.id]; })) : 0;
      rework.forEach(function (rn, ri) {
        row[rn.id] = Math.max(1, Math.ceil(maxRowInCol) + 1 + ri);
      });
    }

    // 附属数据对象与注释放在其关联节点下方单独一行
    var globalMaxRow = 0;
    Object.keys(row).forEach(function (id) { globalMaxRow = Math.max(globalMaxRow, row[id]); });
    var artRowByCol = {};
    mainNodes.forEach(function (n) {
      if (!ARTIFACT_TYPES[n.type]) return;
      var c = col[n.id] || 0;
      var base = Math.max(1, Math.ceil(globalMaxRow) + 1);
      if (artRowByCol[c] !== undefined) base = artRowByCol[c] + 1;
      row[n.id] = base;
      artRowByCol[c] = base;
    });

    return row;
  }

  /* -------------------- 泳道树工具 -------------------- */

  function laneTreeDepth(lanes) {
    if (!lanes || !lanes.length) return 0;
    var max = 1;
    lanes.forEach(function (l) {
      if (l.children && l.children.length) max = Math.max(max, 1 + laneTreeDepth(l.children));
    });
    return max;
  }

  function collectLeafLanes(lanes, out, ancestors) {
    var chain = ancestors || [];
    lanes.forEach(function (lane) {
      var nextChain = chain.concat([lane]);
      if (lane.children && lane.children.length) collectLeafLanes(lane.children, out, nextChain);
      else out.push({ lane: lane, ancestors: nextChain });
    });
  }

  function assignNodesToLeafLanes(nodes, boundaryByHost, lanes) {
    var leaves = [];
    collectLeafLanes(lanes, leaves, []);
    var nodeToLeaf = {};

    leaves.forEach(function (leafInfo, idx) {
      (leafInfo.lane.flowNodeRefs || []).forEach(function (ref) { nodeToLeaf[ref] = idx; });
    });
    leaves.forEach(function (leafInfo, idx) {
      leafInfo.ancestors.forEach(function (anc) {
        (anc.flowNodeRefs || []).forEach(function (ref) {
          if (nodeToLeaf[ref] === undefined) nodeToLeaf[ref] = idx;
        });
      });
    });
    Object.keys(boundaryByHost).forEach(function (hostId) {
      if (nodeToLeaf[hostId] !== undefined) {
        boundaryByHost[hostId].forEach(function (b) { nodeToLeaf[b.id] = nodeToLeaf[hostId]; });
      }
    });
    nodes.forEach(function (n) {
      if (nodeToLeaf[n.id] === undefined) nodeToLeaf[n.id] = 0;
    });
    return { leaves: leaves, nodeToLeaf: nodeToLeaf };
  }

  /* -------------------- 边界事件定位与统一端口选择 -------------------- */

  function placeBoundaryEvents(hostBounds, boundaries, isHoriz) {
    var placed = [];
    var n = boundaries.length;
    if (!n) return placed;
    boundaries.forEach(function (b, idx) {
      var bx, by;
      if (isHoriz) {
        var frac = (idx + 1) / (n + 1);
        bx = hostBounds.x + hostBounds.width * frac - 18;
        bx = Math.max(hostBounds.x + 8, Math.min(hostBounds.x + hostBounds.width - 44, bx));
        by = hostBounds.y + hostBounds.height - 18;
      } else {
        var vfrac = (idx + 1) / (n + 1);
        bx = hostBounds.x + hostBounds.width - 18;
        by = hostBounds.y + hostBounds.height * vfrac - 18;
        by = Math.max(hostBounds.y + 8, Math.min(hostBounds.y + hostBounds.height - 44, by));
      }
      var bounds = { x: snap(bx), y: snap(by), width: 36, height: 36 };
      placed.push({ node: b, bounds: bounds, labelBounds: externalNodeLabelBounds(b, bounds, isHoriz) });
    });
    return placed;
  }

  function choosePortSides(edge, srcBounds, tgtBounds, srcNode, tgtNode, isHoriz, isBackEdge, topo, shapeMap) {
    var scx = srcBounds.x + srcBounds.width / 2;
    var scy = srcBounds.y + srcBounds.height / 2;
    var tcx = tgtBounds.x + tgtBounds.width / 2;
    var tcy = tgtBounds.y + tgtBounds.height / 2;

    function targetHasAlignedIncoming() {
      if (!topo || !shapeMap || !tgtNode) return false;
      var ins = topo.fwdIn[tgtNode.id] || [];
      return ins.some(function (pid) {
        if (pid === edge.sourceRef) return false;
        var ps = shapeMap[pid];
        if (!ps) return false;
        return isHoriz
          ? Math.abs((ps.bounds.y + ps.bounds.height / 2) - tcy) <= 2
          : Math.abs((ps.bounds.x + ps.bounds.width / 2) - tcx) <= 2;
      });
    }

    if (srcNode && srcNode.type === "boundaryEvent") {
      if (isHoriz) {
        return {
          srcSide: "bottom",
          tgtSide: tgtBounds.x >= srcBounds.x + srcBounds.width - 4 ? "left"
            : (tgtBounds.x + tgtBounds.width <= srcBounds.x + 4 ? "right" : "top")
        };
      }
      return {
        srcSide: "right",
        tgtSide: tgtBounds.y >= srcBounds.y + srcBounds.height - 4 ? "top" : "left"
      };
    }

    if (isHoriz) {
      var dy = tcy - scy;
      var sameRow = Math.abs(dy) <= 2;

      // 纯返工任务的入口边（如 L3S_GW → 居中于下方的 L3S_Fix）：优先从网关底尖向下，干脆 L 形进任务
      if (!isBackEdge && tgtNode && topo && topo.isReworkNode[tgtNode.id] && dy > 24) {
        if (srcBounds.x >= tgtBounds.x + tgtBounds.width) return { srcSide: "bottom", tgtSide: "right" };
        if (tgtBounds.x >= srcBounds.x + srcBounds.width) return { srcSide: "bottom", tgtSide: "left" };
        return { srcSide: "bottom", tgtSide: "top" };
      }

      // 显式回边（驳回/返工）
      if (isBackEdge || tcx <= scx) {
        // 若源节点本身已在目标节点下方（如 L3S_Fix → L3S_Threat），用左出→底进的干脆 L 形！
        if (srcBounds.y >= tgtBounds.y + tgtBounds.height + 10 && srcBounds.x > tgtBounds.x + tgtBounds.width / 2) {
          return { srcSide: "left", tgtSide: "bottom", isReworkL: true };
        }
        if (tgtBounds.y >= srcBounds.y + srcBounds.height + 10 && srcBounds.x > tgtBounds.x + tgtBounds.width / 2) {
          return { srcSide: "left", tgtSide: "top", isReworkL: true };
        }
        var loopSide = dy < -24 ? "top" : "bottom";
        return { srcSide: loopSide, tgtSide: loopSide, isReturnU: true };
      }

      var forwardGap = tgtBounds.x - (srcBounds.x + srcBounds.width);
      if (forwardGap >= 10) {
        if (sameRow) return { srcSide: "right", tgtSide: "left" };
        // 网关分叉：严格走上下尖端 → 目标左侧（产生干净的单拐点 L 形！）
        if (srcNode && GATEWAY_TYPES[srcNode.type] && Math.abs(dy) >= 24) {
          return { srcSide: dy > 0 ? "bottom" : "top", tgtSide: "left" };
        }
        // 网关合流或存在主干直连入边的汇聚节点：从源右侧出 → 目标上下中点进（干净 3 点 L 形）
        if (((tgtNode && GATEWAY_TYPES[tgtNode.type]) || targetHasAlignedIncoming()) && Math.abs(dy) >= 24) {
          return { srcSide: "right", tgtSide: dy > 0 ? "top" : "bottom" };
        }
        return { srcSide: "right", tgtSide: "left" };
      }

      // 近似正上方/正下方跨泳道连线
      if (Math.abs(dy) >= 20) {
        return { srcSide: dy > 0 ? "bottom" : "top", tgtSide: dy > 0 ? "top" : "bottom" };
      }
      return { srcSide: "right", tgtSide: "left" };
    }

    // 纵向流向（DOWN）
    var dx = tcx - scx;
    var sameCol = Math.abs(dx) <= 2;
    if (!isBackEdge && tgtNode && topo && topo.isReworkNode[tgtNode.id] && dx > 24) {
      if (srcBounds.y >= tgtBounds.y + tgtBounds.height) return { srcSide: "right", tgtSide: "bottom" };
      if (tgtBounds.y >= srcBounds.y + srcBounds.height) return { srcSide: "right", tgtSide: "top" };
      return { srcSide: "right", tgtSide: "left" };
    }
    if (isBackEdge || tcy <= scy) {
      if (srcBounds.x >= tgtBounds.x + tgtBounds.width + 10 && srcBounds.y > tgtBounds.y + tgtBounds.height / 2) {
        return { srcSide: "top", tgtSide: "right", isReworkL: true };
      }
      var vLoop = dx < -24 ? "left" : "right";
      return { srcSide: vLoop, tgtSide: vLoop, isReturnU: true };
    }
    var downGap = tgtBounds.y - (srcBounds.y + srcBounds.height);
    if (downGap >= 10) {
      if (sameCol) return { srcSide: "bottom", tgtSide: "top" };
      if (srcNode && GATEWAY_TYPES[srcNode.type] && Math.abs(dx) >= 24) {
        return { srcSide: dx > 0 ? "right" : "left", tgtSide: "top" };
      }
      if (((tgtNode && GATEWAY_TYPES[tgtNode.type]) || targetHasAlignedIncoming()) && Math.abs(dx) >= 24) {
        return { srcSide: "bottom", tgtSide: dx > 0 ? "left" : "right" };
      }
      return { srcSide: "bottom", tgtSide: "top" };
    }
    if (Math.abs(dx) >= 20) {
      return { srcSide: dx > 0 ? "right" : "left", tgtSide: dx > 0 ? "left" : "right" };
    }
    return { srcSide: "bottom", tgtSide: "top" };
  }

  function assignSpreadPorts(edges, shapeMap, nodeById, isHoriz, topo) {
    var portSpecs = {};
    var sideBuckets = {};

    function addBucket(nodeId, side, edgeId, otherPos, isSrc) {
      var key = nodeId + "::" + side;
      if (!sideBuckets[key]) sideBuckets[key] = [];
      sideBuckets[key].push({ edgeId: edgeId, otherPos: otherPos, isSrc: isSrc, nodeId: nodeId, side: side });
    }

    edges.forEach(function (e) {
      var s = shapeMap[e.sourceRef];
      var t = shapeMap[e.targetRef];
      if (!s || !t) return;
      var isBack = topo && topo.backEdgeIds.has(e.id);
      var sides = choosePortSides(e, s.bounds, t.bounds, nodeById[e.sourceRef], nodeById[e.targetRef], isHoriz, isBack, topo, shapeMap);
      portSpecs[e.id] = sides;

      var tcx = t.bounds.x + t.bounds.width / 2;
      var tcy = t.bounds.y + t.bounds.height / 2;
      var scx = s.bounds.x + s.bounds.width / 2;
      var scy = s.bounds.y + s.bounds.height / 2;
      var srcOther = (sides.srcSide === "left" || sides.srcSide === "right") ? tcy : tcx;
      var tgtOther = (sides.tgtSide === "left" || sides.tgtSide === "right") ? scy : scx;

      addBucket(e.sourceRef, sides.srcSide, e.id, srcOther, true);
      addBucket(e.targetRef, sides.tgtSide, e.id, tgtOther, false);
    });

    Object.keys(sideBuckets).forEach(function (key) {
      var items = sideBuckets[key];
      items.sort(function (a, b) { return a.otherPos - b.otherPos; });
      var node = nodeById[items[0].nodeId];
      // 严格规范：菱形网关与圆形事件永远只从四向尖端中点接入，绝不悬空在包围盒空白角
      var strictTip = node && (GATEWAY_TYPES[node.type] || EVENT_TYPES[node.type]);
      items.forEach(function (item, idx) {
        var frac = strictTip || items.length === 1 ? 0.5 : (idx + 1) / (items.length + 1);
        var pt = dockPointOnRect(shapeMap[item.nodeId].bounds, item.side, frac);
        if (item.isSrc) portSpecs[item.edgeId].start = pt;
        else portSpecs[item.edgeId].end = pt;
      });
    });

    return portSpecs;
  }

  function routeContainerEdges(validEdges, shapeMap, nodeById, topObstacles, placedLabels, extraXs, extraYs, isHoriz, topo) {
    var portSpecs = assignSpreadPorts(validEdges, shapeMap, nodeById, isHoriz, topo);
    var usedSegments = [];
    var routedEdges = [];
    var returnBusSlotBottom = 0;
    var returnBusSlotTop = 0;

    // 排序：前向短直连先走，长跨距与回边后走，保证主干笔直不被占道
    var sorted = validEdges.slice().sort(function (a, b) {
      var ab = topo && topo.backEdgeIds.has(a.id) ? 1 : 0;
      var bb = topo && topo.backEdgeIds.has(b.id) ? 1 : 0;
      if (ab !== bb) return ab - bb;
      var sa = shapeMap[a.sourceRef], ta = shapeMap[a.targetRef];
      var sb = shapeMap[b.sourceRef], tb = shapeMap[b.targetRef];
      if (!sa || !ta || !sb || !tb) return 0;
      var da = Math.abs(ta.bounds.x - sa.bounds.x) + Math.abs(ta.bounds.y - sa.bounds.y);
      var db = Math.abs(tb.bounds.x - sb.bounds.x) + Math.abs(tb.bounds.y - sb.bounds.y);
      return da - db;
    });

    sorted.forEach(function (e) {
      var spec = portSpecs[e.id];
      if (!spec || !spec.start || !spec.end) return;
      var skip = new Set([e.sourceRef, e.targetRef]);
      var srcNode = nodeById[e.sourceRef];
      if (srcNode && srcNode.attachedToRef) skip.add(srcNode.attachedToRef);

      var routeOpts = {};
      if (spec.isReturnU) {
        var sBounds = shapeMap[e.sourceRef].bounds;
        var tBounds = shapeMap[e.targetRef].bounds;
        if (isHoriz) {
          var xMin = Math.min(sBounds.x, tBounds.x) - 10;
          var xMax = Math.max(sBounds.x + sBounds.width, tBounds.x + tBounds.width) + 10;
          if (spec.srcSide === "bottom") {
            var maxBot = Math.max(sBounds.y + sBounds.height, tBounds.y + tBounds.height);
            topObstacles.forEach(function (o) {
              if (o.x + o.width >= xMin && o.x <= xMax) {
                maxBot = Math.max(maxBot, o.y + o.height);
              }
            });
            routeOpts.returnBusCoord = snap(maxBot + 32 + returnBusSlotBottom * 22);
            returnBusSlotBottom++;
          } else {
            var minTop = Math.min(sBounds.y, tBounds.y);
            topObstacles.forEach(function (o) {
              if (o.x + o.width >= xMin && o.x <= xMax) minTop = Math.min(minTop, o.y);
            });
            routeOpts.returnBusCoord = snap(minTop - 32 - returnBusSlotTop * 22);
            returnBusSlotTop++;
          }
        } else {
          var yMin = Math.min(sBounds.y, tBounds.y) - 10;
          var yMax = Math.max(sBounds.y + sBounds.height, tBounds.y + tBounds.height) + 10;
          if (spec.srcSide === "right") {
            var maxRight = Math.max(sBounds.x + sBounds.width, tBounds.x + tBounds.width);
            topObstacles.forEach(function (o) {
              if (o.y + o.height >= yMin && o.y <= yMax) maxRight = Math.max(maxRight, o.x + o.width);
            });
            routeOpts.returnBusCoord = snap(maxRight + 32 + returnBusSlotBottom * 22);
            returnBusSlotBottom++;
          } else {
            var minLeft = Math.min(sBounds.x, tBounds.x);
            topObstacles.forEach(function (o) {
              if (o.y + o.height >= yMin && o.y <= yMax) minLeft = Math.min(minLeft, o.x);
            });
            routeOpts.returnBusCoord = snap(minLeft - 32 - returnBusSlotTop * 22);
            returnBusSlotTop++;
          }
        }
      }

      var waypoints = routeStandardBpmnEdge(
        spec.start, spec.end, topObstacles, extraXs, extraYs, usedSegments, skip, routeOpts
      );
      var labelBounds = null;
      if (e.name && String(e.name).trim()) {
        var preferStart = Boolean(srcNode && GATEWAY_TYPES[srcNode.type] && !spec.isReturnU);
        labelBounds = placeEdgeLabel(waypoints, e.name, topObstacles, placedLabels, preferStart);
      }
      routedEdges.push({
        bpmnElement: e.id,
        type: e.type,
        waypoints: waypoints,
        labelBounds: labelBounds
      });
    });

    return routedEdges;
  }

  /* -------------------- 辅助：容器整体平移与归一化 -------------------- */

  function shiftLayoutResult(result, dx, dy) {
    var rx = snap(dx);
    var ry = snap(dy);
    if (!rx && !ry) return;
    result.shapes.forEach(function (s) {
      s.bounds.x = snap(s.bounds.x + rx);
      s.bounds.y = snap(s.bounds.y + ry);
      if (s.labelBounds) {
        s.labelBounds.x = snap(s.labelBounds.x + rx);
        s.labelBounds.y = snap(s.labelBounds.y + ry);
      }
    });
    result.edges.forEach(function (e) {
      e.waypoints.forEach(function (pt) {
        pt.x = snap(pt.x + rx);
        pt.y = snap(pt.y + ry);
      });
      if (e.labelBounds) {
        e.labelBounds.x = snap(e.labelBounds.x + rx);
        e.labelBounds.y = snap(e.labelBounds.y + ry);
      }
    });
  }

  function normalizeContainerBounds(shapes, edges, shapeMap, trunkCrossCoord, isHoriz) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function incBox(b) {
      if (!b) return;
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.width);
      maxY = Math.max(maxY, b.y + b.height);
    }
    shapes.forEach(function (s) {
      incBox(s.bounds);
      if (s.labelBounds) incBox(s.labelBounds);
    });
    edges.forEach(function (e) {
      e.waypoints.forEach(function (pt) {
        minX = Math.min(minX, pt.x);
        minY = Math.min(minY, pt.y);
        maxX = Math.max(maxX, pt.x);
        maxY = Math.max(maxY, pt.y);
      });
      if (e.labelBounds) incBox(e.labelBounds);
    });
    if (!Number.isFinite(minX)) {
      return { width: 200, height: 120, trunkOffset: 60, shapes: shapes, edges: edges, shapeMap: shapeMap };
    }
    var res = {
      width: snap(maxX - minX),
      height: snap(maxY - minY),
      trunkOffset: snap(trunkCrossCoord - (isHoriz ? minY : minX)),
      shapes: shapes,
      edges: edges,
      shapeMap: shapeMap
    };
    shiftLayoutResult(res, -minX, -minY);
    return res;
  }

  /* -------------------- 辅助：同排兄弟展开子流程外框高度规整 -------------------- */

  function unifySiblingSubProcessBoxes(groupNodes, subLayouts, sizeMap, isHoriz) {
    var expandedSubs = groupNodes.filter(function (n) {
      return subLayouts[n.id] && subLayouts[n.id].expanded;
    });
    if (expandedSubs.length < 2) return;

    var minCross = Infinity;
    var maxCross = 0;
    expandedSubs.forEach(function (n) {
      var v = isHoriz ? sizeMap[n.id].height : sizeMap[n.id].width;
      minCross = Math.min(minCross, v);
      maxCross = Math.max(maxCross, v);
    });
    // 尺寸比例合理时（<= 1.85 倍）统一同排子流程高度，消除“参差不齐”
    if (minCross > 0 && maxCross / minCross <= 1.85) {
      expandedSubs.forEach(function (n) {
        if (isHoriz) sizeMap[n.id].height = maxCross;
        else sizeMap[n.id].width = maxCross;
      });
    }
  }

  function embedExpandedSubProcess(bounds, subEntry, pad, parentTrunkCross, isHoriz, shapes, shapeMap, allEdges) {
    var inner = subEntry.layout;
    var dx, dy;
    if (isHoriz) {
      // 水平居中内容；垂直方向尽量让子流程内部主干中线对齐父级行中线（受限于上下内边距）
      var availW = bounds.width - pad.left - pad.right;
      dx = bounds.x + pad.left + Math.max(0, snap((availW - inner.width) / 2));
      var idealY = parentTrunkCross - inner.trunkOffset;
      var minY = bounds.y + pad.top;
      var maxY = bounds.y + bounds.height - pad.bottom - inner.height;
      dy = maxY >= minY ? Math.max(minY, Math.min(maxY, idealY)) : minY;
    } else {
      var availH = bounds.height - pad.top - pad.bottom;
      dy = bounds.y + pad.top + Math.max(0, snap((availH - inner.height) / 2));
      var idealX = parentTrunkCross - inner.trunkOffset;
      var minX = bounds.x + pad.left;
      var maxX = bounds.x + bounds.width - pad.right - inner.width;
      dx = maxX >= minX ? Math.max(minX, Math.min(maxX, idealX)) : minX;
    }
    shiftLayoutResult(inner, dx, dy);
    inner.shapes.forEach(function (cs) {
      shapes.push(cs);
      shapeMap[cs.bpmnElement] = cs;
    });
    inner.edges.forEach(function (ce) { allEdges.push(ce); });
  }

  /* -------------------- 三阶段核心容器布局（自顶向下约束） -------------------- */

  function shouldExpandSubProcess(node, subProcessMode) {
    var hasChildren = node.nodes && node.nodes.length > 0;
    if (!hasChildren) return false;
    if (subProcessMode === "collapsed") return false;
    if (subProcessMode === "preserve") return node.wasExpanded !== false;
    return true;
  }

  function layoutContainer(elk, container, options, extraDiagrams, depth) {
    var level = depth || 0;
    var direction = options.direction || "RIGHT";
    var isHoriz = direction !== "DOWN";
    var subProcessMode = options.subProcessMode || "expanded";
    var nodes = container.nodes || [];
    var edges = container.edges || [];
    var lanes = container.lanes || [];

    if (!nodes.length && !lanes.length) {
      return Promise.resolve({ width: 220, height: 120, trunkOffset: 60, shapes: [], edges: [], shapeMap: {} });
    }

    // 1. 分离边界事件与主节点
    var nodeById = {};
    nodes.forEach(function (n) { nodeById[n.id] = n; });
    var boundaryByHost = {};
    var mainNodes = [];
    nodes.forEach(function (n) {
      if (n.type === "boundaryEvent" && n.attachedToRef && nodeById[n.attachedToRef]) {
        if (!boundaryByHost[n.attachedToRef]) boundaryByHost[n.attachedToRef] = [];
        boundaryByHost[n.attachedToRef].push(n);
      } else {
        mainNodes.push(n);
      }
    });

    // 阶段 1：先以统一标准尺寸确定顶层流程的规范骨架（回边剥离 + ELK 拓扑与交叉最小化 + 离散列与对齐行）
    var topo = analyzeFlowTopology(mainNodes, boundaryByHost, edges);
    return runCanonicalElkSkeleton(elk, mainNodes, topo, direction, container.id).then(function (skel) {
      var col = assignDiscreteColumns(mainNodes, topo, skel, !lanes.length);
      var rows = lanes.length ? null : assignCleanRows(mainNodes, col, topo, skel);

      // 阶段 2：在顶层骨架的方向与层级间距约束下，递归布局下级子流程
      var subLayouts = {};
      var subPad = subPaddingForDepth(level);
      var subPromises = mainNodes.map(function (n) {
        if (!SUBPROCESS_TYPES[n.type] || !n.nodes || !n.nodes.length) return Promise.resolve();
        var expand = shouldExpandSubProcess(n, subProcessMode);
        return layoutContainer(elk, n, Object.assign({}, options, { containerId: n.id }), extraDiagrams, level + 1)
          .then(function (innerRes) {
            subLayouts[n.id] = { expanded: expand, layout: innerRes, pad: subPad };
            if (!expand) {
              shiftLayoutResult(innerRes, DIAGRAM_ORIGIN.x, DIAGRAM_ORIGIN.y);
              extraDiagrams.push({
                id: "BPMNDiagram_" + n.id,
                planeId: "BPMNPlane_" + n.id,
                bpmnElement: n.id,
                shapes: innerRes.shapes,
                edges: innerRes.edges
              });
            }
          });
      });

      return Promise.all(subPromises).then(function () {
        // 阶段 3：计算各节点实际尺寸并按顶层固定网格同步扩展（保持顶层对齐规范）
        var sizeMap = {};
        mainNodes.forEach(function (n) {
          var sub = subLayouts[n.id];
          if (sub && sub.expanded) {
            var titleW = measureTextBox(n.name || "", 320).width + 32;
            sizeMap[n.id] = {
              width: evenSnap(Math.max(196, titleW, sub.layout.width + sub.pad.left + sub.pad.right)),
              height: evenSnap(Math.max(126, sub.layout.height + sub.pad.top + sub.pad.bottom))
            };
          } else {
            sizeMap[n.id] = defaultNodeSize(n);
          }
        });

        var sp = spacingForDepth(level, lanes.length > 0);
        if (!lanes.length) {
          return finalizeUnlanedGrid(
            mainNodes, boundaryByHost, nodeById, col, rows, sizeMap, subLayouts, topo, sp, isHoriz
          );
        }
        return finalizeLanedGrid(
          lanes, mainNodes, boundaryByHost, nodeById, col, skel, sizeMap, subLayouts, topo, sp, isHoriz
        );
      });
    });
  }

  /* -------------------- 无泳道容器（顶层流程 / 各级子流程内部）的网格定位与布线 -------------------- */

  function finalizeUnlanedGrid(mainNodes, boundaryByHost, nodeById, col, rows, sizeMap, subLayouts, topo, sp, isHoriz) {
    // 1. 同一逻辑行内的兄弟展开子流程统一外框高度，消除参差不齐
    var nodesByRow = {};
    mainNodes.forEach(function (n) {
      var r = rows[n.id] || 0;
      if (!nodesByRow[r]) nodesByRow[r] = [];
      nodesByRow[r].push(n);
    });
    Object.keys(nodesByRow).forEach(function (rk) {
      unifySiblingSubProcessBoxes(nodesByRow[rk], subLayouts, sizeMap, isHoriz);
    });

    // 2. 按列同步计算主轴坐标（colOrigin / colExtent）
    var maxCol = 0;
    mainNodes.forEach(function (n) { maxCol = Math.max(maxCol, col[n.id] || 0); });
    var colExtent = new Array(maxCol + 1).fill(0);
    mainNodes.forEach(function (n) {
      var c = col[n.id] || 0;
      var len = isHoriz ? sizeMap[n.id].width : sizeMap[n.id].height;
      colExtent[c] = Math.max(colExtent[c], len);
    });

    var colOrigin = new Array(maxCol + 1).fill(0);
    var mainCursor = 0;
    for (var c = 0; c <= maxCol; c++) {
      colOrigin[c] = mainCursor;
      mainCursor += (colExtent[c] || 0) + sp.colGap;
    }

    // 3. 计算各逻辑行的中心线坐标（考虑相邻行是否存在同列碰撞，保证对称分支紧凑居中！）
    var distinctRows = Object.keys(nodesByRow).map(Number).sort(function (a, b) { return a - b; });
    var rowExtent = {};
    var rowCols = {};

    distinctRows.forEach(function (r) {
      var above = 0, below = 0;
      var colSet = new Set();
      nodesByRow[r].forEach(function (n) {
        colSet.add(col[n.id] || 0);
        var crossLen = isHoriz ? sizeMap[n.id].height : sizeMap[n.id].width;
        var extraLabelAbove = 0;
        var extraLabelBelow = 0;
        if (hasExternalLabel(n.type) && n.name) {
          if (isHoriz) {
            extraLabelBelow = 26;
          } else if (n.type !== "startEvent" && n.type !== "endEvent") {
            extraLabelAbove = measureTextBox(n.name, 96).width + 12;
          }
        }
        var extraBound = (boundaryByHost[n.id] || []).length ? 26 : 0;
        above = Math.max(above, crossLen / 2 + extraLabelAbove);
        below = Math.max(below, crossLen / 2 + extraLabelBelow + extraBound);
      });
      rowExtent[r] = { above: above, below: below };
      rowCols[r] = colSet;
    });

    function rowsShareColumn(r1, r2) {
      var s1 = rowCols[r1], s2 = rowCols[r2];
      var shared = false;
      s1.forEach(function (cVal) { if (s2.has(cVal)) shared = true; });
      return shared;
    }

    // 以 row = 0 为基准中线，分别向上（负行号）和向下（正行号）排布，确保镜像分支严格对称
    var rowCenter = {};
    rowCenter[0] = 0;
    var negRows = distinctRows.filter(function (r) { return r < 0; }).sort(function (a, b) { return b - a; }); // -0.5, -1...
    var posRows = distinctRows.filter(function (r) { return r > 0; }).sort(function (a, b) { return a - b; }); // +0.5, +1...

    // 处理对称成对分支（如 -0.5 与 +0.5，且均不与 row=0 共享列）
    if (nodesByRow[-0.5] && nodesByRow[0.5] &&
        !rowsShareColumn(-0.5, 0) && !rowsShareColumn(0.5, 0)) {
      var halfGap = Math.max(
        rowExtent[-0.5].below + sp.branchGap / 2,
        rowExtent[0.5].above + sp.branchGap / 2
      );
      rowCenter[-0.5] = snap(-halfGap);
      rowCenter[0.5] = snap(halfGap);
    }

    negRows.forEach(function (r) {
      if (rowCenter[r] !== undefined) return;
      var maxAllowed = 0;
      var constrained = false;
      distinctRows.forEach(function (other) {
        if (other > r && rowCenter[other] !== undefined) {
          if (rowsShareColumn(r, other) || Math.abs(other - r) <= 1) {
            var limit = rowCenter[other] - rowExtent[other].above - rowExtent[r].below - sp.rowGap;
            maxAllowed = constrained ? Math.min(maxAllowed, limit) : limit;
            constrained = true;
          }
        }
      });
      rowCenter[r] = snap(constrained ? maxAllowed : r * 120);
    });

    posRows.forEach(function (r) {
      if (rowCenter[r] !== undefined) return;
      var minAllowed = 0;
      var constrained = false;
      distinctRows.forEach(function (other) {
        if (other < r && rowCenter[other] !== undefined) {
          if (rowsShareColumn(r, other) || Math.abs(r - other) <= 1) {
            var limit = rowCenter[other] + rowExtent[other].below + rowExtent[r].above + sp.rowGap;
            minAllowed = constrained ? Math.max(minAllowed, limit) : limit;
            constrained = true;
          }
        }
      });
      rowCenter[r] = snap(constrained ? minAllowed : r * 120);
    });

    // 4. 计算每个节点的最终整数包围盒（单跨分支节点如 L3Q_Load 自动在分叉/合流之间居中）
    var shapes = [];
    var allEdges = [];
    var shapeMap = {};
    var topObstacles = [];
    var placedLabels = [];
    var extraMain = [];
    var extraCross = [];

    mainNodes.forEach(function (n) {
      var c = col[n.id] || 0;
      var r = rows[n.id] || 0;
      var sz = sizeMap[n.id];
      var mainLen = isHoriz ? sz.width : sz.height;
      var crossLen = isHoriz ? sz.height : sz.width;

      // 默认居中于当前列；若节点仅连向更远列的汇聚点且中间列同行空闲，则在整个跨度内居中
      var mainPos = colOrigin[c] + (colExtent[c] - mainLen) / 2;
      var fPreds = topo.fwdIn[n.id] || [];
      var fSuccs = topo.fwdOut[n.id] || [];
      if (fPreds.length === 1 && fSuccs.length === 1 && !topo.isReworkNode[n.id]) {
        var pc = col[fPreds[0]];
        var sc = col[fSuccs[0]];
        if (pc !== undefined && sc !== undefined && sc - pc >= 3) {
          var spanStart = colOrigin[pc + 1];
          var spanEnd = colOrigin[sc - 1] + colExtent[sc - 1];
          var midCandidate = (spanStart + spanEnd - mainLen) / 2;
          // 确认同一行在中间列没有其他节点
          var rowClear = nodesByRow[r].every(function (other) {
            if (other.id === n.id) return true;
            var oc = col[other.id] || 0;
            return oc <= pc || oc >= sc;
          });
          if (rowClear) mainPos = midCandidate;
        }
      }

      var crossCenter = rowCenter[r] !== undefined ? rowCenter[r] : 0;
      var crossPos = crossCenter - crossLen / 2;
      var bounds = isHoriz
        ? { x: snap(mainPos), y: snap(crossPos), width: sz.width, height: sz.height }
        : { x: snap(crossPos), y: snap(mainPos), width: sz.width, height: sz.height };

      var sub = subLayouts[n.id];
      var isSub = Boolean(SUBPROCESS_TYPES[n.type]);
      var shape = {
        bpmnElement: n.id,
        type: n.type,
        bounds: bounds,
        labelBounds: externalNodeLabelBounds(n, bounds, isHoriz),
        isExpanded: isSub ? Boolean(sub && sub.expanded) : undefined,
        isMarkerVisible: n.type === "exclusiveGateway" ? true : undefined
      };
      shapes.push(shape);
      shapeMap[n.id] = shape;
      topObstacles.push({ id: n.id, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height });
      if (shape.labelBounds) placedLabels.push(shape.labelBounds);

      extraMain.push(snap(mainPos - 18), snap(mainPos + mainLen + 18));
      extraCross.push(snap(crossPos - 18), snap(crossPos + crossLen + 18));

      if (sub && sub.expanded) {
        embedExpandedSubProcess(bounds, sub, sub.pad, crossCenter, isHoriz, shapes, shapeMap, allEdges);
      }

      var bList = boundaryByHost[n.id] || [];
      if (bList.length) {
        placeBoundaryEvents(bounds, bList, isHoriz).forEach(function (bp) {
          var bShape = { bpmnElement: bp.node.id, type: "boundaryEvent", bounds: bp.bounds, labelBounds: bp.labelBounds };
          shapes.push(bShape);
          shapeMap[bp.node.id] = bShape;
          topObstacles.push({ id: bp.node.id, x: bp.bounds.x, y: bp.bounds.y, width: bp.bounds.width, height: bp.bounds.height });
          if (bp.labelBounds) placedLabels.push(bp.labelBounds);
        });
      }
    });

    // 5. 使用规范 BPMN 正交路由器布线
    var routed = routeContainerEdges(
      topo.validEdges, shapeMap, nodeById, topObstacles, placedLabels,
      isHoriz ? extraMain : extraCross,
      isHoriz ? extraCross : extraMain,
      isHoriz, topo
    );
    allEdges = allEdges.concat(routed);

    return normalizeContainerBounds(shapes, allEdges, shapeMap, rowCenter[0] || 0, isHoriz);
  }

  /* -------------------- 带泳道容器（含嵌套子泳道）的同步列网格与轨道布线 -------------------- */

  function finalizeLanedGrid(lanes, mainNodes, boundaryByHost, nodeById, col, skel, sizeMap, subLayouts, topo, sp, isHoriz) {
    var depth = laneTreeDepth(lanes);
    var headerTotal = depth * LANE_HEADER;
    var assigned = assignNodesToLeafLanes(mainNodes, boundaryByHost, lanes);
    var leaves = assigned.leaves;
    var nodeToLeaf = assigned.nodeToLeaf;

    // 1. 按全局拓扑列同步计算各列宽（所有泳道共享统一列边界，彻底消除列错位！）
    var maxCol = 0;
    mainNodes.forEach(function (n) { maxCol = Math.max(maxCol, col[n.id] || 0); });
    var colExtent = new Array(maxCol + 1).fill(0);
    mainNodes.forEach(function (n) {
      var c = col[n.id] || 0;
      var len = isHoriz ? sizeMap[n.id].width : sizeMap[n.id].height;
      colExtent[c] = Math.max(colExtent[c], len);
    });

    var mainCursor = headerTotal + LANE_PAD_MAIN;
    var colOrigin = new Array(maxCol + 1).fill(0);
    for (var c = 0; c <= maxCol; c++) {
      colOrigin[c] = mainCursor;
      if (colExtent[c] > 0) mainCursor += colExtent[c] + sp.colGap;
    }
    var totalMain = snap(Math.max(headerTotal + 320, mainCursor - sp.colGap + LANE_PAD_MAIN));

    // 2. 统计同泳道内直接相连的前驱，优先保持同泳道直线链在同一轨道
    var sameLanePreds = {};
    topo.forwardFlowEdges.forEach(function (e) {
      var s = topo.boundaryHost[e.sourceRef] || e.sourceRef;
      var t = topo.boundaryHost[e.targetRef] || e.targetRef;
      if (nodeToLeaf[s] !== undefined && nodeToLeaf[s] === nodeToLeaf[t]) {
        if (!sameLanePreds[t]) sameLanePreds[t] = [];
        sameLanePreds[t].push(s);
      }
    });

    var laneBuckets = leaves.map(function () { return []; });
    mainNodes.forEach(function (n) { laneBuckets[nodeToLeaf[n.id] || 0].push(n); });

    var nodeBounds = {};
    var nodeTrackCenter = {};
    var leafCrossOffsets = [];
    var leafCrossSizes = [];
    var crossCursor = 0;
    var extraChannelsMain = [];
    var extraChannelsCross = [];

    leaves.forEach(function (leafInfo, li) {
      var items = laneBuckets[li];
      // 按列序优先、ELK 交叉最小化顺序次之排序
      items.sort(function (a, b) {
        var ca = col[a.id] || 0, cb = col[b.id] || 0;
        if (ca !== cb) return ca - cb;
        return (skel.elkCross[a.id] || 0) - (skel.elkCross[b.id] || 0) || topo.origIdx[a.id] - topo.origIdx[b.id];
      });

      // 分配轨道：同列节点堆叠到不同轨道，跨列节点优先沿用同泳道前驱轨道
      var tracks = [];
      var nodeTrack = {};
      items.forEach(function (n) {
        var c = col[n.id] || 0;
        var preferred = -1;
        var preds = sameLanePreds[n.id] || [];
        for (var pi = 0; pi < preds.length; pi++) {
          if (nodeTrack[preds[pi]] !== undefined) { preferred = nodeTrack[preds[pi]]; break; }
        }
        function freeInCol(track) { return !track.usedCols.has(c); }
        var chosen = -1;
        if (preferred >= 0 && tracks[preferred] && freeInCol(tracks[preferred])) chosen = preferred;
        else {
          for (var ti = 0; ti < tracks.length; ti++) {
            if (freeInCol(tracks[ti])) { chosen = ti; break; }
          }
        }
        if (chosen < 0) {
          chosen = tracks.length;
          tracks.push({ usedCols: new Set(), nodes: [] });
        }
        tracks[chosen].usedCols.add(c);
        tracks[chosen].nodes.push(n);
        nodeTrack[n.id] = chosen;
      });

      // 同轨道内的兄弟展开子流程统一外框高度
      tracks.forEach(function (tr) {
        unifySiblingSubProcessBoxes(tr.nodes, subLayouts, sizeMap, isHoriz);
      });

      // 计算各轨道中心线上下高度
      var contentThick = 0;
      tracks.forEach(function (tr, idx) {
        var maxAbove = 0, maxBelow = 0;
        tr.nodes.forEach(function (n) {
          var crossLen = isHoriz ? sizeMap[n.id].height : sizeMap[n.id].width;
          var extraLabelAbove = 0;
          var extraLabelBelow = 0;
          if (hasExternalLabel(n.type) && n.name) {
            if (isHoriz) {
              extraLabelBelow = 26;
            } else if (n.type !== "startEvent" && n.type !== "endEvent") {
              extraLabelAbove = measureTextBox(n.name, 96).width + 12;
            }
          }
          var extraBound = (boundaryByHost[n.id] || []).length ? 26 : 0;
          maxAbove = Math.max(maxAbove, crossLen / 2 + extraLabelAbove);
          maxBelow = Math.max(maxBelow, crossLen / 2 + extraLabelBelow + extraBound);
        });
        tr.maxAbove = maxAbove;
        tr.maxBelow = maxBelow;
        if (idx > 0) contentThick += TRACK_GAP;
        contentThick += maxAbove + maxBelow;
      });

      var laneThick = Math.max(LANE_MIN_THICKNESS, snap(contentThick + LANE_PAD_CROSS * 2));
      var trackOffset = crossCursor + (laneThick - contentThick) / 2;
      extraChannelsCross.push(snap(crossCursor + 14), snap(crossCursor + laneThick - 14));

      tracks.forEach(function (tr, idx) {
        if (idx > 0) extraChannelsCross.push(snap(trackOffset - TRACK_GAP / 2));
        var centerLine = snap(trackOffset + tr.maxAbove);
        tr.nodes.forEach(function (n) {
          var c = col[n.id] || 0;
          var sz = sizeMap[n.id];
          var mainLen = isHoriz ? sz.width : sz.height;
          var crossLen = isHoriz ? sz.height : sz.width;
          var mainPos = snap(colOrigin[c] + (colExtent[c] - mainLen) / 2);
          var crossPos = snap(centerLine - crossLen / 2);
          nodeBounds[n.id] = isHoriz
            ? { x: mainPos, y: crossPos, width: sz.width, height: sz.height }
            : { x: crossPos, y: mainPos, width: sz.width, height: sz.height };
          nodeTrackCenter[n.id] = centerLine;
          extraChannelsMain.push(snap(mainPos - 18), snap(mainPos + mainLen + 18));
        });
        trackOffset += tr.maxAbove + tr.maxBelow + TRACK_GAP;
      });

      leafCrossOffsets.push(crossCursor);
      leafCrossSizes.push(laneThick);
      crossCursor += laneThick;
    });

    var totalCross = snap(crossCursor);

    // 3. 写出泳道（父泳道在前、嵌套子泳道在后）
    var shapes = [];
    var allEdges = [];
    var shapeMap = {};
    var topObstacles = [];
    var placedLabels = [];

    var leafIdx = 0;
    function emitLaneTree(laneList, curDepth) {
      var spanMin = Infinity, spanMax = -Infinity;
      laneList.forEach(function (lane) {
        var s = { bpmnElement: lane.id, type: "lane", isHorizontal: isHoriz, bounds: null };
        shapes.push(s);
        shapeMap[lane.id] = s;
        var a, b;
        if (lane.children && lane.children.length) {
          var subSpan = emitLaneTree(lane.children, curDepth + 1);
          a = subSpan.start; b = subSpan.end;
        } else {
          a = leafCrossOffsets[leafIdx];
          b = a + leafCrossSizes[leafIdx];
          leafIdx++;
        }
        var mainOrigin = curDepth * LANE_HEADER;
        var mainExtent = totalMain - mainOrigin;
        s.bounds = isHoriz
          ? { x: snap(mainOrigin), y: snap(a), width: snap(mainExtent), height: snap(b - a) }
          : { x: snap(a), y: snap(mainOrigin), width: snap(b - a), height: snap(mainExtent) };
        spanMin = Math.min(spanMin, a);
        spanMax = Math.max(spanMax, b);
      });
      return { start: spanMin, end: spanMax };
    }
    emitLaneTree(lanes, 0);

    // 4. 写出节点、嵌套展开子流程内部图形与边界事件
    mainNodes.forEach(function (n) {
      var bounds = nodeBounds[n.id];
      var sub = subLayouts[n.id];
      var isSub = Boolean(SUBPROCESS_TYPES[n.type]);
      var shape = {
        bpmnElement: n.id,
        type: n.type,
        bounds: bounds,
        labelBounds: externalNodeLabelBounds(n, bounds, isHoriz),
        isExpanded: isSub ? Boolean(sub && sub.expanded) : undefined,
        isMarkerVisible: n.type === "exclusiveGateway" ? true : undefined
      };
      shapes.push(shape);
      shapeMap[n.id] = shape;
      topObstacles.push({ id: n.id, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height });
      if (shape.labelBounds) placedLabels.push(shape.labelBounds);

      if (sub && sub.expanded) {
        embedExpandedSubProcess(bounds, sub, sub.pad, nodeTrackCenter[n.id], isHoriz, shapes, shapeMap, allEdges);
      }

      var bList = boundaryByHost[n.id] || [];
      if (bList.length) {
        placeBoundaryEvents(bounds, bList, isHoriz).forEach(function (bp) {
          var bShape = { bpmnElement: bp.node.id, type: "boundaryEvent", bounds: bp.bounds, labelBounds: bp.labelBounds };
          shapes.push(bShape);
          shapeMap[bp.node.id] = bShape;
          topObstacles.push({ id: bp.node.id, x: bp.bounds.x, y: bp.bounds.y, width: bp.bounds.width, height: bp.bounds.height });
          if (bp.labelBounds) placedLabels.push(bp.labelBounds);
        });
      }
    });

    // 5. 规范正交布线（含跨泳道、回边与边界事件连线）
    var routed = routeContainerEdges(
      topo.validEdges, shapeMap, nodeById, topObstacles, placedLabels,
      isHoriz ? extraChannelsMain : extraChannelsCross,
      isHoriz ? extraChannelsCross : extraChannelsMain,
      isHoriz, topo
    );
    allEdges = allEdges.concat(routed);

    // 若有回边绕出末条泳道外沿，同步扩展末条泳道与包裹它的父泳道，确保所有线条都在泳道框内
    var maxEdgeMain = totalMain;
    var maxEdgeCross = totalCross;
    allEdges.forEach(function (e) {
      e.waypoints.forEach(function (pt) {
        if (isHoriz) {
          maxEdgeMain = Math.max(maxEdgeMain, pt.x + 24);
          maxEdgeCross = Math.max(maxEdgeCross, pt.y + 18);
        } else {
          maxEdgeMain = Math.max(maxEdgeMain, pt.y + 24);
          maxEdgeCross = Math.max(maxEdgeCross, pt.x + 18);
        }
      });
    });
    if (maxEdgeMain > totalMain) {
      var diffMain = snap(maxEdgeMain - totalMain);
      shapes.forEach(function (s) {
        if (s.type === "lane") {
          if (isHoriz) s.bounds.width = snap(s.bounds.width + diffMain);
          else s.bounds.height = snap(s.bounds.height + diffMain);
        }
      });
      totalMain = snap(maxEdgeMain);
    }
    if (maxEdgeCross > totalCross) {
      var diffCross = snap(maxEdgeCross - totalCross);
      shapes.forEach(function (s) {
        if (s.type !== "lane") return;
        var edgeEnd = isHoriz ? (s.bounds.y + s.bounds.height) : (s.bounds.x + s.bounds.width);
        if (Math.abs(edgeEnd - totalCross) <= 2) {
          if (isHoriz) s.bounds.height = snap(s.bounds.height + diffCross);
          else s.bounds.width = snap(s.bounds.width + diffCross);
        }
      });
      totalCross = snap(maxEdgeCross);
    }

    return {
      width: isHoriz ? totalMain : totalCross,
      height: isHoriz ? totalCross : totalMain,
      trunkOffset: snap(totalCross / 2),
      shapes: shapes,
      edges: allEdges,
      shapeMap: shapeMap
    };
  }

  /* -------------------- 顶层入口：layoutModel（支持协作多池 + 独立流程） -------------------- */

  function layoutModel(model, options) {
    options = options || {};
    var direction = options.direction === "DOWN" ? "DOWN" : "RIGHT";
    var isHoriz = direction !== "DOWN";
    var subProcessMode = options.subProcessMode || "expanded";
    var ELK = resolveELK(options.ELK);
    var elk = new ELK();

    var procById = {};
    (model.processes || []).forEach(function (p) { procById[p.id] = p; });
    var extraDiagrams = [];
    var layoutOpts = { direction: direction, subProcessMode: subProcessMode };

    if (model.collaboration && model.collaboration.participants && model.collaboration.participants.length) {
      var collab = model.collaboration;
      var usedProcIds = new Set();
      var poolTasks = collab.participants.map(function (part) {
        var proc = part.processRef ? procById[part.processRef] : null;
        if (proc) usedProcIds.add(proc.id);
        var hasContent = proc && ((proc.nodes && proc.nodes.length) || (proc.lanes && proc.lanes.length));
        if (!hasContent) return Promise.resolve({ part: part, proc: proc, collapsed: true, layout: null });
        return layoutContainer(elk, proc, Object.assign({}, layoutOpts, { containerId: proc.id }), extraDiagrams, 0)
          .then(function (res) {
            return { part: part, proc: proc, collapsed: false, hasLanes: Boolean(proc.lanes && proc.lanes.length), layout: res };
          });
      });

      var standaloneProcs = (model.processes || []).filter(function (p) {
        return !usedProcIds.has(p.id) && ((p.nodes && p.nodes.length) || (p.lanes && p.lanes.length));
      });
      var standaloneTasks = standaloneProcs.map(function (proc) {
        return layoutContainer(elk, proc, Object.assign({}, layoutOpts, { containerId: proc.id }), extraDiagrams, 0)
          .then(function (res) {
            shiftLayoutResult(res, DIAGRAM_ORIGIN.x, DIAGRAM_ORIGIN.y);
            extraDiagrams.push({
              id: "BPMNDiagram_" + proc.id,
              planeId: "BPMNPlane_" + proc.id,
              bpmnElement: proc.id,
              shapes: res.shapes,
              edges: res.edges
            });
          });
      });

      return Promise.all([Promise.all(poolTasks), Promise.all(standaloneTasks)]).then(function (both) {
        var pools = both[0];
        var maxMainExtent = 360;
        pools.forEach(function (p) {
          if (p.collapsed) return;
          var pad = p.hasLanes ? 0 : 64;
          var main = isHoriz ? (p.layout.width + POOL_HEADER + pad) : (p.layout.height + POOL_HEADER + pad);
          maxMainExtent = Math.max(maxMainExtent, main);
        });
        maxMainExtent = snap(maxMainExtent);

        var primaryShapes = [];
        var primaryEdges = [];
        var globalShapeMap = {};
        var poolObstacles = [];
        var placedLabels = [];
        var crossPos = isHoriz ? DIAGRAM_ORIGIN.y : DIAGRAM_ORIGIN.x;
        var mainOrigin = isHoriz ? DIAGRAM_ORIGIN.x : DIAGRAM_ORIGIN.y;

        pools.forEach(function (p) {
          var poolThick;
          if (p.collapsed) {
            poolThick = COLLAPSED_POOL_THICKNESS;
            var cb = isHoriz
              ? { x: mainOrigin, y: snap(crossPos), width: maxMainExtent, height: poolThick }
              : { x: snap(crossPos), y: mainOrigin, width: poolThick, height: maxMainExtent };
            var cShape = { bpmnElement: p.part.id, type: "participant", isHorizontal: isHoriz, bounds: cb };
            primaryShapes.push(cShape);
            globalShapeMap[p.part.id] = cShape;
            poolObstacles.push({ id: p.part.id, x: cb.x, y: cb.y, width: cb.width, height: cb.height });
          } else {
            var crossPad = p.hasLanes ? 0 : 34;
            poolThick = snap(Math.max(136, (isHoriz ? p.layout.height : p.layout.width) + crossPad * 2));
            var pb = isHoriz
              ? { x: mainOrigin, y: snap(crossPos), width: maxMainExtent, height: poolThick }
              : { x: snap(crossPos), y: mainOrigin, width: poolThick, height: maxMainExtent };
            var pShape = { bpmnElement: p.part.id, type: "participant", isHorizontal: isHoriz, bounds: pb };
            primaryShapes.push(pShape);
            globalShapeMap[p.part.id] = pShape;

            if (p.hasLanes) {
              var innerMain = isHoriz ? p.layout.width : p.layout.height;
              var targetInnerMain = maxMainExtent - POOL_HEADER;
              if (targetInnerMain > innerMain) {
                var grow = snap(targetInnerMain - innerMain);
                p.layout.shapes.forEach(function (s) {
                  if (s.type === "lane") {
                    if (isHoriz) s.bounds.width = snap(s.bounds.width + grow);
                    else s.bounds.height = snap(s.bounds.height + grow);
                  }
                });
              }
            }

            var dx = isHoriz ? (pb.x + POOL_HEADER + (p.hasLanes ? 0 : 32)) : (pb.x + crossPad);
            var dy = isHoriz ? (pb.y + crossPad) : (pb.y + POOL_HEADER + (p.hasLanes ? 0 : 32));
            shiftLayoutResult(p.layout, dx, dy);

            p.layout.shapes.forEach(function (s) {
              primaryShapes.push(s);
              globalShapeMap[s.bpmnElement] = s;
              if (s.type !== "lane" && s.type !== "participant") {
                poolObstacles.push({ id: s.bpmnElement, x: s.bounds.x, y: s.bounds.y, width: s.bounds.width, height: s.bounds.height });
              }
              if (s.labelBounds) placedLabels.push(s.labelBounds);
            });
            p.layout.edges.forEach(function (e) {
              primaryEdges.push(e);
              if (e.labelBounds) placedLabels.push(e.labelBounds);
            });
          }
          crossPos += poolThick + POOL_GAP;
        });

        var msgUsedSegments = [];
        var extraCorridors = [];
        pools.forEach(function (p) {
          var ps = globalShapeMap[p.part.id];
          if (!ps) return;
          extraCorridors.push(
            snap((isHoriz ? ps.bounds.y : ps.bounds.x) - POOL_GAP / 2),
            snap((isHoriz ? (ps.bounds.y + ps.bounds.height) : (ps.bounds.x + ps.bounds.width)) + POOL_GAP / 2)
          );
        });

        (collab.messageFlows || []).forEach(function (mf) {
          var s = globalShapeMap[mf.sourceRef];
          var t = globalShapeMap[mf.targetRef];
          if (!s || !t) return;
          var scx = s.bounds.x + s.bounds.width / 2;
          var scy = s.bounds.y + s.bounds.height / 2;
          var tcx = t.bounds.x + t.bounds.width / 2;
          var tcy = t.bounds.y + t.bounds.height / 2;

          var srcSide, tgtSide, startPt, endPt;
          if (isHoriz) {
            srcSide = tcy >= scy ? "bottom" : "top";
            tgtSide = tcy >= scy ? "top" : "bottom";
            if (s.type === "participant") {
              var sx = Math.max(s.bounds.x + POOL_HEADER + 20, Math.min(s.bounds.x + s.bounds.width - 20, tcx));
              startPt = { x: snap(sx), y: srcSide === "bottom" ? s.bounds.y + s.bounds.height : s.bounds.y, side: srcSide };
            } else startPt = dockPointOnRect(s.bounds, srcSide, 0.5);
            if (t.type === "participant") {
              var tx = Math.max(t.bounds.x + POOL_HEADER + 20, Math.min(t.bounds.x + t.bounds.width - 20, scx));
              endPt = { x: snap(tx), y: tgtSide === "top" ? t.bounds.y : t.bounds.y + t.bounds.height, side: tgtSide };
            } else endPt = dockPointOnRect(t.bounds, tgtSide, 0.5);
          } else {
            srcSide = tcx >= scx ? "right" : "left";
            tgtSide = tcx >= scx ? "left" : "right";
            if (s.type === "participant") {
              var sy = Math.max(s.bounds.y + POOL_HEADER + 20, Math.min(s.bounds.y + s.bounds.height - 20, tcy));
              startPt = { x: srcSide === "right" ? s.bounds.x + s.bounds.width : s.bounds.x, y: snap(sy), side: srcSide };
            } else startPt = dockPointOnRect(s.bounds, srcSide, 0.5);
            if (t.type === "participant") {
              var ty = Math.max(t.bounds.y + POOL_HEADER + 20, Math.min(t.bounds.y + t.bounds.height - 20, scy));
              endPt = { x: tgtSide === "left" ? t.bounds.x : t.bounds.x + t.bounds.width, y: snap(ty), side: tgtSide };
            } else endPt = dockPointOnRect(t.bounds, tgtSide, 0.5);
          }

          var skip = new Set([mf.sourceRef, mf.targetRef]);
          var waypoints = routeStandardBpmnEdge(
            startPt, endPt, poolObstacles,
            isHoriz ? null : extraCorridors,
            isHoriz ? extraCorridors : null,
            msgUsedSegments, skip
          );
          var labelBounds = mf.name && String(mf.name).trim()
            ? placeEdgeLabel(waypoints, mf.name, poolObstacles, placedLabels, false)
            : null;
          primaryEdges.push({
            bpmnElement: mf.id,
            type: "messageFlow",
            waypoints: waypoints,
            labelBounds: labelBounds
          });
        });

        var primaryDiagram = {
          id: "BPMNDiagram_" + collab.id,
          planeId: "BPMNPlane_" + collab.id,
          bpmnElement: collab.id,
          shapes: primaryShapes,
          edges: primaryEdges
        };
        return { diagrams: [primaryDiagram].concat(extraDiagrams) };
      });
    }

    var allProcs = model.processes || [];
    var procTasks = allProcs.map(function (proc) {
      return layoutContainer(elk, proc, Object.assign({}, layoutOpts, { containerId: proc.id }), extraDiagrams, 0)
        .then(function (res) {
          shiftLayoutResult(res, DIAGRAM_ORIGIN.x, DIAGRAM_ORIGIN.y);
          return {
            id: "BPMNDiagram_" + proc.id,
            planeId: "BPMNPlane_" + proc.id,
            bpmnElement: proc.id,
            shapes: res.shapes,
            edges: res.edges
          };
        });
    });

    return Promise.all(procTasks).then(function (procDiagrams) {
      return { diagrams: procDiagrams.concat(extraDiagrams) };
    });
  }

  /* -------------------- 将布局结果写回 BPMN XML DOM -------------------- */

  function ensureNamespace(rootEl, prefix, uri) {
    for (var i = 0; i < rootEl.attributes.length; i++) {
      var a = rootEl.attributes[i];
      if ((a.name === "xmlns:" + prefix || a.localName === prefix) && a.value === uri) return;
    }
    rootEl.setAttributeNS(XMLNS_NS, "xmlns:" + prefix, uri);
  }

  function applyLayoutToDoc(doc, layoutResult) {
    var rootEl = doc.documentElement;
    ensureNamespace(rootEl, "bpmndi", BPMNDI_NS);
    ensureNamespace(rootEl, "dc", DC_NS);
    ensureNamespace(rootEl, "di", DI_NS);

    elementChildren(rootEl).forEach(function (child) {
      if (child.namespaceURI === BPMNDI_NS && child.localName === "BPMNDiagram") {
        rootEl.removeChild(child);
      }
    });

    (layoutResult.diagrams || []).forEach(function (diag) {
      var diagEl = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNDiagram");
      diagEl.setAttribute("id", diag.id);
      var planeEl = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNPlane");
      planeEl.setAttribute("id", diag.planeId);
      planeEl.setAttribute("bpmnElement", diag.bpmnElement);

      (diag.shapes || []).forEach(function (s) {
        var shapeEl = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNShape");
        shapeEl.setAttribute("id", s.bpmnElement + "_di");
        shapeEl.setAttribute("bpmnElement", s.bpmnElement);
        if (s.isHorizontal !== undefined) shapeEl.setAttribute("isHorizontal", String(Boolean(s.isHorizontal)));
        if (s.isExpanded !== undefined) shapeEl.setAttribute("isExpanded", String(Boolean(s.isExpanded)));
        if (s.isMarkerVisible !== undefined) shapeEl.setAttribute("isMarkerVisible", String(Boolean(s.isMarkerVisible)));

        var bEl = doc.createElementNS(DC_NS, "dc:Bounds");
        bEl.setAttribute("x", fmt(s.bounds.x));
        bEl.setAttribute("y", fmt(s.bounds.y));
        bEl.setAttribute("width", fmt(s.bounds.width));
        bEl.setAttribute("height", fmt(s.bounds.height));
        shapeEl.appendChild(bEl);

        if (s.labelBounds) {
          var lEl = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNLabel");
          var lbEl = doc.createElementNS(DC_NS, "dc:Bounds");
          lbEl.setAttribute("x", fmt(s.labelBounds.x));
          lbEl.setAttribute("y", fmt(s.labelBounds.y));
          lbEl.setAttribute("width", fmt(s.labelBounds.width));
          lbEl.setAttribute("height", fmt(s.labelBounds.height));
          lEl.appendChild(lbEl);
          shapeEl.appendChild(lEl);
        }
        planeEl.appendChild(shapeEl);
      });

      (diag.edges || []).forEach(function (e) {
        var edgeEl = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNEdge");
        edgeEl.setAttribute("id", e.bpmnElement + "_di");
        edgeEl.setAttribute("bpmnElement", e.bpmnElement);
        (e.waypoints || []).forEach(function (pt) {
          var wp = doc.createElementNS(DI_NS, "di:waypoint");
          wp.setAttribute("x", fmt(pt.x));
          wp.setAttribute("y", fmt(pt.y));
          edgeEl.appendChild(wp);
        });
        if (e.labelBounds) {
          var lEl = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNLabel");
          var lbEl = doc.createElementNS(DC_NS, "dc:Bounds");
          lbEl.setAttribute("x", fmt(e.labelBounds.x));
          lbEl.setAttribute("y", fmt(e.labelBounds.y));
          lbEl.setAttribute("width", fmt(e.labelBounds.width));
          lbEl.setAttribute("height", fmt(e.labelBounds.height));
          lEl.appendChild(lbEl);
          edgeEl.appendChild(lEl);
        }
        planeEl.appendChild(edgeEl);
      });

      diagEl.appendChild(planeEl);
      rootEl.appendChild(diagEl);
    });

    return doc;
  }

  function layoutBpmnXml(xmlText, options) {
    var parser = new DOMParser();
    var serializer = new XMLSerializer();
    var doc = parser.parseFromString(xmlText, "application/xml");
    if (!doc || !doc.documentElement || doc.getElementsByTagName("parsererror").length) {
      return Promise.reject(new Error("无法解析 BPMN XML 文档。"));
    }
    var model = extractSemanticModel(doc);
    return layoutModel(model, options).then(function (layoutResult) {
      applyLayoutToDoc(doc, layoutResult);
      return {
        xml: serializer.serializeToString(doc),
        layout: layoutResult
      };
    });
  }

  return {
    extractSemanticModel: extractSemanticModel,
    layoutModel: layoutModel,
    applyLayoutToDoc: applyLayoutToDoc,
    layoutBpmnXml: layoutBpmnXml
  };
});
