/**
 * 销售单编号体系 v2（见 docs/销售履约单编号与双视图方案评审报告.md 第 7.1 节）
 *
 * 母销售单：`XS-` + 10 位数字（YYMMDD + 4 位序号，按 Asia/Shanghai 自然日从 0001 起）
 *   例：XS-2612190001
 * 销售履约单：`<母销售单编号>-LY<m><n>`
 *   例：XS-2612190001-LY11
 *   m、n 为标准单字符序列 1..9、a..z（序：1<2<…<9<a<…<z），共 35 个值；
 *   溢出方案 C：以 `0` 转义 + 两位 base35 字符，值从第 36 个起顺延
 *   （36→`011`、37→`012`、45→`01a`、71→`021`），单维容量 35 + 35×35 = 1260；
 *   解析按 `0` 前缀唯一识别维度（标准总长 2，扩展总长 4/6）。
 * 销售退货单：`<母销售单编号>TH<2 位序号>`
 *   例：XS-2612190001TH01
 * 不保留旧 `XSLY-` / `-FHnn` 格式兼容、别名映射与迁移逻辑；编号不回收、不回绕。
 */

/** 标准单字符序列：1..9、a..z（仅小写；0 为扩展转义前缀，不属于序列字符） */
export const SEQ_CHARS = '123456789abcdefghijklmnopqrstuvwxyz';
/** 单维容量：35 个单字符 + 35×35 个扩展码 */
export const SEQ_DIM_CAPACITY = SEQ_CHARS.length + SEQ_CHARS.length * SEQ_CHARS.length;

const pad = (n: number, len: number) => String(n).padStart(len, '0');

/** 业务日期格式器：Asia/Shanghai 自然日（避免 UTC 导致北京时间 0-8 点单号落到前一天） */
const SHANGHAI_DATE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 编号中的日期键：YYMMDD（6 位，Asia/Shanghai） */
export const soDateKey = (d = new Date()): string => {
  const parts = SHANGHAI_DATE.formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year').slice(2)}${get('month')}${get('day')}`;
};

/** 取母销售单编号中的 10 位数字段（YYMMDD + 4 位序号）；非新格式返回空串 */
export const soDigitsOf = (code: string): string => {
  const m = /^XS-(\d{10})/.exec(code);
  return m ? m[1] : '';
};

/** 由任意母销售单 / 履约单 / 退货单编号取母销售单编号（如 XS-2612190001） */
export const soRootOf = (code: string): string => {
  const xs = /^XS-(\d{10})(?:-LY.+|TH\d{2,})?$/.exec(code);
  if (xs) return `XS-${xs[1]}`;
  const prefix = /^XS-(\d{10})/.exec(code);
  return prefix ? `XS-${prefix[1]}` : code;
};

/**
 * 单维序列编码：值 1..1260 → 标准单字符或 `0` + 两位 base35 字符。
 * 例：1→`1`、9→`9`、10→`a`、35→`z`、36→`011`、37→`012`、45→`01a`、71→`021`。
 */
export const encodeSeqValue = (v: number): string => {
  if (!Number.isInteger(v) || v < 1 || v > SEQ_DIM_CAPACITY) {
    throw new Error(`序列值超出范围（1..${SEQ_DIM_CAPACITY}）：${v}`);
  }
  if (v <= SEQ_CHARS.length) return SEQ_CHARS[v - 1];
  const offset = v - 36;
  const div = Math.floor(offset / SEQ_CHARS.length);
  const mod = offset % SEQ_CHARS.length;
  return `0${SEQ_CHARS[div]}${SEQ_CHARS[mod]}`;
};

/** 解析单维序列：从 start 位置读取；`0` 开头固定读取其后 2 位，否则读取 1 位 */
const decodeSeqAt = (s: string, start: number): { value: number; next: number } | null => {
  const ch = s[start];
  if (ch === undefined) return null;
  if (ch === '0') {
    if (start + 2 >= s.length) return null;
    const div = SEQ_CHARS.indexOf(s[start + 1]);
    const mod = SEQ_CHARS.indexOf(s[start + 2]);
    if (div < 0 || mod < 0) return null;
    return { value: 36 + div * SEQ_CHARS.length + mod, next: start + 3 };
  }
  const idx = SEQ_CHARS.indexOf(ch);
  if (idx < 0) return null;
  return { value: idx + 1, next: start + 1 };
};

/** 单维序列解码：完整字符串必须恰好表示一个维度值 */
export const decodeSeqDimension = (dim: string): number | null => {
  const r = decodeSeqAt(dim, 0);
  return r && r.next === dim.length ? r.value : null;
};

export interface FulfillmentCodeParts {
  /** 母销售单编号 */
  soCode: string;
  /** m 维度原字符（如 `1` / `011`） */
  m: string;
  /** n 维度原字符（如 `1` / `011`） */
  n: string;
  /** m 维度数值（1..1260） */
  mValue: number;
  /** n 维度数值（1..1260） */
  nValue: number;
}

const FULFILLMENT_RE = /^(XS-\d{10})-LY([0-9a-z]+)$/;

