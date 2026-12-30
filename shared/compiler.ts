/**
 * Zero-config Local Semantic Intent & Structured Data Compiler + In-Place Morph Engine.
 *
 * Works 100% locally with zero API keys:
 *  - Auto-parses pasted CSV / TSV / JSON arrays / Markdown tables into full interactive A2UI dashboards.
 *  - Compiles natural-language intents across decision matrices, financial simulators, kanban planners,
 *    metric/experiment labs, and arbitrary general tasks.
 *  - Performs real structural in-place morphs on any existing MorphAppSpec while preserving user data.
 */

import {
  ChartType,
  CollectionDef,
  ComparisonOperator,
  FieldDef,
  FieldType,
  FilterOperator,
  MorphAppSpec,
  SurfaceNode,
  ThemeAccent,
  asIdentifier,
  deepClone,
  isNumericFieldType,
  isoNow,
  newSpecId,
  normalizeRecordForCollection,
  validateAndNormalizeAppSpec,
} from './a2ui';
import { computeSpecDiffPatches, type SurfacePatchOp } from './agui';
import { parseFormula, toNumberOrNull } from './formula';

/* ------------------------------------------------------------------ */
/* Curated Starter Scenarios                                           */
/* ------------------------------------------------------------------ */

export interface StarterScenario {
  id: string;
  badge: string;
  title: string;
  description: string;
  intent: string;
  rawData?: string;
}

export const SAMPLE_SAAS_CSV = `工具名称,月费(USD),团队席位,AI能力评分,安全合规,当前状态
Linear,160,20,88,SOC2,评估中
Notion AI,320,20,91,SOC2,已采购
Cursor Business,800,20,96,SOC2,已采购
Figma Org,900,20,84,ISO27001,评估中
Vercel Pro,240,12,86,SOC2,已采购
Retool Team,560,15,79,SOC2,待对比`;

export const STARTER_SCENARIOS: StarterScenario[] = [
  {
    id: 'offer-decision',
    badge: '多维决策矩阵',
    title: 'Offer / 方案加权评分器',
    description: '实时拖动薪资、成长、WLB、通勤权重滑块，动态重算加权总分与排名柱状图。',
    intent: '比较 4 个工作 Offer（总包薪资、技术成长、WLB 平衡、通勤与城市）的加权评分决策器',
  },
  {
    id: 'compound-sim',
    badge: '财务推演模拟',
    title: '个人复利与现金流推演器',
    description: '滑块驱动初始本金、月定投、年化收益率、通胀率与年限，实时绘制名义与真实购买力曲线。',
    intent: '生成一个个人长期复利投资与通胀折现推演模拟器，可调节本金、月投入、年化收益与年限',
  },
  {
    id: 'sprint-kanban',
    badge: '可交互看板',
    title: '14 天冲刺任务看板',
    description: '支持待办/进行中/已完成一键流转、优先级筛选、进度 KPI 实时联动与快速新建任务。',
    intent: '创建一个 14 天产品发布与学习冲刺任务看板，包含任务状态流转、优先级筛选和完成率统计',
  },
  {
    id: 'csv-instant-app',
    badge: '原始数据即时成表',
    title: '粘贴 SaaS 报价 CSV 即时成表',
    description: '自动推断字段类型（货币/评分/状态），零配置生成 KPI、可视化图表与可编辑数据表。',
    intent: '把这份团队 SaaS 工具采购报价 CSV 变成一个可对比、可筛选、可编辑的采购决策仪表盘',
    rawData: SAMPLE_SAAS_CSV,
  },
  {
    id: 'okr-tracker',
    badge: 'OKR 目标进度',
    title: '季度 OKR 与关键结果追踪',
    description: '融合进度条列表、SUM_WHERE 达标统计、目标基线滑块与可视化图表，实时掌握核心里程碑。',
    intent: '创建一个 Q1 产品研发 OKR 目标进度与关键结果追踪面板',
  },
  {
    id: 'budget-ledger',
    badge: '预算与成本台账',
    title: '项目 / 活动预算与支出台账',
    description: '预算上限滑块联动超支预警、已执行/待审批分类合计与环形占比分析，支持随手记一笔。',
    intent: '创建一个团队产品发布会活动预算与支出明细台账',
  },
  {
    id: 'roadmap-timeline',
    badge: '甘特时间轴',
    title: '产品发布路线图与甘特排期',
    description: '可视化里程碑甘特时间轴、按负责人分组透视汇总、点击联动筛选与进度实时跟踪。',
    intent: '创建一个 Q2 产品发布路线图与里程碑甘特时间轴排期表，包含负责人分组汇总和进度追踪',
  },
  {
    id: 'ai-benchmark-quadrant',
    badge: '二维象限评测',
    title: 'AI 模型性价比二维象限评测',
    description: '二维散点象限图直观定位高质低价区，融合“成本/延迟越低越优”反向决策矩阵与分层透视。',
    intent: '做一个主流 AI 大模型成本、延迟与质量评分的二维象限对比评测台',
  },
];

/* ------------------------------------------------------------------ */
/* Structured Data Parser (CSV / TSV / JSON / Markdown Table)          */
/* ------------------------------------------------------------------ */

export interface ParsedTableData {
  format: 'json' | 'markdown' | 'tsv' | 'csv';
  headers: string[];
  rows: Array<Record<string, unknown>>;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseStructuredData(raw: string): ParsedTableData | null {
  const text = raw.replace(/^\uFEFF/, '').trim();
  if (!text) return null;

  // 1. JSON array of objects
  if (text.startsWith('[') || text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as any).data)
          ? (parsed as any).data
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as any).items)
            ? (parsed as any).items
            : null;
      if (arr && arr.length > 0 && arr.every((x: any) => x && typeof x === 'object' && !Array.isArray(x))) {
        const headerSet = new Set<string>();
        for (const item of arr) {
          for (const key of Object.keys(item)) headerSet.add(key);
        }
        const headers = Array.from(headerSet);
        if (headers.length >= 1) {
          return { format: 'json', headers, rows: arr };
        }
      }
    } catch {
      // fall through
    }
  }

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;

  // 2. Markdown table
  if (lines[0].includes('|') && lines[1].includes('|') && /^\|?[\s:-]+\|/.test(lines[1])) {
    const parseMdRow = (line: string) =>
      line
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
    const headers = parseMdRow(lines[0]).filter(Boolean);
    if (headers.length >= 2) {
      const rows: Array<Record<string, unknown>> = [];
      for (const line of lines.slice(2)) {
        if (!line.includes('|')) continue;
        const cells = parseMdRow(line);
        const obj: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          obj[h] = cells[idx] ?? '';
        });
        rows.push(obj);
      }
      if (rows.length > 0) return { format: 'markdown', headers, rows };
    }
  }

  // 3. TSV or CSV (comma or semicolon)
  const tabCount = (lines[0].match(/\t/g) ?? []).length;
  const commaCount = (lines[0].match(/,/g) ?? []).length;
  const semiCount = (lines[0].match(/;/g) ?? []).length;
  const delimiter =
    tabCount >= 1 && tabCount >= commaCount && tabCount >= semiCount
      ? '\t'
      : commaCount >= 1
        ? ','
        : semiCount >= 1
          ? ';'
          : null;
  if (!delimiter) return null;

  const headers = splitDelimitedLine(lines[0], delimiter).filter(Boolean);
  if (headers.length < 2) return null;

  const rows: Array<Record<string, unknown>> = [];
  for (const line of lines.slice(1)) {
    const cells = splitDelimitedLine(line, delimiter);
    if (cells.length === 1 && !cells[0]) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      obj[h] = cells[idx] ?? '';
    });
    rows.push(obj);
  }
  if (!rows.length) return null;
  return { format: delimiter === '\t' ? 'tsv' : 'csv', headers, rows };
}

function inferFieldType(header: string, samples: unknown[]): { type: FieldType; options?: string[] } {
  const nonEmpty = samples.filter((s) => s !== null && s !== undefined && String(s).trim() !== '');
  if (!nonEmpty.length) return { type: 'text' };

  const headerLower = header.toLowerCase();
  const strings = nonEmpty.map((v) => String(v).trim());

  // Boolean check
  const boolTokens = new Set(['true', 'false', 'yes', 'no', '是', '否']);
  if (strings.every((s) => boolTokens.has(s.toLowerCase()))) {
    return { type: 'boolean' };
  }

  // Date check
  if (strings.every((s) => /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s))) {
    return { type: 'date' };
  }

  // Numeric / Currency / Percent check
  const numericHits = nonEmpty.filter((v) => toNumberOrNull(v) !== null).length;
  if (numericHits / nonEmpty.length >= 0.85) {
    const hasPercent = strings.some((s) => s.includes('%')) || /率|占比|percent|ratio|rate/i.test(headerLower);
    if (hasPercent) return { type: 'percent' };
    const hasCurrency =
      strings.some((s) => /[$¥￥€£]/.test(s)) ||
      /费|价|薪|成本|预算|金额|收入|支出|usd|cny|rmb|price|cost|budget|salary|revenue|mrr/i.test(headerLower);
    if (hasCurrency) return { type: 'currency' };
    return { type: 'number' };
  }

  // Status / Tag check (low cardinality categorical strings)
  const unique = Array.from(new Set(strings));
  if (/状态|阶段|status|stage|state/i.test(headerLower) || (unique.length >= 2 && unique.length <= 6 && nonEmpty.length >= 3 && unique.length < nonEmpty.length)) {
    const isStatus = /状态|阶段|status|stage|state/i.test(headerLower);
    return { type: isStatus ? 'status' : 'tag', options: unique };
  }

  return { type: 'text' };
}

function buildDataDrivenSpec(intent: string, table: ParsedTableData): MorphAppSpec {
  const usedIds = new Set<string>();
  const fields: FieldDef[] = table.headers.map((h, idx) => {
    let base = asIdentifier(h, `col_${idx + 1}`, false);
    let id = base;
    let c = 2;
    while (usedIds.has(id)) {
      id = `${base}_${c++}`;
    }
    usedIds.add(id);
    const samples = table.rows.map((r) => r[h]);
    const inferred = inferFieldType(h, samples);
    return {
      id,
      label: h,
      type: inferred.type,
      ...(inferred.options ? { options: inferred.options } : {}),
    };
  });

  const records = table.rows.map((row, idx) => {
    const mapped: Record<string, any> = { id: `row_${idx + 1}` };
    table.headers.forEach((h, i) => {
      mapped[fields[i].id] = row[h];
    });
    return mapped;
  });

  const collId = 'items';
  const labelField = fields.find((f) => f.type === 'text')?.id ?? fields[0].id;
  const numFields = fields.filter((f) => isNumericFieldType(f.type));
  const statusField = fields.find((f) => f.type === 'status' || f.type === 'tag');
  const primaryNum = numFields[0];
  const secondaryNum = numFields[1];

  const variables = primaryNum
    ? [
        {
          id: 'alert_threshold',
          label: `${primaryNum.label}预警阈值`,
          type: 'number' as const,
          value: Math.round(
            records.reduce((acc, r) => acc + (toNumberOrNull(r[primaryNum.id]) ?? 0), 0) /
              Math.max(1, records.length),
          ),
          min: 0,
          max: Math.max(
            100,
            Math.ceil(
              Math.max(...records.map((r) => toNumberOrNull(r[primaryNum.id]) ?? 0), 100) * 1.4,
            ),
          ),
          step: primaryNum.type === 'percent' ? 5 : 10,
          unit: primaryNum.type === 'currency' ? 'USD' : primaryNum.type === 'percent' ? '%' : '',
        },
      ]
    : [];

  const kpiItems: any[] = [
    {
      label: '记录总数',
      formula: `COUNT(${collId})`,
      format: 'number',
      unit: '条',
      tone: 'accent',
    },
  ];
  if (primaryNum) {
    kpiItems.push({
      label: `${primaryNum.label}合计`,
      formula: `SUM(${collId}, ${primaryNum.id})`,
      format: primaryNum.type === 'currency' ? 'currency' : primaryNum.type === 'percent' ? 'percent' : 'number',
      tone: 'info',
    });
    kpiItems.push({
      label: `${primaryNum.label}均值`,
      formula: `AVG(${collId}, ${primaryNum.id})`,
      format: primaryNum.type === 'currency' ? 'currency' : primaryNum.type === 'percent' ? 'percent' : 'number',
      tone: 'neutral',
    });
  }
  if (secondaryNum) {
    kpiItems.push({
      label: `${secondaryNum.label}最高`,
      formula: `MAX(${collId}, ${secondaryNum.id})`,
      format: secondaryNum.type === 'currency' ? 'currency' : secondaryNum.type === 'percent' ? 'percent' : 'number',
      tone: 'success',
    });
  } else if (statusField && statusField.options?.[0]) {
    kpiItems.push({
      label: `${statusField.options[0]}数量`,
      formula: `COUNT_WHERE(${collId}, ${statusField.id}, "${statusField.options[0]}")`,
      format: 'number',
      tone: 'success',
    });
  }

  const surface: SurfaceNode[] = [
    {
      id: 'kpi_summary',
      type: 'kpi-row',
      title: '核心数据指标',
      items: kpiItems,
    },
  ];

  if (variables.length) {
    surface.push({
      id: 'controls_threshold',
      type: 'controls',
      title: '实时阈值调节',
      subtitle: '拖动滑块将自动联动高亮表格中超过阈值的单元格',
      variableIds: ['alert_threshold'],
      columns: 1,
    });
  }

  if (primaryNum) {
    surface.push({
      id: 'chart_primary',
      type: 'chart',
      title: `${primaryNum.label}分布对比`,
      chartType: records.length > 6 ? 'bar' : 'horizontal-bar',
      collectionId: collId,
      categoryField: labelField,
      series: [
        {
          id: 's_primary',
          label: primaryNum.label,
          source: 'field',
          field: primaryNum.id,
          aggregate: 'sum',
          color: '#059669',
        },
        ...(secondaryNum && secondaryNum.type === primaryNum.type
          ? [
              {
                id: 's_secondary',
                label: secondaryNum.label,
                source: 'field' as const,
                field: secondaryNum.id,
                aggregate: 'sum' as const,
                color: '#2563eb',
              },
            ]
          : []),
      ],
      height: 270,
    });
  }

  surface.push({
    id: 'table_main',
    type: 'data-table',
    title: '可编辑明细表',
    subtitle: '点击任意单元格可直接原位编辑，支持排序、搜索筛选与 CSV 导出',
    collectionId: collId,
    sortable: true,
    filterable: true,
    editable: true,
    exportable: true,
    pageSize: 12,
  });

  surface.push({
    id: 'quick_add_main',
    type: 'quick-add',
    title: '快速追加记录',
    collectionId: collId,
    submitLabel: '添加到数据表',
  });

  const cleanTitle = intent.trim().length > 2 && intent.trim().length <= 42
    ? intent.trim()
    : `智能数据工作台 (${table.format.toUpperCase()} · ${records.length} 条)`;

  return validateAndNormalizeAppSpec({
    id: newSpecId('data'),
    version: 1,
    title: cleanTitle,
    subtitle: `从 ${table.format.toUpperCase()} 自动推断 ${fields.length} 个字段与 ${records.length} 条记录，已挂载 WebMCP 实时操作工具`,
    domain: 'data',
    themeAccent: 'cobalt',
    variables,
    collections: [{ id: collId, name: '导入数据集', fields, records }],
    highlights: primaryNum
      ? [
          {
            id: 'hl_threshold',
            collectionId: collId,
            field: primaryNum.id,
            operator: '>',
            varRef: 'alert_threshold',
            tone: 'danger',
            label: `超过 ${primaryNum.label} 预警阈值`,
          },
        ]
      : [],
    surface,
    suggestedMorphs: [
      '切换成看板视图',
      '加一个环形占比图',
      '增加一列 备注',
      '切换为卡片网格视图',
      primaryNum ? `把 ${primaryNum.label} 超过 500 的标红` : '加一个阈值滑块',
    ],
  });
}

