# 项目架构与测试

[返回首页](../README.md) · [使用指南](usage.md)

## 目录

```text
bpmn2graphml/            Python 运行包
  viewer/                可独立打开的离线查看器
    vendor/bpmn-js/      本地图形库、样式及许可证
tests/
  conftest.py            在 pytest 临时目录生成测试输入
  test_cli.py            命令行和桌面入口测试
  conversion/            BPMN、GraphML、合并、拆分及 yEd 保存模拟
  attributes/            属性读写、表格、备份及失败恢复
  viewer/                查看器启动、静态资源及 JavaScript 逻辑测试
docs/                    使用和维护说明
tools/                   生成虚构示例和检查 wheel 安装包
.github/workflows/       跨平台自动化测试
pyproject.toml           Python 打包、命令入口和 pytest 配置
package.json             查看器测试命令和开发依赖
package-lock.json        锁定 Node.js 测试依赖
```

业务文件建议存放在仓库外，或放入本地 `work/`。该目录和常用流程、表格、报告、备份及缓存已写入 [Git 忽略规则](../.gitignore)。图片、PDF 和带业务内容的 XML 也建议保存在 `work/` 中。

## 入口与模块职责

[__main__.py](../bpmn2graphml/__main__.py) 根据参数选择入口。无参数时启动 [gui.py](../bpmn2graphml/gui.py)，有参数时进入 [cli.py](../bpmn2graphml/cli.py)。安装后的 `bpmn2graphml` 命令直接进入 CLI。两种界面共用下列实现。

| 功能 | 调用路径与职责 |
| --- | --- |
| 自动布局（ELK） | [auto_layout.py](../bpmn2graphml/auto_layout.py) 解析与写回 BPMN XML，经 [_elk_runner.js](../bpmn2graphml/_elk_runner.js) 调用随包分发的 `viewer/vendor/elkjs/elk.bundled.js` 与 [viewer/auto_layout.js](../bpmn2graphml/viewer/auto_layout.js) 计算泳道、多层子流程与正交连线坐标。 |
| 离线查看 | [viewer_launch.py](../bpmn2graphml/viewer_launch.py) 打开静态首页，或生成带预加载内容的临时页面。 |
| BPMN → GraphML | [pipeline.py](../bpmn2graphml/pipeline.py) 调用 `bpmn_reader` 读取 XML，`merger` 合并节点和连线，`graphml_writer` 写图并由管线输出合并报告。 |
| GraphML → BPMN | `graphml_reader` 恢复来源、几何信息和编辑结果，`bpmn_writer` 输出合并图或拆分文件。 |
| 节点属性表 | [prop_table.py](../bpmn2graphml/prop_table.py) 按名称分组、校验和备份，`table_io` 处理 XLSX 与 CSV，`properties` 读写 BPMN 扩展属性。 |
| 共用代码 | [model.py](../bpmn2graphml/model.py) 定义图和来源信息，`yed_styles` 映射图形类型，`xmlutil` 负责 XML 输出。 |

### 转换数据与属性

GraphML 中的 `bpmn_id`、`bpmn_origins`、`bpmn_endpoints` 和 `bpmn_sources` 等字段记录原始 ID、节点和边的来源、导出时的端点和文件元数据。yEd 保存时可以重写图形 ID，回转逻辑依靠这些字段恢复原始元素。

属性表导入直接更新 BPMN XML 中的 `b2g:properties`，无需经过 GraphML。多值属性重复写入同名的 `property`。下例为节点内的扩展片段。

```xml
<bpmn:extensionElements xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                        xmlns:b2g="https://github.com/lxy34232/BPMN2GraphML/properties">
  <b2g:properties>
    <b2g:property name="负责人" value="张三"/>
    <b2g:property name="系统" value="甲"/>
    <b2g:property name="系统" value="乙"/>
  </b2g:properties>
</bpmn:extensionElements>
```

查看器还可读取其他命名空间下结构相同的属性。属性表仅管理 b2g 属性。修改元素类型的中文名称时，请同步核对 Python 的 `properties.py` 和查看器的 `properties.js`。

### 查看器资源

[viewer/index.html](../bpmn2graphml/viewer/index.html) 以相对路径加载资源。`app.js` 负责文件/示例加载、自动布局触发、画布交互、触摸导航和图形/BPMN 导出，`app.css` 负责界面与移动端响应式样式。`auto_layout.js` 基于随包分发的 `vendor/elkjs/elk.bundled.js` 实现多泳池/泳道与多层子流程自动布局，`properties.js` 提取属性并建立筛选索引，`hierarchy.js` 分析多层子流程/调用活动并构建原位展开与聚焦透视视图，`examples.js` 内置离线分层示例（由 `tools/create_hierarchical_examples.py` 生成），`swimlanes.js` 计算泳道和连线路径，`print.js` 生成打印预览。新增资源时请同时核对 HTML 引用和 `pyproject.toml` 中的打包范围。

## 运行测试

在项目根目录运行。Python 测试需要 pytest 8 或更高版本。查看器逻辑测试使用 Node.js 和 npm，开发时可使用 Node.js 22。

```powershell
python -m pip install "pytest>=8"
python -B -m pytest -p no:cacheprovider -q
npm ci --ignore-scripts
npm test
```

仅检查一组功能时可运行 `python -m pytest tests/conversion`、`python -m pytest tests/attributes` 或 `python -m pytest tests/viewer`。最后一条只验证查看器的 Python 启动和资源，JavaScript 测试仍由 `npm test` 执行。

测试不依赖仓库内的流程文件。转换测试通过 `tests/conversion/yed_sim.py` 模拟 yEd 改写 ID 和编辑图形。修改 yEd 样式映射后，建议额外用实际 yEd 打开、布局、保存并回转一次。修改浏览器交互后，可在离线状态下验证拖入文件、切换泳道、筛选及导出。

## 发布前检查

[CI 工作流](../.github/workflows/ci.yml) 在 Windows 和 Linux 上测试 Python 3.10、3.13，并用 Node.js 22 运行查看器测试。工作流只读取仓库，不会发布软件包。

本地构建时请使用独立目录，确保其中只有本次构建的 wheel。

```sh
python -m pip wheel --no-deps --wheel-dir dist .
python tools/check_wheel.py dist
```

检查脚本会比对离线查看器资源、MIT 许可和第三方声明。升级 bpmn-js 时请同时核对版本、随包许可证及水印可见性。查看器测试依赖由 npm 锁文件固定，使用 `npm ci --ignore-scripts` 重建。
