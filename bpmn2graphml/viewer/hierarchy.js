/*
 * BPMN 分层透视引擎：分析嵌套子流程与调用活动（CallActivity），
 * 支持原地展开（单层/多层嵌套）与聚焦进入子层，并计算折叠节点内部的筛选透视命中数。
 * 仅使用 DOM Level 2 API，浏览器与 Node（@xmldom/xmldom）通用。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(root);
  else root.B2GHierarchy = factory(root);
})(typeof window !== "undefined" ? window : globalThis, function (root) {
  "use strict";

  var BPMN_NS = "http://www.omg.org/spec/BPMN/20100524/MODEL";
  var BPMNDI_NS = "http://www.omg.org/spec/BPMN/20100524/DI";
  var DC_NS = "http://www.omg.org/spec/DD/20100524/DC";
  var DI_NS = "http://www.omg.org/spec/DD/20100524/DI";

  var FLOW_NODE_TYPES = {
    task: 1, manualTask: 1, userTask: 1, serviceTask: 1, scriptTask: 1,
    sendTask: 1, receiveTask: 1, businessRuleTask: 1, subProcess: 1, callActivity: 1,
    startEvent: 1, endEvent: 1, intermediateThrowEvent: 1, intermediateCatchEvent: 1,
    boundaryEvent: 1, exclusiveGateway: 1, parallelGateway: 1, inclusiveGateway: 1,
    eventBasedGateway: 1, complexGateway: 1
  };

  var EXPAND_PADDING = { left: 36, right: 36, top: 48, bottom: 30 };
  var COLLAPSED_SIZE = { width: 136, height: 80 };

  function elementChildren(el) {
    var out = [];
    if (!el || !el.childNodes) return out;
    for (var i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 1) out.push(el.childNodes[i]);
    }
    return out;
  }

  function findFirstChild(el, ns, localName) {
    var children = elementChildren(el);
    for (var i = 0; i < children.length; i++) {
      if ((!ns || children[i].namespaceURI === ns) && children[i].localName === localName) {
        return children[i];
      }
    }
    return null;
  }

  function walk(el, visit) {
    if (!el) return;
    visit(el);
    elementChildren(el).forEach(function (child) { walk(child, visit); });
  }

  function isBpmn(el, localName) {
    return el && el.namespaceURI === BPMN_NS && (!localName || el.localName === localName);
  }

  function isFlowNode(el) {
    return isBpmn(el) && Object.prototype.hasOwnProperty.call(FLOW_NODE_TYPES, el.localName);
  }

  function num(value, fallback) {
    var parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : (fallback || 0);
  }

  function fmt(value) {
    return String(Math.round(value * 100) / 100);
  }

  function readBounds(shapeOrLabelEl) {
    var boundsEl = findFirstChild(shapeOrLabelEl, DC_NS, "Bounds");
    if (!boundsEl) return null;
    return {
      x: num(boundsEl.getAttribute("x"), 0),
      y: num(boundsEl.getAttribute("y"), 0),
      width: num(boundsEl.getAttribute("width"), 0),
      height: num(boundsEl.getAttribute("height"), 0)
    };
  }

  function writeBounds(shapeOrLabelEl, bounds) {
    var boundsEl = findFirstChild(shapeOrLabelEl, DC_NS, "Bounds");
    if (!boundsEl || !bounds) return;
    boundsEl.setAttribute("x", fmt(bounds.x));
    boundsEl.setAttribute("y", fmt(bounds.y));
    boundsEl.setAttribute("width", fmt(bounds.width));
    boundsEl.setAttribute("height", fmt(bounds.height));
  }

  function readLabelBounds(diEl) {
    var labelEl = findFirstChild(diEl, BPMNDI_NS, "BPMNLabel");
    return labelEl ? readBounds(labelEl) : null;
  }

  function writeLabelBounds(diEl, bounds) {
    var labelEl = findFirstChild(diEl, BPMNDI_NS, "BPMNLabel");
    if (labelEl && bounds) writeBounds(labelEl, bounds);
  }

  function readWaypoints(edgeEl) {
    var pts = [];
    elementChildren(edgeEl).forEach(function (child) {
      if (child.namespaceURI === DI_NS && child.localName === "waypoint") {
        pts.push({ x: num(child.getAttribute("x"), 0), y: num(child.getAttribute("y"), 0) });
      }
    });
    return pts;
  }

  function writeWaypoints(doc, edgeEl, points) {
    var existing = elementChildren(edgeEl).filter(function (child) {
      return child.namespaceURI === DI_NS && child.localName === "waypoint";
    });
    var prefix = existing.length && existing[0].prefix ? existing[0].prefix : "di";
    var labelEl = findFirstChild(edgeEl, BPMNDI_NS, "BPMNLabel");
    existing.forEach(function (node) { edgeEl.removeChild(node); });
    points.forEach(function (pt) {
      var wp = doc.createElementNS(DI_NS, prefix + ":waypoint");
      wp.setAttribute("x", fmt(pt.x));
      wp.setAttribute("y", fmt(pt.y));
      if (labelEl) edgeEl.insertBefore(wp, labelEl);
      else edgeEl.appendChild(wp);
    });
  }

  function indexDocument(doc) {
    var rootEl = doc.documentElement;
    var processesById = {};
    var processesByName = {};
    var collaborationsById = {};
    var semanticById = {};
    var diagrams = [];
    var planeByElement = {};
    var diagramByElement = {};

    walk(rootEl, function (el) {
      if (el.namespaceURI === BPMN_NS) {
        var id = el.getAttribute("id");
        if (id) semanticById[id] = el;
        if (el.localName === "process" && id) {
          processesById[id] = el;
          var pname = (el.getAttribute("name") || "").trim();
          if (pname && !processesByName[pname]) processesByName[pname] = el;
        } else if (el.localName === "collaboration" && id) {
          collaborationsById[id] = el;
        }
      } else if (el.namespaceURI === BPMNDI_NS && el.localName === "BPMNDiagram") {
        var plane = findFirstChild(el, BPMNDI_NS, "BPMNPlane");
        if (plane) {
          var targetId = plane.getAttribute("bpmnElement") || "";
          diagrams.push({ diagramEl: el, planeEl: plane, bpmnElement: targetId });
          if (targetId && !planeByElement[targetId]) {
            planeByElement[targetId] = plane;
            diagramByElement[targetId] = el;
          }
        }
      }
    });

    return {
      rootEl: rootEl,
      processesById: processesById,
      processesByName: processesByName,
      collaborationsById: collaborationsById,
      semanticById: semanticById,
      diagrams: diagrams,
      planeByElement: planeByElement,
      diagramByElement: diagramByElement
    };
  }

  function planeShapeMap(planeEl) {
    var map = {};
    if (!planeEl) return map;
    elementChildren(planeEl).forEach(function (child) {
      if (child.namespaceURI === BPMNDI_NS && child.localName === "BPMNShape") {
        var ref = child.getAttribute("bpmnElement");
        if (ref) map[ref] = child;
      }
    });
    return map;
  }

  function collectDirectFlowNodes(containerEl, idx) {
    if (!containerEl) return [];
    if (isBpmn(containerEl, "collaboration")) {
      var list = [];
      elementChildren(containerEl).forEach(function (child) {
        if (isBpmn(child, "participant")) {
          var procRef = child.getAttribute("processRef");
          if (procRef && idx.processesById[procRef]) {
            list = list.concat(collectDirectFlowNodes(idx.processesById[procRef], idx));
          }
        }
      });
      return list;
    }
    return elementChildren(containerEl).filter(isFlowNode);
  }

  function resolveCallTarget(el, idx, ancestorContainers) {
    if (!isBpmn(el, "callActivity")) return null;
    var called = (el.getAttribute("calledElement") || "").trim();
    var target = called && idx.processesById[called] ? idx.processesById[called] : null;
    if (!target) {
      var name = (el.getAttribute("name") || "").trim();
      if (name && idx.processesByName[name]) target = idx.processesByName[name];
    }
    if (!target) return null;
    var targetId = target.getAttribute("id");
    if (!targetId || ancestorContainers.has(targetId)) return null;
    var targetPlane = idx.planeByElement[targetId];
    if (!targetPlane) return null;
    if (!Object.keys(planeShapeMap(targetPlane)).length) return null;
    return { targetEl: target, targetId: targetId, targetPlane: targetPlane };
  }

  function hasInnerShapesOnPlane(subProcessEl, planeShapes) {
    var inner = elementChildren(subProcessEl).filter(isFlowNode);
    for (var i = 0; i < inner.length; i++) {
      var id = inner[i].getAttribute("id");
      if (id && planeShapes[id]) return true;
    }
    return false;
  }

  function collectAllDescendantSemanticIds(containerEl) {
    var ids = [];
    function rec(el) {
      elementChildren(el).forEach(function (child) {
        if (isBpmn(child)) {
          var id = child.getAttribute("id");
          if (id && (isFlowNode(child) || child.localName === "lane" ||
              child.localName === "textAnnotation" || child.localName === "dataObjectReference" ||
              child.localName === "dataStoreReference")) {
            ids.push(id);
          }
          if (child.localName === "subProcess" || child.localName === "laneSet" ||
              child.localName === "childLaneSet" || child.localName === "lane") {
            rec(child);
          }
        }
      });
    }
    rec(containerEl);
    return ids;
  }

  function collectAllDescendantEdgeIds(containerEl) {
    var ids = [];
    walk(containerEl, function (el) {
      if (el === containerEl || !isBpmn(el)) return;
      var id = el.getAttribute("id");
      if (id && (el.localName === "sequenceFlow" || el.localName === "association" ||
          el.localName === "dataInputAssociation" || el.localName === "dataOutputAssociation")) {
        ids.push(id);
      }
    });
    return ids;
  }

  function analyzeHierarchy(doc) {
    var empty = {
      rootId: "",
      rootName: "",
      hasHierarchy: false,
      maxDepth: 0,
      totalExpandable: 0,
      nodes: {},
      order: [],
      childrenByContainer: {},
      ownerOfNode: {},
      descendantIdsByNode: {}
    };
    if (!doc || !doc.documentElement) return empty;
    var idx = indexDocument(doc);
    if (!idx.diagrams.length) return empty;

    var primary = idx.diagrams[0];
    var rootId = primary.bpmnElement;
    var rootSemantic = idx.semanticById[rootId] || idx.processesById[rootId] || idx.collaborationsById[rootId];
    if (!rootSemantic) return empty;

    var rootName = (rootSemantic.getAttribute("name") || "").trim() || "顶层流程";
    var nodes = {};
    var order = [];
    var childrenByContainer = {};
    var ownerOfNode = {};
    var descendantIdsByNode = {};
    var maxDepth = 0;

    function visitContainer(containerId, semanticEl, planeEl, depth, path, ancestorContainers) {
      var shapes = planeShapeMap(planeEl);
      var flowNodes = collectDirectFlowNodes(semanticEl, idx);
      if (!childrenByContainer[containerId]) childrenByContainer[containerId] = [];

      flowNodes.forEach(function (el) {
        var id = el.getAttribute("id");
        if (!id) return;
        if (!ownerOfNode[id]) ownerOfNode[id] = containerId;

        var shapeEl = shapes[id];
        if (!shapeEl) return;

        var subInfo = null;
        if (el.localName === "subProcess") {
          var innerNodes = elementChildren(el).filter(isFlowNode);
          if (innerNodes.length > 0) {
            var ownPlane = idx.planeByElement[id];
            var isExpandedAttr = shapeEl.getAttribute("isExpanded") === "true";
            if (ownPlane && Object.keys(planeShapeMap(ownPlane)).length > 0 && !isExpandedAttr) {
              subInfo = {
                sourceKind: "plane",
                targetEl: el,
                targetPlaneElementId: id,
                targetPlaneEl: ownPlane,
                initiallyExpanded: false
              };
            } else if (hasInnerShapesOnPlane(el, shapes)) {
              subInfo = {
                sourceKind: "inline",
                targetEl: el,
                targetPlaneElementId: id,
                targetPlaneEl: planeEl,
                initiallyExpanded: true
              };
            } else if (ownPlane && Object.keys(planeShapeMap(ownPlane)).length > 0) {
              subInfo = {
                sourceKind: "plane",
                targetEl: el,
                targetPlaneElementId: id,
                targetPlaneEl: ownPlane,
                initiallyExpanded: false
              };
            }
          }
        } else if (el.localName === "callActivity") {
          var callTarget = resolveCallTarget(el, idx, ancestorContainers);
          if (callTarget) {
            subInfo = {
              sourceKind: "callActivity",
              targetEl: callTarget.targetEl,
              targetPlaneElementId: callTarget.targetId,
              targetPlaneEl: callTarget.targetPlane,
              initiallyExpanded: false
            };
          }
        }

        if (!subInfo) return;

        var nextDepth = depth + 1;
        if (nextDepth > maxDepth) maxDepth = nextDepth;
        var nextPath = path.concat([id]);
        var nextAncestors = new Set(ancestorContainers);
        nextAncestors.add(id);
        nextAncestors.add(subInfo.targetPlaneElementId);

        var directInnerFlowNodes = collectDirectFlowNodes(subInfo.targetEl, idx);
        var entry = {
          id: id,
          name: (el.getAttribute("name") || "").trim() || (subInfo.targetEl.getAttribute("name") || "").trim() || id,
          bpmnType: el.localName,
          sourceKind: subInfo.sourceKind,
          targetPlaneElementId: subInfo.targetPlaneElementId,
          parentContainerId: containerId,
          depth: nextDepth,
          initiallyExpanded: subInfo.initiallyExpanded,
          directNodeCount: directInnerFlowNodes.length,
          totalDescendantCount: 0,
          nestedSubProcessIds: [],
          innerPreview: [],
          path: nextPath
        };
        nodes[id] = entry;
        order.push(id);
        childrenByContainer[containerId].push(id);

        visitContainer(id, subInfo.targetEl, subInfo.targetPlaneEl, nextDepth, nextPath, nextAncestors);

        var childSubs = childrenByContainer[id] || [];
        entry.nestedSubProcessIds = childSubs.slice();

        // 记录该节点所有后代流程节点（含跨 CallActivity 嵌套）
        var descSet = new Set();
        directInnerFlowNodes.forEach(function (childEl) {
          var cid = childEl.getAttribute("id");
          if (cid) descSet.add(cid);
        });
        childSubs.forEach(function (childSubId) {
          (descendantIdsByNode[childSubId] || []).forEach(function (did) { descSet.add(did); });
        });
        descendantIdsByNode[id] = Array.from(descSet);
        entry.totalDescendantCount = descSet.size;

        // 预览列表优先展示任务、子流程和调用活动，跳过起止事件，若全是事件则保留
        var meaningful = directInnerFlowNodes.filter(function (childEl) {
          return childEl.localName !== "startEvent" && childEl.localName !== "endEvent" &&
            childEl.localName !== "boundaryEvent";
        });
        var previewSource = meaningful.length ? meaningful : directInnerFlowNodes;
        entry.innerPreview = previewSource.map(function (childEl) {
          var cid = childEl.getAttribute("id");
          return {
            id: cid,
            name: (childEl.getAttribute("name") || "").trim() || cid,
            type: childEl.localName,
            hasSubProcess: Boolean(nodes[cid])
          };
        });
      });
    }

    var rootAncestors = new Set([rootId]);
    if (isBpmn(rootSemantic, "collaboration")) {
      elementChildren(rootSemantic).forEach(function (child) {
        if (isBpmn(child, "participant") && child.getAttribute("processRef")) {
          rootAncestors.add(child.getAttribute("processRef"));
        }
      });
    }
    visitContainer(rootId, rootSemantic, primary.planeEl, 0, [rootId], rootAncestors);

    return {
      rootId: rootId,
      rootName: rootName,
      hasHierarchy: order.length > 0,
      maxDepth: maxDepth,
      totalExpandable: order.length,
      nodes: nodes,
      order: order,
      childrenByContainer: childrenByContainer,
      ownerOfNode: ownerOfNode,
      descendantIdsByNode: descendantIdsByNode
    };
  }

  function defaultExpandedIds(hierarchy) {
    var out = [];
    (hierarchy.order || []).forEach(function (id) {
      if (hierarchy.nodes[id] && hierarchy.nodes[id].initiallyExpanded) out.push(id);
    });
    return out;
  }

  /* -------------------- 几何计算与正交连线重接 -------------------- */

  function computePlaneTightBounds(shapes, edges) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    function includeBox(box) {
      if (!box) return;
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.width);
      maxY = Math.max(maxY, box.y + box.height);
    }
    shapes.forEach(function (s) {
      includeBox(s.bounds);
      if (s.labelBounds && s.labelBounds.width > 0 && s.labelBounds.height > 0) includeBox(s.labelBounds);
    });
    edges.forEach(function (e) {
      e.waypoints.forEach(function (pt) {
        minX = Math.min(minX, pt.x);
        minY = Math.min(minY, pt.y);
        maxX = Math.max(maxX, pt.x);
        maxY = Math.max(maxY, pt.y);
      });
      if (e.labelBounds && e.labelBounds.width > 0 && e.labelBounds.height > 0) includeBox(e.labelBounds);
    });
    if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 200, maxY: 120 };
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
  }

  function detectDockSide(point, box) {
    var dLeft = Math.abs(point.x - box.x);
    var dRight = Math.abs(point.x - (box.x + box.width));
    var dTop = Math.abs(point.y - box.y);
    var dBottom = Math.abs(point.y - (box.y + box.height));
    var best = Math.min(dLeft, dRight, dTop, dBottom);
    if (best === dLeft) return "left";
    if (best === dRight) return "right";
    if (best === dTop) return "top";
    return "bottom";
  }

  function mapDockPoint(point, origBox, newBox) {
    var side = detectDockSide(point, origBox);
    var relX = origBox.width > 0 ? Math.max(0.1, Math.min(0.9, (point.x - origBox.x) / origBox.width)) : 0.5;
    var relY = origBox.height > 0 ? Math.max(0.1, Math.min(0.9, (point.y - origBox.y) / origBox.height)) : 0.5;
    if (Math.abs(relX - 0.5) < 0.08) relX = 0.5;
    if (Math.abs(relY - 0.5) < 0.08) relY = 0.5;
    if (side === "left") return { x: newBox.x, y: newBox.y + relY * newBox.height, side: side };
    if (side === "right") return { x: newBox.x + newBox.width, y: newBox.y + relY * newBox.height, side: side };
    if (side === "top") return { x: newBox.x + relX * newBox.width, y: newBox.y, side: side };
    return { x: newBox.x + relX * newBox.width, y: newBox.y + newBox.height, side: side };
  }

  function simplifyWaypoints(points) {
    var out = [];
    points.forEach(function (pt) {
      var prev = out[out.length - 1];
      if (prev && Math.abs(prev.x - pt.x) < 0.5 && Math.abs(prev.y - pt.y) < 0.5) return;
      while (out.length >= 2) {
        var a = out[out.length - 2], b = out[out.length - 1];
        var sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - pt.x) < 0.5;
        var sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - pt.y) < 0.5;
        if (!sameX && !sameY) break;
        out.pop();
      }
      out.push({ x: pt.x, y: pt.y });
    });
    return out;
  }

  function orthogonalizeEdge(origPts, newPts, startSide, endSide) {
    if (newPts.length < 2) return newPts;
    var pts = newPts.map(function (p) { return { x: p.x, y: p.y }; });
    var origOrthogonal = true;
    for (var i = 1; i < origPts.length; i++) {
      if (Math.abs(origPts[i].x - origPts[i - 1].x) > 1 && Math.abs(origPts[i].y - origPts[i - 1].y) > 1) {
        origOrthogonal = false;
        break;
      }
    }
    if (!origOrthogonal) return simplifyWaypoints(pts);

    if (pts.length === 2) {
      var p0 = pts[0], p1 = pts[1];
      if (Math.abs(p0.x - p1.x) <= 1 || Math.abs(p0.y - p1.y) <= 1) return simplifyWaypoints(pts);
      var horizontalFirst = startSide === "left" || startSide === "right" ||
        Math.abs(origPts[1].x - origPts[0].x) >= Math.abs(origPts[1].y - origPts[0].y);
      if (horizontalFirst) {
        var midX = (p0.x + p1.x) / 2;
        return simplifyWaypoints([p0, { x: midX, y: p0.y }, { x: midX, y: p1.y }, p1]);
      }
      var midY = (p0.y + p1.y) / 2;
      return simplifyWaypoints([p0, { x: p0.x, y: midY }, { x: p1.x, y: midY }, p1]);
    }

    // 多段正交连线：保持首尾段与原方向一致
    var firstHoriz = Math.abs(origPts[1].y - origPts[0].y) <= 1;
    var lastIdx = pts.length - 1;
    var lastHoriz = Math.abs(origPts[lastIdx].y - origPts[lastIdx - 1].y) <= 1;

    if (firstHoriz && Math.abs(pts[1].y - pts[0].y) > 1) {
      pts[1].y = pts[0].y;
    } else if (!firstHoriz && Math.abs(pts[1].x - pts[0].x) > 1) {
      pts[1].x = pts[0].x;
    }

    if (lastHoriz && Math.abs(pts[lastIdx - 1].y - pts[lastIdx].y) > 1) {
      if (lastIdx === 2 && firstHoriz) {
        var mx = (pts[0].x + pts[lastIdx].x) / 2;
        pts.splice(1, 1, { x: mx, y: pts[0].y }, { x: mx, y: pts[lastIdx].y });
      } else {
        pts[lastIdx - 1].y = pts[lastIdx].y;
      }
    } else if (!lastHoriz && Math.abs(pts[lastIdx - 1].x - pts[lastIdx].x) > 1) {
      if (lastIdx === 2 && !firstHoriz) {
        var my = (pts[0].y + pts[lastIdx].y) / 2;
        pts.splice(1, 1, { x: pts[0].x, y: my }, { x: pts[lastIdx].x, y: my });
      } else {
        pts[lastIdx - 1].x = pts[lastIdx].x;
      }
    }

    // 修补中间因局部对齐可能产生的斜线段
    var fixed = [pts[0]];
    for (var k = 1; k < pts.length; k++) {
      var prev = fixed[fixed.length - 1];
      var cur = pts[k];
      if (Math.abs(cur.x - prev.x) > 1 && Math.abs(cur.y - prev.y) > 1) {
        if (k === pts.length - 1 && (endSide === "top" || endSide === "bottom")) {
          fixed.push({ x: cur.x, y: prev.y });
        } else if (k === 1 && (startSide === "top" || startSide === "bottom")) {
          fixed.push({ x: prev.x, y: cur.y });
        } else {
          fixed.push({ x: cur.x, y: prev.y });
        }
      }
      fixed.push(cur);
    }
    return simplifyWaypoints(fixed);
  }

  function isFrameSemantic(semanticEl) {
    return isBpmn(semanticEl, "participant") || isBpmn(semanticEl, "lane");
  }

  function boxContains(outer, inner) {
    return outer.x <= inner.x + 2 && outer.y <= inner.y + 2 &&
      outer.x + outer.width >= inner.x + inner.width - 2 &&
      outer.y + outer.height >= inner.y + inner.height - 2;
  }

  /* -------------------- 平面数据结构读取与回写 -------------------- */

  function readPlaneModel(planeEl, semanticById) {
    var shapes = [];
    var edges = [];
    elementChildren(planeEl).forEach(function (child) {
      if (child.namespaceURI !== BPMNDI_NS) return;
      var ref = child.getAttribute("bpmnElement") || "";
      var sem = semanticById[ref] || null;
      if (child.localName === "BPMNShape") {
        var bounds = readBounds(child);
        if (!bounds) return;
        shapes.push({
          bpmnElement: ref,
          shapeEl: child,
          semanticEl: sem,
          bounds: bounds,
          labelBounds: readLabelBounds(child),
          isExpanded: child.getAttribute("isExpanded") === "true",
          isFrame: isFrameSemantic(sem),
          attachedToRef: sem && isBpmn(sem, "boundaryEvent") ? (sem.getAttribute("attachedToRef") || "") : ""
        });
      } else if (child.localName === "BPMNEdge") {
        var waypoints = readWaypoints(child);
        edges.push({
          bpmnElement: ref,
          edgeEl: child,
          semanticEl: sem,
          sourceRef: sem ? (sem.getAttribute("sourceRef") || "") : "",
          targetRef: sem ? (sem.getAttribute("targetRef") || "") : "",
          waypoints: waypoints,
          labelBounds: readLabelBounds(child)
        });
      }
    });
    return { shapes: shapes, edges: edges };
  }

  function writePlaneModel(doc, planeEl, model) {
    while (planeEl.firstChild) planeEl.removeChild(planeEl.firstChild);
    model.shapes.forEach(function (s) {
      writeBounds(s.shapeEl, s.bounds);
      if (s.labelBounds) writeLabelBounds(s.shapeEl, s.labelBounds);
      planeEl.appendChild(s.shapeEl);
    });
    model.edges.forEach(function (e) {
      writeWaypoints(doc, e.edgeEl, e.waypoints);
      if (e.labelBounds) writeLabelBounds(e.edgeEl, e.labelBounds);
      planeEl.appendChild(e.edgeEl);
    });
  }

  /* -------------------- 几何展开 / 折叠（平面坐标推让，自适应横向/纵向流向） -------------------- */

  function detectVerticalOrientation(model) {
    // 1. 泳池/泳道显式声明了 isHorizontal="false" 时为纵向布局
    var frameHoriz = null;
    for (var i = 0; i < model.shapes.length; i++) {
      var s = model.shapes[i];
      if (s.isFrame && s.shapeEl) {
        var attr = s.shapeEl.getAttribute("isHorizontal");
        if (attr === "false") return true;
        if (attr === "true") frameHoriz = true;
      }
    }
    if (frameHoriz) return false;

    // 2. 否则统计所有顺序流起止点在 X / Y 方向的总跨度，判断主轴方向
    var sumDx = 0;
    var sumDy = 0;
    model.edges.forEach(function (e) {
      if (!e.waypoints || e.waypoints.length < 2) return;
      var a = e.waypoints[0];
      var b = e.waypoints[e.waypoints.length - 1];
      sumDx += Math.abs(b.x - a.x);
      sumDy += Math.abs(b.y - a.y);
    });
    return sumDy > sumDx * 1.15;
  }

  function resizeNodeInPlane(model, targetId, newWidth, newHeight, excludeIds, isVertical) {
    var targetShape = model.shapes.find(function (s) { return s.bpmnElement === targetId; });
    if (!targetShape) return null;

    var vertical = Boolean(isVertical);
    var orig = {
      x: targetShape.bounds.x,
      y: targetShape.bounds.y,
      width: targetShape.bounds.width,
      height: targetShape.bounds.height
    };
    var dw = newWidth - orig.width;
    var dh = newHeight - orig.height;
    // 横向布局锚定左边缘、保持垂直中线对齐；纵向布局锚定上边缘、保持水平中线对齐！
    var newBox = vertical
      ? { x: orig.x - dw / 2, y: orig.y, width: newWidth, height: newHeight }
      : { x: orig.x, y: orig.y - dh / 2, width: newWidth, height: newHeight };
    var origRight = orig.x + orig.width;
    var origBottom = orig.y + orig.height;
    var shifts = {};
    shifts[targetId] = vertical ? { dx: -dw / 2, dy: 0 } : { dx: 0, dy: -dh / 2 };

    targetShape.bounds = newBox;

    model.shapes.forEach(function (s) {
      if (s.bpmnElement === targetId) return;
      if (excludeIds && excludeIds.has(s.bpmnElement)) return;

      if (s.isFrame && boxContains(s.bounds, orig)) {
        if (vertical) {
          s.bounds.height += dh;
          s.bounds.x -= dw / 2;
          s.bounds.width = Math.max(newWidth + 36, s.bounds.width + dw);
        } else {
          s.bounds.width += dw;
          s.bounds.y -= dh / 2;
          s.bounds.height = Math.max(newHeight + 36, s.bounds.height + dh);
        }
        shifts[s.bpmnElement] = { dx: 0, dy: 0 };
        return;
      }

      if (!vertical && s.isFrame && s.bounds.x <= orig.x + 4 && s.bounds.x + s.bounds.width >= origRight - 4) {
        // 同一泳池内的兄弟水平泳道：同步调整宽度并在上下方向推让，保持泳道右边界齐平
        var laneDy = 0;
        if (s.bounds.y + s.bounds.height <= orig.y + 4) laneDy = -dh / 2;
        else if (s.bounds.y >= origBottom - 4) laneDy = dh / 2;
        s.bounds.width += dw;
        s.bounds.y += laneDy;
        shifts[s.bpmnElement] = { dx: 0, dy: laneDy };
        return;
      }

      if (vertical && s.isFrame && s.bounds.y <= orig.y + 4 && s.bounds.y + s.bounds.height >= origBottom - 4) {
        // 同一泳池内的兄弟纵向泳道：同步调整高度并在左右方向推让，保持泳道底边界齐平
        var laneDx = 0;
        if (s.bounds.x + s.bounds.width <= orig.x + 4) laneDx = -dw / 2;
        else if (s.bounds.x >= origRight - 4) laneDx = dw / 2;
        s.bounds.height += dh;
        s.bounds.x += laneDx;
        shifts[s.bpmnElement] = { dx: laneDx, dy: 0 };
        return;
      }

      if (s.attachedToRef === targetId) {
        var cx = s.bounds.x + s.bounds.width / 2;
        var cy = s.bounds.y + s.bounds.height / 2;
        var mapped = mapDockPoint({ x: cx, y: cy }, orig, newBox);
        var bdx = mapped.x - cx;
        var bdy = mapped.y - cy;
        s.bounds.x += bdx;
        s.bounds.y += bdy;
        if (s.labelBounds) { s.labelBounds.x += bdx; s.labelBounds.y += bdy; }
        shifts[s.bpmnElement] = { dx: bdx, dy: bdy };
        return;
      }

      var dx = 0;
      var dy = 0;
      if (vertical) {
        if (s.bounds.y >= origBottom - 4) dy = dh;
        if (s.bounds.x + s.bounds.width <= orig.x + 4) dx = -dw / 2;
        else if (s.bounds.x >= origRight - 4) dx = dw / 2;
      } else {
        if (s.bounds.x >= origRight - 4) dx = dw;
        if (s.bounds.y + s.bounds.height <= orig.y + 4) dy = -dh / 2;
        else if (s.bounds.y >= origBottom - 4) dy = dh / 2;
      }

      s.bounds.x += dx;
      s.bounds.y += dy;
      if (s.labelBounds) { s.labelBounds.x += dx; s.labelBounds.y += dy; }
      shifts[s.bpmnElement] = { dx: dx, dy: dy };
    });

    function shiftCoord(pt) {
      var x = pt.x;
      var y = pt.y;
      if (vertical) {
        if (y >= origBottom - 4) y += dh;
        else if (y > orig.y + 4 && orig.height > 0) y = newBox.y + ((y - orig.y) / orig.height) * newBox.height;
        if (x <= orig.x + 4) x -= dw / 2;
        else if (x >= origRight - 4) x += dw / 2;
      } else {
        if (x >= origRight - 4) x += dw;
        else if (x > orig.x + 4 && orig.width > 0) x = newBox.x + ((x - orig.x) / orig.width) * newBox.width;
        if (y <= orig.y + 4) y -= dh / 2;
        else if (y >= origBottom - 4) y += dh / 2;
      }
      return { x: x, y: y };
    }

    function polylineMidpoint(pts) {
      var total = 0;
      for (var i = 1; i < pts.length; i++) {
        total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      }
      if (total <= 0) return pts[0];
      var half = total / 2;
      var acc = 0;
      for (var j = 1; j < pts.length; j++) {
        var len = Math.hypot(pts[j].x - pts[j - 1].x, pts[j].y - pts[j - 1].y);
        if (acc + len >= half && len > 0) {
          var t = (half - acc) / len;
          return {
            x: pts[j - 1].x + (pts[j].x - pts[j - 1].x) * t,
            y: pts[j - 1].y + (pts[j].y - pts[j - 1].y) * t
          };
        }
        acc += len;
      }
      return pts[pts.length - 1];
    }

    function relocateEdgeLabel(labelBounds, origPts, newPts) {
      if (!labelBounds || origPts.length < 2 || newPts.length < 2) return;
      var lcx = labelBounds.x + labelBounds.width / 2;
      var lcy = labelBounds.y + labelBounds.height / 2;
      // 定位标签原本最近的折线段与相对比例 t，按相同比例映射到新折线的对应段（或新折线中点）
      var bestIdx = 0;
      var bestT = 0.5;
      var bestDist = Infinity;
      var bestPx = origPts[0].x;
      var bestPy = origPts[0].y;
      for (var i = 1; i < origPts.length; i++) {
        var a = origPts[i - 1], b = origPts[i];
        var dx = b.x - a.x, dy = b.y - a.y;
        var len2 = dx * dx + dy * dy;
        var t = len2 > 0 ? Math.max(0, Math.min(1, ((lcx - a.x) * dx + (lcy - a.y) * dy) / len2)) : 0.5;
        var px = a.x + dx * t;
        var py = a.y + dy * t;
        var d = Math.hypot(lcx - px, lcy - py);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i - 1;
          bestT = t;
          bestPx = px;
          bestPy = py;
        }
      }
      var offX = lcx - bestPx;
      var offY = lcy - bestPy;
      var anchor;
      if (origPts.length === newPts.length && bestIdx + 1 < newPts.length) {
        var na = newPts[bestIdx], nb = newPts[bestIdx + 1];
        anchor = { x: na.x + (nb.x - na.x) * bestT, y: na.y + (nb.y - na.y) * bestT };
      } else {
        anchor = polylineMidpoint(newPts);
      }
      labelBounds.x = anchor.x + offX - labelBounds.width / 2;
      labelBounds.y = anchor.y + offY - labelBounds.height / 2;
    }

    model.edges.forEach(function (e) {
      if (excludeIds && excludeIds.has(e.bpmnElement)) return;
      if (!e.waypoints || e.waypoints.length < 2) return;
      var origPts = e.waypoints.map(function (p) { return { x: p.x, y: p.y }; });
      var startSide = null;
      var endSide = null;
      var nextPts = origPts.map(function (pt, idx) {
        if (idx === 0) {
          if (e.sourceRef === targetId) {
            var m0 = mapDockPoint(pt, orig, newBox);
            startSide = m0.side;
            return { x: m0.x, y: m0.y };
          }
          var s0 = shifts[e.sourceRef] || { dx: 0, dy: 0 };
          return { x: pt.x + s0.dx, y: pt.y + s0.dy };
        }
        if (idx === origPts.length - 1) {
          if (e.targetRef === targetId) {
            var m1 = mapDockPoint(pt, orig, newBox);
            endSide = m1.side;
            return { x: m1.x, y: m1.y };
          }
          var s1 = shifts[e.targetRef] || { dx: 0, dy: 0 };
          return { x: pt.x + s1.dx, y: pt.y + s1.dy };
        }
        return shiftCoord(pt);
      });

      e.waypoints = orthogonalizeEdge(origPts, nextPts, startSide, endSide);

      if (e.labelBounds) {
        relocateEdgeLabel(e.labelBounds, origPts, e.waypoints);
      }
    });

    return { origBox: orig, newBox: newBox };
  }

  /* -------------------- CallActivity 内联展开辅助 -------------------- */

  function cloneElementWithOptionalPrefix(doc, sourceEl, prefix) {
    var cloned = sourceEl.cloneNode(true);
    if (!prefix) return cloned;
    var idMap = {};
    walk(cloned, function (el) {
      var id = el.getAttribute("id");
      if (id) {
        var nextId = prefix + id;
        idMap[id] = nextId;
        el.setAttribute("id", nextId);
      }
    });
    walk(cloned, function (el) {
      ["sourceRef", "targetRef", "attachedToRef", "default", "bpmnElement"].forEach(function (attr) {
        var val = el.getAttribute(attr);
        if (val && idMap[val]) el.setAttribute(attr, idMap[val]);
      });
      if (el.namespaceURI === BPMN_NS && (el.localName === "incoming" || el.localName === "outgoing")) {
        var txt = (el.textContent || "").trim();
        if (txt && idMap[txt]) el.textContent = idMap[txt];
      }
    });
    return cloned;
  }

  function convertCallActivityToInlineSubProcess(doc, callEl, targetProcessEl, prefix) {
    var bpmnPrefix = callEl.prefix ? callEl.prefix + ":" : "";
    var subEl = doc.createElementNS(BPMN_NS, bpmnPrefix + "subProcess");
    for (var i = 0; i < callEl.attributes.length; i++) {
      var attr = callEl.attributes[i];
      if (attr.name === "calledElement") continue;
      subEl.setAttribute(attr.name, attr.value);
    }
    // 保留原 CallActivity 的 incoming、outgoing、extensionElements 等子节点
    elementChildren(callEl).forEach(function (child) {
      subEl.appendChild(child.cloneNode(true));
    });
    // 追加目标流程的内部元素
    elementChildren(targetProcessEl).forEach(function (child) {
      if (isBpmn(child) && (isFlowNode(child) || child.localName === "sequenceFlow" ||
          child.localName === "textAnnotation" || child.localName === "association")) {
        subEl.appendChild(cloneElementWithOptionalPrefix(doc, child, prefix));
      }
    });
    if (callEl.parentNode) callEl.parentNode.replaceChild(subEl, callEl);
    return subEl;
  }

  function clonePlaneModelWithPrefix(doc, planeEl, semanticById, prefix) {
    var clonedPlane = cloneElementWithOptionalPrefix(doc, planeEl, prefix);
    if (prefix) {
      elementChildren(clonedPlane).forEach(function (child) {
        if (child.namespaceURI === BPMNDI_NS && (child.localName === "BPMNShape" || child.localName === "BPMNEdge")) {
          var ref = child.getAttribute("bpmnElement");
          if (ref && ref.indexOf(prefix) !== 0) child.setAttribute("bpmnElement", prefix + ref);
        }
      });
    }
    var clonedSemantics = {};
    Object.keys(semanticById).forEach(function (id) {
      clonedSemantics[prefix ? prefix + id : id] = semanticById[id];
    });
    var model = readPlaneModel(clonedPlane, clonedSemantics);
    if (prefix) {
      model.edges.forEach(function (e) {
        if (e.sourceRef) e.sourceRef = prefix + e.sourceRef;
        if (e.targetRef) e.targetRef = prefix + e.targetRef;
      });
      model.shapes.forEach(function (s) {
        if (s.attachedToRef) s.attachedToRef = prefix + s.attachedToRef;
      });
    }
    return model;
  }

  /* -------------------- 核心视图构造：buildViewXML -------------------- */

  function buildViewXML(sourceText, options) {
    options = options || {};
    var focusId = options.focusId || null;
    var expandedSet = new Set(options.expandedIds || []);

    var parser = new DOMParser();
    var serializer = new XMLSerializer();
    var doc = parser.parseFromString(sourceText, "application/xml");
    if (!doc || !doc.documentElement || doc.getElementsByTagName("parsererror").length) {
      return { xml: sourceText, hierarchy: analyzeHierarchy(doc), expandedCallActivities: {}, idAliases: {} };
    }

    var hierarchy = analyzeHierarchy(doc);
    var idx = indexDocument(doc);
    var expandedCallActivities = {};
    var idAliases = {};
    var usedTargetProcessCount = {};

    // 1. 聚焦子层模式：把选定子流程 / CallActivity 对应的子流程提升为当前主图
    var activeContainerId = hierarchy.rootId;
    var activePlaneEl = idx.diagrams.length ? idx.diagrams[0].planeEl : null;
    if (!activePlaneEl) {
      return { xml: sourceText, hierarchy: hierarchy, expandedCallActivities: {}, idAliases: {} };
    }

    if (focusId && hierarchy.nodes[focusId]) {
      var focusNode = hierarchy.nodes[focusId];
      var rootEl = doc.documentElement;
      var focusPlaneEl = idx.planeByElement[focusNode.targetPlaneElementId];
      var targetSemantic = idx.semanticById[focusNode.targetPlaneElementId];

      if (focusNode.sourceKind === "inline") {
        // 提取内联子流程内部的元素和图形到独立主图
        var descIds = new Set(collectAllDescendantSemanticIds(targetSemantic));
        var seqIds = new Set();
        walk(targetSemantic, function (el) {
          if (isBpmn(el, "sequenceFlow") && el.getAttribute("id")) seqIds.add(el.getAttribute("id"));
        });
        var focusProcId = "B2G_Focus_" + focusNode.id;
        var bpmnPrefix = targetSemantic.prefix ? targetSemantic.prefix + ":" : "";
        var focusProc = doc.createElementNS(BPMN_NS, bpmnPrefix + "process");
        focusProc.setAttribute("id", focusProcId);
        focusProc.setAttribute("name", focusNode.name);
        focusProc.setAttribute("isExecutable", "false");
        elementChildren(targetSemantic).forEach(function (child) {
          if (isBpmn(child) && (isFlowNode(child) || child.localName === "sequenceFlow" ||
              child.localName === "textAnnotation" || child.localName === "association")) {
            focusProc.appendChild(child.cloneNode(true));
          }
        });

        var parentPlane = idx.diagrams[0].planeEl;
        var newDiag = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNDiagram");
        newDiag.setAttribute("id", "BPMNDiagram_" + focusProcId);
        var newPlane = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNPlane");
        newPlane.setAttribute("id", "BPMNPlane_" + focusProcId);
        newPlane.setAttribute("bpmnElement", focusProcId);

        elementChildren(parentPlane).forEach(function (diChild) {
          var ref = diChild.getAttribute("bpmnElement");
          if (ref && (descIds.has(ref) || seqIds.has(ref))) {
            newPlane.appendChild(diChild.cloneNode(true));
          }
        });
        newDiag.appendChild(newPlane);

        // 移除原主图与原内联子流程节点（防止元素 ID 在 definitions 中重复），插入聚焦后的主流程和主图
        idx.diagrams[0].diagramEl.parentNode.removeChild(idx.diagrams[0].diagramEl);
        if (targetSemantic.parentNode) targetSemantic.parentNode.removeChild(targetSemantic);
        rootEl.insertBefore(focusProc, rootEl.firstChild);
        var firstDiag = findFirstChild(rootEl, BPMNDI_NS, "BPMNDiagram");
        if (firstDiag) rootEl.insertBefore(newDiag, firstDiag);
        else rootEl.appendChild(newDiag);

        idx = indexDocument(doc);
        activeContainerId = focusId;
        activePlaneEl = newPlane;
      } else if (focusNode.sourceKind === "plane" && focusPlaneEl && targetSemantic) {
        // 将折叠 subProcess 的内部流程提升为顶层 process + 主图
        var promotedProcId = "B2G_Focus_" + focusNode.id;
        var pfx = targetSemantic.prefix ? targetSemantic.prefix + ":" : "";
        var promotedProc = doc.createElementNS(BPMN_NS, pfx + "process");
        promotedProc.setAttribute("id", promotedProcId);
        promotedProc.setAttribute("name", focusNode.name);
        promotedProc.setAttribute("isExecutable", "false");
        elementChildren(targetSemantic).forEach(function (child) {
          if (isBpmn(child) && (isFlowNode(child) || child.localName === "sequenceFlow" ||
              child.localName === "textAnnotation" || child.localName === "association")) {
            promotedProc.appendChild(child.cloneNode(true));
          }
        });

        // 保留其他独立子图（深层嵌套），将目标 diagram 放到第一位并绑定 promotedProcId
        var focusDiagEl = idx.diagramByElement[focusNode.targetPlaneElementId];
        var oldPrimaryDiag = idx.diagrams[0].diagramEl;
        if (oldPrimaryDiag !== focusDiagEl && oldPrimaryDiag.parentNode) {
          oldPrimaryDiag.parentNode.removeChild(oldPrimaryDiag);
        }
        focusPlaneEl.setAttribute("bpmnElement", promotedProcId);
        // 移到所有 BPMNDiagram 的最前面，确保 bpmn-js 默认打开它
        if (focusDiagEl.parentNode) focusDiagEl.parentNode.removeChild(focusDiagEl);
        // 移除原顶层 process 中包含重复 ID 的 subProcess（防止同 ID 冲突）
        if (targetSemantic.parentNode) targetSemantic.parentNode.removeChild(targetSemantic);
        rootEl.insertBefore(promotedProc, rootEl.firstChild);
        var nextFirstDiag = findFirstChild(rootEl, BPMNDI_NS, "BPMNDiagram");
        if (nextFirstDiag) rootEl.insertBefore(focusDiagEl, nextFirstDiag);
        else rootEl.appendChild(focusDiagEl);

        idx = indexDocument(doc);
        activeContainerId = focusId;
        activePlaneEl = focusPlaneEl;
      } else if (focusNode.sourceKind === "callActivity" && focusPlaneEl) {
        // 目标本身就是独立的 <process> + <BPMNDiagram>，只需将其 Diagram 移到第一位
        var callDiagEl = idx.diagramByElement[focusNode.targetPlaneElementId];
        var prevPrimary = idx.diagrams[0].diagramEl;
        if (prevPrimary !== callDiagEl && prevPrimary.parentNode) {
          prevPrimary.parentNode.removeChild(prevPrimary);
        }
        if (callDiagEl.parentNode) callDiagEl.parentNode.removeChild(callDiagEl);
        var firstRemaining = findFirstChild(rootEl, BPMNDI_NS, "BPMNDiagram");
        if (firstRemaining) rootEl.insertBefore(callDiagEl, firstRemaining);
        else rootEl.appendChild(callDiagEl);

        idx = indexDocument(doc);
        activeContainerId = focusId;
        activePlaneEl = focusPlaneEl;
      }
    }

    // 统计每个独立 process 被多少个 callActivity 引用；仅被唯一引用时直接迁入而不加前缀
    var callTargetRefCounts = {};
    hierarchy.order.forEach(function (nid) {
      var info = hierarchy.nodes[nid];
      if (info && info.sourceKind === "callActivity") {
        callTargetRefCounts[info.targetPlaneElementId] = (callTargetRefCounts[info.targetPlaneElementId] || 0) + 1;
      }
    });

    // 2. 在当前主平面上，自底向上递归应用「原地展开」与「折叠」
    var removedDiagramIds = new Set();
    var removedProcessIds = new Set();

    function processContainerPlane(containerId, planeEl, planeModel) {
      var childSubIds = hierarchy.childrenByContainer[containerId] || [];
      if (!childSubIds.length) return;

      var isVertical = detectVerticalOrientation(planeModel);

      // 按当前主轴坐标排序（横向先 X 后 Y，纵向先 Y 后 X），确保多个同级展开按确定顺序推让空间
      var shapeById = {};
      planeModel.shapes.forEach(function (s) { shapeById[s.bpmnElement] = s; });
      var orderedSubs = childSubIds.slice().sort(function (a, b) {
        var sa = shapeById[a], sb = shapeById[b];
        if (!sa || !sb) return 0;
        return isVertical
          ? (sa.bounds.y - sb.bounds.y || sa.bounds.x - sb.bounds.x)
          : (sa.bounds.x - sb.bounds.x || sa.bounds.y - sb.bounds.y);
      });

      orderedSubs.forEach(function (subId) {
        var meta = hierarchy.nodes[subId];
        if (!meta) return;
        var shouldExpand = expandedSet.has(subId);

        // 情况 A：原本就是内联展开（inline）的 subProcess
        if (meta.sourceKind === "inline") {
          var inlineSem = idx.semanticById[subId];
          if (!inlineSem) return;
          var descNodeIds = new Set(collectAllDescendantSemanticIds(inlineSem));
          var descEdgeIds = new Set(collectAllDescendantEdgeIds(inlineSem));

          if (shouldExpand) {
            // 若内部含更深层子流程，先将内部元素隔离出来独立递归展开/收起，再同步重算外框尺寸并推让外层兄弟节点，
            // 彻底避免深层收起时把外层兄弟节点拉进本子流程框内！
            if ((hierarchy.childrenByContainer[subId] || []).length === 0) return;
            var isolatedShapes = [];
            var isolatedEdges = [];
            planeModel.shapes = planeModel.shapes.filter(function (s) {
              if (descNodeIds.has(s.bpmnElement)) { isolatedShapes.push(s); return false; }
              return true;
            });
            planeModel.edges = planeModel.edges.filter(function (e) {
              if (descEdgeIds.has(e.bpmnElement)) { isolatedEdges.push(e); return false; }
              return true;
            });

            var isolatedModel = { shapes: isolatedShapes, edges: isolatedEdges };
            processContainerPlane(subId, planeEl, isolatedModel);

            var inlineHost = planeModel.shapes.find(function (s) { return s.bpmnElement === subId; });
            if (inlineHost) {
              var innerTight = computePlaneTightBounds(isolatedModel.shapes, isolatedModel.edges);
              var innerW = Math.max(120, innerTight.maxX - innerTight.minX);
              var innerH = Math.max(60, innerTight.maxY - innerTight.minY);
              var nextW = Math.max(COLLAPSED_SIZE.width, innerW + EXPAND_PADDING.left + EXPAND_PADDING.right);
              var nextH = Math.max(COLLAPSED_SIZE.height, innerH + EXPAND_PADDING.top + EXPAND_PADDING.bottom);
              var resizedInline = resizeNodeInPlane(planeModel, subId, nextW, nextH, null, isVertical);
              if (resizedInline) {
                var shiftX = resizedInline.newBox.x + EXPAND_PADDING.left - innerTight.minX;
                var shiftY = resizedInline.newBox.y + EXPAND_PADDING.top - innerTight.minY;
                isolatedModel.shapes.forEach(function (s) {
                  s.bounds.x += shiftX;
                  s.bounds.y += shiftY;
                  if (s.labelBounds) { s.labelBounds.x += shiftX; s.labelBounds.y += shiftY; }
                });
                isolatedModel.edges.forEach(function (e) {
                  e.waypoints.forEach(function (pt) { pt.x += shiftX; pt.y += shiftY; });
                  if (e.labelBounds) { e.labelBounds.x += shiftX; e.labelBounds.y += shiftY; }
                });
              }
              var inlineHostIdx = planeModel.shapes.indexOf(inlineHost);
              Array.prototype.splice.apply(planeModel.shapes, [inlineHostIdx + 1, 0].concat(isolatedModel.shapes));
            } else {
              planeModel.shapes = planeModel.shapes.concat(isolatedModel.shapes);
            }
            planeModel.edges = planeModel.edges.concat(isolatedModel.edges);
          } else {
            // 用户主动收起了原本内联展开的子流程：剥离内部图形到独立 BPMNDiagram，并收缩外框
            var extractedShapes = [];
            var extractedEdges = [];
            planeModel.shapes = planeModel.shapes.filter(function (s) {
              if (descNodeIds.has(s.bpmnElement)) { extractedShapes.push(s); return false; }
              return true;
            });
            planeModel.edges = planeModel.edges.filter(function (e) {
              if (descEdgeIds.has(e.bpmnElement)) { extractedEdges.push(e); return false; }
              return true;
            });
            // 创建独立的子平面，确保后续仍可交互识别
            var collapsedDiag = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNDiagram");
            collapsedDiag.setAttribute("id", "BPMNDiagram_Collapsed_" + subId);
            var collapsedPlane = doc.createElementNS(BPMNDI_NS, "bpmndi:BPMNPlane");
            collapsedPlane.setAttribute("id", "BPMNPlane_Collapsed_" + subId);
            collapsedPlane.setAttribute("bpmnElement", subId);
            writePlaneModel(doc, collapsedPlane, { shapes: extractedShapes, edges: extractedEdges });
            collapsedDiag.appendChild(collapsedPlane);
            doc.documentElement.appendChild(collapsedDiag);

            var hostShape = planeModel.shapes.find(function (s) { return s.bpmnElement === subId; });
            if (hostShape) {
              hostShape.shapeEl.setAttribute("isExpanded", "false");
              hostShape.isExpanded = false;
              resizeNodeInPlane(planeModel, subId, COLLAPSED_SIZE.width, COLLAPSED_SIZE.height, null, isVertical);
            }
          }
          return;
        }

        // 情况 B：原本折叠的 subProcess 或 callActivity
        if (!shouldExpand) return;

        var targetPlaneEl = idx.planeByElement[meta.targetPlaneElementId];
        if (!targetPlaneEl) return;

        var innerModel;
        var clonePrefix = "";
        if (meta.sourceKind === "callActivity") {
          var totalRefs = callTargetRefCounts[meta.targetPlaneElementId] || 1;
          var count = usedTargetProcessCount[meta.targetPlaneElementId] || 0;
          usedTargetProcessCount[meta.targetPlaneElementId] = count + 1;
          if (totalRefs > 1) clonePrefix = subId + "__";
          innerModel = clonePlaneModelWithPrefix(doc, targetPlaneEl, idx.semanticById, clonePrefix);
          var callEl = idx.semanticById[subId];
          var targetProcEl = idx.processesById[meta.targetPlaneElementId];
          if (callEl && targetProcEl) {
            var newSubEl = convertCallActivityToInlineSubProcess(doc, callEl, targetProcEl, clonePrefix);
            idx.semanticById[subId] = newSubEl;
            if (clonePrefix) {
              walk(newSubEl, function (el) {
                var cid = el.getAttribute("id");
                if (cid && cid.indexOf(clonePrefix) === 0) {
                  idAliases[cid] = cid.slice(clonePrefix.length);
                }
              });
            } else {
              removedDiagramIds.add(meta.targetPlaneElementId);
              removedProcessIds.add(meta.targetPlaneElementId);
            }
            expandedCallActivities[subId] = meta.targetPlaneElementId;
          }
        } else {
          innerModel = readPlaneModel(targetPlaneEl, idx.semanticById);
          removedDiagramIds.add(subId);
        }

        // 先自底向上递归展开该子流程内部的更深层子流程（L3 等）
        if (!clonePrefix) {
          processContainerPlane(subId, targetPlaneEl, innerModel);
        }

        var tight = computePlaneTightBounds(innerModel.shapes, innerModel.edges);
        var innerW = Math.max(120, tight.maxX - tight.minX);
        var innerH = Math.max(60, tight.maxY - tight.minY);
        var host = planeModel.shapes.find(function (s) { return s.bpmnElement === subId; });
        if (!host) return;

        var targetW = Math.max(host.bounds.width, innerW + EXPAND_PADDING.left + EXPAND_PADDING.right);
        var targetH = Math.max(host.bounds.height, innerH + EXPAND_PADDING.top + EXPAND_PADDING.bottom);

        var resized = resizeNodeInPlane(planeModel, subId, targetW, targetH, null, isVertical);
        if (!resized) return;

        host.shapeEl.setAttribute("isExpanded", "true");
        host.isExpanded = true;

        // 平移内部图形与连线，嵌入展开后的外框之中
        var tx = resized.newBox.x + EXPAND_PADDING.left - tight.minX;
        var ty = resized.newBox.y + EXPAND_PADDING.top - tight.minY;

        innerModel.shapes.forEach(function (s) {
          s.bounds.x += tx;
          s.bounds.y += ty;
          if (s.labelBounds) { s.labelBounds.x += tx; s.labelBounds.y += ty; }
        });
        innerModel.edges.forEach(function (e) {
          e.waypoints.forEach(function (pt) { pt.x += tx; pt.y += ty; });
          if (e.labelBounds) { e.labelBounds.x += tx; e.labelBounds.y += ty; }
        });

        // 插入顺序：紧跟在 host 之后，保证 SVG 绘制时内部元素位于子流程外框之上
        var hostIndex = planeModel.shapes.indexOf(host);
        Array.prototype.splice.apply(planeModel.shapes, [hostIndex + 1, 0].concat(innerModel.shapes));
        planeModel.edges = planeModel.edges.concat(innerModel.edges);
      });
    }

    var activeModel = readPlaneModel(activePlaneEl, idx.semanticById);
    processContainerPlane(activeContainerId, activePlaneEl, activeModel);
    writePlaneModel(doc, activePlaneEl, activeModel);

    // 移除已经原地内联展开的独立 BPMNDiagram 和被唯一迁入的 CallActivity 目标 process
    removedDiagramIds.forEach(function (elemId) {
      var diag = idx.diagramByElement[elemId];
      if (diag && diag.parentNode && diag !== idx.diagrams[0].diagramEl) {
        diag.parentNode.removeChild(diag);
      }
    });
    removedProcessIds.forEach(function (procId) {
      var proc = idx.processesById[procId];
      if (proc && proc.parentNode) proc.parentNode.removeChild(proc);
    });

    return {
      xml: serializer.serializeToString(doc),
      hierarchy: hierarchy,
      expandedCallActivities: expandedCallActivities,
      idAliases: idAliases
    };
  }

  /* -------------------- 透视命中统计（折叠节点内部筛选命中数） -------------------- */

  function countHiddenMatches(hierarchy, allNodesById, attr, selected, visibleIds, propsApi) {
    var P = propsApi || root.B2GProps;
    var counts = {};
    if (!hierarchy || !hierarchy.hasHierarchy || !selected || !selected.length || !P) return counts;
    var allNodes = Object.keys(allNodesById).map(function (id) { return allNodesById[id]; });
    var matched = P.matchIds(allNodes, attr, selected);
    if (!matched.size) return counts;

    hierarchy.order.forEach(function (subId) {
      var desc = hierarchy.descendantIdsByNode[subId] || [];
      var hiddenHits = 0;
      for (var i = 0; i < desc.length; i++) {
        var did = desc[i];
        if (!visibleIds.has(did) && matched.has(did)) hiddenHits++;
      }
      if (hiddenHits > 0) counts[subId] = hiddenHits;
    });
    return counts;
  }

  function ancestorTrail(hierarchy, focusId) {
    if (!hierarchy || !hierarchy.rootId) return [];
    var trail = [{ id: null, name: hierarchy.rootName, depth: 0 }];
    if (!focusId || !hierarchy.nodes[focusId]) return trail;
    var node = hierarchy.nodes[focusId];
    (node.path || []).slice(1).forEach(function (id) {
      var item = hierarchy.nodes[id];
      if (item) trail.push({ id: item.id, name: item.name, depth: item.depth });
    });
    return trail;
  }

  return {
    analyzeHierarchy: analyzeHierarchy,
    defaultExpandedIds: defaultExpandedIds,
    buildViewXML: buildViewXML,
    countHiddenMatches: countHiddenMatches,
    ancestorTrail: ancestorTrail
  };
});
