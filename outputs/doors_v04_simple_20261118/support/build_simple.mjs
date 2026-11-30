import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

const support = path.dirname(fileURLToPath(import.meta.url));
const out = path.dirname(support);
const stem = 'DOORS模块字段模板_v0.4_简版';
const workbook = Workbook.create();
const pages = [];

const commonFields = [
  ['ID', '系统自带', '对象', '系统生成', 'DOORS Object Identifier。直接复用现有 ID 列。'],
  ['Object Number', '系统自带', '对象', '系统生成', 'DOORS 层级编号，例如 2.1。用于章节定位，调整结构后可能变化。'],
  ['Object Text', '系统自带', '对象', '有正文时填写', '保存业务正文、结论或原文。目标值、单位和评价要求直接写在正文中。'],
  ['Object Heading', '系统自带', '对象', '有标题时填写', '保存章节标题或条目名称。与 Object Text 可在 DOORS 主列中一起显示。'],
  ['追溯查询标识', '单选枚举', '对象', '必填', '是／否，默认否。需要出现在业务追溯路径中的条目标为是。纯背景、目录和说明性段落标为否。'],
];

// Preserve the existing business module boundaries while replacing the field sets.
const modules = [
  {
    tab: 'M01_需求', name: '科技规划需求（政策文本）',
    object: '一项有独立业务含义的需求对应一个对象。',
    example: '需要被大纲承接的需求标是。来源文件中的纯背景说明标否。',
    extra: [
      ['优先级', '单选枚举', '对象', '需求条目必填', 'P1 高／P2 中／P3 低。只有实际业务需求条目填写，纯标题或背景说明留空。'],
      ['规划周期', '字符串', '模块', '必填', '按规划周期建模块时，每个实例填写一次，例如 2026–2030。导出时可随对象记录带出。'],
      ['备注', '文本', '对象', '选填', '记录必要的补充说明，例如暂不纳入的理由或适用边界。'],
    ],
  },
  {
    tab: 'M02_大纲', name: '科技规划大纲',
    object: '按原生层级维护章节和大纲条目。方向、目标和任务概要写入正文。',
    example: '承担需求或被规划承接的大纲条目标是。仅用于排版的章节标题标否。', extra: [],
  },
  {
    tab: 'M03_规划', name: '科技发展规划',
    object: '目标、指标和重点任务分别建对象。保留完整正文和章节层级。',
    example: '需要追溯的目标、指标、年度任务或有明确来源的问题标是。纯历史回顾标否。', extra: [],
  },
  {
    tab: 'M04_修订意见', name: '修订意见',
    object: '一条可独立处理的意见对应一个对象。标题简述事项，正文保留意见及依据。',
    example: '需要追查影响对象和处理结果的意见标是。重复转发或一般说明标否。', extra: [],
  },
  {
    tab: 'M05_指南', name: '科研项目指南',
    object: '一条可独立申报的科研指南对应一个对象。研究内容和成果要求写入正文。',
    example: '承接规划任务或被科研项目落实的指南条目标是。一般申报说明标否。',
    extra: [['指南年度', '整数', '模块', '必填', '按年度建模块时填写一次，例如 2027。用于按年度筛选指南。']],
  },
  {
    tab: 'M06_项目台账', name: '科研项目台账',
    object: '一个科研项目对应一个对象。项目名称用标题，项目内容及情况写入正文。',
    example: '需要追溯指南、规划任务或评估结果的项目标是。纯目录对象标否。',
    extra: [['项目编号', '字符串', '对象', '项目条目必填', '使用源项目系统或正式立项台账编号。用于项目对账及重复检查。']],
  },
  {
    tab: 'M07_实施评估', name: '规划实施评估',
    object: '一个评估批次作为父对象。可独立追溯的评估事实及建议置于批次下。',
    example: '关联具体规划任务、指标或项目的评估事实标是。报告目录和通用说明标否。',
    extra: [
      ['评估类型', '单选枚举', '批次对象', '评估批次必填', '年度／中期／总结。按批次填写一次。'],
      ['评估期间', '字符串', '批次对象', '评估批次必填', '建议统一写成 YYYY-MM-DD 至 YYYY-MM-DD。批次下的明细沿用该期间。'],
    ],
  },
  {
    tab: 'M08_资料索引', name: '资料索引',
    object: '一份来源资料的一个版本对应一个对象。标题写资料名，正文写版本或摘要。',
    example: '作为需求或决定依据且需要在图中打开的资料标是。未被引用的参考资料可标否。',
    extra: [['资料位置', '字符串', '对象', '资料条目必填', '可定位具体资料版本的受控链接或归档路径。']],
  },
  {
    tab: 'M09_业务控制记录', name: '业务活动与控制记录',
    object: '一次有独立留痕价值的处理、决定、复核或引用对应一个对象。',
    example: '需要回查的批准、处理或版本引用标是。日常操作说明标否。', extra: [],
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
const guide = makePage('使用说明', 'DOORS 模块字段模板 v0.4 简版', guideWidths, 24);
guide.tabColor = '#183E67';
guide.getRange('A4:D4').merge();
guide.getRange('A4').values = [[`9 个模块各有一套最终字段。共 ${totalCustom} 个自定义配置项，按模块分别计数。`]];
guide.getRange('A4').format.rowHeight = 22;
formatTable(guide, 5, ['模块', '名称', '共用字段以外的字段', '对象粒度'],
  modules.map(module => [module.tab.split('_')[0], module.name, module.extra.map(field => field[0]).join('、') || '—', module.object]),
  guideWidths, 'ModuleIndex');

const guideNotes = [
  '追溯范围  标识为“是”的对象进入业务追溯查询。空值按待确认处理，确认前与“否”一样排除在业务追溯范围外。',
  '查询路径  路径中的节点均应满足“是”。有正文的业务对象可标“是”，即便其上级章节标题标“否”。有业务意义的中间对象也要标“是”。',
  '关系规则  需求、大纲、规划、指南、项目和评估之间的关系继续沿用 DOORS 原生链接。查询保留两端均符合范围的实际链接，不能跨过被过滤的对象补造关系。',
  '图节点键  使用源数据库、稳定模块标识和对象 Absolute Number 的组合。若同时保存多个基线，再加入基线标识。由导出程序带出这些元数据。',
  '过滤示例  “上一周期成果回顾”通常标“否”。如果回顾中的某项结论是新需求的依据，应拆成独立对象并标“是”。',
  '原始版本  DOORS 中完整保留正文及原生关系。标识变化后同步更新图中的查询范围和相关关系。',
  '业务依据  从科技需求到科技指南发布v0.4.bpmn 及 DOORS模块完整字段模板_v0.4_优化版.xlsx。',
  '系统依据  IBM DOORS 9.7.2 DXL Reference Manual 中的 identifier 与 number 定义，以及 IBM 关于 Object Heading 和 Object Text 的说明。',
];
for (const [index, line] of guideNotes.entries()) {
  const row = index + 17;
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
