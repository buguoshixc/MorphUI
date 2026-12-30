/**
 * MorphUI safe formula engine.
 *
 * A hand-written lexer + recursive-descent parser + tree-walking evaluator.
 * It deliberately never uses eval(), new Function(), or dynamic property access
 * outside of the `vars` / `row` namespaces.
 */

export type FormulaValue = number | string | boolean | null;

export interface CollectionLike {
  id?: string;
  fields?: Array<{ id: string; computedFormula?: string }>;
  records?: Array<Record<string, unknown>>;
}

export interface FormulaEnv {
  vars?: Record<string, unknown>;
  row?: Record<string, unknown>;
  collections?: Record<string, CollectionLike>;
  /** Internal recursion guard. */
  depth?: number;
}

export class FormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormulaError';
  }
}

/* ------------------------------------------------------------------ */
/* Lexer                                                               */
/* ------------------------------------------------------------------ */

type TokenType =
  | 'number'
  | 'string'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'dot'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

const MAX_FORMULA_LENGTH = 2000;
const MAX_TOKENS = 600;
const MAX_DEPTH = 36;

const TWO_CHAR_OPS = new Set(['>=', '<=', '==', '!=', '&&', '||']);
const ONE_CHAR_OPS = new Set(['+', '-', '*', '/', '%', '>', '<', '!']);
const IDENT_START = /[\p{L}_]/u;
const IDENT_PART = /[\p{L}\p{N}_]/u;

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\u00a0';
}

function tokenize(source: string): Token[] {
  if (source.length > MAX_FORMULA_LENGTH) {
    throw new FormulaError('Formula is too long');
  }
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }
    if (tokens.length > MAX_TOKENS) throw new FormulaError('Formula has too many tokens');

    if (isDigit(ch) || (ch === '.' && isDigit(source[i + 1] ?? ''))) {
      const start = i;
      let seenDot = false;
      while (i < source.length) {
        const c = source[i];
        if (isDigit(c)) {
          i += 1;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          i += 1;
        } else {
          break;
        }
      }
      // Scientific notation
      if (i < source.length && (source[i] === 'e' || source[i] === 'E')) {
        const save = i;
        i += 1;
        if (source[i] === '+' || source[i] === '-') i += 1;
        if (isDigit(source[i] ?? '')) {
          while (i < source.length && isDigit(source[i])) i += 1;
        } else {
          i = save;
        }
      }
      tokens.push({ type: 'number', value: source.slice(start, i), pos: start });
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      let out = '';
      let closed = false;
      while (i < source.length) {
        const c = source[i];
        if (c === '\\') {
          const next = source[i + 1];
          if (next === undefined) throw new FormulaError('Unterminated escape sequence');
          if (next === 'n') out += '\n';
          else if (next === 't') out += '\t';
          else if (next === 'r') out += '\r';
          else if (next === 'u') {
            const hex = source.slice(i + 2, i + 6);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new FormulaError('Invalid unicode escape');
            out += String.fromCharCode(parseInt(hex, 16));
            i += 4;
          } else out += next;
          i += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          i += 1;
          break;
        }
        out += c;
        i += 1;
      }
      if (!closed) throw new FormulaError('Unterminated string literal');
      tokens.push({ type: 'string', value: out, pos: start });
      continue;
    }

    if (IDENT_START.test(ch)) {
      const start = i;
      i += 1;
      while (i < source.length && IDENT_PART.test(source[i])) i += 1;
      tokens.push({ type: 'ident', value: source.slice(start, i), pos: start });
      continue;
    }

    const two = source.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      tokens.push({ type: 'op', value: two, pos: i });
      i += 2;
      continue;
    }
    if (ONE_CHAR_OPS.has(ch)) {
      tokens.push({ type: 'op', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '.') {
      tokens.push({ type: 'dot', value: ch, pos: i });
      i += 1;
      continue;
    }
    throw new FormulaError(`Unexpected character "${ch}" at position ${i}`);
  }
  tokens.push({ type: 'eof', value: '', pos: source.length });
  return tokens;
}

/* ------------------------------------------------------------------ */
/* Parser                                                              */
/* ------------------------------------------------------------------ */

export type FormulaNode =
  | { type: 'Number'; value: number }
  | { type: 'String'; value: string }
  | { type: 'Boolean'; value: boolean }
  | { type: 'Null' }
  | { type: 'Identifier'; name: string }
  | { type: 'Member'; object: FormulaNode; property: string }
  | { type: 'Unary'; op: string; operand: FormulaNode }
  | { type: 'Binary'; op: string; left: FormulaNode; right: FormulaNode }
  | { type: 'Call'; name: string; args: FormulaNode[] };

