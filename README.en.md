# BPMN Toolbox

[中文](README.md) · **English**

View and auto-layout BPMN 2.0 diagrams in a browser, run batch ELK auto-layout or yEd GraphML round-trips, and edit node properties in bulk with Excel or WPS. All features run locally offline. The user interface is in Chinese.

This project is maintained by an individual. Bug reports and focused contributions are welcome. The project's own code is available under the [MIT License](LICENSE). See the [third-party notices](THIRD_PARTY_NOTICES.md) for viewer dependencies.

## Features

| Feature | Description | Where to start |
| --- | --- | --- |
| Auto-layout (ELK) | Generate clean orthogonal layered layouts directly for pure-semantic BPMN (without BPMNDI coordinates) or existing diagrams, supporting pools, nested swimlanes, multi-level expanded subprocesses, boundary events, and message flows without yEd. | Use **自动布局 / 导出 BPMN** in the offline viewer, the CLI `layout` command, or the **自动布局** tab in the desktop app. |
| Diagram viewer & layered perspective | Expand nested sub-processes and CallActivities in-place or drill into isolated layers, browse the hierarchy outline, filter with hidden-layer hit indicators, group into swimlanes, navigate with mobile touch gestures, and export SVG, PNG, PDF, or BPMN. | Open the [GitHub Pages live viewer](https://lxy34232.github.io/BPMN-Toolbox/) or launch the local [viewer](bpmn2graphml/viewer/index.html). |
| Process merging and conversion | Merge BPMN files into GraphML, adjust the layout in yEd, then export one combined BPMN file or split the result by source file. | Use the **BPMN → GraphML** and **GraphML → BPMN** tabs in the desktop app. |
| Bulk property editing | Group nodes by name across files, add, update, or remove properties in an XLSX or CSV file, and review the import report. | Open the **属性表** (Properties) tab in the desktop app. |

## Quick start

Download and extract the repository or clone it locally. From the project root, run these commands with Python 3.10 or later. No third-party Python packages are required.

```sh
python tools/create_demo.py
python -m bpmn2graphml view work/demo.bpmn
```

Under **筛选类别** (Filter by), select **负责人** (Owner) and click **校对组** (Proofreading). The **复核** (Review) task should be highlighted. Set **泳道分类** (Group lanes by) to **负责人** to arrange tasks by owner. The script generates the sample locally and leaves an existing sample file untouched.

## Running the tools

**Viewer only** — Keep the entire [viewer directory](bpmn2graphml/viewer/) together and open `index.html` in a browser. No server, Python, or Node.js is required.

**Desktop app and CLI** — Core features use the Python 3.10+ standard library, and the desktop app requires Tkinter. The CLI/desktop **auto-layout** command additionally requires a local Node.js runtime (no `npm install` needed); without Node.js, you can still run auto-layout and export BPMN directly in the offline browser viewer.

**On Windows**, extract the entire project and double-click `启动工具箱.bat` in the project root. The app opens on the **自动布局** (Auto-layout) tab, with additional tabs for yEd conversion and bulk property editing. Leave the console window open while using the app. It closes automatically when you exit the app.

You can also launch the desktop app from the project root with this command.

```powershell
python -m bpmn2graphml
```

## Common commands

These examples assume two input files in the local `work/` directory, which Git ignores. To try a single file, replace the input list with `work/demo.bpmn`.

### View a diagram

```powershell
python -m bpmn2graphml view
python -m bpmn2graphml view work/A.bpmn
```

The first command opens an empty viewer. The second loads a file directly. If a file has no diagram coordinates (BPMNDI), the viewer automatically runs the bundled ELK layout engine and lets you click **导出 BPMN** to save the laid-out file.

### Auto-layout with ELK (CLI)

Requires local Node.js (no `npm install` needed):

```powershell
python -m bpmn2graphml layout work/raw.bpmn -o work/laid_out.bpmn --view
python -m bpmn2graphml layout work/A.bpmn work/B.bpmn --out-dir work/laid_out --direction right --subprocesses expanded
python -m bpmn2graphml layout work/A.bpmn --in-place
```

`--in-place` creates a `<filename>.bpmn.bak` backup before overwriting the input file.

### Convert and lay out diagrams (yEd workflow)

Conversion focuses on flow nodes and sequence flows. Native pools, lanes, message flows, data objects, and annotations may be lost. Keep the original files. See the [user guide (Chinese)](docs/usage.md) for details.

```powershell
python -m bpmn2graphml merge work/A.bpmn work/B.bpmn -o work/merged.graphml
```

Check `work/merged.merge-report.txt` for nodes merged by name, expanded subprocesses, and warnings. For automatic layout, open the result in [yEd Graph Editor](https://www.yworks.com/products/yed), choose **Layout → Hierarchical**, and save as `.graphml`. Then convert the result back to BPMN.

```powershell
python -m bpmn2graphml tobpmn work/merged.graphml --merged work/merged.bpmn --split work/split
```

Use `--merged` for one combined file, `--split` for separate files by source, or both. Choose a separate output directory to avoid overwriting the input files.

### Edit properties in bulk

```powershell
python -m bpmn2graphml props-export work/A.bpmn work/B.bpmn -o work/attributes.xlsx
```

Edit the first worksheet and save the workbook. If the export contains only reference columns, add a property column such as **负责人** (Owner) on the right.

**Import modifies the selected BPMN files in place.** Nodes with the same name are updated together. For nodes listed in the worksheet, clearing a cell or removing a property column deletes the corresponding property. To update only some nodes, keep all property columns and remove the rows you want to skip.

```powershell
python -m bpmn2graphml props-import work/attributes.xlsx work/A.bpmn work/B.bpmn
```

Before modifying a file, the tool creates a backup named `<filename>.bpmn.bak`. The next change to that file replaces the backup. Check `attributes.import-report.txt` beside the workbook and verify the result in the viewer.

## Project resources

- The [user guide](docs/usage.md) covers filters, exports, merge and split rules, worksheets, and troubleshooting.
- [Architecture and tests](docs/architecture.md) describes the modules, directory structure, tests, and offline resources.
- See the [contributing guide](CONTRIBUTING.md) for local development and pull requests. Read the [security policy](SECURITY.md) before reporting security issues.
- Run `python -m bpmn2graphml --help` to list commands. Each command also accepts `--help`.

The linked guides and policies are in Chinese.
