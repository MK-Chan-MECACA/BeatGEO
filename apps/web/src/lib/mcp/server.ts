/**
 * Stateless: a fresh server per POST, because the request that opens a session
 * and the one that uses it need not land on the same instance.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { ApiError } from "@/lib/api/handler";
import type { Principal } from "@/lib/auth/api-auth";
import { type McpTool, toolsFor } from "./tools";

export const MCP_SERVER_INFO = {
	name: "beatgeo",
	title: "MarTech MY AI visibility",
	version: __APP_VERSION__,
} as const;

const INSTRUCTIONS = [
	"MarTech MY tracks how AI models — ChatGPT, Claude, Perplexity, Gemini, Google AI Overviews — mention and cite brands.",
	"",
	"Start with list_brands to find a brand id; every other brand tool takes one.",
	"On local instances, create_brand accepts a website and an existing organization id. It starts paused.",
	"Use inspect_website, review candidate questions, then apply_workspace_command/save_questions.",
	"For SEO, get_analysis_context and read_analysis_evidence expose saved Google, SEO workbench and page data. diagnose_site is read-only and spends no model credits.",
	"Use refresh_analysis_data/preview before an authorized one-shot refresh. Save a diagnosis with its exact evidence IDs, create_seo_action, then save/review the draft. SEO actions compare search periods with compare_seo_action, not AI question retests.",
	"start_collection returns a commandId immediately; get_collection reads background progress and actual evidence.",
	"get_workspace shares the dashboard's actions, drafts, readiness, command history and matched retests.",
	"Generate drafts in your agent, then save_draft. Never claim publication from saving or reviewing a draft.",
	"Use stable idempotency keys for writes. Configure recurring monitoring only when requested.",
	"Local collection requires the computer, services and connected Chrome to stay online; no automatic chat notification is implied.",
	"get_analytics answers 'how is this brand doing'; get_citations and get_query_fanout answer 'why', and are where an",
	"optimization plan comes from — the pages the models actually read and the searches they actually ran.",
	"",
	"Analytics tools need a window: start and end as ISO 8601 timestamps, half-open, e.g. 2026-01-01T00:00:00Z.",
	"Rates and shares are fractions of 1, not percentages.",
	"",
	"Only the tools this connection is permitted appear in tools/list. Call whoami to see what it is and what it holds.",
].join("\n");

/** An expected failure carries a message the model can act on; anything else is
 * logged and answered generically. */
function toolFailure(name: string, err: unknown): { content: [{ type: "text"; text: string }]; isError: true } {
	const expected = err instanceof ApiError || isWriteDenied(err);
	if (!expected) console.error(`[mcp] ${name} failed:`, err);
	return {
		content: [{ type: "text", text: expected ? (err as Error).message : "The tool failed unexpectedly." }],
		isError: true,
	};
}

/** By name rather than `instanceof`, to avoid pulling the database into this module. */
function isWriteDenied(err: unknown): err is Error {
	return err instanceof Error && err.name === "WriteDeniedError";
}

export function createMcpServer(auth: Principal, tools: readonly McpTool[]): McpServer {
	const server = new McpServer(MCP_SERVER_INFO, { instructions: INSTRUCTIONS });
	const context = { auth, toolNames: tools.map((tool) => tool.name) };

	for (const tool of tools) {
		server.registerTool(
			tool.name,
			{
				title: tool.title,
				description: tool.description,
				inputSchema: tool.input,
				annotations: {
					title: tool.title,
					readOnlyHint: tool.readOnly,
					destructiveHint: !tool.readOnly && tool.destructive !== false,
					idempotentHint: tool.readOnly,
					openWorldHint: false,
				},
			},
			async (args: Record<string, unknown>) => {
				try {
					const result = await tool.run(context, args);
					// Text rather than `structuredContent`: an output schema per tool is a
					// second copy of what `/api/v1` already publishes.
					return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
				} catch (err) {
					return toolFailure(tool.name, err);
				}
			},
		);
	}

	return server;
}

export async function handleMcpRequest(auth: Principal, request: Request): Promise<Response> {
	const transport = new WebStandardStreamableHTTPServerTransport({
		// Buffered rather than streamed: a serverless platform may cut a stream
		// that outlives the handler.
		enableJsonResponse: true,
	});
	const server = createMcpServer(auth, toolsFor(auth));
	await server.connect(transport);
	try {
		return await transport.handleRequest(request);
	} finally {
		await server.close().catch(() => {});
	}
}
