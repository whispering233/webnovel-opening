import { useState } from 'react';
import { HistoryView } from '../components/ranks/HistoryView.tsx';
import { SnapshotView } from '../components/ranks/SnapshotView.tsx';

type RankTab = 'snapshot' | 'history';

export const RanksPage = () => {
  const [tab, setTab] = useState<RankTab>('snapshot');
  return (
    <section>
      <header className="page-head">
        <h1 className="page-title">榜单</h1>
        <p className="page-lede">查看起点月票榜快照与跨期名次，按已结束月份采集单期 top100，并可将未绑定记录生成书目草稿。</p>
      </header>
      <div className="tab-bar" role="tablist" aria-label="榜单视图">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'snapshot'}
          className={`button ${tab === 'snapshot' ? 'button-active' : ''}`}
          onClick={() => setTab('snapshot')}
        >
          按期快照
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          className={`button ${tab === 'history' ? 'button-active' : ''}`}
          onClick={() => setTab('history')}
        >
          按书历史
        </button>
      </div>
      {tab === 'snapshot' ? <SnapshotView /> : <HistoryView />}
    </section>
  );
};
