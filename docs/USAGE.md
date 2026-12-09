# Using the template

What the template does and how to use it from the UI. For how it works inside, see
[ARCHITECTURE.md](ARCHITECTURE.md).

<table>
  <tr>
    <td align="center">
      <img src="images/chat-interface.png" alt="Chat interface" width="400" />
      <br /><strong>Chat</strong>
      <br />Streaming responses
    </td>
    <td align="center">
      <img src="images/mcp-configuration.png" alt="MCP configuration" width="400" />
      <br /><strong>MCP servers</strong>
      <br />Add and configure tool servers
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="images/thread-sidebar.png" alt="Thread sidebar" width="400" />
      <br /><strong>Threads</strong>
      <br />Persistent conversation history
    </td>
    <td align="center">
      <img src="images/agent-configuration.png" alt="Agent configuration" width="400" />
      <br /><strong>Model settings</strong>
      <br />OpenAI, Google and Anthropic models
    </td>
  </tr>
</table>

## Features

### Tools from MCP servers

- Add [Model Context Protocol](https://modelcontextprotocol.io/) servers from the UI, no code
  changes: stdio servers (a local command) and HTTP servers, with OAuth sign-in when the server
  requires it ([OAUTH.md](OAUTH.md))
- Servers are stored in Postgres and read on every message, so a change applies from the next one
- Tool names are prefixed with the server name (`<server>_<tool>`) so two servers can't clash

### Tool approval

- The agent pauses before running a tool and shows you the call and its arguments
- When the model calls several tools in one step, one decision covers all of them
- An optional auto-approve mode for trusted setups

### Persistent conversations

- LangGraph's Postgres checkpointer keeps every thread's full history
- A thread is created by its first message and titled from it

### File uploads

<div align="center">
  <img src="images/file-upload.gif" alt="File upload" width="600" />
</div>

- Images (PNG, JPEG, 5 MB), PDFs (10 MB) and text/Markdown (2 MB), up to 3 per message
- Each file's bytes are checked against its type before it is stored
- S3-compatible storage: VersityGW in development, AWS S3 or Cloudflare R2 in production. The
  bucket is private; the app serves files through `/api/files/<key>`

### Streaming

- Server-Sent Events for live responses, React Query for optimistic UI
- A closed tab doesn't stop the run: it finishes and is saved

### Model settings

- Provider and model picked in the UI, saved to `localStorage`

### Observability

- Optional [Langfuse](https://langfuse.com) tracing of runs, model calls, tool calls and token
  usage, toggled with `LANGFUSE_ENABLED` ([OBSERVABILITY.md](OBSERVABILITY.md))

## Adding MCP servers

1. **Open settings**: click the gear icon in the sidebar
2. **Add MCP Server**
3. **Configure it**:
   - **Name**: unique identifier (e.g. `filesystem`); it prefixes the tool names
   - **Type**: `stdio` or `http`
   - **Command** and **Args**: for stdio servers (e.g. `npx`, `["@modelcontextprotocol/server-filesystem", "/path/to/allow"]`)
   - **URL** and **Headers**: for HTTP servers

![Add MCP Server](images/add-mcp-server.png)

> **Want to build your own MCP server?** [create-mcp-server](https://github.com/agentailor/create-mcp-server)
> scaffolds one in seconds, with TypeScript, the MCP SDK or FastMCP, and debugging tools.

### Example configurations

Filesystem server (stdio):

```json
{
  "name": "filesystem",
  "type": "stdio",
  "command": "npx",
  "args": ["@modelcontextprotocol/server-filesystem", "/Users/yourname/Documents"]
}
```

HTTP server:

```json
{
  "name": "web-api",
  "type": "http",
  "url": "http://localhost:8080/mcp",
  "headers": {
    "Authorization": "Bearer your-token"
  }
}
```

Some HTTP servers require OAuth 2.0: see [OAUTH.md](OAUTH.md).

## Tool approval

<div align="center">
  <img src="images/tool-approval.png" alt="Tool approval" width="600" />
</div>

1. **The agent requests a tool**: the run pauses before anything runs
2. **You see the call**: the tool's name and arguments
3. **You decide**:
   - **Allow** runs the call (or every call of the step: "Allow all")
   - **Deny** runs nothing; the agent is told the call was denied and continues
4. **The agent continues** with the tool results

The graph also supports editing a single call's arguments before it runs (the `update` resume
action in `src/lib/agent/builder.ts`); the UI doesn't expose it.