class Parser {
  private tokens: Token[];
  private index = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.index];
  }

  private next(): Token {
    return this.tokens[this.index++];
  }

  private matchOp(...ops: string[]): string | null {
    const token = this.peek();
    if (token.type === 'op' && ops.includes(token.value)) {
      this.index += 1;
      return token.value;
    }
    return null;
  }

  parse(): FormulaNode {
    const node = this.parseOr();
    if (this.peek().type !== 'eof') {
      throw new FormulaError(`Unexpected token "${this.peek().value}" at position ${this.peek().pos}`);
    }
    return node;
  }

  private parseOr(): FormulaNode {
    let left = this.parseAnd();
    while (this.matchOp('||')) {
      left = { type: 'Binary', op: '||', left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): FormulaNode {
    let left = this.parseEquality();
    while (this.matchOp('&&')) {
      left = { type: 'Binary', op: '&&', left, right: this.parseEquality() };
    }
    return left;
  }

  private parseEquality(): FormulaNode {
    let left = this.parseComparison();
    let op: string | null;
    while ((op = this.matchOp('==', '!='))) {
      left = { type: 'Binary', op, left, right: this.parseComparison() };
    }
    return left;
  }

  private parseComparison(): FormulaNode {
    let left = this.parseAdditive();
    let op: string | null;
    while ((op = this.matchOp('>', '<', '>=', '<='))) {
      left = { type: 'Binary', op, left, right: this.parseAdditive() };
    }
    return left;
  }

  private parseAdditive(): FormulaNode {
    let left = this.parseMultiplicative();
    let op: string | null;
    while ((op = this.matchOp('+', '-'))) {
      left = { type: 'Binary', op, left, right: this.parseMultiplicative() };
    }
    return left;
  }

  private parseMultiplicative(): FormulaNode {
    let left = this.parseUnary();
    let op: string | null;
    while ((op = this.matchOp('*', '/', '%'))) {
      left = { type: 'Binary', op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): FormulaNode {
    const op = this.matchOp('-', '+', '!');
    if (op) {
      return { type: 'Unary', op: op === '+' ? '+' : op, operand: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): FormulaNode {
    const token = this.next();
    if (token.type === 'number') {
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new FormulaError('Invalid number literal');
      return { type: 'Number', value };
    }
    if (token.type === 'string') {
      return { type: 'String', value: token.value };
    }
    if (token.type === 'lparen') {
      const node = this.parseOr();
      if (this.peek().type !== 'rparen') throw new FormulaError('Missing closing parenthesis');
      this.next();
      return node;
    }
    if (token.type === 'ident') {
      const lower = token.value.toLowerCase();
      if (this.peek().type === 'lparen') {
        this.next();
        const args: FormulaNode[] = [];
        if (this.peek().type !== 'rparen') {
          args.push(this.parseOr());
          while (this.peek().type === 'comma') {
            this.next();
            args.push(this.parseOr());
          }
        }
        if (this.peek().type !== 'rparen') throw new FormulaError(`Missing ")" in call to ${token.value}`);
        this.next();
        return { type: 'Call', name: token.value, args };
      }
      if (lower === 'true') return { type: 'Boolean', value: true };
      if (lower === 'false') return { type: 'Boolean', value: false };
      if (lower === 'null') return { type: 'Null' };
      let node: FormulaNode = { type: 'Identifier', name: token.value };
      while (this.peek().type === 'dot') {
        this.next();
        const prop = this.next();
        if (prop.type !== 'ident') throw new FormulaError('Expected property name after "."');
        node = { type: 'Member', object: node, property: prop.value };
      }
      if (this.peek().type === 'lparen') {
        throw new FormulaError('Only direct function calls are supported');
      }
      return node;
    }
    throw new FormulaError(`Unexpected token "${token.value || 'end of input'}" at position ${token.pos}`);
  }
}

const parseCache = new Map<string, FormulaNode>();

export function parseFormula(source: string): FormulaNode {
  if (typeof source !== 'string') throw new FormulaError('Formula must be a string');
  const trimmed = source.trim();
  if (!trimmed) throw new FormulaError('Empty formula');
  const cached = parseCache.get(trimmed);
  if (cached) return cached;
  const ast = new Parser(tokenize(trimmed)).parse();
  if (parseCache.size > 500) parseCache.clear();
  parseCache.set(trimmed, ast);
  return ast;
}

/* ------------------------------------------------------------------ */
/* Coercion & comparisons                                              */
/* ------------------------------------------------------------------ */

export function toNumber(value: unknown): number {
  return toNumberOrNull(value) ?? 0;
}

export function toNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const raw = value.trim();
    if (!raw) return null;
    const negative = raw.startsWith('(') && raw.endsWith(')');
    let normalized = raw.replace(/[()]/g, '').trim();
    normalized = normalized.replace(/[$¥￥€£,\s]/g, '');
    if (normalized.endsWith('%')) normalized = normalized.slice(0, -1);
    if (normalized.endsWith('万')) normalized = String(Number(normalized.slice(0, -1)) * 10000);
    if (!normalized || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(normalized)) return null;
    const n = Number(normalized);
    if (!Number.isFinite(n)) return null;
    return negative ? -n : n;
  }
  return null;
}

function truthy(value: FormulaValue): boolean {
  if (value === null) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0 && !Number.isNaN(value);
  const s = value.trim().toLowerCase();
  return !(s === '' || s === '0' || s === 'false' || s === 'no' || s === '否');
}

function toStringValue(value: FormulaValue): string {
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

function valuesEqual(a: FormulaValue, b: FormulaValue): boolean {
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a === 'boolean' || typeof b === 'boolean') return truthy(a) === truthy(b);
  const na = toNumberOrNull(a);
  const nb = toNumberOrNull(b);
  if (na !== null && nb !== null) return na === nb;
  return toStringValue(a).trim().toLowerCase() === toStringValue(b).trim().toLowerCase();
}

function compareValues(a: FormulaValue, b: FormulaValue): number {
  const na = toNumberOrNull(a);
  const nb = toNumberOrNull(b);
  if (na !== null && nb !== null) return na === nb ? 0 : na < nb ? -1 : 1;
  const sa = toStringValue(a);
  const sb = toStringValue(b);
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

/* ------------------------------------------------------------------ */
/* Evaluator                                                           */
/* ------------------------------------------------------------------ */

const COLLECTION_FUNCTIONS = new Set([
  'SUM',
  'AVG',
  'MIN',
  'MAX',
  'MEDIAN',
  'STDEV',
  'PERCENTILE',
  'SUMPRODUCT',
  'COUNT',
  'COUNT_WHERE',
  'SUM_WHERE',
  'AVG_WHERE',
  'COUNT_IF',
  'SUM_IF',
  'AVG_IF',
]);
const MATH_FUNCTIONS = new Set([
  'ROUND',
  'ABS',
  'POW',
  'CLAMP',
  'PMT',
  'FLOOR',
  'CEIL',
  'SQRT',
  'LOG',
  'EXP',
  'MIN_VAL',
  'MAX_VAL',
  'COALESCE',
  'CONCAT',
  'LOWER',
  'UPPER',
  'LEN',
  'CONTAINS',
  'DAYS_BETWEEN',
  'TODAY',
]);
const SAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

export interface FormulaFunctionDoc {
  name: string;
  signature: string;
  category: 'aggregate' | 'math' | 'logic' | 'text' | 'date';
  description: string;
  example: string;
}

export const FORMULA_FUNCTION_DOCS: FormulaFunctionDoc[] = [
  { name: 'SUM', signature: 'SUM(collection, field)', category: 'aggregate', description: '对集合指定数值字段求和', example: 'SUM(items, cost)' },
  { name: 'AVG', signature: 'AVG(collection, field)', category: 'aggregate', description: '计算集合指定数值字段的平均值', example: 'AVG(items, score)' },
  { name: 'MEDIAN', signature: 'MEDIAN(collection, field)', category: 'aggregate', description: '计算集合数值字段的中位数', example: 'MEDIAN(items, cost)' },
  { name: 'STDEV', signature: 'STDEV(collection, field)', category: 'aggregate', description: '计算集合数值字段的标准差', example: 'STDEV(items, score)' },
  { name: 'PERCENTILE', signature: 'PERCENTILE(collection, field, p)', category: 'aggregate', description: '计算第 p 百分位数（0~100）', example: 'PERCENTILE(items, latency, 95)' },
  { name: 'SUMPRODUCT', signature: 'SUMPRODUCT(collection, fieldA, fieldB)', category: 'aggregate', description: '计算两个字段逐行乘积之和', example: 'SUMPRODUCT(items, price, qty)' },
  { name: 'COUNT', signature: 'COUNT(collection[, field])', category: 'aggregate', description: '统计集合记录数或非空字段数', example: 'COUNT(items)' },
  { name: 'COUNT_WHERE', signature: 'COUNT_WHERE(collection, field, value)', category: 'aggregate', description: '统计字段等于指定值的记录数', example: 'COUNT_WHERE(items, status, "已完成")' },
  { name: 'SUM_WHERE', signature: 'SUM_WHERE(collection, targetField, condField, value)', category: 'aggregate', description: '条件等于求和', example: 'SUM_WHERE(expenses, actual, status, "已支付")' },
  { name: 'AVG_WHERE', signature: 'AVG_WHERE(collection, targetField, condField, value)', category: 'aggregate', description: '条件等于求均值', example: 'AVG_WHERE(items, score, status, "已采购")' },
  { name: 'COUNT_IF', signature: 'COUNT_IF(collection, field, op, value)', category: 'aggregate', description: '按运算符（>, <, >=, <=, ==, !=, contains）条件计数', example: 'COUNT_IF(items, cost, ">", 500)' },
  { name: 'SUM_IF', signature: 'SUM_IF(collection, targetField, condField, op, value)', category: 'aggregate', description: '按运算符条件求和', example: 'SUM_IF(items, cost, score, ">=", 85)' },
  { name: 'AVG_IF', signature: 'AVG_IF(collection, targetField, condField, op, value)', category: 'aggregate', description: '按运算符条件求均值', example: 'AVG_IF(items, score, cost, "<=", 500)' },
  { name: 'IF', signature: 'IF(condition, thenValue, elseValue)', category: 'logic', description: '条件分支求值', example: 'IF(row.score >= 85, "推荐", "待定")' },
  { name: 'COALESCE', signature: 'COALESCE(a, b, ...)', category: 'logic', description: '返回第一个非空值', example: 'COALESCE(row.owner, "未分配")' },
  { name: 'ROUND', signature: 'ROUND(num, digits)', category: 'math', description: '四舍五入到指定小数位', example: 'ROUND(row.cost * 12, 0)' },
  { name: 'CLAMP', signature: 'CLAMP(num, min, max)', category: 'math', description: '将数值限制在 [min, max] 区间', example: 'CLAMP(row.progress, 0, 100)' },
  { name: 'POW', signature: 'POW(base, exp)', category: 'math', description: '幂运算', example: 'POW(1 + vars.rate / 100, 10)' },
  { name: 'SQRT', signature: 'SQRT(num)', category: 'math', description: '平方根（负数返回 0）', example: 'SQRT(row.variance)' },
  { name: 'PMT', signature: 'PMT(rate, nper, pv)', category: 'math', description: '等额本息每期还款额计算', example: 'ABS(PMT(0.04/12, 360, 1000000))' },
  { name: 'CONCAT', signature: 'CONCAT(a, b, ...)', category: 'text', description: '拼接多个文本或数值', example: 'CONCAT(row.name, " (", row.status, ")")' },
  { name: 'CONTAINS', signature: 'CONTAINS(text, substr)', category: 'text', description: '不区分大小写判断文本包含', example: 'CONTAINS(row.name, "AI")' },
  { name: 'DAYS_BETWEEN', signature: 'DAYS_BETWEEN(startDate, endDate)', category: 'date', description: '计算两个日期之间相差的天数', example: 'DAYS_BETWEEN(row.start, row.end)' },
  { name: 'TODAY', signature: 'TODAY()', category: 'date', description: '返回当天日期（YYYY-MM-DD）', example: 'DAYS_BETWEEN(TODAY(), row.due)' },
];

function matchFormulaOp(left: FormulaValue, opRaw: string, right: FormulaValue): boolean {
  const op = opRaw.trim().toLowerCase();
  if (op === 'contains') {
    return toStringValue(left).toLowerCase().includes(toStringValue(right).toLowerCase());
  }
  switch (op) {
    case '>':
      return compareValues(left, right) > 0;
    case '<':
      return compareValues(left, right) < 0;
    case '>=':
      return compareValues(left, right) >= 0;
    case '<=':
      return compareValues(left, right) <= 0;
    case '==':
    case '=':
      return valuesEqual(left, right);
    case '!=':
      return !valuesEqual(left, right);
    default:
      throw new FormulaError(`Unsupported operator "${opRaw}"`);
  }
}

function ownValue(target: Record<string, unknown> | undefined, key: string): unknown {
  if (!target || SAFE_KEYS.has(key)) return undefined;
  return Object.prototype.hasOwnProperty.call(target, key) ? target[key] : undefined;
}

function asFormulaValue(value: unknown): FormulaValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  return null;
}

function resolveCollection(
  node: FormulaNode,
  env: FormulaEnv,
): CollectionLike {
  let name: string | null = null;
  if (node.type === 'Identifier') name = node.name;
  else if (node.type === 'String') name = node.value;
  else if (node.type === 'Member' && node.object.type === 'Identifier' && node.object.name === 'vars') {
    const v = env.vars?.[node.property];
    if (typeof v === 'string') name = v;
  }
  if (!name) throw new FormulaError('Aggregate function expects a collection name as first argument');
  const coll = env.collections?.[name];
  if (!coll) throw new FormulaError(`Unknown collection "${name}"`);
  return coll;
}

function resolveFieldName(node: FormulaNode): string {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'String') return node.value;
  throw new FormulaError('Aggregate function expects a field name');
}

function collectionValues(
  coll: CollectionLike,
  fieldName: string | null,
  env: FormulaEnv,
  depth: number,
): FormulaValue[] {
  const records = Array.isArray(coll.records) ? coll.records : [];
  if (fieldName === null) {
    return records.map(() => 1);
  }
  if (depth > MAX_DEPTH) throw new FormulaError('Formula recursion limit exceeded');
  const fieldDef = coll.fields?.find((f) => f.id === fieldName);
  if (fieldDef?.computedFormula) {
    const ast = parseFormula(fieldDef.computedFormula);
    return records.map((record) =>
      evalNode(ast, { ...env, row: record, depth: depth + 1 }, depth + 1),
    );
  }
  return records.map((record) => asFormulaValue(record?.[fieldName]));
}

function evalCall(node: Extract<FormulaNode, { type: 'Call' }>, env: FormulaEnv, depth: number): FormulaValue {
  const name = node.name.toUpperCase();
  const args = node.args;

  if (name === 'IF') {
    if (args.length < 2 || args.length > 3) throw new FormulaError('IF expects 2 or 3 arguments');
    const cond = evalNode(args[0], env, depth);
    if (truthy(cond)) return evalNode(args[1], env, depth);
    return args.length === 3 ? evalNode(args[2], env, depth) : 0;
  }

  if (COLLECTION_FUNCTIONS.has(name)) {
    if (name === 'COUNT') {
      if (args.length < 1 || args.length > 2) throw new FormulaError('COUNT expects 1 or 2 arguments');
      const coll = resolveCollection(args[0], env);
      if (args.length === 1) return Array.isArray(coll.records) ? coll.records.length : 0;
      const field = resolveFieldName(args[1]);
      return collectionValues(coll, field, env, depth).filter((v) => v !== null && v !== '').length;
    }
    if (name === 'COUNT_WHERE') {
      if (args.length !== 3) throw new FormulaError('COUNT_WHERE expects 3 arguments');
      const coll = resolveCollection(args[0], env);
      const field = resolveFieldName(args[1]);
      const target = evalNode(args[2], env, depth);
      return collectionValues(coll, field, env, depth).filter((v) => valuesEqual(v, target)).length;
    }
    if (name === 'SUM_WHERE' || name === 'AVG_WHERE') {
      if (args.length !== 4) throw new FormulaError(`${name} expects 4 arguments`);
      const coll = resolveCollection(args[0], env);
      const targetField = resolveFieldName(args[1]);
      const condField = resolveFieldName(args[2]);
      const expected = evalNode(args[3], env, depth);
      const targetVals = collectionValues(coll, targetField, env, depth);
      const condVals = collectionValues(coll, condField, env, depth);
      const matched: number[] = [];
      for (let i = 0; i < targetVals.length; i++) {
        if (valuesEqual(condVals[i] ?? null, expected)) {
          const n = toNumberOrNull(targetVals[i]);
          if (n !== null) matched.push(n);
        }
      }
      if (!matched.length) return 0;
      const sum = matched.reduce((a, b) => a + b, 0);
      return name === 'SUM_WHERE' ? sum : sum / matched.length;
    }
    if (name === 'COUNT_IF') {
      if (args.length !== 4) throw new FormulaError('COUNT_IF expects 4 arguments (collection, field, op, value)');
      const coll = resolveCollection(args[0], env);
      const field = resolveFieldName(args[1]);
      const op = toStringValue(evalNode(args[2], env, depth));
      const target = evalNode(args[3], env, depth);
      return collectionValues(coll, field, env, depth).filter((v) => matchFormulaOp(v, op, target)).length;
    }
    if (name === 'SUM_IF' || name === 'AVG_IF') {
      if (args.length !== 5) throw new FormulaError(`${name} expects 5 arguments (collection, targetField, condField, op, value)`);
      const coll = resolveCollection(args[0], env);
      const targetField = resolveFieldName(args[1]);
      const condField = resolveFieldName(args[2]);
      const op = toStringValue(evalNode(args[3], env, depth));
      const expected = evalNode(args[4], env, depth);
      const targetVals = collectionValues(coll, targetField, env, depth);
      const condVals = collectionValues(coll, condField, env, depth);
      const matched: number[] = [];
      for (let i = 0; i < targetVals.length; i++) {
        if (matchFormulaOp(condVals[i] ?? null, op, expected)) {
          const n = toNumberOrNull(targetVals[i]);
          if (n !== null) matched.push(n);
        }
      }
      if (!matched.length) return 0;
      const sum = matched.reduce((a, b) => a + b, 0);
      return name === 'SUM_IF' ? sum : sum / matched.length;
    }
    if (name === 'PERCENTILE') {
      if (args.length !== 3) throw new FormulaError('PERCENTILE expects 3 arguments (collection, field, p)');
      const coll = resolveCollection(args[0], env);
      const field = resolveFieldName(args[1]);
      const pRaw = toNumber(evalNode(args[2], env, depth));
      const p = Math.max(0, Math.min(100, pRaw)) / 100;
      const values = collectionValues(coll, field, env, depth)
        .map((v) => toNumberOrNull(v))
        .filter((n): n is number => n !== null)
        .sort((a, b) => a - b);
      if (!values.length) return 0;
      if (values.length === 1) return values[0];
      const pos = p * (values.length - 1);
      const lo = Math.floor(pos);
      const hi = Math.ceil(pos);
      const frac = pos - lo;
      return values[lo] + (values[hi] - values[lo]) * frac;
    }
    if (name === 'SUMPRODUCT') {
      if (args.length !== 3) throw new FormulaError('SUMPRODUCT expects 3 arguments (collection, fieldA, fieldB)');
      const coll = resolveCollection(args[0], env);
      const fieldA = resolveFieldName(args[1]);
      const fieldB = resolveFieldName(args[2]);
      const valsA = collectionValues(coll, fieldA, env, depth);
      const valsB = collectionValues(coll, fieldB, env, depth);
      let total = 0;
      const len = Math.min(valsA.length, valsB.length);
      for (let i = 0; i < len; i++) {
        total += toNumber(valsA[i]) * toNumber(valsB[i]);
      }
      return total;
    }
    if (args.length !== 2) throw new FormulaError(`${name} expects 2 arguments`);
    const coll = resolveCollection(args[0], env);
    const field = resolveFieldName(args[1]);
    const raw = collectionValues(coll, field, env, depth);
    const values: number[] = [];
    for (const v of raw) {
      const n = toNumberOrNull(v);
      if (n !== null) values.push(n);
    }
    if (name === 'SUM') return values.reduce((a, b) => a + b, 0);
    if (name === 'AVG') return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    if (name === 'MIN') return values.length ? Math.min(...values) : 0;
    if (name === 'STDEV') {
      if (values.length <= 1) return 0;
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
      return Math.sqrt(variance);
    }
    if (name === 'MEDIAN') {
      if (!values.length) return 0;
      const sorted = [...values].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }
    return values.length ? Math.max(...values) : 0;
  }

  if (MATH_FUNCTIONS.has(name)) {
    const evaluated = args.map((arg) => evalNode(arg, env, depth));
    if (name === 'ROUND') {
      if (evaluated.length < 1 || evaluated.length > 2) throw new FormulaError('ROUND expects 1 or 2 arguments');
      const n = toNumber(evaluated[0]);
      const digits = Math.max(0, Math.min(10, Math.trunc(toNumber(evaluated[1] ?? 0))));
      const factor = 10 ** digits;
      return Math.round((n + Math.sign(n) * Number.EPSILON) * factor) / factor;
    }
    if (name === 'ABS') {
      if (evaluated.length !== 1) throw new FormulaError('ABS expects 1 argument');
      return Math.abs(toNumber(evaluated[0]));
    }
    if (name === 'FLOOR') {
      if (evaluated.length !== 1) throw new FormulaError('FLOOR expects 1 argument');
      return Math.floor(toNumber(evaluated[0]));
    }
    if (name === 'CEIL') {
      if (evaluated.length !== 1) throw new FormulaError('CEIL expects 1 argument');
      return Math.ceil(toNumber(evaluated[0]));
    }
    if (name === 'SQRT') {
      if (evaluated.length !== 1) throw new FormulaError('SQRT expects 1 argument');
      const n = toNumber(evaluated[0]);
      return n < 0 ? 0 : Math.sqrt(n);
    }
    if (name === 'LOG') {
      if (evaluated.length < 1 || evaluated.length > 2) throw new FormulaError('LOG expects 1 or 2 arguments');
      const n = toNumber(evaluated[0]);
      if (n <= 0) return 0;
      if (evaluated.length === 2) {
        const base = toNumber(evaluated[1]);
        if (base <= 0 || base === 1) return 0;
        return Math.log(n) / Math.log(base);
      }
      return Math.log(n);
    }
    if (name === 'EXP') {
      if (evaluated.length !== 1) throw new FormulaError('EXP expects 1 argument');
      const result = Math.exp(toNumber(evaluated[0]));
      return Number.isFinite(result) ? result : 0;
    }
    if (name === 'LOWER') {
      if (evaluated.length !== 1) throw new FormulaError('LOWER expects 1 argument');
      return toStringValue(evaluated[0]).toLowerCase();
    }
    if (name === 'UPPER') {
      if (evaluated.length !== 1) throw new FormulaError('UPPER expects 1 argument');
      return toStringValue(evaluated[0]).toUpperCase();
    }
    if (name === 'LEN') {
      if (evaluated.length !== 1) throw new FormulaError('LEN expects 1 argument');
      return toStringValue(evaluated[0]).length;
    }
    if (name === 'CONTAINS') {
      if (evaluated.length !== 2) throw new FormulaError('CONTAINS expects 2 arguments');
      return toStringValue(evaluated[0]).toLowerCase().includes(toStringValue(evaluated[1]).toLowerCase());
    }
    if (name === 'TODAY') {
      if (evaluated.length !== 0) throw new FormulaError('TODAY expects 0 arguments');
      return new Date().toISOString().slice(0, 10);
    }
    if (name === 'DAYS_BETWEEN') {
      if (evaluated.length !== 2) throw new FormulaError('DAYS_BETWEEN expects 2 arguments');
      const t1 = Date.parse(toStringValue(evaluated[0]));
      const t2 = Date.parse(toStringValue(evaluated[1]));
      if (Number.isNaN(t1) || Number.isNaN(t2)) return 0;
      return Math.round((t2 - t1) / 86_400_000);
    }
    if (name === 'MIN_VAL') {
      if (!evaluated.length) throw new FormulaError('MIN_VAL expects at least 1 argument');
      return Math.min(...evaluated.map((v) => toNumber(v)));
    }
    if (name === 'MAX_VAL') {
      if (!evaluated.length) throw new FormulaError('MAX_VAL expects at least 1 argument');
      return Math.max(...evaluated.map((v) => toNumber(v)));
    }
    if (name === 'COALESCE') {
      for (const v of evaluated) {
        if (v !== null && v !== undefined && v !== '') return v;
      }
      return '';
    }
    if (name === 'CONCAT') {
      return evaluated.map((v) => toStringValue(v)).join('');
    }
    if (name === 'POW') {
      if (evaluated.length !== 2) throw new FormulaError('POW expects 2 arguments');
      const result = Math.pow(toNumber(evaluated[0]), toNumber(evaluated[1]));
      if (!Number.isFinite(result)) return 0;
      return result;
    }
    if (name === 'CLAMP') {
      if (evaluated.length !== 3) throw new FormulaError('CLAMP expects 3 arguments');
      const n = toNumber(evaluated[0]);
      const lo = toNumber(evaluated[1]);
      const hi = toNumber(evaluated[2]);
      return Math.min(Math.max(n, Math.min(lo, hi)), Math.max(lo, hi));
    }
    if (name === 'PMT') {
      if (evaluated.length !== 3) throw new FormulaError('PMT expects 3 arguments');
      const rate = toNumber(evaluated[0]);
      const nper = toNumber(evaluated[1]);
      const pv = toNumber(evaluated[2]);
      if (nper === 0) return 0;
      if (rate === 0) return -pv / nper;
      const growth = Math.pow(1 + rate, nper);
      const denom = growth - 1;
      if (!Number.isFinite(growth) || denom === 0) return 0;
      return -((pv * rate * growth) / denom);
    }
  }

  throw new FormulaError(`Unknown function "${node.name}"`);
}

function evalMember(node: Extract<FormulaNode, { type: 'Member' }>, env: FormulaEnv): FormulaValue {
  // Collect the property path from a root identifier. Only `vars.*` and `row.*` are readable.
  const path: string[] = [node.property];
  let current: FormulaNode = node.object;
  while (current.type === 'Member') {
    path.unshift(current.property);
    current = current.object;
  }
  if (current.type !== 'Identifier') return null;
  const root = current.name.toLowerCase();
  if ((root !== 'vars' && root !== 'row') || path.length === 0) return null;
  const target = root === 'vars' ? env.vars : env.row;
  let value: unknown = target;
  for (const key of path) {
    if (typeof value !== 'object' || value === null) return null;
    value = ownValue(value as Record<string, unknown>, key);
  }
  return asFormulaValue(value);
}

function evalNode(node: FormulaNode, env: FormulaEnv, depth: number): FormulaValue {
  if (depth > MAX_DEPTH) throw new FormulaError('Formula nesting limit exceeded');
  switch (node.type) {
    case 'Number':
      return node.value;
    case 'String':
      return node.value;
    case 'Boolean':
      return node.value;
    case 'Null':
      return null;
    case 'Identifier': {
      const lower = node.name.toLowerCase();
      if (lower === 'true') return true;
      if (lower === 'false') return false;
      if (lower === 'null') return null;
      if (node.name === 'vars' || node.name === 'row' || node.name === 'collections') return null;
      const fromVars = ownValue(env.vars, node.name);
      if (fromVars !== undefined) return asFormulaValue(fromVars);
      const fromRow = ownValue(env.row, node.name);
      if (fromRow !== undefined) return asFormulaValue(fromRow);
      return null;
    }
    case 'Member':
      return evalMember(node, env);
    case 'Unary': {
      const value = evalNode(node.operand, env, depth + 1);
      if (node.op === '-') return -toNumber(value);
      if (node.op === '!') return !truthy(value);
      return toNumber(value);
    }
    case 'Binary': {
      if (node.op === '&&') {
        if (!truthy(evalNode(node.left, env, depth + 1))) return false;
        return truthy(evalNode(node.right, env, depth + 1));
      }
      if (node.op === '||') {
        if (truthy(evalNode(node.left, env, depth + 1))) return true;
        return truthy(evalNode(node.right, env, depth + 1));
      }
      const left = evalNode(node.left, env, depth + 1);
      const right = evalNode(node.right, env, depth + 1);
      switch (node.op) {
        case '+':
          if (typeof left === 'string' || typeof right === 'string') {
            return toStringValue(left) + toStringValue(right);
          }
          return toNumber(left) + toNumber(right);
        case '-':
          return toNumber(left) - toNumber(right);
        case '*': {
          const result = toNumber(left) * toNumber(right);
          return Number.isFinite(result) ? result : 0;
        }
        case '/': {
          const divisor = toNumber(right);
          if (divisor === 0) return 0;
          const result = toNumber(left) / divisor;
          return Number.isFinite(result) ? result : 0;
        }
        case '%': {
          const divisor = toNumber(right);
          if (divisor === 0) return 0;
          return toNumber(left) % divisor;
        }
        case '>':
          return compareValues(left, right) > 0;
        case '<':
          return compareValues(left, right) < 0;
        case '>=':
          return compareValues(left, right) >= 0;
        case '<=':
          return compareValues(left, right) <= 0;
        case '==':
          return valuesEqual(left, right);
        case '!=':
          return !valuesEqual(left, right);
        default:
          throw new FormulaError(`Unsupported operator "${node.op}"`);
      }
    }
    case 'Call':
      return evalCall(node, env, depth);
    default:
      return 0;
  }
}

function normalizeResult(value: FormulaValue): FormulaValue {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  return value === null ? 0 : value;
}

export type FormulaResult =
  | { ok: true; value: FormulaValue }
  | { ok: false; error: string };

/** Evaluate and report parse/runtime errors instead of swallowing them. */
export function tryEvaluateFormula(formula: string, env: FormulaEnv = {}): FormulaResult {
  try {
    const ast = parseFormula(formula);
    return { ok: true, value: normalizeResult(evalNode(ast, env, env.depth ?? 0)) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Invalid formula' };
  }
}

/** Validate formula syntax without requiring a full runtime environment. */
export function validateFormulaSyntax(formula: string): { ok: true } | { ok: false; error: string } {
  try {
    parseFormula(formula);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '公式语法无效' };
  }
}

/** Always returns a safe value (0 on any error). Never throws. */
export function evaluateFormula(formula: string, env: FormulaEnv = {}): FormulaValue {
  const result = tryEvaluateFormula(formula, env);
  return result.ok ? result.value : 0;
}

export function evaluateTemplate(template: string, env: FormulaEnv = {}): string {
  if (typeof template !== 'string') return '';
  return template.replace(/\{\{([\s\S]*?)\}\}/g, (_match, expr: string) => {
    const result = tryEvaluateFormula(expr, env);
    if (!result.ok) return '—';
    const value = result.value;
    if (typeof value === 'number') {
      return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
    }
    if (typeof value === 'boolean') return value ? '是' : '否';
    return String(value);
  });
}

/* ------------------------------------------------------------------ */
/* Formatting utilities                                                */
/* ------------------------------------------------------------------ */

export type ValueFormat = 'number' | 'currency' | 'percent' | 'text';

function safeNumber(value: unknown): number {
  const n = toNumberOrNull(value);
  return n ?? 0;
}

export function formatValue(value: unknown, format: ValueFormat | string, unit?: string): string {
  if (format === 'text') {
    if (value === null || value === undefined) return '—';
    if (typeof value === 'boolean') return value ? '是' : '否';
    const text = String(value);
    return text ? `${text}${unit ? ` ${unit}` : ''}` : '—';
  }
  const n = safeNumber(value);
  let out: string;
  if (format === 'currency') {
    const isInt = Math.abs(n - Math.round(n)) < 1e-9;
    out = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: isInt ? 0 : 2,
      maximumFractionDigits: isInt ? 0 : 2,
    }).format(n);
  } else if (format === 'percent') {
    out = `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(n)}%`;
  } else {
    out = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
  }
  return unit ? `${out} ${unit}` : out;
}

