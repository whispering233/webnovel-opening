import tseslint from 'typescript-eslint';

export default [
  {
    ignores: [
      '**/dist/**',
      '**/.astro/**',
      '**/node_modules/**',
      'data/**',
      'pnpm-lock.yaml',
    ],
  },
  ...tseslint.configs.recommended,
];
