import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import remarkReferences from './src/lib/remark-references/index.ts';

const site = 'https://whispering233.github.io';
const base = '/webnovel-opening/';

export default defineConfig({
  site,
  base,
  output: 'static',
  build: { format: 'directory' },
  markdown: {
    remarkPlugins: [[remarkReferences, { base }]],
    remarkRehype: { footnoteLabel: '脚注', footnoteBackLabel: '返回正文' },
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
