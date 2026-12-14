import { errorSummary } from '../api.ts';

type ErrorNoticeProps = {
  title?: string;
  error: unknown;
};

export const ErrorNotice = ({ title = '请求失败', error }: ErrorNoticeProps) => {
  const summary = errorSummary(error);
  return (
    <div className="notice notice-error" role="alert">
      <p className="notice-title">
        {title}（{summary.code}：{summary.message}）
      </p>
      {summary.hint ? <p>可执行提示：{summary.hint}</p> : null}
      {summary.details.length > 0 ? (
        <ul>
          {summary.details.map((detail, index) => (
            <li key={`${index}-${detail}`}>{detail}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};
