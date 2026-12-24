import {
	IconBuilding,
	IconBuildings,
	IconChartBar,
	IconCode,
	IconCpu,
	IconDashboard,
	IconFileText,
	IconHistory,
	IconKey,
	IconLink,
	IconListDetails,
	IconPlugConnected,
	IconSchool,
	IconSearch,
	IconShieldCheck,
	IconTarget,
	IconWorld,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { brandLinkParams, orgLinkParams } from "@workspace/lib/app-urls";
import type { BrandWithPrompts } from "@workspace/lib/db/schema";

import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	useSidebar,
} from "@workspace/ui/components/sidebar";
import { FormSelect } from "@/components/form-select";
import { Logo } from "@/components/logo";
import { type NavGroup, type NavItem, NavMain } from "@/components/nav-main";
import { useLooseRouteContext } from "@/hooks/use-route-context";
import { useT } from "@/lib/i18n";
import { INSIGHT_PAGES } from "@/lib/insight-navigation";
import type { OrganizationSummary } from "@/lib/organizations/types";
import { SEO_PAGES } from "@/lib/seo-navigation";
import type { ShellScope } from "@/lib/shell-scope";
import { getConnectionsFn } from "@/server/connections";
import { selectLocalWebsiteFn } from "@/server/local-navigation";

export type AppSidebarProps = ShellScope;

type SidebarBrand = Pick<BrandWithPrompts, "id" | "slug" | "onboarded">;

/**
 * SEO comes first because search is the foundation AI answers draw on; GEO
 * carries the most entries because monitoring AI answers is the product's core;
 * Optimize closes the loop with actions and matched retests.
 */
function brandGroups(organization: OrganizationSummary, brand: SidebarBrand, seoEnabled: boolean): NavGroup[] {
	const params = brandLinkParams(organization, brand);
	const seoPage = (view: "home" | "actions") => SEO_PAGES.find((page) => page.view === view)!;

	const seo: NavItem[] = [
		{
			title: "Search performance",
			link: { to: "/app/org/$org/brand/$brand/search-console", params },
			icon: IconChartBar,
		},
		{
			title: "Search diagnosis",
			link: { to: "/app/org/$org/brand/$brand/opportunities", params, hash: "search" },
			icon: IconSearch,
		},
		{
			title: "Website check",
			link: { to: "/app/org/$org/brand/$brand/opportunities", params, hash: "website" },
			icon: IconShieldCheck,
		},
	];
	if (seoEnabled)
		seo.push(
			{
				title: seoPage("home").title,
				link: { to: "/app/org/$org/brand/$brand/seo", params, hash: "" },
				icon: IconWorld,
				exact: true,
			},
			{
				title: seoPage("actions").title,
				link: { to: "/app/org/$org/brand/$brand/seo", params, hash: "actions" },
				icon: IconFileText,
				exact: true,
			},
		);

	const geo: NavItem[] = [
		{ title: "Overview", link: { to: "/app/org/$org/brand/$brand", params }, icon: IconDashboard, exact: true },
		{
			title: "Questions",
			link: { to: "/app/org/$org/brand/$brand/settings/prompts", params },
			icon: IconListDetails,
		},
		{
			title: "Visibility",
			link: { to: INSIGHT_PAGES[0].to, params },
			matchLinks: INSIGHT_PAGES.slice(1).map((page) => ({ to: page.to, params })),
			icon: IconChartBar,
		},
		{ title: "Traffic analysis", link: { to: "/app/org/$org/brand/$brand/traffic", params }, icon: IconLink },
		{
			title: "Competitors",
			link: { to: "/app/org/$org/brand/$brand/settings/competitors", params },
			icon: IconBuildings,
		},
		{
			title: "Monitoring platforms",
			link: { to: "/app/org/$org/brand/$brand/settings/llms", params },
			icon: IconCpu,
		},
	];

	const optimize: NavItem[] = [
		{
			title: "GEO recommendations",
			link: { to: "/app/org/$org/brand/$brand/opportunities", params },
			icon: IconTarget,
		},
		{
			title: "Actions & retests",
			link: { to: "/app/org/$org/brand/$brand/opportunities", params, hash: "all-actions" },
			icon: IconHistory,
		},
	];

	return [
		{ label: "SEO", items: seo },
		{ label: "GEO", items: geo },
		{ label: "Optimize", items: optimize },
	];
}

/** Developer and learning pages, shared by every page so the rail never changes shape. */
function localWorkspaceGroups(organization: OrganizationSummary): NavGroup[] {
	const params = orgLinkParams(organization);
	return [
		{
			label: "Developers",
			items: [
				{ title: "API Keys", link: { to: "/app/org/$org/settings/api-keys", params }, icon: IconKey },
				{ title: "API Docs", link: { to: "/app/org/$org/settings/api", params }, icon: IconCode },
				{ title: "MCP", link: { to: "/app/org/$org/settings/mcp", params }, icon: IconPlugConnected },
				{ title: "Skill", link: { to: "/app/org/$org/settings/skill", params }, icon: IconSchool },
			],
		},
		{
			label: "Learn",
			items: [
				{
					title: "Real workflow case",
					link: { to: "/app/org/$org/settings/cases", params },
					icon: IconSchool,
				},
			],
		},
	];
}

