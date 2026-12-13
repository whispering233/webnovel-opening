const withBase = (path: string): string => {
  const base = import.meta.env.BASE_URL.replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${base}${suffix}`;
};

export const homeUrl = (): string => withBase('/');
export const matrixUrl = (): string => withBase('/matrix/');
export const reviewUrl = (): string => withBase('/review/');
export const bookUrl = (bookId: string): string => withBase(`/books/${bookId}/`);
