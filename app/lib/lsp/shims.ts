// A few of Volar's dependencies read `process` at load; a worker has none.
const g = globalThis as any
g.process ??= { env: {}, cwd: () => '/', platform: 'browser', versions: {} }
