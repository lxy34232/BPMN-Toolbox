import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = process.argv[2] ? path.resolve(process.argv[2]) : path.join(here, 'schema.json');
const supportDir = path.dirname(schemaPath);
const out = path.dirname(supportDir);
const data = JSON.parse(await fs.readFile(schemaPath, 'utf8'));
const outputStem = data.output_stem ?? 'DOORS模块完整字段模板_v0.4';
const wb = Workbook.create();
const col = n => { let s=''; while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s; };
const sheets = [];
const sheetMeta = new Map();

function makeSheet(name,title,headers,rows,widths,{subtitle='',fontSize=11}={}) {
  const s=wb.worksheets.add(name); sheets.push(s);
  const last=col(headers.length), end=rows.length+5;
  sheetMeta.set(name,{last,end});
  s.showGridLines=false;
  s.getRange(`A1:${last}${end}`).format.font={name:'Arial',size:fontSize,color:'#202C3B'};
  s.getRange(`A1:${last}${end}`).format.verticalAlignment='center';
  s.getRange('A2').values=[[title]];
  s.getRange('A2').format.font={name:'Arial',size:15,bold:true,color:'#183E67'};
  s.getRange(`A3:${last}3`).format.borders={bottom:{style:'thin',color:'#91A7BD'}};
  if(subtitle){s.getRange('A4').values=[[subtitle]];s.getRange('A4').format.font={italic:true,color:'#526575'};}
  s.getRange(`A5:${last}5`).values=[headers];
  s.getRange(`A5:${last}5`).format={fill:'#234B73',font:{name:'Arial',size:fontSize,bold:true,color:'#FFFFFF'},horizontalAlignment:'center',verticalAlignment:'center',rowHeight:28,wrapText:true};
  s.getRange(`A5:${last}5`).format.borders={insideVertical:{style:'thin',color:'#FFFFFF'}};
  if(rows.length) s.getRange(`A6:${last}${end}`).values=rows;
  for(let i=0;i<headers.length;i++)s.getRange(`${col(i+1)}1:${col(i+1)}${end}`).format.columnWidth=widths[i]??20;
  s.getRange(`A6:${last}${end}`).format.wrapText=true;
  s.getRange(`A6:${last}${end}`).format.verticalAlignment='top';
  for(let i=0;i<rows.length;i++){
    let lines=1;
    for(let j=0;j<headers.length;j++){
      const value=String(rows[i][j]??'');
      const units=[...value].reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0);
      const capacity=Math.max(6,(widths[j]??20)-2);
      lines=Math.max(lines,Math.ceil(units/capacity));
    }
    const r=i+6;
    s.getRange(`A${r}:${last}${r}`).format.rowHeight=Math.max(28,18*lines+10);
    if(i%2===1)s.getRange(`A${r}:${last}${r}`).format.fill='#F2F5F9';
  }
  s.freezePanes.freezeRows(5);
  if(headers.length>5)s.freezePanes.freezeColumns(2);
  const t=s.tables.add(`A5:${last}${end}`,true,`Table${sheets.length}`);
  t.showFilterButton=true;
  return s;
}

let guide;
if(data.summary){
  const introRows=[...data.summary,...data.intro.map(([a,b])=>[a,b,''])];
  introRows.push(['资料依据',data.sources.map(s=>s[0]+'：'+s[1]).join('\n'),'']);
  guide=makeSheet('优化概览','DOORS 完整字段模板 优化版',['项目','结果或内容','口径与说明'],introRows,[32,92,95]);
}else{
  const introRows=data.intro.map(([a,b])=>[a,b]);
  introRows.push(['字段总量',`${data.counts.fields}行字段定义（含各模块展开的公共字段）；${data.modules.length}个正式模块模板；${data.links.length}类原生链接。`]);
  introRows.push(['原文映射',`${data.counts.nodes}个有名业务节点，${data.counts.io_rows}条输入输出引用，逐项保留原文与节点ID。`]);
  introRows.push(['资料依据',data.sources.map(s=>s[0]+'：'+s[1]).join('\n')]);
  guide=makeSheet('使用说明','DOORS 完整字段模板',['项目','说明'],introRows,[24,112]);
}
guide.tabColor='#183E67';

