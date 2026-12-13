import { resolve } from 'node:path';
import { checkLibrary, formatReport } from '../../packages/schema/src/check.ts';

const args = process.argv.slice(2);
const mode = args.includes('--ci') ? 'ci' : 'strict';
const rootFlag = args.indexOf('--root');
const rootArg = rootFlag >= 0 ? args[rootFlag + 1] : undefined;
const root = resolve(rootArg ?? 'data/library');

const report = checkLibrary(root, mode);
process.stdout.write(`${formatReport(report)}\n`);
process.exit(report.ok ? 0 : 1);
