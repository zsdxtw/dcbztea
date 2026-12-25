# 茶叶管理系统 - 项目规则

## 商品编码规则

商品编号共计 **12 位**，格式如下：

```
一级分类(1位) + 二级分类(2位) + 品牌编号(3位) + 顺序号(5位) + 校验位(1位)
```

### 各段说明

| 段落 | 位数 | 说明 |
|------|------|------|
| 一级分类 | 1位 | 茶叶=1, 茶具=2, 茶周边=3, 其他=4 |
| 二级分类 | 2位 | 按分类管理中各一级分类下的顺序从01开始编号 |
| 品牌编号 | 3位 | 联动品牌管理中的品牌编号（原始3位编号，如001、010、027） |
| 顺序号 | 5位 | 每个品牌下从00001开始按建档顺序编号 |
| 校验位 | 1位 | 0-9随机数字 |

### 示例

- `101001000013` = 茶叶(1) + 绿茶(01) + 西湖牌(001) + 00001 + 3
- `102006000017` = 茶叶(1) + 红茶(02) + 正山堂(006) + 00001 + 7
- `103010000024` = 茶叶(1) + 青茶(03) + 八马(010) + 00002 + 4

### 关键约束

1. **品牌编号联动**：商品编号中的品牌编号部分直接使用品牌管理中的3位原始编号，不做截取
2. **编号不可变**：已建立的商品编号不因分类管理中的新增/删除而改变
3. **分类删除保护**：分类管理中，若某分类下存在商品则不允许删除该分类
4. **二级分类编号**：茶叶二级分类为 绿茶01、红茶02、青茶03，白茶04、黄茶05、黑茶06、花草茶07

### 相关文件

- 编码工具函数：`src/utils/productCode.ts`
- 品牌数据源（含编号）：`src/data/brands.tsx`
- 分类数据源：`src/data/productCategories.tsx`
- 商品数据：`src/data/teaProducts.tsx`

---

## 销售单编号规则

销售体系共 **4 类单据编号**，全部以销售单编号为根，逐层派生。

> **术语统一**：`销售单编号` = `销售单订单号` = `销售单号`（同一字段 `ExternalOrder.code`），界面与文档统一使用「销售单编号」。

### 编号格式

| 单据 | 格式 | 示例 |
|------|------|------|
| 销售单 | `XS-` + **10 位数字**（年月日 6 位 YYMMDD，Asia/Shanghai + 4 位顺序号，从 0001 起） | `XS-2612170001` |
| 销售履约单 | `<母销售单编号>-LY<m><n>`，m、n 各自为标准单字符序列 `1..9、a..z`（共 35 值；10→`a`、35→`z`）；溢出用 `0` 转义 + 两位 base35（36→`011`） | `XS-2612170001-LY11` |
| 销售退货单 | `<母销售单编号>TH` + 2 位序号（从 01 起） | `XS-2612170001TH01` |

> **销售发货单号已取消**：不再存在对外展示的销售发货单号 / `-FH` 编号；底层发货单据使用内部 `shipmentId`（UUID / `SHP-...`），包裹使用内部标识 `packageNo`（`PKG-...`）。采购发货单保留内部编号 `采购单号-S01`（不再使用 `-FH`）。

### 编号约束

1. **销售单序号**：`XS-` + 10 位数字（YYMMDD + 4 位），按 Asia/Shanghai 自然日从 `0001` 开始，同日新增依次递增（跨日重新从 0001 起）
2. **履约单双维序号**：`m` 为同一母销售单下履约单的全局序号、`n` 为同一履约单元下的发货记录序号（`1:0..1`，一履约单最多 1 条发货记录；一次发货多包裹只占 1 个 n 并共享内部 `shipmentId`）。每个维度 1..1260（35 单字符 + 35×35 `0` 转义扩展），**只生成小写、解析拒绝大写**；不回收、不回绕。
3. **分配器**：全局 `m` 取当前销售单下已用最大 m + 1（含已退役历史号，不复用）；`n` 仅部分发货取同 m 下下一个未用 n（发出部分取新履约单，原履约单号归未发剩余），最终发完用原号。部分退回/无中标余量等同样使用全局最大 m + 1、n = 1。
4. **退货单序号**：销售履约单运输到确收阶段发起的退货挂在母销售单下统一编号 `THnn`，只生成退货单，不生成履约单、不占 m、原履约单号不变。
5. **层级关系**：一个销售单（母单）→ N 个销售履约单（`1:N`，拆分前母单自身即虚拟 `LY11`）；一个履约单 → 0..1 条发货记录 → N 个内部包裹；退货单挂母销售单。
6. **编号不可变**：已生成的履约单编号不因后续拆单、分发、发货、结算等操作改变（除规则明确的原号继承/部分发货/整体退回换号外）；**不做旧 `XSLY-` / `-FH` 兼容、别名映射或迁移**。
7. **履约单号展示口径**：未拆分的母销售单对外展示为其虚拟履约单号 `<母单>-LY11`；拆单后各履约单均为独立 `LY<m><n>` 子单（`parentCode` 指向母单）。底层发货单据（内部 UUID）可贯穿采购与销售，对外统一只展示销售履约单号；`履约单:发货记录 = 1:0..1`，`履约单:包裹 = 1:N`。

### 相关文件

- 编号工具函数：`src/utils/orderCodes.ts`（`genSalesOrderCode` / `makeFulfillmentCode` / `parseFulfillmentCode` / `compareFulfillmentCodes` / `nextGlobalFulfillmentCode` / `nextPartialShipmentCode` / `nextPartialReturnCode` / `genReturnCode` / `soRootOf` / `fulfillmentNoOf`）
- 订单分发 Store：`src/stores/orderFlowStore.ts`
- 采购/包裹 Store：`src/stores/purchaseStore.ts`
- 退货 Store：`src/stores/returnStore.ts`
- 新建销售单页：`src/pages/sales/OrderEntry.tsx`

---

## 采购与仓储单据编号规则

统一口径：**前缀与日期之间保留一个横线，日期与顺序号之间不加横线**；按日从 `0001` 起，删除不回收，生成后不变。

| 单据 | 格式 | 示例 |
|------|------|------|
| 采购申请 | `CGSQ-` + 年月日 6 位 + 4 位顺序号 | `CGSQ-2612030001` |
| 采购单 | `CG-` + 年月日 6 位 + 4 位顺序号 | `CG-2612030001` |
| 采购发货单（内部） | 采购单编号 + `-S` + 2 位顺序号 | `CG-2612030001-S01` |
| 采购退货单 | `CGTH-` + 年月日 6 位 + 4 位顺序号 | `CGTH-2612030001` |
| 采购结算单 | `CGJS-` + 年月日 6 位 + 4 位顺序号 | `CGJS-2612030001` |
| 入库单 | `RK-` + 年月日 6 位 + 4 位顺序号 | `RK-2612030001` |
| 销售出库单（内部） | `CK-` + 年月日 6 位 + 发货仓类型码（`ZY` 自有仓 / `HZ` 合作仓 / `WB` 外部仓）+ 当天全局 4 位顺序号（独立序列，不嵌履约单号，序号跨仓库类型共用；历史 `履约单号+CKnn`、`CK-2612230001` 式单号不回收、不改写） | `CK-261224-ZY0001`、`CK-261224-HZ0002` |
| 调拨单 | `CCDB-` + 年月日 6 位 + 4 位顺序号 | `CCDB-2612030001` |
| 盘点单 | `CCPD-` + 年月日 6 位 + 4 位顺序号 | `CCPD-2612030001` |
| 其他出入库单 | `CCQT-` + 年月日 6 位 + 4 位顺序号 | `CCQT-2612030001` |

### 关键约束

1. **销售侧派生**：销售履约单 = `<母销售单>-LY<m><n>`（双维 35 字符序 / 扩展）；销售退货单 = `<母销售单>THnn`；销售侧**无对外发货单号**。
2. **采购发货单挂母单**：内部序号 `-S` 在同一采购单下从 `01` 起；直发客户时 `PurchaseShipment.salesFulfillmentCode` 记录对外销售履约单号，库存销售包裹 `orderCode` 同步记录履约单号，采购底层单据可贯穿采购与销售。
3. **包裹标识**：仓储出库/直发/合作商发货统一使用内部包裹标识 `PKG-...` 与共享 `shipmentId`，`orderFlowStore.buildPartialShipment` 负责部分发货派生新履约单（同 m 下一个未用 n），多包裹共享内部 shipmentId。
4. **解析兼容**：只解析新格式；`soRootOf` 剥离 `-LY<m><n>` / `THnn` 取母单根号，旧 `XSLY-` / `-FH` 不再识别（不做兼容/别名/迁移）。

### 相关文件

- 销售编号：`src/utils/orderCodes.ts`
- 采购/仓储编号：`src/stores/inventoryStore.ts`（`genDailyCode`）、`src/stores/purchaseStore.ts`、`src/stores/settlementStore.ts`（`nextCode`）

---

## 销售履约规则

销售单分发完成后进入**销售履约环节**，按销售履约单（未拆分时为母销售单本身）跟踪。

### 状态体系（销售单状态与履约单状态分开）

**销售单**：订单状态（未处理 / 处理中 / 已办结 / 已取消）+ 分发进度 / 履约进度 / 结算进度三个聚合（按履约单维度，x/y 分母为有效履约单数）。
- 订单状态：尚未送分发、未生成履约单 → 未处理；其下全部履约单办结 → 已办结；全部取消 → 已取消；其余 → 处理中。

**履约单**：分发状态 / 履约状态 / 结算状态 / 订单进度四块。

| 状态块 | 取值 |
|--------|------|
| 分发状态 | 待分发、自营待接单、转派比单中、转派待接单、分发已完成（已接单） |
| 履约状态 | 待接单、已接单、运输中、已妥投、已确收、已取消、已退货 |
| 结算状态 | 收款（未收款/已收款）× 开票（未开票/已开票）组合展示，如「未收款·已开票」 |
| 订单进度 | 分发中、履约中、结算中、已办结、已取消 |

- 已取消不出现在分发状态中，取消后订单进度＝已取消；已取消 / 已退货的履约单在「履约单履约」等订单列表的「已取消/退货」页签查看（见下文「三端订单状态页签」）。
- 订单进度判定优先级：已取消 → 已办结 → 结算中 → 分发中 → 履约中。
- 已确收履约单在「销售单管理 → 履约单结算」页发起对账结算（订单进度→结算中），登记收款 / 开票；收款+开票完成自动已办结，已收款未开票可手工办结。
- **自营待接单（与合作商待接单同口径）**：分发选「自营」后订单进入**待接单**（`processStatus='self_pending'`、`fulfillment.stage='pending_accept'`，只写来单时间），在自营工作台「订单管理 › 自营订单」点击**接单**后才进入**已接单**（写接单时间，`processStatus='processed'`）；待接单不可库存发货 / 以销定采。已接单订单做两件事：**库存发货**、**以销定采**。
- **自营待接单入口**：履约单分发页流程图上路恢复「自营待接单」节点（`self_pending`，可点击筛选、可取回）。
- **分发已完成（已接单）**：分发状态 `processed` 的列表名称统一为「分发已完成（已接单）」，且该集合**只含尚未产生任何发货单的履约单**——订单一旦进入发货阶段（产生发货单）即自动移出该集合。

