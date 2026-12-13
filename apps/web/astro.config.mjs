import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import remarkReferences from './src/lib/remark-references/index.ts';

export default defineConfig({
  output: 'static',
  build: { format: 'directory' },
  markdown: {
    remarkPlugins: [remarkReferences],
    remarkRehype: { footnoteLabel: '脚注', footnoteBackLabel: '返回正文' },
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
