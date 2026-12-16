import { useState } from 'react';
import { Tabs } from 'antd';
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
      <Tabs
        activeKey={tab}
        onChange={(key) => setTab(key as RankTab)}
        items={[
          { key: 'snapshot', label: '按期快照' },
          { key: 'history', label: '按书历史' },
        ]}
      />
      {tab === 'snapshot' ? <SnapshotView /> : <HistoryView />}
    </section>
  );
};
