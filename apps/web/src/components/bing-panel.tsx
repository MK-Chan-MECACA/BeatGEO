import type { BingSummary } from "@workspace/lib/traffic/bing";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { useState } from "react";
import { DeltaBadge, StatusPill } from "@/components/status-badges";
import { TrendChart } from "@/components/trend-chart";
import { useLocale, useT } from "@/lib/i18n";
import type { TrafficData } from "@/server/traffic-core";

type Props = {
	settingsOnly?: boolean;
	data: TrafficData;
	busy: boolean;
	onConnect: (apiKey: string, siteUrl?: string) => void;
	onSync: () => void;
	onDisconnect: () => void;
};

function deltaText(cur: number, prev: number) {
	const diff = cur - prev;
	const sign = diff > 0 ? "+" : "";
	if (prev <= 0) return `${sign}${diff}`;
	return `${sign}${diff} (${sign}${((diff / prev) * 100).toFixed(1)}%)`;
}

export function BingPanel({ settingsOnly = false, data, busy, onConnect, onSync, onDisconnect }: Props) {
	const t = useT();
	const summary = data.bing?.snapshot as BingSummary | null;
	const connected = Boolean(data.bing?.connected);
	const defaultSiteUrl = data.bing?.config?.siteUrl || `https://${data.site}/`;

	return (
		<Card className="mb-6">
			<CardHeader>
				<CardTitle>{t("Bing Webmaster")}</CardTitle>
				<p className="text-sm text-muted-foreground">
					{t("Read-only Bing search clicks, impressions, queries and crawl stats (used alongside Google for GEO).")}
				</p>
			</CardHeader>
			<CardContent className="space-y-4 min-w-0">
				{settingsOnly ? (
					<BingSettingsForm
						connected={connected}
						defaultSiteUrl={defaultSiteUrl}
						busy={busy}
						onConnect={onConnect}
						onSync={onSync}
						onDisconnect={onDisconnect}
					/>
				) : (
					<BingOverview connected={connected} siteUrl={defaultSiteUrl} busy={busy} summary={summary} onSync={onSync} />
				)}
			</CardContent>
		</Card>
	);
}

function BingSettingsForm({
	connected,
	defaultSiteUrl,
	busy,
	onConnect,
	onSync,
	onDisconnect,
}: {
	connected: boolean;
	defaultSiteUrl: string;
	busy: boolean;
	onConnect: (apiKey: string, siteUrl?: string) => void;
	onSync: () => void;
	onDisconnect: () => void;
}) {
	const t = useT();
	const [apiKey, setApiKey] = useState("");
	const [siteUrl, setSiteUrl] = useState(defaultSiteUrl);
	return (
		<div className="space-y-3 max-w-xl">
			<div className="space-y-1.5">
				<Label htmlFor="bing-key">{t("Bing Webmaster API key")}</Label>
				<Input
					id="bing-key"
					type="password"
					autoComplete="off"
					value={apiKey}
					disabled={busy}
					placeholder={connected ? t("Saved encrypted key (enter a new key to replace)") : "Bing API key"}
					onChange={(e) => setApiKey(e.target.value)}
				/>
				<p className="text-xs text-muted-foreground">
					{t("MarTech MY calls read-only Get* endpoints only and never submits URLs.")}
				</p>
			</div>
			<div className="space-y-1.5">
				<Label htmlFor="bing-site">{t("Verified Bing site URL")}</Label>
				<Input
					id="bing-site"
					value={siteUrl}
					disabled={busy}
					placeholder={defaultSiteUrl}
					onChange={(e) => setSiteUrl(e.target.value)}
				/>
			</div>
			<div className="flex flex-wrap gap-2">
				<Button
					disabled={busy || !apiKey.trim()}
					onClick={() => {
						onConnect(apiKey.trim(), siteUrl.trim() || defaultSiteUrl);
						setApiKey("");
					}}
				>
					{t(connected ? "Update & sync Bing" : "Connect Bing Webmaster")}
				</Button>
				{connected && (
					<>
						<Button variant="outline" disabled={busy} onClick={onSync}>
							{t("Refresh Bing data")}
						</Button>
						<Button variant="outline" disabled={busy} onClick={onDisconnect}>
							{t("Disconnect")}
						</Button>
					</>
				)}
			</div>
		</div>
	);
}

function BingOverview({
	connected,
	siteUrl,
	busy,
	summary,
	onSync,
}: {
	connected: boolean;
	siteUrl: string;
	busy: boolean;
	summary: BingSummary | null;
	onSync: () => void;
}) {
	const t = useT();
	if (!connected) {
		return (
			<p className="text-sm text-muted-foreground">
				{t("Connect Bing Webmaster API in Brand settings to compare Bing traffic and crawl health.")}
			</p>
		);
	}
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3">
				<span className="text-sm">{siteUrl}</span>
				<Button variant="outline" disabled={busy} onClick={onSync}>
					{t("Refresh Bing data")}
				</Button>
			</div>
			{summary && <BingSummaryView summary={summary} />}
		</div>
	);
}