/** One rail on every page: Brand, the current website's SEO and GEO, then developer pages. */
function localSidebarGroups(
	organization: OrganizationSummary | undefined,
	brand: SidebarBrand | undefined,
	canManageConnections: boolean,
): NavGroup[] {
	const groups: NavGroup[] = [
		{
			label: "Workspace",
			items: [
				{
					title: "Brand",
					link:
						organization && brand
							? { to: "/app/org/$org/brand/$brand/settings/brand", params: brandLinkParams(organization, brand) }
							: { to: "/setup" },
					icon: IconBuilding,
				},
			],
		},
	];
	if (organization && brand) groups.push(...brandGroups(organization, brand, canManageConnections));
	if (organization) groups.push(...localWorkspaceGroups(organization));
	return groups;
}

export function AppSidebar({ organization, brand }: AppSidebarProps) {
	const { setOpenMobile } = useSidebar();
	const context = useLooseRouteContext();
	const currentWebsite = context.localNavigation?.website;
	// Org pages carry no brand of their own; follow the website last selected.
	const current =
		brand ??
		organization?.brands.find(
			(candidate) =>
				organization.slug === currentWebsite?.org &&
				(candidate.slug === currentWebsite.brand || candidate.id === currentWebsite.brand),
		);
	const groups = localSidebarGroups(organization, current, Boolean(context.canManageConnections));

	return (
		<Sidebar variant="sidebar">
			<SidebarHeader>
				<SidebarMenu>
					<SidebarMenuItem>
						<SidebarMenuButton size="lg" render={<Link to="/app" onClick={() => setOpenMobile(false)} />}>
							<Logo />
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
				{organization && organization.brands.length > 0 && (
					<SidebarWebsiteSwitcher organization={organization} current={current} />
				)}
			</SidebarHeader>
			<SidebarContent>
				<NavMain groups={groups} />
			</SidebarContent>
			<SidebarFooter>
				{Boolean(context.canManageConnections) && <SidebarRuntimeStrip organization={organization} brand={current} />}
			</SidebarFooter>
		</Sidebar>
	);
}

function SidebarWebsiteSwitcher({
	organization,
	current,
}: {
	organization: OrganizationSummary;
	current: SidebarBrand | undefined;
}) {
	const t = useT();
	const currentKey = current ? current.slug || current.id : "";
	return (
		<div className="px-2 pb-1">
			<FormSelect
				aria-label={t("Switch website")}
				className="h-8 w-full text-xs"
				value={currentKey}
				placeholder={t("Select website")}
				onValueChange={async (value) => {
					if (value === currentKey) return;
					const target = organization.brands.find((item) => (item.slug || item.id) === value);
					if (!target) return;
					try {
						await selectLocalWebsiteFn({ data: { brandId: target.id } });
						window.location.assign("/app");
					} catch {
						// Fall back silently if selection fails.
					}
				}}
				options={organization.brands.map((item) => ({
					value: item.slug || item.id,
					label: item.name,
				}))}
			/>
		</div>
	);
}

function SidebarRuntimeStrip({
	organization,
	brand,
}: {
	organization: OrganizationSummary | undefined;
	brand: SidebarBrand | undefined;
}) {
	const t = useT();
	const { setOpenMobile } = useSidebar();
	const status = useQuery({
		queryKey: ["connections"],
		queryFn: () => getConnectionsFn(),
		refetchInterval: 30000,
		retry: false,
	});
	if (!status.data) return null;
	const workerOk = status.data.runtime.worker === "ready";
	const browserOnline = Boolean(status.data.browser.online);
	const chromeReady = Boolean(browserOnline && status.data.browser.selectedProfileId);
	const chromeDot = chromeReady ? "bg-emerald-400" : browserOnline ? "bg-amber-400" : "bg-muted-foreground/50";
	const chromeLabel = chromeReady ? "Chrome ready" : browserOnline ? "Chrome setup" : "Chrome";
	const settingsLink =
		organization && brand
			? { to: "/app/org/$org/brand/$brand/settings/brand" as const, params: brandLinkParams(organization, brand) }
			: { to: "/setup" as const };
	return (
		<div className="mx-2 mb-1 flex items-center justify-between gap-2 rounded-lg border border-sidebar-border/80 bg-card/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
			<Link
				{...settingsLink}
				hash="monitoring"
				onClick={() => setOpenMobile(false)}
				className="inline-flex items-center gap-1.5 hover:text-foreground"
			>
				<span className={`size-1.5 rounded-full ${workerOk ? "bg-emerald-400" : "bg-amber-400"}`} aria-hidden />
				<span>{t(workerOk ? "Worker ready" : "Worker offline")}</span>
			</Link>
			<Link
				{...settingsLink}
				hash="browser"
				onClick={() => setOpenMobile(false)}
				className="inline-flex items-center gap-1.5 hover:text-foreground"
			>
				<span className={`size-1.5 rounded-full ${chromeDot}`} aria-hidden />
				<span>{t(chromeLabel)}</span>
			</Link>
		</div>
	);
}