/* ------------------------------------------------------------------ */
/* Domain Intent Compilers                                             */
/* ------------------------------------------------------------------ */

function buildDecisionSpec(intent: string): MorphAppSpec {
  const isOffer = /offer|工作|求职|薪资|job/i.test(intent);
  const title = isOffer
    ? 'Offer 多维加权决策器'
    : intent.length <= 36
      ? intent
      : '多维方案加权决策矩阵';

  return validateAndNormalizeAppSpec({
    id: newSpecId('decision'),
    version: 1,
    title,
    subtitle: '拖动下方各维度权重滑块，加权总分、最优推荐与对比柱状图将毫秒级联动重算',
    domain: 'decision',
    themeAccent: 'emerald',
    variables: [
      { id: 'w_comp', label: isOffer ? '总包薪资权重' : '性价比权重', type: 'number', value: 35, min: 0, max: 100, step: 5, unit: '%' },
      { id: 'w_growth', label: isOffer ? '技术成长权重' : '核心能力权重', type: 'number', value: 30, min: 0, max: 100, step: 5, unit: '%' },
      { id: 'w_wlb', label: isOffer ? 'WLB 平衡权重' : '体验稳定权重', type: 'number', value: 20, min: 0, max: 100, step: 5, unit: '%' },
      { id: 'w_location', label: isOffer ? '通勤与城市权重' : '生态适配权重', type: 'number', value: 15, min: 0, max: 100, step: 5, unit: '%' },
    ],
    collections: [
      {
        id: 'options',
        name: isOffer ? '候选 Offer 列表' : '候选方案列表',
        fields: [
          { id: 'name', label: isOffer ? '公司 / 岗位' : '方案名称', type: 'text' },
          { id: 'package', label: isOffer ? '年总包 (USD/k)' : '预算成本', type: 'currency' },
          { id: 'comp_score', label: isOffer ? '薪资分' : '性价比分', type: 'number' },
          { id: 'growth_score', label: isOffer ? '成长分' : '能力分', type: 'number' },
          { id: 'wlb_score', label: isOffer ? 'WLB 分' : '体验分', type: 'number' },
          { id: 'loc_score', label: isOffer ? '通勤分' : '生态分', type: 'number' },
          {
            id: 'weighted_score',
            label: '加权总分',
            type: 'number',
            computedFormula:
              'ROUND((row.comp_score * vars.w_comp + row.growth_score * vars.w_growth + row.wlb_score * vars.w_wlb + row.loc_score * vars.w_location) / IF((vars.w_comp + vars.w_growth + vars.w_wlb + vars.w_location) > 0, (vars.w_comp + vars.w_growth + vars.w_wlb + vars.w_location), 1), 1)',
          },
          { id: 'status', label: '阶段', type: 'status', options: ['重点考虑', '待谈薪', '备选'] },
        ],
        records: isOffer
          ? [
              { id: 'opt_1', name: '前沿 AI 独角兽 · Agent 研发', package: 92000, comp_score: 88, growth_score: 96, wlb_score: 72, loc_score: 84, status: '重点考虑' },
              { id: 'opt_2', name: '一线云厂商 · 基础架构', package: 86000, comp_score: 84, growth_score: 85, wlb_score: 82, loc_score: 88, status: '重点考虑' },
              { id: 'opt_3', name: '外企全球研发中心 · 全栈', package: 74000, comp_score: 74, growth_score: 76, wlb_score: 96, loc_score: 90, status: '待谈薪' },
              { id: 'opt_4', name: '头部量化/金融科技 · 平台工程', package: 110000, comp_score: 98, growth_score: 80, wlb_score: 60, loc_score: 75, status: '备选' },
            ]
          : [
              { id: 'opt_1', name: '方案 A · 自研轻量架构', package: 12000, comp_score: 90, growth_score: 94, wlb_score: 78, loc_score: 82, status: '重点考虑' },
              { id: 'opt_2', name: '方案 B · 托管云平台', package: 26000, comp_score: 75, growth_score: 86, wlb_score: 95, loc_score: 92, status: '重点考虑' },
              { id: 'opt_3', name: '方案 C · 混合部署', package: 19500, comp_score: 83, growth_score: 88, wlb_score: 84, loc_score: 88, status: '待谈薪' },
            ],
      },
    ],
    highlights: [
      { id: 'hl_top', collectionId: 'options', field: 'weighted_score', operator: '>=', value: 85, tone: 'success', label: '高分优选 (>= 85)' },
      { id: 'hl_low_wlb', collectionId: 'options', field: 'wlb_score', operator: '<', value: 70, tone: 'danger', label: 'WLB 偏低 (< 70)' },
    ],
    surface: [
      {
        id: 'kpi_decision',
        type: 'kpi-row',
        items: [
          { label: '候选方案数', formula: 'COUNT(options)', format: 'number', unit: '个', tone: 'neutral' },
          { label: '最高加权分', formula: 'MAX(options, weighted_score)', format: 'number', unit: '分', tone: 'success' },
          { label: '平均加权分', formula: 'AVG(options, weighted_score)', format: 'number', unit: '分', tone: 'info' },
          { label: '权重总和', formula: 'vars.w_comp + vars.w_growth + vars.w_wlb + vars.w_location', format: 'percent', tone: 'accent' },
        ],
      },
      {
        id: 'controls_weights',
        type: 'controls',
        title: '决策偏好权重调节',
        subtitle: '任意调整权重，系统自动归一化并刷新排名矩阵与图表',
        variableIds: ['w_comp', 'w_growth', 'w_wlb', 'w_location'],
        columns: 2,
      },
      {
        id: 'matrix_main',
        type: 'decision-matrix',
        title: '动态加权排名矩阵',
        collectionId: 'options',
        labelField: 'name',
        criteria: [
          { field: 'comp_score', label: isOffer ? '薪资' : '性价比', weightVarId: 'w_comp' },
          { field: 'growth_score', label: isOffer ? '成长' : '能力', weightVarId: 'w_growth' },
          { field: 'wlb_score', label: isOffer ? 'WLB' : '体验', weightVarId: 'w_wlb' },
          { field: 'loc_score', label: isOffer ? '通勤' : '生态', weightVarId: 'w_location' },
        ],
      },
      {
        id: 'chart_scores',
        type: 'chart',
        title: '候选方案加权总分对比',
        chartType: 'horizontal-bar',
        collectionId: 'options',
        categoryField: 'name',
        series: [{ id: 's_score', label: '加权总分', source: 'field', field: 'weighted_score', aggregate: 'avg', color: '#059669' }],
        height: 240,
      },
      {
        id: 'table_options',
        type: 'data-table',
        title: '评分明细表（支持原位微调打分）',
        collectionId: 'options',
        sortable: true,
        filterable: true,
        editable: true,
        exportable: true,
      },
      {
        id: 'add_option',
        type: 'quick-add',
        title: isOffer ? '添加新 Offer' : '添加新候选方案',
        collectionId: 'options',
        submitLabel: '加入对比',
      },
    ],
    suggestedMorphs: [
      '把总包低于 80000 的标红',
      '切换成看板视图',
      '增加一列 股权估值',
      '加一个折线图',
      '切换为卡片视图',
    ],
  });
}

function buildFinanceSpec(intent: string): MorphAppSpec {
  const title = intent.length <= 36 ? intent : '个人复利与通胀折现推演模拟器';
  return validateAndNormalizeAppSpec({
    id: newSpecId('finance'),
    version: 1,
    title,
    subtitle: '实时拖动本金、月投入、预期年化收益与通胀率，动态推演未来每一年的名义资产与真实购买力',
    domain: 'finance',
    themeAccent: 'emerald',
    variables: [
      { id: 'initial_capital', label: '初始本金', type: 'number', value: 50000, min: 0, max: 500000, step: 5000, unit: 'USD' },
      { id: 'monthly_add', label: '每月定投', type: 'number', value: 1500, min: 0, max: 15000, step: 100, unit: 'USD' },
      { id: 'annual_rate', label: '预期年化收益率', type: 'number', value: 8.5, min: 0, max: 25, step: 0.5, unit: '%' },
      { id: 'inflation_rate', label: '年均通胀率', type: 'number', value: 2.5, min: 0, max: 10, step: 0.5, unit: '%' },
      { id: 'years', label: '投资年限', type: 'number', value: 15, min: 3, max: 40, step: 1, unit: '年' },
    ],
    collections: [
      {
        id: 'projection',
        name: '年度资产推演表',
        dynamic: {
          kind: 'compound',
          initialVar: 'initial_capital',
          monthlyVar: 'monthly_add',
          rateVar: 'annual_rate',
          yearsVar: 'years',
          inflationVar: 'inflation_rate',
        },
        fields: [
          { id: 'label', label: '年份', type: 'text' },
          { id: 'principal', label: '累计投入本金', type: 'currency' },
          { id: 'balance', label: '名义总资产', type: 'currency' },
          { id: 'gain', label: '累计复利收益', type: 'currency' },
          { id: 'realBalance', label: '通胀折现购买力', type: 'currency' },
        ],
        records: [],
      },
    ],
    highlights: [
      { id: 'hl_milestone', collectionId: 'projection', field: 'balance', operator: '>=', value: 500000, tone: 'success', label: '突破 50 万里程碑' },
    ],
    surface: [
      {
        id: 'kpi_finance',
        type: 'kpi-row',
        items: [
          { label: '期末名义总资产', formula: 'MAX(projection, balance)', format: 'currency', tone: 'success' },
          { label: '累计投入本金', formula: 'MAX(projection, principal)', format: 'currency', tone: 'neutral' },
          { label: '累计复利净收益', formula: 'MAX(projection, gain)', format: 'currency', tone: 'accent' },
          { label: '通胀后真实购买力', formula: 'MAX(projection, realBalance)', format: 'currency', tone: 'info' },
        ],
      },
      {
        id: 'callout_insight',
        type: 'callout',
        title: '动态推演结论',
        body: '按当前参数推演 {{vars.years}} 年后，复利收益将占期末总资产的 {{ROUND(MAX(projection, gain) / IF(MAX(projection, balance) > 0, MAX(projection, balance), 1) * 100, 1)}}%，扣除 {{vars.inflation_rate}}% 通胀后的真实购买力约为 ${{ROUND(MAX(projection, realBalance), 0)}}。',
        tone: 'info',
      },
      {
        id: 'controls_finance',
        type: 'controls',
        title: '推演假设参数',
        variableIds: ['initial_capital', 'monthly_add', 'annual_rate', 'inflation_rate', 'years'],
        columns: 3,
      },
      {
        id: 'chart_growth',
        type: 'chart',
        title: '名义总资产 vs 累计本金 vs 真实购买力曲线',
        chartType: 'line',
        series: [
          {
            id: 's_balance',
            label: '名义总资产',
            source: 'projection',
            color: '#059669',
            projection: { kind: 'compound', initialVar: 'initial_capital', monthlyVar: 'monthly_add', rateVar: 'annual_rate', yearsVar: 'years', inflationVar: 'inflation_rate', metric: 'balance' },
          },
          {
            id: 's_real',
            label: '通胀折现购买力',
            source: 'projection',
            color: '#2563eb',
            projection: { kind: 'compound', initialVar: 'initial_capital', monthlyVar: 'monthly_add', rateVar: 'annual_rate', yearsVar: 'years', inflationVar: 'inflation_rate', metric: 'realBalance' },
          },
          {
            id: 's_principal',
            label: '累计本金',
            source: 'projection',
            color: '#64748b',
            projection: { kind: 'compound', initialVar: 'initial_capital', monthlyVar: 'monthly_add', rateVar: 'annual_rate', yearsVar: 'years', inflationVar: 'inflation_rate', metric: 'principal' },
          },
        ],
        height: 300,
      },
      {
        id: 'table_projection',
        type: 'data-table',
        title: '逐年复利明细表',
        collectionId: 'projection',
        sortable: true,
        filterable: false,
        editable: false,
        exportable: true,
        pageSize: 15,
      },
    ],
    suggestedMorphs: [
      '把名义总资产超过 300000 的标绿',
      '加一个柱状图对比收益',
      '把标题改为 退休财务自由推演器',
      '加一个税率滑块',
    ],
  });
}

