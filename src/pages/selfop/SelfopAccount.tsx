import { useNavigate } from 'react-router-dom';
import { PageHead } from '../partner/PartnerUI';
import { useAuthStore } from '../../stores/authStore';

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** 自营工作台 · 设置 › 账号信息（只读）：登录态沿用管理后台，账号、密码、角色都在管理后台维护 */
export default function SelfopAccount() {
  const navigate = useNavigate();
  const session = useAuthStore((s) => s.session);
  if (!session) return null;
  const user = session.user;

  const rows: [string, string][] = [
    ['姓名', user.name],
    ['登录账号', `@${user.username}`],
    ['角色', user.role],
    ['部门', user.department],
    ['登录时间', formatTime(session.issuedAt)],
    ['登录方式', session.remember ? '记住登录（7 天内免登录）' : '标签页会话（关闭标签页即失效）'],
  ];

  return (
    <div className="pk-page">
      <PageHead
        eyebrow="自营工作台 · 设置"
        title="账号信息"
        desc="自营工作台沿用管理后台的登录账号，从管理后台右上角「工作台入口」单点进入；账号、密码与角色均在管理后台维护，本页只读。"
      />
      <div className="pk-panel" style={{ maxWidth: 760 }}>
        <div className="pk-panel-head">
          <span className="pk-panel-title">当前登录账号</span>
        </div>
        <div className="pk-panel-body">
          <div className="pk-rows">
            {rows.map(([label, value]) => (
              <div key={label} className="pk-row" style={{ cursor: 'default' }}>
                <span style={{ width: 96, flexShrink: 0, fontSize: 13, color: 'var(--pk-ink3)' }}>{label}</span>
                <span className={label === '登录账号' ? 'mono' : undefined} style={{ flex: 1, fontSize: 13.5, fontWeight: 500, color: 'var(--pk-ink)' }}>{value}</span>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 18 }}>
            <button className="btn btn-primary" onClick={() => navigate('/dashboard')}>前往管理后台</button>
          </div>
        </div>
      </div>
    </div>
  );
}
