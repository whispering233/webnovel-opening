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
  matchesRankKeyword,
  previousMonthValue,
  rankSelectionKey,
  type RankSelectionMap,
} from './rank-display.ts';

type RankFilters = { boardId: string | null; period: string | null };

export const SnapshotView = () => {
  const [filters, setFilters] = useState<RankFilters>({ boardId: null, period: null });
  const [qInput, setQInput] = useState('');
  const [view, setView] = useState<RanksData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadToken, setReloadToken] = useState(0);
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
      board: filters.boardId ?? undefined,
      period: filters.period ?? undefined,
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
  }, [filters.boardId, filters.period, reloadToken]);

  useEffect(() => {
    setSelected({});
  }, [view?.boardId, view?.periodKey]);

  const boards = view?.boards ?? [];
  const activeBoardId = filters.boardId ?? view?.boardId ?? '';
  const activePeriod = filters.period ?? view?.periodKey ?? (view ? previousMonthValue() : '');
  const periods = view?.periods ?? [];
  const hasSnapshot = activePeriod !== '' && periods.includes(activePeriod);
  const viewPlatformId = view ? (view.boards.find((board) => board.id === view.boardId)?.platformId ?? '') : '';
  const filteredRecords = view && hasSnapshot ? view.records.filter((record) => matchesRankKeyword(record, qInput)) : [];

  const clearCollectNotice = (): void => {
    setCollectMessage(null);
    setCollectError(null);
    setShrinkReasons(null);
  };

  const handleBoardChange = (value: string): void => {
    clearCollectNotice();
    setFilters({ boardId: value, period: null });
  };

  const handlePeriodChange = (value: string): void => {
    if (value === '') return;
    clearCollectNotice();
    setFilters((previous) => ({ ...previous, period: value }));
  };

  const runCollect = async (confirmShrink: boolean): Promise<void> => {
    if (activeBoardId === '' || activePeriod === '') return;
    setCollecting(true);
    setCollectError(null);
    setCollectMessage(null);
    if (!confirmShrink) setShrinkReasons(null);
    try {
      const result = await collectRank({
        boardId: activeBoardId,
        period: activePeriod,
        ...(confirmShrink ? { confirmShrink: true } : {}),
      });
      setShrinkReasons(null);
      setCollectMessage(
        result.status === 'written'
          ? `已写入 ${result.periodKey} 快照（${result.recordCount} 条）。`
          : `与既有快照一致（${result.periodKey}，${result.recordCount} 条），未写盘。`,
      );
      setFilters({ boardId: activeBoardId, period: result.periodKey });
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
    <div className="ranks-layout">
      <aside className="ranks-side">
        <CollectPanel
          boards={boards}
          boardId={activeBoardId}
          onBoardChange={handleBoardChange}
          period={activePeriod}
          periodMax={previousMonthValue()}
          existingPeriods={periods}
          onPeriodChange={handlePeriodChange}
          q={qInput}
          onQChange={setQInput}
          hasSnapshot={hasSnapshot}
          loading={loading}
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
        <SourceStatusCard platforms={view?.platforms ?? []} onSynced={() => setReloadToken((value) => value + 1)} />
      </aside>

      <section className="ranks-main">
        {loading ? <p className="hint-box">正在读取榜单…</p> : null}
        {!loading && error ? (
          <div className="card">
            <ErrorNotice title="读取榜单失败" error={error} />
            <div className="row">
              <button
                type="button"
                className="button"
                onClick={() => setReloadToken((value) => value + 1)}
              >
                重试
              </button>
            </div>
          </div>
        ) : null}
        {!loading && !error && view && !hasSnapshot ? (
          <div className="card">
            <h2 className="card-title">{activePeriod !== '' ? `${activePeriod} 尚无快照` : '尚无快照'}</h2>
            <p className="page-lede">当前榜单在该期没有已采集快照；采集约 40–55 秒。</p>
            <div className="row">
              <button
                type="button"
                className="button button-primary"
                onClick={() => {
                  void runCollect(false);
                }}
                disabled={collecting || activeBoardId === '' || activePeriod === ''}
              >
                {collecting ? '采集中，约 40–55 秒…' : '采集该期 top100'}
              </button>
            </div>
          </div>
        ) : null}
        {!loading && !error && view && hasSnapshot && filteredRecords.length === 0 ? (
          <p className="hint-box">{qInput.trim() !== '' ? '该期没有匹配的记录。' : '该期快照没有记录。'}</p>
        ) : null}
        {!loading && !error && view && hasSnapshot && filteredRecords.length > 0 ? (
          <RankRecordsTable
            periodKey={view.periodKey ?? activePeriod}
            totalCount={view.records.length}
            records={filteredRecords}
            books={view.books}
            platformId={viewPlatformId}
            selected={selected}
            onToggle={handleToggle}
          />
        ) : null}
      </section>
    </div>
  );
};
