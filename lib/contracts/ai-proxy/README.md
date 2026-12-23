# AI proxy contract

The one contract shared by the Worker (`/worker`), the benchmark harness (`/harness`) and the app (AI-1, FR-1).
Pure TypeScript and Zod only: **relative imports, no `@/` alias, no React Native, Node or Workers APIs**, so all
three projects can compile it. Unknown values are `null`, never 0.
