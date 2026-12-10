<script lang="ts">
	import TclLiveMap, {
		type MapCourse,
		type MapLine,
		type MapShape,
		type MapStop,
		type MapTrafficControls,
		type MapVehicle,
	} from '$lib/components/tcl/TclLiveMap.svelte';
	import TclLineBadge from '$lib/components/tcl/TclLineBadge.svelte';
	import TclSituations, { type Situation } from '$lib/components/tcl/TclSituations.svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import TclLinePicker from '$lib/components/tcl/TclLinePicker.svelte';
	import TclStopDelayDetail from '$lib/components/tcl/TclStopDelayDetail.svelte';
	import TclToggle from '$lib/components/tcl/TclToggle.svelte';
	import TclInfo from '$lib/components/tcl/TclInfo.svelte';
	import MobileDrawer from '$lib/components/MobileDrawer.svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Accessibility from '@lucide/svelte/icons/accessibility';
	import Code from '@lucide/svelte/icons/code';
	import Funnel from '@lucide/svelte/icons/funnel';
	import FunnelX from '@lucide/svelte/icons/funnel-x';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import PanelRightClose from '@lucide/svelte/icons/panel-right-close';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import X from '@lucide/svelte/icons/x';
	import PanelRightOpen from '@lucide/svelte/icons/panel-right-open';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { browser } from '$app/environment';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { DELAY_BINS, delayBin } from '$lib/components/tcl/delays';
	import { MAP_BINS, SPENT_BINS, mapLegend } from '$lib/components/tcl/delayMap';
	import {
		liveSearch,
		readLiveSearch,
		readView,
		viewHash,
		type LiveUrlState,
		type LiveView,
	} from '$lib/components/tcl/liveUrl';
	import { readTraces, type RoutePath, type TraceResponse } from '$lib/components/tcl/routePath';
	import {
		UNDERGROUND_LINES,
		trainsAt,
		type UndergroundTrip,
	} from '$lib/components/tcl/underground';
	import TclVehicleStops from '$lib/components/tcl/TclVehicleStops.svelte';
	import TclVehicleTip from '$lib/components/tcl/TclVehicleTip.svelte';
	import { arrivalTime, expectedTime, passedTime } from '$lib/components/tcl/stopTimes';
	import {
		aheadKey,
		createAheads,
		drifts,
		tipStops,
		upcoming,
	} from '$lib/components/tcl/vehicleAhead';
	import { untrack } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type FrameVehicle = [string, string, 0 | 1, number, number, number | null, number | null];
	type Frame = { t: number; v: FrameVehicle[] };
	type Shown = {
		id: string;
		number: string;
		line: string;
		direction: string;
		lat: number;
		lon: number;
		bearing: number | null;
		delay: number | null;
		destinationName: string | null;
		stopName: string | null;
		stopId: number | null;
		stopAimed: number | null;
		nextStopName: string | null;
		nextStopId: number | null;
		nextStopAimed: number | null;
		age: number | null;
		fixAt: number | null;
		speed: number | null;
		theoretical: boolean;
	};
	type LineShape = {
		routes: MapShape['routes'];
		stops: MapShape['stops'];
	};
	type KindKey = 'metro' | 'tram' | 'boat' | 'strong' | 'bus';
	type ZoneData = {
		key: string;
		days: number;
		cell: { lat: number; lon: number };
		cells: [number, number, number, number, number][];
	};
	type TraceKey = 'tram' | 'strong' | 'bus';
	type StopSheet = {
		id: number;
		name: string;
		lat: number;
		lon: number;
		lines: string[];
		access?: { pmr: boolean | null; lift: boolean | null; escalator: boolean | null };
		history: {
			days: number;
			rows: {
				stopId: number;
				line: string;
				direction: string;
				n: number;
				median: number;
				late: number;
				bins: number[];
				week: { hour: number; n: number; median: number }[];
				weekend: { hour: number; n: number; median: number }[];
			}[];
		};
	};
	type StopNext = {
		available: boolean;
		items: { line: string; destination: string; at: number; live: boolean }[];
		destinations: Record<string, string>;
	};

	const BOAT_LINES = ['7601', 'NAVI1'];
	const BOAT_COLORS = { color: '#00a3a6', text: '#ffffff' };

	const KINDS: { key: KindKey; label: string; width: number }[] = [
		{ key: 'metro', label: 'Métro', width: 4 },
		{ key: 'tram', label: 'Trams', width: 4 },
		{ key: 'boat', label: 'Navigône', width: 3 },
		{ key: 'strong', label: 'Lignes C et TB', width: 3 },
		{ key: 'bus', label: 'Autres bus', width: 2.5 },
	];

	const TRACE_KINDS: { key: TraceKey; label: string; width: number }[] = [
		{ key: 'tram', label: 'Trams', width: 3.5 },
		{ key: 'strong', label: 'Lignes C et TB', width: 2.5 },
		{ key: 'bus', label: 'Autres bus', width: 1.5 },
	];

	const UNKNOWN = '#d1d5db';
	const UNKNOWN_DELAY = 'inconnu';
	const DELAY_FILTERS = [
		...DELAY_BINS.map(({ key, label, color, max }) => ({
			key,
			label,
			color,
			chip: max > 60 ? `retard ${label}` : label,
		})),
		{ key: UNKNOWN_DELAY, label: 'retard inconnu', color: UNKNOWN, chip: 'retard inconnu' },
	];
	const FALLBACK_COLOR = '#6b7280';
	const AGING_S = 90;
	const GONE_S = 150;
	const FEED_LATE_S = 60;
	const LIVE_GLIDE_MS = 5_000;
	const PLAY_STEP_MS = 400;
	const FALLBACK_POLL_MS = 15_000;
	const STOP_REFRESH_MS = 30_000;
	const UNDERGROUND_REFRESH_MS = 120_000;
	const SITUATIONS_REFRESH_MS = 5 * 60_000;
	const SITUATION_PREVIEW = 2;
	const MAX_SHAPE_LINES = 4;
	const TRACE_CHUNK = 200;
	const URL_SYNC_MS = 250;
	const TRAFFIC_LOAD_ZOOM = 15;
	const TRAFFIC_RETRY_MS = 30_000;
	const HOVER_SHAPE_DELAY_MS = 120;
	const RECENT_ZONE_DAYS = 28;

	const parisClock = new Intl.DateTimeFormat('fr-FR', {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone: 'Europe/Paris',
	});
	const longDayFormat = new Intl.DateTimeFormat('fr-FR', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		timeZone: 'Europe/Paris',
	});
	const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' });
	const parisWeekday = new Intl.DateTimeFormat('en-US', {
		weekday: 'short',
		timeZone: 'Europe/Paris',
	});

	function parisMinute(epochMs: number): number {
		const [hours, minutes] = parisClock.format(epochMs).split(':').map(Number);
		return hours * 60 + minutes;
	}

	function minuteLabel(minute: number): string {
		return `${Math.floor(minute / 60)}\u00a0h\u00a0${String(minute % 60).padStart(2, '0')}`;
	}

	function ageLabel(seconds: number): string {
		const total = Math.max(0, Math.round(seconds));
		return total < 60
			? `${total} s`
			: `${Math.floor(total / 60)} min ${String(total % 60).padStart(2, '0')}`;
	}

	function delayLabel(delay: number | null): string {
		if (delay === null) {
			return 'Retard inconnu';
		}
		const minutes = Math.round(Math.abs(delay) / 60);
		if (Math.abs(delay) < 60) {
			return 'À l’heure';
		}
		return delay > 0 ? `${minutes} min de retard` : `${minutes} min d’avance`;
	}

	function delayTone(delay: number | null): string {
		if (delay === null || Math.abs(delay) < 60) {
			return 'bg-gray-100 text-gray-700';
		}
		return delay > 0 ? 'bg-orange-100 text-orange-800' : 'bg-blue-100 text-blue-800';
	}

	function delayColor(delay: number | null): string {
		if (delay === null) {
			return UNKNOWN;
		}
		return DELAY_BINS.find((bin) => delay < bin.max)?.color ?? UNKNOWN;
	}

	function delayKey(delay: number | null): string {
		return delay === null ? UNKNOWN_DELAY : DELAY_BINS[delayBin(delay)].key;
	}

	function kindOf(line: string): KindKey {
		if (UNDERGROUND_LINES.includes(line)) {
			return 'metro';
		}
		if (BOAT_LINES.includes(line)) {
			return 'boat';
		}
		if (/^(T\d+|RX)$/.test(line)) {
			return 'tram';
		}
		return /^(C|TB)\d+/.test(line) ? 'strong' : 'bus';
	}

	function firstMinute(day: string | null): number {
		const entry = data.replay.find((item) => item.day === day);
		if (!entry) {
			return 17 * 60;
		}
		const last = (entry.hours.at(-1) ?? 23) * 60 + 59;
		if (day === isoDay.format(new Date())) {
			return Math.min(Math.max(entry.hours[0] * 60, parisMinute(Date.now()) - 2), last);
		}
		return entry.hours.includes(17) ? 17 * 60 : entry.hours[0] * 60;
	}

	const colors = $derived<Record<string, { color: string; text: string } | undefined>>({
		...Object.fromEntries(BOAT_LINES.map((line) => [line, BOAT_COLORS])),
		...data.colors,
	});

	function lineLabel(line: string): string {
		return BOAT_LINES.includes(line) ? 'Navigône' : line;
	}

	function readLines(params: URLSearchParams): string[] | null {
		const codes = [
			...new Set(
				params
					.getAll('ligne')
					.flatMap((value) => value.split(','))
					.map((value) => value.trim().toUpperCase())
					.filter((value) => /^[A-Z0-9]+$/.test(value)),
			),
		];
		if (codes.length === 0 || codes.includes('RESEAU')) {
			return null;
		}
		const picked = codes.filter((code) => code !== 'GRENETTE');
		return picked.length > 0 ? picked : [...data.grenette];
	}

	function lineParams(current: URLSearchParams, wanted: string[] | null): URLSearchParams {
		const params = new URLSearchParams(current);
		params.delete('ligne');
		for (const line of wanted ?? []) {
			params.append('ligne', line);
		}
		return params;
	}

	const requested = readLiveSearch(page.url.searchParams);

	function dayOf(state: LiveUrlState): string | null {
		return data.replay.some((item) => item.day === state.day) ? state.day : null;
	}

	function minuteOf(state: LiveUrlState): number {
		const entry = data.replay.find((item) => item.day === dayOf(state));
		if (!entry || state.minute === null) {
			return firstMinute(entry?.day ?? data.replay.at(-1)?.day ?? null);
		}
		const last = (entry.hours.at(-1) ?? 23) * 60 + 59;
		return Math.min(Math.max(state.minute, entry.hours[0] * 60), last);
	}

	function kindsOf(state: LiveUrlState): KindKey[] {
		return KINDS.map((kind) => kind.key).filter((key) => state.hidden.includes(key));
	}

	function delaysOf(state: LiveUrlState): string[] {
		return DELAY_FILTERS.map((item) => item.key).filter((key) =>
			state.hidden.includes(`retard-${key}`),
		);
	}

	function tracesOf(state: LiveUrlState): TraceKey[] {
		return TRACE_KINDS.map((kind) => kind.key).filter((key) => state.traces.includes(key));
	}

	let mode = $state<'live' | 'replay'>(dayOf(requested) === null ? 'live' : 'replay');
	let replaySeen = dayOf(requested) !== null;
	let colorMode = $state<'line' | 'delay'>(requested.colorMode);
	let live = $derived(data.live);
	let selection = $state<{ id: string; line: string } | null>(requested.vehicle);
	let hoverId = $state<string | null>(null);
	let hoverShapeLine = $state<string | null>(null);
	let drawer = $state<MobileDrawer | null>(null);
	let lines = $state<string[] | null>(untrack(() => (data.lines ? [...data.lines] : null)));
	let hiddenKinds = $state<KindKey[]>(kindsOf(requested));
	let hiddenDelays = $state<string[]>(delaysOf(requested));
	let zoneMetric = $state<'lost' | 'spent' | null>(requested.zones);
	let lastZoneMetric: 'lost' | 'spent' = requested.zones ?? 'lost';
	let zoneData = $state.raw<ZoneData | null>(null);
	const zoneCache = new Map<string, ZoneData>();
	let tracedKinds = $state<TraceKey[]>(tracesOf(requested));
	let metroTraces = $state(requested.metroTraces);
	let signage = $state(requested.signage);
	let trafficControls = $state.raw<MapTrafficControls | null>(null);
	let trafficRequested = false;
	let chosenDay = $state<string | null>(dayOf(requested));
	const day = $derived<string | null>(
		data.replay.some((item) => item.day === chosenDay)
			? chosenDay
			: (data.replay.at(-1)?.day ?? null),
	);
	let minute = $state(minuteOf(requested));
	let playing = $state(false);
	let now = $state(Date.now());
	let unreachable = $state(false);
	let motion = $state<'estimate' | 'last'>(requested.motion);
	let clockOffset = $state(0);
	let paths = $state.raw(new Map<string, RoutePath[]>());
	const requestedTraces = new Set<string>();
	const loadedTraces = new SvelteSet<string>();
	let panelOpen = $state(true);
	let undergroundTrips = $state.raw<UndergroundTrip[]>([]);
	let allStops = $state.raw<MapStop[]>([]);
	let stopsRequested = false;
	let stopId = $state<number | null>(requested.stop);
	let stopHint = $state.raw<{ name: string; lat: number; lon: number } | null>(null);
	let stopAttempt = $state(0);
	let openDelay = $state<string | null>(requested.delay);
	let view = $state.raw<LiveView | null>(browser ? readView(location.hash) : null);
	let camera = $state.raw<LiveView | null>(browser ? readView(location.hash) : null);
	let sheet = $state.raw<StopSheet | 'loading' | 'missing' | 'error'>('loading');
	let stopNext = $state.raw<StopNext | 'loading' | 'error'>('loading');
	let underground = $state.raw<(LineShape & { line: string })[]>([]);
	let peekContent = $state(0);
	let laterOpen = $state(false);
	let situations = $state.raw<(Situation & { lines: string[] })[]>([]);
	let situationsOpen = $state(false);
	let situationsShown = $state.raw<(Situation & { lines: string[] })[]>([]);
	let embedOpen = $state(false);
	let embedCopied = $state(false);
	const frames = new SvelteMap<string, Map<number, Frame> | 'loading' | 'missing'>();
	const aheads = createAheads();
	const lineShapes = new SvelteMap<string, LineShape | 'loading' | 'missing'>();

	const dayHours = $derived(data.replay.find((item) => item.day === day)?.hours ?? []);
	const minMinute = $derived(dayHours.length > 0 ? dayHours[0] * 60 : 0);
	const maxMinute = $derived(dayHours.length > 0 ? (dayHours.at(-1) ?? 23) * 60 + 59 : 1439);
	const hour = $derived(Math.floor(minute / 60));
	const hourKey = $derived(day ? `${day}|${hour}` : null);
	const hourEntry = $derived(hourKey ? frames.get(hourKey) : undefined);
	const lineFilter = $derived(lines ? new Set(lines) : null);
	const coarseNow = $derived(Math.floor(now / 5_000) * 5_000);
	const address = $derived(
		page.url.pathname +
			liveSearch(lineParams(page.url.searchParams, lines), {
				stop: stopId,
				delay: openDelay,
				vehicle: selection,
				hidden: [...hiddenKinds, ...hiddenDelays.map((key) => `retard-${key}`)],
				traces: tracedKinds,
				metroTraces,
				signage,
				colorMode,
				motion,
				zones: zoneMetric,
				day: mode === 'replay' ? day : null,
				minute: mode === 'replay' ? (playing ? untrack(() => minute) : minute) : null,
			}) +
			(camera ? viewHash(camera) : ''),
	);

	$effect(() => {
		const target = address;
		const timer = setTimeout(() => {
			if (target !== location.pathname + location.search + location.hash) {
				replaceState(target, page.state);
			}
		}, URL_SYNC_MS);
		return () => clearTimeout(timer);
	});
	const hourStart = $derived(Math.floor(now / 3_600_000) * 3_600_000);
	const currentHour = $derived(Math.floor(parisMinute(hourStart) / 60));
	const today = $derived(
		['Sat', 'Sun'].includes(parisWeekday.format(hourStart)) ? 'weekend' : 'week',
	);

	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 1_000);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (mode !== 'live') {
			return;
		}
		let timer: ReturnType<typeof setTimeout> | undefined;
		let stopped = false;
		let paused = false;
		let errors = 0;
		const plan = (delay: number) => {
			clearTimeout(timer);
			timer = setTimeout(refresh, delay);
		};
		const refresh = async () => {
			if (document.visibilityState !== 'visible') {
				paused = true;
				return;
			}
			const since = live.receivedAt ? `?apres=${encodeURIComponent(live.receivedAt)}` : '';
			const response = await fetch(`/api/tcl/vehicules${since}`).catch(() => null);
			if (stopped) {
				return;
			}
			if (!response?.ok) {
				errors += 1;
				unreachable = errors >= 3;
				plan(Math.min(60_000, FALLBACK_POLL_MS * 1.5 ** (errors - 1)));
				return;
			}
			errors = 0;
			unreachable = false;
			const serverTime = Date.parse(response.headers.get('Date') ?? '');
			if (!Number.isNaN(serverTime)) {
				clockOffset = serverTime - Date.now();
			}
			if (response.status === 200) {
				live = await response.json();
			}
			const hint = Number(response.headers.get('X-Refresh-In'));
			const wait = hint > 0 ? Math.min(30, Math.max(3, hint)) * 1_000 : FALLBACK_POLL_MS;
			plan(wait + Math.random() * 1_000);
		};
		const onVisible = () => {
			if (paused && document.visibilityState === 'visible') {
				paused = false;
				plan(0);
			}
		};
		document.addEventListener('visibilitychange', onVisible);
		plan(0);
		return () => {
			stopped = true;
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	$effect(() => {
		if (mode !== 'replay' || !day || hourKey === null || frames.has(hourKey)) {
			return;
		}
		const key = hourKey;
		frames.set(key, 'loading');
		fetch(`/api/tcl/rejeu/${day}/${hour}`)
			.then(async (response) => {
				if (!response.ok) {
					frames.set(key, 'missing');
					return;
				}
				const body = (await response.json()) as { frames: Frame[] };
				const byMinute = new Map<number, Frame>();
				for (const frame of body.frames) {
					byMinute.set(parisMinute(frame.t * 1000), frame);
				}
				frames.set(key, byMinute);
			})
			.catch(() => frames.set(key, 'missing'));
	});

	$effect(() => {
		if (!playing) {
			return;
		}
		const timer = setInterval(() => {
			if (minute >= maxMinute) {
				playing = false;
				return;
			}
			minute += 1;
		}, PLAY_STEP_MS);
		return () => clearInterval(timer);
	});

	const everyone = $derived.by((): Shown[] => {
		if (mode === 'live') {
			const latest = new Map<string, Shown>();
			const recent = live.vehicles
				.map((vehicle) => ({
					id: `${vehicle.id}|${vehicle.line}`,
					number: vehicle.id,
					line: vehicle.line,
					direction: vehicle.direction,
					lat: vehicle.lat,
					lon: vehicle.lon,
					bearing: vehicle.bearing,
					delay: vehicle.delay,
					destinationName: vehicle.destinationName,
					stopName: vehicle.stopName,
					stopId: vehicle.stop,
					stopAimed: vehicle.stopAimed ?? null,
					nextStopName: vehicle.nextStopName ?? null,
					nextStopId: vehicle.nextStop ?? null,
					nextStopAimed: vehicle.nextStopAimed ?? null,
					age: (coarseNow + clockOffset - Date.parse(vehicle.recordedAt)) / 1000,
					fixAt: Date.parse(vehicle.recordedAt),
					speed: vehicle.speed ?? null,
					theoretical: false,
				}))
				.filter((vehicle) => vehicle.age < GONE_S);
			for (const vehicle of recent) {
				const known = latest.get(vehicle.id);
				if (!known || vehicle.fixAt > (known.fixAt ?? 0)) {
					latest.set(vehicle.id, vehicle);
				}
			}
			return [...latest.values()];
		}
		if (!(hourEntry instanceof Map)) {
			return [];
		}
		return (hourEntry.get(minute)?.v ?? []).map(
			([id, line, direction, lat, lon, bearing, delay]) => ({
				id: `${id}|${line}`,
				number: id,
				line,
				direction: direction === 1 ? 'inbound' : 'outbound',
				lat,
				lon,
				bearing,
				delay,
				destinationName: null,
				stopName: null,
				stopId: null,
				stopAimed: null,
				nextStopName: null,
				nextStopId: null,
				nextStopAimed: null,
				age: null,
				fixAt: null,
				speed: null,
				theoretical: false,
			}),
		);
	});

	const showUnderground = $derived(!hiddenKinds.includes('metro'));

	$effect(() => {
		if (mode !== 'live' || !showUnderground) {
			return;
		}
		const load = async () => {
			if (document.visibilityState !== 'visible') {
				return;
			}
			const response = await fetch('/api/tcl/metro/courses').catch(() => null);
			if (response?.ok) {
				undergroundTrips = ((await response.json()) as { trips: UndergroundTrip[] }).trips;
			}
		};
		load();
		const timer = setInterval(load, UNDERGROUND_REFRESH_MS);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (mode !== 'live') {
			return;
		}
		const load = async () => {
			if (document.visibilityState !== 'visible') {
				return;
			}
			const response = await fetch('/api/tcl/perturbations').catch(() => null);
			if (response?.ok) {
				situations = ((await response.json()) as { situations: typeof situations }).situations;
			}
		};
		load();
		const timer = setInterval(load, SITUATIONS_REFRESH_MS);
		return () => clearInterval(timer);
	});

	function situationsOf(wanted: string[], activeOnly = false) {
		return mode === 'live'
			? situations.filter(
					(situation) =>
						(!activeOnly || situation.active) &&
						situation.lines.some((line) => wanted.includes(line)),
				)
			: [];
	}

	const selectedSituations = $derived(selection ? situationsOf([selection.line], true) : []);

	function showSituations(list: (Situation & { lines: string[] })[]) {
		situationsShown = list;
		situationsOpen = true;
	}
	const filteredSituations = $derived(lines ? situationsOf(lines) : []);
	const stopSituations = $derived(
		stopId === null || typeof sheet === 'string' ? [] : situationsOf(sheet.lines, true),
	);

	const trains = $derived.by((): Shown[] => {
		if (mode !== 'live' || !showUnderground) {
			return [];
		}
		return trainsAt(undergroundTrips, paths, (now + clockOffset) / 1000).map((train) => ({
			id: `rame|${train.id}`,
			number: '',
			line: train.line,
			direction: train.direction,
			lat: train.lat,
			lon: train.lon,
			bearing: train.bearing,
			delay: null,
			destinationName: train.destination,
			stopName: train.stop,
			stopId: train.stopId,
			stopAimed: train.stopAt,
			nextStopName: train.nextStop,
			nextStopId: train.nextStopId,
			nextStopAimed: train.nextStopAt,
			age: null,
			fixAt: null,
			speed: null,
			theoretical: true,
		}));
	});

	const candidates = $derived(
		[...everyone, ...trains].filter((vehicle) => !lineFilter || lineFilter.has(vehicle.line)),
	);

	const kinds = $derived(
		KINDS.map((kind) => ({
			...kind,
			count: candidates.filter((vehicle) => kindOf(vehicle.line) === kind.key).length,
		})).filter((kind) => kind.count > 0 || hiddenKinds.includes(kind.key)),
	);

	const kindShown = $derived(
		candidates.filter((vehicle) =>
			selection ? vehicle.line === selection.line : !hiddenKinds.includes(kindOf(vehicle.line)),
		),
	);

	const shown = $derived(
		hiddenDelays.length === 0
			? kindShown
			: kindShown.filter(
					(vehicle) =>
						vehicle.id === selection?.id || !hiddenDelays.includes(delayKey(vehicle.delay)),
				),
	);

	const liveCount = $derived(shown.filter((vehicle) => !vehicle.theoretical).length);

	const lineSummary = $derived.by(() => {
		if (lines === null) {
			return null;
		}
		if (lines.length === data.grenette.length && filteredTo(data.grenette)) {
			return 'Rue Grenette';
		}
		return lines.length <= 3
			? lines.map(lineLabel).join(', ')
			: `${lines.slice(0, 2).map(lineLabel).join(', ')} +${lines.length - 2}`;
	});
	const delaySummary = $derived.by(() => {
		if (hiddenDelays.length === 0) {
			return [];
		}
		const visible = DELAY_BINS.flatMap((bin, index) =>
			hiddenDelays.includes(bin.key) ? [] : [index],
		);
		const first = visible[0];
		const last = visible.at(-1) ?? -1;
		const contiguous = visible.length > 0 && last - first === visible.length - 1;
		if (contiguous && hiddenDelays.includes(UNKNOWN_DELAY) && (first === last || first >= 2)) {
			if (first === last) {
				return [{ text: DELAY_FILTERS[first].chip, struck: false }];
			}
			const from = DELAY_BINS[first - 1].max / 60;
			const text =
				last === DELAY_BINS.length - 1
					? `retard ${from} min et plus`
					: `retard ${from} à ${DELAY_BINS[last].max / 60} min`;
			return [{ text, struck: false }];
		}
		return DELAY_FILTERS.filter((item) => hiddenDelays.includes(item.key)).map((item) => ({
			text: item.chip,
			struck: true,
		}));
	});
	const filterParts = $derived([
		...(lineSummary === null ? [] : [{ text: lineSummary, struck: false }]),
		...KINDS.filter((kind) => hiddenKinds.includes(kind.key)).map((kind) => ({
			text: kind.label,
			struck: true,
		})),
		...delaySummary,
	]);
	const filterLabel = $derived(
		filterParts.map((part) => (part.struck ? `sans ${part.text}` : part.text)).join(', '),
	);

	const selected = $derived(
		selection ? (shown.find((vehicle) => vehicle.id === selection?.id) ?? null) : null,
	);

	const rail = $derived.by(() => {
		if (!selected) {
			return { last: null, next: null };
		}
		const delay = selected.theoretical ? null : selected.delay;
		return {
			last: selected.stopName
				? {
						name: selected.stopName,
						id: selected.stopId,
						time: drifts(selected, (coarseNow + clockOffset) / 1000)
							? null
							: passedTime(
									selected.stopAimed,
									delay,
									selected.fixAt === null ? null : selected.fixAt / 1000,
								),
					}
				: null,
			next: selected.nextStopName
				? {
						name: selected.nextStopName,
						id: selected.nextStopId,
						time: drifts(selected, (coarseNow + clockOffset) / 1000)
							? null
							: expectedTime(selected.nextStopAimed, delay, (coarseNow + clockOffset) / 1000),
					}
				: null,
		};
	});

	const hoverVehicle = $derived(
		hoverId === null ? null : (shown.find((vehicle) => vehicle.id === hoverId) ?? null),
	);
	const hoverLine = $derived(hoverVehicle?.line ?? null);

	$effect(() => {
		const line = hoverLine;
		if (line === null || lineShapes.has(line)) {
			hoverShapeLine = line;
			return;
		}
		const timer = setTimeout(() => (hoverShapeLine = line), HOVER_SHAPE_DELAY_MS);
		return () => clearTimeout(timer);
	});

	const hoverAheadKey = $derived(aheadKey(hoverVehicle));
	const selectedAheadKey = $derived(aheadKey(selected));

	$effect(() => {
		if (hoverAheadKey === null) {
			return;
		}
		const vehicle = untrack(() => hoverVehicle);
		const timer = setTimeout(
			() => vehicle && aheads.load(vehicle, selection?.id ?? null),
			HOVER_SHAPE_DELAY_MS,
		);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		if (selectedAheadKey !== null) {
			untrack(() => selected && aheads.load(selected, selected.id));
		}
	});

	const selectedAhead = $derived(
		selected ? aheads.of(selected, undergroundTrips, (now + clockOffset) / 1000) : null,
	);
	const later = $derived(
		selected && selectedAhead
			? upcoming(selected, selectedAhead.stops.slice(1), (now + clockOffset) / 1000)
			: [],
	);

	const tipData = $derived.by(() => {
		const vehicle = hoverVehicle;
		if (!vehicle) {
			return null;
		}
		const at = (now + clockOffset) / 1000;
		const ahead = aheads.of(vehicle, undergroundTrips, at);
		const age = vehicle.age === null ? null : vehicle.age + (now - coarseNow) / 1000;
		return {
			vehicle,
			...tipStops(upcoming(vehicle, ahead.stops, at)),
			end: ahead.end,
			loading: ahead.loading,
			status: vehicle.theoretical
				? { label: 'Position théorique', tone: 'bg-gray-100 text-gray-700' }
				: mode === 'live' || vehicle.delay !== null
					? { label: delayLabel(vehicle.delay), tone: delayTone(vehicle.delay) }
					: null,
			age: age === null ? null : { label: `il y a ${ageLabel(age)}`, fresh: age < AGING_S },
		};
	});

	const mapVehicles = $derived(
		shown.map(
			(vehicle): MapVehicle => ({
				id: vehicle.id,
				line: vehicle.line,
				lat: vehicle.lat,
				lon: vehicle.lon,
				bearing: vehicle.bearing,
				direction: vehicle.direction,
				fixAt: vehicle.fixAt,
				speed: vehicle.speed,
				theoretical: vehicle.theoretical,
				boat: BOAT_LINES.includes(vehicle.line),
				color:
					colorMode === 'delay'
						? delayColor(vehicle.delay)
						: (colors[vehicle.line]?.color ?? '#6b7280'),
				lineColor: colors[vehicle.line]?.color ?? '#6b7280',
				textColor: colorMode === 'delay' ? '#111827' : (colors[vehicle.line]?.text ?? '#ffffff'),
				aging: vehicle.age !== null && vehicle.age >= AGING_S,
			}),
		),
	);

	const traceKinds = $derived([
		...(showUnderground && underground.length > 0
			? [
					{
						key: 'metro' as const,
						label: 'Métro',
						width: 4,
						lines: [] as string[],
						active: metroTraces,
						loading: false,
					},
				]
			: []),
		...TRACE_KINDS.map((kind) => {
			const lines = data.network[kind.key];
			const active = tracedKinds.includes(kind.key);
			return {
				...kind,
				lines,
				active,
				loading: active && lines.some((line) => !loadedTraces.has(line)),
			};
		}).filter((kind) => kind.lines.length > 0),
	]);

	const network = $derived(
		selection
			? []
			: traceKinds
					.filter((kind) => kind.active)
					.flatMap((kind) =>
						kind.lines.map((line): MapLine => {
							const color = colors[line]?.color ?? FALLBACK_COLOR;
							return {
								line,
								color: color.toLowerCase() === '#ffffff' ? FALLBACK_COLOR : color,
								width: kind.width,
							};
						}),
					),
	);

	function loadTraces(wanted: string[]) {
		for (const line of wanted) {
			requestedTraces.add(line);
		}
		fetch(`/api/tcl/traces?lignes=${wanted.map(encodeURIComponent).join(',')}`)
			.then(async (response) => {
				if (!response.ok) {
					throw new Error(String(response.status));
				}
				const found = readTraces((await response.json()) as TraceResponse);
				const next = new Map(paths);
				for (const [key, list] of found) {
					next.set(key, [...(next.get(key) ?? []), ...list]);
				}
				paths = next;
				for (const line of wanted) {
					loadedTraces.add(line);
				}
			})
			.catch(() => {
				for (const line of wanted) {
					requestedTraces.delete(line);
				}
			});
	}

	$effect(() => {
		const wanted = [
			...new Set([
				...everyone.map((vehicle) => vehicle.line),
				...(showUnderground ? UNDERGROUND_LINES : []),
				...traceKinds.filter((kind) => kind.active).flatMap((kind) => kind.lines),
			]),
		].filter((line) => !requestedTraces.has(line));
		for (let start = 0; start < wanted.length; start += TRACE_CHUNK) {
			loadTraces(wanted.slice(start, start + TRACE_CHUNK));
		}
	});

	const shapeLines = $derived(
		selection ? [selection.line] : lines && lines.length <= MAX_SHAPE_LINES ? lines : [],
	);

	$effect(() => {
		for (const line of [...shapeLines, ...(hoverShapeLine === null ? [] : [hoverShapeLine])]) {
			if (lineShapes.has(line)) {
				continue;
			}
			lineShapes.set(line, 'loading');
			fetch(`/api/tcl/lignes/${encodeURIComponent(line)}`)
				.then(async (response) => {
					lineShapes.set(line, response.ok ? ((await response.json()) as LineShape) : 'missing');
				})
				.catch(() => lineShapes.set(line, 'missing'));
		}
	});

	$effect(() => {
		fetch('/api/tcl/metro')
			.then(async (response) => {
				if (response.ok) {
					underground = ((await response.json()) as { lines: typeof underground }).lines;
				}
			})
			.catch(() => {});
	});

	$effect(() => {
		if (!signage || trafficRequested || (camera?.zoom ?? 0) < TRAFFIC_LOAD_ZOOM) {
			return;
		}
		trafficRequested = true;
		fetch('/api/overpass-traffic-controls')
			.then(async (response) => {
				if (!response.ok) {
					throw new Error(String(response.status));
				}
				trafficControls = (await response.json()) as MapTrafficControls;
			})
			.catch(() => setTimeout(() => (trafficRequested = false), TRAFFIC_RETRY_MS));
	});

	const zoneKey = $derived.by(() => {
		const wanted = selection ? [selection.line] : lines;
		return wanted ? [...new Set(wanted)].sort().join(',') : '';
	});

	$effect(() => {
		if (zoneMetric === null) {
			return;
		}
		const key = zoneKey;
		const cached = zoneCache.get(key);
		if (cached) {
			zoneData = cached;
			return;
		}
		const controller = new AbortController();
		fetch(`/api/tcl/zones${key ? `?lignes=${encodeURIComponent(key)}` : ''}`, {
			signal: controller.signal,
		})
			.then(async (response) => {
				if (response.ok) {
					const body = { key, ...((await response.json()) as Omit<ZoneData, 'key'>) };
					zoneCache.set(key, body);
					zoneData = body;
				}
			})
			.catch(() => {});
		return () => controller.abort();
	});

	const zones = $derived(
		zoneMetric !== null && zoneData?.key === zoneKey
			? {
					cells: zoneData.cells,
					cell: zoneData.cell,
					metric: zoneMetric,
					bins: zoneMetric === 'spent' ? SPENT_BINS : MAP_BINS,
				}
			: null,
	);

	const zoneLegend = $derived(zoneMetric === null ? null : mapLegend(zoneMetric, false));

	const zoneScope = $derived.by(() => {
		const days = zones ? (zoneData?.days ?? 0) : 0;
		const period =
			days > 1
				? `, sur les ${days} derniers jours relevés`
				: days === 1
					? ', sur le dernier jour relevé'
					: '';
		const scope = selection
			? `, ligne ${lineLabel(selection.line)} seulement`
			: lines
				? ', lignes choisies seulement'
				: '';
		return `${period}${scope}`;
	});

	const zoneDetail = $derived.by(() => {
		const params = new URLSearchParams();
		for (const line of selection ? [selection.line] : (lines ?? ['reseau'])) {
			params.append('ligne', line);
		}
		params.set('vue', 'carte');
		if (zoneMetric === 'lost') {
			params.set('mesure', 'retard');
		}
		return params.toString();
	});

	function loadStops() {
		if (stopsRequested) {
			return;
		}
		stopsRequested = true;
		fetch('/api/tcl/arrets')
			.then(async (response) => {
				if (response.ok) {
					allStops = ((await response.json()) as { stops: MapStop[] }).stops;
				}
			})
			.catch(() => (stopsRequested = false));
	}

	$effect(() => {
		if (stopId === null) {
			return;
		}
		const id = stopId;
		void stopAttempt;
		let stopped = false;
		sheet = 'loading';
		fetch(`/api/tcl/arrets/${id}`)
			.then(async (response) =>
				response.ok
					? ((await response.json()) as StopSheet)
					: response.status === 404
						? 'missing'
						: 'error',
			)
			.catch(() => 'error' as const)
			.then((loaded) => {
				if (!stopped) {
					sheet = loaded;
				}
			});
		return () => {
			stopped = true;
		};
	});

	$effect(() => {
		if (stopId === null) {
			return;
		}
		const id = stopId;
		void stopAttempt;
		let stopped = false;
		let loaded = false;
		const load = async () => {
			if (document.visibilityState !== 'visible') {
				return;
			}
			const response = await fetch(`/api/tcl/arrets/${id}/passages`).catch(() => null);
			const body = response?.ok
				? ((await response.json().catch(() => null)) as StopNext | null)
				: null;
			if (stopped) {
				return;
			}
			if (body) {
				stopNext = body;
				loaded = true;
			} else if (!loaded) {
				stopNext = 'error';
			}
		};
		stopNext = 'loading';
		load();
		const timer = setInterval(load, STOP_REFRESH_MS);
		return () => {
			stopped = true;
			clearInterval(timer);
		};
	});

	const baseShapes = $derived(
		showUnderground && metroTraces && !selection
			? underground.map(
					(shape): MapShape => ({
						line: shape.line,
						color: colors[shape.line]?.color ?? '#6b7280',
						width: shape.line.startsWith('F') ? 3 : 4,
						routes: shape.routes,
						stops: shape.stops,
					}),
				)
			: [],
	);

	function mapShape(line: string): MapShape | null {
		const shape = lineShapes.get(line);
		if (!shape || typeof shape === 'string') {
			return null;
		}
		return {
			line,
			color: colors[line]?.color ?? '#6b7280',
			width: KINDS.find((kind) => kind.key === kindOf(line))?.width ?? 2.5,
			routes: shape.routes,
			stops: shape.stops,
		};
	}

	const shapes = $derived(
		shapeLines.flatMap((line): MapShape[] => {
			const shape = mapShape(line);
			return shape ? [shape] : [];
		}),
	);

	const hoverShape = $derived(hoverLine === null ? null : mapShape(hoverLine));

	const nextStopMark = $derived.by(() => {
		const vehicle = hoverVehicle ?? selected;
		if (!vehicle || (vehicle.nextStopId === null && vehicle.nextStopName === null)) {
			return null;
		}
		const served = [hoverShape, ...shapes, ...baseShapes]
			.filter((shape) => shape?.line === vehicle.line)
			.flatMap((shape) => shape?.stops ?? []);
		const listed = allStops.find((stop) => stop[0] === vehicle.nextStopId);
		const stop =
			served.find((item) => item.id === vehicle.nextStopId) ??
			(listed ? { name: listed[1], lat: listed[2], lon: listed[3] } : null) ??
			served.find((item) => item.name === vehicle.nextStopName);
		return stop
			? {
					lat: stop.lat,
					lon: stop.lon,
					name: vehicle.nextStopName ?? stop.name,
					color: colors[vehicle.line]?.color ?? '#6b7280',
					time:
						vehicle.nextStopAimed === null || drifts(vehicle, (coarseNow + clockOffset) / 1000)
							? undefined
							: arrivalTime(
									vehicle.nextStopAimed,
									vehicle.theoretical ? null : vehicle.delay,
									(coarseNow + clockOffset) / 1000,
								).at,
				}
			: null;
	});

	const course = $derived.by((): MapCourse | null => {
		if (!selected || later.length === 0) {
			return null;
		}
		const positions = new Map<number, { lat: number; lon: number }>();
		for (const shape of [...shapes, ...underground]) {
			for (const stop of shape.stops) {
				positions.set(stop.id, stop);
			}
		}
		for (const stop of allStops) {
			if (!positions.has(stop[0])) {
				positions.set(stop[0], { lat: stop[2], lon: stop[3] });
			}
		}
		const stops = later.flatMap((stop) => {
			const position = stop.id === null ? undefined : positions.get(stop.id);
			return position
				? [{ lat: position.lat, lon: position.lon, name: stop.name, time: stop.time?.at }]
				: [];
		});
		return stops.length > 0
			? { color: colors[selected.line]?.color ?? FALLBACK_COLOR, stops }
			: null;
	});

	const delayCounts = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const vehicle of kindShown) {
			const key = delayKey(vehicle.delay);
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		return DELAY_FILTERS.map((item) => ({
			...item,
			count: counts.get(item.key) ?? 0,
			hidden: hiddenDelays.includes(item.key),
		})).filter((item) => item.key !== UNKNOWN_DELAY || item.count > 0 || item.hidden);
	});

	const feedAge = $derived(
		mode === 'live' && live.receivedAt ? (now - Date.parse(live.receivedAt)) / 1000 : null,
	);

	const replayStatus = $derived.by(() => {
		if (!day) {
			return 'Aucune journée enregistrée pour l’instant.';
		}
		if (hourEntry === 'loading' || hourEntry === undefined) {
			return 'Chargement de l’heure…';
		}
		if (hourEntry === 'missing') {
			return 'Pas de relevé pour cette heure.';
		}
		if ((hourEntry.get(minute)?.v.length ?? 0) === 0) {
			return `Pas de relevé à ${minuteLabel(minute)} : la collecte était interrompue.`;
		}
		return null;
	});

	const feedWarning = $derived(
		mode === 'live' && (unreachable || feedAge === null || feedAge >= FEED_LATE_S),
	);

	const peekHeight = $derived(peekContent > 0 ? peekContent + 40 : 88);

	const filtersHideAll = $derived(
		!selection && everyone.length > 0 && shown.length === 0 && replayStatus === null,
	);

	function chooseMode(value: 'live' | 'replay') {
		mode = value;
		playing = false;
		selection = null;
		if (value === 'replay' && !replaySeen) {
			replaySeen = true;
			minute = Math.min(Math.max(firstMinute(day), minMinute), maxMinute);
		}
	}

	function restore() {
		const params = new URLSearchParams(location.search);
		const state = readLiveSearch(params);
		mode = dayOf(state) === null ? 'live' : 'replay';
		replaySeen ||= mode === 'replay';
		playing = false;
		chosenDay = dayOf(state);
		minute = minuteOf(state);
		colorMode = state.colorMode;
		motion = state.motion;
		lines = readLines(params);
		hiddenKinds = kindsOf(state);
		hiddenDelays = delaysOf(state);
		zoneMetric = state.zones;
		lastZoneMetric = state.zones ?? lastZoneMetric;
		tracedKinds = tracesOf(state);
		metroTraces = state.metroTraces;
		signage = state.signage;
		selection = state.vehicle;
		chooseStop(state.stop);
		openDelay = state.delay;
		view = readView(location.hash) ?? view;
	}

	afterNavigate(({ type }) => {
		if (type === 'popstate') {
			restore();
		}
	});

	function chooseDay(value: string) {
		chosenDay = value;
		playing = false;
		minute = Math.min(Math.max(firstMinute(value), minMinute), maxMinute);
	}

	function select(id: string | null) {
		const vehicle = id === null ? null : shown.find((item) => item.id === id);
		selection = vehicle ? { id: vehicle.id, line: vehicle.line } : null;
	}

	function chooseStop(id: number | null) {
		const known = allStops.find((stop) => stop[0] === id);
		stopHint = known
			? { name: known[1], lat: known[2], lon: known[3] }
			: ([...shapes, ...baseShapes]
					.flatMap((shape) => shape.stops)
					.find((stop) => stop.id === id) ?? null);
		stopId = id;
		openDelay = null;
	}

	function reveal(node: HTMLElement) {
		node.parentElement?.scrollIntoView({
			block: 'nearest',
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
		});
	}

	function waitLabel(at: number): string {
		const minutes = Math.round((at - now) / 60_000);
		if (minutes < 1) {
			return 'proche';
		}
		return minutes < 60 ? `${minutes} min` : parisClock.format(at).replace(':', ' h ');
	}

	function shiftLabel(seconds: number): string {
		if (Math.abs(seconds) < 30) {
			return 'à l’heure';
		}
		const minutes = Math.abs(seconds) / 60;
		const text =
			minutes < 10
				? minutes.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
				: String(Math.round(minutes));
		return seconds > 0 ? `+${text} min` : `−${text} min`;
	}

	function toggleKind(key: KindKey) {
		hiddenKinds = hiddenKinds.includes(key)
			? hiddenKinds.filter((item) => item !== key)
			: [...hiddenKinds, key];
	}

	function toggleDelay(key: string) {
		hiddenDelays = hiddenDelays.includes(key)
			? hiddenDelays.filter((item) => item !== key)
			: [...hiddenDelays, key];
	}

	function isolateDelay(key: string) {
		const others = DELAY_FILTERS.map((item) => item.key).filter((item) => item !== key);
		const isolated =
			!hiddenDelays.includes(key) && others.every((item) => hiddenDelays.includes(item));
		hiddenDelays = isolated ? [] : others;
	}

	function chooseZones(metric: 'lost' | 'spent' | null) {
		zoneMetric = metric;
		if (metric !== null) {
			lastZoneMetric = metric;
		}
	}

	function toggleTrace(key: TraceKey | 'metro') {
		if (key === 'metro') {
			metroTraces = !metroTraces;
			return;
		}
		tracedKinds = tracedKinds.includes(key)
			? tracedKinds.filter((item) => item !== key)
			: [...tracedKinds, key];
	}

	function filteredTo(wanted: string[]): boolean {
		return (
			lines !== null &&
			lines.length === new Set(wanted).size &&
			wanted.every((line) => lines?.includes(line))
		);
	}

	function filterLines(next: string[] | null) {
		if (selection && next && !next.includes(selection.line)) {
			selection = null;
		}
		const added = (next ?? []).filter((line) => !lines?.includes(line));
		hiddenKinds = hiddenKinds.filter((key) => !added.some((line) => kindOf(line) === key));
		lines = next && next.length > 0 ? next : null;
	}

	const embedUrl = $derived.by(() => {
		const params = new URLSearchParams();
		for (const line of lines ?? []) {
			params.append('ligne', line);
		}
		if (colorMode === 'delay') {
			params.set('couleur', 'retard');
		}
		const query = params.toString();
		return `${page.url.origin}${resolve('/transports-en-commun/integration')}${query ? `?${query}` : ''}`;
	});

	const embedCode = $derived(
		`<iframe src="${embedUrl}" width="100%" height="480" style="border:0" loading="lazy" title="Bus et trams TCL en direct"></iframe>`,
	);

	async function copyEmbed() {
		try {
			await navigator.clipboard.writeText(embedCode);
			embedCopied = true;
			setTimeout(() => (embedCopied = false), 2_000);
		} catch {
			embedCopied = false;
		}
	}

	function showEverything() {
		hiddenKinds = [];
		hiddenDelays = [];
		lines = null;
	}
