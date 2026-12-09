# Contributing

Thanks for helping. This template is kept small on purpose: it gets bug fixes, security fixes and
dependency updates, while new features land in [Cameron](https://github.com/agentailor/cameron).
If you want to propose a feature, open an issue first so we can talk about where it fits.

## Getting started

1. Fork the repository and set it up with the [Quick start](README.md#quick-start)
2. Create a branch: `git checkout -b fix/short-description`
3. Make your change
4. Run the same checks as CI:

   ```bash
   pnpm prisma:generate
   npx tsc --noEmit
   pnpm lint
   pnpm format:check
   ```

5. Open a pull request against `main`

## Guidelines

- Keep the existing foundations (the LangGraph `StateGraph` in `builder.ts`, Prisma, the API
  shape). A change that replaces one is a better fit for Cameron
- TypeScript strict mode, Prettier formatting
- A `schema.prisma` change needs its migration committed in `prisma/migrations/`
- Test MCP changes against a real stdio server and, when it touches OAuth, an HTTP one
- Update the docs (`docs/`, [AGENTS.md](AGENTS.md)) when behavior changes