#### 三端订单状态页签（打开菜单默认选中「待接单」）

| 页面 | 状态页签 |
|------|----------|
| 管理后台「销售 → 销售单管理 → 履约单履约」 | 全部、待接单、已接单、运输中、已妥投、已确收、已取消/退货 |
| 自营工作台「自营订单」 | 全部、待接单、已接单、运输中、已妥投、已确收、已取消/退货 |
| 合作商工作台「订单处理 → 销售订单」 | 全部、待接单、已接单、运输中、已妥投、已确收、结算中、已结算、已取消/退货 |

- **已取消/退货页签**：已取消与已退货合并为一个页签「已取消/退货」，列表内每条记录的状态仍各自显示「已取消」或「已退货」
- **已取消**：下单人在订单**还未开始发货**时取消该订单。已开始运输（运输中 / 已妥投 / 已确收）的订单不可取消（`cancelOrder` 拦截），须走销售退货
- **已退货**：下单人在订单**已经开始运输**时发起退货（「发起销售退货」仅允许运输中 / 已妥投 / 已确收的履约单）。履约单只要存在**未被拒绝**的退货单即整单归入「已退货」（`isReturnedOrder`，按履约单 id / 履约单编号 / 母销售单编号关联），列表只保留一条已退货记录；行模型见 `src/utils/fulfillmentRows.ts`
- **退回 ≠ 取消 / 退货**：销售订单的「退回」（管理后台称「取回」）指自营用户或合作商把分发到自己名下的订单退回管理后台重新分发处理，见下文「取回 / 退回规则」
- **合作商工作台「结算中 / 已结算 / 退货处理」**：「结算中」＝已启动结算但未完成结算的履约单（已发起对账结算 `settlementStarted`，或已进入销售结算单 `statementOfOrder`），且回款尚未全部完成；「已结算」＝回款已完成（`receiveStateOf`＝已收款）；「退货处理」为原「退货管理」按钮（弹窗内嵌退货管理列表），处理管理后台推送的客户退货

#### 自营订单发货处理（现行）

1. **库存发货**（原「出库发货」）：弹窗选仓库（三类：自有仓 / 合作仓〔仅接受寄存的〕/ 外部仓）→ 按商品填各仓本次发货数量（上限＝待安排与该仓可用库存；「自动分配」现行顺序为外部仓 → 合作仓 → 自有仓，是否调整待拍板）→ 按仓各生成一张销售出库单（独立序列 `CK-yymmdd-ZY/HZ/WBnnnn`，按发货仓类型取 ZY / HZ / WB，当天全局顺序号）并按批次预留。自有仓出库单进入自营工作台「出库作业」或「仓储 → 出入库作业 → 销售出库」，仓管拣货出库填物流；外部仓、合作仓出库单由线下仓库拣货发货后，在「销售出库 / 出库作业」「待登记发货」填快递公司与单号确认（合作仓出库单同时推送合作商工作台「供货订单 · 寄存代发」，须整单发出）；出库完成后回写自营包裹并自动更新订单**已发货数量**（`selfOutboundCompleted`）。部分发货拆单时，本次出库单（`orderId/orderCode`）与打包记录自动改挂新履约单并记录「原履约单 → 承接履约单」，同时按实发数量把原履约单未下单采购申请、未发货采购单拆给新履约单（`splitSourcesForNewChild`）；已有发货 / 到货 / 预付的采购单保留在原单不拆，避免拆断应付与对账。
2. **以销定采**：弹窗按商品填采购数量 + 是否允许直发 + 需求到货时间 → 生成采购申请（`CGSQ-`，`kind='sales'`、`allowDirect`），进入「采购 → 采购管理 → 采购申请」；采购在「生成采购单」时确定供货方、采购价、实际采购数量，并按商品分配**直发 / 入库数量**，两种类型自动拆成两张采购单（一张采购单只含一个类型 + 一个供货方）。直发登记发货后自动计入订单已发货数量；入库到货后按规则 5 自动预留并生成待确认出库单，自营确认后出库，未计入需求的尾货回到「待安排」。
3. **数量账（商品维度）**：`已发货 / 待出库 / 采购中 / 可安排`，口径见 `src/utils/selfLedger.ts`；一个订单可多次部分发货、部分采购，未安排数量保留为可安排。
4. **状态档位**：待接单 → 已接单（未发完含部分发货，副标签显示已发 x/M 件）→ 运输中（已全部发出）→ 已妥投（已全部妥投）→ 已确收（全部发货单已确收）；已取消 / 已退货见对应页签。「部分发货」不作为主状态，口径见下文「多次发货与主状态」。
5. **职责边界**：自营只决定「发多少、从哪个仓发、采多少、是否允许直发」；供货方、采购价、直发/入库数量由后台采购决定（自营不再指定供货方，采购可替换）。

### 履约状态链

`待接单` → `已接单` → `运输中` → `已妥投` → `已确收`

| 状态 | FulfillmentStage | 说明 |
|------|------------------|------|
| 待接单 | `pending_accept` | 已分发到自营 / 合作商，等待接单 |
| 已接单 | `accepted` | 自营或合作商已接单，进入备货/采购 |
| 运输中 | `shipping` | 已登记发货（自营分仓发货 / 合作商包裹） |
| 已妥投 | `transit` | 全部包裹物流妥投或客户签收 |
| 已确收 | `confirmed` | 客户确认收货（合作商链结算后置为该状态） |

### 履约五节点时间

| 字段 | 名称 | 写入时机 |
|------|------|----------|
| `arriveTime` | 来单时间 | 分发到自营 / 合作商（转派定案、选择自营路径、比单定标） |
| `acceptTime` | 接单时间 | 自营接单 / 合作商终端接单 |
| `shipTime` | 发货时间 | 自营分仓发货、到货出库、合作商发货登记 |
| `deliverTime` | 妥投时间 | 全部包裹妥投 / 合作商物流妥投、客户签收 |
| `confirmTime` | 确收时间 | 客户确认收货（合作商链为结算完成） |

### 待接单操作

| 端 | 操作 | 规则 |
|----|------|------|
| 管理后台 | 查看 / 取回 | 从自营或合作商主动取回；支持整体取回与部分取回（已接单含部分发货亦可取回未发部分） |
| 合作商工作台 | 查看 / 接单 / 退回 | 接单需弹窗确认；退回支持整单或部分未发（退回部分生成新履约单，剩余沿用原单号） |
| 自营订单 | 查看 / 接单 / 退回 | 接单前只显示「接单」，接单后才显示「库存发货 / 以销定采」；待接单 / 已接单可退回（整单或部分未发） |

**退回 / 取回与退货规则（`splitBackOrder` 统一实现，术语严格区分）**：

- **退回**：待接单 / 已接单阶段，合作商把订单退回淡茶半盏后台（或管理后台取回）；
- **退货**：履约单进入运输到确收阶段后发起，只生成 `XS-…THnn` 退货单，不生成履约单、不占 `m`、原履约单号不变。

1. **可退回/取回状态**：待接单、已接单（含部分发货）；运输中及之后不支持退回/取回（只能发起退货生成 TH 单）
2. **可退数量**：`可退 = 履约数量 − 已发货数量`，按商品计算；已发货部分不可退回/取回
3. **全部退回**：原履约单号保留已退回历史、不复用；退回单进入待分发取**全局新 m + 1、n = 1**（原号不回收），清空履约主体/时间线/包裹/采购关联，源标签继承；母单未拆分时新建子履约单承接，母单归档
4. **部分退回**：未退回部分完整继承原履约单号（含原 m 与 n，不回退到 LY11）；退回部分取**当前销售单全局已用最大 m + 1、n = 1**（不是当前履约单 m+1），多次部分退回持续全局顺延（如 LY41、LY51）；采购按转走数量扣减未发货数量
5. **管理后台取回**：recall 场景保持原号直接回到分发-待处理；已接单部分取回按部分退回规则处理；三端共用一套逻辑与时间线
6. **来源标签**：按原分发来源标注 `自营取回` / `指定取回` / `报备取回` / `比单取回`，新履约单继承该标签

### 关键约束

1. **数据落位**：时间线存于 `ExternalOrder.fulfillment`（`FulfillmentTimeline`），`stage` 为当前履约状态
2. **动作驱动**：所有节点时间由订单流转动作写入，不允许页面直接改写
3. **三端一致**：管理后台销售单履约、合作商工作台订单处理、自营工作台订单管理使用同一套状态与时间口径（`src/utils/fulfillment.ts`）
4. **旧数据兜底**：无 `fulfillment` 的历史订单按 `processStatus` / `partnerStatus` 推导状态，时间显示 `—`
5. **部分发货方案 A**：原履约单号归未发剩余（未发货时允许 0 条发货记录）；本次发出部分取同 `m` 下下一个未用 `n` 生成新履约单；最终发完用原号。**一履约单最多 1 条发货记录**；一次发货多包裹只占 1 个 `n` 并共享内部 `shipmentId`，`履约单:包裹=1:N`。全部数量发出才进入「运输中」，未发完主状态保持「已接单」并显示进度「部分发货 · 已发 x/M 件」。自营出库拆单后来源单据同步迁移：本次出库单与打包记录改挂新履约单（原单保留其他待出库单），采购申请 / 未发货采购单按实发数量拆分；拆单来源仅在双方操作记录中留痕，列表 / 详情不额外展示
6. **部分妥投 / 部分确收**：同样只用副标签表达——已发完但只有部分包裹妥投为「部分妥投 a/n」，部分包裹确收为「部分确收 a/n」；全部包裹妥投为「已妥投」，全部确收为「已确收」
7. **确收按包裹、结算按履约单**：管理后台可按包裹确认收货（`confirmShipment`），全部包裹确收后履约单进入「已确收」；整单确收入口 `confirmReceipt` 要求全部包裹已妥投。结算按履约单核销并保留内部金额分摊与多次收款，不再按对外发货单核销
8. **三端统一行模型（`src/utils/fulfillmentRows.ts`）**：
   - **一履约单一行**，唯一索引＝履约单号；未拆分的母销售单展示为虚拟履约单 `LY11`；拆单后母单若仍有履约身份则保留虚拟 LY11 单元并纳入排序；
   - 行内聚合多包裹综合状态，已接单未发货也可无包裹行（显示待发剩余）；
   - 包裹仅内部标识 `PKG-...` + 内部 `shipmentId` + 物流信息，不展示任何销售发货单号；
   - 合作商工作台、自营订单、管理后台履约单履约三端共用同一套行模型与订单数据，三端均不再提供「按履约单分组」开关（已移除）。
