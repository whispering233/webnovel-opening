export const withBasePath = (base: string, path: string): string => {
  const prefix = base.replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${prefix}${suffix}`;
};

const withBase = (path: string): string => withBasePath(import.meta.env.BASE_URL, path);

export const homeUrl = (): string => withBase('/');
export const matrixUrl = (): string => withBase('/matrix/');
export const reviewUrl = (): string => withBase('/review/');
export const bookUrl = (bookId: string): string => withBase(`/books/${bookId}/`);
