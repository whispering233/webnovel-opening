import { Breadcrumb, Tabs } from 'antd';
import type { ReactNode } from 'react';
import { NavLink } from './NavLink.tsx';

export type BookWorkspaceTab = 'meta' | 'novel' | 'annotate' | 'commentary' | 'drafts';

type BookWorkspaceHeaderProps = {
  id: string;
  title: string;
  current: BookWorkspaceTab;
  lede?: ReactNode;
};

const TABS: Array<{ key: BookWorkspaceTab; label: string; to: (id: string) => string }> = [
  { key: 'meta', label: '元数据', to: (id) => `/books/${encodeURIComponent(id)}/edit` },
  { key: 'novel', label: '正文获取与切章', to: (id) => `/novels/${encodeURIComponent(id)}` },
  { key: 'annotate', label: '标注工作台', to: (id) => `/novels/${encodeURIComponent(id)}/annotate` },
  { key: 'commentary', label: '单书评述', to: (id) => `/books/${encodeURIComponent(id)}/commentary` },
  { key: 'drafts', label: '草稿审核', to: (id) => `/novels/${encodeURIComponent(id)}/drafts` },
];

export const BookWorkspaceHeader = ({ id, title, current, lede }: BookWorkspaceHeaderProps) => (
  <header className="page-head book-workspace-head">
    <Breadcrumb
      items={[
        { title: <NavLink to="/books">书目列表</NavLink> },
        { title },
      ]}
    />
    <h1 className="page-title">{title}</h1>
    {lede ? <p className="page-lede">{lede}</p> : null}
    <nav aria-label="单书工作区">
      <Tabs
        className="book-workspace-tabs"
        activeKey={current}
        items={TABS.map((tab) => ({
          key: tab.key,
          label: <NavLink to={tab.to(id)}>{tab.label}</NavLink>,
        }))}
      />
    </nav>
  </header>
);
