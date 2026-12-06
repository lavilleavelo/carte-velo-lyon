<script lang="ts">
	import TclLineChart from '$lib/components/tcl/TclLineChart.svelte';
	import TclDelayMap from '$lib/components/tcl/TclDelayMap.svelte';
	import TclHeatmap from '$lib/components/tcl/TclHeatmap.svelte';
	import TclLineSelect from '$lib/components/tcl/TclLineSelect.svelte';
	import TclStopSelect from '$lib/components/tcl/TclStopSelect.svelte';
	import TclSection from '$lib/components/tcl/TclSection.svelte';
	import TclStat from '$lib/components/tcl/TclStat.svelte';
	import TclToggle from '$lib/components/tcl/TclToggle.svelte';
	import TclPeriodSelect from '$lib/components/tcl/TclPeriodSelect.svelte';
	import TclNotice from '$lib/components/tcl/TclNotice.svelte';
	import TclGtfsComparison from '$lib/components/tcl/TclGtfsComparison.svelte';
	import TclIgnoredLines from '$lib/components/tcl/TclIgnoredLines.svelte';
	import TclInfo from '$lib/components/tcl/TclInfo.svelte';
	import TclRouteProfiles, { type ProfileFocus } from '$lib/components/tcl/TclRouteProfiles.svelte';
	import TclMapLegend from '$lib/components/tcl/TclMapLegend.svelte';
	import {
		APPROACH_BINS,
		APPROACH_DELTA,
		CROSSING_BINS,
		CROSSING_DELTA,
		type DeltaScale,
		durationLabel as formatDuration,
		HEATMAP_BINS,
		MAP_BINS,
		mapLegend,
		NEUTRAL,
		PERIOD_COLORS,
		RELIEF_GROUND,
		SPENT_BINS,
	} from '$lib/components/tcl/delayMap';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { navigating, page } from '$app/state';
	import { tick } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const report = $derived(data.report);

	type WindowKey = 'day' | 'morning' | 'evening' | 'custom';
	type Metric = 'median' | 'p90';
	type Period = 'before' | 'after';
	type Delta = { text: string; tone: 'worse' | 'better' | 'same' };
	type HeatCell = {
		n: number;
		median: number | null;
		p90: number | null;
		ref: { median: number | null; p90: number | null } | null;
	};

	const TABS = [
		{ key: 'ensemble', label: 'Vue d’ensemble', short: 'Ensemble' },
		{ key: 'grenette', label: 'Rue Grenette', short: 'Grenette' },
		{ key: 'carte', label: 'Carte et trajets', short: 'Carte' },
		{ key: 'methode', label: 'Méthode et données', short: 'Méthode' },
	] as const;
	type TabKey = (typeof TABS)[number]['key'];

	const WINDOW_OPTIONS: { key: WindowKey; label: string }[] = [
		{ key: 'day', label: 'Journée' },
		{ key: 'morning', label: '7–9 h' },
		{ key: 'evening', label: '16–19 h' },
	];

	const DEFAULT_HOURS = { from: 9, to: 16 };
	const FAINT_SAMPLES = 8;
	const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
	const SELECT =
		'h-9 max-w-full appearance-none rounded-md border border-gray-300 bg-white bg-none py-0 pr-9 pl-3 text-sm text-gray-900';

	const METRIC_OPTIONS: { key: Metric; label: string }[] = [
		{ key: 'median', label: 'Retard habituel' },
		{ key: 'p90', label: 'Gros retards' },
	];

	const NAVY = 'var(--color-brand-navy)';
	const MUTED = '#6b7280';
	const FOLD = 'group rounded-lg border border-gray-200 bg-white px-4 py-3';
	const FOLD_SUMMARY =
		'cursor-pointer list-none font-semibold text-gray-900 group-open:mb-2 marker:hidden';

	const DIRECTIONS = [
		{
			key: 'east',
			label: 'Saône → Cordeliers',
			detail: 'du quai Saint-Antoine vers la place des Cordeliers',
		},
		{
			key: 'west',
			label: 'Cordeliers → Saône',
			detail: 'de la place des Cordeliers vers le quai Saint-Antoine',
		},
	] as const;

	const FEEDS = [
		{ key: 'vm', label: 'Positions des véhicules' },
		{ key: 'et', label: 'Horaires aux arrêts' },
		{ key: 'sx', label: 'Perturbations' },
		{ key: 'stops', label: 'Liste des arrêts' },
	] as const;

	const SERIES_COLORS: Record<string, string> = {
		selection: NAVY,
		fortes: 'var(--chart-7)',
		trams: 'var(--chart-8)',
	};

	const COLUMN_LABELS: Record<string, string> = {
		selection: 'sélection',
		fortes: 'autres C et TB',
		trams: 'trams',
	};

	const dayFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		timeZone: 'Europe/Paris',
	});
	const shortDayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'Europe/Paris',
	});
	const tinyDayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'short',
		day: 'numeric',
		timeZone: 'Europe/Paris',
	});
	const longDayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		timeZone: 'Europe/Paris',
	});
	const fullDayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'Europe/Paris',
	});
	const timeFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Paris',
	});
	const yearDayFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		timeZone: 'Europe/Paris',
	});
	const numberFormat = new Intl.NumberFormat('fr-FR');
	const shareFormat = new Intl.NumberFormat('fr-FR', {
		style: 'percent',
		maximumFractionDigits: 1,
	});

	function readViewParams(params: URLSearchParams) {
		const slot = params.get('plage');
		const hours: WindowKey =
			slot === 'matin'
				? 'morning'
				: slot === 'soir'
					? 'evening'
					: params.has('h_de')
						? 'custom'
						: 'day';
		return {
			hours,
			metric: params.get('retards') === 'gros' ? 'p90' : 'median',
			mapView: params.get('carte') === 'relief' ? 'relief' : 'squares',
			mapMetric: params.get('mesure') === 'retard' ? 'lost' : 'spent',
			period: params.get('periode') === 'apres' ? 'after' : 'before',
			crossing: params.get('traversee') === 'ouest' ? 'west' : 'east',
			colorMode: params.get('couleur') === 'ecart' ? 'delta' : 'duration',
		} as const;
	}

	const initialView = readViewParams(page.url.searchParams);
	let windowChoice = $state<WindowKey>(initialView.hours);
	const timeWindow = $derived<WindowKey>(
		windowChoice === 'custom' && !report.hours ? 'day' : windowChoice,
	);
	const windowOptions = $derived([
		...WINDOW_OPTIONS,
		{
			key: 'custom' as const,
			label:
				report.hours && windowChoice !== 'custom'
					? `${report.hours.from}–${report.hours.to} h`
					: 'Autre',
		},
	]);
	let hoursFrom = $derived(report.hours?.from ?? DEFAULT_HOURS.from);
	let hoursTo = $derived(report.hours?.to ?? DEFAULT_HOURS.to);
	let metric = $state<Metric>(initialView.metric);

	let mapPeriod = $state<Period>(initialView.period);
	let mapMetric = $state<'spent' | 'lost'>(initialView.mapMetric);
	let mapView = $state<'squares' | 'relief'>(initialView.mapView);
	let crossingDirection = $state<'east' | 'west'>(initialView.crossing);
	let colorMode = $state<'duration' | 'delta'>(initialView.colorMode);
	const viewParams = $derived({
		plage: windowChoice === 'morning' ? 'matin' : windowChoice === 'evening' ? 'soir' : null,
		retards: metric === 'p90' ? 'gros' : null,
		carte: mapView === 'relief' ? 'relief' : null,
		mesure: mapMetric === 'lost' ? 'retard' : null,
		periode: mapPeriod === 'after' ? 'apres' : null,
		traversee: crossingDirection === 'west' ? 'ouest' : null,
		couleur: colorMode === 'delta' ? 'ecart' : null,
	});
	let liveFeeds = $state.raw<typeof report.collector.feeds | null>(null);
	let requestedTab = $state(page.url.searchParams.get('vue'));
	let filtersOpen = $state(false);
	let tabsTop = $state<HTMLDivElement | null>(null);
	let barHeight = $state(0);
	let mapDock = $state<HTMLDivElement | null>(null);
	let profileFocus = $state.raw<ProfileFocus | null>(null);
	let mapReveal = $state.raw<[number, number][] | null>(null);
	let mapStop = $state<number | null>(null);
	let followingSegment = false;

	const docked = new MediaQuery('(min-width: 64rem) and (min-height: 35rem)');

	afterNavigate(({ to }) => {
		requestedTab = to?.url.searchParams.get('vue') ?? null;
		if (to) {
			const params = readViewParams(to.url.searchParams);
			windowChoice = params.hours;
			metric = params.metric;
			mapView = params.mapView;
			mapMetric = params.mapMetric;
			mapPeriod = params.period;
			crossingDirection = params.crossing;
			colorMode = params.colorMode;
		}
		if (followingSegment) {
			followingSegment = false;
			document.getElementById('trajet')?.scrollIntoView({ behavior: 'smooth' });
		}
	});

	$effect(() => {
		const timer = setInterval(async () => {
			const response = await fetch('/api/tcl/status').catch(() => null);
			if (response?.ok) {
				liveFeeds = (await response.json()).feeds;
			}
		}, 60_000);
		return () => clearInterval(timer);
	});

	function noonOf(day: string): Date {
		return new Date(`${day}T12:00:00`);
	}

	function capitalize(text: string): string {
		return text.charAt(0).toUpperCase() + text.slice(1);
	}

	function formatHour(value: unknown): string {
		return Number.isInteger(value) ? `${Number(value) % 24} h` : '';
	}

	function formatHourRange(value: unknown): string {
		return `de ${Number(value) % 24} h à ${(Number(value) + 1) % 24} h`;
	}

	function formatSlot(value: number): string {
		const minutes = Math.round((value % 1) * 60);
		const hour = `${Math.floor(value) % 24} h`;
		return minutes > 0 ? `${hour} ${String(minutes).padStart(2, '0')}` : hour;
	}

	function fillHours<T extends { hour: number }>(rows: T[], empty: Omit<T, 'hour'>, step = 1): T[] {
		const byHour = new Map(rows.map((row) => [row.hour, row]));
		return Array.from({ length: 24 / step }, (_, index) => 5 + index * step)
			.filter((hour) => hour < 24 || byHour.has(hour - 24))
			.map((hour) => ({ ...(byHour.get(hour % 24) ?? empty), hour }) as T);
	}

	function formatClock(seconds: number): string {
		const total = Math.round(seconds);
		const rest = total % 60;
		if (total < 60) {
			return `${total} s`;
		}
		return rest === 0
			? `${total / 60} min`
			: `${Math.floor(total / 60)} min ${String(rest).padStart(2, '0')}`;
	}

	function formatMinutes(value: number | null | undefined): string {
		return value === null || value === undefined
			? '—'
			: `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} min`;
	}

	function minutesDelta(after: number | null, before: number | null): Delta | null {
		if (after === null || before === null) {
			return null;
		}
		const delta = Math.round((after - before) * 10) / 10;
		if (Math.abs(delta) < 0.2) {
			return { text: 'stable', tone: 'same' };
		}
		return {
			text: `${delta > 0 ? '+' : '−'}${Math.abs(delta).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} min`,
			tone: delta > 0 ? 'worse' : 'better',
		};
	}

	function secondsDelta(after: number | null, before: number | null): Delta | null {
		if (after === null || before === null) {
			return null;
		}
		const delta = after - before;
		if (Math.abs(delta) < 5) {
			return { text: 'stable', tone: 'same' };
		}
		return {
			text: `${delta > 0 ? '+' : ''}${formatDuration(delta)}`,
			tone: delta > 0 ? 'worse' : 'better',
		};
	}

	function formatBytes(bytes: number): string {
		if (bytes >= 1e9) {
			return `${(bytes / 1e9).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} Go`;
		}
		if (bytes >= 1e6) {
			return `${(bytes / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
		}
		return `${Math.round(bytes / 1e3).toLocaleString('fr-FR')} Ko`;
	}

	function formatTime(value: string | null | undefined): string {
		return value ? timeFormat.format(new Date(value)) : '—';
	}

	function formatDay(value: unknown): string {
		return value instanceof Date ? dayFormat.format(value) : String(value);
	}

	function formatLongDay(value: unknown): string {
		return value instanceof Date ? longDayFormat.format(value) : String(value);
	}

	function compactDay(value: string | null): string {
		if (!value || value.length !== 8) {
			return value ?? '—';
		}
		return yearDayFormat.format(
			noonOf(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}`),
		);
	}

	const feeds = $derived(liveFeeds ?? report.collector.feeds);
	const reopening = $derived(noonOf(report.reopeningDay));
	const ranges = $derived(report.ranges);
	const hasAfter = $derived(
		report.days.some((row) => row.day >= ranges.after.from && row.day <= ranges.after.to),
	);
	const rangeLabels = $derived({
		before: `du ${dayFormat.format(noonOf(ranges.before.from))} au ${dayFormat.format(noonOf(ranges.before.to))}`,
		after: `du ${dayFormat.format(noonOf(ranges.after.from))} au ${dayFormat.format(noonOf(ranges.after.to))}`,
	});
	const windowLabel = $derived(report.windows[timeWindow].toLowerCase());
	const metricLabel = $derived(
		metric === 'median' ? 'retard habituel (médiane)' : 'retard dépassé par 1 véhicule sur 10',
	);
	const isGrenette = $derived(report.selection.key === 'grenette');
	const showCrossings = $derived(isGrenette || report.crossings.total > 0);
	const firstDay = $derived(report.days[0]?.day ?? null);
	const lastDay = $derived(report.days.at(-1)?.day ?? null);

	const tabs = $derived(TABS.filter((item) => item.key !== 'grenette' || showCrossings));
	const view = $derived<TabKey>(tabs.find((item) => item.key === requestedTab)?.key ?? 'ensemble');

	const directionParam = $derived(report.selection.sens ?? '');

	const pinnedDates = $derived({
		ref_du: page.url.searchParams.get('ref_du'),
		ref_au: page.url.searchParams.get('ref_au'),
		cmp_du: page.url.searchParams.get('cmp_du'),
		cmp_au: page.url.searchParams.get('cmp_au'),
	});

	const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
	const daysToReopening = $derived(
		Math.round((noonOf(report.reopeningDay).getTime() - noonOf(today).getTime()) / 86_400_000),
	);
	const countdown = $derived(
		daysToReopening > 1
			? `Réouverture dans ${daysToReopening} jours`
			: daysToReopening === 1
				? 'Réouverture demain'
				: daysToReopening === 0
					? 'Réouverture aujourd’hui'
					: `Rouverte depuis ${-daysToReopening} jour${daysToReopening < -1 ? 's' : ''}`,
	);

	function tabHref(key: TabKey): string {
		const params = new URLSearchParams(page.url.searchParams);
		if (key === 'ensemble') {
			params.delete('vue');
		} else {
			params.set('vue', key);
		}
		const hours =
			windowChoice === 'custom' && report.hours
				? { h_de: String(report.hours.from), h_a: String(report.hours.to) }
				: { h_de: null, h_a: null };
		for (const [name, value] of Object.entries({ ...viewParams, ...hours })) {
			if (value === null) {
				params.delete(name);
			} else {
				params.set(name, value);
			}
		}
		const query = params.toString();
		return query ? `?${query}` : page.url.pathname;
	}

	function setViewOption(apply: () => void) {
		apply();
		replaceState(tabHref(view), page.state);
	}

	async function selectTab(event: MouseEvent, key: TabKey) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
			return;
		}
		event.preventDefault();
		requestedTab = key;
		profileFocus = null;
		mapReveal = null;
		mapStop = null;
		replaceState(tabHref(key), page.state);
		await tick();
		if (tabsTop && tabsTop.getBoundingClientRect().top < 0) {
			tabsTop.scrollIntoView();
		}
	}

	function pickPeriod<T extends { n: number }>(periods: Record<Period, T>) {
		const compared = hasAfter && periods.after.n > 0;
		return {
			compared,
			current: compared ? periods.after : periods.before,
			before: periods.before,
			tag: {
				label: compared ? 'après' : 'avant',
				color: PERIOD_COLORS[compared ? 'after' : 'before'],
			},
			pending: !compared && hasAfter ? 'Pas encore de mesure « après »' : null,
		};
	}

	const dailyDomain = $derived.by((): [Date, Date] | undefined => {
		if (hasAfter || !firstDay || !lastDay) {
			return undefined;
		}
		const start = noonOf(ranges.after.from);
		const gap = (start.getTime() - noonOf(lastDay).getTime()) / 86_400_000;
		if (gap <= 0 || gap > 45) {
			return undefined;
		}
		return [new Date(`${firstDay}T00:00:00`), new Date(start.getTime() + 36 * 3_600_000)];
	});

	const annotations = $derived(
		hasAfter || dailyDomain
			? [
					{
						type: 'line' as const,
						x: new Date(`${ranges.after.from}T00:00:00`),
						label: ranges.after.from === report.reopeningDay ? 'Réouverture' : 'Début « après »',
						labelPlacement: hasAfter ? ('top-right' as const) : ('top-left' as const),
						props: {
							line: { class: 'stroke-gray-500 [stroke-dasharray:4_4]' },
							label: { class: 'fill-gray-600 text-xs' },
						},
					},
				]
			: [],
	);

	const delaySeries = $derived(
		report.delays.series.map((item) => ({
			key: item.key,
			label: item.label,
			color: SERIES_COLORS[item.key],
		})),
	);

	const delayDaily = $derived(
		report.delays.daily[timeWindow].map((row) => ({
			date: noonOf(row.day),
			...Object.fromEntries(
				report.delays.series.map((item) => [item.key, row[item.key]?.[metric] ?? null]),
			),
		})),
	);

	const beforeAfterSeries = $derived([
		{ key: 'before', label: `Avant (${rangeLabels.before})`, color: PERIOD_COLORS.before },
		...(hasAfter
			? [{ key: 'after', label: `Après (${rangeLabels.after})`, color: PERIOD_COLORS.after }]
			: []),
	]);

	const delayProfile = $derived.by(() => {
		const byHour = new Map(report.delays.hourly.map((row) => [row.hour, row]));
		return beforeAfterSeries.map((item) => ({
			...item,
			shortLabel: item.key === 'before' ? 'Avant' : 'Après',
			values: Array.from(
				{ length: 24 },
				(_, hour) => byHour.get(hour)?.[item.key as Period][metric] ?? null,
			),
		}));
	});

	function hourProfile(hourly: typeof report.crossings.hourly) {
		const byHour = new Map(hourly[crossingDirection].map((row) => [row.hour, row]));
		return beforeAfterSeries.map((item) => ({
			...item,
			shortLabel: item.key === 'before' ? 'Avant' : 'Après',
			values: Array.from(
				{ length: 24 },
				(_, hour) => byHour.get(hour)?.[item.key as Period][metric] ?? null,
			),
		}));
	}

	function heatmapRows(source: Pick<typeof report.crossings, 'heatmap' | 'baseline'>) {
		const baseline = source.baseline[crossingDirection];
		return source.heatmap[crossingDirection]
			.map((row) => {
				const refs = baseline[[0, 6].includes(noonOf(row.day).getDay()) ? 'weekend' : 'semaine'];
				return {
					day: row.day,
					hours: row.hours.map((cell, hour): HeatCell | null =>
						cell ? { ...cell, ref: refs[hour] } : null,
					),
				};
			})
			.reverse();
	}

	function cellDelta(cell: HeatCell): number | null {
		const value = cell[metric];
		const ref = cell.ref?.[metric] ?? null;
		return value === null || ref === null ? null : value - ref;
	}

	function heatCellDetail(cell: HeatCell, trips: string): string {
		const shift = (key: Metric, suffix = '') => {
			const delta = secondsDelta(cell[key], cell.ref?.[key] ?? null);
			return delta ? ` (${delta.text}${suffix})` : '';
		};
		return `${numberFormat.format(cell.n)} ${trips}, temps habituel ${formatDuration(cell.median)}${shift('median', ' par rapport à la période avant')}, 1 bus sur 10 au-delà de ${formatDuration(cell.p90)}${shift('p90')}`;
	}

	const delayPeriods = $derived(report.delays.periods[timeWindow]);
	const crossingPeriods = $derived(report.crossings.periods[timeWindow]);
	const approachCards = $derived([
		{
			key: 'east' as const,
			label: `${report.approach.stops.quay} → ${report.approach.stops.street}`,
			detail: 'par le quai de Saône puis la rue Grenette',
			planned: report.approach.planned.east,
		},
		{
			key: 'west' as const,
			label: `${report.approach.stops.street} → ${report.approach.stops.quay}`,
			detail: 'par la rue Grenette puis le quai de Saône',
			planned: report.approach.planned.west,
		},
	]);
	const totalBytes = $derived(report.days.reduce((sum, row) => sum + row.bytes, 0));
	const completeDays = $derived(report.days.filter((row) => row.complete));
	const averageDayBytes = $derived(
		completeDays.length > 0
			? completeDays.reduce((sum, row) => sum + row.bytes, 0) / completeDays.length
			: null,
	);
	const mapCells = $derived(report.cells[mapPeriod]);
	const shownPeriod = $derived<Period>(hasAfter ? mapPeriod : 'before');
	const relief = $derived(mapView === 'relief' && report.ridges.length > 0);
	const mapRidges = $derived(
		report.ridges.map((ridge) => ({
			key: ridge.key,
			line: ridge.line,
			headsign: ridge.headsign,
			points: ridge.points,
			stops: ridge.stops,
			stretchLead: ridge.stretchLead,
			values: ridge.values[shownPeriod],
		})),
	);
	const profileRoutes = $derived(
		report.profiles.map((route) => ({
			key: route.key,
			line: route.line,
			headsign: route.headsign,
			stops: route.stops,
			segments: route.segments[timeWindow],
			delays: route.delays[timeWindow],
			dwells: route.dwells[timeWindow],
		})),
	);
	const mapFocus = $derived.by(() => {
		const focus = profileFocus;
		const route = focus ? report.profiles.find((item) => item.key === focus.key) : undefined;
		if (!focus || !route) {
			return null;
		}
		const segment = focus.index === null ? null : (route.paths[focus.index] ?? null);
		return {
			route: route.paths,
			segment,
			stops:
				focus.index === null || !segment
					? []
					: [route.stops[focus.index], route.stops[focus.index + 1]],
		};
	});
	function revealOnMap(focus: ProfileFocus | null) {
		const index = focus?.index ?? null;
		const route = focus ? report.profiles.find((item) => item.key === focus.key) : undefined;
		mapReveal = index === null ? null : (route?.paths[index] ?? null);
	}
	const segment = $derived(report.segment);
	const segmentDaily = $derived(
		segment
			? segment.daily[timeWindow].map((row) => ({
					date: noonOf(row.day),
					planned: row.planned,
					actual: row.actual,
					actualP90: row.actualP90,
				}))
			: [],
	);

	let fromStop = $derived<number | null>(report.selectedStops.from);
	let toStop = $derived<number | null>(report.selectedStops.to);

	async function submitFilters() {
		await tick();
		(document.getElementById('tcl-filters') as HTMLFormElement | null)?.requestSubmit();
	}

	const arrivalOptions = $derived(
		fromStop === null
			? []
			: report.stopOptions.flatMap((group) => {
					const index = group.stops.findIndex((stop) => stop.id === fromStop);
					return index >= 0 && index < group.stops.length - 1
						? [{ ...group, stops: group.stops.slice(index + 1) }]
						: [];
				}),
	);

	function chooseFrom(id: number | null) {
		fromStop = id;
		if (
			toStop !== null &&
			!arrivalOptions.some((group) => group.stops.some((stop) => stop.id === toStop))
		) {
			toStop = null;
		}
		submitFilters();
	}

	function chooseTo(id: number | null) {
		toStop = id;
		submitFilters();
	}

	function followSegment(from: number, to: number) {
		fromStop = from;
		toStop = to;
		followingSegment = true;
		submitFilters();
	}

	function chooseWindow(key: WindowKey) {
		if (key === 'custom' && !report.hours) {
			windowChoice = key;
			submitFilters();
		} else {
			setViewOption(() => (windowChoice = key));
		}
	}

	function chooseHours(from: number, to: number) {
		hoursFrom = from;
		hoursTo = to;
		submitFilters();
	}

	function clearStops() {
		fromStop = null;
		toStop = null;
		submitFilters();
	}

	function chooseStop(id: number) {
		if (fromStop === null || toStop !== null) {
			fromStop = id;
			toStop = null;
		} else if (id !== fromStop) {
			toStop = id;
		}
		submitFilters();
	}
