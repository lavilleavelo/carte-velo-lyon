<script lang="ts">
	import TclLineBadge from '$lib/components/tcl/TclLineBadge.svelte';
	import TclHeatmap from '$lib/components/tcl/TclHeatmap.svelte';
	import TclLineChart from '$lib/components/tcl/TclLineChart.svelte';
	import TclLiveMap, {
		type MapCourse,
		type MapShape,
		type MapVehicle,
	} from '$lib/components/tcl/TclLiveMap.svelte';
	import TclInfo from '$lib/components/tcl/TclInfo.svelte';
	import TclSection from '$lib/components/tcl/TclSection.svelte';
	import TclSituations from '$lib/components/tcl/TclSituations.svelte';
	import Accessibility from '@lucide/svelte/icons/accessibility';
	import TclStat from '$lib/components/tcl/TclStat.svelte';
	import TclToggle from '$lib/components/tcl/TclToggle.svelte';
	import Ban from '@lucide/svelte/icons/ban';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { DELAY_BINS } from '$lib/components/tcl/delays';
	import { attachStops, decodePath, type RoutePath } from '$lib/components/tcl/routePath';
	import TclVehicleStops from '$lib/components/tcl/TclVehicleStops.svelte';
	import TclVehicleTip from '$lib/components/tcl/TclVehicleTip.svelte';
	import TclDelayMap from '$lib/components/tcl/TclDelayMap.svelte';
	import TclMapLegend from '$lib/components/tcl/TclMapLegend.svelte';
	import TclRouteProfiles from '$lib/components/tcl/TclRouteProfiles.svelte';
	import {
		durationLabel,
		HEATMAP_BINS,
		MAP_BINS,
		mapLegend,
		NEUTRAL,
		PERIOD_COLORS,
		RELIEF_GROUND,
		SPENT_BINS,
		type MapMetric,
	} from '$lib/components/tcl/delayMap';
	import { expectedTime, passedTime } from '$lib/components/tcl/stopTimes';
	import { trainsAt } from '$lib/components/tcl/underground';
	import {
		aheadKey,
		createAheads,
		drifts,
		tipStops,
		upcoming,
	} from '$lib/components/tcl/vehicleAhead';
	import { untrack } from 'svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const sheet = $derived(data.sheet);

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

	const UNKNOWN = '#d1d5db';
	const AGING_S = 90;
	const GONE_S = 150;
	const LIVE_GLIDE_MS = 5_000;
	const HOVER_DELAY_MS = 120;
	const FALLBACK_POLL_MS = 15_000;
	const TRIPS_REFRESH_MS = 120_000;
	const LONG_PAUSE_DAYS = 7;
	const NAVY = 'var(--color-brand-navy)';
	const NETWORK = '#9ca3af';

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
	const numberFormat = new Intl.NumberFormat('fr-FR');
	const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' });

	function readParams(params: URLSearchParams) {
		const sens = params.get('sens');
		const carte = params.get('carte');
		return {
			direction: sens === 'retour' ? 'inbound' : sens === 'aller' ? 'outbound' : null,
			view: carte === 'relief' ? 'relief' : carte === 'carres' ? 'cells' : 'live',
			metric: params.get('mesure') === 'temps' ? 'spent' : 'lost',
		} as const;
	}

	const initialParams = readParams(page.url.searchParams);
	let directionKey = $state<string | null>(initialParams.direction);
	let markedStop = $state<number | null>(null);
	let mapView = $state<'live' | 'cells' | 'relief'>(initialParams.view);
	let delayMetric = $state<MapMetric>(initialParams.metric);

	afterNavigate(({ to }) => {
		if (to) {
			const params = readParams(to.url.searchParams);
			directionKey = params.direction;
			mapView = params.view;
			delayMetric = params.metric;
		}
	});

	function setOption(apply: () => void) {
		apply();
		const url = new URL(page.url);
		const values = {
			sens:
				direction && direction.key !== sheet.directions[0]?.key
					? direction.key === 'inbound'
						? 'retour'
						: 'aller'
					: null,
			carte: mapView === 'relief' ? 'relief' : mapView === 'cells' ? 'carres' : null,
			mesure: delayMetric === 'spent' ? 'temps' : null,
		};
		for (const [name, value] of Object.entries(values)) {
			if (value === null) {
				url.searchParams.delete(name);
			} else {
				url.searchParams.set(name, value);
			}
		}
		replaceState(url, page.state);
	}
	let selectedId = $state<string | null>(null);
	let hoverId = $state<string | null>(null);
	let laterOpen = $state(false);
	let live = $derived(sheet.now);
	let trips = $derived(sheet.trips);
	let now = $state(Date.now());
	let clockOffset = $state(0);
	let paths = $state.raw(new Map<string, RoutePath[]>());
	let mapBox = $state<HTMLDivElement | null>(null);

	const direction = $derived(
		sheet.directions.find((item) => item.key === directionKey) ?? sheet.directions[0] ?? null,
	);
	const timedStops = $derived(direction?.stops.some((stop) => stop.dwell !== null) ?? false);
	const subtitle = $derived(
		[
			sheet.kindLabel,
			...(direction
				? [
						`${direction.stops.length} arrêts`,
						`${formatDuration(direction.service.duration)} de terminus à terminus`,
					]
				: []),
		].join(' · '),
	);
	const underground = $derived(sheet.kind === 'metro' || sheet.kind === 'funicular');
	const vehicleNoun = $derived(
		underground ? 'rame' : sheet.kind === 'boat' ? 'bateau' : 'véhicule',
	);
	const coarseNow = $derived(Math.floor(now / 5_000) * 5_000);
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 1_000);
		return () => clearInterval(timer);
	});

	$effect(() => {
		const line = sheet.line;
		if (underground) {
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
			const params = new URLSearchParams({ ligne: line });
			if (live.receivedAt) {
				params.set('apres', live.receivedAt);
			}
			const response = await fetch(`/api/tcl/vehicules?${params}`).catch(() => null);
			if (stopped) {
				return;
			}
			if (!response?.ok) {
				errors += 1;
				plan(Math.min(60_000, FALLBACK_POLL_MS * 1.5 ** (errors - 1)));
				return;
			}
			errors = 0;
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
		const line = sheet.line;
		if (!underground) {
			return;
		}
		const timer = setInterval(async () => {
			if (document.visibilityState !== 'visible') {
				return;
			}
			const response = await fetch('/api/tcl/metro/courses').catch(() => null);
			if (response?.ok && line === sheet.line) {
				const body = (await response.json()) as { trips: typeof trips };
				trips = body.trips.filter((trip) => trip.line === line);
			}
		}, TRIPS_REFRESH_MS);
		return () => clearInterval(timer);
	});

	$effect(() => {
		const line = sheet.line;
		let stopped = false;
		paths = new Map();
		fetch(`/api/tcl/traces?lignes=${encodeURIComponent(line)}`)
			.then(async (response) => {
				if (!response.ok || stopped) {
					return;
				}
				const body = (await response.json()) as {
					lines: Record<string, { d: string; p: number[] }[]>;
					stops?: Record<string, { outbound: number[]; inbound: number[] }>;
				};
				const next = new Map<string, RoutePath[]>();
				for (const [code, traces] of Object.entries(body.lines)) {
					for (const trace of traces) {
						const path = decodePath(trace.p);
						if (path) {
							const stops = body.stops?.[code];
							if (stops) {
								attachStops(
									path,
									trace.d === 'outbound'
										? stops.outbound
										: trace.d === 'inbound'
											? stops.inbound
											: [...stops.outbound, ...stops.inbound],
								);
							}
							const key = `${code}|${trace.d}`;
							next.set(key, [...(next.get(key) ?? []), path]);
						}
					}
				}
				paths = next;
			})
			.catch(() => {});
		return () => {
			stopped = true;
		};
	});

	function noonOf(day: string): Date {
		return new Date(`${day}T12:00:00`);
	}

	function plural(count: number, word: string): string {
		return `${numberFormat.format(count)} ${word}${count > 1 ? (word.endsWith('eau') ? 'x' : 's') : ''}`;
	}

	function clock(seconds: number | null): string {
		if (seconds === null) {
			return '—';
		}
		const minutes = Math.floor(seconds / 60);
		return `${Math.floor(minutes / 60) % 24}\u00a0h\u00a0${String(minutes % 60).padStart(2, '0')}`;
	}

	function formatDuration(seconds: number | null): string {
		if (seconds === null) {
			return '—';
		}
		const minutes = Math.round(seconds / 60);
		return minutes >= 60
			? `${Math.floor(minutes / 60)}\u00a0h\u00a0${String(minutes % 60).padStart(2, '0')}`
			: `${minutes}\u00a0min`;
	}

	function formatMinutes(value: number | null | undefined): string {
		return value === null || value === undefined
			? '—'
			: `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}\u00a0min`;
	}

	function formatDay(value: unknown): string {
		return value instanceof Date ? dayFormat.format(value) : String(value);
	}

	function formatLongDay(value: unknown): string {
		return value instanceof Date ? longDayFormat.format(value) : String(value);
	}

	function formatHour(value: unknown): string {
		return Number.isInteger(value) ? `${Number(value) % 24} h` : '';
	}

	function formatHourRange(value: unknown): string {
		return `de ${Number(value) % 24} h à ${(Number(value) + 1) % 24} h`;
	}

	function shift(seconds: number): string {
		const total = Math.round(Math.abs(seconds));
		if (total < 30) {
			return 'à l’heure';
		}
		const minutes = Math.floor(total / 60);
		const rest = total % 60;
		const text =
			minutes === 0
				? `${rest}\u00a0s`
				: rest === 0
					? `${minutes}\u00a0min`
					: `${minutes}\u00a0min\u00a0${String(rest).padStart(2, '0')}`;
		return `${seconds > 0 ? '+' : '−'}${text}`;
	}

	function elapsed(seconds: number): string {
		const minutes = Math.floor(seconds / 60);
		const rest = seconds % 60;
		return minutes === 0
			? `${rest}\u00a0s`
			: rest === 0
				? `${minutes}\u00a0min`
				: `${minutes}\u00a0min\u00a0${String(rest).padStart(2, '0')}`;
	}

	function standing(seconds: number, already: boolean): string {
		const still = already ? ' déjà' : '';
		if (seconds >= 30) {
			return `a${still} ${elapsed(seconds)} de retard`;
		}
		if (seconds <= -30) {
			return `a${still} ${elapsed(-seconds)} d’avance`;
		}
		return 'est à l’heure';
	}

	function afterStart(seconds: number): string {
		const minutes = Math.round(seconds / 60);
		return minutes < 1 ? 'moins d’une minute après le départ' : `${minutes} min après le départ`;
	}

	function shiftTone(seconds: number | null): string {
		if (seconds === null || Math.abs(seconds) < 60) {
			return 'bg-gray-100 text-gray-700';
		}
		if (seconds < 0) {
			return 'bg-blue-100 text-blue-800';
		}
		return seconds < 180 ? 'bg-orange-100 text-orange-800' : 'bg-orange-200 text-orange-900';
	}

	function median(values: number[]): number | null {
		if (values.length === 0) {
			return null;
		}
		const sorted = [...values].sort((a, b) => a - b);
		const middle = (sorted.length - 1) / 2;
		return (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2;
	}

	const service = $derived.by(() => {
		const items = sheet.directions.map((item) => item.service).filter((item) => item.trips > 0);
		if (items.length === 0) {
			return null;
		}
		const busiest = Math.max(
			...items.flatMap((item) => item.hourly.map((hour) => hour.departures)),
		);
		return {
			trips: items.reduce((sum, item) => sum + item.trips, 0),
			first: Math.min(...items.map((item) => item.first ?? Infinity)),
			last: Math.max(...items.map((item) => item.last ?? -Infinity)),
			headway: busiest > 0 ? Math.max(1, Math.round(60 / busiest)) : null,
		};
	});

	const serviceHours = $derived.by(() => {
		const hours = sheet.directions.flatMap((item) => item.service.hourly.map((hour) => hour.hour));
		if (hours.length === 0) {
			return [];
		}
		const first = Math.min(...hours);
		return Array.from({ length: Math.max(...hours) - first + 1 }, (_, index) => first + index);
	});

	const busiestHour = $derived(
		Math.max(
			1,
			...sheet.directions.flatMap((item) => item.service.hourly.map((hour) => hour.departures)),
		),
	);

	const shown = $derived.by((): Shown[] => {
		if (underground) {
			return trainsAt(trips, paths, (now + clockOffset) / 1000).map((train) => ({
				id: `rame|${train.id}`,
				number: '',
				line: sheet.line,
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
		}
		return live.vehicles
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
				stopAimed: vehicle.stopAimed,
				nextStopName: vehicle.nextStopName,
				nextStopId: vehicle.nextStop,
				nextStopAimed: vehicle.nextStopAimed,
				age: (coarseNow + clockOffset - Date.parse(vehicle.recordedAt)) / 1000,
				fixAt: Date.parse(vehicle.recordedAt),
				speed: vehicle.speed,
				theoretical: false,
			}))
			.filter((vehicle) => vehicle.age < GONE_S);
	});

	const selected = $derived(shown.find((vehicle) => vehicle.id === selectedId) ?? null);
	const hoverVehicle = $derived(
		hoverId === null ? null : (shown.find((vehicle) => vehicle.id === hoverId) ?? null),
	);
	const hoverAheadKey = $derived(aheadKey(hoverVehicle));
	const selectedAheadKey = $derived(aheadKey(selected));
	const aheads = createAheads();

	$effect(() => {
		if (hoverAheadKey === null) {
			return;
		}
		const vehicle = untrack(() => hoverVehicle);
		const timer = setTimeout(() => vehicle && aheads.load(vehicle, selectedId), HOVER_DELAY_MS);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		if (selectedAheadKey !== null) {
			untrack(() => selected && aheads.load(selected, selected.id));
		}
	});

	const selectedAhead = $derived(
		selected ? aheads.of(selected, trips, (now + clockOffset) / 1000) : null,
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
		const ahead = aheads.of(vehicle, trips, at);
		const age = vehicle.age === null ? null : vehicle.age + (now - coarseNow) / 1000;
		return {
			vehicle,
			...tipStops(upcoming(vehicle, ahead.stops, at)),
			end: ahead.end,
			loading: ahead.loading,
			status: vehicle.theoretical
				? { label: 'Position théorique', tone: 'bg-gray-100 text-gray-700' }
				: {
						label: vehicle.delay === null ? 'Retard inconnu' : shift(vehicle.delay),
						tone: shiftTone(vehicle.delay),
					},
			age: age === null ? null : { label: `il y a ${ageLabel(age)}`, fresh: age < AGING_S },
		};
	});

	const rail = $derived.by(() => {
		if (!selected) {
			return { last: null, next: null };
		}
		const delay = selected.theoretical ? null : selected.delay;
		const drifting = drifts(selected, (coarseNow + clockOffset) / 1000);
		return {
			last: selected.stopName
				? {
						name: selected.stopName,
						id: null,
						time: drifting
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
						id: null,
						time: drifting
							? null
							: expectedTime(selected.nextStopAimed, delay, (coarseNow + clockOffset) / 1000),
					}
				: null,
		};
	});

	function daysUntil(day: string): number {
		return Math.round((noonOf(day).getTime() - noonOf(sheet.today).getTime()) / 86_400_000);
	}

	const pause = $derived.by(() => {
		if (!sheet.pause || shown.length > 0) {
			return null;
		}
		const planned = sheet.pause.resume ? daysUntil(sheet.pause.resume) : null;
		const long = planned === null || planned >= LONG_PAUSE_DAYS;
		const ends = sheet.situations
			.flatMap((situation) =>
				situation.active && situation.to !== null ? [parisDay.format(situation.to)] : [],
			)
			.sort();
		const announced = long ? (ends.at(-1) ?? null) : null;
		const resume =
			announced !== null && (sheet.pause.resume === null || announced > sheet.pause.resume)
				? announced
				: sheet.pause.resume;
		return {
			...sheet.pause,
			resume,
			announced: resume !== sheet.pause.resume,
			days: resume ? daysUntil(resume) : null,
			long,
		};
	});

	const mapVehicles = $derived(
		shown.map(
			(vehicle): MapVehicle => ({
				id: vehicle.id,
				line: sheet.line,
				lat: vehicle.lat,
				lon: vehicle.lon,
				bearing: vehicle.bearing,
				direction: vehicle.direction,
				fixAt: vehicle.fixAt,
				speed: vehicle.speed,
				theoretical: vehicle.theoretical,
				boat: sheet.kind === 'boat',
				color: vehicle.theoretical ? sheet.color : delayColor(vehicle.delay),
				lineColor: sheet.color,
				textColor: vehicle.theoretical ? sheet.text : '#111827',
				aging: vehicle.age !== null && vehicle.age >= AGING_S,
				label: vehicle.theoretical ? undefined : delayMark(vehicle.delay),
			}),
		),
	);

	const liveDelay = $derived(
		median(shown.flatMap((vehicle) => (vehicle.delay === null ? [] : [vehicle.delay]))),
	);

	const liveGroups = $derived.by(() => {
		const groups: { label: string; vehicles: Shown[] }[] = [];
		for (const vehicle of shown) {
			const known = sheet.directions.find((item) => item.key === vehicle.direction);
			const label = vehicle.destinationName ?? known?.headsign ?? 'Destination inconnue';
			const group = groups.find((item) => item.label === label);
			if (group) {
				group.vehicles.push(vehicle);
			} else {
				groups.push({ label, vehicles: [vehicle] });
			}
		}
		return groups.sort((a, b) => b.vehicles.length - a.vehicles.length);
	});

	const measured = $derived(sheet.punctuality.overall.n > 0);

	const mainRoutes = $derived.by(() => {
		const wanted = direction?.key === 'inbound' ? 'retour' : 'aller';
		return sheet.routes.features.filter(
			(feature) => feature.properties.direction.toLowerCase() === wanted,
		);
	});

	const course = $derived.by((): MapCourse | null => {
		if (!selected || later.length === 0) {
			return null;
		}
		const positions = new Map(
			sheet.directions.flatMap((item) => item.stops).map((stop) => [stop.id, stop]),
		);
		const stops = later.flatMap((stop) => {
			const position = stop.id === null ? undefined : positions.get(stop.id);
			return position
				? [{ lat: position.lat, lon: position.lon, name: stop.name, time: stop.time?.at }]
				: [];
		});
		return stops.length > 0 ? { color: sheet.color, stops } : null;
	});

	const mapShapes = $derived.by(() => {
		const all = sheet.routes.features;
		const main = mainRoutes;
		const last = (direction?.stops.length ?? 0) - 1;
		const shape = (routes: typeof all, stops: MapShape['stops']): MapShape => ({
			line: sheet.line,
			color: sheet.color,
			width: 4,
			routes,
			stops,
		});
		return {
			shapes: [
				shape(
					main.length > 0 ? main : all,
					(direction?.stops ?? []).map((stop, index) => ({
						id: stop.id,
						name: stop.name,
						lat: stop.lat,
						lon: stop.lon,
						end: index === 0 || index === last,
					})),
				),
			],
			baseShapes:
				main.length > 0 && main.length < all.length
					? [
							shape(
								all.filter((feature) => !main.includes(feature)),
								[],
							),
						]
					: [],
		};
	});

	const marked = $derived(
		markedStop === null ? null : (direction?.stops.find((stop) => stop.id === markedStop) ?? null),
	);

	const delayScale = $derived.by(() => {
		const values = sheet.directions.flatMap((item) =>
			item.stops.flatMap((stop) => (stop.delay ? [stop.delay[1]] : [])),
		);
		return { low: Math.min(0, ...values), high: Math.max(180, ...values) };
	});

	const delayCells = $derived(
		sheet.delayMap && direction ? sheet.delayMap.cells[direction.key] : [],
	);
	const delayRidges = $derived(
		sheet.delayMap?.ridges.filter((ridge) => ridge.direction === direction?.key) ?? [],
	);
	const mapViews = $derived([
		{ key: 'live', label: underground ? 'Positions' : 'En direct' },
		...(delayCells.length > 0 ? [{ key: 'cells', label: 'Carrés' }] : []),
		...(delayRidges.length > 0 ? [{ key: 'relief', label: 'Relief 3D' }] : []),
	]);
	const shownView = $derived(mapViews.some((view) => view.key === mapView) ? mapView : 'live');
	const delayRoutes = $derived({
		type: 'FeatureCollection' as const,
		features: mainRoutes.length > 0 ? mainRoutes : sheet.routes.features,
	});
	const profileRoute = $derived(
		sheet.profiles.find(
			(profile) =>
				profile.direction === direction?.key &&
				profile.segments.before.some((segment) => segment !== null),
		) ?? null,
	);
	const METRIC_OPTIONS = [
		{ key: 'spent', label: 'Temps passé' },
		{ key: 'lost', label: 'Retard pris' },
	];

	const formation = $derived.by(() => {
		const timed = (direction?.stops ?? []).flatMap((stop) =>
			stop.delay ? [{ name: stop.name, planned: stop.planned, delay: stop.delay[1] }] : [],
		);
		if (timed.length < 3) {
			return null;
		}
		const first = timed[0];
		const last = timed[timed.length - 1];
		const smooth = timed.map((stop, index) =>
			index === 0 || index === timed.length - 1
				? stop.delay
				: median(timed.slice(index - 1, index + 2).map((item) => item.delay))!,
		);
		let low = 0;
		let rise = { value: 0, from: first, to: first };
		smooth.forEach((value, index) => {
			if (value - smooth[low] > rise.value) {
				rise = { value: value - smooth[low], from: timed[low], to: timed[index] };
			}
			if (value < smooth[low]) {
				low = index;
			}
		});
		const noun = sheet.kind === 'tram' ? 'tram' : sheet.kind === 'boat' ? 'bateau' : 'bus';
		const stretch = `entre ${rise.from.name} et ${rise.to.name}`;
		return {
			verdict:
				rise.value >= 90 && rise.value > first.delay
					? `Le ${noun} prend surtout du retard en route : ${elapsed(rise.value)} ${stretch}.`
					: rise.value >= 90
						? `L’essentiel du retard est déjà là au départ. En route, le ${noun} en prend surtout ${stretch} (${elapsed(rise.value)}).`
						: first.delay >= 60
							? 'Le retard est déjà là au départ : il ne se forme pas en route.'
							: first.delay <= -60
								? 'L’avance est déjà là au départ.'
								: `Le ${noun} reste proche de l’horaire tout le long.`,
			detail: `À ${first.name}, ${afterStart(first.planned)}, il ${standing(first.delay, true)} ; à ${last.name}, il ${standing(last.delay, false)}.`,
		};
	});

	function delayBar(seconds: number): { left: number; width: number } {
		const { low, high } = delayScale;
		const at = (value: number) =>
			((Math.max(low, Math.min(high, value)) - low) / (high - low)) * 100;
		const zero = at(0);
		const end = at(seconds);
		return { left: Math.min(zero, end), width: Math.max(2, Math.abs(end - zero)) };
	}

	const daily = $derived(
		sheet.punctuality.daily.map((row) => ({
			date: noonOf(row.day),
			line: row.line.median,
			network: row.network.median,
		})),
	);

	const runs = $derived(sheet.runs);

	const access = $derived.by(() => {
		const known = direction?.stops.filter((stop) => stop.pmr !== null) ?? [];
		return known.length === 0
			? null
			: { known: known.length, accessible: known.filter((stop) => stop.pmr).length };
	});

	function rate(value: { planned: number; seen: number }): number | null {
		return value.planned > 0 ? (value.seen / value.planned) * 100 : null;
	}

	function formatPercent(value: number | null | undefined): string {
		return value === null || value === undefined
			? '—'
			: `${value.toLocaleString('fr-FR', { maximumFractionDigits: value >= 99.5 ? 1 : 0 })}\u00a0%`;
	}

	function percentLabel(value: { planned: number; seen: number }): string {
		return formatPercent(rate(value));
	}

	const runDaily = $derived(
		(runs?.daily ?? []).map((row) => ({
			date: noonOf(row.day),
			line: rate(row),
			network: rate(row.network),
		})),
	);

	const runHourly = $derived(
		(runs?.hourly ?? [])
			.filter((row) => row.planned >= 3)
			.map((row) => ({ hour: row.hour < 4 ? row.hour + 24 : row.hour, rate: rate(row) }))
			.sort((a, b) => a.hour - b.hour),
	);

	const worstHour = $derived(
		(runs?.hourly ?? [])
			.filter((row) => row.planned >= 10 && row.seen < row.planned)
			.sort((a, b) => a.seen / a.planned - b.seen / b.planned)[0] ?? null,
	);

	const hourly = $derived(
		sheet.punctuality.hourly
			.map((row) => ({
				hour: row.hour < 4 ? row.hour + 24 : row.hour,
				median: row.median,
				p90: row.p90,
			}))
			.sort((a, b) => a.hour - b.hour),
	);

	type HeatmapMetric = 'median' | 'p90';

	const HEATMAP_OPTIONS: { key: HeatmapMetric; label: string }[] = [
		{ key: 'median', label: 'Retard habituel' },
		{ key: 'p90', label: 'Gros retards' },
	];

	let metric = $state<HeatmapMetric>('median');

	const hourProfile = $derived.by(() => {
		const byHour = new Map(sheet.punctuality.hourly.map((row) => [row.hour, row]));
		const values = (line: boolean) =>
			Array.from({ length: 24 }, (_, hour) => {
				const row = byHour.get(hour);
				return (line ? row?.[metric] : row?.network[metric]) ?? null;
			});
		return [
			{
				key: 'line',
				label: `Ligne ${sheet.label}`,
				shortLabel: 'sur la ligne',
				color: NAVY,
				values: values(true),
			},
			{
				key: 'network',
				label: 'Tout le réseau',
				shortLabel: 'sur tout le réseau',
				color: NETWORK,
				values: values(false),
			},
		];
	});

	function delayColor(delay: number | null): string {
		if (delay === null) {
			return UNKNOWN;
		}
		return DELAY_BINS.find((bin) => delay < bin.max)?.color ?? UNKNOWN;
	}

	function delayMark(delay: number | null): string {
		if (delay === null) {
			return '';
		}
		const minutes = Math.round(Math.abs(delay) / 60);
		return minutes === 0 ? '0' : `${delay > 0 ? '+' : '−'}${minutes}`;
	}

	function ageLabel(seconds: number): string {
		const total = Math.max(0, Math.round(seconds));
		return total < 60
			? `${total} s`
			: `${Math.floor(total / 60)} min ${String(total % 60).padStart(2, '0')}`;
	}

	function locate(id: string) {
		selectedId = id;
		mapBox?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}

	function showStop(id: number | null) {
		if (id === null) {
			return;
		}
		markedStop = id;
		const index = direction?.stops.findIndex((stop) => stop.id === id) ?? -1;
		document
			.getElementById(`arret-${index}`)
			?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}

	const lineQuery = $derived(`?ligne=${encodeURIComponent(sheet.line)}`);
	const HEADER_LINK =
		'inline-flex h-9 shrink-0 items-center rounded-lg bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/20';
	const TEXT_LINK = 'text-sm font-medium text-brand-navy underline-offset-2 hover:underline';
</script>

{#snippet vehicleTip(id: string)}
	{#if tipData && tipData.vehicle.id === id}
		{@const vehicle = tipData.vehicle}
		<TclVehicleTip
			label={sheet.label}
			color={sheet.color}
			text={sheet.text}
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

<div class="py-4 md:py-6">
	<header class="mb-4 rounded-2xl bg-brand-navy px-5 py-4 text-white shadow-lg md:px-8 md:py-5">
		<a
			href={resolve('/transports-en-commun/lignes')}
			class="text-xs text-white/75 underline-offset-2 hover:text-white hover:underline"
			>← Toutes les lignes</a
		>
		<div class="mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
			<div class="flex min-w-0 items-center gap-3 md:gap-4">
				<TclLineBadge
					line={sheet.line}
					label={sheet.label}
					color={sheet.color}
					text={sheet.text}
					class="px-3 py-1.5 text-xl ring-2 ring-white/80 md:text-2xl"
				/>
				<div class="min-w-0">
					<h1 class="text-xl font-bold md:text-3xl">
						<span class="sr-only">Ligne {sheet.label} : </span>{sheet.name ||
							`Ligne ${sheet.label}`}
					</h1>
					<p class="mt-1 text-sm text-white/90">
						{subtitle}
					</p>
				</div>
			</div>
			<div class="flex flex-wrap gap-2">
				<a href={`${resolve('/transports-en-commun')}${lineQuery}`} class={HEADER_LINK}
					>Carte en direct →</a
				>
				{#if measured}
					<a
						href={`${resolve('/transports-en-commun/suivi-retard')}${lineQuery}`}
						class={HEADER_LINK}>Retards détaillés →</a
					>
				{/if}
			</div>
		</div>
	</header>

	{#if pause}
		<section
			aria-label="État du service"
			class={[
				'mb-6 flex gap-3 rounded-xl border px-4 py-3 text-sm',
				pause.long ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-gray-50',
			]}
		>
			<Ban class={['mt-0.5 size-4 shrink-0', pause.long ? 'text-red-700' : 'text-gray-500']} />
			<div class="min-w-0">
				<p class="font-semibold text-gray-900">
					{pause.long ? 'La ligne ne circule pas actuellement' : 'Pas de service aujourd’hui'}
				</p>
				<p class="mt-0.5 leading-relaxed text-gray-700">
					Aucune course n’est prévue aujourd’hui dans les horaires publiés.
					{#if pause.resume && pause.announced}
						Interruption annoncée par TCL jusqu’au
						<strong class="font-semibold text-gray-900"
							>{fullDayFormat.format(noonOf(pause.resume))}</strong
						>{pause.days !== null && pause.days > 1 ? ` (dans ${pause.days} jours)` : ''}.
					{:else if pause.resume}
						{pause.long ? 'Reprise prévue le' : 'Prochain jour de circulation :'}
						<strong class="font-semibold text-gray-900"
							>{fullDayFormat.format(noonOf(pause.resume))}</strong
						>{pause.days !== null && pause.days > 1 ? ` (dans ${pause.days} jours)` : ''}.
					{:else}
						Aucune reprise n’y figure{pause.until
							? ` d’ici le ${fullDayFormat.format(noonOf(pause.until))}`
							: ''}.
					{/if}
				</p>
				{#if pause.relays.length > 0}
					<p class="mt-2 flex flex-wrap items-center gap-2 text-gray-700">
						Bus relais en service aujourd’hui :
						{#each pause.relays as other (other)}
							{@const badge = sheet.badges[other]}
							<TclLineBadge
								line={other}
								label={badge.label}
								color={badge.color}
								text={badge.text}
								link
							/>
						{/each}
					</p>
				{/if}
			</div>
		</section>
	{/if}

	{#if sheet.situations.length > 0}
		<section aria-label="Perturbations sur la ligne" class="mb-6">
			<TclSituations
				situations={sheet.situations}
				compact={sheet.situations.length > 2}
				limit={3}
			/>
		</section>
	{/if}

	<div class="mb-10 grid grid-cols-2 gap-3 lg:grid-cols-4">
		{#if underground}
			<TclStat
				label="En circulation"
				value={plural(shown.length, vehicleNoun)}
				note={pause
					? 'Aucune course prévue aujourd’hui.'
					: 'D’après les horaires : TCL ne publie pas la position des rames.'}
			/>
		{:else if live.receivedAt === null}
			<TclStat
				label="En circulation"
				value="—"
				note="Positions en direct indisponibles pour l’instant."
			/>
		{:else}
			<TclStat
				label="En circulation"
				value={plural(shown.length, vehicleNoun)}
				note={liveDelay === null
					? 'Positions en direct, mises à jour toutes les 30 s.'
					: `Écart médian à l’horaire en ce moment : ${shift(liveDelay)}.`}
			/>
		{/if}
		<TclStat
			label="Retard habituel"
			value={formatMinutes(sheet.punctuality.overall.median)}
			note={measured
				? `La moitié des véhicules ont moins de retard. Réseau : ${formatMinutes(sheet.punctuality.network.median)}.`
				: underground
					? 'Pas de mesure : TCL ne publie pas la position des rames.'
					: 'Pas encore de mesure sur cette ligne.'}
		/>
		<TclStat
			label="Gros retards"
			value={formatMinutes(sheet.punctuality.overall.p90)}
			note={measured
				? `1 véhicule sur 10 dépasse ce retard. Réseau : ${formatMinutes(sheet.punctuality.network.p90)}.`
				: null}
		/>
		<TclStat
			label="Service aujourd’hui"
			value={service ? `${clock(service.first)} – ${clock(service.last)}` : '—'}
			note={service
				? `${plural(service.trips, 'course')} prévue${service.trips > 1 ? 's' : ''}${service.headway ? `, jusqu’à un départ toutes les ${service.headway} min` : ''}.`
				: 'Aucune course prévue aujourd’hui.'}
		/>
	</div>

	{#snippet stopNotes()}
		<p>
			À chaque arrêt, l’écart affiché est la médiane de la différence entre l’heure de passage
			mesurée par GPS et l’heure prévue. Le départ du terminus n’est pas mesuré, car le véhicule y
			stationne avant de partir : le premier écart est celui du premier arrêt.
		</p>
		{#if timedStops}
			<p>
				Le temps à l’arrêt est le temps moyen passé à moins de 40 m de l’arrêt : approche, arrêt et
				redémarrage. Un feu ou un bouchon dans ce rayon y compte aussi. Il apparaît à partir de 10
				passages mesurés, hors terminus.
			</p>
		{/if}
		<p>
			L’écart est mesuré à l’arrivée à l’arrêt, et l’horaire ne donne qu’une heure par arrêt. Le
			temps passé à un arrêt se retrouve donc dans l’écart de l’arrêt suivant : un écart qui remonte
			juste après un arrêt long vient souvent de cet arrêt.
		</p>
		<p>
			Un écart qui baisse d’un arrêt au suivant ne veut pas dire que le véhicule roule plus vite
			qu’ailleurs : l’horaire lui laisse plus de temps qu’il n’en faut sur ce tronçon, et il
			rattrape son retard. Un écart qui monte signale à l’inverse un tronçon où l’horaire est trop
			juste.
		</p>
		<p>
			Les heures prévues sont publiées à la minute près : un écart de moins de 30 secondes entre
			deux arrêts voisins n’est pas significatif.
		</p>
	{/snippet}

	{#snippet profileNotes()}
		<p>
			Chaque barre est le temps mis entre deux arrêts consécutifs : la médiane des temps mesurés par
			GPS, temps passé au premier arrêt compris. Le trait noir est le temps prévu par l’horaire pour
			les mêmes courses, et la partie foncée ce qui le dépasse. La base grise est le temps moyen
			passé à moins de 40 m de l’arrêt de départ.
		</p>
		<p>
			En «&nbsp;Retard pris&nbsp;», la courbe donne l’écart habituel à l’horaire à chaque arrêt. Là
			où elle monte, l’horaire est trop juste pour le tronçon ; là où elle descend, il laisse de la
			marge et le véhicule rattrape son retard.
		</p>
		<p>
			Les horaires publiés sont arrondis à la minute : sur un seul tronçon, un écart de moins de 30
			secondes peut venir de cet arrondi. Ce sont les écarts qui se répètent sur plusieurs tronçons
			de suite qui comptent. Le premier tronçon n’est pas mesuré, car les véhicules attendent
			l’heure au terminus.
		</p>
	{/snippet}

	{#if direction}
		<TclSection title="Parcours et arrêts" explain={measured ? stopNotes : undefined}>
			{#snippet intro()}
				<p>
					Le trajet le plus fréquent de la ligne, avec le temps prévu depuis le départ, les
					correspondances{measured
						? timedStops
							? ', l’écart habituel à l’horaire et le temps moyen passé à chaque arrêt'
							: ' et l’écart habituel à l’horaire mesuré à chaque arrêt'
						: ''}.
				</p>
			{/snippet}
			{#snippet actions()}
				{#if sheet.directions.length > 1}
					<TclToggle
						label="Sens de circulation"
						options={sheet.directions.map((item) => ({
							key: item.key,
							label: `→ ${item.headsign}`,
						}))}
						value={direction.key}
						onChange={(key) =>
							setOption(() => {
								directionKey = key;
								markedStop = null;
							})}
					/>
				{/if}
			{/snippet}
			{#if access}
				<p class="mb-3 flex items-center gap-1.5 text-sm text-gray-700">
					<Accessibility class="size-4 shrink-0 text-gray-500" />
					{access.accessible === access.known
						? `Tous les arrêts de ce sens sont accessibles en fauteuil roulant.`
						: `${numberFormat.format(access.accessible)} arrêts sur ${numberFormat.format(access.known)} accessibles en fauteuil roulant dans ce sens.`}
				</p>
			{/if}
			{#if formation}
				<div
					class="mb-4 max-w-3xl rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm leading-relaxed text-gray-700"
				>
					<div class="flex items-center justify-between gap-2">
						<p class="text-xs font-medium text-gray-500">Où se forme le retard</p>
						<span class="-my-2 -mr-2">
							<TclInfo title="Comment lire ces chiffres">{@render stopNotes()}</TclInfo>
						</span>
					</div>
					<p class="mt-1 font-semibold text-gray-900">{formation.verdict}</p>
					<p class="mt-0.5">{formation.detail}</p>
				</div>
			{/if}
			<div class="grid gap-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-6">
				<div class="order-2 lg:order-1">
					<ol class="rounded-xl border border-gray-200 bg-white px-3 py-3 shadow-xs md:px-4">
						{#each direction.stops as stop, index (index)}
							{@const last = index === direction.stops.length - 1}
							<li
								id={`arret-${index}`}
								class={[
									'-mx-2 flex scroll-mt-24 gap-2 rounded-md px-2',
									markedStop === stop.id && 'bg-blue-50',
								]}
								onmouseenter={() => (markedStop = stop.id)}
								onmouseleave={() => (markedStop = null)}
							>
								<span class="w-14 shrink-0 pt-1 text-right text-xs text-gray-500 tabular-nums">
									{index === 0 ? 'départ' : `+${Math.round(stop.planned / 60)} min`}
								</span>
								<span class="relative flex w-4 shrink-0 justify-center" aria-hidden="true">
									<span
										class={[
											'absolute w-1',
											index === 0 ? 'top-3' : 'top-0',
											last ? 'h-3' : 'bottom-0',
										]}
										style:background={sheet.color}
									></span>
									<span
										class={[
											'relative mt-1.5 rounded-full border-[3px] bg-white',
											index === 0 || last ? 'size-4' : 'size-3',
										]}
										style:border-color={sheet.color}
									></span>
								</span>
								<div class="min-w-0 flex-1 pb-3">
									<span
										class={[
											'text-sm text-gray-900',
											index === 0 || last ? 'font-bold' : 'font-medium',
										]}>{stop.name}</span
									>
									{#if stop.pmr === false}
										<span
											class="ml-1 inline-flex items-center gap-0.5 align-[-1px] text-[11px] text-gray-500"
											title="Arrêt signalé non accessible en fauteuil roulant par TCL"
										>
											<Accessibility class="size-3" />non accessible
										</span>
									{/if}
									{#if stop.delay || stop.dwell}
										<div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
											{#if stop.delay}
												{@const bar = delayBar(stop.delay[1])}
												<span
													class="flex items-center gap-2"
													title={`Écart habituel à l’horaire, sur ${numberFormat.format(stop.delay[0])} passages mesurés`}
												>
													<span
														class="relative h-2 w-24 shrink-0 rounded-full bg-gray-100"
														aria-hidden="true"
													>
														<span
															class="absolute inset-y-0 rounded-full"
															style:left={`${bar.left}%`}
															style:width={`${bar.width}%`}
															style:background={delayColor(stop.delay[1])}
														></span>
													</span>
													<span class="font-medium text-gray-800 tabular-nums"
														>{shift(stop.delay[1])}</span
													>
												</span>
											{/if}
											{#if stop.dwell}
												<span
													class="text-gray-500 tabular-nums"
													title={`Temps moyen passé à moins de 40 m de l’arrêt, sur ${numberFormat.format(stop.dwell[0])} passages`}
													>{elapsed(stop.dwell[1])} à l’arrêt</span
												>
											{/if}
										</div>
									{/if}
									{#if stop.connections.length > 0}
										<div class="mt-1 flex flex-wrap gap-1">
											{#each stop.connections as other (other)}
												{@const badge = sheet.badges[other]}
												<TclLineBadge
													line={other}
													label={badge.label}
													color={badge.color}
													text={badge.text}
													link
													class="px-1 py-px text-[11px]"
												/>
											{/each}
										</div>
									{/if}
								</div>
							</li>
						{/each}
					</ol>
				</div>
				<div class="order-1 lg:order-2">
					<div bind:this={mapBox} class="scroll-mt-20 lg:sticky lg:top-20">
						{#if mapViews.length > 1}
							<div class="mb-2 flex flex-wrap items-center gap-2">
								<TclToggle
									label="Carte"
									options={mapViews}
									value={shownView}
									onChange={(key) => setOption(() => (mapView = key as typeof mapView))}
								/>
								{#if shownView !== 'live'}
									<TclToggle
										label="Mesure"
										options={METRIC_OPTIONS}
										value={delayMetric}
										onChange={(key) => setOption(() => (delayMetric = key as MapMetric))}
									/>
								{/if}
							</div>
						{/if}
						{#if shownView !== 'live' && sheet.delayMap}
							<TclDelayMap
								cells={delayCells}
								cellSize={sheet.delayMap.cell}
								bins={delayMetric === 'spent' ? SPENT_BINS : MAP_BINS}
								neutralColor={NEUTRAL}
								metric={delayMetric}
								routes={delayRoutes}
								fitKey={`${sheet.line}|${direction.key}`}
								stops={direction.stops}
								relief={shownView === 'relief'}
								ridges={delayRidges}
								groundColor={RELIEF_GROUND}
								onStopHover={(id) => (markedStop = id)}
							/>
							<TclMapLegend {...mapLegend(delayMetric, shownView === 'relief')} />
						{:else}
							<div
								class="relative isolate overflow-hidden rounded-xl border border-gray-200 shadow-xs"
							>
								<TclLiveMap
									vehicles={mapVehicles}
									shapes={mapShapes.shapes}
									baseShapes={mapShapes.baseShapes}
									selectedStop={marked
										? { lat: marked.lat, lon: marked.lon, label: marked.name }
										: null}
									{course}
									{selectedId}
									{paths}
									motion="estimate"
									{clockOffset}
									glideMs={LIVE_GLIDE_MS}
									maxGlideMeters={3_000}
									cooperativeGestures
									fitShapes
									stopsZoom={10}
									stopNamesZoom={13.5}
									detailZoom={11}
									class="h-[55dvh] min-h-[340px] w-full lg:h-[calc(100dvh-9.5rem)] lg:max-h-[700px]"
									tooltip={vehicleTip}
									onSelect={(id) => (selectedId = id)}
									onHover={(id) => (hoverId = id)}
									onStopSelect={showStop}
								/>
								<div
									class="pointer-events-none absolute top-3 left-3 z-10 flex max-h-[calc(100%-1.5rem)] w-64 max-w-[calc(100%-1.5rem)] flex-col items-start gap-1.5 overflow-y-auto"
								>
									<span
										class="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-gray-200 bg-white/95 px-2.5 py-1 text-xs font-medium text-gray-800 shadow-sm"
									>
										{#if pause}
											<span
												class={['size-2 rounded-full', pause.long ? 'bg-red-500' : 'bg-gray-400']}
											></span>
											Pas de circulation aujourd’hui
										{:else if underground}
											<span class="size-2 rounded-full bg-gray-400"></span>
											{plural(shown.length, vehicleNoun)} · positions théoriques
										{:else if live.receivedAt === null}
											<span class="size-2 rounded-full bg-amber-500"></span>
											Positions en direct indisponibles
										{:else}
											<span class="size-2 rounded-full bg-emerald-500"></span>
											{plural(shown.length, vehicleNoun)} en direct
										{/if}
									</span>
									{#if selected}
										<div
											class="pointer-events-auto w-full rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-lg"
										>
											<div class="flex items-start justify-between gap-2">
												<p class="min-w-0 font-semibold text-gray-900">
													→ {selected.destinationName ??
														(selected.direction === 'inbound' ? 'Sens retour' : 'Sens aller')}
												</p>
												<button
													type="button"
													class="-mt-1 -mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900"
													aria-label="Fermer"
													onclick={() => (selectedId = null)}>×</button
												>
											</div>
											{#if !selected.theoretical}
												<span
													class={[
														'mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium tabular-nums',
														shiftTone(selected.delay),
													]}
													>{selected.delay === null
														? 'Retard inconnu'
														: shift(selected.delay)}</span
												>
											{/if}
											<TclVehicleStops
												color={sheet.color}
												last={rail.last}
												next={rail.next}
												{later}
												end={selectedAhead?.end}
												bind:open={laterOpen}
											>
												{#snippet vehicle()}
													{#if selected.number}
														<span class="block"
															>Véhicule
															<a
																class="font-medium text-gray-900 tabular-nums underline decoration-gray-300 underline-offset-2 hover:decoration-gray-900"
																href={resolve('/transports-en-commun/vehicules/[numero]', {
																	numero: selected.number,
																})}>n° {selected.number}</a
															></span
														>
													{/if}
													{#if selected.age !== null}
														<span class="block"
															>position reçue il y a {ageLabel(
																selected.age + (now - coarseNow) / 1000,
															)}</span
														>
													{/if}
												{/snippet}
											</TclVehicleStops>
											{#if selected.theoretical}
												<p class="mt-2 text-xs leading-relaxed text-gray-600">
													Position théorique, calculée d’après les horaires.
												</p>
											{/if}
										</div>
									{/if}
								</div>
							</div>
							{#if underground}
								<p class="mt-2 text-xs text-gray-600">
									Positions calculées d’après les horaires : TCL ne publie pas la position des
									rames.
								</p>
							{:else}
								<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-700">
									<span class="text-gray-500">Écart à l’horaire, en minutes :</span>
									{#each DELAY_BINS as bin (bin.label)}
										<span class="flex items-center gap-1.5">
											<span class="size-2.5 rounded-full" style:background={bin.color}></span>
											{bin.label}
										</span>
									{/each}
								</div>
							{/if}
						{/if}
					</div>
				</div>
			</div>
		</TclSection>
	{/if}

	{#if direction && profileRoute}
		<TclSection
			title="Temps entre les arrêts"
			explain={profileNotes}
			explainTitle="Comment lire ce graphique"
		>
			{#snippet intro()}
				<p>
					Le temps mis entre deux arrêts depuis le {dayFormat.format(noonOf(sheet.since))}, comparé
					à l’horaire. Survolez une barre pour retrouver l’arrêt dans la liste et sur la carte.
				</p>
			{/snippet}
			{#snippet actions()}
				<TclToggle
					label="Mesure"
					options={METRIC_OPTIONS}
					value={delayMetric}
					onChange={(key) => setOption(() => (delayMetric = key as MapMetric))}
				/>
			{/snippet}
			<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
				<TclRouteProfiles
					routes={[profileRoute]}
					mode={delayMetric}
					period="before"
					compare={false}
					colors={PERIOD_COLORS}
					labels={{ before: `depuis le ${dayFormat.format(noonOf(sheet.since))}`, after: '' }}
					format={durationLabel}
					{markedStop}
					onFocus={(focus) =>
						(markedStop = focus?.index == null ? null : (direction.stops[focus.index]?.id ?? null))}
				/>
			</div>
		</TclSection>
	{/if}

	{#if shown.length > 0}
		<TclSection title="En circulation en ce moment">
			{#snippet intro()}
				<p>
					{#if underground}
						Position de chaque rame calculée d’après les horaires.
					{:else}
						Dernière position connue de chaque {vehicleNoun}, avec son écart à l’horaire.
					{/if}
					Cliquez dans la liste pour la repérer sur la carte.
				</p>
			{/snippet}
			{#snippet actions()}
				<a href={`${resolve('/transports-en-commun')}${lineQuery}`} class={TEXT_LINK}
					>Carte en direct plein écran →</a
				>
			{/snippet}
			<div class="grid gap-4 md:grid-cols-2">
				{#each liveGroups as group (group.label)}
					<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
						<h3 class="text-sm font-semibold text-gray-900">
							→ {group.label}
							<span class="font-normal text-gray-500">
								· {plural(group.vehicles.length, vehicleNoun)}
							</span>
						</h3>
						<ul class="mt-2 divide-y divide-gray-100 text-sm">
							{#each group.vehicles as vehicle (vehicle.id)}
								<li>
									<button
										type="button"
										class={[
											'-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
											selectedId === vehicle.id && 'bg-blue-50',
										]}
										onclick={() => locate(vehicle.id)}
									>
										<span class="min-w-0 truncate text-gray-700">
											{vehicle.nextStopName
												? `Prochain arrêt : ${vehicle.nextStopName}`
												: 'Prochain arrêt inconnu'}
										</span>
										{#if !vehicle.theoretical}
											<span
												class={[
													'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums',
													shiftTone(vehicle.delay),
												]}>{vehicle.delay === null ? 'retard inconnu' : shift(vehicle.delay)}</span
											>
										{/if}
									</button>
								</li>
							{/each}
						</ul>
					</div>
				{/each}
			</div>
		</TclSection>
	{/if}

	{#if service}
		<TclSection title="Horaires prévus aujourd’hui">
			{#snippet intro()}
				<p>
					Départs par heure le {longDayFormat.format(noonOf(sheet.today))}, d’après les horaires
					théoriques.
				</p>
			{/snippet}
			{#snippet explain()}
				<p>
					Les horaires viennent du fichier GTFS que SYTRAL Mobilités publie sur data.gouv.fr,
					rechargé chaque jour. Toutes les courses du jour sont comptées à leur heure de départ, y
					compris celles qui ne font qu’une partie du parcours. Les départs après minuit sont
					rattachés à la fin de la journée.
				</p>
				<p>
					Le temps de terminus à terminus est le temps prévu médian des courses qui suivent le
					trajet le plus fréquent.
				</p>
			{/snippet}
			<div class="grid gap-4 md:grid-cols-2 md:gap-6">
				{#each sheet.directions as item (item.key)}
					{@const byHour = new Map(item.service.hourly.map((hour) => [hour.hour, hour.departures]))}
					<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
						<h3 class="font-semibold text-gray-900">→ {item.headsign}</h3>
						<p class="text-xs text-gray-500">Depuis {item.origin}</p>
						{#if item.service.trips === 0}
							<p class="mt-3 text-sm text-gray-500">Aucune course prévue aujourd’hui.</p>
						{:else}
							<dl class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
								<div>
									<dt class="text-xs text-gray-500">Premier départ</dt>
									<dd class="font-semibold text-gray-900 tabular-nums">
										{clock(item.service.first)}
									</dd>
								</div>
								<div>
									<dt class="text-xs text-gray-500">Dernier départ</dt>
									<dd class="font-semibold text-gray-900 tabular-nums">
										{clock(item.service.last)}
									</dd>
								</div>
								<div>
									<dt class="text-xs text-gray-500">Courses</dt>
									<dd class="font-semibold text-gray-900 tabular-nums">
										{numberFormat.format(item.service.trips)}
									</dd>
								</div>
								<div>
									<dt class="text-xs text-gray-500">Temps de parcours</dt>
									<dd class="font-semibold text-gray-900 tabular-nums">
										{formatDuration(item.service.duration)}
									</dd>
								</div>
							</dl>
							<div
								class="mt-4 flex h-24 items-end gap-[3px]"
								role="img"
								aria-label={`Départs par heure vers ${item.headsign}`}
							>
								{#each serviceHours as hour (hour)}
									{@const departures = byHour.get(hour) ?? 0}
									<div
										class="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
										title={`${formatHourRange(hour)} : ${plural(departures, 'départ')}`}
									>
										<span class="text-[10px] leading-none text-gray-600 tabular-nums">
											{departures > 0 ? departures : ''}
										</span>
										<span
											class="mt-0.5 w-full rounded-t-[2px]"
											style:height={`${(departures / busiestHour) * 80}%`}
											style:background={sheet.color}
										></span>
									</div>
								{/each}
							</div>
							<div class="mt-1 flex gap-[3px] border-t border-gray-200 pt-1">
								{#each serviceHours as hour (hour)}
									<span class="min-w-0 flex-1 text-center text-[10px] text-gray-500 tabular-nums">
										{hour % 2 === 0 ? hour % 24 : ''}
									</span>
								{/each}
							</div>
							<p class="mt-1 text-[11px] text-gray-500">Nombre de départs par heure.</p>
						{/if}
					</div>
				{/each}
			</div>
		</TclSection>
	{/if}

	<TclSection title="Ponctualité mesurée">
		{#snippet intro()}
			{#if measured}
				<p>
					Retards relevés sur {plural(sheet.punctuality.days, 'jour')} depuis le {dayFormat.format(
						noonOf(sheet.punctuality.since),
					)}, à partir des positions en temps réel des véhicules.
				</p>
			{:else if underground}
				<p>
					TCL ne publie pas la position des rames de métro et de funiculaire : aucun retard n’est
					mesuré sur cette ligne.
				</p>
			{:else}
				<p>Aucun retard n’a encore été mesuré sur cette ligne ces 30 derniers jours.</p>
			{/if}
		{/snippet}
		{#snippet actions()}
			{#if measured}
				<a href={`${resolve('/transports-en-commun/suivi-retard')}${lineQuery}`} class={TEXT_LINK}
					>Retards détaillés →</a
				>
			{/if}
		{/snippet}
		{#snippet explain()}
			<p>
				Le retard est celui que TCL annonce pour chaque véhicule dans son flux temps réel,
				c’est-à-dire son écart à l’horaire publié, relevé toutes les 30 secondes. Le retard habituel
				est la médiane : la moitié des véhicules ont moins de retard. Les gros retards sont le 90<sup
					>e</sup
				> centile : 1 véhicule sur 10 fait pire.
			</p>
		{/snippet}
		{#if measured}
			<div class="grid gap-4 lg:grid-cols-2 lg:gap-6">
				<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
					<h3 class="mb-2 text-sm font-semibold text-gray-900">Retard habituel, jour par jour</h3>
					<TclLineChart
						data={daily}
						x="date"
						series={[
							{ key: 'line', label: `Ligne ${sheet.label}`, color: NAVY },
							{ key: 'network', label: 'Tout le réseau', color: NETWORK },
						]}
						yFormat={(value) => formatMinutes(value)}
						xFormat={formatDay}
						labelFormat={formatLongDay}
						xTicks={5}
					/>
				</div>
				<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
					<h3 class="mb-2 text-sm font-semibold text-gray-900">Selon l’heure de la journée</h3>
					<TclLineChart
						data={hourly}
						x="hour"
						series={[
							{ key: 'median', label: 'Retard habituel', color: NAVY },
							{ key: 'p90', label: '1 véhicule sur 10 au-delà', color: 'var(--chart-1)' },
						]}
						yFormat={(value) => formatMinutes(value)}
						xFormat={formatHour}
						labelFormat={formatHourRange}
					/>
				</div>
			</div>
			{#if sheet.directions.length > 1}
				<div class="mt-4 grid gap-3 sm:grid-cols-2">
					{#each sheet.directions as item (item.key)}
						{@const quantiles = sheet.punctuality.directions[item.key]}
						<div class="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm shadow-xs">
							<p class="font-semibold text-gray-900">→ {item.headsign}</p>
							<p class="mt-1 text-gray-700">
								Retard habituel
								<span class="font-semibold text-gray-900 tabular-nums"
									>{formatMinutes(quantiles.median)}</span
								>, 1 véhicule sur 10 au-delà de
								<span class="font-semibold text-gray-900 tabular-nums"
									>{formatMinutes(quantiles.p90)}</span
								>.
							</p>
						</div>
					{/each}
				</div>
			{/if}
		{/if}
	</TclSection>

	{#if runs && runs.total.planned > 0}
		{@const missing = runs.total.planned - runs.total.seen}
		<TclSection title="Courses vues dans le flux">
			{#snippet actions()}
				<a
					href={`${resolve('/transports-en-commun/vehicules')}?ligne=${encodeURIComponent(sheet.line)}`}
					class={TEXT_LINK}>Véhicules vus sur la ligne →</a
				>
			{/snippet}
			{#snippet intro()}
				<p>
					Part des courses prévues par les horaires pour lesquelles un véhicule est apparu dans le
					flux temps réel, sur {plural(runs.daily.length, 'jour')} depuis le {dayFormat.format(
						noonOf(runs.since),
					)}.
				</p>
			{/snippet}
			{#snippet explain()}
				<p>
					Chaque course prévue par les horaires publiés est cherchée dans le flux temps réel des
					véhicules. Elle compte comme vue dès qu’un véhicule l’a annoncée, même brièvement.
				</p>
				<p>
					Une course non vue n’a pas forcément été supprimée : elle a pu circuler avec un véhicule
					qui n’émet pas sa position. C’est donc une estimation haute des courses manquantes, à
					comparer d’un jour ou d’une heure à l’autre plutôt qu’à lire comme un chiffre officiel.
				</p>
				<p>
					Ne sont comptées que les courses entièrement couvertes par la collecte, terminées depuis
					au moins 10 minutes et partant avant minuit. Les lignes absentes du flux toute une journée
					sont écartées ce jour-là.
				</p>
			{/snippet}
			<div class="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
				<TclStat
					label="Courses vues"
					value={percentLabel(runs.total)}
					note={`${numberFormat.format(runs.total.seen)} sur ${plural(runs.total.planned, 'course')} prévues`}
				/>
				<TclStat
					label="Courses non vues"
					value={numberFormat.format(missing)}
					note={runs.total.cancelled > 0
						? `dont ${numberFormat.format(runs.total.cancelled)} annoncées supprimées par TCL`
						: null}
				/>
				<TclStat label="Tout le réseau" value={percentLabel(runs.network)} note="mêmes jours" />
				{#if worstHour}
					<TclStat
						label="Heure la plus touchée"
						value={`${worstHour.hour % 24} h`}
						note={`${percentLabel(worstHour)} des courses vues`}
					/>
				{/if}
			</div>
			<div class="grid gap-4 lg:grid-cols-2 lg:gap-6">
				<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
					<h3 class="mb-2 text-sm font-semibold text-gray-900">Jour par jour</h3>
					<TclLineChart
						data={runDaily}
						x="date"
						series={[
							{ key: 'line', label: `Ligne ${sheet.label}`, color: NAVY },
							{ key: 'network', label: 'Tout le réseau', color: NETWORK },
						]}
						yFormat={formatPercent}
						xFormat={formatDay}
						labelFormat={formatLongDay}
						xTicks={5}
					/>
				</div>
				<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
					<h3 class="mb-2 text-sm font-semibold text-gray-900">Selon l’heure de départ</h3>
					<TclLineChart
						data={runHourly}
						x="hour"
						series={[{ key: 'rate', label: 'Courses vues', color: NAVY }]}
						yFormat={formatPercent}
						xFormat={formatHour}
						labelFormat={formatHourRange}
					/>
				</div>
			</div>
		</TclSection>
	{/if}

	{#if measured}
		<TclSection title="Heure par heure">
			{#snippet intro()}
				<p>
					Une ligne par jour, une case par heure : plus la case est foncée, plus le retard est fort.
				</p>
			{/snippet}
			{#snippet actions()}
				<TclToggle
					label="Mesure affichée"
					options={HEATMAP_OPTIONS}
					value={metric}
					onChange={(key) => (metric = key as HeatmapMetric)}
				/>
			{/snippet}
			{#snippet explain()}
				<p>
					Chaque case regroupe toutes les positions relevées pendant l'heure sur la ligne, dans les
					deux sens. Une case vide correspond à une heure sans service ou sans relevé.
				</p>
				<p>
					Le profil d'une journée additionne tous les jours : il montre à quelle heure les retards
					apparaissent sur la ligne, comparés à l'ensemble du réseau.
				</p>
			{/snippet}
			<div class="rounded-xl border border-gray-200 bg-white p-3 shadow-xs md:p-4">
				<TclHeatmap
					rows={[...sheet.punctuality.heatmap].reverse()}
					{metric}
					bins={HEATMAP_BINS[metric]}
					neutralColor={NEUTRAL}
					formatDay={(day) => shortDayFormat.format(noonOf(day))}
					formatDayShort={(day) => tinyDayFormat.format(noonOf(day))}
					formatValue={(value) => formatMinutes(value)}
					formatCell={(value) => value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}
					profile={{ title: "Profil d'une journée", series: hourProfile }}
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
	{/if}

	<p class="max-w-3xl text-xs leading-relaxed text-gray-500">
		Sources : horaires théoriques (GTFS) de SYTRAL Mobilités, tracés, arrêts et données temps réel
		du réseau TCL publiés sur data.grandlyon.com.
	</p>
</div>
