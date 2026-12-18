// Entrypoint shim: the graded runtime executes main.ts, and the whole
// validator lives in main.mjs as plain Node ESM. Keeping the logic in
// a .mjs module lets it run unchanged under both `node main.ts` here
// and the harness's pinned Node 22.
import './main.mjs';
