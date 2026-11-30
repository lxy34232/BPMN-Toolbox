import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile, Workbook } from '@oai/artifact-tool';

const support = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.dirname(support);
const sourceFile = path.join(path.dirname(outputDir), 'doors_v04_simple_20261118', 'DOORS模块字段模板_v0.4_简版.xlsx');
const source = await SpreadsheetFile.importXlsx(await FileBlob.load(sourceFile));
const workbook = Workbook.create();
const sheet = workbook.worksheets.add('合并汇总');
sheet.showGridLines = false;

const widths = [22, 32, 25, 34, 71];
const sections = source.worksheets.items.map((original, index) => {
  const range = original.getUsedRange();
  const values = original.getRange(`A1:E${range.rowIndex + range.rowCount}`).values;
  while (values.length && values.at(-1).every(value => value == null || value === '')) values.pop();
  const guide = index === 0;
  return {
    name: original.name, values, guide,
    tableName: original.tables.items[0].name,
    headerRow: guide ? 5 : 7, lastTableRow: guide ? 14 : values.length,
  };
});

const lastRow = sections.reduce((sum, section) => sum + section.values.length, 0);
sheet.getRange(`A1:E${lastRow}`).format.font = {name: 'Arial', size: 11, color: '#202C3B'};
sheet.getRange(`A1:E${lastRow}`).format.verticalAlignment = 'center';
for (const [i, width] of widths.entries()) {
  const letter = String.fromCharCode(65 + i);
  sheet.getRange(`${letter}1:${letter}${lastRow}`).format.columnWidth = width;
}

function displayUnits(value) {
  return [...String(value ?? '')].reduce((n, ch) => n + (ch.codePointAt(0) > 255 ? 2 : 1), 0);
}

function bodyHeight(row) {
  const lineCount = Math.max(...row.map((value, i) => Math.ceil(displayUnits(value) / (widths[i] - 3))));
  return Math.max(25, 15 * lineCount + 8);
}

let offset = 0;
const manifest = [];
for (const section of sections) {
  const end = offset + section.values.length;
  const header = offset + section.headerRow;
  const titleRow = offset + 2;
  sheet.getRange(`A${offset + 1}:E${end}`).values = section.values;
  sheet.getRange(`A${titleRow}:E${titleRow}`).merge();
  sheet.getRange(`A${titleRow}:E${titleRow}`).format = {
    font: {name: 'Arial', size: 15, bold: true, color: '#183E67'}, rowHeight: 29,
  };
  sheet.getRange(`A${offset + 3}:E${offset + 3}`).format.borders = {bottom: {style: 'thin', color: '#91A7BD'}};
  for (const noteRow of section.guide ? [4, 17, 18, 19, 20, 21, 22, 23, 24] : [4, 5]) {
    const line = offset + noteRow;
    const area = sheet.getRange(`A${line}:E${line}`);
    area.merge();
    area.format.wrapText = true;
    area.format.rowHeight = 23;
    if (section.guide && noteRow > 4 && noteRow % 2 === 1) area.format.fill = '#F2F6FA';
    if (!section.guide) area.format.font = {name: 'Arial', size: 11, color: '#466078'};
  }

  const endCol = section.guide ? 'D' : 'E';
  const tableEnd = offset + section.lastTableRow;
  const table = sheet.tables.add(`A${header}:${endCol}${tableEnd}`, true, section.tableName);
  table.style = 'TableStyleMedium2';
  table.showFilterButton = false;
  sheet.getRange(`A${header}:${endCol}${header}`).format = {
    fill: '#234B73', font: {name: 'Arial', size: 11, bold: true, color: '#FFFFFF'},
    verticalAlignment: 'center', horizontalAlignment: 'center', rowHeight: 25,
  };
  for (let r = header + 1; r <= tableEnd; r++) {
    const area = sheet.getRange(`A${r}:${endCol}${r}`);
    area.format.wrapText = true;
    area.format.rowHeight = bodyHeight(section.values[r - offset - 1]);
  }
  manifest.push({sheet: section.name, offset, lastRow: end, table: section.tableName});
  offset = end;
}
sheet.freezePanes.freezeRows(2);
workbook.recalculate();
const check = await workbook.inspect({kind: 'table', range: '合并汇总!A2:E7', include: 'values', tableMaxRows: 6, tableMaxCols: 5, maxChars: 1200});
console.log(check.ndjson);
const file = await SpreadsheetFile.exportXlsx(workbook);
await file.save(path.join(outputDir, 'DOORS模块字段模板_v0.4_简版（单表合并）.xlsx'));
await fs.writeFile(path.join(support, 'section_offsets.json'), JSON.stringify(manifest, null, 2));
for (const [idx, block] of manifest.entries()) {
  const preview = await workbook.render({sheetName: sheet.name, range: `A${block.offset + 2}:E${block.lastRow}`, scale: 1, format: 'png'});
  await fs.writeFile(path.join(support, `preview_${idx}.png`), new Uint8Array(await preview.arrayBuffer()));
}
console.log(JSON.stringify({sourceSheets: manifest.length, resultSheets: 1, rows: lastRow}));
