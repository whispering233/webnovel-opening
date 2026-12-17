export type Route =
  | { name: 'books' }
  | { name: 'book-edit'; id: string }
  | { name: 'novel-list' }
  | { name: 'novel'; id: string }
  | { name: 'annotate-list' }
  | { name: 'annotate'; id: string }
  | { name: 'commentary'; id: string }
  | { name: 'drafts'; id: string }
  | { name: 'ranks' }
  | { name: 'check' };

let leaveGuard: (() => boolean) | null = null;

export const setLeaveGuard = (guard: (() => boolean) | null): void => {
  leaveGuard = guard;
};

const confirmLeave = (): boolean => (leaveGuard ? leaveGuard() : true);

const decode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

export const parseRoute = (pathname: string): Route => {
  const segments = pathname.split('/').filter((segment) => segment.length > 0).map(decode);
  if (segments.length === 0 || segments[0] === 'books') {
    if (segments.length === 3 && segments[0] === 'books' && segments[2] === 'edit') {
      return { name: 'book-edit', id: segments[1] as string };
    }
    if (segments.length === 3 && segments[0] === 'books' && segments[2] === 'commentary') {
      return { name: 'commentary', id: segments[1] as string };
    }
    if (segments.length === 2 && segments[0] === 'books') {
      return { name: 'book-edit', id: segments[1] as string };
    }
    return { name: 'books' };
  }
  if (segments[0] === 'novels' && segments.length === 1) {
    return { name: 'novel-list' };
  }
  if (segments[0] === 'annotate' && segments.length === 1) {
    return { name: 'annotate-list' };
  }
  if (segments[0] === 'novels' && segments.length === 3 && segments[2] === 'annotate') {
    return { name: 'annotate', id: segments[1] as string };
  }
  if (segments[0] === 'novels' && segments.length === 3 && segments[2] === 'drafts') {
    return { name: 'drafts', id: segments[1] as string };
  }
  if (segments[0] === 'novels' && segments.length === 2) {
    return { name: 'novel', id: segments[1] as string };
  }
  if (segments[0] === 'ranks') return { name: 'ranks' };
  if (segments[0] === 'check') return { name: 'check' };
  return { name: 'books' };
};

export const routePath = (route: Route): string => {
  switch (route.name) {
    case 'books':
      return '/books';
    case 'book-edit':
      return `/books/${encodeURIComponent(route.id)}/edit`;
    case 'novel-list':
      return '/novels';
    case 'novel':
      return `/novels/${encodeURIComponent(route.id)}`;
    case 'annotate-list':
      return '/annotate';
    case 'annotate':
      return `/novels/${encodeURIComponent(route.id)}/annotate`;
    case 'commentary':
      return `/books/${encodeURIComponent(route.id)}/commentary`;
    case 'drafts':
      return `/novels/${encodeURIComponent(route.id)}/drafts`;
    case 'ranks':
      return '/ranks';
    case 'check':
      return '/check';
  }
};

export const navigate = (path: string): void => {
  if (window.location.pathname + window.location.search === path) return;
  if (!confirmLeave()) return;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};