9. **查询**：三端均支持输入履约单号精准查询；行匹配额外支持内部包裹标识、快递号、物流公司关键字。
10. **列表与详情字段**：管理后台销售单列表为页内双视图 Tab（按销售单分组 / 按履约单平铺），共享筛选/搜索/排序/分页/URL 参数；合作商订单页移除分组按钮、发货单号列与销售单号列（含上级销售单号，合作商工作台内不展示销售单号）；共享详情统一由「查看」按钮进入，入参 `{ salesOrderCode, fulfillmentCode?, defaultTab }`，不记忆上次标签，失效/作废/合并/非法降级销售单标签并提示，>9 个标签支持滚动/折叠，URL 同步 `?so=&ful=&tab=`
11. **拆单母单只作聚合**：母销售单一旦被拆出子履约单，其分发 / 履约身份即清空（`partnerId` / `partnerStatus` / `path` / `fulfillment` / 包裹等），仅作聚合壳；列表只展示真实履约单元（含在履约母单虚拟 `LY11`），不会出现母单号与子单号无序并存或重复编号

### 相关文件

- 履约状态与时间工具：`src/utils/fulfillment.ts`
- 包裹进度与内部包裹标识：`src/utils/shipmentProgress.ts`
- 履约单行模型（一履约单一行，三端共用）：`src/utils/fulfillmentRows.ts`
- 流转写入：`src/stores/orderFlowStore.ts`
- 管理后台：`src/pages/sales/SalesFulfillment.tsx`、`src/pages/sales/SalesOrderDetail.tsx`
- 合作商工作台：`src/pages/partner/PartnerOrders.tsx`
- 自营订单：`src/pages/selfop/SelfopOrders.tsx`、`src/components/selfop/SelfOrderDetailDrawer.tsx`、`src/components/selfop/SelfOutboundDialog.tsx`、`src/components/selfop/SelfDemandDialog.tsx`、`src/components/selfop/selfStage.ts`
- 自营数量账：`src/utils/selfLedger.ts`

---

## 销售路径规则

### 一、三类角色

| 角色 | 分类 | 说明 | 代码定义 |
|------|------|------|----------|
| **淡茶半盏** | 平台方 | 运营主体，连接上下游，采购 + 销售 + 分发 + 结算 | 管理后台 |
| **合作商** | 供货/履约方 | 三类子类型（可多选） | `SupplierType = 'brand' \| 'supplier' \| 'service'` |
| ↳ 品牌商 | 品牌持有方 | 商品品牌的持有者。管理后台维护品牌商档案，淡茶半盏向品牌商发起采购。与供应商/服务商**互斥**（一个合作商不能同时是品牌商和供应商/服务商） | `types: ['brand']` |
| ↳ 供应商 | 差价模式供货方 | 给淡茶半盏供货的公司，一般是品牌的代理商、各地区茶叶门店。差价模式：供应商按约定价格卖给淡茶，淡茶自己决定售价 | `types: ['supplier']` + 合作模式 `coopMode: 'supplier'` |
| ↳ 服务商 | 扣点模式供货方 | 在当地组织客户营销、自行发货履约，但销售逻辑上还是**服务商销售给淡茶半盏**（即服务商先以某个价格把商品卖给淡茶），一般是品牌当地的代理商、茶叶门店或地推营销服务公司。扣点模式：淡茶的售价固定，服务商拿扣点 | `types: ['service']` + 合作模式 `coopMode: 'service'` |
| **客户** | 采购方 | 四类子类型 | `CustomerType = 'direct' \| 'channel' \| 'personal' \| 'platform' \| 'guest'` |
| ↳ 直营客户 | 直接服务的企业客户 | 淡茶半盏直接销售的企业客户。可以走**直接销售**（淡茶→直营客户）或**经平台销售**（淡茶→平台客户→直营客户），销售路径由订单决定 | `type: 'direct'` |
| ↳ 渠道客户 | 二次销售的企业客户 | 淡茶半盏销售给该客户，客户拿回去会二次销售 | `type: 'channel'` |
| ↳ 平台客户 | 集采平台 | 指经过他们销售给直营客户的一些平台（京东慧采、史泰博、易积通等）。淡茶半盏可以**直接销售给平台客户**，也可以**经平台销售给直营客户** | `type: 'platform'` |
| ↳ 个人客户 | 个人消费者 | 淡茶半盏直接销售给个人 | `type: 'personal'` |

> **转派承接方规则（重要）**：销售单分发中的**转派路径（指定 / 比单 / 报备）只允许服务商承接**；品牌商、供应商只用于自营路径的采购入库、采购直发，不参与转派候选、比单报名与报备匹配。代码层在 `orderFlowStore.assignPartner / awardCompare / signUpCompare / matchReportManual` 与分发弹窗、报备选择器中双重校验。
>
> **自营采购对象规则（重要）**：进入自营的订单，其采购对象（采购申请 / 采购单供货方）**只允许品牌商和供应商**；服务商只承接转派采购，不参与自营采购、备货采购与采购报价。代码层在采购申请 / 采购单供货方下拉与 `purchaseStore.createDoc` 中过滤与校验。自营以销定采只提交商品与数量，不再指定供货方。

### 二、买卖关系（核心资金流）

```
采购端（供货链路）：三类合作商 ──销售──▶ 淡茶半盏
  品牌商：淡茶向品牌商发起采购（品牌商可以只持有品牌，也可以兼做供应商）
  供应商：差价模式，淡茶按约定价采购后自己定价销售
  服务商：扣点模式，淡茶售价固定，服务商从售价中拿扣点

销售端（客户链路）：淡茶半盏 ──销售──▶ 四类客户
  直接销售：淡茶 → 直营客户 / 渠道客户 / 平台客户 / 个人客户
  经平台销售：淡茶 → 平台客户（中间层） → 直营客户（终端）
```

> **关键**：服务商在销售链中**不直接卖给客户**，而是先把商品卖给淡茶半盏，再由淡茶半盏卖给客户。服务商的"服务"是在履约端（营销、发货、组织客户），买卖关系还是服务商→淡茶→客户。

### 三、销售端路径编码

销售端有两种路径，用 `ExternalOrder.salesPath` 区分：

| salesPath | 含义 | 客户类型 | 说明 |
|-----------|------|----------|------|
| `direct` | 直接销售 | direct / channel / platform / personal | 淡茶半盏直接销售给客户，中间没有平台 |
| `via_platform` | 经平台销售 | direct（直营客户） | 淡茶半盏通过平台客户销售给直营客户。订单需同时填 `platformCustomerId`（中间平台）和 `customerName`（终端直营客户） |

> **注意**：`salesPath` 只描述销售端的路径，不描述履约端。履约端是自营还是分发由 `path: 'self' | 'distribute'` 决定。

### 四、典型流程（四个核心场景）

#### 流程 1：淡茶向品牌商采购 → 直接销售给四类客户

```
品牌商 ──采购──▶ 淡茶半盏 ──直接销售──▶ 直营客户 / 渠道客户 / 平台客户 / 个人客户
```

- 采购端：PurchaseOrder，合作商类型 `types: ['brand']`
- 销售端：ExternalOrder `salesPath: 'direct'`，`customerType: 'direct'|'channel'|'platform'|'personal'`
- 履约：`path: 'self'`（自营发货）或 `path: 'distribute'`（分发供应商履约）

#### 流程 2：淡茶向品牌商采购 → 经平台销售给直营客户

```
品牌商 ──采购──▶ 淡茶半盏 ──经平台销售──▶ 平台客户 ──平台采买──▶ 直营客户
```

- 采购端：同流程 1，向品牌商采购
- 销售端：ExternalOrder `salesPath: 'via_platform'`，`platformCustomerId` 填中间平台，`customerType: 'direct'`
- 销平台报价/实价：= 销售报价/实价 × (1 − 平台扣点)

#### 流程 3：服务商报备 → 人工匹配后转服务商履约

```
服务商 ──报备订单──▶ 淡茶半盏 ──人工匹配报备──▶ 服务商履约 ──卖给──▶ 淡茶半盏 ──卖给──▶ 客户
```

- 服务商在当地营销获得客户商机 → 合作商工作台报备（`PartnerOrderReportKind = 'self'` 有货源 或 `no_supply` 无货源）
- 淡茶审批报备 → 报备进入有效报备池，等待订单命中
- 分发方式：`transferKind: 'order-opportunity'`（商机报备）或 `'product'`（商品报备）或 `'region'`（区域报备）
- 履约：服务商接单 `coopMode: 'service'` 扣点模式，自行发货
- 销售端路径：服务商的报备订单可以是直接销售也可以是经平台销售，由客户类型决定

#### 流程 4：淡茶自营订单 → 分发履约

```
淡茶半盏 ──自营获得订单──▶ 分发（自营 / 指定 / 比单 / 报备）──▶ 服务商 履约
```

- 订单来源：手工录入 / 平台直连推送，`processStatus: 'pending'`
- 分发方式：
  - **自营**：`path: 'self'` → 分仓发货（SelfShipment）；缺口由品牌商 / 供应商采购入库或采购直发
  - **指定**：`distributeMode: 'assign'` → 指定服务商（扣点 / 差价）
  - **比单**：`distributeMode: 'compare'` → 仅服务商、固定扣点，合作商报价竞争，`comparing` → `distribute_pending`
  - **报备**：`transferSource: 'report'` → 仅服务商，人工匹配报备后直接转出（无中间待确认状态）
- 履约承接方：仅服务商（`coopMode: 'service'` 扣点 或 `coopMode: 'supplier'` 差价）；品牌商 / 供应商只参与自营采购，不承接转派

### 五、分发状态机（履约端，与销售端 salesPath 正交）

```
pending 待处理（新录入/推送的订单，未决定履约路径）
  │
  ├── 自营路径 ──▶ self_pending ──▶ self_accepted ──▶ self_shipped ──▶ self_delivered ──▶ completed
  │                   已接单(来单即接)    出库/采购中        已发货           妥投              确认收货
  │
  ├── 分发路径 ──▶ distribute_pending ──▶ processed ──▶ completed
  │                   分发待接单（合作商接单）   已处理（发货/结算）
  │
  ├── 报备 ──▶ distribute_pending（人工勾选报备后直接转出，无中间状态）
  │
  └── 比单 ──▶ comparing ──▶ distribute_pending
               比单中
```

### 报备匹配规则（纯人工，无自动匹配）

1. **无自动匹配**：订单进入（手工录入 / 直连推送）不自动与报备比对，一律先进「销售单处理」等待人工处理
2. **无待确认状态**：不存在 `report_match_pending` 状态；报备匹配均为人工操作，确认后直接转出报备合作商（`distribute_pending` 转派待接单）
3. **入口**：
   - 销售单处理：行内「匹配报备」按钮 → 报备匹配弹窗人工勾选 → 整单生成履约单并转出
   - 履约单分发：分发弹窗「转派-报备」方向 → 报备匹配弹窗人工勾选 → 整单转出
