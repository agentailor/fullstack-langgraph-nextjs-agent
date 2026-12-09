# AGENTS.md

This file provides guidance to coding agents (Claude Code, Cursor, Codex, and any other tool that reads
`AGENTS.md`) when working with code in this repository. It is the single source of truth — [CLAUDE.md](CLAUDE.md)
is a pointer to this file, not a second copy.

## Essential Development Commands

```bash
# Setup (requires Postgres and the object store running)
docker compose up -d          # Start Postgres (5434) and VersityGW (S3 API on 9000)
pnpm install
pnpm prisma:generate
pnpm prisma:deploy

# Development
pnpm dev                      # Next.js with Turbopack, bound to 127.0.0.1
pnpm build                    # Production build
pnpm lint                     # ESLint
pnpm format                   # Prettier formatting
pnpm format:check             # Check formatting

# Database
pnpm prisma:generate          # After schema changes
pnpm prisma:deploy            # Apply pending migrations
pnpm prisma:migrate           # Create a migration after editing schema.prisma (migrate dev)
pnpm prisma:studio            # Database UI

# File Storage
# S3 API (VersityGW, no console): http://localhost:9000
```

## Architecture Overview

This is a Next.js 16 fullstack AI agent chat application using LangGraph.js with Model Context Protocol (MCP) server integration.

### Core Agent System

- **Agent Builder**: `src/lib/agent/builder.ts` - Creates StateGraph with agent→tool_approval→tools flow
- **MCP Integration**: `src/lib/agent/mcp.ts` - Dynamically loads tools from MCP servers stored in Postgres
- **Persistent Memory**: Uses LangGraph's Postgres checkpointer for conversation history
- **Tool Approval**: Human-in-the-loop pattern with interrupts for tool execution approval

### Data Flow

1. User message → `/api/agent/stream` SSE endpoint → `streamResponse()` in `agentService.ts`
2. Agent processes with tools from enabled MCP servers → streams incremental responses
3. Frontend uses `useChatThread()` hook with React Query for optimistic UI and streaming
4. Thread persistence via Prisma → Postgres (threads + MCP server configs)
5. File uploads → `/api/agent/upload` → the object store (VersityGW, S3-compatible) → returns file URLs

### Key Components Structure

- **Context Providers**: `ThreadContext` (active thread), `UISettingsContext` (UI state + model settings persisted to `localStorage` under `agent_model_settings`)
- **Custom Hooks**: `useChatThread`, `useMCPTools`, `useThreads` for data domains
- **Message Components**: Separate components for AI/Human/Tool/Error message types
- **Agent Services**: `src/services/agentService.ts` handles streaming, `src/services/chatService.ts` manages UI state

### Database Schema

- `Thread` model: Minimal metadata (actual history in LangGraph checkpoints)
- `MCPServer` model: Supports stdio/http types with conditional fields (command/args/env for stdio, url/headers for http)
- Uses JSON fields for flexible MCP server configuration

### MCP Server Management

- Add servers via `MCPServerForm` → stored in database → loaded dynamically into agent
- Built on `@langchain/mcp-adapters` 2.x / MCP SDK v2 (`@modelcontextprotocol/client`; the v1
  `@modelcontextprotocol/sdk` is gone). `openMCPTools()` in `src/lib/agent/mcp.ts` returns the
  tools and a `close()` the caller must await after the run (stdio processes otherwise keep
  running); `agentService.ts` does it when the stream ends
