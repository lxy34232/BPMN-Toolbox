# BPMN 工具箱

**中文** · [English](README.en.md)　|　[使用指南](docs/usage.md) · [项目架构与测试](docs/architecture.md)

一笔退货，仓库验收后交给谁？退款要在几天内办完？用 BPMN 工具箱打开流程图，就能按部门找任务、看交接、查时限。分工变了，还能用 Excel 或 WPS 批量更新。

**文件在本机处理，查看流程图无需联网。** 没有现成文件？先看下面的退货退款案例。

## 先打开一张流程图

如果你手里有 `.bpmn` 文件，只需一个浏览器。流程图里的方框通常代表要做的事，箭头表示先后顺序。

1. 在 GitHub 仓库首页点击绿色的 **Code → Download ZIP**，解压整个压缩包。
2. 打开 `bpmn2graphml` 文件夹，再打开 `viewer`，双击 **`index.html`**。请保留旁边的脚本、样式和 `vendor` 文件夹。
3. 将 `.bpmn` 文件拖进页面，或点 **打开 BPMN** 选择文件。

## 1. 财务组负责哪几步？

把 **筛选类别** 设为 **负责部门**，再点 **财务组**。「核对金额」和「原路退款」会一起亮起。点击「原路退款」，就能看到这一步的办理时限是 **1 天**。

![选择财务组后，两项退款任务高亮。点击原路退款，详情显示办理时限为 1 天。](docs/assets/find-tasks.gif)

可选的筛选项来自文件里的信息。如果没有「负责部门」，可以先按「元素类型」查看，或用第 3 节的属性表补上这一列。

## 2. 仓库做完以后，下一步交给谁？

把 **泳道分类** 设为 **负责部门**，每个部门就有了自己的竖列。沿着箭头看，仓储组完成「验收入库」后，财务组接手「核对金额」。

![按部门分成客服、仓储和财务三列，选中仓储组和财务组后可看到交接点。](docs/assets/handoff.gif)

开会时可以导出带高亮的 PNG、SVG，或用 **打印 / PDF** 保存整图。点击 **恢复原布局** 就能回到原来的排版。查看、筛选和调整泳道都不会修改源文件。

## 3. 两项工作都改由结算组负责，怎么一起改？

这一步和下一步使用**桌面工具**。安装 Python 3.10 或更高版本（含 Tkinter）后，打开解压后能看到 `README.md` 的文件夹。在 Windows 上，可以在文件夹地址栏输入 `cmd` 并按回车，再运行以下命令打开窗口。

```sh
python -m bpmn2graphml
```

1. 在 **属性表** 页签添加流程文件，点 **导出表格…**，保存为 `.xlsx`。
2. 用 Excel 或 WPS 打开第一个工作表，把「核对金额」和「原路退款」两行的负责部门改成「结算组」，保存。
3. 回到 **属性表**，选择同一批流程文件，点 **导入表格…**。核对报告，再用查看器筛选「结算组」。

![表格中两行的部门从财务组改为结算组，导入后在流程图中核对修改结果。](docs/assets/batch-edit.gif)

> **导入会直接改写流程文件，建议第一次用副本练习。** 同名步骤会一起更新。对于表中列出的步骤，清空单元格或删除属性列会清除相应属性。想跳过某一步，请从表中移除那一行。工具会在改写前保存 `.bpmn.bak` 备份，下次改写同一文件时会覆盖这份备份。

## 4. 两个部门各画了一张图，怎么连起来？

仓库的图以「验收入库」收尾，财务的图从「验收入库」开始。确认两个名称指的是同一件事后，就可以把它们合成一个步骤。在合并图中按 **来源流程** 筛选，双色方框表示这一步来自两张图。

![仓库验收与财务退款两张图通过验收入库衔接。合并后点击该步骤可以看到两个来源。](docs/assets/merge.gif)

1. 在 **BPMN → GraphML** 页签添加两份文件，点 **合并并导出**。先查看合并报告，尤其留意同名但含义不同的步骤。
2. GraphML 是中间文件。需要重新排版时，可以用 [yEd Graph Editor](https://www.yworks.com/products/yed) 打开它，调整布局并保存。
3. 在 **GraphML → BPMN** 页签选择该文件，勾选 **合并为一个文件** 或 **拆分回原文件**，点 **转换**。建议输出到新目录。

**转换前请保留原件。** 原生泳池、泳道、消息流、数据对象和注释等内容可能在转换中丢失。文件如果缺少图形坐标（BPMNDI），也可以借助上述转换和布局步骤生成可查看的版本。详见[合并规则与限制](docs/usage.md)。

四张动图均使用虚构数据。查看器画面来自实际操作，表格编辑和合并前的两张流程图为示意。

## 示例与命令行

<details>
<summary>没有流程文件？生成一个「起草 → 复核」练习示例</summary>

在项目根目录运行以下命令。示例会写入 `work/demo.bpmn`，重复运行不会覆盖已有文件。

```sh
python tools/create_demo.py
python -m bpmn2graphml view work/demo.bpmn
```

选择 **筛选类别 → 负责人 → 校对组**，应看到「复核」高亮。这个练习示例比动图中的退货流程更简单。

</details>

<details>
<summary>查看启动、转换和属性表命令</summary>

Python 运行时只用标准库。将 `work/A.bpmn` 和 `work/B.bpmn` 换成自己的文件路径，或用单个 `work/demo.bpmn` 练习。

```sh
# 启动桌面工具或空白查看器
python -m bpmn2graphml
python -m bpmn2graphml view

# 合并后检查 work/merged.merge-report.txt
python -m bpmn2graphml merge work/A.bpmn work/B.bpmn -o work/merged.graphml
python -m bpmn2graphml tobpmn work/merged.graphml --merged work/merged.bpmn --split work/split

# 导出后先编辑并保存表格，再运行导入命令
python -m bpmn2graphml props-export work/A.bpmn work/B.bpmn -o work/attributes.xlsx
python -m bpmn2graphml props-import work/attributes.xlsx work/A.bpmn work/B.bpmn
```

回转时，`--merged` 和 `--split` 可选其一或同时使用。导入后检查 `work/attributes.import-report.txt`。运行 `python -m bpmn2graphml --help` 查看命令列表。

</details>

## 参与项目

项目由个人维护，欢迎提交问题和小范围改进。请使用虚构数据复现问题。参见[贡献指南](CONTRIBUTING.md)与[安全反馈说明](SECURITY.md)。

自有代码采用 [MIT 许可](LICENSE)。查看器使用 bpmn-js，分发时请遵守[第三方许可](THIRD_PARTY_NOTICES.md)。
