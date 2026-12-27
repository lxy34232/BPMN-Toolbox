"use strict";
/*
 * Python CLI / GUI 调用的轻量 ELK 布局执行器。
 * 不依赖 node_modules：仅加载随包分发的 vendor/elkjs/elk.bundled.js 与 viewer/auto_layout.js。
 * 从 stdin 读取 JSON：{ model, options }，向 stdout 输出布局几何 JSON。
 */
const path = require("path");
const ELK = require(path.join(__dirname, "viewer", "vendor", "elkjs", "elk.bundled.js"));
const AutoLayout = require(path.join(__dirname, "viewer", "auto_layout.js"));

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  Promise.resolve()
    .then(() => {
      const payload = JSON.parse(raw || "{}");
      const opts = Object.assign({}, payload.options || {}, { ELK });
      return AutoLayout.layoutModel(payload.model, opts);
    })
    .then((result) => {
      process.stdout.write(JSON.stringify(result));
    })
    .catch((err) => {
      process.stderr.write((err && err.stack ? err.stack : String(err)) + "\n");
      process.exit(1);
    });
});
