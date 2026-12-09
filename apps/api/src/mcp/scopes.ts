/** Scope contract for every tool exposed on the agent-facing MCP surface. */
export const MCP_TOOL_REQUIRED_SCOPES = {
  search_free_stuff: ["mcp:read"],
  get_scan_stats: ["mcp:read"],
  declare_want: ["mcp:write"],
  list_wants: ["mcp:read"],
  update_want: ["mcp:write"],
  withdraw_want: ["mcp:write"],
  check_matches: ["mcp:read"],
  browse_local_inventory: ["mcp:read"],
  get_taste_profile: ["mcp:read"],
  update_taste_profile: ["mcp:write"],
  record_match_feedback: ["mcp:write"],
  create_project: ["mcp:write"],
  list_projects: ["mcp:read"],
  update_project: ["mcp:write"]
} as const;
