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

## 测试依赖

[`@xmldom/xmldom`](https://github.com/xmldom/xmldom) 采用 MIT 许可，
仅供 Node.js 测试解析 XML。确切版本和完整性摘要见 `package-lock.json`。
Python 测试使用 [pytest](https://github.com/pytest-dev/pytest)。
这两项测试依赖均不随 Python 运行包或离线查看器分发。

## 外部工具

[yEd Graph Editor](https://www.yworks.com/products/yed) 由用户自行获取，用于编辑和布局 GraphML。
本项目不包含 yEd 软件。
