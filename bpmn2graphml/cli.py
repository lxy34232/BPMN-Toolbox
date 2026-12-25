"""命令行入口：layout（ELK 自动布局）、merge（BPMN → GraphML）、tobpmn（GraphML → BPMN）、
view（查看器）、props-export / props-import（节点属性表）。"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .auto_layout import AutoLayoutError, layout_bpmn_file
from .bpmn_reader import BpmnReadError
from .graphml_reader import GraphmlReadError
from .merger import MergeError
from .pipeline import bpmn_to_graphml, graphml_to_bpmn, report_path_for
from .prop_table import PropTableError, export_table, import_report_path_for, import_table
from .table_io import TableError
from .viewer_launch import open_viewer


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="bpmn2graphml", description="BPMN 工具箱 · 自动布局、查看、转换与属性表")
    sub = p.add_subparsers(dest="command", required=True)
    ly = sub.add_parser("layout", help="使用 ELK 引擎直接对 BPMN 自动布局（支持泳道与多层展开子流程）")
    ly.add_argument("inputs", nargs="+", type=Path, help="BPMN 文件（可为无坐标的纯语义 BPMN）")
    ly.add_argument("-o", "--output", type=Path, help="输出 BPMN 文件路径（仅限单个输入文件）")
    ly.add_argument("--out-dir", type=Path, help="批量输出文件夹（保留原文件名）")
    ly.add_argument("--in-place", action="store_true", help="原地更新输入文件（修改前自动备份为 .bak）")
    ly.add_argument("--direction", choices=["right", "down"], default="right",
                    help="布局流向：right（横向泳道，默认）或 down（纵向泳道）")
    ly.add_argument("--subprocesses", choices=["expanded", "collapsed", "preserve"], default="expanded",
                    help="子流程排版方式：expanded（全部展开，默认）、collapsed（折叠为独立平面）或 preserve（保持原状）")
    ly.add_argument("--view", action="store_true", help="布局完成后立即在浏览器查看器中打开结果")
    m = sub.add_parser("merge", help="合并多个 BPMN 文件为一个 yEd graphml")
    m.add_argument("inputs", nargs="+", type=Path, help="BPMN 文件（顺序决定合并时谁是“首个”）")
    m.add_argument("-o", "--output", required=True, type=Path, help="输出 graphml 路径")
    t = sub.add_parser("tobpmn", help="把 yEd 保存的 graphml 转回 BPMN")
    t.add_argument("input", type=Path, help="graphml 文件")
    t.add_argument("--merged", type=Path, help="输出合并后的单个 BPMN 文件")
    t.add_argument("--split", type=Path, help="拆分回原文件，输出到此文件夹")
    v = sub.add_parser("view", help="在浏览器中打开可视化查看器")
    v.add_argument("file", nargs="?", type=Path, help="要打开的 BPMN 文件（可选）")
    pe = sub.add_parser("props-export", help="从 BPMN 导出节点属性表（.xlsx 或 .csv）")
    pe.add_argument("inputs", nargs="+", type=Path, help="BPMN 文件")
    pe.add_argument("-o", "--output", required=True, type=Path, help="输出表格（按扩展名决定格式）")
    pi = sub.add_parser("props-import", help="把属性表导回 BPMN（直接修改文件，修改前备份为 .bak）")
    pi.add_argument("table", type=Path, help="属性表（.xlsx 或 .csv）")
    pi.add_argument("inputs", nargs="+", type=Path, help="要写入的 BPMN 文件")
    return p


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    parser = _parser()
    args = parser.parse_args(argv)
    if args.command == "tobpmn" and not (args.merged or args.split):
        parser.error("至少需要 --merged 或 --split 之一")
    if args.command == "layout":
        if sum(bool(x) for x in (args.output, args.out_dir, args.in_place)) > 1:
            parser.error("-o/--output、--out-dir 和 --in-place 不能同时使用")
        if args.output and len(args.inputs) != 1:
            parser.error("指定 -o/--output 时只能提供一个输入文件；多文件请使用 --out-dir 或 --in-place")
        last_out: Path | None = None
        try:
            for src in args.inputs:
                out_path = args.output if args.output else (args.out_dir / src.name if args.out_dir else None)
                report = layout_bpmn_file(
                    src, out_path,
                    direction=args.direction.upper(),
                    sub_process_mode=args.subprocesses,
                    in_place=args.in_place,
                )
                print(report.to_text())
                if len(args.inputs) > 1:
                    print()
                last_out = report.output_path
        except (AutoLayoutError, OSError) as e:
            print(f"错误：{e}", file=sys.stderr)
            return 1
        if args.view and last_out is not None:
            page = open_viewer(last_out)
            print(f"已在浏览器中打开查看器：{page}")
        return 0
    if args.command == "view":
        if args.file is not None and not args.file.is_file():
            print(f"错误：找不到文件 {args.file}", file=sys.stderr)
            return 1
        page = open_viewer(args.file)
        print(f"已在浏览器中打开查看器：{page}")
        return 0
    if args.command == "props-import":
        report = import_table(args.table, args.inputs)
        print(report.to_text())
        print()
        print(report.report_error or f"导入报告：{import_report_path_for(args.table)}")
        return 0 if report.ok else 1
    try:
        if args.command == "props-export":
            print(export_table(args.inputs, args.output).to_text())
            return 0
        if args.command == "merge":
            report = bpmn_to_graphml(args.inputs, args.output)
            print(f"已写出 {args.output}（{len(report.groups)} 组同名合并，"
                  f"{len(report.expansions)} 个子流程展开）")
            print(f"合并报告：{report_path_for(args.output)}")
            warnings = report.warnings
        else:
            warnings = graphml_to_bpmn(args.input, args.merged, args.split)
            if args.merged:
                print(f"已写出合并文件 {args.merged}")
            if args.split:
                print(f"已拆分到文件夹 {args.split}")
    except (BpmnReadError, GraphmlReadError, MergeError, PropTableError, TableError,
            OSError) as e:
        print(f"错误：{e}", file=sys.stderr)
        return 1
    for w in warnings:
        print(f"警告：{w}")
    return 0