function buildPlanningSpec(intent: string): MorphAppSpec {
  const title = intent.length <= 36 ? intent : '14 天冲刺任务看板';
  return validateAndNormalizeAppSpec({
    id: newSpecId('planning'),
    version: 1,
    title,
    subtitle: '点击卡片状态按钮即可流转进度，顶部完成率 KPI、优先级筛选与工时分布图实时联动',
    domain: 'planning',
    themeAccent: 'violet',
    variables: [
      { id: 'priority_filter', label: '优先级筛选', type: 'select', value: '全部', options: ['全部', 'P0 紧急', 'P1 重要', 'P2 常规'] },
      { id: 'daily_capacity', label: '每日可用专注工时', type: 'number', value: 6, min: 1, max: 14, step: 0.5, unit: 'h' },
    ],
    collections: [
      {
        id: 'tasks',
        name: '冲刺任务池',
        fields: [
          { id: 'title', label: '任务名称', type: 'text' },
          { id: 'status', label: '状态', type: 'status', options: ['待办', '进行中', '已完成'] },
          { id: 'priority', label: '优先级', type: 'tag', options: ['P0 紧急', 'P1 重要', 'P2 常规'] },
          { id: 'hours', label: '预计工时', type: 'number' },
          { id: 'due', label: '截止日期', type: 'date' },
          { id: 'notes', label: '说明', type: 'text' },
        ],
        records: [
          { id: 't_1', title: '完成核心架构设计与协议定义', status: '已完成', priority: 'P0 紧急', hours: 4, due: '2026-12-29', notes: 'A2UI + AG-UI + WebMCP' },
          { id: 't_2', title: '打通实时流式渲染与原位重塑链路', status: '进行中', priority: 'P0 紧急', hours: 6, due: '2026-12-30', notes: '验证状态不丢失' },
          { id: 't_3', title: '编写公式求值器与边界安全单测', status: '进行中', priority: 'P1 重要', hours: 3, due: '2026-12-31', notes: '禁止 eval，覆盖异常输入' },
          { id: 't_4', title: '接入本地 Ollama / DeepSeek BYOK 适配', status: '待办', priority: 'P1 重要', hours: 4, due: '2027-01-02', notes: '支持连通性测试' },
          { id: 't_5', title: '录制 90 秒交互演示视频与文档整理', status: '待办', priority: 'P2 常规', hours: 2.5, due: '2027-01-05', notes: '展示 WebMCP <1ms 调用' },
          { id: 't_6', title: '收集种子用户反馈并迭代模板库', status: '待办', priority: 'P2 常规', hours: 3, due: '2027-01-09', notes: '整理 Top 5 高频场景' },
        ],
      },
    ],
    highlights: [
      { id: 'hl_heavy', collectionId: 'tasks', field: 'hours', operator: '>=', value: 5, tone: 'warning', label: '高工时任务 (>= 5h)' },
    ],
    surface: [
      {
        id: 'kpi_sprint',
        type: 'kpi-row',
        items: [
          { label: '任务总数', formula: 'COUNT(tasks)', format: 'number', unit: '项', tone: 'neutral' },
          { label: '已完成', formula: 'COUNT_WHERE(tasks, status, "已完成")', format: 'number', unit: '项', tone: 'success' },
          { label: '完成率', formula: 'ROUND(COUNT_WHERE(tasks, status, "已完成") / IF(COUNT(tasks) > 0, COUNT(tasks), 1) * 100, 1)', format: 'percent', tone: 'accent' },
          { label: '预计需耗时', formula: 'ROUND(SUM(tasks, hours) / IF(vars.daily_capacity > 0, vars.daily_capacity, 1), 1)', format: 'number', unit: '天', tone: 'info' },
        ],
      },
      {
        id: 'controls_sprint',
        type: 'controls',
        title: '看板筛选与工时预算',
        variableIds: ['priority_filter', 'daily_capacity'],
        columns: 2,
      },
      {
        id: 'kanban_main',
        type: 'kanban',
        title: '冲刺执行看板',
        collectionId: 'tasks',
        groupField: 'status',
        columns: [
          { key: '待办', label: '待办 Backlog', tone: 'neutral' },
          { key: '进行中', label: '进行中 In Progress', tone: 'info' },
          { key: '已完成', label: '已完成 Done', tone: 'success' },
        ],
        titleField: 'title',
        descriptionField: 'notes',
        priorityField: 'priority',
        dateField: 'due',
        pointsField: 'hours',
        filterField: 'priority',
        filterVarId: 'priority_filter',
      },
      {
        id: 'chart_status',
        type: 'chart',
        title: '各状态工时分布',
        chartType: 'donut',
        collectionId: 'tasks',
        categoryField: 'status',
        series: [{ id: 's_hours', label: '工时 (h)', source: 'field', field: 'hours', aggregate: 'sum' }],
        height: 240,
      },
      {
        id: 'quick_add_task',
        type: 'quick-add',
        title: '快速新建冲刺任务',
        collectionId: 'tasks',
        submitLabel: '加入看板',
      },
    ],
    suggestedMorphs: [
      '同时显示明细表格视图',
      '把工时超过 4 的标红',
      '增加一列 负责人',
      '加一个柱状图',
      '添加一条记录 压测 WebMCP 并发调用',
    ],
  });
}

function buildMetricsSpec(intent: string): MorphAppSpec {
  const title = intent.length <= 36 ? intent : 'AI 实验评测与指标追踪面板';
  return validateAndNormalizeAppSpec({
    id: newSpecId('metrics'),
    version: 1,
    title,
    subtitle: '追踪多组模型/实验的准确率、延迟与成本，并通过滑块实时高亮超标异常项',
    domain: 'metrics',
    themeAccent: 'amber',
    variables: [
      { id: 'latency_sla', label: '延迟 SLA 上限', type: 'number', value: 800, min: 100, max: 3000, step: 50, unit: 'ms' },
      { id: 'quality_floor', label: '最低质量分要求', type: 'number', value: 85, min: 50, max: 100, step: 1, unit: '分' },
    ],
    collections: [
      {
        id: 'runs',
        name: '实验评测记录',
        fields: [
          { id: 'run_name', label: '实验 / 模型配置', type: 'text' },
          { id: 'accuracy', label: '质量得分', type: 'number' },
          { id: 'latency_ms', label: 'P95 延迟 (ms)', type: 'number' },
          { id: 'cost_1k', label: '千次调用成本', type: 'currency' },
          { id: 'status', label: '结论', type: 'status', options: ['推荐上线', '观察中', '不达标'] },
        ],
        records: [
          { id: 'e_1', run_name: 'SLM-7B 本地 WebGPU', accuracy: 83, latency_ms: 210, cost_1k: 0, status: '观察中' },
          { id: 'e_2', run_name: 'Flash 混合路由', accuracy: 91, latency_ms: 480, cost_1k: 0.42, status: '推荐上线' },
          { id: 'e_3', run_name: 'Frontier Reasoning', accuracy: 96, latency_ms: 1450, cost_1k: 4.8, status: '观察中' },
          { id: 'e_4', run_name: 'Baseline Prompt v1', accuracy: 76, latency_ms: 920, cost_1k: 1.2, status: '不达标' },
        ],
      },
    ],
    highlights: [
      { id: 'hl_lat', collectionId: 'runs', field: 'latency_ms', operator: '>', varRef: 'latency_sla', tone: 'danger', label: '超过延迟 SLA' },
      { id: 'hl_acc', collectionId: 'runs', field: 'accuracy', operator: '>=', varRef: 'quality_floor', tone: 'success', label: '达到质量线' },
    ],
    surface: [
      {
        id: 'kpi_metrics',
        type: 'kpi-row',
        items: [
          { label: '实验组数', formula: 'COUNT(runs)', format: 'number', unit: '组' },
          { label: '最高质量分', formula: 'MAX(runs, accuracy)', format: 'number', unit: '分', tone: 'success' },
          { label: '平均 P95 延迟', formula: 'AVG(runs, latency_ms)', format: 'number', unit: 'ms', tone: 'warning' },
          { label: '推荐上线数', formula: 'COUNT_WHERE(runs, status, "推荐上线")', format: 'number', unit: '组', tone: 'accent' },
        ],
      },
      {
        id: 'controls_sla',
        type: 'controls',
        title: 'SLA 与达标线设置',
        variableIds: ['latency_sla', 'quality_floor'],
        columns: 2,
      },
      {
        id: 'chart_acc',
        type: 'chart',
        title: '各实验组质量分对比',
        chartType: 'bar',
        collectionId: 'runs',
        categoryField: 'run_name',
        series: [{ id: 's_acc', label: '质量得分', source: 'field', field: 'accuracy', aggregate: 'avg', color: '#059669' }],
        height: 250,
      },
      {
        id: 'table_runs',
        type: 'data-table',
        title: '评测明细记录',
        collectionId: 'runs',
        sortable: true,
        filterable: true,
        editable: true,
        exportable: true,
      },
      {
        id: 'quick_add_run',
        type: 'quick-add',
        title: '登记新实验结果',
        collectionId: 'runs',
        submitLabel: '记录实验',
      },
    ],
    suggestedMorphs: [
      '切换成看板视图',
      '加一个延迟柱状图',
      '增加一列 备注说明',
      '切换为卡片视图',
    ],
  });
}

