import { useEffect, useState } from 'react';
import { parseRoute, routePath, type Route } from './router.ts';
import { NavLink } from './components/NavLink.tsx';
import { ThemeToggle } from './components/ThemeToggle.tsx';
import { AnnotatePage } from './pages/AnnotatePage.tsx';
import { AnnotateListPage } from './pages/AnnotateListPage.tsx';
import { BookEditPage } from './pages/BookEditPage.tsx';
import { BooksPage } from './pages/BooksPage.tsx';
import { CheckPage } from './pages/CheckPage.tsx';
import { CommentaryPage } from './pages/CommentaryPage.tsx';
import { DraftsPage } from './pages/DraftsPage.tsx';
import { NovelListPage } from './pages/NovelListPage.tsx';
import { NovelPage } from './pages/NovelPage.tsx';
import { RanksPage } from './pages/RanksPage.tsx';

const useRoute = (): Route => {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));
  useEffect(() => {
    const handlePopState = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  return route;
};

export const App = () => {
  const route = useRoute();
  useEffect(() => {
    document.documentElement.classList.add('variant-tool');
    return () => {
      document.documentElement.classList.remove('variant-tool');
    };
  }, []);
  const isRanks = route.name === 'ranks';
  const isBooks = route.name === 'books' || route.name === 'book-edit';
  const isNovels = route.name === 'novel-list' || route.name === 'novel';
  const isAnnotate = route.name === 'annotate-list' || route.name === 'annotate' || route.name === 'commentary' || route.name === 'drafts';
  const isWideAnnotate = route.name === 'annotate';
  const isCheck = route.name === 'check';
  return (
    <div className={`admin-shell variant-tool${isWideAnnotate ? ' route-annotate' : ''}`}>
      <header className="admin-header">
        <div className="admin-header-inner">
          <h1 className="admin-brand">webnovel-opening 后台</h1>
          <nav className="admin-nav" aria-label="后台导航">
            <NavLink to={routePath({ name: 'ranks' })} current={isRanks}>
              榜单
            </NavLink>
            <NavLink to={routePath({ name: 'books' })} current={isBooks}>
              书目
            </NavLink>
            <NavLink to={routePath({ name: 'novel-list' })} current={isNovels}>
              正文获取
            </NavLink>
            <NavLink to={routePath({ name: 'annotate-list' })} current={isAnnotate}>
              批注
            </NavLink>
            <NavLink to={routePath({ name: 'check' })} current={isCheck}>
              数据体检
            </NavLink>
          </nav>
          <div className="admin-header-actions">
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="admin-main">
        {route.name === 'books' ? <BooksPage /> : null}
        {route.name === 'book-edit' ? <BookEditPage id={route.id} /> : null}
        {route.name === 'novel-list' ? <NovelListPage /> : null}
        {route.name === 'novel' ? <NovelPage id={route.id} /> : null}
        {route.name === 'annotate-list' ? <AnnotateListPage /> : null}
        {route.name === 'annotate' ? <AnnotatePage id={route.id} /> : null}
        {route.name === 'commentary' ? <CommentaryPage id={route.id} /> : null}
        {route.name === 'drafts' ? <DraftsPage id={route.id} /> : null}
        {route.name === 'ranks' ? <RanksPage /> : null}
        {route.name === 'check' ? <CheckPage /> : null}
      </main>
    </div>
  );
};
