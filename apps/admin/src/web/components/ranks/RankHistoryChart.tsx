import type { RankRecordView } from '../../api.ts';
import { buildRankChartSeries, type RankChartPoint } from './rank-history-chart.ts';

type RankHistoryChartProps = {
  periods: string[];
  records: RankRecordView[];
  snapshotDateMode?: boolean;
};

const WIDTH = 1000;
const HEIGHT = 220;
const PAD_LEFT = 44;
const PAD_RIGHT = 16;
const PAD_TOP = 16;
const PAD_BOTTOM = 32;

const tickIndexesOf = (count: number): number[] => {
  if (count <= 3) return Array.from({ length: count }, (_, index) => index);
  return [...new Set([0, Math.floor((count - 1) / 2), count - 1])];
};

export const RankHistoryChart = ({ periods, records, snapshotDateMode = false }: RankHistoryChartProps) => {
  const series = buildRankChartSeries(periods, records);
  if (series.points.length === 0) {
    return (
      <div className="rank-history-chart">
        <p className="page-lede">
          该榜暂无数值名次记录
          {series.nullRankCount > 0 ? `（${series.nullRankCount} 条无具体名次记录见数据明细）` : ''}。
        </p>
      </div>
    );
  }

  const innerWidth = WIDTH - PAD_LEFT - PAD_RIGHT;
  const innerHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const ranks = series.points.map((point) => point.rank);
  const topRank = Math.min(...ranks);
  const bottomRank = Math.max(...ranks);
  const rankSpan = bottomRank - topRank;
  const lastIndex = series.periods.length - 1;
  const indexByPeriod = new Map(series.periods.map((period, index) => [period, index]));

  const xAtIndex = (index: number): number =>
    series.periods.length <= 1 ? PAD_LEFT + innerWidth / 2 : PAD_LEFT + (index / lastIndex) * innerWidth;
  const xAt = (periodKey: string): number => xAtIndex(indexByPeriod.get(periodKey) ?? 0);
  const yAt = (rank: number): number =>
    rankSpan === 0 ? PAD_TOP + innerHeight / 2 : PAD_TOP + ((rank - topRank) / rankSpan) * innerHeight;
  const pathFor = (segment: RankChartPoint[]): string =>
    segment
      .map((point, index) => `${index === 0 ? 'M' : 'L'}${xAt(point.periodKey).toFixed(1)},${yAt(point.rank).toFixed(1)}`)
      .join(' ');
  const tickIndexes = tickIndexesOf(series.periods.length);
  const description = `名次折线图：${series.periods.length} 个期号，${series.points.length} 个名次点`;

  return (
    <div className="rank-history-chart">
      <svg className="rank-history-chart-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={description}>
        <line className="rank-history-chart-axis" x1={PAD_LEFT} y1={PAD_TOP} x2={PAD_LEFT} y2={PAD_TOP + innerHeight} />
        <line
          className="rank-history-chart-axis"
          x1={PAD_LEFT}
          y1={PAD_TOP + innerHeight}
          x2={PAD_LEFT + innerWidth}
          y2={PAD_TOP + innerHeight}
        />
        {rankSpan === 0 ? (
          <text className="rank-history-chart-tick" x={PAD_LEFT - 8} y={yAt(topRank) + 4} textAnchor="end">
            {topRank}
          </text>
        ) : (
          <>
            <text className="rank-history-chart-tick" x={PAD_LEFT - 8} y={PAD_TOP + 4} textAnchor="end">
              {topRank}
            </text>
            <text className="rank-history-chart-tick" x={PAD_LEFT - 8} y={PAD_TOP + innerHeight + 4} textAnchor="end">
              {bottomRank}
            </text>
          </>
        )}
        {series.segments
          .filter((segment) => segment.length > 1)
          .map((segment, index) => (
            <path key={`segment-${index}`} className="rank-history-chart-line" d={pathFor(segment)} />
          ))}
        {series.points.map((point) => (
          <circle
            key={point.periodKey}
            className="rank-history-chart-dot"
            cx={xAt(point.periodKey)}
            cy={yAt(point.rank)}
            r="3"
          >
            <title>{`${point.periodKey} · 第 ${point.rank} 名`}</title>
          </circle>
        ))}
        {tickIndexes.map((index) => (
          <text
            key={`tick-${index}`}
            className="rank-history-chart-tick"
            x={xAtIndex(index)}
            y={HEIGHT - 8}
            textAnchor={index === 0 && lastIndex > 0 ? 'start' : index === lastIndex && lastIndex > 0 ? 'end' : 'middle'}
          >
            {series.periods[index]}
          </text>
        ))}
      </svg>
      <p className="small muted rank-history-chart-note">
        纵轴为名次，越靠上名次越好
        {snapshotDateMode ? '；无固定周期，按采集日期排列' : ''}
        {series.nullRankCount > 0 ? `；另有 ${series.nullRankCount} 条无具体名次记录未绘制，见数据明细` : ''}。
      </p>
    </div>
  );
};