function BingSummaryView({ summary }: { summary: BingSummary }) {
	const t = useT();
	const { locale } = useLocale();
	const [view, setView] = useState<"queries" | "pages">("queries");
	const [filter, setFilter] = useState("");
	const num = (v: number) => new Intl.NumberFormat(locale).format(v);
	const sourceRows = view === "queries" ? summary.queries : summary.pages;
	const rows = sourceRows.filter((row) => row.key.toLowerCase().includes(filter.toLowerCase()));
	const dailySeries = summary.days.map((day) => ({ date: day.date, value: day.clicks }));

	return (
		<div className="space-y-4">
			<p className="text-xs text-muted-foreground">
				{summary.cur7d ? `${summary.cur7d.from} – ${summary.cur7d.to}` : t("No recent traffic rows")} ·{" "}
				{t("Last successful data fetch")}: {new Date(summary.fetchedAt).toLocaleString(locale)}
			</p>
			{summary.cur7d && <BingMetricsGrid summary={summary} num={num} />}
			{dailySeries.length > 1 && (
				<div className="rounded-lg border p-4">
					<p className="mb-2 text-xs font-medium text-muted-foreground">{t("Daily Bing clicks")}</p>
					<div className="h-[160px]">
						<TrendChart data={dailySeries} label={t("Clicks")} color="#3ecf8e" unit="count" />
					</div>
				</div>
			)}
			<div className="flex flex-wrap items-center gap-2">
				<Button size="sm" variant={view === "queries" ? "default" : "outline"} onClick={() => setView("queries")}>
					{t("Top queries")} ({summary.queries.length})
				</Button>
				<Button size="sm" variant={view === "pages" ? "default" : "outline"} onClick={() => setView("pages")}>
					{t("Top pages")} ({summary.pages.length})
				</Button>
				<Input
					aria-label={t("Filter Bing rows")}
					placeholder={t("Filter Bing rows")}
					className="w-full sm:max-w-xs"
					value={filter}
					onChange={(e) => setFilter(e.target.value)}
				/>
			</div>
			{rows.length > 0 ? (
				<div className="overflow-x-auto rounded-lg border">
					<table className="w-full text-left text-sm">
						<thead className="bg-muted/30">
							<tr>
								{[
									view === "queries" ? t("Search query") : t("Page"),
									t("Clicks"),
									t("Impressions"),
									t("CTR"),
									t("Average position"),
								].map((h) => (
									<th key={h} className="px-3 py-2 font-medium whitespace-nowrap">
										{h}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{rows.slice(0, 50).map((row) => (
								<tr key={row.key} className="border-t">
									<td className="px-3 py-2 break-all">{row.key}</td>
									<td className="px-3 py-2 tabular-nums">{num(row.clicks)}</td>
									<td className="px-3 py-2 tabular-nums">{num(row.impressions)}</td>
									<td className="px-3 py-2 tabular-nums">{(row.ctr * 100).toFixed(2)}%</td>
									<td className="px-3 py-2 tabular-nums">{row.position.toFixed(1)}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			) : (
				<p className="text-sm text-muted-foreground">{t("No Bing rows match this filter.")}</p>
			)}
			<p className="text-xs text-muted-foreground">
				{t(
					"Bing Webmaster API typically lags by ~1 day. Full 4xx/5xx URL lists are not exposed via API and require exporting from Bing Webmaster Tools.",
				)}
			</p>
		</div>
	);
}

function BingMetricsGrid({ summary, num }: { summary: BingSummary; num: (v: number) => string }) {
	const t = useT();
	const cur = summary.cur7d!;
	const prev = summary.prev7d;
	const crawl = summary.latestCrawl;
	const hasErrors = Boolean(crawl && crawl.code4xx + crawl.code5xx > 0);
	return (
		<dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
			<div className="rounded-lg border p-3 space-y-1.5 min-w-0">
				<dt className="text-xs text-muted-foreground">{t("Bing clicks (7d)")}</dt>
				<dd className="flex flex-wrap items-center justify-between gap-2">
					<span className="text-xl font-medium tabular-nums">{num(cur.clicks)}</span>
					{prev && <DeltaBadge value={cur.clicks - prev.clicks} text={deltaText(cur.clicks, prev.clicks)} />}
				</dd>
			</div>
			<div className="rounded-lg border p-3 space-y-1.5 min-w-0">
				<dt className="text-xs text-muted-foreground">{t("Bing impressions (7d)")}</dt>
				<dd className="flex flex-wrap items-center justify-between gap-2">
					<span className="text-xl font-medium tabular-nums">{num(cur.impressions)}</span>
					{prev && (
						<DeltaBadge
							value={cur.impressions - prev.impressions}
							text={deltaText(cur.impressions, prev.impressions)}
						/>
					)}
				</dd>
			</div>
			<div className="rounded-lg border p-3 space-y-1.5 min-w-0">
				<dt className="text-xs text-muted-foreground">{t("Pages in Bing index")}</dt>
				<dd className="text-xl font-medium tabular-nums">{crawl ? num(crawl.inIndex) : "—"}</dd>
			</div>
			<div className="rounded-lg border p-3 space-y-1.5 min-w-0">
				<dt className="text-xs text-muted-foreground">{t("Crawl errors (4xx / 5xx)")}</dt>
				<dd className="flex flex-wrap items-center justify-between gap-2">
					<span className="text-xl font-medium tabular-nums">
						{crawl ? `${crawl.code4xx} / ${crawl.code5xx}` : "—"}
					</span>
					{crawl && <StatusPill tone={hasErrors ? "warn" : "good"} label={t(hasErrors ? "Check errors" : "Clean")} />}
				</dd>
			</div>
		</dl>
	);
}