4. **匹配弹窗**：仅展示服务商已通过报备（订单 / 商品 / 地区，按优先级排序），「命中提示」列按 `reportStore.matchesReport` 规则计算仅作参考；可多选，确认后转给首家勾选报备的服务商，全部勾选记录为匹配信息
5. **无货源订单报备**（`orderKind: 'no_supply'`）：确认后订单退回待分发，由平台自营或转派服务商

### 比单计分规则（10 分制，2026-12-19，`src/utils/compareScoring.ts`）

1. **权重快照**：发起比单时设定报价 / 积分权重（百分比，两框联动合计 100），随订单 `compare.weights` 固化；发起后调整默认设置不影响已发起比单
2. **总分 = 报价得分 × 报价权重% + 积分得分 × 积分权重%**（0–10 分，四舍五入 1 位小数；分项保留 2 位）
3. **最高报价（发起时计算展示并快照）**：`最高报价单价 =（1 − 平台扣点 − 淡茶扣点）× 售价`（四舍五入 2 位，见 `maxQuoteUnitOf`；扣点合计取客户默认服务商淡茶扣点 + 平台扣点，**销售路径为直接销售时平台扣点按 0 计**）；发起比单时随订单 `compare.maxQuotes`（商品 ID → 最高报价单价）快照固化，后续扣点调整不影响已发起比单；历史无比单快照的旧单据回退以售价作为上限
4. **按商品单价报名**：可勾选部分商品（数量按订单数量固定不可改），每个所选商品单独输入报名单价；单价区间随商品展示——下限 = 该商品最低报价单价，上限 = 该商品最高报价单价，`signUpCompare` 逐商品双向校验（不得低于最低报价、不得高于最高报价）
5. **商品最低报价（发起时后台设定，两种方式，均同步展示另一种口径）**：按售价折扣 = 各商品售价 × 折扣%（0 < 折 < 100），同时展示各商品具体最低价；或逐商品直接输入最低单价（须大于 0 且不高于该商品最高报价），同时展示对应折扣（最低单价 ÷ 售价）与合计最低报价；**最低报价不得高于最高报价**，超限时管理后台阻断并标红提示
6. **报价得分（按商品，报价越低得分越高）**：`10 ×（商品最高报价 − 报名单价）÷（商品最高报价 − 商品最低报价单价）`；报名单价 = 最低报价得 10 分、= 最高报价得 0 分，最低报价 = 最高报价时统一记 10 分
7. **积分得分**：`10 × 本人累计积分 ÷ 本次报名者最高累计积分`（积分无满分上限，积分高者得分高；≤ 0 记 0 分；定标时积分快照入结果 `creditSnapshot`）
8. **发起约束**：仅待分发（`processStatus='pending'`）且未产生任何发货记录（`hasShipmentOf`）的履约单可发起比单；同一履约单不可重复发起
9. **到时自动定标**：报名截止后由页面秒级 tick 调 `orderFlowStore.autoFinalizeCompare` 自动评分定标（保留强制定标 / 延长报名）；**每个商品在报名该商品的合作商中取总分第 1 名**；同分依次比报名单价（低者优先）→ 累计积分 → 报名时间；自动定标失败写入订单轨迹「自动定标失败」并在列表标注（同一原因不重复刷轨迹）
10. **拆单与编号（比单定标口径）**：同一供应商中标多个商品合并为一个履约单（不支持同一商品拆分投标）；金额按**所获产品销售总价**按供应商汇总，以分为单位、厘位四舍五入；tie-break 金额相同 → 报价时间早 → 供应商 ID 小。原履约单号来源：整单直接发起比单先按分发规则生成 `LY11`；已有履约单发起则继承其原号；原号继承给**所获销售额最大主体**。其余中标主体取当前销售单**全局已用最大 m + 1、n = 1**（非原单 m+1），跳过已占用值。无中标/流标商品汇总生成**新的待分发履约单**（全局新 m、n = 1），不回收原预留号，后续不一定继续比单。**无比单拒接环节**：比单结束直接派为「已接单」，若此时退回按已接单退回逻辑（全部/部分退回）处理
11. **采购价（结算价）与利润（重要）**：比单路径下向服务商的**采购价 / 结算价即比单报价**（各商品报名单价 `unitPrices` 取整，不乘任何扣点；历史无单价快照的整单报价按行金额占比分摊 `compareLinePriceOf`）；**淡茶利润 = 销售单价 ×（1 − 平台扣点）− 报价**（单行汇总为 `销售金额 ×（1 − 平台扣点）− 报价金额`，直接销售平台扣点按 0 计，利润为负标红提示）；比单结算价不做「结算价 < 单价」截断
12. **合作商侧**：「比单管理」按比单会话罗列记录（比单订单 / 参加商品 / 我的报价〔含每商品单价〕/ 报价得分 ÷ 积分得分 / 各商品排名 / 中选结果与履约单号）；已截止未定标显示「已截止 · 等待定标」与失败原因；「比单规则」按钮在管理后台（比单管理按钮之前），展示规则全文与默认参数（默认权重 / 报名时长）

### 六、代码中与销售路径相关的关键字段

| 字段 | 位置 | 含义 | 取值 |
|------|------|------|------|
| `SupplierItem.types` | `src/types/index.ts` | 合作商类型 | `['brand']` / `['supplier']` / `['service']`（不可 brand 与 supplier/service 共存） |
| `PartnerCoopMode` | `src/types/index.ts` | 合作模式（差价/扣点） | `'supplier'`（差价）/ `'service'`（扣点） |
| `ExternalOrder.salesPath` | `src/types/index.ts` | 销售端路径 | `'direct'` / `'via_platform'` |
| `ExternalOrder.path` | `src/types/index.ts` | 履约端路径 | `'self'`（自营）/ `'distribute'`（分发） |
| `ExternalOrder.processStatus` | `src/types/index.ts` | 分发状态机 | 见上节状态机 |
| `ExternalOrder.platformCustomerId` | `src/types/index.ts` | 中间平台客户 | 仅 `salesPath='via_platform'` 时有值 |
| `ExternalOrder.transferKind` | `src/types/index.ts` | 分发来源 | `'order-self'`/`'order-opportunity'`/`'product'`/`'region'`/`'assign'`/`'compare'` |
| `CustomerType` | `src/types/index.ts` | 客户类型 | `'direct'`/`'channel'`/`'personal'`/`'platform'`/`'guest'` |
| `platformDeductions` | 客户主数据 | 平台开关 + 平台扣点 | 按客户 × 平台维护 |
| `dachaRate` / `dachaRates` | 客户主数据 | 淡茶扣点（按「合作商 × 客户」维度：客户默认值 / 合作商覆盖） | 0% 有效，未设置阻断；覆盖值优先 |

### 七、相关文件

- 角色类型定义：`src/types/index.ts`（`SupplierType`、`PartnerCoopMode`、`CustomerType`、`ExternalOrder`）
- 合作商数据：`src/data/suppliers.tsx`
- 客户数据：`src/data/customers.tsx`
- 平台数据：`src/data/platforms.tsx`
- 采购订单（分发投影）：`src/pages/purchase/PurchaseOrders.tsx`
- 销售单分发：`src/pages/sales/ExternalOrders.tsx`
- 新建销售单：`src/pages/sales/OrderEntry.tsx`
- 销售履约：`src/pages/sales/SalesFulfillment.tsx`
- 合作商订单：`src/pages/partner/PartnerOrders.tsx`
- 自营订单：`src/pages/selfop/SelfopOrders.tsx`

---

## 配色规则

### 模块主色调与辅色调

一级导航菜单选中时的配色为该模块的主色调，辅色调用于需要与主色调区分的强调场景（如删除按钮、分类标签等）。通过 `data-module` 属性切换 CSS 变量实现全局主题色联动。

| 模块 | ModuleKey | 主色调 | 色值 | 辅色调 | 色值 |
|------|-----------|--------|------|--------|------|
| 工作台 | dashboard | 深蓝 | <span style="display:inline-block;width:14px;height:14px;background:#023270;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#023270` | 粉红 | <span style="display:inline-block;width:14px;height:14px;background:#FD7A99;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#FD7A99` |
| 采购 | purchase | 玫红 | <span style="display:inline-block;width:14px;height:14px;background:#CB405D;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#CB405D` | 蓝 | <span style="display:inline-block;width:14px;height:14px;background:#0F64B5;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#0F64B5` |
| 销售 | sales | 蓝色 | <span style="display:inline-block;width:14px;height:14px;background:#0F64B5;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#0F64B5` | 玫红 | <span style="display:inline-block;width:14px;height:14px;background:#CB405D;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#CB405D` |
| 商品 | product | 翡翠绿 | <span style="display:inline-block;width:14px;height:14px;background:#01795D;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#01795D` | 橙色 | <span style="display:inline-block;width:14px;height:14px;background:#eb5c20;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#eb5c20` |
| 人员 | personnel | 紫罗兰 | <span style="display:inline-block;width:14px;height:14px;background:#9D73BD;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#9D73BD` | 鹅黄 | <span style="display:inline-block;width:14px;height:14px;background:#FDDE83;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#FDDE83` |
| 仓储 | inventory | 橙色 | <span style="display:inline-block;width:14px;height:14px;background:#eb5c20;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#eb5c20` | 翡翠绿 | <span style="display:inline-block;width:14px;height:14px;background:#01795D;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#01795D` |
| 财务 | finance | 深靛 | <span style="display:inline-block;width:14px;height:14px;background:#27254B;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#27254B` | 蓝灰 | <span style="display:inline-block;width:14px;height:14px;background:#7BA6D1;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#7BA6D1` |
| 统计 | statistics | 棕色 | <span style="display:inline-block;width:14px;height:14px;background:#5F4027;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#5F4027` | 浅橙 | <span style="display:inline-block;width:14px;height:14px;background:#FED6B8;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#FED6B8` |
| 合作商 | partner | 暖金 | <span style="display:inline-block;width:14px;height:14px;background:#C0892B;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#C0892B` | 蓝绿 | <span style="display:inline-block;width:14px;height:14px;background:#0E7490;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#0E7490` |
| 客户 | customer | 蓝绿 | <span style="display:inline-block;width:14px;height:14px;background:#0E7490;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#0E7490` | 暖金 | <span style="display:inline-block;width:14px;height:14px;background:#C0892B;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#C0892B` |
| 系统 | settings | 灰色 | <span style="display:inline-block;width:14px;height:14px;background:#6B7280;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#6B7280` | — | — |

### 模块色阶体系

每个模块定义五级色阶，用于不同场景：

| 级别 | CSS 变量后缀 | 用途 |
|------|-------------|------|
| lightest | `-lightest` | 浅底背景、标签背景 |
| light | `-light` | 悬浮背景、次要高亮 |
| base | `-base` | 主色调，按钮、选中态、强调 |
| dark | `-dark` | 按钮悬浮态 |
| darkest | `-darkest` | 深色文字、极端强调 |

### 辅色调使用说明

