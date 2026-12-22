# BPMN Toolbox

[中文](README.md) · **English**　|　[User guide (Chinese)](docs/usage.md) · [Architecture and tests (Chinese)](docs/architecture.md)

When a warehouse accepts a return, who takes over? How long does the team have to issue a refund? BPMN Toolbox lets you find tasks by team, follow handoffs, and check deadlines on a process map. When responsibilities change, update multiple tasks in Excel or WPS.

**Your files stay on your computer. The viewer works offline.** The interface is in Chinese. All four demos have English captions.

## Open your first diagram

If you already have a `.bpmn` file, all you need is a browser. BPMN is a standard way to draw business processes. Boxes usually represent tasks, and arrows show what happens next.

1. On the GitHub repository page, choose **Code → Download ZIP**. Extract the entire archive.
2. Open the `bpmn2graphml` folder, then `viewer`. Double-click **`index.html`**. Keep the scripts, stylesheets, and `vendor` folder alongside it.
3. Drag your `.bpmn` file onto the page or click **打开 BPMN** (Open BPMN).

## 1. Which tasks belong to Finance?

Under **筛选类别** (Filter by), select **负责部门** (Team), then click **财务组** (Finance). Two tasks light up, **核对金额** (Check amount) and **原路退款** (Refund to original payment method). Click the refund task to see its one-day time limit.

![Filtering by Finance highlights both tasks. The refund details show a one-day deadline.](docs/assets/find-tasks.gif)

Filter options depend on the information in your file. If it has no team field, start with **元素类型** (Element type) or add a team column using the worksheet in section 3.

## 2. Who takes over after the warehouse inspection?

Set **泳道分类** (Group lanes by) to **负责部门** (Team). Each team gets its own column, called a swimlane. Follow the arrow from **验收入库** (Inspect and accept the return) in the Warehouse column to **核对金额** (Check amount) in Finance.

![The viewer groups tasks into Customer Service, Warehouse and Finance lanes. The highlighted arrow shows the handoff.](docs/assets/handoff.gif)

Export a PNG or SVG for a meeting, or choose **打印 / PDF** (Print / PDF) to save the full diagram. Click **恢复原布局** (Restore layout) to return to the starting view. Viewing, filtering, and changing lanes leave your source file untouched.

## 3. How do I reassign two tasks at once?

This section and the next use the **desktop app**. Install Python 3.10 or later with Tkinter. Open a terminal in the extracted folder containing `README.md`. On Windows, you can type `cmd` into the folder’s address bar and press Enter. Then start the app with this command.

```sh
python -m bpmn2graphml
```

1. On the **属性表** (Properties) tab, add your process files. Click **导出表格…** (Export table) and save an `.xlsx` file.
2. Open the first worksheet in Excel or WPS. Change the team from **财务组** (Finance) to **结算组** (Settlement) for both the amount check and the refund. Save the workbook.
3. With the same process files selected, click **导入表格…** (Import table). Check the report, then filter by Settlement in the viewer to verify both changes.

![Two team cells change from Finance to Settlement. After import, filtering by Settlement highlights both tasks.](docs/assets/batch-edit.gif)

> **Import edits the selected files in place. Try it on copies first.** All tasks with the same name are updated together. For rows included in the sheet, a blank cell clears that value and removing a property column clears that property. Remove a row to leave that task untouched. Each changed file gets a `.bpmn.bak` backup. The next change to that file replaces the backup.

## 4. How do I connect two teams’ diagrams?

The warehouse diagram ends with **验收入库** (Inspect and accept the return). The finance diagram starts with the same step. Once you confirm that both teams mean the same thing, you can merge the two steps into one. In the combined diagram, filter by **来源流程** (Source process) and select both files. The two colors on the shared task show its origins.

![The warehouse and finance diagrams join at the inspection step. Clicking that step shows both source names.](docs/assets/merge.gif)

1. On the **BPMN → GraphML** tab, add both files and click **合并并导出** (Merge and export). Check the merge report for identical names that refer to different tasks.
2. GraphML is the intermediate file. To rearrange the diagram, open it in [yEd Graph Editor](https://www.yworks.com/products/yed), adjust the layout, and save it as `.graphml`. You can skip this step if the layout already works for you.
3. On the **GraphML → BPMN** tab, select the file. Choose **合并为一个文件** (One combined file), **拆分回原文件** (Split by source), or both. Select a separate output folder and click **转换** (Convert).

**Keep the originals.** Conversion may discard native pools, lanes, message flows, data objects, and annotations. If a file has no diagram coordinates (BPMNDI), the conversion and layout steps above can help produce a viewable copy.

The demos use fictional data. They show the actual viewer, with illustrations of the worksheet edits and the two diagrams before merging.

## Try a sample or use the command line

<details>
<summary>Generate a small practice file</summary>

Run these commands from the project folder. The script creates `work/demo.bpmn` and leaves any existing file at that path untouched.

```sh
python tools/create_demo.py
python -m bpmn2graphml view work/demo.bpmn
```

Under **筛选类别** (Filter by), select **负责人** (Owner) and click **校对组** (Proofreading). The **复核** (Review) task should light up. This two-task practice file is simpler than the returns example in the animations.

</details>

<details>
<summary>Desktop, viewer, conversion and worksheet commands</summary>

The Python tools use the standard library. Replace `work/A.bpmn` and `work/B.bpmn` with your own paths or use just `work/demo.bpmn` to practice.

```sh
# Start the desktop app or open the empty viewer
python -m bpmn2graphml
python -m bpmn2graphml view

# Merge, then review work/merged.merge-report.txt
python -m bpmn2graphml merge work/A.bpmn work/B.bpmn -o work/merged.graphml
python -m bpmn2graphml tobpmn work/merged.graphml --merged work/merged.bpmn --split work/split

# Edit and save the exported workbook before running the import command
python -m bpmn2graphml props-export work/A.bpmn work/B.bpmn -o work/attributes.xlsx
python -m bpmn2graphml props-import work/attributes.xlsx work/A.bpmn work/B.bpmn
```

Use either or both of `--merged` and `--split`. After importing, check `work/attributes.import-report.txt`. Run `python -m bpmn2graphml --help` for all commands.

</details>

## Contributing and licensing

This is an individually maintained project. Bug reports and focused improvements are welcome. Please use fictional data to reproduce issues. See the [contributing guide](CONTRIBUTING.md) and [security policy](SECURITY.md), both in Chinese.

The project’s own code is available under the [MIT License](LICENSE). The viewer includes bpmn-js, which has [separate license terms](THIRD_PARTY_NOTICES.md).
