/**
 * 比单规则弹窗（管理后台「履约单分发 → 转派比单中」页签，比单管理按钮前）
 * 展示得分规则全文与默认参数（默认权重 / 报名时长；发起比单时作为默认值随订单快照固化）。
 */
import { useState } from 'react';
import Button from '../common/Button';
import { useOrderFlowStore } from '../../stores/orderFlowStore';
import { COMPARE_RULE_TEXT } from '../../utils/compareScoring';

export default function CompareRuleDialog({ onClose }: { onClose: () => void }) {
  const store = useOrderFlowStore;
  const settings = useOrderFlowStore((s) => s.settings);
  const [minutes, setMinutes] = useState(String(settings.compareMinutes));
  const lines = COMPARE_RULE_TEXT.split('\n');
  return (
    <div className="category-dialog-overlay" onClick={onClose}>
      <div className="category-dialog" onClick={(e) => e.stopPropagation()} style={{ width: 720, maxWidth: '94vw', maxHeight: '86vh', overflowY: 'auto' }}>
        <div style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--font-semibold)', marginBottom: 6 }}>比单设置</div>
        <div style={{ padding: '10px 14px', background: 'var(--color-module-current-lightest)', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-sm)', lineHeight: 1.9, color: 'var(--color-neutral-600)', whiteSpace: 'pre-line' }}>
          {lines.join('\n')}
        </div>
        <div style={{ marginTop: 'var(--space-3)' }}>
          <div style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--font-semibold)', marginBottom: 8 }}>默认参数（发起比单时可按单调整并随订单固化）</div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-600)' }}>默认权重（%）：</span>
            <input
              className="filter-input mono" type="number" min={0} max={100} value={settings.compareWeights.quote}
              onChange={(e) => {
                const v = Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0)));
                store.getState().updateSettings({ compareWeights: { quote: v, score: 100 - v } });
              }}
              style={{ width: 74 }}
            />
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>报价 /</span>
            <input
              className="filter-input mono" type="number" min={0} max={100} value={settings.compareWeights.score}
              onChange={(e) => {
                const v = Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0)));
                store.getState().updateSettings({ compareWeights: { quote: 100 - v, score: v } });
              }}
              style={{ width: 74 }}
            />
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-neutral-400)' }}>积分</span>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-neutral-600)', marginLeft: 8 }}>报名默认时长（分钟）：</span>
            <input
              className="filter-input mono" type="number" min={1} value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              onBlur={() => store.getState().updateSettings({ compareMinutes: Math.max(1, Number(minutes) || 30) })}
              style={{ width: 80 }}
            />
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'var(--space-4)' }}>
          <Button variant="ghost" onClick={onClose}>关闭</Button>
        </div>
      </div>
    </div>
  );
}
