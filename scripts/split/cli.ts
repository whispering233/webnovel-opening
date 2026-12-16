export const USAGE = `用法：pnpm data:split --book <bookId> [选项]

  --book <bookId>      书目 id（必填），同时决定 --raw / --out / --book-file 的默认值
  --raw <path>         清洗后 UTF-8 工作底稿，默认 data/raw-novel/{book}.txt
  --out <dir>          切章产物目录，默认 data/preprocess-novel/{book}
  --book-file <path>   书目文件，默认 data/library/books/{book}.json
  --help               打印本说明

判据未通过时不写样本、不回写事实源，_report.json 照常落盘；不提供 --force。
`;

const VALUE_FLAGS = ['--book', '--raw', '--out', '--book-file'];
const BOOLEAN_FLAGS = ['--help'];

export type CliArgs = {
  help: boolean;
  book: string | null;
  raw: string | null;
  out: string | null;
  bookFile: string | null;
};

export const parseArgs = (argv: string[]): CliArgs => {
  const unknown = argv.filter(
    (token) => token.startsWith('--') && !VALUE_FLAGS.includes(token) && !BOOLEAN_FLAGS.includes(token),
  );
  if (unknown.length > 0) {
    throw new Error(`未知参数：${unknown.join('、')}\n${USAGE}`);
  }

  const get = (flag: string): string | null => {
    const index = argv.indexOf(flag);
    if (index < 0) return null;
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`${flag} 缺少取值\n${USAGE}`);
    }
    return value;
  };

  return {
    help: argv.includes('--help'),
    book: get('--book'),
    raw: get('--raw'),
    out: get('--out'),
    bookFile: get('--book-file'),
  };
};
