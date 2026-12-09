import type { MCPServer } from "@prisma/client";

/**
 * An MCP server as the API returns it to the browser. Built field by field, so a column added to
 * the model stays server-side until it is listed here. OAuth tokens, the client registration
 * (which can hold a client secret) and the PKCE verifier are never listed.
 *
 * `env` and `headers` are included because the settings form edits them.
 */
export type PublicMCPServer = Pick<
  MCPServer,
  | "id"
  | "name"
  | "type"
  | "enabled"
  | "command"
  | "args"
  | "env"
  | "url"
  | "headers"
  | "requiresAuth"
  | "oauthStatus"
  | "createdAt"
  | "updatedAt"
>;

export function toPublicServer(server: MCPServer): PublicMCPServer {
  return {
    id: server.id,
    name: server.name,
    type: server.type,
    enabled: server.enabled,
    command: server.command,
    args: server.args,
    env: server.env,
    url: server.url,
    headers: server.headers,
    requiresAuth: server.requiresAuth,
    oauthStatus: server.oauthStatus,
    createdAt: server.createdAt,
    updatedAt: server.updatedAt,
  };
}
