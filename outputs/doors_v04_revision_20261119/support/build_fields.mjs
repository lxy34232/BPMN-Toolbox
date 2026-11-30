import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

const support = path.dirname(fileURLToPath(import.meta.url));
const out = path.dirname(support);
const stem = 'DOORS模块字段模板_v0.4_简版（修订）';
const workbook = Workbook.create();
const pages = [];

const commonFields = [
  ['ID', '系统自带', '对象', '系统生成', 'DOORS Object Identifier。直接复用现有 ID 列。'],
  ['Object Number', '系统自带', '对象', '系统生成', 'DOORS 层级编号，例如 2.1。用于章节定位，调整结构后可能变化。'],
  ['Object Text', '系统自带', '对象', '有正文时填写', '保存业务正文、结论或原文。目标值、单位和评价要求直接写在正文中。'],
  ['Object Heading', '系统自带', '对象', '有标题时填写', '保存章节标题或条目名称。与 Object Text 可在 DOORS 主列中一起显示。'],
  ['追溯查询标识', '字符串', '对象', '选填', '默认留空，纳入追溯查询。仅对无需参加追溯的对象填写大写 N。'],
];

const planningCycle = ['规划周期', '字符串', '模块', '必填', '每个模块实例填写一次，例如 2026–2030。同一规划的需求和规划模块应一致。'];

// Preserve the existing business module boundaries while replacing the field sets.
const modules = [
  {
    tab: 'M01_需求', name: '科技规划需求（政策文本）',
    object: '一项有独立业务含义的需求对应一个对象。',
    example: '被大纲承接的需求留空。来源文件中的纯背景说明填 N。',
    extra: [
      ['优先级', '单选枚举', '对象', '需求条目必填', 'P1 高／P2 中／P3 低。只有实际业务需求条目填写，纯标题或背景说明留空。'],
      planningCycle,
      ['备注', '文本', '对象', '选填', '记录必要的补充说明，例如暂不纳入的理由或适用边界。'],
    ],
  },
  {
    tab: 'M02_大纲', name: '科技规划大纲',
    object: '按原生层级维护章节和大纲条目。方向、目标和任务概要写入正文。',
    example: '承接需求的大纲条目留空。仅用于排版的章节标题填 N。', extra: [],
  },
  {
    tab: 'M03_规划', name: '科技发展规划',
    object: '目标、指标和重点任务分别建对象。保留完整正文和章节层级。',
    example: '需要追溯的目标、指标、年度任务或历史问题留空。纯历史回顾填 N。', extra: [planningCycle],
  },
  {
    tab: 'M04_修订意见', name: '修订意见',
    object: '一条可独立处理的意见对应一个对象。标题简述事项，正文保留意见及依据。',
    example: '需要追查影响对象和处理结果的意见留空。重复转发或一般说明填 N。', extra: [],
  },
  {
    tab: 'M05_指南', name: '科研项目指南',
    object: '一条可独立申报的指南条目对应一个对象。年度由模块名称标明。',
    example: '承接规划任务或被项目落实的指南条目留空。一般申报说明填 N。', extra: [],
  },
  {
    tab: 'M06_项目台账', name: '科研项目台账',
    object: '一个科研项目对应一个对象。项目名称用标题，项目内容及情况写入正文。',
    example: '需要追溯指南、规划任务或评估结果的项目留空。纯目录对象填 N。',
    extra: [['项目编号', '字符串', '对象', '项目条目必填', '使用源项目系统或正式立项台账编号。用于项目对账及重复检查。']],
  },
  {
    tab: 'M07_实施评估', name: '规划实施评估',
    object: '一个评估批次作为父对象。可独立追溯的评估事实及建议置于批次下。',
    example: '关联具体规划任务、指标或项目的评估事实留空。目录和通用说明填 N。',
    extra: [
      ['评估类型', '单选枚举', '批次对象', '评估批次必填', '年度／中期／总结。按批次填写一次。'],
      ['评估期间', '字符串', '批次对象', '评估批次必填', '建议统一写成 YYYY-MM-DD 至 YYYY-MM-DD。批次下的明细沿用该期间。'],
    ],
  },
];

const fieldHeaders = ['字段名称', '数据类型', '配置位置', '填写要求', '填写与取值说明'];
const totalCustom = modules.reduce((sum, module) => sum + 1 + module.extra.length, 0);

function formatTable(sheet, startRow, headers, rows, widths, tableName) {
  const endColumn = String.fromCharCode(64 + headers.length);
  const endRow = startRow + rows.length;
  sheet.getRange(`A${startRow}:${endColumn}${endRow}`).values = [headers, ...rows];
  const table = sheet.tables.add(`A${startRow}:${endColumn}${endRow}`, true, tableName);
  table.style = 'TableStyleMedium2';
  table.showFilterButton = false;
  const header = sheet.getRange(`A${startRow}:${endColumn}${startRow}`);
  header.format = {fill: '#234B73', font: {name: 'Arial', size: 11, bold: true, color: '#FFFFFF'},
    verticalAlignment: 'center', horizontalAlignment: 'center', rowHeight: 25};
  for (const [index, row] of rows.entries()) {
    const r = startRow + index + 1;
    const range = sheet.getRange(`A${r}:${endColumn}${r}`);
    range.format.wrapText = true;
    range.format.verticalAlignment = 'center';
    const lines = Math.max(...row.map((value, col) => {
      const units = [...String(value)].reduce((count, ch) => count + (ch.codePointAt(0) > 255 ? 2 : 1), 0);
      return Math.ceil(units / (widths[col] - 3));
    }));
    range.format.rowHeight = Math.max(26, 15 * lines + 8);
  }
  return endRow;
}

