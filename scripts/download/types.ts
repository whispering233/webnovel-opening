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
};

export type DownloadDocument = {
  bytes: Uint8Array;
  fileName: string | null;
  sourceUrl: string;
};

export type DownloadSourceAdapter = {
  id: string;
  label: string;
  cleanProfileId: string;
  fetchDocument: (input: {
    sourceUrl: string;
    network: DownloadNetwork;
    onProgress?: (event: DownloadProgressEvent) => void;
  }) => Promise<DownloadDocument>;
  search?: (input: { query: string; network: DownloadNetwork }) => Promise<DownloadSearchCandidate[]>;
};
