import ContentHeader from '../../components/layout/ContentHeader';
import Card from '../../components/common/Card';
import Table from '../../components/common/Table';
import StatusTag from '../../components/common/StatusTag';
import Button from '../../components/common/Button';
import FilterBar, { FilterInput, FilterSelect } from '../../components/business/FilterBar';
import { ADMIN_ACCOUNTS } from '../../data/adminUsers';
import { lastLoginOf } from '../../services/authApi';

/** 账号数据与登录校验共用 data/adminUsers；「最后登录」优先取本次登录回写的记录 */
const userItems = ADMIN_ACCOUNTS.map((u) => ({ ...u, lastLogin: lastLoginOf(u.username) ?? u.lastLogin }));

function userStatusToVariant(status: string) {
  switch (status) {
    case 'active': return 'success' as const;
    case 'inactive': return 'warning' as const;
    default: return 'info' as const;
  }
}

function userStatusLabel(status: string) {
  switch (status) {
    case 'active': return '正常';
    case 'inactive': return '停用';
    default: return status;
  }
}

export default function SettingsUserManagement() {
  return (
    <>
      <ContentHeader title="用户管理" breadcrumbs={['系统', '用户管理']} actions={<Button><PlusIcon />新增用户</Button>} />
      <div className="content-body">
        <FilterBar>
          <FilterInput placeholder="搜索用户名、姓名..." />
          <FilterSelect options={['全部状态', '正常', '停用']} />
          <FilterSelect options={['全部角色', '超级管理员', '部门经理', '仓库管理员', '财务人员', '销售人员', '操作员', '质检人员']} />
        </FilterBar>
        <Card>
          <Table
            headers={['用户名', '姓名', '角色', '部门', '手机号', '最后登录', '状态']}
            rows={userItems.map((u) => [
              <span className="mono" style={{ fontWeight: 'var(--font-medium)' }}>{u.username}</span>,
              u.name,
              <span style={{ color: 'var(--color-module-current-accent)' }}>{u.role}</span>,
              u.department,
              <span className="mono">{u.phone}</span>,
              <span className="mono">{u.lastLogin}</span>,
              <StatusTag variant={userStatusToVariant(u.status)} label={userStatusLabel(u.status)} />,
            ])}
          />
        </Card>
      </div>
    </>
  );
}

function PlusIcon() {
  return <svg viewBox="0 0 16 16" fill="none"><path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>;
}