/**
 * 解析销售履约单编号：`<母销售单编号>-LY<m><n>`。
 * 仅接受小写序列字符，大写输入、非法格式、越界维度均返回 null。
 */
export const parseFulfillmentCode = (code: string): FulfillmentCodeParts | null => {
  if (typeof code !== 'string') return null;
  const m = FULFILLMENT_RE.exec(code);
  if (!m) return null;
  const [, soCode, seq] = m;
  const first = decodeSeqAt(seq, 0);
  if (!first) return null;
  const second = decodeSeqAt(seq, first.next);
  if (!second || second.next !== seq.length) return null;
  return {
    soCode,
    m: seq.slice(0, first.next),
    n: seq.slice(first.next),
    mValue: first.value,
    nValue: second.value,
  };
};

/** 生成销售履约单编号：`<母销售单编号>-LY<m><n>` */
export const makeFulfillmentCode = (soCode: string, mValue: number, nValue: number): string => {
  const root = soRootOf(soCode);
  if (!/^XS-\d{10}$/.test(root)) throw new Error(`非法母销售单编号：${soCode}`);
  return `${root}-LY${encodeSeqValue(mValue)}${encodeSeqValue(nValue)}`;
};

export const isFulfillmentCode = (code: string): boolean => parseFulfillmentCode(code) !== null;

/** 履约单号业务序比较：先 m 后 n（按数值，不依赖字符串字典序） */
export const compareFulfillmentCodes = (a: string, b: string): number => {
  const pa = parseFulfillmentCode(a);
  const pb = parseFulfillmentCode(b);
  if (pa && pb) {
    if (pa.soCode !== pb.soCode) return pa.soCode.localeCompare(pb.soCode);
    return pa.mValue - pb.mValue || pa.nValue - pb.nValue;
  }
  return a.localeCompare(b);
};

/** 业务时间排序辅助：按时间升序，缺失时间回退单号业务序（方案 A：原号可能晚于新 n 发货） */
export const compareFulfillmentByTime = (a: { code: string; time?: string }, b: { code: string; time?: string }): number => {
  const ta = a.time ?? '';
  const tb = b.time ?? '';
  if (ta && tb && ta !== tb) return ta < tb ? -1 : 1;
  return compareFulfillmentCodes(a.code, b.code);
};

/**
 * 履约单编号（展示 / 关联用）：任何一张履约单都有独立编号。
 * - 拆单后的子履约单直接用自身编号；
 * - 整单转履约（尚未拆分）的母销售单按规则对应 `XS-...-LY11`；
 * - 其他非法/非新格式编号原样返回（不做旧格式兜底合成）。
 */
export const fulfillmentNoOf = (code: string, parentCode?: string): string => {
  if (parentCode) return code;
  if (parseFulfillmentCode(code)) return code;
  if (/^XS-\d{10}$/.test(code)) return `${code}-LY11`;
  return code;
};

/** 同一销售单下已占用的履约单 (m,n) 列表（忽略非法/其他销售单编号） */
const usedPartsOf = (soCode: string, existingCodes: string[]): FulfillmentCodeParts[] => {
  const root = soRootOf(soCode);
  const out: FulfillmentCodeParts[] = [];
  for (const c of existingCodes) {
    const p = parseFulfillmentCode(c);
    if (p && p.soCode === root) out.push(p);
  }
  return out;
};

/** 当前销售单全局已使用的最大 m（无则为 0） */
export const maxUsedM = (soCode: string, existingCodes: string[]): number =>
  usedPartsOf(soCode, existingCodes).reduce((mx, p) => Math.max(mx, p.mValue), 0);

/** 指定 m 下已使用的最大 n（可传入源履约单号保证至少覆盖源 n；无则为 0） */
export const maxUsedN = (soCode: string, existingCodes: string[], mValue: number, sourceCode?: string): number => {
  let mx = 0;
  for (const p of usedPartsOf(soCode, existingCodes)) {
    if (p.mValue === mValue) mx = Math.max(mx, p.nValue);
  }
  if (sourceCode) {
    const sp = parseFulfillmentCode(sourceCode);
    if (sp && sp.soCode === soRootOf(soCode) && sp.mValue === mValue) mx = Math.max(mx, sp.nValue);
  }
  return mx;
};

/**
 * 全局分配器：取当前销售单全局最大 m + 1、n = 1。
 * 用于：首次分发/拆单首次分配、拆给多主体、部分退回的退回部分、比单其他中标主体与未中标剩余、全部退回后重新分发。
 */
export const nextGlobalFulfillmentCode = (soCode: string, existingCodes: string[]): string => {
  const m = maxUsedM(soCode, existingCodes) + 1;
  return makeFulfillmentCode(soCode, m, 1);
};

/**
 * 部分发货分配器（方案 A）：发出部分保持原 m、取该 m 下下一个未使用 n。
 * 原履约单号留给未发剩余；最终发完剩余继续使用原号。
 */
export const nextPartialShipmentCode = (sourceCode: string, existingCodes: string[]): string => {
  const p = parseFulfillmentCode(sourceCode);
  if (!p) throw new Error(`非法履约单编号，无法分配部分发货号：${sourceCode}`);
  const n = maxUsedN(p.soCode, existingCodes, p.mValue, sourceCode) + 1;
  return makeFulfillmentCode(p.soCode, p.mValue, n);
};

