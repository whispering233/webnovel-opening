type SortDirection = 'asc' | 'desc';

type CellValue = number | string | null;

const params = new URLSearchParams(window.location.search);
const table = document.querySelector<HTMLTableElement>('[data-matrix]');
const countNode = document.querySelector<HTMLElement>('[data-matrix-count]');
const resetButton = document.querySelector<HTMLButtonElement>('[data-matrix-reset]');
const selects = Array.from(document.querySelectorAll<HTMLSelectElement>('select[data-filter]'));
const headers = Array.from(document.querySelectorAll<HTMLTableCellElement>('th[data-col]'));

const matrixBody = table?.tBodies[0] ?? null;
const rows = matrixBody ? Array.from(matrixBody.rows) : [];
const total = rows.length;

let sortKey = params.get('sort') ?? '';
let sortDir: SortDirection = params.get('dir') === 'desc' ? 'desc' : 'asc';

const filterState = new Map<string, string>();

const matches = (row: HTMLTableRowElement): boolean => {
  for (const [key, value] of filterState) {
    if (value === '') continue;
    if (key === 'paradigm' || key === 'motif') {
      const bucket = key === 'paradigm' ? row.dataset.paradigms : row.dataset.motifs;
      if (!(bucket ?? '').split(' ').includes(value)) return false;
      continue;
    }
    if ((row.dataset[key] ?? '') !== value) return false;
  }
  return true;
};

const readCellValue = (row: HTMLTableRowElement, key: string): CellValue => {
  const cell = row.querySelector<HTMLElement>(`[data-dim="${CSS.escape(key)}"]`);
  if (!cell) return null;
  const numeric = cell.dataset.sortValue ?? '';
  if (numeric !== '') {
    const parsed = Number(numeric);
    if (Number.isFinite(parsed)) return parsed;
  }
  const text = cell.dataset.sortText ?? '';
  return text === '' ? null : text;
};

const compare = (left: CellValue, right: CellValue, direction: SortDirection): number => {
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  const base =
    typeof left === 'number' && typeof right === 'number'
      ? left - right
      : String(left).localeCompare(String(right), 'zh-CN');
  return direction === 'asc' ? base : -base;
};

const syncUrl = (): void => {
  const url = new URL(window.location.href);
  for (const [key, value] of filterState) {
    if (value === '') url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  if (sortKey) {
    url.searchParams.set('sort', sortKey);
    url.searchParams.set('dir', sortDir);
  } else {
    url.searchParams.delete('sort');
    url.searchParams.delete('dir');
  }
  window.history.replaceState(null, '', url);

  const display = document.querySelector<HTMLElement>('[data-matrix-url]');
  if (display) display.textContent = `${url.pathname}${url.search}`;
};

const render = (): void => {
  if (matrixBody) {
    const ordered = [...rows];
    if (sortKey) {
      ordered.sort((left, right) => compare(readCellValue(left, sortKey), readCellValue(right, sortKey), sortDir));
    } else {
      ordered.sort((left, right) => Number(left.dataset.defaultRank ?? 0) - Number(right.dataset.defaultRank ?? 0));
    }

    let visible = 0;
    for (const row of ordered) {
      const matched = matches(row);
      row.hidden = !matched;
      if (matched) visible += 1;
      matrixBody.append(row);
    }

    if (countNode) countNode.textContent = `显示 ${visible} / ${total} 本`;
  }

  for (const header of headers) {
    const active = header.dataset.col === sortKey;
    header.setAttribute('aria-sort', active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
  }

  syncUrl();
};

for (const select of selects) {
  const key = select.dataset.filter ?? '';
  const value = params.get(key) ?? '';
  select.value = value;
  filterState.set(key, value);
  select.addEventListener('change', () => {
    filterState.set(key, select.value);
    render();
  });
}

for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-sort-key]')) {
  button.addEventListener('click', () => {
    const key = button.dataset.sortKey ?? '';
    if (sortKey !== key) {
      sortKey = key;
      sortDir = 'asc';
    } else if (sortDir === 'asc') {
      sortDir = 'desc';
    } else {
      sortKey = '';
      sortDir = 'asc';
    }
    render();
  });
}

resetButton?.addEventListener('click', () => {
  sortKey = '';
  sortDir = 'asc';
  for (const select of selects) {
    select.value = '';
    filterState.set(select.dataset.filter ?? '', '');
  }
  render();
});

if (rows.length > 0) render();