- **工作台辅色** <span style="display:inline-block;width:12px;height:12px;background:#FD7A99;border-radius:2px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:2px"></span> `#FD7A99`：用于工作台模块下的强调操作
- **采购辅色** <span style="display:inline-block;width:12px;height:12px;background:#0F64B5;border-radius:2px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:2px"></span> `#0F64B5`：用于采购模块下的次要操作、链接等
- **销售辅色** <span style="display:inline-block;width:12px;height:12px;background:#CB405D;border-radius:2px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:2px"></span> `#CB405D`：用于销售模块下的删除按钮、平台方标签、金额等数据展示
- **商品辅色** <span style="display:inline-block;width:12px;height:12px;background:#eb5c20;border-radius:2px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:2px"></span> `#eb5c20`：用于商品模块下的删除按钮、警告操作
- **人员辅色** <span style="display:inline-block;width:12px;height:12px;background:#FDDE83;border-radius:2px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:2px"></span> `#FDDE83`：用于人员模块下的次要信息展示
- **仓储辅色** <span style="display:inline-block;width:12px;height:12px;background:#01795D;border-radius:2px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:2px"></span> `#01795D`：用于仓储模块下的翡翠绿强调
- **财务辅色** <span style="display:inline-block;width:12px;height:12px;background:#7BA6D1;border-radius:2px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:2px"></span> `#7BA6D1`：用于财务模块下的银行、账号等信息
- **统计辅色** <span style="display:inline-block;width:12px;height:12px;background:#FED6B8;border-radius:2px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:2px"></span> `#FED6B8`：用于统计模块下的浅橙强调

### 模块色切换机制

1. 根元素通过 `document.body.dataset.module = currentModule` 设置当前模块
2. CSS 通过 `[data-module="xxx"]` 选择器切换 `--color-module-current-*` 变量
3. 全局组件（按钮、标签、卡片等）使用 `var(--color-module-current-base)` 自动适配当前模块色
4. 辅色通过 `var(--color-module-{module}-secondary)` 和 `var(--color-module-{module}-secondary-light)` 使用

### 相关文件

- 色阶变量定义：`src/tokens/index.css`
- 模块配置：`src/data/modules.tsx`
- 模块切换逻辑：`src/App.tsx`
- 模块 Hook：`src/hooks/useModule.ts`

---

## 茶类标签样式

以"茶叶档案"菜单下"六大茶类"页面中的茶类标签为全局标准样式，所有涉及茶类分类展示的场景均使用 `<Tag category={TeaCategory} />` 组件。

### 标签规格

- 高度：24px
- 内边距：0 8px
- 圆角：4px（`var(--radius-sm)`）
- 字号：12px（`var(--text-xs)`）
- 字重：500（`var(--font-medium)`）
- 边框：1px solid

### 七大茶类配色

| 茶类 | TeaCategory | 背景色 | 文字色 | 边框色 |
|------|-------------|--------|--------|--------|
| 绿茶 | green | <span style="display:inline-block;width:14px;height:14px;background:#F0F6E4;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#F0F6E4` | <span style="display:inline-block;width:14px;height:14px;background:#5C7A2A;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#5C7A2A` | <span style="display:inline-block;width:14px;height:14px;background:#D8E8C0;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#D8E8C0` |
| 白茶 | white | <span style="display:inline-block;width:14px;height:14px;background:#F9F3E8;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#F9F3E8` | <span style="display:inline-block;width:14px;height:14px;background:#9A8450;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#9A8450` | <span style="display:inline-block;width:14px;height:14px;background:#E8D8B8;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#E8D8B8` |
| 黄茶 | yellow | <span style="display:inline-block;width:14px;height:14px;background:#FAF3E0;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#FAF3E0` | <span style="display:inline-block;width:14px;height:14px;background:#8A7530;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#8A7530` | <span style="display:inline-block;width:14px;height:14px;background:#E8D8A0;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#E8D8A0` |
| 青茶 | oolong | <span style="display:inline-block;width:14px;height:14px;background:#EFF2E8;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#EFF2E8` | <span style="display:inline-block;width:14px;height:14px;background:#3E4A28;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#3E4A28` | <span style="display:inline-block;width:14px;height:14px;background:#C8D0B0;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#C8D0B0` |
| 红茶 | red | <span style="display:inline-block;width:14px;height:14px;background:#F8ECEC;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#F8ECEC` | <span style="display:inline-block;width:14px;height:14px;background:#7A2A28;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#7A2A28` | <span style="display:inline-block;width:14px;height:14px;background:#E0C0C0;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#E0C0C0` |
| 黑茶 | dark | <span style="display:inline-block;width:14px;height:14px;background:#F0EBE6;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#F0EBE6` | <span style="display:inline-block;width:14px;height:14px;background:#3A2E20;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#3A2E20` | <span style="display:inline-block;width:14px;height:14px;background:#D0C8B8;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#D0C8B8` |
| 花草茶 | flower | <span style="display:inline-block;width:14px;height:14px;background:#FFF0F5;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#FFF0F5` | <span style="display:inline-block;width:14px;height:14px;background:#B03070;border-radius:3px;border:1px solid rgba(0,0,0,0.15);vertical-align:middle;margin-left:4px"></span> `#B03070` | <span style="display:inline-block;width:14px;height:14px;background:#F0C0D8;border-radius:3px;border:1px solid rgba(0,0,0,0.1);vertical-align:middle;margin-left:4px"></span> `#F0C0D8` |

### CSS 类名映射

| 茶类 | CSS 类名 |
|------|---------|
| 绿茶 | `.tag-green` |
| 白茶 | `.tag-white` |
| 黄茶 | `.tag-yellow` |
| 青茶 | `.tag-oolong` |
| 红茶 | `.tag-red` |
| 黑茶 | `.tag-dark` |
| 花草茶 | `.tag-flower` |

### 使用规范

1. 所有茶类分类展示统一使用 `<Tag category={TeaCategory.XXX} />` 组件，不得自定义样式
2. 茶类标签颜色通过 CSS 变量 `--color-tea-{category}-bg/text/border` 控制
3. 新增茶类需同步更新：`Tag.tsx` 组件、`index.css` 色值变量、`teaCategories.ts` 数据源

### 相关文件

- 标签组件：`src/components/common/Tag.tsx`
- 色值变量：`src/tokens/index.css`（`--color-tea-*`）
- 茶类数据源：`src/data/teaCategories.ts`
- 六大茶类页面：`src/pages/product/ProductTeaCategory.tsx`

---

## 价格体系规则

整个项目的商品价格体系由 **基准价**、**渠道价**、**订单实价** 三层构成，另有经平台销售特有的销平台报价/实价。所有价格均以元为单位、数值类型。

### 价格类型定义

| 序号 | 价格名称 | 字段名 | 归属层级 | 说明 |
|------|----------|--------|----------|------|
| 1 | 市场价 | `marketPrice` | 基准价 | 品牌方制定的市场正常销售价，一般为零售价。存储于商品档案 `TeaProduct` |
| 2 | 京东价 | `jdPrice` | 基准价 | 京东自营旗舰店的销售价格。存储于商品档案 `TeaProduct` |
| 3 | 天猫价 | `tmallPrice` | 基准价 | 天猫旗舰店的销售价格。存储于商品档案 `TeaProduct` |
| 4 | 采购价 | `purchasePrice` | 渠道价 | 当前系统内与供应商商定的商品进货价格。按「商品 + 供应商」维度维护，存储于 `PurchasePriceRule` |
| 5 | 销售价 | `salesPrice` | 渠道价 | 当前系统内各商品标准的对外销售价。按「商品」维度维护，存储于商品档案 `TeaProduct.salesPrice` |
| 6 | VIP销售价 | `vipPrice` | 渠道价 | 针对不同客户设置的差异化销售价，关联具体客户。按「商品 + 客户」维度维护，存储于 `VipPriceRule`，一个商品可为多个客户设置不同 VIP 价 |
| 7 | 采购实价 | `actualPurchasePrice` | 订单实价 | 关联到具体采购订单的商品价格，记录采购下单时的实际采购价格。存储于采购订单明细 `PurchaseOrderItem` |
| 8 | 销售实价 | `actualSalesPrice` | 订单实价 | 关联到具体销售订单的商品价格，记录销售下单时的实际销售价格。存储于销售订单明细 `SalesOrderItem` |

### 销售报价统一规则（重要）

**销售报价**是淡茶平台给客户的报价，**直接销售和经平台销售统一使用同一销售报价**，不再区分两种报价。销售报价取客户维度的有效报价（单品价 > 品牌整体折扣 > 未配置）。

### 经平台销售的销平台价格

经平台销售模式下有两种给**平台**的价格（与给客户的价格区分）：

| 价格 | 定义 | 计算方式 |
|------|------|----------|
| 经平台销平台报价 | 经平台销售时淡茶给平台的报价 | 销售报价 ×（1 − 该客户经该平台的扣点） |
| 经平台销平台实价 | 经平台销售时淡茶给平台的实价 | 销售实价 ×（1 − 该客户经该平台的扣点） |

> 平台扣点数据来源：客户的 `platformDeductions` 字段（`customerItems` / 平台客户主数据），按「客户 ID → 平台 ID → { enabled, rate }」维护。

### 页面展示规则

| 页面 | 直接销售 | 经平台销售 |
|------|----------|------------|
| 新建销售单（`OrderEntry.tsx`） | 市场价 / 销售报价 / 数量 / 销售实价 / 小计 | 市场价 / 销售报价 / 数量 / 销售实价 / **销平台实价** / 小计（**不展示销平台报价**） |
| 销售单详情弹窗（`SalesOrderInfoModal.tsx`） | 市场价 / 销售报价 / 销售实价 / 小计 | 市场价 / 销售报价 / **销平台报价** / 销售实价 / **销平台实价** / 小计 |

### 取价工具函数（核心）

- `effectiveCustomerQuote(map, customerId, productId, products)` — 客户维度有效报价（单品价 > 品牌折扣），定义于 `src/stores/priceStore.ts`
- `calcPlatformNetPrice(price, commissionRate)` — 计算 price × (1 − 扣点)，定义于 `src/data/prices.tsx`
- **quoteOf() 统一**：`OrderEntry.tsx` 和 `SalesOrderInfoModal.tsx` 中的 `quoteOf()` 不再区分 `isVia`，一律调用 `effectiveCustomerQuote`

### 价格层级与取值优先级

```
基准价（商品档案）         渠道价（价格规则）           订单实价（订单明细）
marketPrice                purchasePrice               actualPurchasePrice
jdPrice                    salesPrice                  actualSalesPrice
tmallPrice                 vipPrice
```

**销售下单取价优先级**：VIP销售价（当前客户） > 销售价 > 市场价

**采购下单取价优先级**：采购价（当前供应商） > 市场价 × 采购折扣率

### 各价格维护入口

