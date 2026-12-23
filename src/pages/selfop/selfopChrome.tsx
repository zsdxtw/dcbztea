import type { CSSProperties, ReactNode } from 'react';
import Card from '../../components/common/Card';

/**
 * 嵌入自营工作台的后台页面共用的外壳片段。
 * 这类页面通过可选属性 embedded 接入工作台：不传时仍是管理后台页面，DOM 与原来完全一致。
 */

/** 列表外层面板：工作台里用终端表格面板（pk-table-panel），管理后台里仍用 Card */
export function PagePanel({ embedded, style, children }: { embedded: boolean; style?: CSSProperties; children: ReactNode }) {
  if (embedded) return <div className="pk-table-panel" style={{ margin: 0, ...style }}>{children}</div>;
  return <Card style={{ padding: 0, ...style }}>{children}</Card>;
}
