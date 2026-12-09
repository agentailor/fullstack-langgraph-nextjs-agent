import { MCPAdapter } from "@langchain/mcp-adapters";
import type { DynamicStructuredTool } from "@langchain/core/tools";
import type { OAuthClientProvider } from "@modelcontextprotocol/client";
import prisma from "@/lib/database/prisma";
import { ServerOAuthProvider } from "@/lib/mcp/oauth-provider";
import { OAuthStatus } from "../mcp/oauth-detection";
import { sanitizeTool } from "./util";

// MCP SDK v2 / mcp-adapters 2.x validate server configs strictly: unknown keys throw, and
// stdio `args` is required. Elicitation (a server asking the user a question mid-call) is ON by
// default in v2 and pauses the run with a LangGraph interrupt this template's approval UI doesn't
// handle, so it is turned off for every server. Cameron (agentailor/cameron) implements it.
interface StdioMCPServerConfig {
  transport: "stdio";
  command: string;
  args: string[];
  env?: Record<string, string>;
  elicitation: false;
}

interface HttpMCPServerConfig {
  transport: "http";
  url: string;
  headers?: Record<string, string>;
  authProvider?: OAuthClientProvider;
  elicitation: false;
}

type MCPServerConfig = StdioMCPServerConfig | HttpMCPServerConfig;

/**
 * Fetches enabled MCP servers from the database and formats them for MCPAdapter
 */
export async function getMCPServerConfigs(): Promise<Record<string, MCPServerConfig>> {
  try {
    const servers = await prisma.mCPServer.findMany({
      where: { enabled: true },
    });

    const configs: Record<string, MCPServerConfig> = {};

    for (const server of servers) {
      if (server.type === "stdio" && server.command) {
        const config: StdioMCPServerConfig = {
          transport: "stdio",
          command: server.command,
          args: Array.isArray(server.args)
            ? server.args.filter((arg): arg is string => typeof arg === "string")
            : [],
          elicitation: false,
        };
        if (server.env && typeof server.env === "object" && server.env !== null) {
          config.env = server.env as Record<string, string>;
        }

        configs[server.name] = config;
      } else if (server.type === "http" && server.url) {
        const config: HttpMCPServerConfig = {
          transport: "http",
          url: server.url,
          elicitation: false,
        };

        if (server.headers && typeof server.headers === "object" && server.headers !== null) {
          config.headers = server.headers as Record<string, string>;
        }

        // Add authProvider for servers that require OAuth and have connected
        if (server.requiresAuth && server.oauthStatus === OAuthStatus.CONNECTED) {
          config.authProvider = new ServerOAuthProvider(server.id, server.name);
        }

        configs[server.name] = config;
      }
    }

    return configs;
  } catch (error) {
    console.error("Failed to fetch MCP server configs:", error);
    return {};
  }
}

/** MCP tools plus the function that closes their connections (stdio processes included). */
export interface MCPToolSession {
  tools: DynamicStructuredTool[];
  /** The same tools grouped by server name. Tool names are `<server>_<tool>`. */
  toolsByServer: Record<string, DynamicStructuredTool[]>;
  close: () => Promise<void>;
}

const NO_TOOLS: MCPToolSession = { tools: [], toolsByServer: {}, close: async () => {} };

/**
 * Connects to every enabled MCP server and returns its tools. The caller MUST call `close()` once
 * it is done with the tools (after the agent run), or stdio server processes are left running.
 * A server that fails to connect is skipped; the others still load.
 * Schemas are sanitized for Google Gemini's function calling API.
 */
export async function openMCPTools(): Promise<MCPToolSession> {
  let adapter: MCPAdapter | null = null;
  try {
    const servers = await getMCPServerConfigs();
    if (Object.keys(servers).length === 0) return NO_TOOLS;

    adapter = new MCPAdapter({
      servers,
      onConnectionError: "ignore", // Don't fail if some servers can't connect
      prefixToolNameWithServerName: true, // Prevent tool name conflicts
    });
    const opened = adapter;

    // Remove JSON Schema keywords Gemini rejects. v2 passes schemas through as the server
    // declares them (1.x simplified them), so this matters more than before.
    const toolsByServer = Object.fromEntries(
      Object.entries(await opened.listToolsets()).map(([server, tools]) => [
        server,
        tools.map((tool) => sanitizeTool(tool)),
      ]),
    );
    const tools = Object.values(toolsByServer).flat();
    console.log(`Loaded ${tools.length} tools from MCP servers`);

    return {
      tools,
      toolsByServer,
      close: async () => {
        try {
          await opened.close();
        } catch (error) {
          console.error("Failed to close MCP connections:", error);
        }
      },
    };
  } catch (error) {
    console.error("Failed to get MCP tools:", error);
    await adapter?.close().catch(() => {});
    return NO_TOOLS;
  }
}