</script>

{#snippet pendingNotice(className: string)}
	{#if !hasAfter}
		<TclNotice label="Comparaison pas encore disponible" class={className}>
			<strong class="font-semibold text-gray-900">
				La comparaison commence le {longDayFormat.format(noonOf(ranges.after.from))}.
			</strong>
			Les chiffres décrivent pour l'instant la situation «&nbsp;avant&nbsp;»{firstDay
				? `, relevée depuis le ${longDayFormat.format(noonOf(firstDay))}`
				: ''}.
		</TclNotice>
	{/if}
{/snippet}

{#snippet mapToggles()}
	{#if report.ridges.length > 0}
		<TclToggle
			label="Vue de la carte"
			options={[
				{ key: 'squares', label: 'Carrés' },
				{ key: 'relief', label: 'Relief 3D' },
			]}
			value={mapView}
			onChange={(key) => setViewOption(() => (mapView = key as 'squares' | 'relief'))}
		/>
	{/if}
	<TclToggle
		label="Mesure affichée"
		options={[
			{ key: 'spent', label: 'Temps passé' },
			{ key: 'lost', label: 'Retard pris' },
		]}
		value={mapMetric}
		onChange={(key) => setViewOption(() => (mapMetric = key as 'spent' | 'lost'))}
	/>
	{#if hasAfter}
		<TclToggle
			label="Période affichée"
			options={[
				{ key: 'before', label: 'Avant', color: PERIOD_COLORS.before },
				{ key: 'after', label: 'Après', color: PERIOD_COLORS.after },
			]}
			value={mapPeriod}
			onChange={(key) => setViewOption(() => (mapPeriod = key as Period))}
		/>
	{/if}
{/snippet}

{#snippet crossingCards(
	source: Pick<typeof report.crossings, 'slotMinutes' | 'periods' | 'daily' | 'slots'>,
	cards: readonly {
		key: 'east' | 'west';
		label: string;
		detail: string;
		planned?: number | null;
	}[],
	entry: string,
	empty: string,
)}
	{@const step = source.slotMinutes / 60}
	<div class="grid gap-4 md:grid-cols-2 md:gap-6">
		{#each cards as card (card.key)}
			{@const crossing = pickPeriod(source.periods[timeWindow][card.key])}
			<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
				<h3 class="font-semibold text-gray-900">{card.label}</h3>
				<p class="text-xs text-gray-500">{capitalize(card.detail)}</p>
				<div class="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
					<span class="text-3xl font-semibold text-gray-900 tabular-nums">
						{formatDuration(crossing.current.median)}
					</span>
					<span class="inline-flex items-center gap-1 text-xs text-gray-600">
						<span class="size-2 rounded-[2px]" style:background={crossing.tag.color}></span>
						{crossing.tag.label} · {numberFormat.format(crossing.current.n)} bus
					</span>
					{#if card.planned != null}
						<span class="text-xs text-gray-600">· {formatDuration(card.planned)} prévues</span>
					{/if}
					{#if crossing.compared}
						{@const delta = secondsDelta(crossing.current.median, crossing.before.median)}
						<span class="text-xs text-gray-700">
							{delta?.tone === 'same' ? 'stable' : delta?.text} par rapport à avant ({formatDuration(
								crossing.before.median,
							)})
						</span>
					{/if}
				</div>
				<h4 class="mt-4 mb-1 text-sm font-medium text-gray-700">Jour par jour</h4>
				<TclLineChart
					data={source.daily[timeWindow][card.key].map((row) => ({
						date: noonOf(row.day),
						median: row.median,
						p90: row.p90,
					}))}
					x="date"
					series={[
						{ key: 'median', label: 'Temps habituel', color: NAVY },
						{ key: 'p90', label: '1 bus sur 10 au-delà', color: 'var(--chart-6)' },
					]}
					yFormat={formatClock}
					leftPadding={62}
					xFormat={formatDay}
					labelFormat={formatLongDay}
					{annotations}
					xDomain={dailyDomain}
					xTicks={5}
				/>
				<h4 class="mt-4 mb-1 text-sm font-medium text-gray-700">{entry}</h4>
				{#if source.slots[card.key].length === 0}
					<p class="p-4 text-sm text-gray-500">{empty}</p>
				{:else}
					<TclLineChart
						data={fillHours(source.slots[card.key], { before: null, after: null }, step)}
						x="hour"
						series={beforeAfterSeries}
						yFormat={formatClock}
						leftPadding={62}
						xFormat={formatHour}
						labelFormat={(value) =>
							`de ${formatSlot(Number(value))} à ${formatSlot(Number(value) + step)}`}
						pointRadius={2}
					/>
				{/if}
			</div>
		{/each}
	</div>
{/snippet}

{#snippet heatmapToggles(cards: readonly { key: 'east' | 'west'; label: string }[], slow: string)}
	<TclToggle
		label="Couleur des cases"
		options={[
			{ key: 'duration', label: 'Durée' },
			{ key: 'delta', label: 'Écart à avant' },
		]}
		value={colorMode}
		onChange={(key) => setViewOption(() => (colorMode = key as 'duration' | 'delta'))}
	/>
	<TclToggle
		label="Sens"
		options={cards.map(({ key, label }) => ({ key, label }))}
		value={crossingDirection}
		onChange={(key) => setViewOption(() => (crossingDirection = key as 'east' | 'west'))}
	/>
	<TclToggle
		label="Mesure affichée"
		options={[
			{ key: 'median', label: 'Temps habituel' },
			{ key: 'p90', label: capitalize(slow) },
		]}
		value={metric}
		onChange={(key) => setViewOption(() => (metric = key as Metric))}
	/>
{/snippet}

{#snippet durationHeatmap(
	source: Pick<typeof report.crossings, 'heatmap' | 'hourly' | 'baseline'>,
	scale: { bins: typeof CROSSING_BINS; neutral: Record<Metric, string>; delta: DeltaScale },
	words: { trips: string; slow: string; usual: string },
)}
	{@const delta = colorMode === 'delta'}
	<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
		<TclHeatmap
			rows={heatmapRows(source)}
			{metric}
			bins={delta ? scale.delta.bins : scale.bins[metric]}
			neutralColor={delta ? scale.delta.below.color : NEUTRAL}
			dividerDay={ranges.after.from}
			formatDay={(day) => shortDayFormat.format(noonOf(day))}
			formatDayShort={(day) => tinyDayFormat.format(noonOf(day))}
			formatValue={formatClock}
			profile={{
				title: `Profil d'une journée${hasAfter ? ', avant et après' : ''}`,
				series: hourProfile(source.hourly),
			}}
			metricLabels={{ median: 'temps habituel', p90: words.slow }}
			cellDetail={(cell) => heatCellDetail(cell, words.trips)}
			colorValue={delta ? cellDelta : undefined}
			faint={(cell) => cell.n < FAINT_SAMPLES}
		>
			{#snippet legend()}
				{#if delta}
					<TclMapLegend
						bins={scale.delta.bins}
						neutral={scale.delta.below.label}
						swatch={scale.delta.below.color}
						unit={`${metric === 'median' ? 'sur le temps habituel' : `sur les ${words.slow}`}, par rapport à la même heure avant`}
					/>
				{:else}
					<TclMapLegend
						bins={scale.bins[metric]}
						neutral={scale.neutral[metric]}
						unit={metric === 'median' ? `de ${words.usual}` : `pour les ${words.slow}`}
					/>
				{/if}
				<p class="mt-2 flex items-center gap-1.5 text-xs text-gray-700">
					<span
						class="size-3 shrink-0 rounded-[2px]"
						style:background="repeating-linear-gradient(135deg, #9ca3af 0 3px, #fff 3px 5px)"
					></span>
					Case hachurée : moins de {FAINT_SAMPLES}
					{words.trips} dans l'heure, valeur peu sûre
				</p>
			{/snippet}
		</TclHeatmap>
	</div>
{/snippet}

{#snippet metricToggle()}
	<TclToggle
		label="Mesure affichée"
		options={METRIC_OPTIONS}
		value={metric}
		onChange={(key) => setViewOption(() => (metric = key as Metric))}
	/>
{/snippet}

<div class="py-4 md:py-6">
	<header
		class="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 rounded-2xl bg-brand-navy px-5 py-4 text-white shadow-lg md:px-8 md:py-5"
	>
		<div class="min-w-0 flex-1 basis-96">
			<h1 class="text-2xl font-bold md:text-3xl">Suivi des retards TCL</h1>
			<p class="mt-1 hidden text-sm text-white/90 sm:block">
				Retards des bus et des trams, mesurés à partir des données temps réel du réseau.
			</p>
			<p class="mt-2 text-xs text-white/75">
				Relevés depuis le {firstDay ? dayFormat.format(noonOf(firstDay)) : '—'} · mis à jour le {formatTime(
					report.summaries.lastRunAt ?? report.lastComputedAt,
				)}
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if report.selection.lines?.length === 1}
				<a
					href={resolve('/suivi-retard-tcl/lignes/[ligne]', { ligne: report.selection.lines[0] })}
					class="inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20"
					>Fiche de la ligne {report.selection.lines[0]} →</a
				>
			{:else}
				<a
					href={resolve('/suivi-retard-tcl/lignes')}
					class="inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20"
					>Fiches des lignes →</a
				>
			{/if}
			<a
				href={resolve('/suivi-retard-tcl/direct')}
				class="inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20"
				>Carte en direct →</a
			>
		</div>
	</header>

	<div bind:this={tabsTop} class="scroll-mt-11 md:scroll-mt-16"></div>
	<div
		bind:clientHeight={barHeight}
		data-loading={navigating.to?.url.pathname === page.url.pathname ? '' : undefined}
		class={[
			'sticky top-11 z-20 -mx-4 mb-6 border-y border-gray-200 bg-white/95 backdrop-blur sm:-mx-6 md:top-16 lg:mx-0 lg:rounded-xl lg:border lg:shadow-sm',
			'filters-bar',
			view === 'carte' && 'band',
		]}
	>
		<nav
			aria-label="Vues de la page"
			class="flex overflow-x-auto px-1 [scrollbar-width:none] lg:px-2"
		>
			{#each tabs as item (item.key)}
				<a
					href={tabHref(item.key)}
					aria-current={view === item.key ? 'page' : undefined}
					class={[
						'inline-flex h-11 shrink-0 items-center border-b-2 px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none focus-visible:ring-inset',
						view === item.key
							? 'border-brand-navy font-semibold text-brand-navy'
							: 'border-transparent font-medium text-gray-600 hover:text-gray-900',
					]}
					onclickcapture={(event) => selectTab(event, item.key)}
				>
					<span class="sm:hidden">{item.short}</span>
					<span class="hidden sm:inline">{item.label}</span>
				</a>
			{/each}
		</nav>
		<div class="border-t border-gray-100 px-3 py-2">
			<div class="flex items-center gap-2 sm:hidden">
				<button
					type="button"
					class="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-left text-sm text-gray-900"
					aria-expanded={filtersOpen}
					aria-controls="tcl-filters"
					onclick={() => (filtersOpen = !filtersOpen)}
				>
					<SlidersHorizontal class="size-4 shrink-0 text-gray-500" />
					<span class="truncate">
						{view === 'grenette' ? report.linesLabel : report.selection.label} · {windowOptions.find(
							(item) => item.key === timeWindow,
						)?.label}{report.dayType === 'semaine'
							? ' · lun.–ven.'
							: report.dayType === 'weekend'
								? ' · week-end'
								: ''}
					</span>
					<ChevronDown
						class={[
							'ml-auto size-4 shrink-0 text-gray-500 transition-transform',
							filtersOpen && 'rotate-180',
						]}
					/>
				</button>
				{@render pendingNotice('')}
			</div>
			<form
				id="tcl-filters"
				method="get"
				class={[
					filtersOpen ? 'mt-2 flex' : 'hidden',
					'flex-col items-start gap-2 sm:mt-0 sm:flex sm:flex-row sm:flex-wrap sm:items-center',
				]}
				data-sveltekit-noscroll
				data-sveltekit-keepfocus
			>
				{#if view !== 'ensemble'}
					<input type="hidden" name="vue" value={view} />
				{/if}
				{#if fromStop !== null}
					<input type="hidden" name="de" value={fromStop} />
				{/if}
				{#if toStop !== null}
					<input type="hidden" name="a" value={toStop} />
				{/if}
				{#each Object.entries(viewParams) as [name, value] (name)}
					{#if value !== null}
						<input type="hidden" {name} {value} />
					{/if}
				{/each}
				<TclLineSelect
					groups={report.groups}
					grenette={report.grenette}
					selected={report.selection.lines === null ? null : [...report.selection.lines]}
					colors={data.colors}
					grenetteOnly={view === 'grenette'}
				/>
				{#if report.selection.lines !== null && view !== 'grenette'}
					<span class="relative inline-flex max-w-full">
						<select
							name="sens"
							aria-label="Sens de circulation"
							class={SELECT}
							value={directionParam}
							onchange={(event) => event.currentTarget.form?.requestSubmit()}
						>
							<option value="">Les deux sens</option>
							{#each report.directionOptions as option (option.value)}
								<option value={option.value}>{capitalize(option.label)}</option>
							{/each}
						</select>
						<ChevronDown
							class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-gray-500"
						/>
					</span>
				{:else if page.url.searchParams.has('sens')}
					<input type="hidden" name="sens" value={directionParam} />
				{/if}
				<TclPeriodSelect {ranges} pinned={pinnedDates} {hasAfter} colors={PERIOD_COLORS} />
				<span class="relative inline-flex max-w-full">
					<select
						name="jours"
						aria-label="Jours pris en compte"
						class={SELECT}
						value={report.dayType ?? ''}
						onchange={(event) => event.currentTarget.form?.requestSubmit()}
					>
						<option value="">Tous les jours</option>
						<option value="semaine">Lundi au vendredi</option>
						<option value="weekend">Week-end</option>
					</select>
					<ChevronDown
						class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-gray-500"
					/>
				</span>
				{@render pendingNotice('hidden sm:inline-flex')}
				<TclToggle
					label="Plage horaire"
					options={windowOptions}
					value={windowChoice}
					onChange={(key) => chooseWindow(key as WindowKey)}
				/>
				{#if windowChoice === 'custom'}
					<span class="inline-flex items-center gap-1.5 text-sm text-gray-700">
						de
						<span class="relative inline-flex">
							<select
								name="h_de"
								aria-label="Heure de début"
								class={SELECT}
								value={hoursFrom}
								onchange={(event) => {
									const from = Number(event.currentTarget.value);
									chooseHours(from, Math.max(hoursTo, from + 1));
								}}
							>
								{#each HOURS as hour (hour)}
									<option value={hour}>{hour} h</option>
								{/each}
							</select>
							<ChevronDown
								class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-gray-500"
							/>
						</span>
						à
						<span class="relative inline-flex">
							<select
								name="h_a"
								aria-label="Heure de fin"
								class={SELECT}
								value={hoursTo}
								onchange={(event) => {
									const to = Number(event.currentTarget.value);
									chooseHours(Math.min(hoursFrom, to - 1), to);
								}}
							>
								{#each HOURS as hour (hour)}
									<option value={hour + 1}>{hour + 1} h</option>
								{/each}
							</select>
							<ChevronDown
								class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-gray-500"
							/>
						</span>
					</span>
				{/if}
				<noscript><button type="submit" class="text-sm underline">Afficher</button></noscript>
			</form>
		</div>
	</div>

	{#if view === 'ensemble'}
		{@const delay = pickPeriod(delayPeriods)}
		<div class="mb-10 grid grid-cols-2 gap-3 lg:grid-cols-4">
			<TclStat
				label="Retard habituel"
				value={formatMinutes(delay.current.median)}
				period={delay.tag}
				reference={delay.compared ? formatMinutes(delay.before.median) : null}
				delta={delay.compared ? minutesDelta(delay.current.median, delay.before.median) : null}
				pending={delay.pending}
				note="La moitié des véhicules ont moins de retard."
			/>
			<TclStat
				label="Gros retards"
				value={formatMinutes(delay.current.p90)}
				period={delay.tag}
				reference={delay.compared ? formatMinutes(delay.before.p90) : null}
				delta={delay.compared ? minutesDelta(delay.current.p90, delay.before.p90) : null}
				pending={delay.pending}
				note="1 véhicule sur 10 dépasse ce retard."
			/>
			{#if showCrossings}
				{#each DIRECTIONS as direction (direction.key)}
					{@const crossing = pickPeriod(crossingPeriods[direction.key])}
					<TclStat
						label={`Traversée ${direction.label}`}
						value={formatDuration(crossing.current.median)}
						period={crossing.tag}
						reference={crossing.compared ? formatDuration(crossing.before.median) : null}
						delta={crossing.compared
							? secondsDelta(crossing.current.median, crossing.before.median)
							: null}
						pending={crossing.pending}
						note={`Temps habituel pour parcourir la rue Grenette, ${numberFormat.format(crossing.current.n)} bus mesurés.`}
					/>
				{/each}
			{:else}
				<TclStat
					label="Positions analysées"
					value={numberFormat.format(delayPeriods.before.n + delayPeriods.after.n)}
					note={capitalize(windowLabel)}
				/>
				<TclStat
					label="Jours de relevés"
					value={numberFormat.format(report.days.length)}
					note={`Dont ${completeDays.length} complet${completeDays.length > 1 ? 's' : ''}.`}
				/>
			{/if}
		</div>

		<TclSection title="Jour par jour">
			{#snippet intro()}
				<p>
					Si l'écart avec les autres lignes se creuse après la réouverture, elle en est la cause
					probable.
				</p>
			{/snippet}
			{#snippet actions()}
				{@render metricToggle()}
			{/snippet}
			{#snippet explain()}
				<p>
					Chaque point est le {metricLabel} de la journée, {windowLabel}. Les autres lignes fortes
					et les trams servent de témoins : ils subissent les mêmes aléas (Fête des Lumières,
					vacances, météo, grève) sans passer par la rue Grenette.
				</p>
				<p>
					Le retard est celui que TCL annonce pour chaque véhicule dans son flux temps réel (champ
					<code>Delay</code> du format SIRI), c'est-à-dire son écart à l'horaire publié. Il est relevé
					toutes les 30 secondes pour chaque véhicule en circulation.
				</p>
				<p>
					La médiane coupe ces valeurs en deux : la moitié des véhicules ont moins de retard,
					l'autre moitié plus. Les «&nbsp;gros retards&nbsp;» sont le 90<sup>e</sup> centile : 1 véhicule
					sur 10 fait pire. Les véhicules encore à leur terminus de départ ne sont pas comptés, car ils
					attendent souvent l'heure.
				</p>
			{/snippet}
			<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
				{#if delayDaily.length === 0}
					<p class="p-6 text-sm text-gray-500">Aucune donnée pour l'instant.</p>
				{:else}
					<TclLineChart
						data={delayDaily}
						x="date"
						series={delaySeries}
						yFormat={(value) => formatMinutes(value)}
						xFormat={formatDay}
						labelFormat={formatLongDay}
						{annotations}
						xDomain={dailyDomain}
						xTicks={6}
						class="aspect-auto h-[260px] w-full md:h-[300px]"
					/>
				{/if}
			</div>
		</TclSection>

		<TclSection title="Heure par heure">
			{#snippet intro()}
				<p>
					Une ligne par jour, une case par heure : plus la case est foncée, plus le retard est fort.
				</p>
			{/snippet}
			{#snippet actions()}
				{@render metricToggle()}
			{/snippet}
			{#snippet explain()}
				<p>
					Chaque case regroupe toutes les positions relevées pendant l'heure pour {report.selection
						.label}. Une case vide correspond à une heure sans service ou sans relevé. Le trait
					horizontal sépare les jours «&nbsp;après&nbsp;» de ceux qui les précèdent.
				</p>
				<p>
					Le profil horaire additionne tous les jours de chaque période : il montre à quelle heure
					les retards apparaissent en temps normal, et si la réouverture les déplace.
				</p>
			{/snippet}
			<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
				<TclHeatmap
					rows={[...report.delays.heatmap].reverse()}
					{metric}
					bins={HEATMAP_BINS[metric]}
					neutralColor={NEUTRAL}
					dividerDay={ranges.after.from}
					formatDay={(day) => shortDayFormat.format(noonOf(day))}
					formatDayShort={(day) => tinyDayFormat.format(noonOf(day))}
					formatValue={(value) => formatMinutes(value)}
					profile={{
						title: `Profil d'une journée${hasAfter ? ', avant et après' : ''}`,
						series: delayProfile,
					}}
				>
					{#snippet legend()}
						<TclMapLegend
							bins={HEATMAP_BINS[metric]}
							neutral={`moins de ${HEATMAP_BINS[metric][0].min} min`}
							unit={metric === 'median' ? 'de retard habituel' : 'pour les gros retards'}
						/>
					{/snippet}
				</TclHeatmap>
			</div>
		</TclSection>
	{:else if view === 'grenette'}
		<TclSection title="Traversée de la rue Grenette">
			{#snippet intro()}
				<p>
					Temps mis par les bus pour parcourir les 250 m de la rue, hors arrêts, dans chaque sens.
				</p>
			{/snippet}
			{#snippet explain()}
				<p>
					Le temps est mesuré entre deux lignes tracées en travers de la rue, l'une côté quai
					Saint-Antoine, l'autre côté rue de la République. Les arrêts Terrasses Presqu'île et
					Cordeliers sont en dehors de ce tronçon : l'attente aux arrêts n'est pas comptée.
					{numberFormat.format(report.crossings.total)} traversées mesurées en tout.
				</p>
				<p>
					Une traversée est comptée quand un même bus franchit une ligne puis l'autre, à moins de 20
					minutes d'intervalle. L'heure de franchissement de chaque ligne est interpolée entre les
					deux positions GPS qui l'encadrent, relevées à environ 30 secondes d'écart.
				</p>
				<p>
					Le temps habituel est la médiane du jour, la traversée du milieu ; 1 bus sur 10 met plus
					que le second trait. Le profil horaire regroupe les traversées par tranche de
					{report.crossings.slotMinutes} minutes selon l'heure d'entrée dans la rue, et ne montre une
					tranche que si elle compte au moins 3 traversées. Les tranches passent à 15 minutes dès que
					chaque période compte assez de traversées, à 30 ou 60 minutes sinon.
				</p>
			{/snippet}
			{@render crossingCards(
				report.crossings,
				DIRECTIONS,
				'Selon l’heure d’entrée dans la rue',
				'Pas encore assez de traversées.',
			)}
		</TclSection>

		<TclSection title="Traversée heure par heure">
			{#snippet intro()}
				<p>
					Une ligne par jour, une case par heure : {colorMode === 'delta'
						? 'en rouge, les bus ont mis plus de temps qu’avant à la même heure ; en bleu, moins.'
						: 'plus la case est foncée, plus les bus ont mis de temps à parcourir la rue.'}
				</p>
			{/snippet}
			{#snippet actions()}
				{@render heatmapToggles(DIRECTIONS, 'traversées lentes')}
			{/snippet}
			{#snippet explain()}
				<p>
					Chaque case regroupe les traversées commencées pendant l'heure, toutes lignes confondues.
					Elle montre le temps habituel (médiane) ou celui des traversées lentes, dépassé par 1 bus
					sur 10. Une case vide correspond à une heure avec moins de 3 traversées. Le trait
					horizontal sépare les jours «&nbsp;après&nbsp;» de ceux qui les précèdent.
				</p>
				<p>
					En mode «&nbsp;Écart à avant&nbsp;», chaque case est comparée à la même heure de la
					période «&nbsp;avant&nbsp;» ({rangeLabels.before}), en semaine ou le week-end selon le
					jour. Les jours d'avant restent proches du gris, sauf incident ; un ralentissement après
					la réouverture apparaît en rouge, aux heures où il se produit.
				</p>
				<p>
					Une case hachurée compte moins de {FAINT_SAMPLES} traversées : son temps, et donc son écart,
					peut venir du hasard.
				</p>
				<p>
					Le profil horaire regroupe tous les jours de chaque période : il montre à quelle heure la
					traversée s'allonge en temps normal, et si la réouverture aux voitures change ce profil.
				</p>
			{/snippet}
			{@render durationHeatmap(
				report.crossings,
				{
					bins: CROSSING_BINS,
					neutral: { median: 'moins de 60 s', p90: 'moins de 90 s' },
					delta: CROSSING_DELTA,
				},
				{ trips: 'traversées', slow: 'traversées lentes', usual: 'traversée habituelle' },
			)}
		</TclSection>

		{#if report.approach.total > 0}
			<TclSection
				title={`De ${report.approach.stops.quay} à ${report.approach.stops.street}, quai compris`}
			>
				{#snippet intro()}
					<p>
						Temps de parcours des bus entre les arrêts {report.approach.stops.quay} et
						{report.approach.stops.street}, arrêt intermédiaire compris. Il compte aussi le temps
						passé sur le quai, là où un bouchon de la rue Grenette remonterait.
					</p>
				{/snippet}
				{#snippet explain()}
					<p>
						Le temps est mesuré sur la trajectoire GPS des bus des lignes
						{report.approach.lines.join(', ')}, du moment où un bus quitte l'arrêt
						{report.approach.stops.quay} (la dernière position à moins de 40 m de l'arrêt) jusqu'à son
						arrivée à l'arrêt {report.approach.stops.street}, ou l'inverse. L'arrêt au départ n'est
						pas compté, celui à l'arrêt intermédiaire l'est. {numberFormat.format(
							report.approach.total,
						)} trajets mesurés en tout.
					</p>
					<p>
						Comme la traversée, cette mesure ne dépend pas des horaires publiés : elle est
						recalculée pour chaque jour dont les positions sont conservées.
					</p>
					<p>
						Cette mesure complète la traversée des 250 m de la rue : si un bouchon remonte sur le
						quai, il allonge ce trajet sans allonger la traversée elle-même.
					</p>
					<p>
						Le temps prévu est la médiane des temps entre ces deux arrêts dans l'horaire en vigueur
						; les horaires publiés sont arrondis à la minute. Le profil horaire suit les mêmes
						règles que celui de la traversée, par tranche de {report.approach.slotMinutes} minutes selon
						l'heure de passage au premier arrêt.
					</p>
				{/snippet}
				{@render crossingCards(
					report.approach,
					approachCards,
					'Selon l’heure de passage au premier arrêt',
					'Pas encore assez de trajets.',
				)}
			</TclSection>

			<TclSection
				title={`De ${report.approach.stops.quay} à ${report.approach.stops.street}, heure par heure`}
			>
				{#snippet intro()}
					<p>
						Une ligne par jour, une case par heure : {colorMode === 'delta'
							? 'en rouge, les bus ont mis plus de temps qu’avant à la même heure ; en bleu, moins.'
							: 'plus la case est foncée, plus les bus ont mis de temps à aller d’un arrêt à l’autre, quai compris.'}
					</p>
				{/snippet}
				{#snippet actions()}
					{@render heatmapToggles(approachCards, 'trajets lents')}
				{/snippet}
				{#snippet explain()}
					<p>
						Chaque case regroupe les trajets commencés au premier arrêt pendant l'heure, toutes
						lignes confondues. Elle montre le temps habituel (médiane) ou celui des trajets lents,
						dépassé par 1 bus sur 10. Une case vide correspond à une heure avec moins de 3 trajets.
						Le trait horizontal sépare les jours «&nbsp;après&nbsp;» de ceux qui les précèdent.
					</p>
					<p>
						Les deux sens n'ont pas le même temps prévu ({formatDuration(
							report.approach.planned.east,
						)} vers {report.approach.stops.street}, {formatDuration(report.approach.planned.west)} vers
						{report.approach.stops.quay}) : en mode «&nbsp;Durée&nbsp;», les couleurs se comparent
						d'un jour à l'autre dans un même sens. Le mode «&nbsp;Écart à avant&nbsp;» compare
						chaque case à la même heure de la période «&nbsp;avant&nbsp;» ({rangeLabels.before}), en
						semaine ou le week-end selon le jour, et efface cette différence entre les sens.
					</p>
					<p>
						Une case hachurée compte moins de {FAINT_SAMPLES} trajets : son temps, et donc son écart,
						peut venir du hasard.
					</p>
				{/snippet}
				{@render durationHeatmap(
					report.approach,
					{
						bins: APPROACH_BINS,
						neutral: { median: 'moins de 3 min', p90: 'moins de 4 min' },
						delta: APPROACH_DELTA,
					},
					{ trips: 'trajets', slow: 'trajets lents', usual: 'trajet habituel' },
				)}
			</TclSection>
		{/if}

		<div
			class="mb-10 max-w-3xl rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm leading-relaxed text-gray-700"
		>
			<h2 class="flex flex-wrap items-center gap-2 font-semibold text-gray-900">
				Pourquoi suivre la rue Grenette
				<span class="rounded-full bg-brand-navy px-2.5 py-0.5 text-xs font-medium text-white">
					{countdown}
				</span>
			</h2>
			<p class="mt-1">
				Réservée aux bus, aux vélos et aux piétons depuis juin 2025, la rue
				{daysToReopening > 0 ? 'rouvre' : 'a rouvert'} aux voitures le {fullDayFormat.format(
					reopening,
				)}. Comparer les temps des lignes {report.grenette.join(', ')} avant et après cette date dira
				si les bus y perdent du temps.
			</p>
		</div>
	{:else if view === 'carte'}
		<div class="bleed">
			<TclSection title="Où les véhicules perdent du temps">
				{#snippet intro()}
					<p>
						{#if relief}
							{mapMetric === 'spent'
								? 'Plus le relief est haut le long d’une ligne, plus les véhicules y passent de temps.'
								: 'Plus le relief est haut le long d’une ligne, plus les véhicules y prennent de retard sur l’horaire.'}
						{:else}
							{mapMetric === 'spent'
								? 'Sur la carte, plus un carré est foncé, plus les véhicules y passent de temps.'
								: 'Sur la carte, plus un carré est foncé, plus les véhicules y prennent de retard sur l’horaire.'}
						{/if}
						{#if report.profiles.length > 0}
							Les graphiques donnent le temps entre deux arrêts : survolez une barre ou un arrêt, la
							carte et les graphiques se répondent. Cliquez deux arrêts sur la carte pour mesurer le
							trajet entre eux.
						{:else if report.showRoutes}
							Cliquez sur deux arrêts (points blancs) pour mesurer le trajet entre eux.
						{:else}
							Choisissez une ou plusieurs lignes pour voir leur tracé et leurs arrêts.
						{/if}
					</p>
				{/snippet}
				{#snippet explain()}
					<p>
						Chaque carré mesure environ 100 m. «&nbsp;Temps passé&nbsp;» est le temps moyen qu'un
						véhicule y reste : cette mesure ne dépend que des positions GPS et reste comparable si
						SYTRAL modifie ses horaires. «&nbsp;Retard pris&nbsp;» est l'augmentation moyenne du
						retard pendant la traversée du carré ; gris : le véhicule n'en prend pas, ou en regagne.
						Cette mesure dépend de l'horaire publié : si SYTRAL ajoute du temps prévu sur un
						tronçon, le retard pris y baisse même si les bus roulent aussi lentement.
					</p>
					<p>
						Le retard annoncé par TCL est calculé par rapport à un horaire qui ne donne une heure
						qu'aux arrêts : il monte pendant qu'un véhicule est à l'arrêt et redescend quand il
						roule, même s'il respecte parfaitement l'horaire. Un carré qui contient un arrêt prend
						donc souvent du retard que le carré suivant regagne : comparez un même carré d'une
						période à l'autre plutôt que deux carrés voisins.
					</p>
					<p>
						Les positions d'un véhicule sont relevées toutes les 30 secondes environ. Chaque
						intervalle entre deux positions est attribué au carré situé à mi-chemin, avec sa durée
						et la variation du retard annoncé. Toutes les heures de la période
						{hasAfter ? (mapPeriod === 'before' ? '« avant »' : '« après »') : '« avant »'}
						({rangeLabels[hasAfter ? mapPeriod : 'before']}) sont additionnées : la plage horaire
						des filtres ne s'applique pas aux carrés, seulement aux graphiques. Le choix des jours,
						lui, s'applique aux deux.
					</p>
					<p>
						Le temps passé dépend aussi de la longueur du trajet dans le carré : un bus qui en coupe
						un coin y reste moins longtemps. Il se compare donc d'une période à l'autre pour un même
						carré, pas d'un carré à l'autre.
					</p>
					{#if report.ridges.length > 0}
						<p>
							La vue «&nbsp;Relief 3D&nbsp;» reprend les deux mesures le long du tracé de chaque
							ligne, par pas de 25 m et pour chaque sens. La durée et la variation du retard entre
							deux positions sont réparties sur la portion de tracé parcourue entre elles : un
							véhicule à l'arrêt concentre son temps là où il se trouve, un véhicule qui roule
							l'étale sur 100 à 250 m. La hauteur donne la valeur moyenne par passage, ramenée à 100
							m de tracé, et le relief reste à plat sous le premier seuil de la légende. Le retard
							pris y est moyenné sur chaque tronçon, de l'approche d'un arrêt à l'approche du
							suivant : le retard qui monte pendant l'arrêt et celui regagné en roulant s'y
							annulent, et il ne reste que le retard réellement pris sur le tronçon. Seul le
							parcours le plus fréquent de chaque ligne est mesuré, et les 150 m qui précèdent ou
							suivent un terminus sont ignorés car les véhicules y attendent leur départ. Les jours
							sans relevé le long du tracé reprennent les carrés de 100 m.
						</p>
					{/if}
					<p>
						Avec un sens choisi dans les filtres, seuls les passages des véhicules qui roulent dans
						ce sens sont comptés, et seuls le tracé et les arrêts de ce sens sont affichés. Avec
						plusieurs lignes, le sens se choisit par orientation : «&nbsp;vers l'est&nbsp;» retient,
						pour chaque ligne, le sens dont le terminus d'arrivée est plus à l'est que celui de
						départ, et de même pour les trois autres orientations.
					</p>
					<p>
						Un carré ou un tronçon du relief n'apparaît que s'il a été traversé au moins
						{report.minJourneys} fois. Survolez-le pour voir ses deux valeurs et le nombre de passages.
					</p>
				{/snippet}
				<div
					class={[report.profiles.length > 0 && 'split']}
					style:--bar={barHeight > 0 ? `${barHeight}px` : null}
					style:--rows={report.profiles.length}
				>
					<div bind:this={mapDock} class="dock scroll-mt-40">
						<div class="mb-2 flex flex-wrap items-center gap-2">
							{@render mapToggles()}
						</div>
						{#if report.showRoutes && fromStop !== null}
							<div
								class="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm text-gray-800"
								aria-live="polite"
							>
								{#if segment}
									{@const trip = pickPeriod(segment.periods[timeWindow])}
									<span class="font-medium">{segment.from.name} → {segment.to.name}</span>
									<span class="tabular-nums">{formatDuration(trip.current.actual)}</span>
									<a href="#trajet" class="font-medium text-brand-navy underline"
										>Voir le détail ↓</a
									>
								{:else}
									<span>
										Départ :
										<span class="font-medium">
											{report.stops.find((stop) => stop.id === fromStop)?.name ?? fromStop}
										</span>. Cliquez l'arrêt d'arrivée.
									</span>
								{/if}
								<button type="button" class="ml-auto underline" onclick={clearStops}>Effacer</button
								>
							</div>
						{/if}
						<div class="map isolate overflow-hidden rounded-xl border border-gray-200 shadow-xs">
							<TclDelayMap
								cells={report.cells[shownPeriod]}
								cellSize={report.cell}
								bins={mapMetric === 'spent' ? SPENT_BINS : MAP_BINS}
								neutralColor={NEUTRAL}
								metric={mapMetric}
								routes={report.routes}
								fitKey={report.selection.key}
								stops={report.stops}
								{fromStop}
								{toStop}
								focus={mapFocus}
								reveal={mapReveal}
								{relief}
								ridges={mapRidges}
								groundColor={RELIEF_GROUND}
								fullscreenContainer={mapDock}
								onStopClick={chooseStop}
								onStopHover={(id) => (mapStop = id)}
							/>
						</div>
						<TclMapLegend {...mapLegend(mapMetric, relief)} />
						{#if mapCells.length === 0}
							<p class="mt-2 text-sm text-gray-500">Pas encore de données pour cette période.</p>
						{/if}
					</div>

					{#if report.profiles.length > 0}
						<div class="profiles mt-8">
							<div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
								<div class="min-w-0">
									<div class="flex items-center gap-1">
										<h3 class="font-semibold text-gray-900 md:text-lg">
											Arrêt par arrêt, le long de chaque ligne
										</h3>
										<TclInfo title="Comment lire ce graphique">
											<p>
												Chaque trajet suit le parcours le plus fréquent de la ligne dans les
												horaires théoriques, {windowLabel}. Les arrêts sont espacés régulièrement,
												quelle que soit la distance qui les sépare. L'échelle des temps entre arrêts
												est la même pour tous les trajets ; celle du retard s'adapte à chaque
												trajet.
											</p>
											<p>
												Le temps réel est la médiane des temps mesurés par GPS entre les passages à
												deux arrêts consécutifs, temps passé au premier arrêt compris. Le temps
												prévu est la médiane des temps de l'horaire pour les mêmes courses. Le
												retard à un arrêt est la médiane de l'écart entre l'heure de passage mesurée
												et l'heure prévue.
											</p>
											<p>
												La base grise d'une barre est le temps moyen passé à moins de 40 m de
												l'arrêt de départ du tronçon : approche, arrêt et redémarrage. Un feu ou un
												bouchon dans ce rayon y compte aussi, et l'horaire ne donne pas de temps
												prévu à l'arrêt. Chaque position relevée dans le rayon compte pour la durée
												qui la sépare de la suivante, car un véhicule immobile ne renvoie pas
												toujours de nouvelle position. La mesure ne vaut donc qu'en moyenne : elle
												apparaît à partir de 10 passages, hors terminus, et un intervalle de plus de
												10 minutes sans nouvelle position n'est pas compté.
											</p>
											<p>
												Les horaires publiés sont arrondis à la minute : sur un seul tronçon, un
												écart de moins de 30 secondes peut venir de cet arrondi. Ce sont les écarts
												qui se répètent sur plusieurs tronçons de suite qui comptent.
											</p>
											<p>
												Le premier tronçon n'est pas mesuré, car les véhicules attendent l'heure au
												terminus avant de partir. Un tronçon apparaît à partir de 3 trajets mesurés.
												Une barre coupée d'un trait blanc dépasse l'échelle.
											</p>
										</TclInfo>
									</div>
								</div>
								<div class="stacked flex flex-wrap items-center gap-2">
									{@render mapToggles()}
								</div>
							</div>
							<div class="mt-3">
								<TclRouteProfiles
									routes={profileRoutes}
									mode={mapMetric}
									period={shownPeriod}
									compare={hasAfter}
									colors={PERIOD_COLORS}
									labels={rangeLabels}
									format={formatDuration}
									{fromStop}
									{toStop}
									markedStop={mapStop}
									stretch={{
										from: report.approach.stops.quay,
										to: report.approach.stops.street,
										label: 'Grenette',
									}}
									locate={!docked.current}
									stickyLegend={docked.current}
									topLimit={() => barHeight + 64}
									onFocus={(focus) => (profileFocus = focus)}
									onPin={revealOnMap}
									onSelect={followSegment}
									onLocate={() => mapDock?.scrollIntoView({ behavior: 'smooth' })}
								/>
							</div>
						</div>
					{:else if report.showRoutes}
						<p class="mt-6 text-sm text-gray-500">
							Pas encore assez de passages mesurés aux arrêts pour tracer le détail arrêt par arrêt.
						</p>
					{/if}
				</div>
			</TclSection>

			{#if report.selection.lines !== null}
				<TclSection id="trajet" title="Temps de parcours entre deux arrêts">
					{#snippet intro()}
						<p>
							Choisissez un départ puis une arrivée, ici ou sur la carte, pour comparer le temps
							prévu et le temps réel.
						</p>
					{/snippet}
					{#snippet explain()}
						<p>
							Le temps prévu vient des horaires théoriques que SYTRAL Mobilités publie au format
							GTFS sur data.gouv.fr, rechargés chaque jour. Le temps réel vient des positions GPS :
							un véhicule passe à un arrêt au moment où sa trajectoire en est la plus proche, à
							moins de 40 m, par interpolation entre deux positions.
						</p>
						<p>
							Chaque course du flux temps réel est rattachée à la course correspondante des horaires
							théoriques, par son identifiant quand l'heure prévue annoncée concorde, sinon par
							l'arrêt et l'heure prévue qu'elle annonce. Le retard pris entre les deux arrêts est le
							temps réel moins le temps prévu, calculé pour chaque course.
						</p>
						<p>
							La liste des arrivées ne propose que les arrêts situés après le départ sur la même
							ligne et dans le même sens.
						</p>
					{/snippet}
					{#if report.stopOptions.length === 0}
						<p class="rounded-xl bg-gray-50 p-4 text-sm text-gray-600">
							{report.gtfs.trips === 0
								? 'Les horaires théoriques (GTFS) ne sont pas encore chargés.'
								: 'Pas encore de passages mesurés pour cette sélection.'}
						</p>
					{:else}
						<div class="mb-4 flex flex-wrap items-center gap-2 text-sm text-gray-700">
							<TclStopSelect
								label="Départ"
								color="#1e3a8a"
								groups={report.stopOptions}
								value={fromStop}
								onChange={chooseFrom}
							/>
							<TclStopSelect
								label="Arrivée"
								color="#f54900"
								groups={arrivalOptions}
								value={toStop}
								placeholder={fromStop === null ? 'Choisir d’abord le départ' : 'Choisir un arrêt'}
								onChange={chooseTo}
							/>
						</div>
						{#if segment}
							{@const trip = pickPeriod(segment.periods[timeWindow])}
							<h3 class="mb-3 font-semibold text-gray-900">
								{segment.from.name} → {segment.to.name}
								<span class="text-sm font-normal text-gray-500">
									{segment.lines.length > 0 ? `(${segment.lines.join(', ')})` : ''}
								</span>
							</h3>
							{#if trip.current.n + trip.before.n === 0}
								<p class="rounded-xl bg-gray-50 p-4 text-sm text-gray-600">
									Aucune course mesurée entre ces deux arrêts sur la plage choisie.
								</p>
							{:else}
								<div class="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
									<TclStat
										label="Temps prévu"
										value={formatDuration(trip.current.planned)}
										period={trip.tag}
										note={`D'après les horaires, ${numberFormat.format(trip.current.n)} trajets mesurés.`}
									/>
									<TclStat
										label="Temps réel habituel"
										value={formatDuration(trip.current.actual)}
										period={trip.tag}
										reference={trip.compared ? formatDuration(trip.before.actual) : null}
										delta={trip.compared
											? secondsDelta(trip.current.actual, trip.before.actual)
											: null}
										pending={trip.pending}
										note="La moitié des trajets sont plus rapides."
									/>
									<TclStat
										label="Trajets les plus lents"
										value={formatDuration(trip.current.actualP90)}
										period={trip.tag}
										reference={trip.compared ? formatDuration(trip.before.actualP90) : null}
										delta={trip.compared
											? secondsDelta(trip.current.actualP90, trip.before.actualP90)
											: null}
										pending={trip.pending}
										note="1 trajet sur 10 dépasse ce temps."
									/>
									<TclStat
										label="Retard pris entre les deux"
										value={formatDuration(trip.current.lost)}
										period={trip.tag}
										reference={trip.compared ? formatDuration(trip.before.lost) : null}
										delta={trip.compared ? secondsDelta(trip.current.lost, trip.before.lost) : null}
										pending={trip.pending}
										note={`Retard au départ ${formatDuration(trip.current.delayFrom)}, à l'arrivée ${formatDuration(trip.current.delayTo)}.`}
									/>
								</div>
								<div class="grid gap-4 md:grid-cols-2 md:gap-6">
									<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
										<h4 class="mb-2 text-sm font-medium text-gray-700">Jour par jour</h4>
										<TclLineChart
											data={segmentDaily}
											x="date"
											series={[
												{ key: 'planned', label: 'Prévu', color: MUTED },
												{ key: 'actual', label: 'Réel habituel', color: NAVY },
												{ key: 'actualP90', label: '1 sur 10 au-delà', color: 'var(--chart-6)' },
											]}
											yFormat={formatClock}
											leftPadding={62}
											xFormat={formatDay}
											labelFormat={formatLongDay}
											{annotations}
											xDomain={dailyDomain}
											xTicks={5}
										/>
									</div>
									<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
										<h4 class="mb-2 text-sm font-medium text-gray-700">Selon l'heure de départ</h4>
										{#if segment.hourly.length === 0}
											<p class="p-4 text-sm text-gray-500">Pas encore assez de trajets.</p>
										{:else}
											<TclLineChart
												data={fillHours(segment.hourly, {
													planned: null,
													before: null,
													after: null,
												})}
												x="hour"
												series={[
													{ key: 'planned', label: 'Prévu', color: MUTED },
													...beforeAfterSeries,
												]}
												yFormat={formatClock}
												leftPadding={62}
												xFormat={formatHour}
												labelFormat={formatHourRange}
											/>
										{/if}
									</div>
								</div>
							{/if}
						{:else if fromStop !== null}
							<p class="text-sm text-gray-600">Choisissez maintenant l'arrêt d'arrivée.</p>
						{/if}
					{/if}
				</TclSection>
			{/if}
		</div>
	{:else}
		<TclSection title="Méthode et limites">
			{#snippet intro()}
				<p>Comment les chiffres sont calculés, et ce qu'ils ne mesurent pas.</p>
			{/snippet}
			<div class="max-w-3xl space-y-2 text-[15px] leading-relaxed text-gray-700">
				<details class={FOLD} open>
					<summary class={FOLD_SUMMARY}>
						<span class="mr-1 inline-block transition-transform group-open:rotate-90">›</span>
						Les limites
					</summary>
					<ul class="list-disc space-y-1.5 pl-5">
						<li>
							Une position toutes les 30 secondes environ : un passage interpolé peut être décalé
							d'une vingtaine de secondes, et un arrêt à plus de 40 m de la trajectoire n'est pas
							détecté. Le temps passé à un arrêt n'est connu qu'en moyenne sur de nombreux passages.
						</li>
						<li>
							Une course qui ne se retrouve pas dans les horaires théoriques n'a pas de temps prévu.
							Elle compte quand même dans les retards et sur la carte.
						</li>
						<li>
							Le retard annoncé est celui que calcule TCL ; la page le reprend tel quel. Lui et le
							retard pris sur la carte dépendent de l'horaire publié : si SYTRAL rallonge les temps
							prévus après la réouverture, ils baissent même si les bus roulent aussi lentement. La
							traversée de la rue Grenette, le temps passé sur la carte et le temps réel entre deux
							arrêts ne dépendent que des positions GPS.
						</li>
						<li>
							Une coupure du serveur ou de l'API laisse un trou dans les données, visible dans la
							colonne «&nbsp;Plus longue coupure&nbsp;» du détail par jour.
						</li>
						<li>
							Les périodes comparées doivent éviter les semaines exceptionnelles, comme la Fête des
							Lumières début décembre ou les vacances de Noël. Les dates se règlent dans les
							filtres.
						</li>
					</ul>
				</details>
				<details class={FOLD}>
					<summary class={FOLD_SUMMARY}>
						<span class="mr-1 inline-block transition-transform group-open:rotate-90">›</span>
						Les données
					</summary>
					<ul class="list-disc space-y-1.5 pl-5">
						<li>
							Positions des véhicules (flux SIRI Lite <code>vehicle-monitoring</code> de data.grandlyon.com),
							relevées toutes les 30 secondes pour tout le réseau. Pour chaque bus ou tram en circulation,
							elles donnent sa position, sa ligne, son sens, sa course et le retard annoncé par TCL.
						</li>
						<li>
							Horaires aux arrêts (<code>estimated-timetables</code>), relevés toutes les minutes
							pour les lignes {report.grenette.join(', ')} et archivés pour des vérifications ultérieures.
						</li>
						<li>
							Perturbations (<code>situation-exchange</code>), relevées toutes les 10 minutes et
							gardées quand elles changent.
						</li>
						<li>
							Liste des arrêts (<code>tcl_sytral.tclarret</code>), relue toutes les 6 heures, et
							tracés des lignes (service WFS du Grand Lyon), relus une fois par jour.
						</li>
						<li>
							Horaires théoriques au format GTFS, publiés par SYTRAL Mobilités sur data.gouv.fr et
							vérifiés chaque jour. Quand leur contenu change, la nouvelle version est archivée,
							notée dans le tableau des versions, et les 14 derniers jours qu'elle couvre sont
							recalculés : un horaire publié en retard complète ainsi les jours déjà passés.
						</li>
					</ul>
				</details>
				<details class={FOLD}>
					<summary class={FOLD_SUMMARY}>
						<span class="mr-1 inline-block transition-transform group-open:rotate-90">›</span>
						Les calculs
					</summary>
					<p>
						Les relevés bruts sont gardés tels quels, compressés, dans un fichier par jour et par
						flux. Toutes les 15 minutes, le serveur relit ceux du jour et met à jour une base de
						données : les retards par ligne et par heure, les traversées de la rue Grenette, les
						carrés de la carte et les passages aux arrêts. Une journée terminée n'est plus
						recalculée. Les relevés bruts permettent de refaire tous ces calculs plus tard si la
						méthode change.
					</p>
					<p class="mt-2">
						Pour les retards, chaque position compte une fois : une même position relevée deux fois
						(le serveur de TCL renvoie parfois une copie déjà vue) est écartée. Les médianes et les
						90<sup>es</sup> centiles viennent de la répartition des retards de chaque heure, comptée
						par tranches d'une minute. La pointe du matin va de 7 h à 9 h, celle du soir de 16 h à 19
						h.
					</p>
					<p class="mt-2">
						Deux cas sont laissés hors des retards : un véhicule dont le retard annoncé reste figé
						alors qu'il a parcouru 500&nbsp;m ou plus, et un véhicule signalé hors itinéraire. Leur
						part figure dans le détail par jour, et par ligne dans l'état de la collecte.
					</p>
				</details>
				<details class={FOLD}>
					<summary class={FOLD_SUMMARY}>
						<span class="mr-1 inline-block transition-transform group-open:rotate-90">›</span>
						Le contrôle
					</summary>
					<p>
						Le retard mesuré par GPS aux arrêts et le retard annoncé par TCL viennent de deux
						calculs indépendants. Sur les relevés des 27 et 28 novembre 2026, ils diffèrent de 31
						secondes en médiane pour une même course, et 93&nbsp;% des 1&nbsp;308 courses comparées
						sont à moins de 3 minutes près.
					</p>
				</details>
			</div>
		</TclSection>

		<TclSection title="Détail par jour">
			{#snippet intro()}
				<p>
					Les relevés de chaque journée, {windowLabel}. Jours «&nbsp;après&nbsp;» surlignés, jours
					hors des deux périodes grisés.
				</p>
			{/snippet}
			{#snippet actions()}
				{@render metricToggle()}
			{/snippet}
			<div class="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs">
				<table class="min-w-full text-sm">
					<thead class="bg-gray-50 text-left text-gray-600">
						<tr>
							<th class="sticky left-0 bg-gray-50 px-3 py-2 font-medium">Jour</th>
							<th class="px-3 py-2 text-right font-medium">Données reçues</th>
							<th class="px-3 py-2 text-right font-medium">Plus longue coupure</th>
							{#each report.delays.series as item (item.key)}
								<th class="px-3 py-2 text-right font-medium">
									{metric === 'median' ? 'Retard habituel' : 'Gros retards'},
									{COLUMN_LABELS[item.key] ?? item.label}
								</th>
							{/each}
							<th class="px-3 py-2 text-right font-medium">Relevés écartés</th>
							{#if showCrossings}
								{#each DIRECTIONS as direction (direction.key)}
									<th class="px-3 py-2 text-right font-medium">Traversée {direction.label}</th>
								{/each}
							{/if}
							<th class="px-3 py-2 text-right font-medium">Stockage</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-gray-100">
						{#each [...report.days].reverse() as row, index (row.day)}
							{@const delayRow = report.delays.daily[timeWindow][report.days.length - 1 - index]}
							{@const ignoredRow = report.ignored.daily[timeWindow][report.days.length - 1 - index]}
							<tr
								class={[
									row.day >= ranges.after.from && row.day <= ranges.after.to
										? 'bg-orange-50'
										: 'bg-white',
									(row.day < ranges.before.from || row.day > ranges.before.to) &&
										(row.day < ranges.after.from || row.day > ranges.after.to) &&
										'text-gray-400',
								]}
							>
								<td class="sticky left-0 bg-inherit px-3 py-2 whitespace-nowrap">
									{capitalize(shortDayFormat.format(noonOf(row.day)))}
									{#if !row.complete}<span class="text-xs text-gray-500">(en cours)</span>{/if}
								</td>
								<td class="px-3 py-2 text-right tabular-nums"
									>{Math.round(row.coverage * 100)}&nbsp;%</td
								>
								<td class="px-3 py-2 text-right whitespace-nowrap tabular-nums"
									>{formatDuration(row.vmMaxGapS)}</td
								>
								{#each report.delays.series as item (item.key)}
									<td class="px-3 py-2 text-right tabular-nums">
										{formatMinutes(delayRow?.[item.key]?.[metric])}
									</td>
								{/each}
								<td class="px-3 py-2 text-right tabular-nums">
									{ignoredRow && ignoredRow.records > 0
										? shareFormat.format(
												(ignoredRow.stale + ignoredRow.offRoute) / ignoredRow.records,
											)
										: '—'}
								</td>
								{#if showCrossings}
									{#each DIRECTIONS as direction (direction.key)}
										{@const crossing =
											report.crossings.daily[timeWindow][direction.key][
												report.days.length - 1 - index
											]}
										<td class="px-3 py-2 text-right whitespace-nowrap tabular-nums">
											{formatDuration(crossing?.[metric])}
											<span class="text-xs text-gray-500">({crossing?.n ?? 0})</span>
										</td>
									{/each}
								{/if}
								<td class="px-3 py-2 text-right tabular-nums">{formatBytes(row.bytes)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p class="mt-2 text-xs text-gray-500">
				«&nbsp;Données reçues&nbsp;» compare le nombre de relevés de positions aux 2&nbsp;880
				attendus sur une journée (un toutes les 30 secondes). «&nbsp;Relevés écartés&nbsp;» : part
				des relevés de la sélection laissés hors des retards, parce que le retard annoncé restait
				figé ou que le véhicule était signalé hors itinéraire. Entre parenthèses : le nombre de
				traversées mesurées.
			</p>
		</TclSection>

		<TclSection title="État de la collecte">
			{#snippet intro()}
				<p>
					{#if report.collector.enabled}
						La collecte tourne depuis le {formatTime(report.collector.startedAt)}.
					{:else}
						La collecte est arrêtée sur ce serveur : les identifiants Grand Lyon ne sont pas
						renseignés.
					{/if}
					Chiffres recalculés toutes les 15 minutes ; dernier calcul le {formatTime(
						report.summaries.lastRunAt,
					)}{report.summaries.running ? ', en cours' : ''}.
					{#if report.summaries.lastError}
						<span class="text-red-700">Dernière erreur : {report.summaries.lastError}</span>
					{/if}
				</p>
			{/snippet}
			<div class="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs">
				<table class="min-w-full text-sm">
					<thead class="bg-gray-50 text-left text-gray-600">
						<tr>
							<th class="sticky left-0 bg-gray-50 px-3 py-2 font-medium">Flux</th>
							<th class="px-3 py-2 font-medium">Fréquence</th>
							<th class="px-3 py-2 font-medium">Dernier relevé réussi</th>
							<th class="px-3 py-2 text-right font-medium">Relevés</th>
							<th class="px-3 py-2 text-right font-medium">Éléments gardés aujourd'hui</th>
							<th class="px-3 py-2 font-medium">Dernière erreur</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-gray-100">
						{#each FEEDS as feed (feed.key)}
							{@const state = feeds[feed.key]}
							<tr>
								<td
									class="sticky left-0 bg-white px-3 py-2 font-medium whitespace-nowrap text-gray-900"
								>
									{feed.label}
								</td>
								<td class="px-3 py-2 whitespace-nowrap text-gray-700">
									{state ? formatDuration(state.intervalMs / 1000) : '—'}
								</td>
								<td class="px-3 py-2 whitespace-nowrap text-gray-700">
									{formatTime(state?.lastSuccessAt)}
								</td>
								<td class="px-3 py-2 text-right text-gray-700 tabular-nums">
									{state ? numberFormat.format(state.polls) : '—'}
								</td>
								<td class="px-3 py-2 text-right text-gray-700 tabular-nums">
									{state ? numberFormat.format(state.storedToday) : '—'}
								</td>
								<td class="px-3 py-2 text-gray-700">
									{#if state?.lastError}
										<span class={state.consecutiveFailures > 0 ? 'text-red-700' : 'text-gray-500'}>
											{formatTime(state.lastErrorAt)} : {state.lastError}
										</span>
									{:else}
										—
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<div class="mt-3 grid max-w-3xl gap-1 text-sm text-gray-600">
				<p>
					Horaires théoriques :
					{#if report.gtfs.trips > 0}
						{numberFormat.format(report.gtfs.trips)} courses, valables du {compactDay(
							report.gtfs.validFrom,
						)} au {compactDay(report.gtfs.validTo)}, chargées le {formatTime(
							report.gtfs.importedAt,
						)}.
					{:else}
						pas encore chargés.
					{/if}
					{#if report.gtfs.lastError}
						<span class="text-red-700">Erreur : {report.gtfs.lastError}</span>
					{/if}
				</p>
				<p>
					Relevés bruts stockés : {formatBytes(totalBytes)}{averageDayBytes !== null
						? `, soit ${formatBytes(averageDayBytes)} par jour complet en moyenne`
						: ''}.
				</p>
			</div>

			<TclIgnoredLines
				lines={report.ignored.lines}
				total={report.ignored.total}
				minShare={report.ignored.minShare}
			/>

			{#if report.gtfs.versions.length > 0}
				<h3 class="mt-8 font-semibold text-gray-900">Versions des horaires théoriques</h3>
				<p class="mt-1 mb-3 max-w-3xl text-sm text-gray-600">
					Une ligne apparaît quand des courses, des arrêts ou des calendriers changent. Chaque
					version est archivée. Parmi les 14 derniers jours, seuls ceux qu'elle couvre encore autant
					que la précédente sont recalculés : le fichier publié retire vite les courses passées, et
					un recalcul effacerait les passages déjà mesurés.
				</p>
				<div class="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-xs">
					<table class="min-w-full text-sm">
						<thead class="bg-gray-50 text-left text-gray-600">
							<tr>
								<th class="sticky left-0 bg-gray-50 px-3 py-2 font-medium">Chargée le</th>
								<th class="px-3 py-2 font-medium">Valable</th>
								<th class="px-3 py-2 text-right font-medium">Courses</th>
								<th class="px-3 py-2 font-medium">Changements</th>
								<th class="px-3 py-2 font-medium">Jours recalculés</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-gray-100">
							{#each report.gtfs.versions as version (version.importedAt)}
								<tr>
									<td class="sticky left-0 bg-white px-3 py-2 whitespace-nowrap text-gray-900">
										{formatTime(version.importedAt)}
									</td>
									<td class="px-3 py-2 whitespace-nowrap text-gray-700">
										{version.validFrom && version.validTo
											? `du ${yearDayFormat.format(noonOf(version.validFrom))} au ${yearDayFormat.format(noonOf(version.validTo))}`
											: '—'}
									</td>
									<td class="px-3 py-2 text-right text-gray-700 tabular-nums">
										{numberFormat.format(version.trips)}
									</td>
									<td class="px-3 py-2 text-gray-700">
										{#if version.changes === null}
											première version chargée
										{:else if version.changes.length === 0}
											même nombre de courses par ligne
										{:else}
											{version.changes.length} ligne{version.changes.length > 1 ? 's' : ''} :
											{version.changes
												.slice(0, 8)
												.map(
													(change) =>
														`${change.line} ${change.after - change.before > 0 ? '+' : '−'}${numberFormat.format(Math.abs(change.after - change.before))}`,
												)
												.join(', ')}{version.changes.length > 8 ? '…' : ''}
										{/if}
									</td>
									<td class="px-3 py-2 whitespace-nowrap text-gray-700">
										{version.recomputedFrom && version.recomputedTo
											? `du ${dayFormat.format(noonOf(version.recomputedFrom))} au ${dayFormat.format(noonOf(version.recomputedTo))}`
											: '—'}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<p class="mt-2 text-xs text-gray-500">
					Changements : écart du nombre de courses par ligne avec la version précédente.
				</p>
				<TclGtfsComparison versions={report.gtfs.versions} colors={data.colors} />
			{/if}
		</TclSection>
	{/if}
</div>

<style>
	.filters-bar ~ :global(*) {
		transition: opacity 150ms;
	}

	.filters-bar[data-loading] ~ :global(*) {
		opacity: 0.5;
	}

	.dock:fullscreen,
	.dock:global(.maplibregl-pseudo-fullscreen) {
		display: flex;
		flex-direction: column;
		padding: 1rem;
		background: #fff;
	}

	.dock:fullscreen > .map,
	.dock:global(.maplibregl-pseudo-fullscreen) > .map {
		flex: 1;
		min-height: 0;
	}

	.dock:fullscreen :global(.maplibregl-map),
	.dock:global(.maplibregl-pseudo-fullscreen) :global(.maplibregl-map) {
		height: 100%;
		min-height: 0;
		max-height: none;
	}

	@media (min-width: 64rem) {
		.band {
			margin-inline: calc(50% - 50vw);
			padding-inline: calc(50vw - 50%);
			border-inline-width: 0;
			border-radius: 0;
		}

		.bleed {
			--wide: min(100vw - 4rem, 120rem);
			width: var(--wide);
			margin-left: calc(50% - var(--wide) / 2);
		}
	}

	@media (min-width: 64rem) and (min-height: 35rem) {
		.split {
			display: grid;
			grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
			column-gap: 1.5rem;
			align-items: start;
		}

		.split > .profiles {
			grid-area: 1 / 1;
			margin-top: 0;
		}

		.split > .dock {
			grid-area: 1 / 2;
			position: sticky;
			top: calc(4rem + var(--bar, 6rem) + 1rem);
			display: flex;
			flex-direction: column;
			height: calc(100dvh - 4rem - var(--bar, 6rem) - 2rem);
			max-height: clamp(30rem, calc(9rem + var(--rows, 8) * 9rem), 52rem);
		}

		.split > .dock > .map {
			flex: 1;
			min-height: 0;
		}

		.split > .dock :global(.maplibregl-map) {
			height: 100%;
			min-height: 0;
			max-height: none;
		}

		.split .stacked {
			display: none;
		}
	}
</style>