</script>

{#snippet primary()}
	<div class="flex flex-wrap items-center gap-2">
		<TclToggle
			label="Mode"
			options={[
				{ key: 'live', label: 'En direct' },
				{ key: 'replay', label: 'Journées passées' },
			]}
			value={mode}
			onChange={(key) => chooseMode(key as 'live' | 'replay')}
		/>
		{#if mode === 'replay' && data.replay.length > 0}
			<select
				class="h-9 min-w-44 flex-1 rounded-md border border-gray-300 bg-white py-0 pr-8 pl-3 text-sm text-gray-900"
				aria-label="Jour"
				value={day}
				onchange={(event) => chooseDay(event.currentTarget.value)}
			>
				{#each [...data.replay].reverse() as item (item.day)}
					<option value={item.day}>{longDayFormat.format(new Date(`${item.day}T12:00:00`))}</option>
				{/each}
			</select>
		{/if}
	</div>
	{#if mode === 'replay'}
		{#if data.replay.length === 0}
			<p class="mt-2 text-sm text-gray-600">
				Aucune journée enregistrée pour l'instant : elles s'ajoutent au fil des relevés.
			</p>
		{:else}
			<div class="mt-2 flex items-center gap-2">
				<button
					type="button"
					class="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-brand-navy text-white hover:bg-brand-navy/90 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-1 focus-visible:outline-none"
					aria-label={playing ? 'Mettre en pause' : 'Lancer la lecture'}
					title={playing ? 'Pause' : 'Lecture'}
					onclick={() => {
						if (minute >= maxMinute) {
							minute = minMinute;
						}
						playing = !playing;
					}}
				>
					{#if playing}
						<Pause size={16} fill="currentColor" />
					{:else}
						<Play size={16} fill="currentColor" />
					{/if}
				</button>
				<input
					type="range"
					class="min-w-0 flex-1 accent-brand-navy"
					min={minMinute}
					max={maxMinute}
					step="1"
					bind:value={minute}
					aria-label="Heure"
				/>
				<span
					class="w-16 shrink-0 text-right font-mono text-sm whitespace-nowrap text-gray-900 tabular-nums"
					>{minuteLabel(minute)}</span
				>
			</div>
		{/if}
	{/if}
{/snippet}

{#snippet passagesSkeleton()}
	<ul class="animate-pulse space-y-1 motion-reduce:animate-none">
		{#each ['w-3/5', 'w-2/5', 'w-1/2'] as width (width)}
			<li class="flex items-center gap-2">
				<span class="h-5 w-10 shrink-0 rounded bg-gray-200"></span>
				<span class="min-w-0 flex-1">
					<span class={['block h-3 rounded bg-gray-100', width]}></span>
				</span>
				<span class="h-3 w-9 shrink-0 rounded bg-gray-200"></span>
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet situationPreview(list: (Situation & { lines: string[] })[])}
	{#if list.length > 0}
		<TclSituations situations={list.slice(0, SITUATION_PREVIEW)} compact class="mt-2 space-y-1.5" />
		{#if list.length > SITUATION_PREVIEW}
			<button
				type="button"
				class="mt-1 text-xs font-medium text-amber-900 underline-offset-2 hover:underline"
				onclick={() => showSituations(list)}>Voir les {list.length} perturbations en cours</button
			>
		{/if}
	{/if}
{/snippet}

{#snippet vehicleTip(id: string)}
	{#if tipData && tipData.vehicle.id === id}
		{@const vehicle = tipData.vehicle}
		<TclVehicleTip
			label={lineLabel(vehicle.line)}
			color={colors[vehicle.line]?.color ?? '#6b7280'}
			text={colors[vehicle.line]?.text ?? '#ffffff'}
			destination={vehicle.destinationName ??
				(vehicle.direction === 'inbound' ? 'Sens retour' : 'Sens aller')}
			status={tipData.status}
			number={vehicle.number}
			age={tipData.age}
			stops={tipData.stops}
			skip={tipData.skip}
			end={tipData.end}
			loading={tipData.loading}
		/>
	{/if}
{/snippet}

{#snippet filters(inDrawer: boolean)}
	<div class="space-y-5">
		<p class="text-sm">
			<a
				class="font-medium text-brand-navy underline-offset-2 hover:underline"
				href={resolve('/transports-en-commun/suivi-retard')}>Suivi des retards →</a
			>
		</p>
		<div>
			<h2 class="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">Lignes</h2>
			<TclLinePicker
				groups={data.groups}
				grenette={data.grenette}
				selected={lines}
				{colors}
				onChange={filterLines}
				onSearchFocus={inDrawer ? () => drawer?.snapTo(Number.MAX_SAFE_INTEGER) : undefined}
			/>
			{#if kinds.length > 1}
				<h3 class="mt-3 mb-1.5 text-xs font-medium text-gray-500">Types de véhicules</h3>
				<div
					class="flex flex-wrap items-center gap-1.5"
					role="group"
					aria-label="Types de véhicules"
				>
					{#each kinds as kind (kind.key)}
						{@const active = !hiddenKinds.includes(kind.key)}
						<button
							type="button"
							class={[
								'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
								active
									? 'border-brand-navy bg-brand-navy/5 text-brand-navy'
									: 'border-gray-200 bg-white text-gray-400 line-through',
							]}
							aria-pressed={active}
							onclick={() => toggleKind(kind.key)}
						>
							{kind.label}
							<span class="text-xs tabular-nums opacity-70">{kind.count}</span>
						</button>
					{/each}
				</div>
			{/if}
		</div>

		{#if traceKinds.length > 0}
			<div>
				<h2 class="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
					Tracé des lignes
				</h2>
				<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tracé des lignes">
					{#each traceKinds as kind (kind.key)}
						<button
							type="button"
							class={[
								'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
								kind.active
									? 'border-brand-navy bg-brand-navy/5 text-brand-navy'
									: 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50',
							]}
							aria-pressed={kind.active}
							aria-busy={kind.loading}
							onclick={() => toggleTrace(kind.key)}
						>
							{#if kind.loading}
								<LoaderCircle size={14} class="animate-spin motion-reduce:animate-none" />
							{:else}
								<span class="w-3.5 rounded-full bg-current" style:height={`${kind.width + 0.5}px`}
								></span>
							{/if}
							{kind.label}
						</button>
					{/each}
				</div>
			</div>
		{/if}

		<div>
			<h2 class="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
				Signalisation
			</h2>
			<button
				type="button"
				class={[
					'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
					signage
						? 'border-brand-navy bg-brand-navy/5 text-brand-navy'
						: 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50',
				]}
				aria-pressed={signage}
				onclick={() => (signage = !signage)}
			>
				Feux et stops
			</button>
			{#if signage}
				<ul class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-700">
					<li class="inline-flex items-center gap-1.5">
						<svg viewBox="0 0 12 24" class="h-4 w-2" aria-hidden="true">
							<rect x="0.5" y="0.5" width="11" height="23" rx="3" fill="#1f2937" />
							<circle cx="6" cy="5" r="2.4" fill="#ef4444" />
							<circle cx="6" cy="12" r="2.4" fill="#f59e0b" />
							<circle cx="6" cy="19" r="2.4" fill="#22c55e" />
						</svg>
						feu
					</li>
					<li class="inline-flex items-center gap-1.5">
						<svg viewBox="0 0 20 20" class="size-3.5" aria-hidden="true">
							<polygon
								points="6.2,1 13.8,1 19,6.2 19,13.8 13.8,19 6.2,19 1,13.8 1,6.2"
								fill="#dc2626"
							/>
						</svg>
						stop
					</li>
					<li class="inline-flex items-center gap-1.5">
						<svg viewBox="0 0 20 20" class="size-3.5" aria-hidden="true">
							<polygon
								points="2,3 18,3 10,17"
								fill="#ffffff"
								stroke="#dc2626"
								stroke-width="2.5"
								stroke-linejoin="round"
							/>
						</svg>
						cédez-le-passage
					</li>
				</ul>
				<p class="mt-1.5 text-xs leading-relaxed text-gray-600">
					Feux et panneaux situés sur le trajet des lignes affichées, d'après OpenStreetMap. Les
					feux apparaissent en zoomant sur un quartier, les panneaux à l'échelle de la rue.
				</p>
			{/if}
		</div>

		<div>
			<div class="mb-2 flex items-center gap-0.5">
				<h2 class="text-xs font-semibold tracking-wide text-gray-500 uppercase">Zones lentes</h2>
				<span class="-my-2">
					<TclInfo title="Comment lire les zones lentes">
						<p>
							La carte est découpée en carrés d'environ 100 m. «&nbsp;Retard pris&nbsp;» est
							l'augmentation moyenne du retard d'un véhicule pendant qu'il traverse le carré ; les
							carrés où les véhicules n'en prennent pas, ou en regagnent, ne sont pas dessinés.
							«&nbsp;Temps passé&nbsp;» est le temps moyen qu'un véhicule reste dans le carré : il
							dépend aussi de la longueur du trajet dans le carré.
						</p>
						<p>
							Les moyennes portent sur tous les passages des {RECENT_ZONE_DAYS} derniers jours relevés,
							toutes heures confondues : elles ne suivent pas les véhicules en direct. Avec des lignes
							choisies, ou un véhicule sélectionné, seuls les passages de ces lignes comptent. Un carré
							n'apparaît que s'il a été traversé assez souvent.
						</p>
						<p>
							Le retard annoncé par TCL monte pendant qu'un véhicule est à l'arrêt et redescend
							quand il roule : un carré qui contient un arrêt prend souvent du retard que le carré
							suivant regagne.
						</p>
					</TclInfo>
				</span>
			</div>
			<button
				type="button"
				class={[
					'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
					zoneMetric !== null
						? 'border-brand-navy bg-brand-navy/5 text-brand-navy'
						: 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50',
				]}
				aria-pressed={zoneMetric !== null}
				aria-busy={zoneMetric !== null && !zones}
				onclick={() => chooseZones(zoneMetric === null ? lastZoneMetric : null)}
			>
				{#if zoneMetric !== null && !zones}
					<LoaderCircle size={14} class="animate-spin motion-reduce:animate-none" />
				{:else}
					<span class="grid size-3.5 grid-cols-2 gap-px" aria-hidden="true">
						{#each ['#ffb86a', '#f54900', '#ffd6a7', '#ff8904'] as color (color)}
							<span class="rounded-[1px]" style:background={color}></span>
						{/each}
					</span>
				{/if}
				Carrés de 100 m
			</button>
			{#if zoneMetric !== null && zoneLegend}
				<div class="mt-2">
					<TclToggle
						label="Mesure des zones lentes"
						options={[
							{ key: 'lost', label: 'Retard pris' },
							{ key: 'spent', label: 'Temps passé' },
						]}
						value={zoneMetric}
						onChange={(key) => chooseZones(key as 'lost' | 'spent')}
					/>
				</div>
				<ul class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-700">
					{#each zoneLegend.bins as bin (bin.min)}
						<li class="inline-flex items-center gap-1.5">
							<span class="size-3 rounded-[2px]" style:background={bin.color}></span>
							{bin.label}
						</li>
					{/each}
				</ul>
				<p class="mt-1.5 text-xs leading-relaxed text-gray-600">
					{zoneMetric === 'lost' ? 'Retard pris' : 'Temps passé'} en moyenne à chaque passage{zoneScope}.
					<a
						class="font-medium text-brand-navy underline-offset-2 hover:underline"
						href={`${resolve('/transports-en-commun/suivi-retard')}?${zoneDetail}`}
						>Détail par période</a
					>
				</p>
			{/if}
		</div>

		<div>
			<h2 class="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
				Position des véhicules
			</h2>
			<TclToggle
				label="Position des véhicules"
				options={[
					{ key: 'estimate', label: 'Estimée' },
					{ key: 'last', label: 'Dernière reçue' },
				]}
				value={motion}
				onChange={(key) => (motion = key as 'estimate' | 'last')}
			/>
			<p class="mt-1.5 text-xs leading-relaxed text-gray-600">
				{motion === 'estimate'
					? 'Entre deux relevés, chaque véhicule avance le long de sa ligne à sa vitesse récente.'
					: 'Chaque véhicule reste à la dernière position transmise.'}
			</p>
		</div>

		<div>
			<h2 class="mb-2 text-xs font-semibold tracking-wide text-gray-500 uppercase">
				Couleur des véhicules
			</h2>
			<TclToggle
				label="Couleur des véhicules"
				options={[
					{ key: 'line', label: 'Ligne' },
					{ key: 'delay', label: 'Retard' },
				]}
				value={colorMode}
				onChange={(key) => (colorMode = key as 'line' | 'delay')}
			/>
			{#if colorMode === 'delay' || hiddenDelays.length > 0}
				<ul class="mt-2 text-sm text-gray-700" aria-label="Retard des véhicules">
					{#each delayCounts as bin (bin.key)}
						<li>
							<button
								type="button"
								class="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-md px-1.5 py-0.5 text-left select-none hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none pointer-coarse:py-1.5"
								aria-pressed={!bin.hidden}
								title={bin.hidden ? 'Afficher ces véhicules' : 'Masquer ces véhicules'}
								onclick={() => toggleDelay(bin.key)}
								ondblclick={() => isolateDelay(bin.key)}
							>
								<span
									class={[
										'size-3 shrink-0 rounded-full',
										bin.hidden && 'opacity-25 ring-1 ring-gray-400 ring-inset',
									]}
									style:background={bin.color}
								></span>
								<span class={['flex-1', bin.hidden && 'text-gray-400 line-through']}
									>{bin.label}</span
								>
								<span class={['tabular-nums', bin.hidden ? 'text-gray-300' : 'text-gray-500']}
									>{bin.count}</span
								>
							</button>
						</li>
					{/each}
				</ul>
				<p class="mt-1 text-xs leading-relaxed text-gray-500">
					Cliquez pour masquer ou afficher, double-cliquez pour isoler.
					{#if hiddenDelays.length > 0}
						<button
							type="button"
							class="font-medium text-brand-navy underline-offset-2 hover:underline"
							onclick={() => (hiddenDelays = [])}>Tout afficher</button
						>
					{/if}
				</p>
			{/if}
		</div>

		<div class="space-y-2 border-t border-gray-100 pt-4 text-xs leading-relaxed text-gray-600">
			<p>
				Survolez un véhicule pour voir ses prochains arrêts. Cliquez dessus pour n'afficher que sa
				ligne, avec son tracé, ses arrêts et l'heure de passage à chacun.
			</p>
			<p>
				Métro et funiculaire : TCL ne publie pas la position des rames. Elles sont placées d'après
				les horaires théoriques et cerclées de blanc.
			</p>
			<details class="group">
				<summary class="cursor-pointer list-none font-medium text-gray-800 marker:hidden">
					<span class="mr-1 inline-block transition-transform group-open:rotate-90">›</span>
					D'où viennent ces positions
				</summary>
				<div class="mt-2 space-y-2">
					<p>
						Le serveur relève toutes les 30 secondes les positions publiées par TCL ; la carte
						reprend ce relevé sans interroger TCL à nouveau.
					</p>
					<p>
						En position estimée, la carte prolonge le trajet de chaque véhicule le long du tracé de
						sa ligne, à la vitesse mesurée entre ses derniers relevés, puis le rapproche sans à-coup
						de chaque nouveau relevé. Il attend à l'arrêt suivant tant qu'aucun relevé ne confirme
						qu'il l'a quitté. Le tracé est choisi d'après le cap transmis ; un véhicule à plus de 80
						m du tracé reste à sa position transmise. À la sélection d'un véhicule, un losange
						marque sa dernière position reçue, estompé tant que le véhicule ne l'a pas rejointe.
					</p>
					<p>
						La position théorique des rames de métro et de funiculaire ne tient compte ni des
						retards ni des interruptions.
					</p>
					<p>
						Une position de plus d'une minute et demie est estompée ; au-delà de 2 minutes 30, le
						véhicule n'est plus affiché.
					</p>
					<p>
						Le «&nbsp;dernier arrêt atteint&nbsp;» est celui que TCL annonce : le flux ne donne pas
						le prochain arrêt. Le retard est celui que TCL calcule, la couleur celle des horaires
						théoriques de SYTRAL Mobilités.
					</p>
					<p>
						L'heure d'arrivée aux arrêts suivants est l'horaire théorique décalé du retard actuel :
						elle suppose que le véhicule ne rattrape ni n'accumule de retard d'ici là. Elle n'est
						pas affichée quand l'horaire annoncé par TCL s'écarte de plus de 45 minutes de l'heure
						actuelle.
					</p>
					<p>
						Pour les journées passées, le serveur garde une image par minute. La destination et le
						dernier arrêt n'y figurent pas : seuls le numéro du véhicule, la ligne, le sens, la
						position, le cap et le retard sont conservés.
					</p>
				</div>
			</details>
			{#if mode === 'live'}
				<button
					type="button"
					class="inline-flex items-center gap-1 text-gray-500 underline-offset-2 hover:text-gray-800 hover:underline"
					onclick={() => (embedOpen = true)}
				>
					<Code class="size-3.5" />
					Intégrer cette carte sur un autre site
				</button>
			{/if}
		</div>
	</div>
{/snippet}

<svelte:window
	onhashchange={() => {
		view = readView(location.hash) ?? view;
	}}
/>

<h1 class="sr-only">Bus et trams TCL en direct</h1>

<div
	class="relative flex h-[calc(100dvh-2.75rem)] w-full flex-row overflow-hidden md:h-[calc(100dvh-4rem)]"
	style:--tcl-peek={`${peekHeight}px`}
>
	<div class="relative h-full min-w-0 flex-1">
		<div class="absolute inset-x-0 top-0 bottom-(--tcl-peek) md:bottom-0">
			<TclLiveMap
				vehicles={mapVehicles}
				{shapes}
				{baseShapes}
				{network}
				stops={allStops}
				trafficControls={signage ? trafficControls : null}
				trafficLines={selection ? [selection.line] : lines}
				selectedStop={stopId === null ? null : typeof sheet === 'string' ? stopHint : sheet}
				{hoverShape}
				nextStop={nextStopMark}
				{zones}
				{course}
				selectedId={selection?.id ?? null}
				{paths}
				{motion}
				{clockOffset}
				glideMs={mode === 'live' ? LIVE_GLIDE_MS : playing ? PLAY_STEP_MS : 0}
				glideEasing={mode === 'live' ? 'out' : 'linear'}
				maxGlideMeters={mode === 'live' ? 3_000 : 2_500}
				class="h-full w-full"
				tooltip={vehicleTip}
				onSelect={select}
				onHover={(id) => (hoverId = id)}
				onStopSelect={chooseStop}
				onDetailZoom={loadStops}
				{view}
				onViewChange={(next) => (camera = next)}
			/>
		</div>

		<div
			class="pointer-events-none absolute top-3 left-3 z-10 flex max-w-[calc(100%-4.5rem)] flex-col items-start gap-1.5"
		>
			<div class="flex max-w-full items-center gap-1.5">
				<div
					class={[
						'shrink-0 items-center gap-2 rounded-full bg-white/95 px-3 py-1.5 text-xs font-medium text-gray-800 shadow',
						mode === 'live' && (unreachable || feedAge === null) ? 'hidden' : 'inline-flex',
					]}
				>
					{#if mode === 'live'}
						<span
							class={[
								'size-2 rounded-full',
								feedAge !== null && feedAge < FEED_LATE_S && !unreachable
									? 'bg-emerald-500'
									: 'bg-amber-500',
							]}
						></span>
						<span>
							{liveCount}
							<span class={filterParts.length > 0 ? 'max-sm:hidden' : undefined}
								>véhicule{liveCount > 1 ? 's' : ''}</span
							>
							en direct
						</span>
					{:else}
						{replayStatus ??
							`${shown.length} véhicule${shown.length > 1 ? 's' : ''} à ${minuteLabel(minute)}`}
					{/if}
				</div>
				{#if filterParts.length > 0}
					<button
						type="button"
						class="pointer-events-auto inline-flex min-w-0 items-center gap-1.5 rounded-full bg-white/95 py-1.5 pr-2 pl-2.5 text-xs font-medium text-brand-navy shadow ring-1 ring-brand-navy/25 hover:bg-white focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none pointer-coarse:py-2"
						title="Retirer les filtres et afficher tous les véhicules"
						aria-label={`Filtre : ${filterLabel}. Tout afficher`}
						onclick={showEverything}
					>
						<Funnel class="size-3.5 shrink-0" />
						<span class="truncate">
							{#each filterParts as part, index (part.text)}
								<span class={part.struck ? 'line-through opacity-70' : undefined}>{part.text}</span
								>{index < filterParts.length - 1 ? ', ' : ''}
							{/each}
						</span>
						<X class="size-3.5 shrink-0" />
					</button>
				{/if}
				{#if filteredSituations.length > 0}
					<button
						type="button"
						class="pointer-events-auto inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-100 py-1.5 pr-2.5 pl-2 text-xs font-medium text-amber-900 shadow ring-1 ring-amber-300 hover:bg-amber-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none pointer-coarse:py-2"
						onclick={() => showSituations(filteredSituations)}
					>
						<TriangleAlert class="size-3.5 shrink-0" />
						{filteredSituations.length}
						<span class="max-sm:hidden">perturbation{filteredSituations.length > 1 ? 's' : ''}</span
						>
					</button>
				{/if}
			</div>
			{#if mode === 'live'}
				{#if unreachable}
					<div class="rounded-full bg-amber-100 px-3 py-1.5 text-xs text-amber-900 shadow">
						Serveur injoignable, nouvel essai en cours
					</div>
				{:else if feedAge === null}
					<div class="rounded-full bg-amber-100 px-3 py-1.5 text-xs text-amber-900 shadow">
						Aucune position reçue pour l'instant
					</div>
				{:else if feedAge >= FEED_LATE_S}
					<div class="rounded-full bg-amber-100 px-3 py-1.5 text-xs text-amber-900 shadow">
						Dernières positions reçues il y a {ageLabel(feedAge)}
					</div>
				{/if}
			{/if}
		</div>

		<button
			type="button"
			class="absolute top-3 right-3 z-10 hidden size-9 items-center justify-center rounded-lg bg-white text-gray-700 shadow-md hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none md:inline-flex"
			aria-label={panelOpen ? 'Masquer le panneau' : 'Afficher le panneau'}
			title={panelOpen ? 'Masquer le panneau' : 'Afficher le panneau'}
			aria-expanded={panelOpen}
			onclick={() => (panelOpen = !panelOpen)}
		>
			{#if panelOpen}
				<PanelRightClose size={20} />
			{:else}
				<PanelRightOpen size={20} />
			{/if}
		</button>

		<div
			class={[
				'pointer-events-none absolute right-3 left-3 z-10 flex max-h-[calc(100%-6.5rem-var(--tcl-peek))] flex-col gap-2 overflow-y-auto sm:right-auto sm:w-80 md:max-h-[calc(100%-6.5rem)] lg:max-h-[calc(100%-13rem)]',
				feedWarning ? 'top-24' : 'top-14',
			]}
		>
			{#if selection}
				<div
					class="pointer-events-auto rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-lg"
				>
					<div class="flex items-start justify-between gap-2">
						<div class="flex min-w-0 items-center gap-2">
							<span
								class="shrink-0 rounded px-2 py-0.5 text-sm font-bold"
								style:background={colors[selection.line]?.color ?? '#6b7280'}
								style:color={colors[selection.line]?.text ?? '#ffffff'}
								>{lineLabel(selection.line)}</span
							>
							{#if selected}
								<span class="truncate font-medium text-gray-900">
									{selected.destinationName
										? `→ ${selected.destinationName}`
										: selected.direction === 'inbound'
											? 'Sens retour'
											: 'Sens aller'}
								</span>
							{/if}
						</div>
						<button
							type="button"
							class="-mt-1 -mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900"
							aria-label="Fermer et réafficher toutes les lignes"
							onclick={() => (selection = null)}>×</button
						>
					</div>
					{#if selected?.theoretical}
						<TclVehicleStops
							color={colors[selection.line]?.color ?? '#6b7280'}
							last={rail.last}
							next={rail.next}
							{later}
							end={selectedAhead?.end}
							bind:open={laterOpen}
							onStop={chooseStop}
						/>
						<p class="mt-2 text-xs leading-relaxed text-gray-600">
							Position théorique, calculée d'après les horaires : TCL ne publie pas la position des
							rames.
						</p>
					{:else if selected}
						<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
							<span
								class={['rounded-full px-2 py-0.5 text-xs font-medium', delayTone(selected.delay)]}
							>
								{delayLabel(selected.delay)}
							</span>
							{#if selected.age !== null}
								{@const age = selected.age + (now - coarseNow) / 1000}
								<span class="inline-flex items-center gap-1.5 text-xs text-gray-600">
									<span
										class={['size-2 rotate-45', age < AGING_S ? 'bg-emerald-500' : 'bg-amber-500']}
									></span>
									Dernière position reçue il y a {ageLabel(age)}
								</span>
							{/if}
						</div>
						<TclVehicleStops
							color={colors[selection.line]?.color ?? '#6b7280'}
							last={rail.last}
							next={rail.next}
							{later}
							end={selectedAhead?.end}
							bind:open={laterOpen}
							onStop={chooseStop}
						>
							{#snippet vehicle()}
								Véhicule
								<a
									class="font-medium text-gray-900 tabular-nums underline decoration-gray-300 underline-offset-2 hover:decoration-gray-900"
									href={resolve('/transports-en-commun/vehicules/[numero]', {
										numero: selected.number,
									})}>n° {selected.number}</a
								>
							{/snippet}
						</TclVehicleStops>
					{:else}
						<p class="mt-2 text-xs text-gray-600">Ce véhicule n'est plus suivi pour l'instant.</p>
					{/if}
					{@render situationPreview(selectedSituations)}
					<div
						class="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2 text-xs"
					>
						<span class="text-gray-500">
							Seule la ligne {lineLabel(selection.line)} est affichée.
						</span>
						<span class="flex flex-wrap gap-x-3 gap-y-1">
							<a
								class="font-medium text-brand-navy underline-offset-2 hover:underline"
								href={resolve('/transports-en-commun/lignes/[ligne]', { ligne: selection.line })}
								>Fiche →</a
							>
							<a
								class="font-medium text-brand-navy underline-offset-2 hover:underline"
								href={`${resolve('/transports-en-commun/suivi-retard')}?ligne=${encodeURIComponent(selection.line)}`}
								>Retards {lineLabel(selection.line)} →</a
							>
						</span>
					</div>
				</div>
			{/if}

			{#if stopId !== null}
				<div
					class="pointer-events-auto rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-lg"
				>
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<p class="text-xs font-medium tracking-wide text-gray-500 uppercase">Arrêt</p>
							{#if typeof sheet !== 'string' || stopHint}
								<p class="truncate font-semibold text-gray-900">
									{typeof sheet === 'string' ? stopHint?.name : sheet.name}
								</p>
							{:else if sheet === 'loading'}
								<span
									class="mt-1.5 mb-1 block h-3.5 w-36 animate-pulse rounded bg-gray-200 motion-reduce:animate-none"
								></span>
							{/if}
						</div>
						<button
							type="button"
							class="-mt-1 -mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900"
							aria-label="Fermer la fiche de l'arrêt"
							onclick={() => chooseStop(null)}>×</button
						>
					</div>
					{#if sheet === 'loading'}
						<div role="status" aria-label="Chargement de la fiche de l'arrêt">
							<div class="mt-2 flex animate-pulse gap-1 motion-reduce:animate-none">
								<span class="h-5 w-9 rounded bg-gray-200"></span>
								<span class="h-5 w-7 rounded bg-gray-200"></span>
								<span class="h-5 w-9 rounded bg-gray-200"></span>
							</div>
							<h3 class="mt-3 mb-1 text-xs font-semibold tracking-wide text-gray-500 uppercase">
								Prochains passages
							</h3>
							{@render passagesSkeleton()}
						</div>
					{:else if sheet === 'missing'}
						<p class="mt-2 text-xs text-gray-600">Pas de fiche pour cet arrêt.</p>
					{:else if sheet === 'error'}
						<div class="mt-2 flex items-center justify-between gap-3">
							<p class="text-xs text-gray-600">Fiche indisponible pour l'instant.</p>
							<button
								type="button"
								class="h-8 shrink-0 rounded-md border border-gray-300 bg-white px-3 text-xs font-medium text-gray-800 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
								onclick={() => (stopAttempt += 1)}>Réessayer</button
							>
						</div>
					{:else}
						{#if sheet.access && sheet.access.pmr !== null}
							<p
								class={[
									'mt-1 flex items-center gap-1 text-xs',
									sheet.access.pmr ? 'text-gray-600' : 'text-amber-800',
								]}
							>
								<Accessibility class="size-3.5 shrink-0" />
								{sheet.access.pmr
									? 'Accessible en fauteuil roulant'
									: 'Non accessible en fauteuil roulant'}{[
									sheet.access.lift ? 'ascenseur' : null,
									sheet.access.escalator ? 'escalier mécanique' : null,
								]
									.filter(Boolean)
									.map((item) => ` · ${item}`)
									.join('')}
							</p>
						{/if}
						<div class="mt-2 flex flex-wrap items-center gap-1">
							{#each sheet.lines as line (line)}
								<TclLineBadge
									{line}
									label={lineLabel(line)}
									color={colors[line]?.color ?? '#6b7280'}
									text={colors[line]?.text ?? '#ffffff'}
									link
								/>
							{/each}
							{#if sheet.lines.length > 0}
								{@const lines = sheet.lines}
								{@const filtered = filteredTo(lines)}
								<button
									type="button"
									class="ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-gray-300 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-gray-700 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
									title={filtered
										? 'Revenir à toutes les lignes du réseau'
										: 'N’afficher que les lignes qui passent par cet arrêt'}
									onclick={() => filterLines(filtered ? null : lines)}
								>
									{#if filtered}
										<FunnelX class="size-3.5" />
										Tout le réseau
									{:else}
										<Funnel class="size-3.5" />
										Ces lignes seulement
									{/if}
								</button>
							{/if}
						</div>

						{@render situationPreview(stopSituations)}

						<h3 class="mt-3 mb-1 text-xs font-semibold tracking-wide text-gray-500 uppercase">
							Prochains passages
						</h3>
						{#if stopNext === 'loading'}
							<div role="status" aria-label="Chargement des prochains passages">
								{@render passagesSkeleton()}
							</div>
						{:else if stopNext === 'error' || !stopNext.available}
							<p class="text-xs text-gray-600">Prochains passages indisponibles pour l'instant.</p>
						{:else if stopNext.items.length === 0}
							<p class="text-xs text-gray-600">Aucun passage annoncé.</p>
						{:else}
							<ul class="space-y-1">
								{#each stopNext.items as item, index (index)}
									<li class="flex items-center gap-2 text-xs">
										<TclLineBadge
											line={item.line}
											label={lineLabel(item.line)}
											color={colors[item.line]?.color ?? '#6b7280'}
											text={colors[item.line]?.text ?? '#ffffff'}
											link
											class="w-10 px-1 py-0.5 text-xs"
										/>
										<span class="min-w-0 flex-1 truncate text-gray-700">{item.destination}</span>
										<span
											class={[
												'inline-flex shrink-0 items-center gap-1 font-medium tabular-nums',
												item.live ? 'text-gray-900' : 'text-gray-500',
											]}
											title={item.live ? 'Estimé en temps réel' : 'Horaire théorique'}
										>
											{#if item.live}
												<span class="size-1.5 rounded-full bg-emerald-500"></span>
											{/if}
											{waitLabel(item.at)}
										</span>
									</li>
								{/each}
							</ul>
							<p class="mt-1 text-[11px] text-gray-500">
								Point vert : estimé en temps réel par TCL. Sinon : horaire théorique.
							</p>
						{/if}

						<h3 class="mt-3 mb-1 text-xs font-semibold tracking-wide text-gray-500 uppercase">
							Retards observés ici
						</h3>
						{#if sheet.history.rows.length === 0}
							<p class="text-xs text-gray-600">Pas encore de passage mesuré à cet arrêt.</p>
						{:else}
							<ul>
								{#each sheet.history.rows as row (`${row.stopId}|${row.line}|${row.direction}`)}
									{@const key = `${row.stopId}|${row.line}|${row.direction}`}
									{@const open = openDelay === key}
									<li>
										<button
											type="button"
											class="-mx-1 flex w-[calc(100%+0.5rem)] cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-left text-xs hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
											aria-expanded={open}
											onclick={() => (openDelay = open ? null : key)}
										>
											<span
												class="w-10 shrink-0 rounded px-1 py-0.5 text-center font-bold"
												style:background={colors[row.line]?.color ?? '#6b7280'}
												style:color={colors[row.line]?.text ?? '#ffffff'}
												>{lineLabel(row.line)}</span
											>
											{#if stopNext === 'loading'}
												<span class="min-w-0 flex-1">
													<span
														class="block h-3 w-1/2 animate-pulse rounded bg-gray-100 motion-reduce:animate-none"
													></span>
												</span>
											{:else}
												<span class="min-w-0 flex-1 truncate text-gray-700">
													{(stopNext !== 'error' &&
														stopNext.destinations[`${row.stopId}|${row.line}`]) ||
														(row.direction === 'inbound' ? 'sens retour' : 'sens aller')}
												</span>
											{/if}
											<span class="shrink-0 text-right text-gray-900 tabular-nums">
												{shiftLabel(row.median)}
												<span class="text-gray-500">
													· {Math.round(row.late * 100)}&nbsp;% &gt; 3 min
												</span>
											</span>
											<ChevronDown
												size={14}
												class={[
													'shrink-0 text-gray-400 transition-transform',
													open && 'rotate-180',
												]}
											/>
										</button>
										{#if open}
											<div
												class="mt-1.5 mb-2.5 border-l-2 pl-2.5"
												style:border-color={colors[row.line]?.color ?? '#6b7280'}
												{@attach reveal}
											>
												<TclStopDelayDetail
													n={row.n}
													median={row.median}
													late={row.late}
													bins={row.bins}
													week={row.week}
													weekend={row.weekend}
													{currentHour}
													{today}
												/>
											</div>
										{/if}
									</li>
								{/each}
							</ul>
							<p class="mt-1 text-[11px] text-gray-500">
								Écart habituel à l'horaire sur {sheet.history.days} jour{sheet.history.days > 1
									? 's'
									: ''} de relevés, et part des passages en retard de plus de 3 min. Cliquez sur une
								ligne pour voir le détail heure par heure.
							</p>
						{/if}
					{/if}
				</div>
			{/if}
		</div>

		{#if filtersHideAll}
			<div
				class="absolute top-1/2 left-1/2 z-10 w-72 max-w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gray-200 bg-white p-4 text-center text-sm shadow-lg"
			>
				<p class="text-gray-800">Vos filtres masquent tous les véhicules.</p>
				<button
					type="button"
					class="mt-3 h-9 rounded-md bg-brand-navy px-3 text-sm font-medium text-white"
					onclick={showEverything}>Tout afficher</button
				>
			</div>
		{/if}
	</div>

	{#if panelOpen}
		<aside
			class="hidden h-full w-80 shrink-0 flex-col border-l border-gray-200 bg-white shadow-xl md:flex"
			aria-label="Réglages de la carte"
		>
			<div class="border-b border-gray-200 p-3">
				<p class="mb-2 text-base font-bold text-gray-900">Bus et trams TCL</p>
				{@render primary()}
			</div>
			<div class="min-h-0 flex-1 overflow-y-auto p-3">
				{@render filters(false)}
			</div>
		</aside>
	{/if}

	<div class="md:hidden">
		<MobileDrawer
			bind:this={drawer}
			open={true}
			peek
			dismissible={false}
			backdrop={false}
			snapPoints={[0.55, 0.9]}
			initialSnapPoint={-1}
			class="z-30"
		>
			{#snippet header()}
				<div bind:clientHeight={peekContent}>
					{@render primary()}
				</div>
			{/snippet}
			<div class="px-2 pt-1">
				{@render filters(true)}
			</div>
		</MobileDrawer>
	</div>
</div>

<Dialog.Root bind:open={situationsOpen}>
	<Dialog.Content class="flex max-h-[85dvh] flex-col sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title>Perturbations en cours ou à venir</Dialog.Title>
		</Dialog.Header>
		<div class="-mr-2 flex-1 overflow-y-auto pr-2">
			<TclSituations situations={situationsShown} showLines />
		</div>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={embedOpen}>
	<Dialog.Content class="flex max-h-[85dvh] flex-col sm:max-w-xl">
		<Dialog.Header>
			<Dialog.Title>Intégrer cette carte</Dialog.Title>
		</Dialog.Header>
		<div class="space-y-3 text-sm leading-relaxed text-gray-700">
			<p>
				Copiez ce code dans une page web pour y afficher les véhicules en direct{lines
					? ` des lignes ${lines.map(lineLabel).join(', ')}`
					: ' de tout le réseau'}{colorMode === 'delay' ? ', colorés selon leur retard' : ''}. Pour
				changer les lignes ou les couleurs, modifiez la carte puis revenez ici.
			</p>
			<textarea
				readonly
				rows="4"
				class="w-full resize-none rounded-md border border-gray-300 bg-gray-50 p-2 font-mono text-xs text-gray-800"
				onfocus={(event) => event.currentTarget.select()}>{embedCode}</textarea
			>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<a
					href={embedUrl}
					target="_blank"
					rel="noopener"
					class="font-medium text-brand-navy underline-offset-2 hover:underline">Aperçu ↗</a
				>
				<button
					type="button"
					class="h-9 rounded-md bg-brand-navy px-3 text-sm font-medium text-white hover:bg-brand-navy/90"
					onclick={copyEmbed}>{embedCopied ? 'Copié' : 'Copier le code'}</button
				>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>
