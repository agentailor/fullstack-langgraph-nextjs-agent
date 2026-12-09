# LangGraph.js AI Agent Template

A Next.js template for building AI agents with LangGraph.js: tools from MCP servers, human approval
before a tool runs, and conversations that persist. Small and readable on purpose. It gets fixes and
dependency updates; new features land in [Cameron](#going-further-cameron).

![Demo](docs/images/hero-demo.gif)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/)
[![LangGraph](https://img.shields.io/badge/LangGraph.js-1.x-green?logo=langchain)](https://langchain-ai.github.io/langgraphjs/)

## What you get

- **MCP tools**: add stdio or HTTP servers from the UI, with OAuth for servers that need it
- **Tool approval**: the agent pauses before a tool runs; you allow or deny
- **Persistent threads**: full history in Postgres through LangGraph's checkpointer
- **File uploads**: images, PDFs and text, checked and stored in S3-compatible storage
- **Streaming**: Server-Sent Events, OpenAI, Google and Anthropic models
- **Tracing**: optional Langfuse observability

More in [docs/USAGE.md](docs/USAGE.md).

## Quick start

Needs Node.js 20.9+, pnpm, Docker, and an OpenAI, Google or Anthropic API key.

```bash
git clone https://github.com/agentailor/fullstack-langgraph-nextjs-agent.git
cd fullstack-langgraph-nextjs-agent
pnpm install
cp .env.example .env          # then set at least one of OPENAI_API_KEY, GOOGLE_API_KEY, ANTHROPIC_API_KEY
docker compose up -d          # Postgres + S3-compatible storage (VersityGW)
pnpm prisma:generate
pnpm prisma:deploy            # apply the database migrations
pnpm dev                      # http://localhost:3000
```

> [!WARNING]
> **There is no authentication.** Every route, including MCP server management (which can start
> local processes) and uploaded files, is open to anyone who can reach the app. `pnpm dev` binds to
> `127.0.0.1` for that reason. Add sign-in before you expose it; Cameron shows
> [one way](https://github.com/agentailor/cameron/blob/main/docs/SIGN_IN.md).

> [!NOTE]
> Updating an existing install? Use `pnpm prisma:deploy`, not `pnpm prisma:migrate`. Prisma's
> `migrate dev` sees the checkpointer's tables as drift and offers a reset that **deletes every
> conversation**.

## Going further: Cameron

[**Cameron**](https://github.com/agentailor/cameron) is a personal finance agent that started from this
template and was built in public, one release per article. It's where this scaffold goes once it
becomes a real, self-hosted agent, and every piece is documented:

- [**Owner sign-in**](https://github.com/agentailor/cameron/blob/main/docs/SIGN_IN.md) with OpenID Connect, sessions, and [request hardening](https://github.com/agentailor/cameron/blob/main/docs/REQUEST_HARDENING.md) (same-origin checks, CSP)
- [**Tool approval, done fully**](https://github.com/agentailor/cameron/blob/main/docs/ARCHITECTURE.md#-tool-approval-process): one decision per call, an allowlist of tools that never ask, deny with a reason
- [**Progressive MCP disclosure**](https://github.com/agentailor/cameron/blob/main/docs/MCP_DISCLOSURE.md): many servers without flooding the prompt; tools load on demand
- [**MCP elicitation**](https://github.com/agentailor/cameron/blob/main/docs/MCP_ELICITATION.md): servers ask the user a question mid-call
- [**MCP OAuth, hardened**](https://github.com/agentailor/cameron/blob/main/docs/OAUTH.md): secrets encrypted at rest, pre-registered clients
- [**Scheduled tasks**](https://github.com/agentailor/cameron/blob/main/docs/TASKS.md) that run while you're away, with [per-task grants](https://github.com/agentailor/cameron/blob/main/docs/GRANTS.md)
- [**Memory**](https://github.com/agentailor/cameron/blob/main/docs/MEMORY.md) across conversations
- [**Email**](https://github.com/agentailor/cameron/blob/main/docs/CHANNELS.md): talk to the agent and get alerts by email
- [**Tests and evals**](https://github.com/agentailor/cameron/blob/main/docs/TESTING.md): unit tests for tools, evals against the real agent
- [**OpenTelemetry tracing**](https://github.com/agentailor/cameron/blob/main/docs/OBSERVABILITY.md): vendor-neutral (Phoenix, Langfuse, Jaeger)
- [**Production stack and backups**](https://github.com/agentailor/cameron/blob/main/docs/DEPLOYING.md)

## Docs

- [Usage](docs/USAGE.md): features, screenshots, adding MCP servers, tool approval
- [Architecture](docs/ARCHITECTURE.md): components, data flow, project structure
- [MCP OAuth](docs/OAUTH.md) · [Observability](docs/OBSERVABILITY.md) · [API (OpenAPI at `/api-docs`)](docs/API.md)
- [AGENTS.md](AGENTS.md): guidance for coding agents, commands, conventions
- [Contributing](CONTRIBUTING.md)

## Need help taking this to production?

I help teams design and optimize LangGraph-based agents (RAG, memory, latency, architecture).
[DM me on LinkedIn](https://www.linkedin.com/in/ali-ibrahim-junior/).

## License

MIT, see [LICENSE](LICENSE).