| 价格 | 维护入口 | 维度 |
|------|----------|------|
| 市场价 / 京东价 / 天猫价 | 商品 > 价格管理 > 市场价管理 Tab；商品档案编辑 | 商品 |
| 采购价 | 商品 > 价格管理 > 采购价管理 Tab；采购 > 采购报（调）价 | 商品 + 供应商 |
| 销售价 | 商品 > 价格管理 > 销售价管理 Tab | 商品 |
| VIP销售价 | 商品 > 价格管理 > VIP销售价 Tab；销售 > 报价管理 | 商品 + 客户 |
| 采购实价 | 采购 > 采购订单（新建/编辑订单时调整） | 采购订单 + 商品 |
| 销售实价 | 销售 > 销售订单（新建/编辑订单时调整） | 销售订单 + 商品 |

### 订单价格调整规则

1. **采购下单**：选择商品后自动带出该供应商的采购价作为默认单价，支持在订单内调整，调整后的价格记录为该订单的「采购实价」，不回写到采购价规则
2. **销售下单**：选择商品后按取价优先级自动带出默认单价（VIP价 > 销售价 > 市场价），支持在订单内调整，调整后的价格记录为该订单的「销售实价」，不回写到 VIP 价或销售价规则
3. **实价不可回写**：订单内的价格调整仅影响当前订单，不修改商品档案或价格规则中的基准价/渠道价
4. **实价留痕**：订单保存后，实价随订单明细永久保存，用于财务对账和利润分析

### 扣点与结算价口径（统一）

| 概念 | 定义 | 维度 |
|------|------|------|
| 平台扣点 | 平台客户的扣点（经平台销售时平台收取的比例） | 客户 × 平台 |
| 淡茶扣点 | 淡茶要扣的扣点，按「合作商 × 客户」维度设置；同一客户由不同合作商销售时淡茶扣点可不同 | 客户（默认）+ 合作商覆盖 |
| 客户扣点 | 客户扣点 = 平台扣点 + 淡茶扣点；未经平台销售时无平台扣点，客户扣点 = 淡茶扣点 | 订单计算值 |
| 结算价（采购结算价） | 淡茶向该合作商采购的价格 | 订单行快照 |

**结算价计算规则（按转派路径）**：

| 路径 | 合作模式 | 结算价 |
|------|----------|--------|
| 指定 | 差价模式 | 转派时输入的采购价（`purchasePrices`，未填行回退该合作商供货报价） |
| 指定 | 扣点模式 | （1 − 客户扣点）× 销售实价 |
| 报备 | 仅扣点模式 | （1 − 客户扣点）× 销售实价 |
| 比单 | 仅服务商 | 比单报价（参加比单时的报名单价，采购价 / 结算价即报价；淡茶利润 = 销售单价 ×（1 − 平台扣点）− 报价） |

- **比单报价展示**：比单订单在合作商订单详情「商品明细」中，在「单价（结算价）」列后增加「报价」列，展示参加比单时的报价单价（`compare.quotes[].unitPrices`）。
- **详情字段口径**：商品明细列名为「单价（结算价）」，展示淡茶向该合作商采购的结算价（非客户销售单价）。
- 计算实现见 `src/utils/purchasePricing.ts`（`dachaRateSettingOf` 返回客户扣点 = 淡茶扣点 + 平台扣点〔仅经平台〕、`commissionPriceOf`）与 `src/stores/orderFlowStore.ts`（`getPartnerFlowOrders` 生成商品行 `settlementPrice` / `quotePrice`）。

### 订单价格快照规则（重要）

1. **下单即固化**：订单创建的即刻，该订单的销售报价、销售实价、销平台实价、扣点比例（淡茶扣点、平台扣点、客户扣点）、结算价等价格数据按下单时点静态固定，写入订单（订单行）成为订单快照。
2. **后续调整不回写**：此后客户档案的淡茶扣点、平台扣点，以及价格规则（市场价 / 京东价 / 天猫价 / 销售价 / VIP 价 / 采购价）的任何调整，只影响其后新建的订单，不影响已创建订单的价格与结算金额。
3. **扣点比例口径**：客户扣点 = 平台扣点 + 淡茶扣点（未经平台销售不加平台扣点）；扣点模式（服务商）结算价 = 销售实价 ×（1 − 客户扣点），比单结算价即比单报价（不乘扣点；淡茶利润 = 销售单价 ×（1 − 平台扣点）− 报价），差价模式结算价 = 转派时输入的采购价。淡茶扣点按「合作商 × 客户」维度设置（客户默认值 + 合作商覆盖值，覆盖值优先）。
4. **与实价随单一致**：本规则是「实价随单」约束的扩展——快照覆盖的不只是订单内手工调整的实价，也包括按规则自动带出的报价与扣点比例。

### 关键约束

1. **基准价唯一**：市场价、京东价、天猫价、销售价均为商品级单一值，一个商品只有一条
2. **渠道价多维**：采购价按「商品+供应商」唯一，VIP销售价按「商品+客户」唯一
3. **实价随单**：采购实价/销售实价一旦订单创建即固化，订单内可改，订单外不可改
4. **价格联动展示**：采购下单时展示「市场价 / 采购价 / 实价」三列对比；销售下单时直接销售展示「市场价 / 销售报价 / 销售实价」，经平台销售额外展示销平台实价
5. **quoteOf 统一口径**：`OrderEntry.tsx` / `SalesOrderInfoModal.tsx` 中的 `quoteOf()` 不区分 `isVia`，一律取 `effectiveCustomerQuote`。不要再使用旧的 `effectivePlatformQuote` 作为销售报价来源
6. **下单即快照**：订单价格快照规则见上节——销售报价 / 销平台实价 / 扣点比例 / 采购价在下单时点固化，档案与规则的后续调整不回写已创建订单（销平台实价与扣点快照的落库实现见 `docs/销售模块需求设计说明书.md`）

### 相关文件

- 价格数据源：`src/data/prices.tsx`（采购价规则、VIP销售价规则、`calcPlatformNetPrice`）
- 价格 Store：`src/stores/priceStore.ts`（`effectiveCustomerQuote`、`effectivePlatformQuote`）
- 价格类型定义：`src/types/index.ts`（`PurchasePriceRule`、`VipPriceRule`、`PurchaseOrderItem`、`SalesOrderItem`）
- 商品档案：`src/data/teaProducts.tsx`（`marketPrice`、`jdPrice`、`tmallPrice`、`salesPrice`）
- 客户数据：`src/data/customers.tsx`（`platformDeductions` 平台开关与扣点、`dachaRate` 默认淡茶扣点、`dachaRates` 服务商覆盖）
- 扣点设置页面：`src/pages/sales/SalesDeductions.tsx`
- 价格管理页面：`src/pages/product/ProductPrice.tsx`
- 新建销售单：`src/pages/sales/OrderEntry.tsx`
- 销售单信息弹窗：`src/components/business/SalesOrderInfoModal.tsx`

---

## 客户类型规则

本项目共有 **4 种客户类型**，全部在"客户管理"菜单下展示（游客客户类型已去除）。

| 序号 | 客户类型 | CustomerType | 编号前缀 | 说明 |
|------|----------|-------------|----------|------|
| 1 | 直营客户 | `direct` | KHZY | 企业客户，包括直接销售和经平台销售的客户 |
| 2 | 渠道客户 | `channel` | KHQD | 企业客户，非终端客户，采购后二次销售的客户 |
| 3 | 个人客户 | `personal` | KHGR | 个人客户，不区分采购后是个人消费还是二次销售；可转直营 |
| 4 | 平台客户 | `platform` | KHPT | 京东慧采、史泰博、易积通等集采平台客户 |

### 客户编号规则

编号格式：`前缀-顺序号(4位)`，如 `KHZY-0001`；各类型单独从 0001 开始编号，序号取「该类型现有最大序号 + 1」（删除不回收编号），新增时重名校验。

### 入合作池（原「入池 / 入客户池」）

- 仅直营客户可入合作池；管理后台「客户列表 → 详情抽屉 → 入合作池管理」维护（入合作池状态 / 入合作池范围 / 合作规则），列表滑动开关快捷开关；
- 合作商终端「客户池」按入合作池状态 + 范围（全国/省/市/区县）展示客户，实时联动。

### 销售路径与扣点设置

- **销售路径由订单决定**：新建销售单时选择「直接销售 / 经平台销售」，客户档案不再维护 `viaPlatform` / `platformIds`，也不在客户列表/详情展示销售路径；
- **经平台销售**：先选来源平台（平台档案），再选直营客户；平台扣点 = 该客户在该平台启用的扣点，未启用/未配置则下单失败并提示先去扣点设置；
- **扣点设置（客户管理 → 扣点设置）**：按客户类型选择客户后统一维护：
  - 平台扣点：平台客户的扣点，先开平台开关（启用该客户经该平台销售），再设置平台扣点；
  - 淡茶扣点：淡茶要扣的扣点，按「合作商 × 客户」维度设置——客户默认值 + 可按合作商（服务商）单独覆盖（覆盖值优先，留空回退默认），同一客户不同合作商可不同；
- **0% 与未设置**：0% 是有效扣点；未设置表示未配置，经平台下单 / 转派扣点模式时阻断并提示；
- **范围**：平台扣点、淡茶扣点均支持为所有客户类型配置；
- **客户扣点与用途**：客户扣点 = 平台扣点 + 淡茶扣点（未经平台销售时无平台扣点，客户扣点 = 淡茶扣点）；扣点模式/报备结算价 = 销售实价 ×（1 − 客户扣点），比单结算价即比单报价（淡茶利润 = 销售单价 ×（1 − 平台扣点）− 报价，直接销售平台扣点按 0 计），指定差价模式结算价 = 转派时输入的采购价；扣点与结算价在转派定案时快照固化，后续调整不回写在途单据。

### 相关文件

- 客户类型定义：`src/types/index.ts`（`CustomerType`）
- 客户数据源：`src/stores/customerStore.ts`（`customers`，全系统唯一数据源）
- 编号工具：`src/utils/customerCode.ts`
- 客户管理页面：`src/pages/sales/SalesCustomers.tsx`

---

## 订单销售场景与绩效（已下线，待补充）

原「6 种销售场景」流程与「主办人 / 对接人 / 带货人 / 拓客人 / 维护人 / 跟单人」角色概念已全部去除（含绩效的按场景/角色分账规则）。
销售路径规则见「销售路径规则」章节；订单与绩效的新口径确定后再在本文件补充。

---

## 页面交互规则

