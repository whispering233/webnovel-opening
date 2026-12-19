export type DownloadProgressPhase = 'preparing' | 'book-page' | 'downloading' | 'cleaning' | 'writing';

export type DownloadProgressEvent = {
  phase: DownloadProgressPhase;
  message: string;
};

export type DownloadSearchFormInput = {
  pageUrl: string;
  fieldName: string;
  query: string;
};

export type DownloadSearchCandidate = {
  bookId: string;
  bookUrl: string;
  title: string;
  author: string;
  category: string;
  latestChapter: string;
  updatedAt: string;
};

export type DownloadNetwork = {
  fetchPage: (url: string) => Promise<string>;
  fetchBytes: (input: { url: string; pageUrl?: string }) => Promise<{ bytes: Uint8Array; fileName: string | null }>;
  searchForm?: (input: DownloadSearchFormInput) => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
};

export type DownloadDocument = {
  bytes: Uint8Array;
  fileName: string | null;
  sourceUrl: string;
};

export type DownloadErrorKind = 'rate-limit' | 'unavailable';

export class DownloadAdapterError extends Error {
  readonly kind: DownloadErrorKind;
  readonly retryAfterSeconds: number | null;

  constructor(kind: DownloadErrorKind, message: string, options?: { retryAfterSeconds?: number }) {
    super(message);
    this.name = 'DownloadAdapterError';
    this.kind = kind;
    this.retryAfterSeconds = options?.retryAfterSeconds ?? null;
  }
}

export type DownloadSourceAdapter = {
  id: string;
  label: string;
  cleanProfileId: string;
  searchCooldownMs?: number;
  matchUrl: (url: string) => boolean;
  fetchDocument: (input: {
    sourceUrl: string;
    network: DownloadNetwork;
    onProgress?: (event: DownloadProgressEvent) => void;
  }) => Promise<DownloadDocument>;
  search?: (input: { query: string; network: DownloadNetwork }) => Promise<DownloadSearchCandidate[]>;
};