function buildOkrSpec(intent: string): MorphAppSpec {
  const title = intent.length <= 36 ? intent : '季度 OKR 与关键结果追踪';
  return validateAndNormalizeAppSpec({
    id: newSpecId('okr'),
    version: 1,
    title,
    subtitle: '通过进度条列表、风险预警基线与实时完成率指标，联动追踪每个关键结果的达成进展',
    domain: 'planning',
    themeAccent: 'violet',
    variables: [
      { id: 'healthy_pct', label: '健康进度基线', type: 'number', value: 70, min: 30, max: 100, step: 5, unit: '%' },
    ],
    collections: [
      {
        id: 'key_results',
        name: '关键结果 (KR)',
        fields: [
          { id: 'kr_name', label: '关键结果', type: 'text' },
          { id: 'owner', label: '负责人', type: 'text' },
          { id: 'current', label: '当前值', type: 'number' },
          { id: 'target', label: '目标值', type: 'number' },
          {
            id: 'completion',
            label: '达成率',
            type: 'percent',
            computedFormula: 'ROUND(CLAMP(row.current / IF(row.target > 0, row.target, 1) * 100, 0, 100), 1)',
          },
          { id: 'status', label: '状态', type: 'status', options: ['正常推进', '存在风险', '已达成'] },
        ],
        records: [
          { id: 'kr_1', kr_name: 'KR1 · 核心微应用周活跃团队数', owner: '林致远', current: 86, target: 100, status: '正常推进' },
          { id: 'kr_2', kr_name: 'KR2 · WebMCP 工具平均调用延迟达标率', owner: '苏晴', current: 98, target: 95, status: '已达成' },
          { id: 'kr_3', kr_name: 'KR3 · 自然语言原位重塑一次成功率', owner: '陈默', current: 64, target: 90, status: '存在风险' },
          { id: 'kr_4', kr_name: 'KR4 · 模板与场景库覆盖数', owner: '周岚', current: 18, target: 20, status: '正常推进' },
        ],
      },
    ],
    highlights: [
      { id: 'hl_risk', collectionId: 'key_results', field: 'completion', operator: '<', varRef: 'healthy_pct', tone: 'danger', label: '低于健康进度基线' },
      { id: 'hl_done', collectionId: 'key_results', field: 'completion', operator: '>=', value: 100, tone: 'success', label: '已达成目标' },
    ],
    surface: [
      {
        id: 'kpi_okr',
        type: 'kpi-row',
        items: [
          { label: '关键结果总数', formula: 'COUNT(key_results)', format: 'number', unit: '项' },
          { label: '平均达成率', formula: 'ROUND(AVG(key_results, completion), 1)', format: 'percent', tone: 'accent' },
          { label: '达成率中位数', formula: 'ROUND(MEDIAN(key_results, completion), 1)', format: 'percent', tone: 'info' },
          { label: '风险项数', formula: 'COUNT_WHERE(key_results, status, "存在风险")', format: 'number', unit: '项', tone: 'danger' },
        ],
      },
      {
        id: 'controls_okr',
        type: 'controls',
        title: 'OKR 预警基线',
        variableIds: ['healthy_pct'],
        columns: 1,
      },
      {
        id: 'progress_okr',
        type: 'progress-list',
        title: '关键结果达成进度条',
        subtitle: '修改下方明细表中的当前值或目标值，进度条实时联动更新',
        collectionId: 'key_results',
        labelField: 'kr_name',
        valueField: 'current',
        targetField: 'target',
      },
      {
        id: 'table_okr',
        type: 'data-table',
        title: 'OKR 明细台账',
        collectionId: 'key_results',
        sortable: true,
        filterable: true,
        editable: true,
        exportable: true,
      },
      {
        id: 'quick_add_okr',
        type: 'quick-add',
        title: '新增关键结果',
        collectionId: 'key_results',
        submitLabel: '添加 KR',
      },
    ],
    suggestedMorphs: [
      '只看 状态=存在风险',
      '切换成看板视图',
      '加一个柱状图',
      '按 达成率 降序',
      '换成蓝色主题',
    ],
  });
}

function buildBudgetSpec(intent: string): MorphAppSpec {
  const title = intent.length <= 36 ? intent : '项目与活动预算明细台账';
  return validateAndNormalizeAppSpec({
    id: newSpecId('budget'),
    version: 1,
    title,
    subtitle: '实时监控预算上限、已支出与待审批金额，拖动总预算滑块即时联动剩余额度与超支高亮',
    domain: 'finance',
    themeAccent: 'amber',
    variables: [
      { id: 'total_budget', label: '总预算上限', type: 'number', value: 25000, min: 5000, max: 100000, step: 1000, unit: 'USD' },
      { id: 'single_item_cap', label: '单项审批预警线', type: 'number', value: 5000, min: 500, max: 30000, step: 500, unit: 'USD' },
    ],
    collections: [
      {
        id: 'expenses',
        name: '预算与支出项',
        fields: [
          { id: 'item', label: '费用项目', type: 'text' },
          { id: 'category', label: '类别', type: 'tag', options: ['场地与设备', '推广投放', '研发工具', '差旅物料'] },
          { id: 'planned', label: '预算金额', type: 'currency' },
          { id: 'actual', label: '实际支出', type: 'currency' },
          { id: 'variance', label: '结余/超支', type: 'currency', computedFormula: 'row.planned - row.actual' },
          { id: 'status', label: '审批状态', type: 'status', options: ['已支付', '待审批', '计划中'] },
        ],
        records: [
          { id: 'b_1', item: '主会场租赁与音视频搭建', category: '场地与设备', planned: 8000, actual: 8600, status: '已支付' },
          { id: 'b_2', item: '技术社区与内容推广', category: '推广投放', planned: 6000, actual: 4800, status: '已支付' },
          { id: 'b_3', item: '演示环境云算力与 API 配额', category: '研发工具', planned: 3500, actual: 2900, status: '待审批' },
          { id: 'b_4', item: '嘉宾差旅与周边纪念礼盒', category: '差旅物料', planned: 4500, actual: 3200, status: '计划中' },
          { id: 'b_5', item: '直播推流与摄影剪辑外包', category: '场地与设备', planned: 2500, actual: 2700, status: '待审批' },
        ],
      },
    ],
    highlights: [
      { id: 'hl_over', collectionId: 'expenses', field: 'variance', operator: '<', value: 0, tone: 'danger', label: '单项超支' },
      { id: 'hl_cap', collectionId: 'expenses', field: 'actual', operator: '>', varRef: 'single_item_cap', tone: 'warning', label: '超过单项预警线' },
    ],
    surface: [
      {
        id: 'kpi_budget',
        type: 'kpi-row',
        items: [
          { label: '实际总支出', formula: 'SUM(expenses, actual)', format: 'currency', tone: 'accent', thresholdRule: { operator: '>', varRef: 'total_budget', tone: 'danger' } },
          { label: '剩余总预算', formula: 'vars.total_budget - SUM(expenses, actual)', format: 'currency', tone: 'success', thresholdRule: { operator: '<', value: 0, tone: 'danger' } },
          { label: '已支付金额', formula: 'SUM_WHERE(expenses, actual, status, "已支付")', format: 'currency', tone: 'info' },
          { label: '待审批金额', formula: 'SUM_WHERE(expenses, actual, status, "待审批")', format: 'currency', tone: 'warning' },
        ],
      },
      {
        id: 'controls_budget',
        type: 'controls',
        title: '预算边界与预警线',
        variableIds: ['total_budget', 'single_item_cap'],
        columns: 2,
      },
      {
        id: 'progress_budget',
        type: 'progress-list',
        title: '预算消耗进度',
        items: [
          { label: '总预算使用率', currentFormula: 'SUM(expenses, actual)', targetFormula: 'vars.total_budget', unit: 'USD' },
          { label: '已支付占比', currentFormula: 'SUM_WHERE(expenses, actual, status, "已支付")', targetFormula: 'SUM(expenses, planned)', unit: 'USD', tone: 'info' },
        ],
      },
      {
        id: 'chart_budget',
        type: 'chart',
        title: '各类别预算 vs 实际支出对比',
        chartType: 'bar',
        collectionId: 'expenses',
        categoryField: 'category',
        series: [
          { id: 's_plan', label: '预算金额', source: 'field', field: 'planned', aggregate: 'sum', color: '#64748b' },
          { id: 's_act', label: '实际支出', source: 'field', field: 'actual', aggregate: 'sum', color: '#d97706' },
        ],
        height: 260,
      },
      {
        id: 'table_budget',
        type: 'data-table',
        title: '支出明细表（结余负值自动标红）',
        collectionId: 'expenses',
        sortable: true,
        filterable: true,
        editable: true,
        exportable: true,
      },
      {
        id: 'quick_add_budget',
        type: 'quick-add',
        title: '记一笔新预算项',
        collectionId: 'expenses',
        submitLabel: '添加到台账',
      },
    ],
    suggestedMorphs: [
      '只看 审批状态=待审批',
      '加一个环形占比图',
      '按 实际支出 降序',
      '按 费用类别 分组汇总',
      '换成绿色主题',
    ],
  });
}

function buildRoadmapTimelineSpec(intent: string): MorphAppSpec {
  const title = intent.trim().length <= 36 ? intent.trim() : 'Q2 产品发布路线图与甘特排期';
  const today = new Date();
  const addDays = (offset: number) => {
    const d = new Date(today.getTime() + offset * 86_400_000);
    return d.toISOString().slice(0, 10);
  };

  return validateAndNormalizeAppSpec({
    id: newSpecId('roadmap'),
    version: 1,
    title,
    subtitle: '可视化甘特时间轴 + 负责人分组透视汇总；点击分组或图表即可联动全局交叉筛选',
    domain: 'planning',
    themeAccent: 'cobalt',
    variables: [
      { id: 'min_progress', label: '健康进度线', type: 'number', value: 60, min: 0, max: 100, step: 5, unit: '%' },
    ],
    collections: [
      {
        id: 'milestones',
        name: '发布里程碑',
        fields: [
          { id: 'title', label: '里程碑事项', type: 'text' },
          { id: 'phase', label: '阶段', type: 'tag', options: ['需求设计', '核心开发', '联调测试', '灰度上线'] },
          { id: 'owner', label: '负责人', type: 'tag', options: ['林岚', '陈默', '周行', '苏瑶'] },
          { id: 'start_date', label: '开始日期', type: 'date' },
          { id: 'end_date', label: '结束日期', type: 'date' },
          { id: 'days', label: '工期(天)', type: 'number', computedFormula: 'MAX_VAL(1, DAYS_BETWEEN(row.start_date, row.end_date) + 1)' },
          { id: 'progress', label: '完成度', type: 'percent' },
          { id: 'status', label: '状态', type: 'status', options: ['未开始', '进行中', '风险阻塞', '已完成'] },
        ],
        records: [
          { id: 'm1', title: 'A2UI v3.0 协议规格与交互原型定稿', phase: '需求设计', owner: '林岚', start_date: addDays(-10), end_date: addDays(-4), progress: 100, status: '已完成' },
          { id: 'm2', title: '安全公式引擎条件聚合与日期函数扩展', phase: '核心开发', owner: '陈默', start_date: addDays(-5), end_date: addDays(1), progress: 92, status: '进行中' },
          { id: 'm3', title: '二维象限图、面积图与全图表交叉筛选', phase: '核心开发', owner: '周行', start_date: addDays(-2), end_date: addDays(6), progress: 65, status: '进行中' },
          { id: 'm4', title: 'WebMCP 11 工具 Schema 校验与智能体演练', phase: '核心开发', owner: '陈默', start_date: addDays(2), end_date: addDays(10), progress: 40, status: '风险阻塞' },
          { id: 'm5', title: '端到端自动化回归测试与性能基准验证', phase: '联调测试', owner: '苏瑶', start_date: addDays(8), end_date: addDays(15), progress: 20, status: '未开始' },
          { id: 'm6', title: '灰度发布、文档更新与用户引导上线', phase: '灰度上线', owner: '林岚', start_date: addDays(14), end_date: addDays(20), progress: 0, status: '未开始' },
        ],
      },
    ],
    highlights: [
      { id: 'hl_risk', collectionId: 'milestones', field: 'status', operator: '==', value: '风险阻塞', tone: 'danger', label: '存在延期风险' },
      { id: 'hl_prog_low', collectionId: 'milestones', field: 'progress', operator: '<', varRef: 'min_progress', tone: 'warning', label: '低于健康进度线' },
    ],
    surface: [
      {
        id: 'kpi_rm',
        type: 'kpi-row',
        items: [
          { label: '里程碑总数', formula: 'COUNT(milestones)', format: 'number', unit: '项', tone: 'accent' },
          { label: '平均完成度', formula: 'AVG(milestones, progress)', format: 'percent', tone: 'info' },
          { label: '风险阻塞项', formula: 'COUNT_WHERE(milestones, status, "风险阻塞")', format: 'number', unit: '项', tone: 'danger' },
          { label: '总规划人日', formula: 'SUM(milestones, days)', format: 'number', unit: '天', tone: 'success' },
        ],
      },
      {
        id: 'tl_rm',
        type: 'timeline',
        title: '甘特时间轴（自动标注今日线与工期）',
        collectionId: 'milestones',
        labelField: 'title',
        startField: 'start_date',
        endField: 'end_date',
        statusField: 'status',
        ownerField: 'owner',
        progressField: 'progress',
      },
      {
        id: 'pivot_rm',
        type: 'pivot-summary',
        title: '按负责人分组负载透视（点击行联动筛选）',
        collectionId: 'milestones',
        groupField: 'owner',
        valueField: 'days',
        aggregate: 'sum',
      },
      {
        id: 'ctrl_rm',
        type: 'controls',
        title: '进度健康基线调节',
        variableIds: ['min_progress'],
        columns: 1,
      },
      {
        id: 'table_rm',
        type: 'data-table',
        title: '里程碑排期明细表',
        collectionId: 'milestones',
        sortable: true,
        filterable: true,
        editable: true,
        exportable: true,
      },
      {
        id: 'add_rm',
        type: 'quick-add',
        title: '新增排期里程碑',
        collectionId: 'milestones',
        submitLabel: '加入路线图',
      },
    ],
    suggestedMorphs: [
      '切换成看板视图',
      '只看 风险阻塞',
      '按 阶段 分组汇总',
      '加一个面积图',
      '换成紫色主题',
    ],
  });
}