- **Tab 切换保持滚动位置**：全项目所有页面、区块、抽屉、弹窗内的 Tab 切换（列表状态筛选、视图切换、卡片分组、弹窗内 Tab 等），切换时只更新 Tab 下方列表/内容，整个页面保持当前上下位置，不得跳回最上方；当目标 Tab 内容较短时自动以占位补齐滚动高度，避免浏览器将滚动位置夹回顶部。
- **统一实现**：由全局 Hook `src/hooks/useKeepScrollOnTabSwitch.ts` 在 `src/App.tsx` 挂载统一处理；后续新增 Tab 的触发元素必须复用 `.tab-card-simple`、`.tab-card-desc`、`.pk-tab`、`.drawer-tab`、`.segment-item` 类名，或添加 `data-tab-trigger` 属性，即可自动获得该能力。
- 顶部模块导航（`.topnav-tab`）属于路由跳转，不在本规则范围内。
- **列表表头短竖线与拖拽列宽**：全项目所有列表表格（页面主列表、弹窗 / 抽屉内列表、详情内数据列表），表头相邻列之间展示短竖线（中灰低透明度，悬停 / 拖拽时加深加长），拖拽短竖线调整其左侧列宽，默认列宽按当前渲染宽度固定；样式与交互以「合作商工作台 → 销售订单」列表表头为基准。
- **统一实现**：共享组件 `src/components/common/Table.tsx` 已内置该交互；原生 `<table>` 列表由全局 Hook `src/hooks/useGlobalTableColumnResize.ts`（在 `src/App.tsx` 挂载）自动增强（表头首行为单行、≥2 列且无合并单元格；已自带 `.pk-col-resizer` 的跳过；纯键值信息仍用 `InfoGrid`，表格可用 `data-no-col-resize` 手动排除）。后续新增列表表格优先使用共享 `Table` 组件，自定义表格保持标准 `thead > tr > th` 结构即可自动生效。
- **列宽缩窄后内容换行（不重叠）**：拖拽表头短竖线把列宽缩短后，该列内容（表头与单元格）必须自动换行展示，不得溢出遮挡 / 重叠相邻列；长串（单号、电话、地址、物流单号等）允许任意位置断行，行内 `white-space: nowrap`、`overflow: hidden`、`text-overflow: ellipsis` 在缩窄状态下失效；单元格内徽标（`.pk-pill`、`.tag`、`.status-tag`）随内容换行撑高，操作按钮组（`.row-actions`）整体折行；表格行高随内容自适应增高。
- **统一实现**：列被拖拽缩窄时给所属 `<table>` 加 `data-col-resized="1"`（三处拖拽实现均需设置：`src/hooks/useGlobalTableColumnResize.ts`、`src/components/common/Table.tsx`、`src/pages/partner/PartnerOrders.tsx`），由 `src/tokens/index.css` 中 `table[data-col-resized="1"]` 作用域规则统一覆盖 nowrap / 省略号并启用 `overflow-wrap: anywhere` 换行，子元素设 `min-width: 0; max-width: 100%`。后续新增列表表格不得用“内容裁切 / 固定高度隐藏”处理缩窄列，须复用该标记与全局样式。

---

## 仓库档案与仓储规则

### 仓库类型（自有仓 / 合作仓 / 外部仓）

| 展示文案 | 归属 | 说明 |
|----------|------|------|
| 自有仓 | 淡茶半盏 | 内部 `category` 仍保留 `independent` / `store` 以兼容库存数据，UI 不再细分 |
| 合作仓 | 所属合作商或平台客户 | 内部 `kind` 仍保留 `brand` / `service` / `supplier`，UI 不再细分；平台客户仓带 `platformId`、`category: 'partner'` |
| 外部仓 | 手动填写所属公司 | `category: 'external'`，无供应链关系的纯仓库服务公司，所属公司与简称直接输入 |

- 仓库档案列表「类型」列展示「自有仓 / 合作仓 / 外部仓」，类型筛选含「全部类型 / 自有仓 / 合作仓 / 外部仓」；弹窗类型下拉为「自有仓 / 合作仓 / 外部仓」三项，切换时同步更新 `category / kind / code` 预览。外部仓不计入自有仓（默认收发货仓、自有库存口径、采购/出库等自有仓选择器均排除外部仓）；外部仓库存可以作为自营订单「库存发货」的发货仓，但不计入「平台可用」（`platformAvailableOf`＝自有仓＋合作仓寄存）。
- **仓库编号**：自有仓前缀 `CK-ZY`、合作仓与外部仓前缀 `CK-HZ`，序号**全局依次递增**（不再按类别分别计数）；初始自有仓占 `CK-ZY0001`~`CK-ZY0012`（6 个独立仓 + 6 个门店仓），合作仓从 `CK-HZ0013` 起依次编号并固化在 `SupplierWarehouse.code`（平台客户仓、外部仓固化在 `inventoryStore`），自有仓编号固化在 `inventoryStore`；全局序号持久化在 localStorage（`tea_wh_seq`，函数 `peekOwnWarehouseCode / allocateOwnWarehouseCode / peekPartnerWarehouseCode / allocatePartnerWarehouseCode / reserveWarehouseCode`）。删除前登记 `reserveWarehouseCode`，删除后编号**不收回、不复用**。
- **所属**（原「货权」）：自有仓固定「淡茶半盏」；合作仓取所属合作商简称 `SupplierItem.shortName`（平台客户仓取平台客户简称 `PlatformItem.shortName`，未设时回退名称）；外部仓的所属公司与简称由用户直接输入。列表「所属公司」列合作仓只展示括号内简称（`ownership`，未设简称回退合作商/平台客户名称），外部仓展示手动填写的简称；编辑弹窗展示「所属公司」：自有仓只读显示「淡茶半盏」不可改，合作仓为下拉选择（`optgroup` 分「合作商」「平台客户」，选项 `名称（简称）`），外部仓为文本输入「所属公司」并额外提供「简称」文本输入；弹窗「收货地区」下方提供「接受寄存」滑动开关（自有仓固定为是且禁用，合作仓与外部仓可切换）。
- **列表列顺序**：`序号、仓库名称、仓库编号、仓库类型、所属公司、联系人、联系电话、仓库地区、接受寄存、状态、操作`（最左为序号列，接受寄存列在状态列前）。
- **接受寄存 / 状态开关**：左右滑动 `role="switch"` 按钮（38×20，圆角 999，knob 16px；激活背景 `var(--color-module-current-base)` 仓储主色，未激活 `var(--color-neutral-300)`），按钮旁**不显示**「接受/不接受」「启用/停用」等文字，仅用 title 提示（例外：接受寄存开关右侧显示「是 / 否」，是为主色、否为中性灰）；自有仓「接受寄存」列固定显示文字「是」（无开关，主色调）；合作仓在仓库档案下有寄存商品（该仓库存批次 `qty > 0` 或在途 `inTransit > 0`）时**不允许关闭接受寄存**（列表开关、弹窗保存、合作商工作台仓库开关均拦截并提示）；状态列自有仓、合作仓、外部仓均可用开关切换（自有仓行内可切换）。
- 编辑弹窗内不提供「状态」修改（状态仅在列表行内切换）；「接受寄存」在弹窗收货地区下方可改（自有仓固定为是不可改）。
- **删除仓库**：弹窗底部按钮顺序为「关闭 / 保存 / 删除」，「删除」与保存按钮同样式（primary），位于保存按钮右侧，确认后删除该仓库（合作商合作仓同时从合作商档案移除并清台账；平台客户仓、外部仓与自有仓从 `inventoryStore` 移除），确认提示注明编号不收回。
- **地址**：参照新建销售单样式，省 / 市 / 区县三级下拉 + 详细地址输入；列表展示收货地区（省市区），详情 / 编辑展示收货地区及详细地址。
- 已取消「默认收货 / 默认发货」字段（默认仓逻辑取首个启用的自有仓）。
- 合作商工作台「仓库信息」支持直接新增 / 编辑仓库（免审批，直接保存）；「门店信息」支持勾选「门店地址同时作为仓库地址」并设置是否接受寄存，保存时即时生成 / 更新对应仓库（id 以 `w_store_` 标识），取消勾选或删除门店则移除；门店其余字段仍走修改审批。工作台新增仓库 / 门店同步仓库通过 `allocatePartnerWarehouseCode` 分配 `CK-HZ` 编号并固化到 `code`。
- 合作仓以 `supplierStore.suppliers[].warehouses` 为唯一数据源，管理后台「仓储 > 仓储设置 > 仓库档案」动态派生展示全部合作商仓库（含工作台新增、门店同步），同时同步写入 `inventoryStore` 以支撑寄存库存去向等逻辑；平台客户仓（`platformId`）与外部仓（`category: 'external'`）直接存于 `inventoryStore.warehouses`。
- **门店同步仓双向联动**：自有门店仓（id `wh-store-{storeId}`，门店数据源 `src/stores/storeStore.ts`，`StoreItem.asWarehouse` 默认 true）与合作商门店同步仓（`w_store_` 前缀，对应 `supplier.stores[].asWarehouse / warehouseId`）在仓库档案中编辑（名称去掉末尾「仓」后回写门店名称、省市区、详细地址、联系人/电话、接受寄存等）会同步更新门店信息；在仓库档案中删除这两类仓库时，会把门店信息中「门店地址作为仓库地址」置为否（`asWarehouse: false`、清空 `warehouseId`），并同步移除台账仓库；反之门店管理中开关「门店地址同时作为仓库地址」也会增删对应仓库。
- 相关文件：`src/types/index.ts`、`src/data/warehouses.tsx`、`src/data/suppliers.tsx`、`src/stores/inventoryStore.ts`、`src/stores/supplierStore.ts`、`src/pages/inventory/InventorySettings.tsx`、`src/pages/inventory/InventoryOverview.tsx`、`src/pages/partner/PartnerProfile.tsx`、`src/pages/cooperation/CooperationPartners.tsx`、`src/pages/partner/PartnerRegister.tsx`、`src/pages/partner/PartnerLayout.tsx`、`src/components/common/Toggle.tsx`。

## 列表分页样式规范（全局统一）
- 管理后台所有列表分页统一使用共享组件 `src/components/common/Pagination.tsx`，**禁止**再手写「上一页 / 页码 / 下一页 / 条每页」分页条。
- 标准样式：左侧「共 N {label} · 第 x / y 页」（`label` 传条数单位，如 `条`、`张母销售单`、`个品牌`，默认 `条记录`）；右侧 `Button`（ghost / sm）「上一页」、页码按钮（当前页背景与边框取模块主色 `var(--color-module-current-base)`，白字，等宽字体，最小宽 28 高 28 圆角 `--radius-md`）、「下一页」、每页条数下拉（10 / 20 / 50 条/页，`filter-select`）；整条右对齐、`gap: var(--space-2)`、`marginTop: var(--space-3)`、可换行，`total === 0` 不渲染，页码越界自动收敛。
- 后续新增列表页一律直接引入 `Pagination`（props：`total / page / pageSize / onPage / onPageSize / label`），并保持 `pageSize` 默认值取 10 / 20 / 50 之一。
- 已统一改造的列表页：仓库档案、销售定价、采购定价、销售单列表、外部订单、商品管理、品牌管理、茶种大全、销售/采购/合作/仓储/人事/客户/财务等管理后台全部带分页的列表页（六大茶类等少量静态数据页不加分页）；其余原使用 `Pagination` 的页面保持不动。表单/弹窗内的商品或供应商选择器分页（OrderEntry、PurchaseDemand、DispatchDialog、PartnerReports 选品卡片）不属于列表分页，不在此列。

