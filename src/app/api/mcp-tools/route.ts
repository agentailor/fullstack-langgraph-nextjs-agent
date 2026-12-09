import { NextResponse } from "next/server";
import { openMCPTools } from "@/lib/agent/mcp";
import { MCPToolsData, MCPToolsGrouped } from "@/types/mcp";

export async function GET() {
  const mcp = await openMCPTools();
  try {
    const serverGroups: MCPToolsGrouped = {};

    for (const [serverName, tools] of Object.entries(mcp.toolsByServer)) {
      if (tools.length === 0) continue;
      serverGroups[serverName] = {
        // Tool names are prefixed `<server>_`; show the server's own name for each tool.
        tools: tools.map((tool) => ({
          name: tool.name.startsWith(`${serverName}_`)
            ? tool.name.slice(serverName.length + 1)
            : tool.name,
          description: tool.description || undefined,
        })),
        count: tools.length,
      };
    }

    return NextResponse.json({
      serverGroups,
      totalCount: mcp.tools.length,
    } as MCPToolsData);
  } catch (error) {
    console.error("Error fetching MCP tools:", error);
    return NextResponse.json(
      {
        error: "Failed to fetch MCP tools",
        serverGroups: {},
        totalCount: 0,
      },
      { status: 500 },
    );
  } finally {
    await mcp.close();
  }
}
