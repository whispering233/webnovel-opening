import { useEffect, useState } from 'react';
import type { RankRecord } from '@webnovel/schema';
import type { BookDraftItemResult, RanksData } from '../../api.ts';
import { ApiError, collectRank, createBookDraftsFromRank, getRanks } from '../../api.ts';
import { ErrorNotice } from '../ErrorNotice.tsx';
import { BookDraftsPanel } from './BookDraftsPanel.tsx';
import { CollectPanel } from './CollectPanel.tsx';
import { RankRecordsTable } from './RankRecordsTable.tsx';
import { SourceStatusCard } from './SourceStatusCard.tsx';
import {
  previousMonthValue,
  rankSelectionKey,
  type RankSelectionMap,
} from './rank-display.ts';

type RankFilters = { boardId: string; period: string; q: string };

export const SnapshotView = () => {
  const [filters, setFilters] = useState<RankFilters>({ boardId: '', period: '', q: '' });
  const [qInput, setQInput] = useState('');
  const [view, setView] = useState<RanksData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [collectPeriod, setCollectPeriod] = useState(previousMonthValue());
  const [collecting, setCollecting] = useState(false);
  const [collectMessage, setCollectMessage] = useState<string | null>(null);
  const [collectError, setCollectError] = useState<unknown>(null);
  const [shrinkReasons, setShrinkReasons] = useState<string[] | null>(null);
  const [selected, setSelected] = useState<RankSelectionMap>({});
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<unknown>(null);
  const [generateResults, setGenerateResults] = useState<BookDraftItemResult[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getRanks({
      board: filters.boardId || undefined,
      period: filters.period || undefined,
      q: filters.q || undefined,
    })
      .then((data) => {
        if (!cancelled) setView(data);
      })
      .catch((requestError: unknown) => {
        if (!cancelled) {
          setView(null);
          setError(requestError);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filters, reloadToken]);

  useEffect(() => {
    setSelected({});
  }, [view?.boardId, view?.periodKey]);

  const boards = view?.boards ?? [];
  const activeBoardId = filters.boardId || view?.boardId || '';
  const activePeriod = filters.period || view?.periodKey || '';
  const activeBoard = boards.find((board) => board.id === activeBoardId);
  const viewPlatformId = view ? (view.boards.find((board) => board.id === view.boardId)?.platformId ?? '') : '';
  const periods = view?.periods ?? [];

  const handleBoardChange = (value: string): void => {
    setFilters((previous) => ({ boardId: value, period: '', q: previous.q }));
  };

  const handlePeriodChange = (value: string): void => {
    setFilters((previous) => ({ ...previous, period: value }));
  };

  const handleSearch = (): void => {
    setFilters((previous) => ({ ...previous, q: qInput.trim() }));
  };

  const runCollect = async (confirmShrink: boolean): Promise<void> => {
    if (activeBoardId === '' || collectPeriod === '') return;
    setCollecting(true);
    setCollectError(null);
    setCollectMessage(null);
    if (!confirmShrink) setShrinkReasons(null);
    try {
      const result = await collectRank({
        boardId: activeBoardId,
        period: collectPeriod,
        ...(confirmShrink ? { confirmShrink: true } : {}),
      });
      setShrinkReasons(null);
      setCollectMessage(
        result.status === 'written'
          ? `已写入 ${result.periodKey} 快照（${result.recordCount} 条）。`
          : `与既有快照一致（${result.periodKey}，${result.recordCount} 条），未写盘。`,
      );
      setFilters((previous) => ({ boardId: activeBoardId, period: result.periodKey, q: previous.q }));
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.code === '1006' && requestError.data?.kind === 'shrink-refusal') {
        setShrinkReasons(requestError.data.reasons ?? []);
      } else {
        setShrinkReasons(null);
        setCollectError(requestError);
      }
    } finally {
      setCollecting(false);
    }
  };

  const handleToggle = (record: RankRecord): void => {
    if (viewPlatformId === '') return;
    const key = rankSelectionKey(viewPlatformId, record.platformBookId);
    setSelected((previous) => {
      if (previous[key]) {
        const next = { ...previous };
        delete next[key];
        return next;
      }
      return {
        ...previous,
        [key]: {
          platformId: viewPlatformId,
          platformBookId: record.platformBookId,
          title: record.platformTitle ?? record.platformBookId,
          slug: `${viewPlatformId}-${record.platformBookId}`,
        },
      };
    });
  };

  const handleSlugChange = (key: string, value: string): void => {
    setSelected((previous) => {
      const item = previous[key];
      if (!item) return previous;
      return { ...previous, [key]: { ...item, slug: value } };
    });
  };

  const handleGenerate = async (): Promise<void> => {
    const items = Object.values(selected).map((item) => ({
      platformId: item.platformId,
      platformBookId: item.platformBookId,
      slug: item.slug,
    }));
    if (items.length === 0) return;
    setGenerating(true);
    setGenerateError(null);
    setGenerateResults(null);
    try {
      const data = await createBookDraftsFromRank(items);
      setGenerateResults(data.results);
      setSelected({});
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setGenerateError(requestError);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <>
      <div className="card">
        <div className="form-grid">
          <label className="field">
            <span className="label-text">榜单</span>
            <select value={activeBoardId} onChange={(event) => handleBoardChange(event.target.value)} disabled={loading && !view}>
              {boards.length === 0 ? <option value="">尚无榜单</option> : null}
              {boards.map((board) => (
                <option key={board.id} value={board.id}>
                  {board.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label-text">期号</span>
            <select value={activePeriod} onChange={(event) => handlePeriodChange(event.target.value)} disabled={periods.length === 0}>
              {periods.length === 0 ? <option value="">尚无快照</option> : null}
              {periods.map((period) => (
                <option key={period} value={period}>
                  {period}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label-text">搜索书名 / 作者 / 平台书号</span>
            <input
              type="search"
              value={qInput}
              onChange={(event) => setQInput(event.target.value)}
              placeholder="输入关键词"
            />
          </label>
        </div>
        <div className="row">
          <button type="button" className="button" onClick={handleSearch} disabled={loading}>
            查询
          </button>
          <button type="button" className="button" onClick={() => setReloadToken((value) => value + 1)} disabled={loading}>
            {loading ? '加载中…' : '刷新'}
          </button>
        </div>
      </div>

      <SourceStatusCard platforms={view?.platforms ?? []} onSynced={() => setReloadToken((value) => value + 1)} />

      <CollectPanel
        boardName={activeBoard?.name ?? ''}
        activeBoardId={activeBoardId}
        period={collectPeriod}
        onPeriodChange={setCollectPeriod}
        collecting={collecting}
        message={collectMessage}
        error={collectError}
        shrinkReasons={shrinkReasons}
        onCollect={() => {
          void runCollect(false);
        }}
        onConfirmShrink={() => {
          void runCollect(true);
        }}
        onCancelShrink={() => setShrinkReasons(null)}
      />

      <BookDraftsPanel
        selected={selected}
        generating={generating}
        error={generateError}
        results={generateResults}
        onSlugChange={handleSlugChange}
        onGenerate={() => {
          void handleGenerate();
        }}
        onClear={() => setSelected({})}
      />

      {error ? <ErrorNotice title="读取榜单失败" error={error} /> : null}
      {!view && loading ? <p className="hint-box">正在读取榜单…</p> : null}
      {view && view.records.length === 0 ? (
        <p className="hint-box">
          {view.periods.length === 0
            ? '尚无榜单快照；可在上方选择已结束月份采集。'
            : filters.q
              ? '该期没有匹配的记录。'
              : '该期快照没有记录。'}
        </p>
      ) : null}
      {view && view.records.length > 0 ? (
        <RankRecordsTable
          records={view.records}
          books={view.books}
          platformId={viewPlatformId}
          selected={selected}
          onToggle={handleToggle}
        />
      ) : null}
    </>
  );
};