## 采购付款、以销定采到货分配与采购入仓规则（评审报告冻结口径，2026-12-22 落地）
- **三个数量分开记**：履约单数量（需求）、采购数量、去向分配数量分开；履约单数量账四段（已发货 / 待出库 / 采购中 / 待安排）互斥，合计 = 订单数量；「采购中」只算**计入需求**的部分，整箱进货多出的尾货不计入（`src/utils/selfLedger.ts`）。页面与文档统一用「待安排」，不再用「可安排」。
- **采购单记计划、发货单记实际**：`PurchaseDocItem.allocations[]`（`PurchaseAllocation`：去向 / 收货仓 / 数量 / 是否计入需求 / 是否寄存并代发）是计划，合计 = 采购数量；`PurchaseShipmentItem.allocationId / counted` 记实际，累计发货不超过计划。一张以销定采申请对同一供货方只生成**一张**采购单（`createDocFromApplication`），业务类型下沉到行、列表显示组合（`businessTypeLabelOf`，如「直发 + 入库」）；只转部分商品行时申请状态为 `partial`（部分转单）。
- **整箱与尾货**：箱规取商品档案 `perBoxSpec.quantity`，下单时快照到 `caseQty`；「整箱采购」开关打开时数量按箱规取整；尾货去向按行设置（未计入需求的去向行）；供货方不允许拆箱（`SupplierItem.allowSplit === false`）时整箱采购只能整箱直发或整箱入自有仓。
- **付款条件三要素**：`PurchaseDoc.paymentTerms`（`method`: prepay 先款后货 / on_delivery 货到付款 / credit 账期结算；`prepaidRatio`；`creditDays`），默认取合作商档案结算方式（`defaultPaymentTermsOf`）；已有确认应付的发货单后不能再改（`updatePaymentTerms`）。
- **预付款直接挂采购单**（`PurchaseDoc.prepayments`，`registerPrepayment`），不经结算单；先款后货的采购单预付款未达到发货前应付（`prepayDueOf`）时**不能登记发货**（`registerShipmentByDoc / shipByPlan` 拦截）；到账足额后结算状态为 `prepaid`。
- **结算状态六个值都有写入路径**：待预付 → 已预付 →（到货确认应付）待对账 → 对账中（进结算单）→ 结算中（结算单确认）→ 已结算（结算单办结）。
- **应付口径**：按采购发货单的已确认应付取数（入自有仓 = 收货验收合格入库；寄存 = 寄存入库确认；直发 = 客户签收），入仓确认应付、出仓结转成本；应付管理「未付 = 已确认应付 − 已预付 − 结算单已付」，付款到期日 = 确认日 + 账期（`dueDateOf`）。
- **采购结算单**（`settlementStore`）：明细行 = 采购单，结算金额 = 已确认应付合计，自动带入 `carriedPrepaid`，`purchaseUnpaidOf` = 结算净额 − 已预付 − 本次已付；收票累计不超过结算金额（`purchaseNetOf` 为上限）；**已付（含预付）与已收票均覆盖结算金额才自动办结**，另可「无票办结」并留痕（`noInvoiceClose`）。预付款不再生成结算单，旧的 `paymentStage='prepaid'` 口径不再使用。
- **采购退货三级冲减应付**（D10）：未进结算单冲减采购单（`deductReturn`，`returnDeduction`）；已进结算单加负数调整行（`adjustments`）；结算单已办结登记「退款待处理」（`refunds`）。换货方案不冲减。已退数量只记一次。页面统一通过 `src/utils/outboundFlow.ts`（`shipPurchaseReturn / completePurchaseReturn`）触发采购单与结算单联动。
- **异议闭环**：合作商终端与后台均可提出异议；「有异议」的结算单可「调整明细」（移出采购单、修正金额）后再次确认（`adjustPurchaseStatement`）；已付款或已收票的结算单不能提异议，走采购退货。
- **收货验收三块**（到货 / 质检 / 差异处理，`InventoryPurchaseInbound`）：实到少于应收可「等待补发」或「关闭短少」（`closeShortage` 核减采购单该行数量，差额回到履约单待安排）；实到大于应收默认拒收，收下需填原因并照价确认；不合格**不进可用库存**，挂在发货单 `rejectPendingQty` 上（换货生成换货方案退货单不冲减；退款生成退款方案退货单并冲减）；批次号必填、不再默认随机值。寄存入库确认在本页「寄存入库」页签办理，实存不能超过发货数量。
- **到货自动预留（规则 5）**：以销定采计入需求的货到货过账时，`autoReserveByShipment` / 寄存并代发入库时自动为履约单预留并生成出库单（`OutboundDoc.auto = true`），自营订单出现「待确认出库」提示，`confirmAutoOutbound` 确认后仓库才能 `pickOutbound`；尾货留可用。
- **库存发货**（原「出库发货」）：弹窗支持三类仓跨仓分配与「自动分配」（`SelfOutboundDialog`）——自有仓（独立仓 / 门店仓）、接受寄存的合作仓、外部仓；自动分配现行顺序为外部仓 → 合作仓 → 自有仓；按仓各生成一张出库单（`CK-yymmdd-ZY/HZ/WBnnnn`）；预留按出库单管理并落到批次（`ReservationRecord.batchId / batchNo / outboundId`，`releaseByOutbound`），一张出库单完成或作废不影响其他出库单的预留。
- **拣货出库**（`pickOutbound`，页面统一调 `shipOutbound`）：先全部校验再一次性写入；批次可改（`picks` 带 `batchNo`）、可打印拣货单；实拣少于应拣必须填原因（差额回到待安排，出库单按实拣完成）；同一客户同仓多张出库单可合并包裹（`mergePackageCode`）；出库完成统一回写履约单，合作商寄存代发（终端）、合作仓 / 外部仓「待登记发货」与后台仓管共用同一逻辑（`shipOutbound`）；合作仓、外部仓出库单不走拣货弹窗，只登记快递公司与单号，寄存代发须按出库单整单发出；作废出库单需二次确认并填原因，原因写入履约单轨迹。
- **寄存库存**：寄存的货已买断、货权归淡茶半盏；页面「仓储 › 库存管理 › 寄存库存」按合作商 × 商品 × 批次展示数量、入库日期、库龄、批次成本、金额，处置入口为调拨回自有仓、退回供货方、查看流水；库龄提醒天数在「库存规则」配置（`consignAgeDays`）。术语统一为「寄存」，不再使用「寄售」。
- **菜单**（D9）：取消「采购单结算」独立菜单（并入「采购对账结算」页的「采购单结算」页签，旧路由 `/purchase/purchase-order-settlement` 重定向）；「采购结算」改名「采购对账结算」并移入「采购管理」分组；「采购 › 直发确认」只保留直发客户的交付确认与差异登记；仓储新增「寄存库存」。新增列表页沿用统一 `Pagination` 与滑动开关样式。
- 相关文件：`src/stores/purchaseStore.ts`、`src/stores/settlementStore.ts`、`src/stores/inventoryStore.ts`、`src/stores/orderFlowStore.ts`、`src/utils/selfLedger.ts`、`src/utils/outboundFlow.ts`、`src/pages/purchase/`（PurchaseDemand、PurchaseOrders、PurchaseReconciliation、DirectDeliveryConfirm）、`src/pages/inventory/`（InventoryPurchaseInbound、InventorySalesOutbound、InventoryConsignStock）、`src/pages/finance/`（FinancePurchasePayment、FinancePayables、FinanceInvoice、FinanceOverview）、`src/pages/partner/`（PartnerSupplyOrders、PartnerSettlement）、`src/components/selfop/SelfOutboundDialog.tsx`、`src/pages/selfop/SelfopOrders.tsx`、`src/data/modules.tsx`、`src/router.tsx`。

## 终端体系与自营工作台规则（2026-12-23）

- **四端**：管理后台 `/`、自营工作台 `/selfop`、合作商工作台 `/partner`、客户采买平台 `/customer`（`src/data/terminals.ts`）；管理后台顶栏「工作台入口」列出后三端并新标签页打开。
- **自营工作台**：独立终端，账号沿用管理后台账号，另有独立登录页 `/selfop/login`（验证码、锁定倒计时、记住密码 7 天，`SelfopLogin.tsx`）；也可从管理后台右上角「工作台入口 › 自营工作台」以 60 秒一次性票据（`src/services/ssoTicket.ts`）跨标签接管登录态、新标签页进入；未登录访问 `/selfop/...` 回 `/selfop/login?redirect=…`（只回跳 `/selfop` 内地址）；退出登录 / 超时跨标签同步（`authSync`）。外壳参照合作商工作台（复用 `partner.css`，主题 `product` 翡翠绿，与合作商工作台一致）。
- **菜单**：工作台 / 订单管理 / 物流跟踪 / 采购（采购进度、采购申请、采购订单、采购收货、直发确认、采购退货、采购对账结算、采购付款、采购收票）/ 出库作业 / 退货处理 / 结算进度 / 库存查询 / 设置（账号信息）；带子菜单的一级可折叠展开。管理后台不再有「自营履约」菜单；`/sales/selfop-*`、`/sales/order-shipping`、`/purchase/selfop-purchase` 等旧地址跳转到工作台对应页。
- **嵌入后台页面**：`PurchaseDemand`、`InventorySalesOutbound`、`SalesSettlement`、`InventoryDetail`、`InventoryConsignStock`，以及采购执行的 `PurchaseOrders`、`InventoryPurchaseInbound`、`DirectDeliveryConfirm`、`PurchaseReturn`、`InventoryPurchaseReturnOutbound`、`PurchaseReconciliation`、`FinancePurchasePayment`、`FinanceInvoice`（均 `embedded selfOnly`，只看自营订单相关单据）通过可选属性 `embedded` / `selfOnly` / `salesOnly` / `readOnly` 接入工作台，不传时管理后台用法不变；共用片段 `src/pages/selfop/selfopChrome.tsx`，嵌入页用 `useSelfOrderIdSet()`（`selfopShared.ts`）按自营订单过滤。
- **跨标签数据同步**：`src/services/terminalSync.ts`（管理后台 `AppLayout` 与 `SelfopLayout` 各挂一次），12 个业务 store 走 `storage` 事件同步 + 启动握手；`purchaseStore` 走自身 persist 同步。后端上线后由接口取代。
- 相关文件：`src/pages/selfop/`（`SelfopLayout.tsx`、`selfop.css`、`selfopChrome.tsx`、`SelfopLogin/Dashboard/Orders/Logistics/Purchase/Returns/Stock/Account.tsx`、`selfopShared.ts`）、`src/services/`（`ssoTicket.ts`、`terminalSso.ts`、`authSync.ts`、`terminalSync.ts`）、`src/hooks/`（`useTerminalSync.ts`、`useCrossTabLogout.ts`）、`src/stores/authStore.ts`。