const catalog=makeSheet('模块总览','正式模块与对象粒度',['模块','模块名称','对象粒度','对象类型','自定义字段数','流程依据'],data.modules.map(m=>[m.id,m.name,m.grain,m.types,m.fields.length,m.source]),[10,31,66,70,18,62]);
catalog.tabColor='#46749A';

for(const m of data.modules){
  const names={'M01':'需求','M02':'大纲','M03':'规划','M04':'修订意见','M05':'指南','M06':'项目台账','M07':'实施评估','M08':data.summary?'资料索引':'资料控制索引','M09':'业务控制记录'};
  const sheetName=m.id+'_'+names[m.id];
  makeSheet(sheetName,`${m.id} ${m.name}`,
    ['字段编码','字段名','字段层级','数据类型','适用对象','必填性','取值与校验规则','流程依据'],
    m.fields.map(f=>[f.code,f.name,f.scope,f.type,f.applies,f.required,f.rule,f.source]),
    [15,30,16,27,35,16,88,64],
    {subtitle:data.summary?'最终自定义字段全集；原生字段单列，按对象类型填写。':'完整字段全集；系统内置项不重复创建，业务字段按对象类型填写。'});
}
if(data.contracts)makeSheet('对象填写规则','按对象类型填写的内容契约',['模块','对象类型','必需内容','关联与处理规则'],data.contracts,[12,32,90,115]);
if(data.native)makeSheet('原生能力','复用系统字段与配置能力',['信息','原生载体','使用方式'],data.native,[42,32,118]);
if(data.views)makeSheet('派生视图','从权威数据生成的只读视图',['编号','视图名称','权威来源','生成与判断规则'],data.views,[12,42,75,118]);
makeSheet('链接规则','原生链接模块与配对规则',
 ['编码','链接模块名称','源对象','目标对象','基数','约束与判定','流程依据'],data.links,[12,24,52,58,16,95,36]);
makeSheet('配置规则','数据填报与发布规则',['规则编号','主题','配置与校验要求'],data.rules,[14,26,120]);
makeSheet('基线组合','协调基线与发布用途',['发布用途','建议纳入模块','要求'],data.baseline_sets,[30,90,100]);
if(data.disposition)makeSheet('旧字段去向','原始字段逐项配置对照',['原模块','原字段编码','原字段名','处理方式','优化后位置','处理理由'],data.disposition,[12,18,35,25,115,85]);
makeSheet('输入输出映射','BPMN v0.4 输入输出原文映射',
 ['节点序号','BPMN节点ID','来源流程','步骤名称','方向','输入输出原文','模板归属'],data.mapping,[13,55,32,56,12,65,105]);

wb.recalculate();
console.log((await wb.inspect({kind:'table',range:'M03_规划!A5:H10',include:'values',tableMaxRows:6,tableMaxCols:8,maxChars:2600})).ndjson);
console.log((await wb.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!',options:{useRegex:true,maxResults:20},summary:'final error scan',maxChars:1000})).ndjson);
const xlsx=await SpreadsheetFile.exportXlsx(wb);
await xlsx.save(path.join(out,outputStem+'.xlsx'));
for(const s of sheets){
  const meta=sheetMeta.get(s.name);
  const maxcol=s.name.startsWith('M')?'G':meta.last;
  const preview=await wb.render({sheetName:s.name,range:`A2:${maxcol}${Math.min(meta.end,10)}`,scale:1,format:'png'});
  await fs.writeFile(path.join(supportDir,`preview_${s.name}.png`),new Uint8Array(await preview.arrayBuffer()));
  if(s.name.startsWith('M')){
    const start=data.summary?10:40;
    const detail=await wb.render({sheetName:s.name,range:`A${start}:G${Math.min(meta.end,start+7)}`,scale:1,format:'png'});
    await fs.writeFile(path.join(supportDir,`detail_${s.name}.png`),new Uint8Array(await detail.arrayBuffer()));
  }
}
console.log(JSON.stringify({file:path.join(out,outputStem+'.xlsx'),sheets:sheets.map(s=>s.name),fields:data.counts.fields}));
