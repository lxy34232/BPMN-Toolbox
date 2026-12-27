/* BPMN 分层透视与属性查看器：文件/示例加载、多层子流程原位展开与聚焦钻取、筛选透视、泳道视图、触摸导航与导出。 */
(function () {
  "use strict";

  var P = window.B2GProps;
  // srcdoc 宿主页通过 root.set 同步正文，保留原始 BPMN 平面及原生钻取。
  var embedded = window.location.href === "about:srcdoc";
  document.body.classList.toggle("embedded", embedded);
  var H = embedded ? null : window.B2GHierarchy;
  var L = window.B2GAutoLayout;
  var EXAMPLES = window.B2GExamples || [];
  var NO_DI_MESSAGE = "该文件没有图形布局信息（BPMNDI），且自动布局未能生成有效图形。";
  var SVG_NS = "http://www.w3.org/2000/svg";
  var PALETTE = [
    { stroke: "#d97706", fill: "#fef3c7" },
    { stroke: "#2563eb", fill: "#dbeafe" },
    { stroke: "#15803d", fill: "#dcfce7" },
    { stroke: "#7c3aed", fill: "#ede9fe" },
    { stroke: "#be185d", fill: "#fce7f3" },
    { stroke: "#0e7490", fill: "#cffafe" },
    { stroke: "#dc2626", fill: "#fee2e2" },
    { stroke: "#854d0e", fill: "#fef9c3" },
    { stroke: "#0f766e", fill: "#ccfbf1" },
    { stroke: "#475569", fill: "#e2e8f0" }
  ];

  var $ = function (id) { return document.getElementById(id); };
  var ui = {
    toolbar: $("toolbar"), fileInput: $("file-input"), exampleSelect: $("example-select"),
    fileName: $("file-name"), mobileToolsBtn: $("mobile-tools-btn"),
    attrSelect: $("attr-select"), chips: $("chips"), chipsToggle: $("chips-toggle"), clearBtn: $("clear-btn"),
    fitBtn: $("fit-btn"), stage: $("stage"), message: $("message"),
    messageText: $("message-text"), messageExamples: $("message-examples"),
    card: $("card"), dropHint: $("drop-hint"),
    printBtn: $("print-btn"), printDialog: $("print-dialog"), printClose: $("print-close"),
    printPaper: $("print-paper"), printOrientation: $("print-orientation"),
    printStatus: $("print-status"), printPreview: $("print-preview"), printConfirm: $("print-confirm"),
    layoutDir: $("layout-dir"), autoLayoutBtn: $("auto-layout-btn"), exportBpmnBtn: $("export-bpmn-btn"),
    exportSvgBtn: $("export-svg-btn"), exportPngBtn: $("export-png-btn"), exportStatus: $("export-status"),
    canvas: $("canvas"), scrollX: $("scroll-x"), scrollY: $("scroll-y"),
    scrollXSize: $("scroll-x-size"), scrollYSize: $("scroll-y-size"),
    laneAttr: $("lane-attr"), laneReset: $("lane-reset"), laneHeader: $("lane-header"), themeBtn: $("theme-btn"),
    hierarchyBar: $("hierarchy-bar"), hierarchyBackBtn: $("hierarchy-back-btn"),
    hierarchyBreadcrumbs: $("hierarchy-breadcrumbs"), hierarchySummary: $("hierarchy-summary"),
    hierarchyTreeBtn: $("hierarchy-tree-btn"), hierarchyExpandAllBtn: $("hierarchy-expand-all-btn"),
    hierarchyCollapseAllBtn: $("hierarchy-collapse-all-btn"),
    hierarchyDrawer: $("hierarchy-drawer"), hierarchyDrawerClose: $("hierarchy-drawer-close"),
    hierarchyTree: $("hierarchy-tree"),
    zoomDock: $("zoom-dock"), zoomInBtn: $("zoom-in-btn"), zoomOutBtn: $("zoom-out-btn"), zoomFitBtn: $("zoom-fit-btn")
  };

  var THEME_ICONS = {
    light: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z"/></svg>',
    dark: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4"/></svg>'
  };

  function isMobileViewport() {
    return window.innerWidth <= 768;
  }

  function setTheme(theme) {
    var dark = theme === "dark";
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    ui.themeBtn.innerHTML = dark ? THEME_ICONS.dark : THEME_ICONS.light;
    ui.themeBtn.title = dark ? "切换到浅色模式" : "切换到深色模式";
    ui.themeBtn.setAttribute("aria-label", ui.themeBtn.title);
    ui.themeBtn.setAttribute("aria-pressed", String(dark));
    try { window.localStorage.setItem("b2g-viewer-theme", dark ? "dark" : "light"); } catch (err) { /* 离线/隐私模式下仍可切换 */ }
  }
  var savedTheme = "light";
  try { savedTheme = window.localStorage.getItem("b2g-viewer-theme") || "light"; } catch (err) { /* 使用默认浅色 */ }
  setTheme(savedTheme);
  ui.themeBtn.addEventListener("click", function () {
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });

  if (ui.mobileToolsBtn) {
    ui.mobileToolsBtn.addEventListener("click", function () {
      var open = ui.toolbar.classList.toggle("mobile-tools-open");
      ui.mobileToolsBtn.setAttribute("aria-expanded", String(open));
      ui.mobileToolsBtn.textContent = open ? "收起工具" : "筛选与工具";
    });
  }

  // CSS 变量即时更新默认图形颜色；独立导出时使用浅色回退值。
  var viewer = new window.BpmnJS({ container: "#canvas", bpmnRenderer: {
    defaultFillColor: "var(--diagram-node-fill, #ffffff)",
    defaultStrokeColor: "var(--diagram-stroke, #1f2933)",
    defaultLabelColor: "var(--diagram-label, #1f2933)"
  } });
  var canvas = viewer.get("canvas");
  var registry = viewer.get("elementRegistry");
  var overlays = viewer.get("overlays");
  var laneView = window.B2GLanes.create(viewer, moveLane, ui.laneHeader);
  var laneOrders = new Map();
  var activeLaneAttr = "";
  var activeLanes = [];

  var state = {
    nodes: [],
    byId: {},
    allNodes: [],
    allNodesById: {},
    attr: null,
    entries: [],
    selected: [],
    loaded: false,
    sourceName: "",
    sourceXML: "",
    hierarchy: null,
    focusId: null,
    expandedIds: new Set(),
    expandedCallActivities: {},
    idAliases: {},
    hiddenMatches: {},
    activeExampleId: ""
  };

  var loadSeq = 0;   // 每次打开文件或重绘层级递增；较早的、尚未完成的导入一律丢弃
  var importQueue = Promise.resolve();
  var printSeq = 0;
  var printImage = null;
  var printName = "";
  var exportSeq = 0;
  var exporting = false;
  var layouting = false;
  var highlightedVisuals = [];
  var highlightGradients = [];
  var scrollFrame = 0;
  var scrollRange = null;
  var syncedScrollX = 0, syncedScrollY = 0;
  var selectedEdgeIds = [];
  var selectedNodeId = null;
  var lastCardOpenTime = 0;
  var pulseTimer = 0;

  // 解析完成、渲染之前补上排他网关的 X 标记（见 properties.js 中 showGatewayMarkers）
  viewer.on("import.parse.complete", function (event) {
    if (event.definitions) P.showGatewayMarkers(event.definitions);
  });

  function showMessage(text, isError) {
    ui.messageText.textContent = text;
    ui.message.classList.toggle("error", !!isError);
    ui.message.hidden = false;
    renderEmptyExamples();
  }

  function renderEmptyExamples() {
    if (!ui.messageExamples) return;
    ui.messageExamples.innerHTML = "";
    if (!EXAMPLES.length) return;
    EXAMPLES.forEach(function (ex) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn accent";
      btn.textContent = "体验：" + ex.shortTitle;
      btn.title = ex.description;
      btn.addEventListener("click", function () { loadExample(ex.id); });
      ui.messageExamples.appendChild(btn);
    });
  }

  function initExampleSelector() {
    if (!ui.exampleSelect) return;
    EXAMPLES.forEach(function (ex) {
      var opt = document.createElement("option");
      opt.value = ex.id;
      opt.textContent = ex.shortTitle;
      opt.title = ex.title;
      ui.exampleSelect.appendChild(opt);
    });
    ui.exampleSelect.addEventListener("change", function () {
      var id = ui.exampleSelect.value;
      if (id) loadExample(id);
    });
  }

  function setChipsOpen(open) {
    document.body.classList.toggle("chips-collapsed", !open);
    if (ui.chipsToggle) {
      ui.chipsToggle.setAttribute("aria-expanded", String(!!open));
      ui.chipsToggle.textContent = open ? "标签 ▴" : "标签 ▾";
    }
    canvas.resized();
    scheduleScrollbars();
  }
  document.body.classList.add("chips-collapsed");

  function setControlsEnabled(on) {
    ui.attrSelect.disabled = !on;
    ui.clearBtn.disabled = !on;
    if (ui.chipsToggle) ui.chipsToggle.disabled = !on;
    ui.fitBtn.disabled = !on;
    ui.printBtn.disabled = !on;
    if (ui.layoutDir) ui.layoutDir.disabled = !on || layouting;
    if (ui.autoLayoutBtn) ui.autoLayoutBtn.disabled = !on || layouting || !L;
    if (ui.exportBpmnBtn) ui.exportBpmnBtn.disabled = !on || exporting || layouting;
    ui.exportSvgBtn.disabled = !on || exporting;
    ui.exportPngBtn.disabled = !on || exporting;
    ui.laneAttr.disabled = !on;
    ui.laneReset.disabled = !on || !ui.laneAttr.value;
    if (ui.zoomDock) ui.zoomDock.hidden = !on;
  }

  function clearCanvasDecorations() {
    closePrint();
    clearHighlightStyles();
    clearEdgeSelection();
    clearNodeSelection();
    overlays.remove({ type: "b2g-hierarchy" });
    laneView.reset();
    activeLaneAttr = "";
    activeLanes = [];
    ui.stage.classList.remove("has-lanes");
    scrollRange = null;
    ++exportSeq;
    exporting = false;
    ui.exportStatus.hidden = true;
    hideCard();
  }

  function resetAllState() {
    clearCanvasDecorations();
    laneOrders.clear();
    ui.laneAttr.innerHTML = '<option value="">原始布局</option>';
    ui.attrSelect.innerHTML = "";
    ui.chips.innerHTML = "";
    ui.chipsToggle.classList.remove("has-active");
    setChipsOpen(false);
    state.nodes = [];
    state.byId = {};
    state.allNodes = [];
    state.allNodesById = {};
    state.attr = null;
    state.entries = [];
    state.selected = [];
    state.loaded = false;
    state.sourceName = "";
    state.sourceXML = "";
    state.hierarchy = null;
    state.focusId = null;
    state.expandedIds = new Set();
    state.expandedCallActivities = {};
    state.idAliases = {};
    state.hiddenMatches = {};
    closeHierarchyDrawer();
    ui.hierarchyBar.hidden = true;
    setControlsEnabled(false);
    canvas.resized();
    scheduleScrollbars();
  }

  function clearCanvas(token) {
    importQueue = importQueue.then(function () { if (token === loadSeq) viewer.clear(); });
    return importQueue;
  }

  function currentLayoutDirection() {
    return ui.layoutDir && ui.layoutDir.value === "DOWN" ? "DOWN" : "RIGHT";
  }

  function loadParsedDocument(token, name, xmlText, doc, statusHint) {
    state.sourceName = name;
    state.sourceXML = xmlText;
    state.allNodes = P.extractNodes(doc);
    state.allNodesById = {};
    state.allNodes.forEach(function (n) { state.allNodesById[n.id] = n; });
    state.hierarchy = H ? H.analyzeHierarchy(doc) : null;
    state.focusId = null;
    state.expandedIds = new Set(H && state.hierarchy ? H.defaultExpandedIds(state.hierarchy) : []);

    return renderPerspective({ fitViewport: true, token: token }).then(function () {
      if (token === loadSeq && statusHint) showExportStatus(statusHint);
    });
  }

  function openText(name, text, exampleId) {
    var token = ++loadSeq;
    resetAllState();
    state.activeExampleId = exampleId || "";
    if (ui.exampleSelect) ui.exampleSelect.value = state.activeExampleId;
    ui.fileName.textContent = name;
    ui.fileName.title = name;
    var doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length || !doc.documentElement) {
      showMessage("无法解析「" + name + "」：不是有效的 XML 文件。", true);
      return clearCanvas(token);
    }
    if (!P.hasDiagram(doc)) {
      if (!L) {
        showMessage("「" + name + "」：" + NO_DI_MESSAGE, true);
        return clearCanvas(token);
      }
      layouting = true;
      showMessage("「" + name + "」未包含图形坐标，正在使用 ELK 自动布局…", false);
      return L.layoutBpmnXml(text, {
        direction: currentLayoutDirection(),
        subProcessMode: "expanded"
      }).then(function (res) {
        if (token !== loadSeq) return;
        layouting = false;
        var laidDoc = new DOMParser().parseFromString(res.xml, "application/xml");
        if (!P.hasDiagram(laidDoc)) {
          showMessage("「" + name + "」：" + NO_DI_MESSAGE, true);
          return clearCanvas(token);
        }
        return loadParsedDocument(
          token, name, res.xml, laidDoc,
          "已自动完成 ELK 布局（含泳道与展开子流程），可点击「导出 BPMN」保存带坐标的文件。"
        );
      }).catch(function (err) {
        if (token !== loadSeq) return;
        layouting = false;
        showMessage("「" + name + "」自动布局失败：" + (err && err.message ? err.message : err), true);
        return clearCanvas(token);
      });
    }
    return loadParsedDocument(token, name, text, doc);
  }

  function runAutoLayout(directionOverride) {
    if (!state.loaded || !state.sourceXML || !L || layouting) return Promise.resolve();
    var token = ++loadSeq;
    var dir = directionOverride || currentLayoutDirection();
    var prevAttr = state.attr;
    var prevSelected = state.selected.slice();
    layouting = true;
    setControlsEnabled(state.loaded);
    showExportStatus("正在使用 ELK 重新计算布局…");

    return L.layoutBpmnXml(state.sourceXML, {
      direction: dir,
      subProcessMode: "expanded"
    }).then(function (res) {
      if (token !== loadSeq) return;
      layouting = false;
      var laidDoc = new DOMParser().parseFromString(res.xml, "application/xml");
      state.sourceXML = res.xml;
      state.allNodes = P.extractNodes(laidDoc);
      state.allNodesById = {};
      state.allNodes.forEach(function (n) { state.allNodesById[n.id] = n; });
      state.hierarchy = H ? H.analyzeHierarchy(laidDoc) : null;
      state.focusId = null;
      state.expandedIds = new Set(H && state.hierarchy ? H.defaultExpandedIds(state.hierarchy) : []);
      state.attr = prevAttr;
      state.selected = prevSelected;
      return renderPerspective({
        fitViewport: true,
        preserveFilter: true,
        preserveLane: false,
        token: token
      }).then(function () {
        if (token === loadSeq) {
          showExportStatus("已完成 ELK 自动布局（" + (dir === "DOWN" ? "纵向" : "横向") + "），可点击「导出 BPMN」保存。");
        }
      });
    }).catch(function (err) {
      if (token !== loadSeq) return;
      layouting = false;
      setControlsEnabled(state.loaded);
      showExportStatus("自动布局失败：" + (err && err.message ? err.message : err), true);
    });
  }

  function exportBpmnFile() {
    if (!state.loaded || !state.sourceXML) return;
    var base = ui.fileName.textContent.replace(/\.(bpmn|xml)$/i, "")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/g, "") || "BPMN";
    var blob = new Blob([state.sourceXML], { type: "application/xml;charset=utf-8" });
    downloadBlob(blob, base + ".bpmn");
    showExportStatus("已导出 " + base + ".bpmn（包含完整语义、扩展属性与 BPMNDI 坐标）。");
  }

  function loadExample(exampleId) {
    var target = EXAMPLES.find(function (item) { return item.id === exampleId; });
    if (!target) return Promise.resolve();
    return openText(target.title, target.xml, target.id);
  }

  function fitDiagramCleanly() {
    scrollRange = null;
    canvas.zoom("fit-viewport", "auto");
    // 为节点上方浮动的「展开」徽章预留少量安全边距
    var vb = canvas.viewbox();
    if (vb && vb.scale > 0 && vb.outer && vb.outer.width > 0 && vb.outer.height > 0) {
      var marginFactor = isMobileViewport() ? 0.90 : 0.93;
      var targetScale = Math.min(vb.scale * marginFactor, 1.15);
      var cx = vb.inner.x + vb.inner.width / 2;
      var cy = vb.inner.y + vb.inner.height / 2;
      var width = vb.outer.width / targetScale;
      var height = vb.outer.height / targetScale;
      canvas.viewbox({ x: cx - width / 2, y: cy - height / 2, width: width, height: height });
    }
    scheduleScrollbars();
  }

  function focusElementOnCanvas(elementId, pulse) {
    var el = registry.get(elementId);
    if (!el || !Number.isFinite(el.x) || !Number.isFinite(el.width)) {
      fitDiagramCleanly();
      return;
    }
    var vb = canvas.viewbox();
    var stageW = ui.canvas.clientWidth || (vb.outer && vb.outer.width) || 800;
    var stageH = ui.canvas.clientHeight || (vb.outer && vb.outer.height) || 500;
    var padX = isMobileViewport() ? 22 : Math.max(76, el.width * 0.14);
    var padY = isMobileViewport() ? 28 : Math.max(64, el.height * 0.18);
    var scale = Math.min(stageW / (el.width + padX * 2), stageH / (el.height + padY * 2));
    scale = Math.max(0.24, Math.min(1.12, scale));
    var cx = el.x + el.width / 2;
    var cy = el.y + el.height / 2;
    var width = stageW / scale;
    var height = stageH / scale;
    scrollRange = null;
    canvas.viewbox({ x: cx - width / 2, y: cy - height / 2, width: width, height: height });
    scheduleScrollbars();

    if (pulse) {
      window.clearTimeout(pulseTimer);
      canvas.addMarker(elementId, "b2g-just-expanded");
      pulseTimer = window.setTimeout(function () {
        if (registry.get(elementId)) canvas.removeMarker(elementId, "b2g-just-expanded");
      }, 1300);
    }
  }

  function renderPerspective(options) {
    options = options || {};
    var token = options.token || ++loadSeq;
    var prevAttr = options.preserveFilter ? state.attr : null;
    var prevSelected = options.preserveFilter ? state.selected.slice() : [];
    var prevLaneAttr = options.preserveLane ? activeLaneAttr : "";

    var viewResult = H ? H.buildViewXML(state.sourceXML, {
      focusId: state.focusId,
      expandedIds: Array.from(state.expandedIds)
    }) : { xml: state.sourceXML, expandedCallActivities: {}, idAliases: {} };

    var viewDoc = new DOMParser().parseFromString(viewResult.xml, "application/xml");

    importQueue = importQueue.then(function () {
      if (token !== loadSeq) return;
      return viewer.importXML(viewResult.xml).then(function () {
        onViewImported(token, viewDoc, viewResult, {
          prevAttr: prevAttr,
          prevSelected: prevSelected,
          prevLaneAttr: prevLaneAttr,
          fitViewport: options.fitViewport !== false,
          focusElementId: options.focusElementId || null,
          pulseElementId: options.pulseElementId || null
        });
      });
    }).catch(function (err) {
      if (token !== loadSeq) return;
      viewer.clear();
      showMessage("无法显示「" + state.sourceName + "」：" + (err && err.message ? err.message : err), true);
    });
    return importQueue;
  }

  function onViewImported(token, viewDoc, viewResult, opts) {
    if (token !== loadSeq) return;
    clearCanvasDecorations();
    ui.message.hidden = true;
    state.expandedCallActivities = viewResult.expandedCallActivities || {};
    state.idAliases = viewResult.idAliases || {};

    state.loaded = true;
    syncPlaneState(H ? P.extractNodes(viewDoc) : state.allNodes, opts);
  }

  var renderedRoot = null;

  function syncPlaneState(nodes, opts) {
    renderedRoot = canvas.getRootElement();
    state.nodes = nodes.filter(function (n) {
      var el = registry.get(n.id);
      return el && el !== renderedRoot && canvas.findRoot(el) === renderedRoot;
    }).map(function (n) {
      // 保留 CallActivity 展开后的原始类型标记，确保详情卡与筛选准确
      if (state.expandedCallActivities[n.id]) {
        return { id: n.id, type: "callActivity", name: n.name, props: n.props };
      }
      return n;
    });
    state.byId = {};
    state.nodes.forEach(function (n) { state.byId[n.id] = n; });

    // 筛选属性下拉列表合并全局属性（便于在顶层筛选深层属性并看到「透视命中」提示）
    var attrPool = state.hierarchy && state.hierarchy.hasHierarchy ? state.allNodes : state.nodes;
    var attrs = P.listAttributes(attrPool);
    ui.attrSelect.innerHTML = "";
    ui.laneAttr.innerHTML = '<option value="">原始布局</option>';
    attrs.forEach(function (a) {
      var opt = document.createElement("option");
      opt.value = a;
      opt.textContent = a;
      ui.attrSelect.appendChild(opt);
      var laneOpt = document.createElement("option");
      laneOpt.value = a;
      laneOpt.textContent = a;
      ui.laneAttr.appendChild(laneOpt);
    });

    var targetAttr = opts.prevAttr && attrs.indexOf(opts.prevAttr) >= 0
      ? opts.prevAttr
      : (attrs.indexOf(P.SOURCE_ATTR) >= 0 ? P.SOURCE_ATTR : (attrs.length > 1 ? attrs[1] : P.TYPE_ATTR));

    setAttr(targetAttr, opts.prevSelected);

    if (opts.prevLaneAttr && attrs.indexOf(opts.prevLaneAttr) >= 0) {
      ui.laneAttr.value = opts.prevLaneAttr;
      applyLaneView();
    } else if (opts.focusElementId && registry.get(opts.focusElementId)) {
      focusElementOnCanvas(opts.focusElementId, Boolean(opts.pulseElementId));
    } else if (opts.fitViewport) {
      fitDiagramCleanly();
    }

    renderHierarchyBar();
    renderHierarchyDrawer();
    renderHierarchyOverlays();
    setControlsEnabled(true);
    scheduleScrollbars();
  }

  /* -------------------- 属性筛选与分层透视命中计算 -------------------- */

  function setAttr(attr, keepSelected) {
    state.attr = attr;
    var visibleIndex = P.buildIndex(state.nodes, attr);
    var visibleByVal = {};
    visibleIndex.forEach(function (e) { visibleByVal[e.value] = e.ids; });

    if (state.hierarchy && state.hierarchy.hasHierarchy) {
      var allIndex = P.buildIndex(state.allNodes, attr);
      var visibleSet = new Set(state.nodes.map(function (n) { return n.id; }));
      state.entries = allIndex.map(function (entry, index) {
        var visIds = visibleByVal[entry.value] || [];
        var hiddenCount = 0;
        entry.ids.forEach(function (id) { if (!visibleSet.has(id)) hiddenCount++; });
        return {
          value: entry.value,
          ids: visIds,
          hiddenCount: hiddenCount,
          color: colorAt(index)
        };
      });
    } else {
      state.entries = visibleIndex.map(function (entry, index) {
        entry.hiddenCount = 0;
        entry.color = colorAt(index);
        return entry;
      });
    }

    var validValues = new Set(state.entries.map(function (e) { return e.value; }));
    state.selected = (keepSelected || []).filter(function (v) { return validValues.has(v); });
    ui.attrSelect.value = attr;
    renderChips();
    applyHighlight();
  }

  function colorAt(index) {
    if (index < PALETTE.length) return PALETTE[index];
    var hue = ((index - PALETTE.length) * 137.508 + 25) % 360;
    return { stroke: "hsl(" + hue + ",65%,38%)", fill: "hsl(" + hue + ",80%,92%)" };
  }

  function renderChips() {
    ui.chips.innerHTML = "";
    ui.chipsToggle.classList.toggle("has-active", state.selected.length > 0);
    state.entries.forEach(function (entry) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip" + (entry.value === P.UNSET ? " unset" : "") +
        (state.selected.indexOf(entry.value) >= 0 ? " on" : "");
      chip.dataset.value = entry.value;
      chip.style.setProperty("--chip-stroke", entry.color.stroke);
      chip.style.setProperty("--chip-fill", entry.color.fill);
      chip.setAttribute("aria-pressed", String(state.selected.indexOf(entry.value) >= 0));
      var countLabel = entry.hiddenCount > 0
        ? (entry.ids.length > 0 ? "· " + entry.ids.length + " (+" + entry.hiddenCount + "子层)" : "· 子层 " + entry.hiddenCount)
        : "· " + entry.ids.length;
      chip.title = entry.value + "；" + (entry.hiddenCount > 0
        ? "当前画布 " + entry.ids.length + " 个，折叠子流程内另含 " + entry.hiddenCount + " 个"
        : "节点颜色与标签对应，同时匹配多个已选取值的节点使用分段底色");
      chip.textContent = entry.value;
      var count = document.createElement("span");
      count.className = "count";
      count.textContent = countLabel;
      chip.appendChild(count);
      chip.addEventListener("click", function () { toggleValue(entry.value); });
      ui.chips.appendChild(chip);
    });
  }

  function toggleValue(value) {
    var i = state.selected.indexOf(value);
    if (i >= 0) state.selected.splice(i, 1);
    else state.selected.push(value);
    renderChips();
    applyHighlight();
  }

  /* -------------------- 分层透视控制（展开 / 收起 / 聚焦 / 目录） -------------------- */

  function descendantExpandableIds(containerId) {
    var h = state.hierarchy;
    if (!h || !h.hasHierarchy) return [];
    var out = [];
    function rec(cid) {
      (h.childrenByContainer[cid] || []).forEach(function (subId) {
        out.push(subId);
        rec(subId);
      });
    }
    rec(containerId || h.rootId);
    return out;
  }

  function toggleExpand(nodeId) {
    var h = state.hierarchy;
    if (!state.loaded || !h || !h.nodes[nodeId]) return;
    var expanding = !state.expandedIds.has(nodeId);
    if (expanding) {
      // 如果目标在当前聚焦层内的某个折叠祖先之中，先一并展开其祖先
      var meta = h.nodes[nodeId];
      var path = meta.path || [];
      var startIdx = state.focusId ? path.indexOf(state.focusId) + 1 : 1;
      for (var i = Math.max(1, startIdx); i < path.length; i++) {
        state.expandedIds.add(path[i]);
      }
      state.expandedIds.add(nodeId);
    } else {
      state.expandedIds.delete(nodeId);
    }
    renderPerspective({
      preserveFilter: true,
      preserveLane: true,
      fitViewport: false,
      focusElementId: nodeId,
      pulseElementId: expanding ? nodeId : null
    });
  }

  function enterFocus(nodeId) {
    var h = state.hierarchy;
    if (!state.loaded || !h) return;
    if (nodeId && !h.nodes[nodeId]) return;
    state.focusId = nodeId || null;
    closeHierarchyDrawer();
    renderPerspective({
      preserveFilter: true,
      preserveLane: false,
      fitViewport: true
    });
  }

  function goUpLevel() {
    var h = state.hierarchy;
    if (!state.loaded || !h || !state.focusId) return;
    var meta = h.nodes[state.focusId];
    if (!meta || !meta.parentContainerId || meta.parentContainerId === h.rootId) {
      enterFocus(null);
    } else {
      enterFocus(meta.parentContainerId);
    }
  }

  function expandAll() {
    var h = state.hierarchy;
    if (!state.loaded || !h || !h.hasHierarchy) return;
    descendantExpandableIds(state.focusId || h.rootId).forEach(function (id) {
      state.expandedIds.add(id);
    });
    renderPerspective({ preserveFilter: true, preserveLane: true, fitViewport: true });
  }

  function collapseAll() {
    var h = state.hierarchy;
    if (!state.loaded || !h || !h.hasHierarchy) return;
    descendantExpandableIds(state.focusId || h.rootId).forEach(function (id) {
      state.expandedIds.delete(id);
    });
    renderPerspective({ preserveFilter: true, preserveLane: true, fitViewport: true });
  }

  function locateNode(nodeId) {
    var h = state.hierarchy;
    if (!state.loaded || !h) return;
    // 如果节点已在当前画布，直接定位并选中；否则展开其祖先后再定位
    if (registry.get(nodeId) && canvas.findRoot(registry.get(nodeId)) === canvas.getRootElement()) {
      focusElementOnCanvas(nodeId, true);
      var el = registry.get(nodeId);
      var node = state.byId[nodeId];
      if (node && el) {
        selectNode(nodeId);
        showCard(node, el);
      }
      if (isMobileViewport()) closeHierarchyDrawer();
      return;
    }
    var meta = h.nodes[nodeId];
    if (!meta) return;
    // 确保处于包含它的聚焦层或回到顶层
    if (state.focusId && meta.path.indexOf(state.focusId) < 0) {
      state.focusId = null;
    }
    var startIdx = state.focusId ? meta.path.indexOf(state.focusId) + 1 : 1;
    for (var i = Math.max(1, startIdx); i < meta.path.length - 1; i++) {
      state.expandedIds.add(meta.path[i]);
    }
    if (isMobileViewport()) closeHierarchyDrawer();
    renderPerspective({
      preserveFilter: true,
      preserveLane: true,
      fitViewport: false,
      focusElementId: nodeId,
      pulseElementId: nodeId
    });
  }

  function renderHierarchyBar() {
    var h = state.hierarchy;
    if (!state.loaded || !h || !h.hasHierarchy) {
      ui.hierarchyBar.hidden = true;
      return;
    }
    ui.hierarchyBar.hidden = false;
    ui.hierarchyBackBtn.hidden = !state.focusId;

    var trail = H.ancestorTrail(h, state.focusId);
    ui.hierarchyBreadcrumbs.innerHTML = "";
    trail.forEach(function (crumb, index) {
      if (index > 0) {
        var sep = document.createElement("span");
        sep.className = "crumb-sep";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = "›";
        ui.hierarchyBreadcrumbs.appendChild(sep);
      }
      var btn = document.createElement("button");
      btn.type = "button";
      var isCurrent = index === trail.length - 1;
      btn.className = "crumb-btn" + (isCurrent ? " current" : "");
      var tag = document.createElement("span");
      tag.className = "level-tag l" + Math.min(3, crumb.depth + 1);
      tag.textContent = "L" + (crumb.depth + 1);
      btn.appendChild(tag);
      var label = document.createElement("span");
      label.textContent = crumb.name;
      btn.appendChild(label);
      if (!isCurrent) {
        btn.title = "返回「" + crumb.name + "」层级";
        btn.addEventListener("click", function () { enterFocus(crumb.id); });
      }
      ui.hierarchyBreadcrumbs.appendChild(btn);
    });

    var scopeIds = descendantExpandableIds(state.focusId || h.rootId);
    var expandedCount = scopeIds.filter(function (id) { return state.expandedIds.has(id); }).length;
    ui.hierarchySummary.textContent = scopeIds.length
      ? ("已原位展开 " + expandedCount + " / " + scopeIds.length + " 个子流程 · 共 " + (h.maxDepth + 1) + " 层")
      : "当前层无更深子流程";
    ui.hierarchyExpandAllBtn.disabled = !scopeIds.length || expandedCount === scopeIds.length;
    ui.hierarchyCollapseAllBtn.disabled = expandedCount === 0;
    ui.hierarchyTreeBtn.textContent = "层级目录 (" + h.totalExpandable + ")";
  }

  function renderHierarchyDrawer() {
    var h = state.hierarchy;
    if (!ui.hierarchyTree) return;
    ui.hierarchyTree.innerHTML = "";
    if (!h || !h.hasHierarchy) return;

    // 顶层入口项
    var rootItem = document.createElement("div");
    rootItem.className = "tree-item" + (!state.focusId ? " is-focused" : "");
    var rootTop = document.createElement("div");
    rootTop.className = "tree-row-top";
    var rootTag = document.createElement("span");
    rootTag.className = "level-tag l1";
    rootTag.textContent = "L1";
    var rootBtn = document.createElement("button");
    rootBtn.type = "button";
    rootBtn.className = "tree-name-btn";
    rootBtn.textContent = h.rootName;
    rootBtn.title = "返回顶层全流程";
    rootBtn.addEventListener("click", function () { enterFocus(null); });
    rootTop.appendChild(rootTag);
    rootTop.appendChild(rootBtn);
    rootItem.appendChild(rootTop);
    ui.hierarchyTree.appendChild(rootItem);

    h.order.forEach(function (id) {
      var meta = h.nodes[id];
      var isExpanded = state.expandedIds.has(id);
      var isFocused = state.focusId === id;
      var hitCount = state.hiddenMatches[id] || 0;

      var item = document.createElement("div");
      item.className = "tree-item depth-" + Math.min(3, meta.depth + 1) + (isFocused ? " is-focused" : "");

      var top = document.createElement("div");
      top.className = "tree-row-top";
      var tag = document.createElement("span");
      tag.className = "level-tag l" + Math.min(3, meta.depth + 1);
      tag.textContent = "L" + (meta.depth + 1);
      var nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "tree-name-btn";
      nameBtn.textContent = meta.name;
      nameBtn.title = "定位到「" + meta.name + "」";
      nameBtn.addEventListener("click", function () { locateNode(id); });
      top.appendChild(tag);
      top.appendChild(nameBtn);
      if (hitCount > 0) {
        var hit = document.createElement("span");
        hit.className = "tree-hit-tag";
        hit.textContent = "命中 " + hitCount;
        top.appendChild(hit);
      }
      item.appendChild(top);

      var metaRow = document.createElement("div");
      metaRow.className = "tree-meta";
      var info = document.createElement("span");
      info.textContent = meta.directNodeCount + " 节点" +
        (meta.nestedSubProcessIds.length ? " · 含深层子流程" : "") +
        (meta.sourceKind === "callActivity" ? " · 调用" : "");
      metaRow.appendChild(info);

      var actions = document.createElement("div");
      actions.className = "tree-actions";

      var expBtn = document.createElement("button");
      expBtn.type = "button";
      expBtn.className = "tree-mini-btn" + (isExpanded ? " active" : "");
      expBtn.textContent = isExpanded ? "收起" : "展开";
      expBtn.addEventListener("click", function () {
        if (state.focusId && meta.path.indexOf(state.focusId) < 0) state.focusId = null;
        if (isMobileViewport()) closeHierarchyDrawer();
        toggleExpand(id);
      });

      var focBtn = document.createElement("button");
      focBtn.type = "button";
      focBtn.className = "tree-mini-btn" + (isFocused ? " active" : "");
      focBtn.textContent = isFocused ? "当前层" : "聚焦";
      focBtn.disabled = isFocused;
      focBtn.addEventListener("click", function () { enterFocus(id); });

      actions.appendChild(expBtn);
      actions.appendChild(focBtn);
      metaRow.appendChild(actions);
      item.appendChild(metaRow);
      ui.hierarchyTree.appendChild(item);
    });
  }

  function closeHierarchyDrawer() {
    if (!ui.hierarchyDrawer) return;
    ui.hierarchyDrawer.hidden = true;
    ui.hierarchyTreeBtn.setAttribute("aria-expanded", "false");
  }

  function toggleHierarchyDrawer() {
    if (!ui.hierarchyDrawer) return;
    var nextOpen = ui.hierarchyDrawer.hidden;
    ui.hierarchyDrawer.hidden = !nextOpen;
    ui.hierarchyTreeBtn.setAttribute("aria-expanded", String(nextOpen));
    if (nextOpen) {
      hideCard();
      renderHierarchyDrawer();
    }
  }

  function renderHierarchyOverlays() {
    try { overlays.remove({ type: "b2g-hierarchy" }); } catch (err) { /* ignore */ }
    registry.getAll().forEach(function (el) {
      canvas.removeMarker(el.id, "b2g-has-sub");
      canvas.removeMarker(el.id, "b2g-expanded-sub");
      canvas.removeMarker(el.id, "b2g-depth-1");
      canvas.removeMarker(el.id, "b2g-depth-2");
    });

    var h = state.hierarchy;
    if (!state.loaded || !h || !h.hasHierarchy) return;
    var activeRoot = canvas.getRootElement();

    h.order.forEach(function (id) {
      var el = registry.get(id);
      if (!el || canvas.findRoot(el) !== activeRoot) return;
      var meta = h.nodes[id];
      var isExpanded = state.expandedIds.has(id);

      var wrapper = document.createElement("div");
      wrapper.className = "b2g-overlay-pill";
      ["mousedown", "pointerdown", "dblclick"].forEach(function (evtName) {
        wrapper.addEventListener(evtName, function (e) { e.stopPropagation(); });
      });

      if (!isExpanded) {
        wrapper.classList.add("centered");
        canvas.addMarker(id, "b2g-has-sub");
        var expandBtn = document.createElement("button");
        expandBtn.type = "button";
        expandBtn.className = "b2g-overlay-btn b2g-expand-btn";
        expandBtn.dataset.nodeId = id;
        expandBtn.textContent = "⊕ " + meta.directNodeCount + "步" +
          (meta.nestedSubProcessIds.length ? "·多层" : "");
        expandBtn.title = "原位展开「" + meta.name + "」子流程（也可双击节点）";
        expandBtn.setAttribute("aria-label", "原位展开" + meta.name);
        expandBtn.addEventListener("click", function (e) {
          e.stopPropagation();
          toggleExpand(id);
        });
        wrapper.appendChild(expandBtn);

        var hiddenHits = state.hiddenMatches[id] || 0;
        if (hiddenHits > 0) {
          var hitBadge = document.createElement("span");
          hitBadge.className = "b2g-overlay-hit";
          hitBadge.textContent = "命中 " + hiddenHits;
          hitBadge.title = "折叠子流程内部有 " + hiddenHits + " 个节点匹配当前筛选";
          wrapper.appendChild(hitBadge);
        }

        var overlayScale = isMobileViewport() ? { min: 0.58, max: 1.08 } : { min: 0.78, max: 1.15 };
        overlays.add(id, "b2g-hierarchy", {
          position: { top: -5, left: Math.round((el.width || 148) / 2) },
          scale: overlayScale,
          html: wrapper
        });
      } else {
        wrapper.classList.add("align-right");
        canvas.addMarker(id, "b2g-expanded-sub");
        canvas.addMarker(id, meta.depth >= 2 ? "b2g-depth-2" : "b2g-depth-1");

        var focusBtn = document.createElement("button");
        focusBtn.type = "button";
        focusBtn.className = "b2g-overlay-btn b2g-focus-btn";
        focusBtn.textContent = "↗ 聚焦";
        focusBtn.title = "单独聚焦浏览「" + meta.name + "」层级";
        focusBtn.addEventListener("click", function (e) {
          e.stopPropagation();
          enterFocus(id);
        });

        var collapseBtn = document.createElement("button");
        collapseBtn.type = "button";
        collapseBtn.className = "b2g-overlay-btn";
        collapseBtn.textContent = "− 收起";
        collapseBtn.title = "收起「" + meta.name + "」子流程";
        collapseBtn.addEventListener("click", function (e) {
          e.stopPropagation();
          toggleExpand(id);
        });

        wrapper.appendChild(focusBtn);
        wrapper.appendChild(collapseBtn);

        overlays.add(id, "b2g-hierarchy", {
          position: { top: 8, right: 10 },
          scale: isMobileViewport() ? { min: 0.62, max: 1.08 } : { min: 0.78, max: 1.15 },
          html: wrapper
        });
      }
    });
  }

  ui.hierarchyBackBtn.addEventListener("click", goUpLevel);
  ui.hierarchyTreeBtn.addEventListener("click", toggleHierarchyDrawer);
  ui.hierarchyDrawerClose.addEventListener("click", closeHierarchyDrawer);
  ui.hierarchyExpandAllBtn.addEventListener("click", expandAll);
  ui.hierarchyCollapseAllBtn.addEventListener("click", collapseAll);

  /* -------------------- 泳道视图 -------------------- */

  function moveLane(value, direction) {
    var index = activeLanes.findIndex(function (lane) { return lane.value === value; });
    var target = index + direction;
    if (!state.loaded || !activeLaneAttr || index < 0 || target < 0 || target >= activeLanes.length) return;
    var order = activeLanes.map(function (lane) { return lane.value; });
    order[index] = order[target]; order[target] = value;
    laneOrders.set(activeLaneAttr, order);
    applyLaneView();
    var lane = activeLanes.find(function (entry) { return entry.value === value; });
    if (!lane) return;
    var vb = canvas.viewbox(), padding = 8 / vb.scale;
    var right = lane.x + lane.width - 4 / vb.scale, left = right - 46 / vb.scale;
    var x = vb.x;
    if (right > vb.x + vb.width - padding) x = right - vb.width + padding;
    else if (left < vb.x + padding) x = left - padding;
    if (x !== vb.x) canvas.scroll({ dx: (vb.x - x) * vb.scale, dy: 0 });
    laneView.syncHeader();
    var group = Array.from(ui.laneHeader.querySelectorAll(".b2g-frozen-lane")).find(function (element) {
      return element.getAttribute("data-lane-value") === value;
    });
    var button = group && group.querySelector('.b2g-lane-move[data-direction="' + direction + '"]');
    if (button && button.getAttribute("aria-disabled") !== "true") button.focus({ preventScroll: true });
  }

  function applyLaneView() {
    if (!state.loaded) return;
    hideCard();
    clearEdgeSelection();
    clearNodeSelection();
    closePrint();
    clearHighlightStyles();
    ++exportSeq;
    exporting = false;
    ui.exportStatus.hidden = true;
    var attr = ui.laneAttr.value, previous = activeLaneAttr;
    var vb = canvas.viewbox();
    try {
      if (attr) {
        var result = laneView.apply(state.nodes, attr, laneOrders.get(attr), colorAt);
        laneOrders.set(attr, result.lanes.map(function (lane) { return lane.value; }));
        activeLanes = result.lanes;
        activeLaneAttr = attr;
        ui.stage.classList.add("has-lanes");
        canvas.resized();
        if (attr !== previous) canvas.viewbox({ x: result.bounds.x,
          y: result.bounds.y + 28, width: ui.canvas.clientWidth / vb.scale, height: ui.canvas.clientHeight / vb.scale });
        laneView.syncHeader();
      } else {
        laneView.restore();
        activeLaneAttr = "";
        activeLanes = [];
        ui.stage.classList.remove("has-lanes");
        canvas.resized();
        fitDiagramCleanly();
      }
    } catch (err) {
      laneView.restore();
      activeLaneAttr = "";
      ui.laneAttr.value = "";
      activeLanes = [];
      ui.stage.classList.remove("has-lanes");
      canvas.resized();
      showExportStatus("无法生成泳道视图：" + (err && err.message ? err.message : err), true);
    }
    applyHighlight();
    renderHierarchyOverlays();
    scrollRange = null;
    canvas.resized();
    scheduleScrollbars();
    setControlsEnabled(state.loaded);
  }

  ui.laneAttr.addEventListener("change", applyLaneView);
  ui.laneReset.addEventListener("click", function () {
    ui.laneAttr.value = "";
    applyLaneView();
  });

  // 原生钻取复用同一份 XML；重新导入时由 onViewImported 负责同步。
  viewer.on("root.set", function () {
    if (H || !state.loaded) return;
    var token = loadSeq;
    window.requestAnimationFrame(function () {
      if (token !== loadSeq || !state.loaded || renderedRoot === canvas.getRootElement()) return;
      var opts = { prevAttr: state.attr, prevSelected: state.selected, prevLaneAttr: activeLaneAttr };
      if (activeLaneAttr) laneView.restore();
      clearCanvasDecorations();
      syncPlaneState(state.allNodes, opts);
    });
  });

  /* -------------------- 高亮渲染与折叠节点透视命中 -------------------- */

  function baseOf(el) {
    return el.type === "label" && el.labelTarget ? el.labelTarget : el;
  }

  function clearHighlightStyles() {
    highlightedVisuals.forEach(function (item) {
      item.properties.forEach(function (property) {
        if (property.value) item.shape.style.setProperty(property.name, property.value, property.priority);
        else item.shape.style.removeProperty(property.name);
      });
    });
    highlightedVisuals = [];
    highlightGradients.forEach(function (gradient) { gradient.remove(); });
    highlightGradients = [];
  }

  function sharedFill(entries) {
    var svg = canvas.getActiveLayer().ownerSVGElement;
    var defs = svg.querySelector(":scope > defs");
    if (!defs) {
      defs = document.createElementNS(SVG_NS, "defs");
      svg.insertBefore(defs, svg.firstChild);
    }
    var gradient = document.createElementNS(SVG_NS, "linearGradient");
    var id = "b2g-highlight-" + loadSeq + "-" + highlightGradients.length;
    gradient.setAttribute("id", id);
    gradient.setAttribute("x1", "0%");
    gradient.setAttribute("y1", "0%");
    gradient.setAttribute("x2", "100%");
    gradient.setAttribute("y2", "0%");
    entries.forEach(function (entry, index) {
      [index / entries.length, (index + 1) / entries.length].forEach(function (offset) {
        var stop = document.createElementNS(SVG_NS, "stop");
        stop.setAttribute("offset", offset * 100 + "%");
        stop.setAttribute("stop-color", entry.color.fill);
        gradient.appendChild(stop);
      });
    });
    defs.appendChild(gradient);
    highlightGradients.push(gradient);
    return "url(#" + id + ")";
  }

  function colorShape(el, entries, fills) {
    var graphics = registry.getGraphics(el);
    var visual = graphics && graphics.querySelector(".djs-visual");
    var shape = visual && visual.firstElementChild;
    if (!shape) return;
    highlightedVisuals.push({ shape: shape, properties: ["stroke", "fill", "stroke-width"].map(function (name) {
      return { name: name, value: shape.style.getPropertyValue(name), priority: shape.style.getPropertyPriority(name) };
    }) });
    var key = entries.map(function (entry) { return state.entries.indexOf(entry); }).join(",");
    if (!fills.has(key)) fills.set(key, entries.length > 1 ? sharedFill(entries) : entries[0].color.fill);
    // 内联样式会随 saveSVG 一起导出；important 保留 bpmn-js 图形原本的描边覆盖规则。
    shape.style.setProperty("stroke", entries[0].color.stroke, "important");
    shape.style.setProperty("stroke-width", "3px", "important");
    shape.style.setProperty("fill", fills.get(key), "important");
  }

  function applyHighlight() {
    clearHighlightStyles();
    registry.getAll().forEach(function (el) {
      canvas.removeMarker(el.id, "b2g-hl");
      canvas.removeMarker(el.id, "b2g-dim");
    });

    var visibleSet = new Set(state.nodes.map(function (n) { return n.id; }));
    state.hiddenMatches = H && state.hierarchy && state.selected.length
      ? H.countHiddenMatches(state.hierarchy, state.allNodesById, state.attr, state.selected, visibleSet, P)
      : {};

    if (!state.selected.length) {
      renderHierarchyOverlays();
      renderHierarchyDrawer();
      return;
    }

    // 按标签的固定顺序分配颜色，避免点击顺序改变节点颜色。
    var matched = new Map(), fills = new Map();
    state.entries.forEach(function (entry) {
      if (state.selected.indexOf(entry.value) < 0) return;
      entry.ids.forEach(function (id) {
        if (!matched.has(id)) matched.set(id, []);
        matched.get(id).push(entry);
      });
    });

    // 已经展开的父容器如果内部包含命中节点，保持外框清晰可见（不淡化）
    var keepContainers = new Set();
    if (state.hierarchy && state.hierarchy.hasHierarchy) {
      state.hierarchy.order.forEach(function (subId) {
        if (state.hiddenMatches[subId] > 0) keepContainers.add(subId);
        if (state.expandedIds.has(subId)) {
          var desc = state.hierarchy.descendantIdsByNode[subId] || [];
          if (desc.some(function (did) { return matched.has(did); })) keepContainers.add(subId);
        }
      });
    }

    registry.getAll().forEach(function (el) {
      if (!el.parent) return;
      var base = baseOf(el);
      if (base.waypoints) {
        var keep = base.source && base.target && matched.has(base.source.id) && matched.has(base.target.id);
        if (!keep) canvas.addMarker(el.id, "b2g-dim");
        return;
      }
      if (matched.has(base.id)) {
        if (el === base) {
          canvas.addMarker(el.id, "b2g-hl");
          // 展开后的子流程容器不涂满实心底色，以免遮挡内部高亮节点
          if (!state.expandedIds.has(base.id)) {
            colorShape(el, matched.get(base.id), fills);
          }
        }
      } else if (!keepContainers.has(base.id)) {
        canvas.addMarker(el.id, "b2g-dim");
      }
    });

    renderHierarchyOverlays();
    renderHierarchyDrawer();
  }

  /* -------------------- 选中态与详情卡 / 移动端底部抽屉 -------------------- */

  function hideCard() {
    ui.card.hidden = true;
  }

  function clearNodeSelection() {
    if (selectedNodeId && registry.get(selectedNodeId)) {
      canvas.removeMarker(selectedNodeId, "b2g-node-selected");
    }
    selectedNodeId = null;
  }

  function selectNode(id) {
    clearNodeSelection();
    selectedNodeId = id;
    if (id && registry.get(id)) canvas.addMarker(id, "b2g-node-selected");
  }

  function clearEdgeSelection() {
    selectedEdgeIds.forEach(function (id) {
      if (registry.get(id)) canvas.removeMarker(id, "b2g-edge-selected");
    });
    selectedEdgeIds = [];
  }

  function selectEdge(edge) {
    clearEdgeSelection();
    selectedEdgeIds = [edge.id].concat((edge.labels || []).map(function (label) { return label.id; }));
    selectedEdgeIds.forEach(function (id) { canvas.addMarker(id, "b2g-edge-selected"); });
  }

  function fieldCopyButton(value, target, key, status) {
    var text = value == null ? "" : String(value);
    var button = document.createElement("button");
    button.type = "button";
    button.className = "btn field-copy";
    button.textContent = "复制";
    button.title = text ? "复制「" + key + "」的完整文本" : "该字段为空";
    button.setAttribute("aria-label", "复制" + key);
    button.disabled = !text;
    button.addEventListener("click", function () {
      button.disabled = true;
      status.hidden = false;
      status.textContent = "正在复制「" + key + "」…";
      copyCardText(text, target).then(function () {
        if (!ui.card.hidden && ui.card.contains(status)) status.textContent = "已复制「" + key + "」。";
      }).catch(function () {
        if (!ui.card.hidden && ui.card.contains(status)) {
          selectCardText(target);
          status.textContent = "请按 Ctrl+C（Mac：⌘C）复制选中的字段文本。";
        }
      }).then(function () { button.disabled = false; });
    });
    return button;
  }

  function addRow(dl, key, value, status) {
    var dt = document.createElement("dt");
    dt.textContent = key;
    var dd = document.createElement("dd");
    var text = document.createElement("span");
    text.className = "field-value";
    text.tabIndex = -1;
    text.textContent = value;
    dd.appendChild(text);
    dd.appendChild(fieldCopyButton(value, text, key, status));
    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  function buildSubProcessPanel(meta) {
    var panel = document.createElement("section");
    panel.className = "card-sub-panel";
    panel.setAttribute("aria-label", "子流程分层透视");

    var isExpanded = state.expandedIds.has(meta.id);
    var hiddenHits = state.hiddenMatches[meta.id] || 0;

    var metaRow = document.createElement("div");
    metaRow.className = "card-sub-meta";

    var lvl = document.createElement("span");
    lvl.className = "level-tag l" + Math.min(3, meta.depth + 1);
    lvl.textContent = "L" + (meta.depth + 1);
    metaRow.appendChild(lvl);

    var badge = document.createElement("span");
    badge.className = "card-sub-badge";
    badge.textContent = (meta.sourceKind === "callActivity" ? "调用子流程" : "嵌套子流程") +
      " · " + meta.directNodeCount + " 个节点";
    metaRow.appendChild(badge);

    if (meta.nestedSubProcessIds.length) {
      var nestedBadge = document.createElement("span");
      nestedBadge.className = "card-sub-badge";
      nestedBadge.textContent = "含深层子流程";
      metaRow.appendChild(nestedBadge);
    }

    if (hiddenHits > 0) {
      var hitPill = document.createElement("span");
      hitPill.className = "card-sub-hit";
      hitPill.textContent = "内部命中筛选 " + hiddenHits;
      metaRow.appendChild(hitPill);
    }
    panel.appendChild(metaRow);

    var actions = document.createElement("div");
    actions.className = "card-sub-actions";

    var expandBtn = document.createElement("button");
    expandBtn.type = "button";
    expandBtn.className = "btn primary";
    expandBtn.textContent = isExpanded ? "⊟ 收起子流程" : "⊞ 原位展开子流程";
    expandBtn.addEventListener("click", function () { toggleExpand(meta.id); });

    var focusBtn = document.createElement("button");
    focusBtn.type = "button";
    focusBtn.className = "btn accent";
    focusBtn.textContent = "↗ 聚焦浏览此层";
    focusBtn.addEventListener("click", function () { enterFocus(meta.id); });

    actions.appendChild(expandBtn);
    actions.appendChild(focusBtn);
    panel.appendChild(actions);

    if (meta.innerPreview && meta.innerPreview.length) {
      var preview = document.createElement("div");
      preview.className = "card-sub-preview";
      meta.innerPreview.forEach(function (step) {
        var item = document.createElement(step.hasSubProcess ? "button" : "span");
        if (step.hasSubProcess) item.type = "button";
        item.className = "preview-step" + (step.hasSubProcess ? " nested" : "");
        item.textContent = (step.hasSubProcess ? "⊕ " : "") + step.name;
        if (step.hasSubProcess) {
          item.title = "点击展开下一级子流程「" + step.name + "」";
          item.addEventListener("click", function () {
            state.expandedIds.add(meta.id);
            state.expandedIds.add(step.id);
            renderPerspective({
              preserveFilter: true,
              preserveLane: true,
              fitViewport: false,
              focusElementId: step.id,
              pulseElementId: step.id
            });
          });
        }
        preview.appendChild(item);
      });
      panel.appendChild(preview);
    }

    return panel;
  }

  function showCard(node, shape) {
    ui.card.innerHTML = "";
    ui.card.classList.remove("connection-card");
    lastCardOpenTime = Date.now();

    var handle = document.createElement("div");
    handle.className = "card-sheet-handle";
    handle.setAttribute("aria-hidden", "true");
    ui.card.appendChild(handle);

    var status = document.createElement("p");
    status.className = "copy-status";
    status.setAttribute("role", "status");
    status.hidden = true;

    var heading = document.createElement("div");
    heading.className = "card-heading";
    var title = document.createElement("h3");
    title.textContent = node.name || "（无名称）";
    title.tabIndex = -1;
    heading.appendChild(title);

    var headActions = document.createElement("div");
    headActions.className = "card-heading-actions";
    headActions.appendChild(fieldCopyButton(node.name, title, "节点名称", status));
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "icon-close-btn";
    closeBtn.textContent = "✕";
    closeBtn.setAttribute("aria-label", "关闭详情卡");
    closeBtn.addEventListener("click", function () { hideCard(); clearNodeSelection(); });
    headActions.appendChild(closeBtn);
    heading.appendChild(headActions);
    ui.card.appendChild(heading);

    var subMeta = state.hierarchy && state.hierarchy.nodes[node.id];
    if (subMeta) {
      ui.card.appendChild(buildSubProcessPanel(subMeta));
    }

    var dl = document.createElement("dl");
    addRow(dl, P.TYPE_ATTR, P.typeLabel(node.type), status);
    addRow(dl, "ID", node.id, status);
    var matches = state.entries.filter(function (entry) {
      return state.selected.indexOf(entry.value) >= 0 && entry.ids.indexOf(node.id) >= 0;
    });
    if (matches.length) addRow(dl, "当前匹配", matches.map(function (entry) { return entry.value; }).join("、"), status);
    Object.keys(node.props).forEach(function (k) { addRow(dl, k, node.props[k].join("、"), status); });
    ui.card.appendChild(dl);
    ui.card.appendChild(status);
    positionCard(shape);
  }

  function positionCard(shape) {
    ui.card.hidden = false;
    if (isMobileViewport()) {
      ui.card.style.left = "";
      ui.card.style.top = "";
      return;
    }

    var vb = canvas.viewbox();
    var width = ui.card.offsetWidth, height = ui.card.offsetHeight;
    var stageW = ui.canvas.clientWidth, stageH = ui.canvas.clientHeight;
    var left = (shape.x + shape.width - vb.x) * vb.scale + 12;
    if (left + width > stageW - 8) left = (shape.x - vb.x) * vb.scale - width - 12;
    var stageTop = ui.canvas.offsetTop;
    var top = (shape.y - vb.y) * vb.scale + stageTop;
    ui.card.style.left = Math.max(8, Math.min(left, stageW - width - 8)) + "px";
    ui.card.style.top = Math.max(stageTop + 8, Math.min(top, stageTop + stageH - height - 8)) + "px";
  }

  function selectCardText(target) {
    target.focus({ preventScroll: true });
    if (typeof target.select === "function") {
      target.select();
    } else {
      var range = document.createRange();
      range.selectNodeContents(target);
      var selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }

  function copyCardText(text, target) {
    function fallback() {
      if (ui.card.hidden || !ui.card.contains(target)) throw new Error("详情已关闭。");
      selectCardText(target);
      if (!document.execCommand("copy")) throw new Error("请按 Ctrl+C（Mac：⌘C）复制选中的文本。");
    }
    return Promise.resolve().then(function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text);
      }
      throw new Error("浏览器未提供剪贴板接口。");
    }).catch(fallback);
  }

  function showConnectionCard(connection, clicked) {
    var name = connection.businessObject && connection.businessObject.name;
    if (typeof name !== "string" || !name.trim()) { hideCard(); return; }
    ui.card.innerHTML = "";
    ui.card.classList.add("connection-card");
    lastCardOpenTime = Date.now();

    var handle = document.createElement("div");
    handle.className = "card-sheet-handle";
    handle.setAttribute("aria-hidden", "true");
    ui.card.appendChild(handle);

    var title = document.createElement("h3");
    title.textContent = "连线文字";
    ui.card.appendChild(title);
    var field = document.createElement("textarea");
    field.className = "connection-text";
    field.readOnly = true;
    field.setAttribute("aria-label", "连线完整文本");
    field.rows = Math.min(8, Math.max(3, name.split(/\r\n|\r|\n/).length));
    field.value = name;
    ui.card.appendChild(field);
    var actions = document.createElement("div");
    actions.className = "card-actions";
    var copy = document.createElement("button");
    copy.type = "button";
    copy.className = "btn primary";
    copy.textContent = "复制文本";
    var close = document.createElement("button");
    close.type = "button";
    close.className = "btn";
    close.textContent = "关闭";
    close.addEventListener("click", function () { hideCard(); clearEdgeSelection(); });
    actions.appendChild(copy);
    actions.appendChild(close);
    ui.card.appendChild(actions);
    var status = document.createElement("p");
    status.className = "copy-status";
    status.setAttribute("role", "status");
    status.textContent = "文本已选中，可按 Ctrl+C（Mac：⌘C）复制，也可选取部分文字。";
    ui.card.appendChild(status);
    copy.addEventListener("click", function () {
      copy.disabled = true;
      status.textContent = "正在复制…";
      copyCardText(field.value, field).then(function () {
        if (!ui.card.hidden && ui.card.contains(status)) status.textContent = "已复制连线文本。";
      }).catch(function () {
        if (!ui.card.hidden && ui.card.contains(status)) {
          selectCardText(field);
          status.textContent = "请按 Ctrl+C（Mac：⌘C）复制选中的文本。";
        }
      }).then(function () { copy.disabled = false; });
    });
    var anchor = clicked.type === "label" ? clicked : connection.label || (connection.labels && connection.labels[0]);
    if (!anchor) {
      var points = connection.waypoints;
      var point = points[Math.floor(points.length / 2)] || { x: 0, y: 0 };
      anchor = { x: point.x, y: point.y, width: 0, height: 0 };
    }
    positionCard(anchor);
    if (!isMobileViewport()) selectCardText(field);
  }

  viewer.on("element.click", function (event) {
    var el = baseOf(event.element);
    if (el.waypoints) {
      clearNodeSelection();
      selectEdge(el);
      showConnectionCard(el, event.element);
      return;
    }
    clearEdgeSelection();
    var node = state.byId[el.id];
    if (node) {
      selectNode(el.id);
      showCard(node, el);
    } else {
      clearNodeSelection();
      hideCard();
    }
  });

  // 双击含子流程的节点可直接原位展开或收起
  viewer.on("element.dblclick", function (event) {
    var el = baseOf(event.element);
    if (el && state.hierarchy && state.hierarchy.nodes[el.id]) {
      toggleExpand(el.id);
    }
  });

  viewer.on("canvas.viewbox.changing", function () {
    if (!isMobileViewport() && Date.now() - lastCardOpenTime > 260) hideCard();
  });

  /* -------------------- 原生移动端触摸平移 + 双指缩放 + 悬浮缩放按钮 -------------------- */

  function setupTouchNavigation() {
    var drag = null;
    var pinch = null;
    var lastTap = { time: 0, x: 0, y: 0, id: "" };

    function isInteractiveTarget(target) {
      return Boolean(target && target.closest &&
        target.closest(".b2g-overlay-pill, .bjs-powered-by, button, a, input, select"));
    }

    function elementIdFromTarget(target) {
      var g = target && target.closest && target.closest("[data-element-id]");
      return g ? g.getAttribute("data-element-id") : "";
    }

    function dist(t1, t2) {
      return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
    }

    function midpoint(t1, t2) {
      return { x: (t1.clientX + t2.clientX) / 2, y: (t1.clientY + t2.clientY) / 2 };
    }

    ui.canvas.addEventListener("touchstart", function (e) {
      if (!state.loaded || isInteractiveTarget(e.target)) return;
      if (e.touches.length === 1) {
        var t = e.touches[0];
        pinch = null;
        drag = {
          startX: t.clientX, startY: t.clientY,
          lastX: t.clientX, lastY: t.clientY,
          moved: false,
          elementId: elementIdFromTarget(e.target)
        };
      } else if (e.touches.length === 2) {
        drag = null;
        var mid = midpoint(e.touches[0], e.touches[1]);
        var vb = canvas.viewbox();
        pinch = {
          startDist: Math.max(10, dist(e.touches[0], e.touches[1])),
          startScale: vb.scale || 1,
          lastMid: mid
        };
      }
    }, { passive: false });

    ui.canvas.addEventListener("touchmove", function (e) {
      if (!state.loaded) return;
      if (e.touches.length === 1 && drag) {
        var t = e.touches[0];
        var total = Math.hypot(t.clientX - drag.startX, t.clientY - drag.startY);
        if (total > 6) drag.moved = true;
        if (drag.moved) {
          e.preventDefault();
          var dx = t.clientX - drag.lastX;
          var dy = t.clientY - drag.lastY;
          drag.lastX = t.clientX;
          drag.lastY = t.clientY;
          canvas.scroll({ dx: dx, dy: dy });
        }
      } else if (e.touches.length === 2 && pinch) {
        e.preventDefault();
        var d = Math.max(10, dist(e.touches[0], e.touches[1]));
        var mid = midpoint(e.touches[0], e.touches[1]);
        var rect = ui.canvas.getBoundingClientRect();
        var panDx = mid.x - pinch.lastMid.x;
        var panDy = mid.y - pinch.lastMid.y;
        pinch.lastMid = mid;
        if (panDx || panDy) canvas.scroll({ dx: panDx, dy: panDy });
        var nextScale = Math.max(0.18, Math.min(3.5, pinch.startScale * (d / pinch.startDist)));
        canvas.zoom(nextScale, { x: mid.x - rect.left, y: mid.y - rect.top });
      }
    }, { passive: false });

    ui.canvas.addEventListener("touchend", function (e) {
      if (drag && !drag.moved && e.touches.length === 0) {
        var now = Date.now();
        var id = drag.elementId;
        if (id && state.hierarchy && state.hierarchy.nodes[id] &&
            lastTap.id === id && now - lastTap.time < 320 &&
            Math.hypot(drag.startX - lastTap.x, drag.startY - lastTap.y) < 28) {
          lastTap = { time: 0, x: 0, y: 0, id: "" };
          toggleExpand(id);
        } else {
          lastTap = { time: now, x: drag.startX, y: drag.startY, id: id };
        }
      }
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0) drag = null;
    }, { passive: true });
  }
  setupTouchNavigation();

  function stepZoom(factor) {
    if (!state.loaded) return;
    var vb = canvas.viewbox();
    var next = Math.max(0.18, Math.min(3.5, (vb.scale || 1) * factor));
    canvas.zoom(next, "auto");
  }

  ui.zoomInBtn.addEventListener("click", function () { stepZoom(1.25); });
  ui.zoomOutBtn.addEventListener("click", function () { stepZoom(0.8); });
  ui.zoomFitBtn.addEventListener("click", fitDiagramCleanly);

  /* -------------------- 滚动条同步 -------------------- */

  function scheduleScrollbars() {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(function () {
      scrollFrame = 0;
      syncScrollbars();
    });
  }

  function syncScrollbars() {
    if (!state.loaded || isMobileViewport()) {
      scrollRange = null;
      ui.scrollXSize.style.width = "1px";
      ui.scrollYSize.style.height = "1px";
      ui.scrollX.scrollLeft = syncedScrollX = 0;
      ui.scrollY.scrollTop = syncedScrollY = 0;
      return;
    }
    var vb = canvas.viewbox();
    if (!vb.outer.width || !vb.outer.height || !vb.scale) return;
    var padding = 24 / vb.scale;
    var left = Math.min(vb.inner.x - padding, vb.x);
    var top = Math.min(vb.inner.y - padding, vb.y);
    var right = Math.max(vb.inner.x + vb.inner.width + padding, vb.x + vb.width);
    var bottom = Math.max(vb.inner.y + vb.inner.height + padding, vb.y + vb.height);
    if (scrollRange && scrollRange.scale === vb.scale) {
      left = Math.min(left, scrollRange.x);
      top = Math.min(top, scrollRange.y);
      right = Math.max(right, scrollRange.right);
      bottom = Math.max(bottom, scrollRange.bottom);
    }
    scrollRange = { x: left, y: top, right: right, bottom: bottom, scale: vb.scale };
    ui.scrollXSize.style.width = Math.ceil((right - left) * vb.scale) + "px";
    ui.scrollYSize.style.height = Math.ceil((bottom - top) * vb.scale) + "px";
    ui.scrollX.scrollLeft = (vb.x - left) * vb.scale;
    ui.scrollY.scrollTop = (vb.y - top) * vb.scale;
    syncedScrollX = ui.scrollX.scrollLeft;
    syncedScrollY = ui.scrollY.scrollTop;
  }

  ui.scrollX.addEventListener("scroll", function () {
    if (!scrollRange || Math.abs(ui.scrollX.scrollLeft - syncedScrollX) < 0.5) return;
    syncedScrollX = ui.scrollX.scrollLeft;
    var vb = canvas.viewbox();
    var x = scrollRange.x + syncedScrollX / scrollRange.scale;
    canvas.scroll({ dx: (vb.x - x) * vb.scale, dy: 0 });
    scheduleScrollbars();
  });
  ui.scrollY.addEventListener("scroll", function () {
    if (!scrollRange || Math.abs(ui.scrollY.scrollTop - syncedScrollY) < 0.5) return;
    syncedScrollY = ui.scrollY.scrollTop;
    var vb = canvas.viewbox();
    var y = scrollRange.y + syncedScrollY / scrollRange.scale;
    canvas.scroll({ dx: 0, dy: (vb.y - y) * vb.scale });
    scheduleScrollbars();
  });
  viewer.on(["canvas.viewbox.changing", "canvas.viewbox.changed", "canvas.resized"], scheduleScrollbars);
  function resizeCanvas() {
    scrollRange = null;
    canvas.resized();
    scheduleScrollbars();
  }
  if (window.ResizeObserver) new ResizeObserver(resizeCanvas).observe(ui.canvas);
  else window.addEventListener("resize", resizeCanvas);

  /* -------------------- 文件打开、筛选与导出 -------------------- */

  function readFile(file) {
    var reader = new FileReader();
    reader.onload = function () { openText(file.name, String(reader.result)); };
    reader.onerror = function () { showMessage("无法读取「" + file.name + "」。", true); };
    reader.readAsText(file, "utf-8");
  }

  ui.fileInput.addEventListener("change", function () {
    if (ui.fileInput.files.length) readFile(ui.fileInput.files[0]);
    ui.fileInput.value = "";
  });
  ui.attrSelect.addEventListener("change", function () {
    setAttr(ui.attrSelect.value);
    setChipsOpen(true);
  });
  if (ui.chipsToggle) {
    ui.chipsToggle.addEventListener("click", function () {
      setChipsOpen(document.body.classList.contains("chips-collapsed"));
    });
  }
  ui.clearBtn.addEventListener("click", function () {
    state.selected = [];
    renderChips();
    applyHighlight();
  });
  ui.fitBtn.addEventListener("click", fitDiagramCleanly);

  function showExportStatus(text, isError) {
    ui.exportStatus.textContent = text;
    ui.exportStatus.classList.toggle("error", !!isError);
    ui.exportStatus.hidden = false;
  }

  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    try { link.click(); }
    finally {
      link.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    }
  }

  function exportDiagram(format) {
    if (!state.loaded || exporting) return;
    var token = ++exportSeq;
    var name = ui.fileName.textContent.replace(/\.(bpmn|xml)$/i, "")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/g, "") || "BPMN";
    exporting = true;
    setControlsEnabled(state.loaded);
    showExportStatus("正在生成完整流程图的 " + format.toUpperCase() + "…");
    Promise.resolve().then(function () {
      if (token !== exportSeq) return;
      return viewer.saveSVG();
    }).then(function (result) {
      if (token !== exportSeq || !result) return;
      var image = window.B2GPrint.prepareSVG(result.svg);
      if (format === "png") return window.B2GPrint.toPNG(image);
      return { blob: new Blob([image.svg], { type: "image/svg+xml;charset=utf-8" }) };
    }).then(function (result) {
      if (token !== exportSeq || !result) return;
      downloadBlob(result.blob, name + "." + format);
      showExportStatus(format === "png" ?
        "已生成 PNG（" + result.width + " × " + result.height + " 像素），已开始下载。" :
        "已生成 SVG 并开始下载，可无损放大查看完整流程图。");
    }).catch(function (err) {
      if (token === exportSeq) showExportStatus("导出失败：" + (err && err.message ? err.message : err), true);
    }).then(function () {
      if (token !== exportSeq) return;
      exporting = false;
      setControlsEnabled(state.loaded);
    });
  }

  if (ui.autoLayoutBtn) ui.autoLayoutBtn.addEventListener("click", function () { runAutoLayout(); });
  if (ui.exportBpmnBtn) ui.exportBpmnBtn.addEventListener("click", exportBpmnFile);
  ui.exportSvgBtn.addEventListener("click", function () { exportDiagram("svg"); });
  ui.exportPngBtn.addEventListener("click", function () { exportDiagram("png"); });

  function closePrint() {
    ++printSeq;
    printImage = null;
    ui.printConfirm.disabled = true;
    ui.printPreview.removeAttribute("srcdoc");
    if (ui.printDialog.open) ui.printDialog.close();
  }

  function printError(err) {
    ui.printConfirm.disabled = true;
    ui.printStatus.textContent = "无法准备打印：" + (err && err.message ? err.message : err);
  }

  function updatePrintPreview() {
    if (!printImage || !ui.printDialog.open) return;
    ui.printConfirm.disabled = true;
    ui.printStatus.textContent = "正在准备预览…";
    try {
      var result = window.B2GPrint.buildDocument(printImage, printName, {
        paper: ui.printPaper.value, orientation: ui.printOrientation.value
      });
      ui.printPreview.onload = function () {
        if (!ui.printDialog.open || !printImage) return;
        var image = ui.printPreview.contentDocument.getElementById("diagram");
        if (!image || !image.complete || !image.naturalWidth) {
          printError(new Error("预览图像加载失败，请关闭后重试。"));
          return;
        }
        ui.printStatus.textContent = result.layout.paper + " · " +
          (result.layout.orientation === "landscape" ? "横向" : "纵向") + " · 完整流程图 / 1 页";
        ui.printConfirm.disabled = false;
      };
      ui.printPreview.srcdoc = result.html;
    } catch (err) { printError(err); }
  }

  ui.printBtn.addEventListener("click", function () {
    if (!state.loaded) return;
    var token = ++printSeq;
    printImage = null;
    printName = ui.fileName.textContent;
    ui.printStatus.textContent = "正在生成完整流程图…";
    ui.printConfirm.disabled = true;
    ui.printDialog.showModal();
    viewer.saveSVG().then(function (result) {
      if (token !== printSeq || !ui.printDialog.open) return;
      printImage = window.B2GPrint.prepareSVG(result.svg);
      updatePrintPreview();
    }).catch(function (err) {
      if (token === printSeq && ui.printDialog.open) printError(err);
    });
  });
  ui.printClose.addEventListener("click", closePrint);
  ui.printDialog.addEventListener("cancel", function (e) { e.preventDefault(); closePrint(); });
  ui.printPaper.addEventListener("change", updatePrintPreview);
  ui.printOrientation.addEventListener("change", updatePrintPreview);
  ui.printConfirm.addEventListener("click", function () {
    if (ui.printConfirm.disabled) return;
    try {
      ui.printPreview.contentWindow.focus();
      ui.printPreview.contentWindow.print();
    } catch (err) { printError(err); }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      hideCard();
      clearEdgeSelection();
      clearNodeSelection();
      closeHierarchyDrawer();
    }
  });

  var dragDepth = 0;
  document.addEventListener("dragenter", function (e) {
    e.preventDefault();
    dragDepth++;
    ui.dropHint.hidden = false;
  });
  document.addEventListener("dragleave", function () {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) ui.dropHint.hidden = true;
  });
  document.addEventListener("dragover", function (e) { e.preventDefault(); });
  document.addEventListener("drop", function (e) {
    e.preventDefault();
    dragDepth = 0;
    ui.dropHint.hidden = true;
    if (e.dataTransfer && e.dataTransfer.files.length) readFile(e.dataTransfer.files[0]);
  });

  initExampleSelector();
  renderEmptyExamples();

  // 启动顺序：1) CLI 预加载文件 -> 2) URL ?example= 参数 -> 3) 在线访问（如 GitHub Pages）自动打开默认分层示例
  var preload = $("b2g-preload");
  if (preload) {
    var binary = atob(preload.getAttribute("data-base64") || "");
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    openText(preload.getAttribute("data-filename") || "BPMN", new TextDecoder("utf-8").decode(bytes));
  } else {
    var params = new URLSearchParams(window.location.search || "");
    var requestedExample = params.get("example");
    if (requestedExample && EXAMPLES.some(function (ex) { return ex.id === requestedExample; })) {
      loadExample(requestedExample);
    } else if (EXAMPLES.length && (window.location.protocol === "http:" || window.location.protocol === "https:")) {
      loadExample(EXAMPLES[0].id);
    }
  }

  window.b2gViewer = {
    viewer: viewer,
    state: state,
    openText: openText,
    setChipsOpen: setChipsOpen,
    loadExample: loadExample,
    autoLayout: runAutoLayout,
    exportBpmn: exportBpmnFile,
    toggleExpand: toggleExpand,
    enterFocus: enterFocus,
    expandAll: expandAll,
    collapseAll: collapseAll
  };
})();
