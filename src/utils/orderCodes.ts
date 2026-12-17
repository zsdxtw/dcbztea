/**
 * 销售单编号体系（全局统一，见项目规则「销售单编号规则」）
 *
 * 销售单（母单）：`XS-` + 10 位数字（YYMMDD + 4 位序号，按 Asia/Shanghai 自然日从 0001 起）
 *   例：XS-2612170001
 * 销售履约单：`XSLY-` + 销售单的 10 位数字 + 2 位序号（01 起，同一销售单内递增）
 *   例：XSLY-261217000101
 * 销售发货单：履约单号 + `-FH` + 2 位序号（01 起，**同一履约单内**递增，不跨履约单全局编号）
 *   例：XSLY-261217000101-FH01
 * 销售退货单：销售单编号 + `TH` + 2 位序号（01 起，同一销售单内递增）
 *   例：XS-2612170001TH01
 */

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

/** 取编号中的 10 位数字段（YYMMDD + 4 位序号），兼容新旧格式 */
export const soDigitsOf = (code: string): string => {
  const m = /(\d{10})/.exec(code.replace(/^XSLY-/, '').replace(/^XS-?/, ''));
  return m ? m[1] : '';
};

/**
 * 由任意订单 / 履约单 / 发货单 / 退货单编号取母销售单编号。
 * 新格式：XSLY-<10位><2位>(-FHnn)? / XS-<10位>(THnn)?；兼容旧格式 XS<10位>(-LYnn)?(-FHnn)?
 */
export const soRootOf = (code: string): string => {
  const ly = /^XSLY-(\d{10})\d{2}(?:-FH\d{2,3})?$/.exec(code);
  if (ly) return `XS-${ly[1]}`;
  const xs = /^XS-(\d{10})(?:TH\d{2,3}|-LY\d{2,3}|-FH\d{2,3})?$/.exec(code);
  if (xs) return `XS-${xs[1]}`;
  return code.replace(/(?:-LY\d{2,3}(?:-FH\d{2,3})?|-FH\d{2,3}|TH\d{2,3})$/, '');
};

/**
 * 发货单所属的履约单编号：
 * - 已带 -FHnn → 去掉 -FHnn 后即履约单号；
 * - XSLY-<10位><2位> → 自身；
 * - 母销售单 / 旧格式 → 转成该销售单的履约单 01（`XSLY-<10位>01`）。
 */
const fulfillmentBaseOf = (code: string): string => {
  if (/-FH\d{2,3}$/.test(code)) return code.replace(/-FH\d{2,3}$/, '');
  const ly = /^XSLY-(\d{10})\d{2}$/.exec(code);
  if (ly) return code;
  const digits = soDigitsOf(code);
  if (digits) return `XSLY-${digits}01`;
  return code;
};

/** 从编号中解析序号（非指定前缀或非纯数字返回 0） */
const seqOf = (code: string, prefix: string): number => {
  if (!code.startsWith(prefix)) return 0;
  const rest = code.slice(prefix.length);
  if (!/^\d+$/.test(rest)) return 0;
  const n = Number(rest);
  return Number.isFinite(n) ? n : 0;
};

/** 生成销售单编号：`XS-` + YYMMDD + 4 位序号（同日已有编号最大值 + 1；兼容旧版无横线前缀） */
export const genSalesOrderCode = (existingMotherCodes: string[], date = new Date()): string => {
  const dateKey = soDateKey(date);
  const prefixes = [`XS-${dateKey}`, `XS${dateKey}`];
  const max = existingMotherCodes.reduce(
    (m, c) => Math.max(m, ...prefixes.map((prefix) => seqOf(c, prefix))),
    0,
  );
  return `XS-${dateKey}${pad(max + 1, 4)}`;
};

/** 生成销售履约单编号：`XSLY-` + 销售单 10 位数字 + 2 位序号（该销售单下已有履约单最大值 + 1） */
export const genFulfillmentCode = (soCode: string, existingChildCodes: string[]): string => {
  const digits = soDigitsOf(soCode);
  const root = digits ? `XSLY-${digits}` : `XSLY-${soDigitsOf(soRootOf(soCode))}`;
  const max = existingChildCodes.reduce((m, c) => Math.max(m, seqOf(c, root)), 0);
  return `${root}${pad(max + 1, 2)}`;
};

/**
 * 履约单编号（展示 / 生成发货单用）：任何一张履约单都有独立编号。
 * 拆单后的子履约单直接用自身编号；整单转履约时按规则生成 `XSLY-<10位>01`。
 */
export const fulfillmentNoOf = (code: string, parentCode?: string): string => {
  if (parentCode) return code;
  if (/^XSLY-\d{12}$/.test(code)) return code;
  const digits = soDigitsOf(code);
  return digits ? `XSLY-${digits}01` : code;
};

/**
 * 生成销售发货单编号：履约单编号 + `-FH` + 2 位序号（同一履约单内递增）
 * @param fulfillmentCode 履约单编号；未拆分时传 `XSLY-<10位>01`
 * @param existingShipmentNos 该履约单下的全部发货单编号
 */
export const genShipmentCode = (fulfillmentCode: string, existingShipmentNos: string[]): string => {
  const base = fulfillmentBaseOf(fulfillmentCode);
  const prefix = `${base}-FH`;
  const max = existingShipmentNos.reduce((m, c) => Math.max(m, seqOf(c, prefix)), 0);
  return `${prefix}${pad(max + 1, 2)}`;
};

/**
 * 发货单序号登记表：同一履约单下自营包裹与采购包裹共用一套 FH 序号。
 * 生成前先并入调用方已知编号（跨 Store 视角），再取最大值 + 1。
 */
const shipmentSeq = new Map<string, number>();

const fhSeqOf = (no: string, base: string): number => {
  const prefix = `${base}-FH`;
  return no.startsWith(prefix) ? Number(no.slice(prefix.length)) || 0 : 0;
};

/** 登记已知发货单号（种子数据 / 外部导入），同步该履约单最大序号 */
export const registerShipmentNo = (no: string): void => {
  const base = fulfillmentBaseOf(no);
  shipmentSeq.set(base, Math.max(shipmentSeq.get(base) ?? 0, fhSeqOf(no, base)));
};

/** 生成下一个发货单编号（同一履约单下递增，自动并入已知编号） */
export const nextShipmentCode = (fulfillmentCode: string, knownNos: string[] = []): string => {
  const base = fulfillmentBaseOf(fulfillmentCode);
  let max = shipmentSeq.get(base) ?? 0;
  for (const no of knownNos) max = Math.max(max, fhSeqOf(no, base));
  const next = max + 1;
  shipmentSeq.set(base, next);
  return `${base}-FH${pad(next, 2)}`;
};

/**
 * 生成销售退货单编号：销售单编号 + TH + 2 位序号（01 起，同一销售单内递增）。
 * 销售履约单的退货单均挂在母销售单下统一编号。
 */
export const genReturnCode = (soCode: string, existingReturnCodes: string[]): string => {
  const root = soRootOf(soCode);
  const prefix = `${root}TH`;
  const max = existingReturnCodes.reduce((m, c) => Math.max(m, seqOf(c, prefix)), 0);
  return `${prefix}${pad(max + 1, 2)}`;
};
