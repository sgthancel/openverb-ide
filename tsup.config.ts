import { defineConfig } from 'tsup'

export default defineConfig({
  entry: {
    index:    'src/index.ts',
    library:  'src/library.ts',
    executor: 'src/executor.ts',
    policy:   'src/policy.ts',
    prompt:   'src/prompt.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  splitting: false,
  external: ['openverb'],
})
