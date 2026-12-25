# 第三方组件

[MIT 许可](LICENSE) 适用于项目自有代码。第三方组件保留各自的版权和许可条款。

## 随查看器分发的 bpmn-js

项目在 [viewer/vendor/bpmn-js](bpmn2graphml/viewer/vendor/bpmn-js/) 中分发
[bpmn-js 17.11.1](https://github.com/bpmn-io/bpmn-js/tree/v17.11.1) 的
Navigated Viewer 和样式，版权归 Camunda Services GmbH 所有。
完整条款见[随包许可](bpmn2graphml/viewer/vendor/bpmn-js/LICENSE)和
[bpmn.io 官方许可](https://bpmn.io/license/)。

分发查看器时请保留版权和许可文本。请勿删除或修改负责显示 bpmn.io
水印及其链接的代码。应用内水印须保持完整可见，其他界面元素不得遮挡。
单独复制查看器时请复制整个 `viewer/` 目录。

## 随查看器与自动布局分发的 elkjs

项目在 [viewer/vendor/elkjs](bpmn2graphml/viewer/vendor/elkjs/) 中按原样分发
[elkjs 0.12.2](https://github.com/kieler/elkjs/tree/v0.12.2) 的独立离线构建产物
`elk.bundled.js`（未修改其源码），版权归 Kiel University 及 Eclipse Layout Kernel
贡献者所有。本项目依据 **Eclipse Public License 2.0（EPL-2.0）** 条款分发该组件
（上游亦提供 GPL-3.0-or-later 双许可选项），完整许可文本见[随包许可](bpmn2graphml/viewer/vendor/elkjs/LICENSE)。

依据 EPL-2.0 第 3.1(a) 条声明：`elkjs` 及上游 Eclipse Layout Kernel 的完整源代码
均在 EPL-2.0 许可下公开提供，可通过官方仓库获取：
- elkjs v0.12.2 源码：<https://github.com/kieler/elkjs/tree/v0.12.2>
- 上游 Eclipse Layout Kernel（ELK）源码：<https://github.com/eclipse-elk/elk>

分发查看器或本软件包时，请保留 `viewer/vendor/elkjs/LICENSE` 许可文本及上述源码获取说明。

## 测试依赖

[`@xmldom/xmldom`](https://github.com/xmldom/xmldom) 采用 MIT 许可，
仅供 Node.js 测试解析 XML。确切版本和完整性摘要见 `package-lock.json`。
Python 测试使用 [pytest](https://github.com/pytest-dev/pytest)。
这两项测试依赖均不随 Python 运行包或离线查看器分发。

## 外部工具

[yEd Graph Editor](https://www.yworks.com/products/yed) 由用户自行获取，用于编辑和布局 GraphML。
本项目不包含 yEd 软件。
