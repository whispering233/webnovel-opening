import { useEffect, useState } from 'react';
import { parseRoute, routePath, type Route } from './router.ts';
import { NavLink } from './components/NavLink.tsx';
import { AnnotatePage } from './pages/AnnotatePage.tsx';
import { BookEditPage } from './pages/BookEditPage.tsx';
import { BooksPage } from './pages/BooksPage.tsx';
import { CheckPage } from './pages/CheckPage.tsx';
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
  const isBooks = route.name === 'books' || route.name === 'book-edit' || route.name === 'novel' || route.name === 'annotate';
  return (
    <div className="admin-shell">
      <header className="admin-header">
        <h1 className="admin-brand">webnovel-opening 后台</h1>
        <nav className="admin-nav" aria-label="后台导航">
          <NavLink to={routePath({ name: 'books' })} current={isBooks}>
            书目
          </NavLink>
          <NavLink to={routePath({ name: 'ranks' })} current={route.name === 'ranks'}>
            榜单
          </NavLink>
          <NavLink to={routePath({ name: 'check' })} current={route.name === 'check'}>
            数据体检
          </NavLink>
        </nav>
      </header>
      <main className="admin-main">
        {route.name === 'books' ? <BooksPage /> : null}
        {route.name === 'book-edit' ? <BookEditPage id={route.id} /> : null}
        {route.name === 'novel' ? <NovelPage id={route.id} /> : null}
        {route.name === 'annotate' ? <AnnotatePage id={route.id} /> : null}
        {route.name === 'ranks' ? <RanksPage /> : null}
        {route.name === 'check' ? <CheckPage /> : null}
      </main>
    </div>
  );
};
