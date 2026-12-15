import type { ReactNode } from 'react';
import { NavLink } from './NavLink.tsx';

export type BookWorkspaceTab = 'meta' | 'novel' | 'annotate';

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
];

export const BookWorkspaceHeader = ({ id, title, current, lede }: BookWorkspaceHeaderProps) => (
  <header className="page-head book-workspace-head">
    <p className="label-text">
      <NavLink to="/books">书目列表</NavLink> / {title}
    </p>
    <h1 className="page-title">{title}</h1>
    {lede ? <p className="page-lede">{lede}</p> : null}
    <nav className="tab-bar book-workspace-tabs" aria-label="单书工作区">
      {TABS.map((tab) => (
        <NavLink
          key={tab.key}
          to={tab.to(id)}
          className={`button ${current === tab.key ? 'button-active' : ''}`}
          current={current === tab.key}
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  </header>
);
