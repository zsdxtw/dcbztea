import { Children, isValidElement, type CSSProperties, type ReactNode } from 'react';
import Card from '../../components/common/Card';

/**
 * 嵌入自营工作台的后台页面共用的外壳片段。
 * 这类页面通过可选属性 embedded 接入工作台：不传时仍是管理后台页面，DOM 与原来完全一致。
 */

/** 列表外层面板：工作台里用终端表格面板（pk-table-panel），管理后台里仍用 Card */
export function PagePanel({ embedded, style, children }: { embedded: boolean; style?: CSSProperties; children: ReactNode }) {
  if (embedded) {
    /* 参照合作商工作台列表面板：筛选栏放外层 pk-panel-head（不在表格方框内），表格放内层圆角 pk-table-panel */
    const arr = Children.toArray(children);
    const toolbarIdx = arr.findIndex((c) => (
      isValidElement(c)
      && typeof (c.props as { className?: string }).className === 'string'
      && (c.props as { className?: string }).className!.includes('pk-list-toolbar')
    ));
    const toolbar = toolbarIdx >= 0 ? arr[toolbarIdx] : null;
    const body = toolbarIdx >= 0 ? arr.filter((_, i) => i !== toolbarIdx) : children;
    return (
      <div className="pk-panel">
        {toolbar && <div className="pk-panel-head">{toolbar}</div>}
        <div className="pk-panel-body" style={{ paddingTop: toolbar ? 2 : 20 }}>
          <div className="pk-table-panel" style={{ margin: 0, ...style }}>{body}</div>
        </div>
      </div>
    );
  }
  return <Card style={{ padding: 0, ...style }}>{children}</Card>;
}