export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${trimZero((value / 1_000_000_000).toFixed(1))}B`;
  if (abs >= 1_000_000) return `${trimZero((value / 1_000_000).toFixed(1))}M`;
  if (abs >= 1_000) return `${trimZero((value / 1_000).toFixed(abs >= 10_000 ? 0 : 1))}k`;
  if (Number.isInteger(value)) return String(value);
  return trimZero(value.toFixed(1));
}

function trimZero(text: string): string {
  return text.replace(/\.0$/, '');
}

export function formatCellValue(value: unknown, type: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (type === 'currency') return formatValue(value, 'currency');
  if (type === 'percent') return formatValue(value, 'percent');
  if (type === 'number') return formatValue(value, 'number');
  if (type === 'boolean') return value === true || value === 'true' || value === 1 || value === '是' ? '是' : '否';
  return String(value);
}

/** Simple nice upper bound + step for chart / slider axes. */
export function niceMax(value: number, ticks = 4): { max: number; step: number } {
  if (!Number.isFinite(value) || value <= 0) return { max: 1, step: 0.25 };
  const rough = value / ticks;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const residual = rough / magnitude;
  const nice = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10;
  const step = nice * magnitude;
  const max = Math.ceil(value / step - 1e-9) * step;
  return { max, step };
}

/** Nice axis bounds supporting negative, mixed, and positive data ranges. */
export function niceAxisRange(minVal: number, maxVal: number, ticks = 4): { min: number; max: number; step: number } {
  const safeMin = Number.isFinite(minVal) ? Math.min(0, minVal) : 0;
  const safeMax = Number.isFinite(maxVal) ? Math.max(0, maxVal) : 0;
  const span = safeMax - safeMin;
  if (span <= 0) return { min: 0, max: 1, step: 0.25 };
  const rough = span / Math.max(1, ticks);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const residual = rough / magnitude;
  const nice = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10;
  const step = nice * magnitude;
  const min = Math.floor(safeMin / step + 1e-9) * step;
  const max = Math.ceil(safeMax / step - 1e-9) * step;
  return {
    min: Object.is(min, -0) ? 0 : min,
    max: Object.is(max, -0) ? 0 : max,
    step,
  };
}
