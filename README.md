# BPMN 工具箱

用浏览器查看 BPMN 2.0 流程，借助 yEd 调整布局，或通过 Excel、WPS 批量编辑节点属性。三项功能均可在本地使用。

项目由个人维护，欢迎提交问题和小范围改进。自有代码采用 [MIT 许可](LICENSE)，查看器依赖另见[第三方说明](THIRD_PARTY_NOTICES.md)。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 查看流程、按属性筛选、调整泳道、导出图片或 PDF | 双击 [查看器入口](bpmn2graphml/viewer/index.html)，拖入自己的 BPMN 文件 |
| 将多个 BPMN 合并成 GraphML，或将布局结果转回 BPMN | 启动桌面工具，选择「BPMN → GraphML」或「GraphML → BPMN」 |
| 批量增删或修改节点属性 | 选择「属性表」，添加 BPMN 文件并导出表格 |

## 快速体验

下载并解压仓库，或克隆到本地。在项目根目录使用 Python 3.10 或更高版本运行以下命令，无需安装第三方运行依赖。

```sh
python tools/create_demo.py
python -m bpmn2graphml view work/demo.bpmn
```

选择「筛选类别 → 负责人」并点击「校对组」，应看到「复核」任务高亮。再用「泳道分类 → 负责人」按组排列。示例由脚本在本地生成，重复运行会保留已有文件。

## 启动

**只用查看器**时，保留整个 [viewer 目录](bpmn2graphml/viewer/) 即可。用本地浏览器打开其中的 `index.html`，无需启动服务器、安装 Python 或 Node.js。

**桌面工具和命令行**需要 Python 3.10 或更高版本，运行时只用标准库。桌面工具还需要 Tkinter。在项目根目录执行以下命令即可打开桌面工具。

```powershell
python -m bpmn2graphml
```

## 常用命令

以下命令假定你已将自己的两个文件放入本地 `work/` 目录。只有一个文件时，可将输入列表替换为 `work/demo.bpmn`。该目录已被 Git 忽略。

### 查看流程

```powershell
python -m bpmn2graphml view
python -m bpmn2graphml view work/A.bpmn
```

第一条命令打开空白查看器，第二条直接载入文件。查看器需要 BPMNDI 布局信息。缺少布局时，可以先按下面的步骤转换并布局。

### 转换和布局

```powershell
python -m bpmn2graphml merge work/A.bpmn work/B.bpmn -o work/merged.graphml
```

检查 `work/merged.merge-report.txt` 中的同名合并、子流程展开和警告。如果需要自动布局，用 [yEd Graph Editor](https://www.yworks.com/products/yed) 打开结果，选择「布局 → 分层」，保存为 `.graphml`，再执行回转。

```powershell
python -m bpmn2graphml tobpmn work/merged.graphml --merged work/merged.bpmn --split work/split
```

`--merged` 输出一份合并文件，`--split` 按原文件拆分。两项至少选一项，可以同时使用。建议将拆分结果放入单独的目录，避免覆盖输入文件。

### 批量修改属性

```powershell
python -m bpmn2graphml props-export work/A.bpmn work/B.bpmn -o work/attributes.xlsx
```

在表格第一张工作表中编辑属性，保存后执行导入。首次导出若只有参考列，请在右侧添加属性列，例如「负责人」。

**导入会直接改写所选 BPMN 文件。** 同名节点会一起更新。对于表中列出的节点，清空单元格或删除属性列会删除相应属性。只想修改部分节点时，请保留全部属性列，移除无需修改的行。

```powershell
python -m bpmn2graphml props-import work/attributes.xlsx work/A.bpmn work/B.bpmn
```

变更前会备份为 `原文件名.bpmn.bak`，下次改写同一文件时会覆盖该备份。导入后检查表格旁的 `attributes.import-report.txt`，再用查看器核对结果。

## 项目导航

- [使用指南](docs/usage.md) 介绍筛选与导出、合并和拆分规则、属性表填写及异常处理。
- [项目架构与测试](docs/architecture.md) 说明模块分工、文件组织、测试方式和离线资源。
- [贡献指南](CONTRIBUTING.md) 介绍本地开发、反馈和合并约定。涉及安全问题时请先阅读[安全反馈说明](SECURITY.md)。
- `python -m bpmn2graphml --help` 列出全部命令。各命令也支持 `--help`。