/** 部分退回分配器：退回部分取当前销售单全局最大 m + 1、n = 1（未退回部分继承原号） */
export const nextPartialReturnCode = (sourceCode: string, existingCodes: string[]): string => {
  const p = parseFulfillmentCode(sourceCode);
  if (!p) throw new Error(`非法履约单编号，无法分配部分退回号：${sourceCode}`);
  return nextGlobalFulfillmentCode(p.soCode, existingCodes);
};

/** 生成销售单编号：`XS-` + YYMMDD + 4 位序号（同日已有编号最大值 + 1） */
export const genSalesOrderCode = (existingMotherCodes: string[], date = new Date()): string => {
  const dateKey = soDateKey(date);
  const prefix = `XS-${dateKey}`;
  const max = existingMotherCodes.reduce((m, c) => {
    const r = /^XS-(\d{10})$/.exec(c);
    if (!r || !r[1].startsWith(dateKey)) return m;
    return Math.max(m, Number(r[1].slice(6)) || 0);
  }, 0);
  return `${prefix}${pad(max + 1, 4)}`;
};

/* ── 采购履约单编号：`<采购单号>-LY<m><n>`（与销售履约单同一套 m/n 编码规则） ── */

export interface PurchaseLyCodeParts {
  /** 采购单号（应用单 / 申请单编号，不含 -LY 段） */
  parentCode: string;
  m: string;
  n: string;
  mValue: number;
  nValue: number;
}

/** 解析采购履约单编号：`<采购单号>-LY<m><n>`；非法返回 null */
export const parsePurchaseLyCode = (code: string): PurchaseLyCodeParts | null => {
  if (typeof code !== 'string') return null;
  const idx = code.lastIndexOf('-LY');
  if (idx <= 0) return null;
  const parentCode = code.slice(0, idx);
  const seq = code.slice(idx + 3);
  const first = decodeSeqAt(seq, 0);
  if (!first) return null;
  const second = decodeSeqAt(seq, first.next);
  if (!second || second.next !== seq.length) return null;
  return {
    parentCode,
    m: seq.slice(0, first.next),
    n: seq.slice(first.next),
    mValue: first.value,
    nValue: second.value,
  };
};

/** 生成采购履约单编号：`<采购单号>-LY<m><n>` */
export const makePurchaseLyCode = (parentCode: string, mValue: number, nValue: number): string =>
  `${parentCode}-LY${encodeSeqValue(mValue)}${encodeSeqValue(nValue)}`;

/** 采购单号（由采购履约单号反推，去掉 -LY<m><n> 段） */
export const purchaseParentCodeOf = (docCode: string): string =>
  docCode.replace(/-LY[0-9a-z]+$/, '');

/**
 * 分发取号：同一采购单下按履约主体 / 履约单依次取 m（全局最大 m + 1），n = 1。
 * 分发给同一主体多张采购履约单时也依次取不同 m。
 */
export const nextPurchaseLyDispatchCode = (parentCode: string, existingCodes: string[]): string => {
  const parts = existingCodes
    .map(parsePurchaseLyCode)
    .filter((p): p is PurchaseLyCodeParts => !!p && p.parentCode === parentCode);
  const m = parts.reduce((mx, p) => Math.max(mx, p.mValue), 0) + 1;
  return makePurchaseLyCode(parentCode, m, 1);
};

/**
 * 派生取号（分批发货 / 多次交货）：与源采购履约单同 m，取该 m 下下一个未使用 n。
 * 方案 A：发出部分拿新号，未发剩余保留原采购履约单号。
 */
export const nextPurchaseLyDerivedCode = (sourceCode: string, existingCodes: string[]): string => {
  const src = parsePurchaseLyCode(sourceCode);
  if (!src) throw new Error(`非法采购履约单编号，无法分配派生号：${sourceCode}`);
  const maxN = existingCodes
    .map(parsePurchaseLyCode)
    .filter((p): p is PurchaseLyCodeParts => !!p && p.parentCode === src.parentCode && p.mValue === src.mValue)
    .reduce((mx, p) => Math.max(mx, p.nValue), src.nValue);
  return makePurchaseLyCode(src.parentCode, src.mValue, maxN + 1);
};

/**
 * 生成销售退货单编号：销售单编号 + TH + 2 位序号（01 起，同一销售单内递增）。
 * 运输到确收阶段发起的退货只生成退货单，不生成履约单、不占用 m。
 */
export const genReturnCode = (soCode: string, existingReturnCodes: string[]): string => {
  const root = soRootOf(soCode);
  const prefix = `${root}TH`;
  const max = existingReturnCodes.reduce((m, c) => {
    if (!c.startsWith(prefix)) return m;
    const rest = c.slice(prefix.length);
    if (!/^\d+$/.test(rest)) return m;
    return Math.max(m, Number(rest) || 0);
  }, 0);
  return `${prefix}${pad(max + 1, 2)}`;
};