function makePage(name, title, widths, lastRow) {
  const sheet = workbook.worksheets.add(name);
  const endColumn = String.fromCharCode(64 + widths.length);
  sheet.showGridLines = false;
  sheet.getRange(`A1:${endColumn}${lastRow}`).format.font = {name: 'Arial', size: 11, color: '#202C3B'};
  for (const [index, width] of widths.entries()) {
    const column = String.fromCharCode(65 + index);
    sheet.getRange(`${column}1:${column}${lastRow}`).format.columnWidth = width;
  }
  sheet.getRange(`A2:${endColumn}2`).merge();
  sheet.getRange('A2').values = [[title]];
  sheet.getRange('A2').format = {font: {name: 'Arial', size: 16, bold: true, color: '#183E67'}, rowHeight: 29};
  sheet.getRange(`A3:${endColumn}3`).format.borders = {bottom: {style: 'thin', color: '#91A7BD'}};
  pages.push({sheet, endColumn, lastRow});
  return sheet;
}

const guideWidths = [15, 35, 42, 68];
const guide = makePage('使用说明', 'DOORS 模块字段模板 v0.4 简版修订', guideWidths, 22);
guide.tabColor = '#183E67';
guide.getRange('A4:D4').merge();
guide.getRange('A4').values = [[`${modules.length} 个模块各有一套最终字段。共 ${totalCustom} 个自定义配置项，按模块分别计数。`]];
guide.getRange('A4').format.rowHeight = 22;
formatTable(guide, 5, ['模块', '名称', '共用字段以外的字段', '对象粒度'],
  modules.map(module => [module.tab.split('_')[0], module.name, module.extra.map(field => field[0]).join('、') || '—', module.object]),
  guideWidths, 'ModuleIndex');

const guideNotes = [
  '追溯范围  追溯查询标识为选填。留空表示纳入。填写大写 N 表示排除。其他值提示校验问题，不能作为排除依据。',
  '查询路径  仅排除标 N 的对象及其相关边，包括作为中间节点的情况。标识不继承，上级章节填 N 不影响下级对象。',
  '关系规则  业务关系沿用 DOORS 原生链接。查询保留两端均在范围内的实际关系，不跨越被过滤的对象补链。',
  '图节点键  使用源数据库、稳定模块标识和对象 Absolute Number 的组合。若同时保存多个基线，再加入基线标识。由导出程序带出这些元数据。',
  '过滤示例  纯历史回顾填 N。回顾中的结论若作为新需求的依据，可独立成条并留空。',
  '同步规则  图数据库同步标识及相关关系的查询范围。DOORS 保留正文和原生链接。',
  '业务依据  从科技需求到科技指南发布v0.4.bpmn 及本次修订后的数据管理规范。',
  '系统依据  IBM DOORS 9.7.2 DXL Reference Manual 中的 identifier 与 number 定义，以及 IBM 关于 Object Heading 和 Object Text 的说明。',
];
for (const [index, line] of guideNotes.entries()) {
  const row = index + 15;
  guide.getRange(`A${row}:D${row}`).merge();
  const cell = guide.getRange(`A${row}`);
  cell.values = [[line]];
  cell.format.wrapText = true;
  cell.format.rowHeight = 26;
  cell.format.verticalAlignment = 'center';
  if (index % 2 === 0) guide.getRange(`A${row}:D${row}`).format.fill = '#F2F6FA';
}

const fieldWidths = [25, 16, 16, 24, 85];
for (const module of modules) {
  const rows = [...commonFields, ...module.extra];
  const sheet = makePage(module.tab, `${module.tab.split('_')[0]} ${module.name}`, fieldWidths, 8 + rows.length);
  for (const [row, line] of [[4, module.object], [5, module.example]]) {
    sheet.getRange(`A${row}:E${row}`).merge();
    sheet.getRange(`A${row}`).values = [[line]];
    sheet.getRange(`A${row}`).format = {font: {name: 'Arial', size: 11, color: '#466078'}, rowHeight: 22};
  }
  formatTable(sheet, 7, fieldHeaders, rows, fieldWidths, `Fields${module.tab.slice(1, 3)}`);
  sheet.freezePanes.freezeRows(7);
}

workbook.recalculate();
console.log((await workbook.inspect({kind: 'table', range: 'M01_需求!A7:E15', include: 'values', tableMaxRows: 9, tableMaxCols: 5, maxChars: 3000})).ndjson);
console.log((await workbook.inspect({kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!', options: {useRegex: true, maxResults: 10}, maxChars: 500})).ndjson);
for (const [index, {sheet, endColumn, lastRow}] of pages.entries()) {
  const preview = await workbook.render({sheetName: sheet.name, range: `A2:${endColumn}${lastRow}`, scale: 1, format: 'png'});
  await fs.writeFile(path.join(support, `preview_${index}.png`), new Uint8Array(await preview.arrayBuffer()));
}
const file = await SpreadsheetFile.exportXlsx(workbook);
await file.save(path.join(out, `${stem}.xlsx`));
console.log(JSON.stringify({modules: modules.length, fieldsPerModule: modules.map(module => commonFields.length + module.extra.length), totalCustom}));
