import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEQ_CHARS,
  SEQ_DIM_CAPACITY,
  encodeSeqValue,
  decodeSeqDimension,
  parseFulfillmentCode,
  makeFulfillmentCode,
  compareFulfillmentCodes,
  nextGlobalFulfillmentCode,
  nextPartialShipmentCode,
  nextPartialReturnCode,
  fulfillmentNoOf,
  soRootOf,
  soDigitsOf,
  genSalesOrderCode,
  genReturnCode,
} from './orderCodes.ts';

const SO = 'XS-2612190001';

test('序列字符集映射：1..9 → 1..9，10 → a，35 → z', () => {
  assert.equal(SEQ_CHARS.length, 35);
  assert.equal(SEQ_DIM_CAPACITY, 1260);
  assert.equal(encodeSeqValue(1), '1');
  assert.equal(encodeSeqValue(9), '9');
  assert.equal(encodeSeqValue(10), 'a');
  assert.equal(encodeSeqValue(35), 'z');
});

test('溢出方案 C：0 转义 + 两位 base35（36→011、37→012、45→01a、71→021）', () => {
  assert.equal(encodeSeqValue(36), '011');
  assert.equal(encodeSeqValue(37), '012');
  assert.equal(encodeSeqValue(45), '01a');
  assert.equal(encodeSeqValue(71), '021');
  assert.equal(encodeSeqValue(1260), '0zz');
  assert.throws(() => encodeSeqValue(0));
  assert.throws(() => encodeSeqValue(1261));
});

test('单维解码往返 1..1260，且拒绝大写/非法', () => {
  for (let v = 1; v <= SEQ_DIM_CAPACITY; v++) {
    assert.equal(decodeSeqDimension(encodeSeqValue(v)), v);
  }
  for (const bad of ['', '0', '00', '0A1', 'A', '1a', '0111', 'z1']) {
    assert.equal(decodeSeqDimension(bad), null, `应拒绝：${bad}`);
  }
});

test('履约单编号解析与生成', () => {
  const p = parseFulfillmentCode(`${SO}-LY11`);
  assert.deepEqual(p, { soCode: SO, m: '1', n: '1', mValue: 1, nValue: 1 });
  assert.equal(parseFulfillmentCode(`${SO}-LY91`)?.mValue, 9);
  assert.equal(parseFulfillmentCode(`${SO}-LYa1`)?.mValue, 10);
  assert.equal(parseFulfillmentCode(`${SO}-LY1a`)?.nValue, 10);

  assert.equal(makeFulfillmentCode(SO, 1, 1), `${SO}-LY11`);
  assert.equal(makeFulfillmentCode(SO, 36, 1), `${SO}-LY0111`);
  assert.equal(makeFulfillmentCode(SO, 1, 36), `${SO}-LY1011`);
  assert.equal(makeFulfillmentCode(SO, 36, 36), `${SO}-LY011011`);
  assert.equal(parseFulfillmentCode(`${SO}-LY0111`)?.mValue, 36);
  assert.equal(parseFulfillmentCode(`${SO}-LY1011`)?.nValue, 36);
  assert.equal(parseFulfillmentCode(`${SO}-LY011011`)?.nValue, 36);
  assert.equal(makeFulfillmentCode(SO, 71, 1), `${SO}-LY0211`);
  assert.equal(parseFulfillmentCode(`${SO}-LY0211`)?.mValue, 71);
  assert.throws(() => makeFulfillmentCode(SO, 1, 1261));
});

test('拒绝大写、旧格式 XSLY-、-FH 与非法输入', () => {
  for (const bad of [
    'XSLY-261219000101',
    `${SO}-LYA1`,
    `${SO}-LY1A`,
    `${SO}-FH01`,
    `${SO}-LY01`,
    `${SO}-LY1`,
    `${SO}-LY111`,
    `${SO}-LY1111`,
    'XS-2612190001-LY11-FH01',
    'XS-2612190001-LY11-LY11',
  ]) {
    assert.equal(parseFulfillmentCode(bad), null, `应拒绝：${bad}`);
  }
});

test('排序按字符序数值比较（1<…<9<a<…<z，扩展按数值）', () => {
  const codes = [`${SO}-LY12`, `${SO}-LY1a`, `${SO}-LY21`, `${SO}-LY11`, `${SO}-LY1z`, `${SO}-LY1011`];
  const sorted = [...codes].sort(compareFulfillmentCodes);
  assert.deepEqual(sorted, [
    `${SO}-LY11`,
    `${SO}-LY12`,
    `${SO}-LY1a`,
    `${SO}-LY1z`,
    `${SO}-LY1011`,
    `${SO}-LY21`,
  ]);
});