- Tool names are `<server>_<tool>` (the adapter's default prefix)
- Elicitation is off (`elicitation: false` per server): v2 would pause the run with an interrupt
  the approval UI doesn't handle
- Server configs support environment variables and command arguments
- HTTP servers may require OAuth authentication - see [docs/OAUTH.md](docs/OAUTH.md)

### Tool Approval Workflow

- Agent pauses at tool calls, emits ONE interrupt listing every tool call of the model's step
  (`toolCalls`). The ToolNode runs every call of the step, so pausing on only one of them would
  let the others run unreviewed
- Frontend shows one Allow/Deny for the step, sends `allowTool=allow/deny` parameter
- Resume actions (`approveToolCall` in `builder.ts`): `continue` runs the step; `deny` runs none
  and answers each call with a "denied" `ToolMessage` (every call needs a result, or the next
  model call fails); `feedback` is deny with your own message; `update` edits a single call's args
- Uses `Command.resume()` pattern instead of new message input

### Threads and streaming

- **A thread row is created by the first message, never by opening a screen.** `/` is the
  new-chat screen: it generates the id client-side and `ensureThread()` (called by the stream
  route) creates the row, titled from that message. "New" in the sidebar navigates to `/`
- **A closed tab doesn't stop the run.** The stream route writes through `createSseSink`
  (`src/app/api/agent/stream/sse-sink.ts`): after a disconnect writes are dropped and the run
  drains to the end, so it is saved to the checkpoint
- **The MCP servers API never returns credentials**: responses go through `toPublicServer()`
  (`src/lib/mcp/public-server.ts`), an allowlist. A new column stays server-side until listed there
- **There is no authentication** on any route. `pnpm dev` binds to `127.0.0.1`

## Project-Specific Patterns

### Agent Configuration

- `ensureAgent()` ensures Postgres checkpointer is initialized before agent creation, and returns
  `{ agent, close }`: await `close()` once the run is over (it closes the MCP connections)
- MCP servers queried from database on each agent creation for dynamic tool loading
- Supports OpenAI/Google/Anthropic models via `AgentConfigOptions`

### API Route Patterns

- Stream endpoints use `dynamic = "force-dynamic"` and `runtime = "nodejs"`
- Query params for streaming: `content`, `threadId`, `model`, `provider`, `allowTool`, `approveAllTools`
- MCP server CRUD follows REST patterns in `/api/mcp-servers/route.ts`
- File upload endpoint: `/api/agent/upload` accepts multipart/form-data, returns file metadata

### Streaming Architecture

- SSE with React Query: `useChatThread` manages optimistic UI + streaming updates
- Message accumulation: Frontend concatenates text chunks by message ID
- Tool approval flow uses Command objects with `resume` action

## File Upload & Storage

### Object store (VersityGW, development)

- **VersityGW** (posix backend: S3 over a plain directory) runs in Docker alongside Postgres,
  pinned by tag and digest. It replaced MinIO, whose open-source project was archived. The app
  only speaks S3.
- **Bucket**: `uploads`, created on startup by a one-shot `rclone` container, and **private**.
- **Browsers never talk to the object store.** They load `/api/files/{key}`
  (`src/app/api/files/[key]/route.ts`), which serves only keys the upload route mints
  (`<uuid>.<ext>`, `isServableFileKey` in `src/lib/storage/file-url.ts`). `HumanMessage` builds the
  URL from the stored key, so threads saved with direct bucket links still display.
- **Every upload's bytes are checked against its claimed type** (`verifyFileType` in
  `src/lib/storage/file-type.ts`): PNG, JPEG and PDF by signature, Markdown and plain text as valid
  UTF-8 with no NUL byte. A mismatch is refused (400). The verified type is what is stored and
  served, and it picks the key's extension.
- **S3 API**: http://localhost:9000 (loopback only, dev credentials `minioadmin`). No web console.

### Supported File Types

- **Images**: PNG, JPEG (max 5MB)
- **Documents**: PDF (max 10MB)
- **Text**: Markdown, Plain text (max 2MB)

### Production Migration

To switch to AWS S3, Cloudflare R2, or other S3-compatible storage:

1. Update `.env` variables:

   ```bash
   S3_ENDPOINT=  # Empty for AWS S3, or your provider's endpoint
   S3_ACCESS_KEY_ID=your_production_key
   S3_SECRET_ACCESS_KEY=your_production_secret
   S3_FORCE_PATH_STYLE=false  # false for AWS S3/R2
   ```

2. No code changes required - AWS SDK handles the rest!

### File Upload Flow

1. User selects files in `MessageInput` component
2. Files uploaded to the object store via `/api/agent/upload` endpoint
3. File metadata (URL, key, name, type, size) stored in message options
4. Files can be passed to agent for multimodal processing

### Storage Libraries

- `@aws-sdk/client-s3` - S3 client (works with VersityGW, AWS S3, R2, ...)
- `@aws-sdk/lib-storage` - Multipart uploads for large files
- Storage utilities in `src/lib/storage/`

