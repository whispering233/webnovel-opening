import { useCallback, useEffect, useState } from 'react';
import type { CheckData, CheckSection } from '../api.ts';
import { getCheck } from '../api.ts';
import { ErrorNotice } from '../components/ErrorNotice.tsx';
import { BooleanBadge } from '../components/StatusBadge.tsx';

const SECTION_LABELS: Array<{ key: keyof CheckData; label: string; note: string }> = [
  { key: 'schema', label: 'schema', note: '文件结构、字段类型与未知键' },
  { key: 'references', label: '引用完整性', note: 'book / dimension / paradigm / motif 引用' },
  { key: 'quotes', label: '引文上限', note: '单条 ≤100 字、单本累计 ≤3000 字且 ≤正文 3%' },
  { key: 'fingerprints', label: '指纹完备', note: '章号、sha256、字数与累计字数核对' },
  { key: 'coordinates', label: '坐标复核', note: '文件偏移与累计坐标（本机语料）' },
  { key: 'sampleStatus', label: '样本 / 获取状态', note: '本地 meta 与 30 章 OR ≥100000 字判据' },
  { key: 'corpus', label: '语料缺失', note: '事实源存在但本机缺切章产物' },
];

const SectionCard = ({ section, label, note }: { section: CheckSection; label: string; note: string }) => (
  <div className="card">
    <div className="row-between">
      <h2 className="card-title">{label}</h2>
      <BooleanBadge ok={section.ok} />
    </div>
    <p className="small muted">{note}</p>
    {section.items.length === 0 ? (
      <p className="hint-box">本项未发现问题。</p>
    ) : (
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>级别</th>
              <th>位置</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {section.items.map((item, index) => (
              <tr key={`${index}-${item.path}-${item.message}`}>
                <td>
                  <span className={`badge ${item.severity === 'error' ? 'badge-fail' : 'badge-warn'}`}>{item.severity}</span>
                </td>
                <td className="cell-wrap mono">{item.path}</td>
                <td className="cell-wide">{item.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
);

export const CheckPage = () => {
  const [data, setData] = useState<CheckData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getCheck()
      .then((result) => setData(result))
      .catch((requestError: unknown) => {
        setData(null);
        setError(requestError);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <section>
      <header className="page-head">
        <h1 className="page-title">数据体检</h1>
        <p className="page-lede">等价于本地 <code>pnpm data:check --strict</code>。需要本机语料的检查只在 strict 档执行；缺语料会给出可执行提示。</p>
      </header>
      <div className="row">
        <button type="button" className="button" onClick={load} disabled={loading}>
          {loading ? '检查中…' : '重新检查'}
        </button>
      </div>
      {error ? <ErrorNotice title="体检失败" error={error} /> : null}
      {data
        ? SECTION_LABELS.map((item) => (
            <SectionCard key={item.key} section={data[item.key]} label={item.label} note={item.note} />
          ))
        : null}
    </section>
  );
};