function buildAiBenchmarkQuadrantSpec(intent: string): MorphAppSpec {
  const title = intent.trim().length <= 36 ? intent.trim() : 'AI 模型性价比二维象限评测';
  return validateAndNormalizeAppSpec({
    id: newSpecId('benchmark'),
    version: 1,
    title,
    subtitle: '二维散点象限图（成本 vs 综合质量）+ 反向权重决策矩阵（成本与延迟越低越优）',
    domain: 'decision',
    themeAccent: 'violet',
    variables: [
      { id: 'w_quality', label: '综合质量权重', type: 'number', value: 45, min: 0, max: 100, step: 5, unit: '%' },
      { id: 'w_cost', label: '低成本权重 (↓优)', type: 'number', value: 30, min: 0, max: 100, step: 5, unit: '%' },
      { id: 'w_latency', label: '低延迟权重 (↓优)', type: 'number', value: 25, min: 0, max: 100, step: 5, unit: '%' },
      { id: 'cost_cap', label: '百万 Token 成本上限', type: 'number', value: 5, min: 0.5, max: 25, step: 0.5, unit: 'USD' },
    ],
    collections: [
      {
        id: 'models',
        name: '候选模型评测集',
        fields: [
          { id: 'model', label: '模型名称', type: 'text' },
          { id: 'tier', label: '定位层级', type: 'tag', options: ['旗舰推理', '均衡主力', '极速轻量'] },
          { id: 'cost_per_m', label: '综合成本($/1M)', type: 'currency' },
          { id: 'quality', label: '综合能力分', type: 'number' },
          { id: 'ttft_ms', label: '首字延迟(ms)', type: 'number' },
          { id: 'tps', label: '吞吐(tok/s)', type: 'number' },
          { id: 'value_index', label: '性价比指数', type: 'number', computedFormula: 'ROUND(row.quality / MAX_VAL(0.4, row.cost_per_m), 1)' },
        ],
        records: [
          { id: 'ai_1', model: 'Gemini 2.5 Flash', tier: '极速轻量', cost_per_m: 0.6, quality: 87, ttft_ms: 280, tps: 165 },
          { id: 'ai_2', model: 'DeepSeek V3.2', tier: '均衡主力', cost_per_m: 0.85, quality: 90, ttft_ms: 420, tps: 98 },
          { id: 'ai_3', model: 'GPT-5 Mini', tier: '均衡主力', cost_per_m: 1.8, quality: 91, ttft_ms: 360, tps: 132 },
          { id: 'ai_4', model: 'Claude Sonnet 4', tier: '旗舰推理', cost_per_m: 7.5, quality: 95, ttft_ms: 680, tps: 76 },
          { id: 'ai_5', model: 'Gemini 2.5 Pro', tier: '旗舰推理', cost_per_m: 4.2, quality: 96, ttft_ms: 590, tps: 88 },
          { id: 'ai_6', model: 'Qwen3-32B Local', tier: '极速轻量', cost_per_m: 0.25, quality: 83, ttft_ms: 210, tps: 145 },
        ],
      },
    ],
    highlights: [
      { id: 'hl_cost', collectionId: 'models', field: 'cost_per_m', operator: '>', varRef: 'cost_cap', tone: 'danger', label: '超出成本预算上限' },
      { id: 'hl_q', collectionId: 'models', field: 'quality', operator: '>=', value: 92, tone: 'success', label: '顶尖推理能力' },
    ],
    surface: [
      {
        id: 'kpi_ai',
        type: 'kpi-row',
        items: [
          { label: '参评模型', formula: 'COUNT(models)', format: 'number', unit: '款', tone: 'accent' },
          { label: '预算内均分', formula: 'AVG_IF(models, quality, cost_per_m, "<=", vars.cost_cap)', format: 'number', unit: '分', tone: 'success' },
          { label: 'P90 首字延迟', formula: 'ROUND(PERCENTILE(models, ttft_ms, 90), 0)', format: 'number', unit: 'ms', tone: 'warning' },
          { label: '最高性价比指数', formula: 'MAX(models, value_index)', format: 'number', tone: 'info' },
        ],
      },
      {
        id: 'ctrl_ai',
        type: 'controls',
        title: '选型偏好权重与预算约束',
        variableIds: ['w_quality', 'w_cost', 'w_latency', 'cost_cap'],
        columns: 2,
      },
      {
        id: 'scatter_ai',
        type: 'chart',
        title: '性价比二维象限图（左上区 = 低成本高能力黄金区）',
        subtitle: '气泡大小代表生成吞吐（tok/s），虚线为中位数象限分割线；点击气泡筛选该模型',
        chartType: 'scatter',
        collectionId: 'models',
        categoryField: 'model',
        xField: 'cost_per_m',
        yField: 'quality',
        sizeField: 'tps',
        xLabel: '综合成本 ($/1M tokens)',
        yLabel: '综合能力评分',
        showQuadrants: true,
        series: [{ id: 's_q', label: '综合能力分', source: 'field', field: 'quality', aggregate: 'sum' }],
        height: 310,
      },
      {
        id: 'matrix_ai',
        type: 'decision-matrix',
        title: '加权综合推荐排名（成本与延迟自动按“越低越优”评分）',
        collectionId: 'models',
        labelField: 'model',
        criteria: [
          { field: 'quality', label: '综合能力', weightVarId: 'w_quality', direction: 'higher' },
          { field: 'cost_per_m', label: '调用成本', weightVarId: 'w_cost', direction: 'lower' },
          { field: 'ttft_ms', label: '首字延迟', weightVarId: 'w_latency', direction: 'lower' },
        ],
      },
      {
        id: 'pivot_ai',
        type: 'pivot-summary',
        title: '按定位层级分组对比（点击行筛选）',
        collectionId: 'models',
        groupField: 'tier',
        valueField: 'quality',
        aggregate: 'avg',
      },
      {
        id: 'table_ai',
        type: 'data-table',
        title: '模型评测参数明细表（支持原位编辑重算）',
        collectionId: 'models',
        sortable: true,
        filterable: true,
        editable: true,
        exportable: true,
      },
      {
        id: 'add_ai',
        type: 'quick-add',
        title: '录入新候选模型',
        collectionId: 'models',
        submitLabel: '加入评测',
      },
    ],
    suggestedMorphs: [
      '只看 定位层级=均衡主力',
      '新增计算列 年化月耗 = 综合成本($/1M) * 50',
      '按 性价比指数 降序',
      '换成绿色主题',
      '把首字延迟超过 500 的标红',
    ],
  });
}

function buildGeneralIntentSpec(intent: string): MorphAppSpec {
  const cleanIntent = intent.trim() || '自定义智能微应用';
  const numMatch = cleanIntent.match(/(\d+(?:\.\d+)?)/);
  const targetVal = numMatch ? Math.max(10, Math.round(Number(numMatch[1]))) : 100;

  return validateAndNormalizeAppSpec({
    id: newSpecId('app'),
    version: 1,
    title: cleanIntent.length <= 36 ? cleanIntent : `${cleanIntent.slice(0, 34)}…`,
    subtitle: '由 MorphUI 语义引擎按意图即时合成，可随时通过底部重塑栏追加组件或转换视图',
    domain: 'general',
    themeAccent: 'cobalt',
    variables: [
      { id: 'target_goal', label: '目标基准值', type: 'number', value: targetVal, min: 0, max: Math.max(200, targetVal * 3), step: Math.max(1, Math.round(targetVal / 20)), unit: '' },
    ],
    collections: [
      {
        id: 'items',
        name: '核心条目',
        fields: [
          { id: 'name', label: '名称', type: 'text' },
          { id: 'category', label: '分类', type: 'tag', options: ['核心', '拓展', '验证'] },
          { id: 'value', label: '量化值', type: 'number' },
          { id: 'status', label: '状态', type: 'status', options: ['待开始', '推进中', '已完成'] },
          { id: 'notes', label: '备注', type: 'text' },
        ],
        records: [
          { id: 'g_1', name: '核心目标拆解与优先级排序', category: '核心', value: Math.round(targetVal * 0.8), status: '已完成', notes: '已完成基线设定' },
          { id: 'g_2', name: '关键执行路径与资源评估', category: '核心', value: Math.round(targetVal * 1.1), status: '推进中', notes: '按需微调参数' },
          { id: 'g_3', name: '阶段复盘与指标校验', category: '验证', value: Math.round(targetVal * 0.65), status: '待开始', notes: '等待数据汇总' },
        ],
      },
    ],
    highlights: [
      { id: 'hl_goal', collectionId: 'items', field: 'value', operator: '>=', varRef: 'target_goal', tone: 'success', label: '达到目标基准' },
    ],
    surface: [
      {
        id: 'kpi_gen',
        type: 'kpi-row',
        items: [
          { label: '条目总数', formula: 'COUNT(items)', format: 'number', unit: '项' },
          { label: '量化值合计', formula: 'SUM(items, value)', format: 'number', tone: 'accent' },
          { label: '已完成', formula: 'COUNT_WHERE(items, status, "已完成")', format: 'number', unit: '项', tone: 'success' },
          { label: '当前基准', formula: 'vars.target_goal', format: 'number', tone: 'info' },
        ],
      },
      {
        id: 'controls_gen',
        type: 'controls',
        title: '动态参数控制',
        variableIds: ['target_goal'],
        columns: 1,
      },
      {
        id: 'chart_gen',
        type: 'chart',
        title: '条目量化值分布',
        chartType: 'bar',
        collectionId: 'items',
        categoryField: 'name',
        series: [{ id: 's_val', label: '量化值', source: 'field', field: 'value', aggregate: 'sum', color: '#2563eb' }],
        height: 240,
      },
      {
        id: 'table_gen',
        type: 'data-table',
        title: '工作明细表',
        collectionId: 'items',
        sortable: true,
        filterable: true,
        editable: true,
        exportable: true,
      },
      {
        id: 'quick_add_gen',
        type: 'quick-add',
        title: '添加新条目',
        collectionId: 'items',
        submitLabel: '新增条目',
      },
    ],
    suggestedMorphs: [
      '切换成看板视图',
      '切换为卡片视图',
      '增加一列 负责人',
      '把量化值超过 80 的标红',
      '加一个环形图',
    ],
  });
}

export function synthesizeAppLocally(intent: string, rawData?: string): {
  spec: MorphAppSpec;
  narration: string;
} {
  const trimmedData = (rawData ?? '').trim();
  if (trimmedData) {
    const parsed = parseStructuredData(trimmedData);
    if (parsed) {
      const spec = buildDataDrivenSpec(intent, parsed);
      return {
        spec,
        narration: `识别到 ${parsed.format.toUpperCase()} 结构化数据（${parsed.headers.length} 列 × ${parsed.rows.length} 行），已自动推断字段类型并组装 KPI、阈值联动、图表与可编辑数据表。`,
      };
    }
  }

  // Also check if user pasted structured data directly into the intent box
  if (intent.includes('\n')) {
    const inlineParsed = parseStructuredData(intent);
    if (inlineParsed) {
      const spec = buildDataDrivenSpec('粘贴数据即时工作台', inlineParsed);
      return {
        spec,
        narration: `从输入中检测到 ${inlineParsed.format.toUpperCase()} 表格数据，已即时编译为可交互微应用。`,
      };
    }
  }

  const lower = intent.toLowerCase();
  if (/象限|散点|大模型|ai\s*模型|llm|性价比评测|quadrant|scatter/i.test(lower)) {
    return {
      spec: buildAiBenchmarkQuadrantSpec(intent),
      narration: '识别为「AI 模型性价比二维象限评测」意图，已生成二维散点象限图、反向权重决策矩阵（成本/延迟越低越优）与分层透视表。',
    };
  }
  if (/路线图|甘特|时间轴|排期|里程碑|roadmap|gantt|timeline/i.test(lower)) {
    return {
      spec: buildRoadmapTimelineSpec(intent),
      narration: '识别为「产品路线图与甘特时间轴」意图，已生成甘特时间轴、负责人负载透视汇总、工期公式列与风险高亮规则。',
    };
  }
  if (/offer|对比|比较|评分|权重|决策|选型|matrix|compare|decision|rubric|买房|买车/.test(lower)) {
    return {
      spec: buildDecisionSpec(intent),
      narration: '识别为「多维加权决策」意图，已生成归一化权重滑块、实时排名矩阵、横向对比图与可编辑评分表。',
    };
  }
  if (/okr|关键结果|目标进度|里程碑|objective/i.test(lower)) {
    return {
      spec: buildOkrSpec(intent),
      narration: '识别为「OKR 目标进度追踪」意图，已生成达成率计算字段、进度条列表、风险预警滑块与可编辑台账。',
    };
  }
  if (/预算|台账|开支|报销|费用清单|账本|ledger|expense/i.test(lower) && !/复利|定投|通胀|compound/.test(lower)) {
    return {
      spec: buildBudgetSpec(intent),
      narration: '识别为「预算与支出台账」意图，已生成预算上限滑块、分类合计 KPI、超支高亮规则与对比柱状图。',
    };
  }
  if (/复利|现金流|投资|理财|贷款|定价|收益|roi|compound|finance|loan|simulator|通胀/.test(lower)) {
    return {
      spec: buildFinanceSpec(intent),
      narration: '识别为「财务推演模拟」意图，已生成参数滑块、动态年度复利计算集合、通胀折现对比曲线与明细表。',
    };
  }
  if (/看板|冲刺|任务|计划|行程|学习|待办|roadmap|kanban|sprint|todo|planner|schedule/.test(lower)) {
    return {
      spec: buildPlanningSpec(intent),
      narration: '识别为「任务与看板规划」意图，已生成支持状态一键流转的看板、优先级筛选、工时分布图与快速新建表单。',
    };
  }
  if (/实验|评测|指标|基准|习惯|追踪|监控|benchmark|metric|tracker|experiment|sla|latency/.test(lower)) {
    return {
      spec: buildMetricsSpec(intent),
      narration: '识别为「指标与实验评测」意图，已生成 SLA/质量线调节滑块、自动异常高亮规则与对比图表。',
    };
  }
  return {
    spec: buildGeneralIntentSpec(intent),
    narration: '已提取意图中的目标维度与量化结构，即时合成包含 KPI、动态滑块、图表与可编辑明细表的通用微应用。',
  };
}

