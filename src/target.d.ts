// Set by the build (vite.config.ts and vitest.config.ts): which of the two deployments this code is being built for.
// 'studio' is the dev account where courses are made; 'school' is the prod account where students learn. The compiler replaces
// it with a literal, so code behind `__TARGET__ === 'studio'` is removed from the school build rather than hidden.
declare const __TARGET__: 'studio' | 'school';
