import { Alert } from 'antd';
import { ApiError, errorSummary } from '../api.ts';

type ErrorNoticeProps = {
  title?: string;
  error: unknown;
};

const adviceFor = (code: string, retryAfterSeconds: number | undefined, fallbackHint: string | null): string | null => {
  if (code === '1001') return '请检查输入内容后重试。';
  if (code === '1002') return '目标内容不存在，请返回列表刷新后重试。';
  if (code === '1003') return '先上传原文或获取正文，并完成切章后再试。';
  if (code === '1004') return '请根据失败原因修改后重试。';
  if (code === '1006') return '内容可能已被更新，请刷新后重试。';
  if (code === '1007') return '外部数据源暂不可用，请稍后重试。';
  if (code === '1008') {
    return retryAfterSeconds ? `请求过于频繁，请在 ${retryAfterSeconds} 秒后重试。` : '请求过于频繁，请稍后重试。';
  }
  if (!fallbackHint) return null;
  return /pnpm|data\/|\.json|\/api\/|\\\\/.test(fallbackHint) ? null : fallbackHint;
};

const failureReasons = (error: unknown): string[] => {
  if (!(error instanceof ApiError)) return [];
  const reasons: string[] = [];
  if (error.data?.reason) reasons.push(error.data.reason);
  if (error.data?.message) reasons.push(error.data.message);
  if (error.data?.reasons) reasons.push(...error.data.reasons);
  for (const issue of error.data?.issues ?? []) {
    if (issue.message) reasons.push(issue.message);
  }
  return [...new Set(reasons.filter((reason) => reason.trim() !== '' && reason !== error.message))];
};

export const ErrorNotice = ({ title = '请求失败', error }: ErrorNoticeProps) => {
  const summary = errorSummary(error);
  const codeLabel = summary.code === 'client' ? '输入有误' : summary.code;
  const retryAfterSeconds = error instanceof ApiError ? error.data?.retryAfterSeconds : undefined;
  const advice = adviceFor(summary.code, retryAfterSeconds, summary.hint);
  const reasons = failureReasons(error);
  const description =
    advice || reasons.length > 0 ? (
      <div className="stack-tight">
        {advice ? <p className="notice-line">建议：{advice}</p> : null}
        {reasons.length === 1 ? <p className="notice-line">失败原因：{reasons[0]}</p> : null}
        {reasons.length > 1 ? (
          <>
            <p className="notice-line">失败原因：</p>
            <ul className="list-clean">
              {reasons.map((reason, index) => (
                <li key={`${index}-${reason}`}>{reason}</li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    ) : undefined;

  return (
    <Alert
      className="error-notice"
      type="error"
      showIcon
      title={`${title}（${codeLabel}：${summary.message}）`}
      description={description}
    />
  );
};