/* ------------------------------------------------------------------ */
/* Natural-Language In-Place Morph Engine                              */
/* ------------------------------------------------------------------ */

export interface MorphResult {
  nextSpec: MorphAppSpec;
  patches: SurfacePatchOp[];
  summary: string;
}

function findMatchingField(coll: CollectionDef, instruction: string, numericOnly = false): FieldDef | undefined {
  const lower = instruction.toLowerCase();
  const candidates = numericOnly ? coll.fields.filter((f) => isNumericFieldType(f.type)) : coll.fields;
  // Prefer longest label/id match so "实际支出" matches before "支出"
  const sorted = [...candidates].sort((a, b) => Math.max(b.label.length, b.id.length) - Math.max(a.label.length, a.id.length));
  for (const f of sorted) {
    if (lower.includes(f.label.toLowerCase()) || lower.includes(f.id.toLowerCase())) {
      return f;
    }
  }
  return candidates[0];
}

function splitCompoundInstruction(instruction: string): string[] {
  const raw = instruction.trim();
  if (!raw) return [];
  const parts = raw
    .split(/\s*(?:，\s*并且|,\s*and\s+|并且|而且|同时|然后|；|;)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts : [raw];
}

function applySingleMorphClause(
  next: MorphAppSpec,
  clause: string,
  patches: SurfacePatchOp[],
  actions: string[],
) {
  const text = clause.trim();
  const lower = text.toLowerCase();
  const primaryColl = next.collections[0];

  // 1. Reset data to seed
  if (/重置数据|恢复初始|reset data|restore seed/i.test(lower)) {
    if (next.seed) {
      for (const coll of next.collections) {
        if (!coll.dynamic && next.seed[coll.id]) {
          coll.records = deepClone(next.seed[coll.id]);
          patches.push({ op: 'replace', path: `/collections/${coll.id}/records`, summary: `重置集合「${coll.name}」为初始数据` });
        }
      }
      actions.push('已将数据恢复为初始快照');
    }
  }

  // 2. Clear or set global view filter
  if (/清除筛选|取消筛选|重置筛选|显示全部|clear\s+filter|reset\s+filter/i.test(lower)) {
    if (next.filter) {
      delete next.filter;
      patches.push({ op: 'remove', path: '/filter', summary: '清除全局视图筛选' });
      actions.push('已清除全局视图筛选，恢复显示全部记录');
    } else {
      actions.push('当前未启用筛选条件，已展示全部记录');
    }
  } else if (/^(?:只看|仅显示|仅看|筛选|过滤|filter\b)/i.test(text) && primaryColl) {
    const numFilterMatch = text.match(/(超过|大于|高于|>=|>|低于|小于|<=|<|等于|==|!=)\s*(-?\d+(?:\.\d+)?)/i);
    if (numFilterMatch) {
      const opRaw = numFilterMatch[1];
      const valNum = Number(numFilterMatch[2]);
      const operator: FilterOperator =
        opRaw === '>=' ? '>=' : opRaw === '<=' ? '<=' : opRaw === '!=' ? '!=' : /等于|==/.test(opRaw) ? '==' : /低|小|</.test(opRaw) ? '<' : '>';
      const targetField = findMatchingField(primaryColl, text, true);
      if (targetField) {
        next.filter = {
          collectionId: primaryColl.id,
          field: targetField.id,
          operator,
          value: valNum,
          label: `${targetField.label} ${operator} ${valNum}`,
        };
        patches.push({ op: 'replace', path: '/filter', summary: `设置全局筛选：${next.filter.label}`, value: next.filter });
        actions.push(`已启用全局筛选：${next.filter.label}`);
      }
    } else {
      const rest = text.replace(/^(?:只看|仅显示|仅看|筛选|过滤|filter)\s*/i, '').trim();
      const kvMatch = rest.match(/^([^\s=＝:：]+)\s*(?:==|=|＝|:|：|为|是|包含|contains)\s*[「"']?([^」"'\n]+)[」"']?$/i);
      if (kvMatch) {
        const fieldHint = kvMatch[1].trim();
        const valStr = kvMatch[2].trim();
        const op: FilterOperator = /包含|contains/i.test(rest) ? 'contains' : '==';
        const matchedField =
          primaryColl.fields.find((f) => f.label.toLowerCase() === fieldHint.toLowerCase() || f.id.toLowerCase() === fieldHint.toLowerCase()) ??
          primaryColl.fields.find((f) => f.label.toLowerCase().includes(fieldHint.toLowerCase())) ??
          primaryColl.fields.find((f) => f.type === 'status' || f.type === 'tag') ??
          primaryColl.fields[0];
        if (matchedField) {
          next.filter = {
            collectionId: primaryColl.id,
            field: matchedField.id,
            operator: op,
            value: valStr,
            label: `${matchedField.label} ${op === 'contains' ? '包含' : '='} ${valStr}`,
          };
          patches.push({ op: 'replace', path: '/filter', summary: `设置全局筛选：${next.filter.label}`, value: next.filter });
          actions.push(`已启用全局筛选：${next.filter.label}`);
        }
      } else if (rest) {
        // Match value directly against status/tag options, otherwise text contains on first text field
        const cleanVal = rest.replace(/^[「"']|[」"']$/g, '').replace(/(?:的记录|的项目|的任务|条目)$/, '').trim();
        const catField = primaryColl.fields.find((f) =>
          (f.options ?? []).some((opt) => opt.toLowerCase() === cleanVal.toLowerCase() || opt.toLowerCase().includes(cleanVal.toLowerCase())),
        );
        if (catField) {
          const exactOpt = catField.options!.find((opt) => opt.toLowerCase() === cleanVal.toLowerCase())
            ?? catField.options!.find((opt) => opt.toLowerCase().includes(cleanVal.toLowerCase()))
            ?? cleanVal;
          next.filter = {
            collectionId: primaryColl.id,
            field: catField.id,
            operator: '==',
            value: exactOpt,
            label: `${catField.label} = ${exactOpt}`,
          };
          patches.push({ op: 'replace', path: '/filter', summary: `设置全局筛选：${next.filter.label}`, value: next.filter });
          actions.push(`已启用全局筛选：${next.filter.label}`);
        } else {
          const textField = primaryColl.fields.find((f) => f.type === 'text') ?? primaryColl.fields[0];
          next.filter = {
            collectionId: primaryColl.id,
            field: textField.id,
            operator: 'contains',
            value: cleanVal,
            label: `${textField.label} 包含「${cleanVal}」`,
          };
          patches.push({ op: 'replace', path: '/filter', summary: `设置全局筛选：${next.filter.label}`, value: next.filter });
          actions.push(`已启用全局筛选：${next.filter.label}`);
        }
      }
    }
  }

  // 3. Theme accent switch
  if (/主题|配色|颜色|色调|accent|theme|换成|改为.*色/i.test(lower)) {
    const themePairs: Array<[RegExp, ThemeAccent, string]> = [
      [/蓝|cobalt|blue/i, 'cobalt', '钴蓝色'],
      [/紫|violet|purple/i, 'violet', '星云紫'],
      [/绿|emerald|green/i, 'emerald', '翡翠绿'],
      [/琥珀|橙|黄|amber|orange/i, 'amber', '琥珀橙'],
      [/玫|红|粉|rose|red|pink/i, 'rose', '玫瑰红'],
      [/灰|石板|slate|gray/i, 'slate', '石板灰'],
    ];
    for (const [re, accent, label] of themePairs) {
      if (re.test(text) && !/标红|标绿|标黄|高亮|highlight/.test(lower)) {
        next.themeAccent = accent;
        patches.push({ op: 'replace', path: '/themeAccent', summary: `主题色切换为 ${label} (${accent})`, value: accent });
        actions.push(`已切换主题强调色为「${label}」`);
        break;
      }
    }
  }

  // 4. Sort order morph on data tables
  const sortMatch = text.match(/(?:按|按照|sort\s+by)\s*([^\s，,。]+)\s*(升序|降序|从高到低|从低到高|从小到大|从大到小|asc|desc|排序)?/i);
  if (sortMatch && primaryColl && /排序|升序|降序|从高到低|从低到高|sort\s+by/i.test(lower)) {
    const fieldHint = sortMatch[1].trim();
    const dirRaw = (sortMatch[2] ?? '').toLowerCase();
    const dir: 'asc' | 'desc' = /升序|从低到高|从小到大|asc/.test(dirRaw) ? 'asc' : 'desc';
    const targetField =
      primaryColl.fields.find((f) => f.label.toLowerCase().includes(fieldHint.toLowerCase()) || f.id.toLowerCase() === fieldHint.toLowerCase()) ??
      findMatchingField(primaryColl, text, true);
    if (targetField) {
      let updated = false;
      for (const node of next.surface) {
        if (node.type === 'data-table' && node.collectionId === primaryColl.id) {
          node.defaultSort = { field: targetField.id, dir };
          updated = true;
        }
      }
      if (updated) {
        patches.push({ op: 'replace', path: '/surface/data-table/defaultSort', summary: `表格默认按「${targetField.label}」${dir === 'asc' ? '升序' : '降序'}排列` });
        actions.push(`已将明细表默认按「${targetField.label}」${dir === 'asc' ? '升序' : '降序'}排列`);
      }
    }
  }

  // 5. Rename title
  const renameMatch = text.match(/(?:把标题改为|改名为|重命名为|标题改为|rename(?:\s+title)?\s+to)\s*[「"']?([^」"'\n]+)[」"']?/i);
  if (renameMatch && renameMatch[1].trim()) {
    const newTitle = renameMatch[1].trim();
    next.title = newTitle;
    patches.push({ op: 'replace', path: '/title', summary: `重命名应用标题为「${newTitle}」`, value: newTitle });
    actions.push(`已将标题修改为「${newTitle}」`);
  }

  // 6. Add computed formula column (e.g. "新增计算列 年费 = 月费 * 12")
  const computedColMatch = text.match(/(?:新增计算列|增加计算列|添加计算列|计算列|computed\s+(?:column|field))\s*[：:\s]*[「"']?([^\s=＝」"']+)[」"']?\s*[=＝]\s*(.+)/i);
  if (computedColMatch && primaryColl && !primaryColl.dynamic) {
    const colLabel = computedColMatch[1].trim();
    let expr = computedColMatch[2].trim();
    // Replace field labels / ids in expr with row.<fieldId> (longest first)
    const sortedFields = [...primaryColl.fields].sort((a, b) => b.label.length - a.label.length);
    for (const f of sortedFields) {
      if (f.label && expr.includes(f.label)) {
        expr = expr.split(f.label).join(`row.${f.id}`);
      } else if (new RegExp(`(?<!row\\.)\\b${f.id}\\b`).test(expr)) {
        expr = expr.replace(new RegExp(`(?<!row\\.)\\b${f.id}\\b`, 'g'), `row.${f.id}`);
      }
    }
    try {
      parseFormula(expr);
      const colId = asIdentifier(colLabel, `calc_${primaryColl.fields.length + 1}`, false);
      const isCurr = /价|费|额|成本|预算|总包|收入|支出|年费|月费|price|cost|budget|salary/i.test(colLabel);
      const isPct = /率|占比|pct|percent|rate/i.test(colLabel);
      const newField: FieldDef = {
        id: colId,
        label: colLabel,
        type: isCurr ? 'currency' : isPct ? 'percent' : 'number',
        computedFormula: expr,
      };
      primaryColl.fields.push(newField);
      for (const node of next.surface) {
        if (node.type === 'data-table' && node.collectionId === primaryColl.id && node.visibleFields) {
          if (!node.visibleFields.includes(colId)) node.visibleFields.push(colId);
        }
      }
      patches.push({ op: 'add', path: `/collections/${primaryColl.id}/fields/${colId}`, summary: `新增计算列「${colLabel}」= ${expr}`, value: newField });
      actions.push(`已新增公式计算列「${colLabel}」（公式：${expr}）`);
    } catch {
      // Invalid formula expression - fall through gracefully
    }
  }

  // 7. Add a new column/field
  const addColMatch = !computedColMatch
    ? text.match(/(?:增加一列|添加一列|新增一列|加一列|新增字段|增加字段|add\s+column|add\s+field)\s*[：:\s]*[「"']?([^\s，,。；;」"']+)[」"']?/i)
    : null;
  if (addColMatch && addColMatch[1] && primaryColl && !primaryColl.dynamic) {
    const colLabel = addColMatch[1].trim();
    const colId = asIdentifier(colLabel, `col_${primaryColl.fields.length + 1}`, false);
    if (!primaryColl.fields.some((f) => f.id === colId || f.label === colLabel)) {
      const isNum = /价|费|分|额|数|率|估值|成本|预算|score|price|cost|budget|count|num/i.test(colLabel);
      const isCurr = /价|费|额|估值|成本|预算|price|cost|budget|salary/i.test(colLabel);
      const fieldType: FieldType = isCurr ? 'currency' : isNum ? 'number' : 'text';
      const newField: FieldDef = { id: colId, label: colLabel, type: fieldType };
      primaryColl.fields.push(newField);
      for (const r of primaryColl.records) {
        r[colId] = isNum ? 0 : '';
      }
      for (const node of next.surface) {
        if (node.type === 'data-table' && node.collectionId === primaryColl.id && node.visibleFields) {
          if (!node.visibleFields.includes(colId)) node.visibleFields.push(colId);
        }
        if (node.type === 'quick-add' && node.collectionId === primaryColl.id && node.fields) {
          if (!node.fields.includes(colId)) node.fields.push(colId);
        }
      }
      patches.push({ op: 'add', path: `/collections/${primaryColl.id}/fields/-`, summary: `新增字段「${colLabel}」(${fieldType})`, value: newField });
      actions.push(`已新增字段「${colLabel}」并同步至表格与快速添加表单`);
    }
  }

  // 8. Remove column or surface block
  const removeMatch = text.match(/^(?:删除|移除|去掉|隐藏|remove|delete|hide)\s*(.+)/i);
  if (removeMatch && removeMatch[1]) {
    const target = removeMatch[1].trim();
    const blockMatchers: Array<[RegExp, SurfaceNode['type'], string]> = [
      [/图表|柱状图|折线图|面积图|环形图|散点图|象限图|chart/i, 'chart', '图表'],
      [/看板|kanban/i, 'kanban', '看板'],
      [/卡片|card/i, 'card-grid', '卡片视图'],
      [/透视|分组汇总|汇总表|pivot/i, 'pivot-summary', '分组透视汇总'],
      [/时间轴|甘特|路线图|timeline|gantt/i, 'timeline', '甘特时间轴'],
      [/快速添加|快捷添加|新增表单|quick[\s-]?add/i, 'quick-add', '快速添加表单'],
      [/进度条|进度列表|progress/i, 'progress-list', '进度条列表'],
      [/提示|说明卡|callout/i, 'callout', '提示卡'],
      [/表格|明细表|table/i, 'data-table', '数据表'],
    ];
    let removedSomething = false;
    for (const [re, nodeType, label] of blockMatchers) {
      if (re.test(target)) {
        const beforeLen = next.surface.length;
        next.surface = next.surface.filter((n) => n.type !== nodeType);
        if (next.surface.length < beforeLen) {
          patches.push({ op: 'remove', path: `/surface/${nodeType}`, summary: `移除${label}区块` });
          actions.push(`已移除「${label}」区块`);
          removedSomething = true;
          break;
        }
      }
    }
    if (!removedSomething && primaryColl && primaryColl.fields.length > 1) {
      const cleanCol = target.replace(/(?:这一列|一列|字段|列|column|field)/gi, '').replace(/[「"']/g, '').trim();
      const matched = primaryColl.fields.find(
        (f) => f.label.toLowerCase() === cleanCol.toLowerCase() || f.id.toLowerCase() === cleanCol.toLowerCase(),
      );
      if (matched) {
        primaryColl.fields = primaryColl.fields.filter((f) => f.id !== matched.id);
        for (const node of next.surface) {
          if (node.type === 'data-table' && node.collectionId === primaryColl.id && node.visibleFields) {
            node.visibleFields = node.visibleFields.filter((id) => id !== matched.id);
          }
          if (node.type === 'quick-add' && node.collectionId === primaryColl.id && node.fields) {
            node.fields = node.fields.filter((id) => id !== matched.id);
          }
        }
        patches.push({ op: 'remove', path: `/collections/${primaryColl.id}/fields/${matched.id}`, summary: `移除字段「${matched.label}」` });
        actions.push(`已移除字段「${matched.label}」`);
      }
    }
  }

  // 9. Add a new record via natural language
  const addRowMatch = text.match(/(?:添加一条记录|新增一条记录|添加记录|新增记录|加一条|add\s+record|add\s+row|add\s+item)\s*[：:\s]*(.+)/i);
  if (addRowMatch && addRowMatch[1].trim() && primaryColl && !primaryColl.dynamic) {
    const payload = addRowMatch[1].trim();
    const firstText = primaryColl.fields.find((f) => f.type === 'text') ?? primaryColl.fields[0];
    const draft: Record<string, any> = { id: newSpecId('row'), [firstText.id]: payload };
    const numInPayload = payload.match(/(\d+(?:\.\d+)?)/);
    if (numInPayload) {
      const firstNum = primaryColl.fields.find((f) => isNumericFieldType(f.type) && !f.computedFormula);
      if (firstNum) draft[firstNum.id] = Number(numInPayload[1]);
    }
    const normalized = normalizeRecordForCollection(primaryColl, draft, draft.id);
    primaryColl.records.push(normalized);
    patches.push({ op: 'add', path: `/collections/${primaryColl.id}/records/-`, summary: `新增记录「${payload}」`, value: normalized });
    actions.push(`已新增记录「${payload}」`);
  }

  // 10. Add conditional highlight rule (e.g. "把超过 5000 的标红", "低于 80 标绿", "highlight > 100")
  const hlMatch = text.match(/(超过|大于|高于|>=|>|低于|小于|<=|<)\s*(\d+(?:\.\d+)?)\s*(?:的)?.*?(标红|变红|红色|警示|标绿|绿色|标黄|高亮|highlight|red|green|amber)/i)
    ?? text.match(/(标红|高亮|highlight).*?(超过|大于|高于|>=|>|低于|小于|<=|<)\s*(\d+(?:\.\d+)?)/i);
  if (hlMatch && primaryColl) {
    const isPrefix = /^(标红|高亮|highlight)/i.test(hlMatch[1]);
    const opRaw = isPrefix ? hlMatch[2] : hlMatch[1];
    const valNum = Number(isPrefix ? hlMatch[3] : hlMatch[2]);
    const colorRaw = isPrefix ? hlMatch[1] : hlMatch[3];
    const operator: ComparisonOperator =
      opRaw === '>=' ? '>=' : opRaw === '<=' ? '<=' : /低|小|</.test(opRaw) ? '<' : '>';
    const tone: 'danger' | 'warning' | 'success' | 'info' =
      /绿|green/i.test(colorRaw) ? 'success' : /黄|amber/i.test(colorRaw) ? 'warning' : 'danger';
    const targetField = findMatchingField(primaryColl, text, true);
    if (targetField) {
      const rule = {
        id: newSpecId('hl'),
        collectionId: primaryColl.id,
        field: targetField.id,
        operator,
        value: valNum,
        tone,
        label: `${targetField.label} ${operator} ${valNum}`,
      };
      next.highlights.push(rule);
      patches.push({ op: 'add', path: '/highlights/-', summary: `新增高亮规则：${rule.label} (${tone})`, value: rule });
      actions.push(`已添加条件高亮：当「${targetField.label}」${operator} ${valNum} 时高亮显示`);
    }
  }

  // 11. Add interactive slider / variable
  if (/滑块|slider|阈值|税率|折扣|系数/.test(lower) && !hlMatch && !removeMatch) {
    const customLabel =
      /税率|tax/.test(lower) ? '税率调节' :
      /折扣|discount/.test(lower) ? '折扣系数' :
      /预算|budget/.test(lower) ? '预算上限' :
      /阈值|threshold/.test(lower) ? '自定义预警阈值' : '自定义调节滑块';
    const varId = asIdentifier(
      /税率|tax/.test(lower) ? 'tax_rate' : /折扣|discount/.test(lower) ? 'discount_rate' : /预算|budget/.test(lower) ? 'budget_cap' : `slider_${next.variables.length + 1}`,
      'var',
      false,
    );
    if (!next.variables.some((v) => v.id === varId)) {
      const isPct = /率|折扣|tax|discount|rate/.test(lower);
      const newVar = {
        id: varId,
        label: customLabel,
        type: 'number' as const,
        value: isPct ? 15 : 500,
        min: 0,
        max: isPct ? 50 : 2000,
        step: isPct ? 1 : 50,
        unit: isPct ? '%' : '',
      };
      next.variables.push(newVar);
      const existingControls = next.surface.find((n) => n.type === 'controls');
      if (existingControls && existingControls.type === 'controls') {
        existingControls.variableIds.push(varId);
        patches.push({ op: 'add', path: `/surface/${existingControls.id}/variableIds/-`, summary: `在控制面板中追加滑块「${customLabel}」`, value: varId });
      } else {
        const ctrlNode: SurfaceNode = {
          id: newSpecId('controls'),
          type: 'controls',
          title: '实时交互参数',
          variableIds: [varId],
          columns: 2,
        };
        next.surface.splice(1, 0, ctrlNode);
        patches.push({ op: 'add', path: '/surface/1', summary: `新增交互滑块面板「${customLabel}」`, value: ctrlNode });
      }
      if (primaryColl && /阈值|预算|threshold|budget/.test(lower)) {
        const nf = findMatchingField(primaryColl, text, true);
        if (nf) {
          next.highlights.push({
            id: newSpecId('hl'),
            collectionId: primaryColl.id,
            field: nf.id,
            operator: '>',
            varRef: varId,
            tone: 'warning',
            label: `${nf.label} > ${customLabel}`,
          });
        }
      }
      actions.push(`已新增响应式滑块「${customLabel}」并接入 WebMCP 变量控制`);
    }
  }

  // 9b. Bulk update matching records via NL (e.g. "把所有 待办 改为 进行中")
  const bulkUpdateMatch = text.match(/(?:把所有|将所有|批量把|批量将)\s*[「"']?([^\s」"']+)[」"']?\s*(?:改为|改成|设为|更新为|变成)\s*[「"']?([^\s，,。；;」"']+)[」"']?/i);
  if (bulkUpdateMatch && primaryColl && !primaryColl.dynamic) {
    const oldVal = bulkUpdateMatch[1].trim();
    const newVal = bulkUpdateMatch[2].trim();
    let updatedCount = 0;
    let targetFieldLabel = '';
    for (const f of primaryColl.fields) {
      if (f.computedFormula) continue;
      const matches = primaryColl.records.filter((r) => String(r[f.id] ?? '').toLowerCase() === oldVal.toLowerCase());
      if (matches.length) {
        for (const r of matches) {
          r[f.id] = newVal;
          updatedCount += 1;
        }
        if ((f.type === 'status' || f.type === 'tag') && f.options && !f.options.includes(newVal)) {
          f.options.push(newVal);
        }
        targetFieldLabel = f.label;
        break;
      }
    }
    if (updatedCount > 0) {
      patches.push({
        op: 'replace',
        path: `/collections/${primaryColl.id}/records`,
        summary: `批量将 ${updatedCount} 条记录的「${targetFieldLabel}」从「${oldVal}」更新为「${newVal}」`,
      });
      actions.push(`已批量将 ${updatedCount} 条记录的「${targetFieldLabel}」从「${oldVal}」改为「${newVal}」`);
    }
  }

  // 12b. Add Pivot Summary block (e.g. "按状态分组汇总" / "加一个透视表")
  if (/分组汇总|透视|汇总表|pivot|group\s*by/i.test(lower) && !removeMatch && primaryColl) {
    const groupHintMatch = text.match(/(?:按|按照|group\s*by)\s*([^\s，,。的]+?)(?:的)?(?:分组|汇总|透视|统计)/i);
    const groupHint = groupHintMatch?.[1]?.trim();
    const groupField =
      (groupHint
        ? primaryColl.fields.find(
            (f) => f.label.toLowerCase().includes(groupHint.toLowerCase()) || f.id.toLowerCase() === groupHint.toLowerCase(),
          )
        : undefined) ??
      primaryColl.fields.find((f) => f.type === 'status' || f.type === 'tag') ??
      primaryColl.fields[0];
    const valueField = findMatchingField(primaryColl, text, true);
    const agg: 'sum' | 'avg' | 'min' | 'max' = /均值|平均|avg/i.test(lower) ? 'avg' : /最大|最高|max/i.test(lower) ? 'max' : /最小|最低|min/i.test(lower) ? 'min' : 'sum';
    if (groupField) {
      const pivotNode: SurfaceNode = {
        id: newSpecId('pivot'),
        type: 'pivot-summary',
        title: `按「${groupField.label}」分组透视汇总`,
        collectionId: primaryColl.id,
        groupField: groupField.id,
        aggregate: agg,
        showPercent: true,
        ...(valueField ? { valueField: valueField.id } : {}),
      };
      next.surface.splice(Math.min(2, next.surface.length), 0, pivotNode);
      patches.push({ op: 'add', path: '/surface/2', summary: `新增分组透视汇总「${pivotNode.title}」`, value: pivotNode });
      actions.push(`已添加按「${groupField.label}」分组的透视汇总视图（支持点击行交叉筛选）`);
    }
  }

  // 12c. Add Timeline / Gantt block (e.g. "加一个时间轴" / "甘特图")
  if (/时间轴|甘特|路线图|timeline|gantt/i.test(lower) && !removeMatch && primaryColl) {
    let dateFields = primaryColl.fields.filter((f) => f.type === 'date');
    if (!dateFields.length && !primaryColl.dynamic) {
      const todayMs = Date.now();
      const startField: FieldDef = { id: 'start_date', label: '开始日期', type: 'date' };
      const endField: FieldDef = { id: 'end_date', label: '结束日期', type: 'date' };
      primaryColl.fields.push(startField, endField);
      primaryColl.records.forEach((r, idx) => {
        r.start_date = new Date(todayMs + idx * 3 * 86_400_000).toISOString().slice(0, 10);
        r.end_date = new Date(todayMs + (idx * 3 + 4) * 86_400_000).toISOString().slice(0, 10);
      });
      dateFields = [startField, endField];
    }
    const startField = dateFields[0] ?? primaryColl.fields.find((f) => isNumericFieldType(f.type));
    const endField = dateFields[1];
    const labelField = primaryColl.fields.find((f) => f.type === 'text')?.id ?? primaryColl.fields[0].id;
    const statusField = primaryColl.fields.find((f) => f.type === 'status' || f.type === 'tag')?.id;
    if (startField && !next.surface.some((n) => n.type === 'timeline')) {
      const tlNode: SurfaceNode = {
        id: newSpecId('timeline'),
        type: 'timeline',
        title: `${primaryColl.name} · 甘特时间轴`,
        collectionId: primaryColl.id,
        labelField,
        startField: startField.id,
        ...(endField ? { endField: endField.id } : {}),
        ...(statusField ? { statusField } : {}),
      };
      next.surface.splice(Math.min(2, next.surface.length), 0, tlNode);
      patches.push({ op: 'add', path: '/surface/2', summary: '新增甘特时间轴视图', value: tlNode });
      actions.push(`已添加「${tlNode.title}」甘特时间轴视图`);
    }
  }

  // 12. Add Progress List view
  if (/进度条|进度列表|目标进度|progress[\s-]?list/i.test(lower) && !removeMatch && primaryColl) {
    const numField = findMatchingField(primaryColl, text, true);
    const labelField = primaryColl.fields.find((f) => f.type === 'text')?.id ?? primaryColl.fields[0].id;
    if (numField && !next.surface.some((n) => n.type === 'progress-list')) {
      const progressNode: SurfaceNode = {
        id: newSpecId('progress'),
        type: 'progress-list',
        title: `${primaryColl.name} · 达成进度`,
        collectionId: primaryColl.id,
        labelField,
        valueField: numField.id,
      };
      next.surface.splice(Math.min(2, next.surface.length), 0, progressNode);
      patches.push({ op: 'add', path: '/surface/2', summary: '新增进度条列表视图', value: progressNode });
      actions.push(`已新增「${progressNode.title}」进度条视图`);
    }
  }

  // 13. View switches / additions: Kanban, Card Grid, Data Table, Charts
  if (/看板|kanban/i.test(lower) && !removeMatch && primaryColl) {
    let statusField = primaryColl.fields.find((f) => f.type === 'status') ?? primaryColl.fields.find((f) => f.type === 'tag');
    if (!statusField) {
      statusField = { id: 'status', label: '状态', type: 'status', options: ['待处理', '进行中', '已完成'] };
      primaryColl.fields.push(statusField);
      primaryColl.records.forEach((r, idx) => {
        r.status = statusField!.options![idx % statusField!.options!.length];
      });
    }
    const opts = statusField.options?.length ? statusField.options : ['待处理', '进行中', '已完成'];
    const kanbanNode: SurfaceNode = {
      id: newSpecId('kanban'),
      type: 'kanban',
      title: `${primaryColl.name} · 看板视图`,
      collectionId: primaryColl.id,
      groupField: statusField.id,
      columns: opts.map((k, idx) => ({
        key: k,
        label: k,
        tone: (['neutral', 'info', 'success', 'warning'] as const)[idx % 4],
      })),
      titleField: primaryColl.fields.find((f) => f.type === 'text')?.id ?? primaryColl.fields[0].id,
      editable: true,
    };
    const isReplace = /切换|改为|变成|convert|switch/i.test(lower);
    const tableIdx = next.surface.findIndex((n) => n.type === 'data-table' || n.type === 'card-grid');
    if (isReplace && tableIdx >= 0) {
      next.surface.splice(tableIdx, 1, kanbanNode);
      patches.push({ op: 'replace', path: `/surface/${tableIdx}`, summary: '将列表视图切换为看板视图', value: kanbanNode });
      actions.push('已原位切换为交互式看板视图（数据与编辑记录完整保留）');
    } else if (!next.surface.some((n) => n.type === 'kanban')) {
      next.surface.splice(Math.min(2, next.surface.length), 0, kanbanNode);
      patches.push({ op: 'add', path: '/surface/-', summary: '新增交互式看板视图', value: kanbanNode });
      actions.push('已新增交互式看板视图');
    }
  }

  if (/卡片|card/i.test(lower) && !removeMatch && primaryColl) {
    const titleField = primaryColl.fields.find((f) => f.type === 'text')?.id ?? primaryColl.fields[0].id;
    const metricField = primaryColl.fields.find((f) => isNumericFieldType(f.type))?.id;
    const badgeField = primaryColl.fields.find((f) => f.type === 'status' || f.type === 'tag')?.id;
    const cardNode: SurfaceNode = {
      id: newSpecId('cards'),
      type: 'card-grid',
      title: `${primaryColl.name} · 卡片视图`,
      collectionId: primaryColl.id,
      titleField,
      ...(badgeField ? { badgeField, actionField: badgeField } : {}),
      ...(metricField ? { metricField } : {}),
    };
    const isReplace = /切换|改为|变成|convert|switch/i.test(lower);
    const existingIdx = next.surface.findIndex((n) => n.type === 'data-table' || n.type === 'kanban');
    if (isReplace && existingIdx >= 0) {
      next.surface.splice(existingIdx, 1, cardNode);
      patches.push({ op: 'replace', path: `/surface/${existingIdx}`, summary: '切换为卡片网格视图', value: cardNode });
      actions.push('已原位切换为卡片网格视图');
    } else if (!next.surface.some((n) => n.type === 'card-grid')) {
      next.surface.push(cardNode);
      patches.push({ op: 'add', path: '/surface/-', summary: '新增卡片网格视图', value: cardNode });
      actions.push('已新增卡片网格视图');
    }
  }

  if (/表格|明细表|table/i.test(lower) && !removeMatch && primaryColl && !next.surface.some((n) => n.type === 'data-table')) {
    const tableNode: SurfaceNode = {
      id: newSpecId('table'),
      type: 'data-table',
      title: `${primaryColl.name} · 明细数据表`,
      collectionId: primaryColl.id,
      sortable: true,
      filterable: true,
      editable: !primaryColl.dynamic,
      exportable: true,
    };
    next.surface.push(tableNode);
    patches.push({ op: 'add', path: '/surface/-', summary: '新增可编辑明细数据表', value: tableNode });
    actions.push('已追加可编辑明细数据表');
  }

  if (/柱状图|条形图|折线图|曲线图|面积图|饼图|环形图|散点图|象限图|图表|chart|bar|line|area|donut|pie|scatter|quadrant/i.test(lower) && !removeMatch && primaryColl) {
    const isScatter = /散点|象限|scatter|quadrant/i.test(lower);
    if (isScatter) {
      const numFields = primaryColl.fields.filter((f) => isNumericFieldType(f.type));
      if (numFields.length >= 2) {
        const labelField = primaryColl.fields.find((f) => f.type === 'text')?.id ?? primaryColl.fields[0].id;
        const scatterNode: SurfaceNode = {
          id: newSpecId('scatter'),
          type: 'chart',
          title: `${numFields[0].label} vs ${numFields[1].label} · 二维象限图`,
          chartType: 'scatter',
          collectionId: primaryColl.id,
          categoryField: labelField,
          xField: numFields[0].id,
          yField: numFields[1].id,
          xLabel: numFields[0].label,
          yLabel: numFields[1].label,
          showQuadrants: true,
          series: [{ id: newSpecId('series'), label: numFields[1].label, source: 'field', field: numFields[1].id, aggregate: 'sum' }],
          height: 300,
        };
        next.surface.splice(Math.min(2, next.surface.length), 0, scatterNode);
        patches.push({ op: 'add', path: '/surface/2', summary: '新增二维散点象限图', value: scatterNode });
        actions.push(`已添加「${scatterNode.title}」`);
        return;
      }
    }

    const chartType: ChartType = /面积|area/i.test(lower)
      ? 'area'
      : /折线|曲线|line/i.test(lower)
        ? 'line'
        : /饼|环形|占比|donut|pie/i.test(lower)
          ? 'donut'
          : /横向|horizontal/i.test(lower)
            ? 'horizontal-bar'
            : 'bar';
    const numField = findMatchingField(primaryColl, text, true);
    const catField =
      (chartType === 'donut'
        ? primaryColl.fields.find((f) => f.type === 'status' || f.type === 'tag')?.id
        : undefined) ??
      primaryColl.fields.find((f) => f.type === 'text')?.id ??
      primaryColl.fields[0].id;
    const chartLabelMap: Record<string, string> = {
      donut: '占比环形图',
      line: '趋势折线图',
      area: '趋势面积图',
      'horizontal-bar': '横向条形图',
      bar: '对比柱状图',
    };
    const chartNode: SurfaceNode = {
      id: newSpecId('chart'),
      type: 'chart',
      title: `${numField ? numField.label : '数量'} · ${chartLabelMap[chartType] ?? '对比图'}`,
      chartType,
      collectionId: primaryColl.id,
      categoryField: catField,
      series: [
        {
          id: newSpecId('series'),
          label: numField ? numField.label : '记录数',
          source: 'field',
          ...(numField ? { field: numField.id, aggregate: 'sum' as const } : { aggregate: 'count' as const }),
          color: chartType === 'line' || chartType === 'area' ? '#2563eb' : '#059669',
        },
      ],
      height: 260,
    };
    next.surface.splice(Math.min(2, next.surface.length), 0, chartNode);
    patches.push({ op: 'add', path: '/surface/2', summary: `新增 ${chartType} 可视化图表`, value: chartNode });
    actions.push(`已添加「${chartNode.title}」`);
  }
}

export function morphAppLocally(currentSpec: MorphAppSpec, instruction: string): MorphResult {
  const next = deepClone(currentSpec);
  const patches: SurfacePatchOp[] = [];
  const actions: string[] = [];
  const clauses = splitCompoundInstruction(instruction);

  for (const clause of clauses) {
    applySingleMorphClause(next, clause, patches, actions);
  }

  // Fallback: if no specific structural rule matched, add an insightful callout / note block so the morph is always tangible
  if (!actions.length) {
    const text = instruction.trim();
    const calloutNode: SurfaceNode = {
      id: newSpecId('callout'),
      type: 'callout',
      title: '已记录你的自定义重塑意图',
      body: `指令：「${text}」。本地语义引擎已将其作为上下文约束挂载到当前微应用；如需更复杂的跨领域自由组件编排，可在右上角设置中接入 DeepSeek / OpenAI / 本地 Ollama 模型。`,
      tone: 'info',
    };
    next.surface.unshift(calloutNode);
    patches.push({ op: 'add', path: '/surface/0', summary: '添加上下文意图提示卡', value: calloutNode });
    actions.push('已将自定义指令以动态卡片形式挂载到界面顶部（连接真实 LLM 可支持任意复杂重构）');
  }

  next.version = (currentSpec.version ?? 1) + 1;
  next.updatedAt = isoNow();
  const validated = validateAndNormalizeAppSpec(next);
  const finalPatches = patches.length ? patches : computeSpecDiffPatches(currentSpec, validated);

  return {
    nextSpec: validated,
    patches: finalPatches,
    summary: actions.join('；'),
  };
}