## Langfuse Observability

LLM tracing is implemented via two mechanisms — see [docs/OBSERVABILITY.md](docs/OBSERVABILITY.md) for full setup instructions.

- **`src/instrumentation.ts`** (must live in `src/`: with a `src/app` layout the production build only looks there): Next.js calls `register()` once before any route; initializes the OTel SDK with `LangfuseSpanProcessor` when `LANGFUSE_ENABLED=true`
- **`src/services/agentService.ts`**: Conditionally attaches `CallbackHandler` to each `agent.stream()` call for LangGraph-specific traces (LLM calls, tool invocations, token counts)
- Toggle tracing: set `LANGFUSE_ENABLED=true/false` in `.env` — no code changes needed
- Works with Langfuse Cloud or a self-hosted Docker instance

## OpenAPI / API Docs

Machine-readable OpenAPI 3.1 spec generated from per-route Zod schemas — see [docs/API.md](docs/API.md).

- **`src/lib/api/openapi/`**: `zod.ts` (re-exports `z` after `extendZodWithOpenApi` — import `z` from here), `registry.ts` (shared `OpenAPIRegistry`), `routes.ts` (barrel importing every route's `schema.ts` for its `registerPath` side effects), `document.ts` (`buildOpenApiDocument()` with doc metadata), `common.ts` (shared `ErrorResponse`/`UploadErrorResponse`/`SuccessResponse`)
- **Co-located pattern**: each route has a sibling `schema.ts` defining Zod schemas (`.openapi("Name")`) and calling `registry.registerPath(...)`; the handler validates input with `.safeParse()`. When adding a route, also add its import to `routes.ts`
- **Served at**: `/api/openapi` (JSON via `src/app/api/openapi/route.ts`) and `/api-docs` (Scalar viewer via `src/app/api-docs/route.ts`)
- Validate the spec: `curl /api/openapi -o openapi.json && npx @redocly/cli lint openapi.json` (config in `redocly.yaml` — disables `security-defined` since the template has no API auth)

## Agent Skills

Agent skills live in [.agents/skills/](.agents/skills/) and are installed from the
[agentailor/skills](https://github.com/agentailor/skills) collection. `skills-lock.json` at the repo root
pins each skill to a content hash, so an install is reproducible.

| Skill                                                                        | Use it when                                                        |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [agent-prompt-engineering](.agents/skills/agent-prompt-engineering/SKILL.md) | Writing or auditing the agent system prompt in `src/lib/agent/`    |
| [tool-design](.agents/skills/tool-design/SKILL.md)                           | Adding or reviewing a tool/MCP server the agent calls              |
| [agent-eval-cases](.agents/skills/agent-eval-cases/SKILL.md)                 | Deciding what agent behavior deserves an eval case, and writing it |

Load the matching skill before doing that kind of work rather than improvising — they encode the
conventions this template expects.

## Important Notes

- Always run `pnpm prisma:generate` after schema changes
- **Every `schema.prisma` change needs a committed migration** in `prisma/migrations/`. The OAuth
  columns once shipped without one (fixed by `20260116000000_add_mcp_oauth_fields`)
- **`prisma migrate dev` on a database with conversations offers a reset that deletes them**: the
  LangGraph checkpointer's tables (`checkpoints`, `checkpoint_*`) live in the same schema and read
  as drift. Create migrations against a throwaway database (or with `prisma migrate diff`), and
  apply them with `pnpm prisma:deploy`
- Restart dev server to pick up new MCP server configurations
- Database runs on port 5434 (not default 5432) to avoid conflicts
- The object store's S3 API runs on port 9000 (loopback only)
- Uses pnpm as package manager (see packageManager in package.json)
- **CI** (`.github/workflows/ci.yml`) runs `tsc --noEmit`, `pnpm lint` and `pnpm format:check` on
  every PR, with a read-only token. There is no test suite. Actions are pinned by full commit SHA
  with the version as a comment; Dependabot (`.github/dependabot.yml`) updates npm, Actions and the
  compose images weekly, grouped. Pin any new action the same way, never by tag alone
- **Scope**: the template gets fixes and dependency updates; new features belong in
  [Cameron](https://github.com/agentailor/cameron). Keep changes small and the foundations as they are
