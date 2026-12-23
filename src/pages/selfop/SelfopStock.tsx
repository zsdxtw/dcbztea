import { useState } from 'react';
import { PageHead } from '../partner/PartnerUI';
import InventoryDetail from '../inventory/InventoryDetail';
import InventoryConsignStock from '../inventory/InventoryConsignStock';

const TABS = [
  { key: 'detail', label: '库存明细' },
  { key: 'consign', label: '寄存库存' },
] as const;

/** 自营工作台 · 库存查询（只读）：全平台库存台账 + 寄存库存，选仓出库、判断是否走以销定采时参考 */
export default function SelfopStock() {
  const [tab, setTab] = useState<typeof TABS[number]['key']>('detail');

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="自营工作台 · 库存"
        title="库存查询"
        desc={<>只读查看平台库存（调拨、盘点等库内作业在管理后台「仓储」处理）。<strong>库存明细</strong>按商品 × 仓库 × 批次列出实物、预留、不可用、可用、在途；<strong>寄存库存</strong>是货权归淡茶半盏、存放在合作商仓的货，可连同自有仓一起出库。出库在「订单处理 › 自营订单」的「出库发货」里选仓发起。</>}
      />
      <div className="pk-tabs">
        {TABS.map(({ key, label }) => (
          <button key={key} className={`pk-tab${tab === key ? ' active' : ''}`} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'detail' ? <InventoryDetail embedded /> : <InventoryConsignStock embedded readOnly />}
    </div>
  );
}