test('全局分配器：首次分发 LY11；多主体顺序顺延；全局最大 m 溢出 z 后用扩展码', () => {
  assert.equal(nextGlobalFulfillmentCode(SO, []), `${SO}-LY11`);
  const used: string[] = [];
  const a = nextGlobalFulfillmentCode(SO, used);
  used.push(a);
  const b = nextGlobalFulfillmentCode(SO, used);
  used.push(b);
  const c = nextGlobalFulfillmentCode(SO, used);
  assert.deepEqual([a, b, c], [`${SO}-LY11`, `${SO}-LY21`, `${SO}-LY31`]);

  const allM = Array.from({ length: 35 }, (_, i) => makeFulfillmentCode(SO, i + 1, 1));
  assert.equal(nextGlobalFulfillmentCode(SO, allM), `${SO}-LY0111`);
  assert.equal(parseFulfillmentCode(nextGlobalFulfillmentCode(SO, allM))?.mValue, 36);
});

test('部分发货方案 A：原 m 不变、n 顺延；9→a、z→方案 C；最终剩余沿用原号', () => {
  const src = `${SO}-LY11`;
  assert.equal(nextPartialShipmentCode(src, [src]), `${SO}-LY12`);
  // 多轮：LY11 发 30 → LY12；再发 20 → LY13；剩 50 仍用 LY11
  const existing1 = [src, `${SO}-LY12`];
  assert.equal(nextPartialShipmentCode(src, existing1), `${SO}-LY13`);
  // 9 → a
  const existing2 = [
    src,
    ...Array.from({ length: 8 }, (_, i) => makeFulfillmentCode(SO, 1, i + 2)),
  ];
  assert.equal(nextPartialShipmentCode(src, existing2), `${SO}-LY1a`);
  // z → 方案 C 扩展
  const existing3 = [src, ...Array.from({ length: 34 }, (_, i) => makeFulfillmentCode(SO, 1, i + 2))];
  assert.equal(existing3.length, 35);
  const next = nextPartialShipmentCode(src, existing3);
  assert.equal(parseFulfillmentCode(next)?.nValue, 36);
  assert.equal(next, `${SO}-LY1011`);
  // 原号最终发完：始终是原号本身
  assert.equal(fulfillmentNoOf(src), src);
});

test('部分退回：未退回继承原号，退回部分取全局最大 m + 1、n=1；多次持续顺延', () => {
  const existing = [`${SO}-LY11`, `${SO}-LY21`, `${SO}-LY31`];
  const r1 = nextPartialReturnCode(`${SO}-LY11`, existing);
  assert.equal(r1, `${SO}-LY41`);
  const existing2 = [...existing, r1];
  // 原 LY12（含原 m=1、n=2）部分退回 → 退回部分 LY51，未退回仍为 LY12
  const r2 = nextPartialReturnCode(`${SO}-LY12`, existing2);
  assert.equal(r2, `${SO}-LY51`);
  // 当前履约单 m=2 部分退回时也不按局部 m+1
  const r3 = nextPartialReturnCode(`${SO}-LY21`, [r1, r2, ...existing]);
  assert.equal(r3, `${SO}-LY61`);
});

test('比单多主体：最大金额主体继承原号，其余按全局最大 m 顺延，未中标剩余排最后', () => {
  // 整单发起：先预留原号 LY11
  const original = nextGlobalFulfillmentCode(SO, []);
  assert.equal(original, `${SO}-LY11`);
  const used = [original];
  // 其他中标主体 B、C 依次全局顺延
  const b = nextGlobalFulfillmentCode(SO, used);
  used.push(b);
  const c = nextGlobalFulfillmentCode(SO, used);
  used.push(c);
  // 未中标/流标汇总生成新的待分发履约单
  const remain = nextGlobalFulfillmentCode(SO, used);
  assert.deepEqual([b, c, remain], [`${SO}-LY21`, `${SO}-LY31`, `${SO}-LY41`]);
  // 该销售单此前已有 LY21：B 取 LY31、剩余取 LY41
  const usedWithPrior = [original, `${SO}-LY21`];
  assert.equal(nextGlobalFulfillmentCode(SO, usedWithPrior), `${SO}-LY31`);
  assert.equal(nextGlobalFulfillmentCode(SO, [...usedWithPrior, `${SO}-LY31`]), `${SO}-LY41`);
});

test('母销售单根编号、展示号与退货单编号', () => {
  assert.equal(soRootOf(`${SO}-LY11`), SO);
  assert.equal(soRootOf(`${SO}-LY011011`), SO);
  assert.equal(soRootOf(`${SO}TH02`), SO);
  assert.equal(soRootOf(SO), SO);
  assert.equal(soDigitsOf(`${SO}-LY11`), '2612190001');
  assert.equal(fulfillmentNoOf(SO), `${SO}-LY11`);
  assert.equal(fulfillmentNoOf(`${SO}-LY12`), `${SO}-LY12`);
  // 无旧格式兜底合成
  assert.equal(fulfillmentNoOf('XSLY-261219000101'), 'XSLY-261219000101');

  const day = new Date('2026-12-19T04:00:00Z'); // Asia/Shanghai 2026-12-19 12:00
  assert.equal(genSalesOrderCode([SO], day), 'XS-2612190002');
  assert.equal(genSalesOrderCode([], day), 'XS-2612190001');
  assert.equal(genReturnCode(`${SO}-LY11`, [`${SO}TH01`]), `${SO}TH02`);
  assert.equal(genReturnCode(SO, []), `${SO}TH01`);
});
