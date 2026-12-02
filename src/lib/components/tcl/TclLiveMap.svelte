<script lang="ts" module>
	export type MapVehicle = {
		id: string;
		line: string;
		lat: number;
		lon: number;
		bearing: number | null;
		direction: string;
		fixAt: number | null;
		speed: number | null;
		color: string;
		lineColor?: string;
		textColor: string;
		aging: boolean;
		theoretical?: boolean;
		boat?: boolean;
		label?: string;
	};

	export type MapShape = {
		line: string;
		color: string;
		width: number;
		routes: {
			type: 'Feature';
			properties: Record<string, unknown>;
			geometry:
				| { type: 'MultiLineString'; coordinates: [number, number][][] }
				| { type: 'LineString'; coordinates: [number, number][] };
		}[];
		stops: { id: number; name: string; lat: number; lon: number; end?: boolean }[];
	};

	export type MapLine = { line: string; color: string; width: number };

	export type MapCourse = {
		color: string;
		stops: { lat: number; lon: number; name: string; time?: string }[];
	};

	export type MapStop = [id: number, name: string, lat: number, lon: number, lines: string];

	export type MapTrafficControls = {
		lines: string[];
		signals: number[][];
		stops: number[][];
		giveWays: number[][];
	};

	export type MapZones = {
		cells: [latIndex: number, lonIndex: number, journeys: number, lost: number, spent: number][];
		cell: { lat: number; lon: number };
		metric: 'lost' | 'spent';
		bins: { min: number; color: string }[];
	};
</script>

<script lang="ts">
	import 'svelte-maplibre-gl/vite';
	import {
		MapLibre,
		GeoJSONSource,
		CircleLayer,
		FillLayer,
		LineLayer,
		SymbolLayer,
		Image,
		NavigationControl,
		GeolocateControl,
	} from 'svelte-maplibre-gl';
	import * as maplibregl from 'maplibre-gl';
	import { onDestroy, untrack, type Snippet } from 'svelte';
	import MapStyleToggle from '$lib/components/map/MapStyleToggle.svelte';
	import MapLabels from '$lib/components/map/labels/MapLabels.svelte';
	import { STYLE_LABEL_SUPPORT } from '$lib/components/map/labels/labelLayers';
	import { createMapStyleState } from '$lib/utils/mapStyleToggle.svelte';
	import {
		locateOnPath,
		pathCoordinates,
		projectOnPath,
		slicePath,
		stopAhead,
		type RoutePath,
	} from './routePath';

	interface Props {
		vehicles: MapVehicle[];
		shapes?: MapShape[];
		baseShapes?: MapShape[];
		network?: MapLine[];
		stops?: MapStop[];
		trafficControls?: MapTrafficControls | null;
		trafficLines?: string[] | null;
		selectedStop?: { lat: number; lon: number; label?: string } | null;
		hoverShape?: MapShape | null;
		nextStop?: { lat: number; lon: number; name: string; color: string; time?: string } | null;
		course?: MapCourse | null;
		zones?: MapZones | null;
		selectedId: string | null;
		view?: { zoom: number; lat: number; lon: number } | null;
		paths?: Map<string, RoutePath[]>;
		motion?: 'estimate' | 'last';
		clockOffset?: number;
		glideMs?: number;
		glideEasing?: 'out' | 'linear';
		maxGlideMeters?: number;
		cooperativeGestures?: boolean;
		fitShapes?: boolean;
		stopsZoom?: number;
		stopNamesZoom?: number;
		detailZoom?: number;
		class?: string;
		tooltip?: Snippet<[string]>;
		onSelect: (id: string | null) => void;
		onHover?: (id: string | null) => void;
		onStopSelect?: (id: number | null) => void;
		onDetailZoom?: () => void;
		onViewChange?: (view: { zoom: number; lat: number; lon: number }) => void;
	}

	let {
		vehicles,
		shapes = [],
		baseShapes = [],
		network = [],
		stops = [],
		trafficControls = null,
		trafficLines = null,
		selectedStop = null,
		hoverShape = null,
		nextStop = null,
		course = null,
		zones = null,
		selectedId,
		view = null,
		paths = new Map(),
		motion = 'last',
		clockOffset = 0,
		glideMs = 0,
		glideEasing = 'out',
		maxGlideMeters = 500,
		cooperativeGestures = false,
		fitShapes = false,
		stopsZoom = 12.5,
		stopNamesZoom = 14.5,
		detailZoom = 13.5,
		class: className = 'h-[70vh] min-h-[420px] w-full',
		tooltip,
		onSelect,
		onHover,
		onStopSelect,
		onDetailZoom,
		onViewChange,
	}: Props = $props();

	type Track = {
		epoch: number;
		rawLon: number;
		rawLat: number;
		rawBearing: number | null;
		mode: 'line' | 'path' | 'predict';
		fromLon: number;
		fromLat: number;
		toLon: number;
		toLat: number;
		fromBearing: number | null;
		toBearing: number | null;
		path: RoutePath | null;
		fromS: number;
		toS: number;
		start: number;
		duration: number;
		linear: boolean;
		fixS: number;
		fixAt: number;
		cap: number;
		speed: number;
		oriented: boolean;
		smooth: boolean;
		slow: boolean;
		stepAt: number;
		s: number | null;
		lon: number;
		lat: number;
		bearing: number | null;
	};
	type PointFeature = {
		type: 'Feature';
		properties: Record<string, string | number>;
		geometry: { type: 'Point'; coordinates: [number, number] };
	};

	const HIT_RADIUS = 16;
	const COURSE_STEP_M = 10;
	const COURSE_END_GAP_M = 150;
	const COURSE_LABEL_ZOOM = 13.5;
	const MIN_GLIDE_M = 1;
	const GLIDE_FRAME_MS = 40;
	const STUCK_FRAME_MS = 1_000;
	const PREDICT_FRAME_MS = 100;
	const OFF_ROUTE_M = 80;
	const NEAR_BEHIND_M = 150;
	const NEAR_AHEAD_M = 300;
	const NEAR_AHEAD_MS = 30;
	const REPLAY_STEP_S = 60;
	const REVERSE_M = 40;
	const HORIZON_S = 30;
	const DECAY_S = 15;
	const FOLLOW_S = 12;
	const MIN_FOLLOW_MS = 16;
	const MAX_FOLLOW_MS = 45;
	const LAG_BOOST = 0.5;
	const LAG_BOOST_M = 40;
	const BACK_MS = 8;
	const TELEPORT_M = 1_500;
	const STOP_MARGIN_M = 15;
	const REVEAL_STOP_MS = 600;
	const LINE_GLIDE_MS_PER_M = 100;
	const MAX_LINE_GLIDE_MS = 20_000;
	const RESUME_MS = 5_000;
	const MIN_SPEED_MS = 0.4;
	const MAX_SPEED_MS = 30;
	const THEORETICAL_GLIDE_MS = 1_000;
	const THEORETICAL_MAX_M = 2_000;
	const ZONE_OPACITY = [0.15, 0.5];
	const EMPTY_ZONES = { type: 'FeatureCollection' as const, features: [] };
	const RAW_MARK_M = 12;
	const RAW_LABEL_ZOOM = 16;
	const DETAIL_ZOOM = untrack(() => detailZoom);
	const OVERVIEW_ZOOM = Math.min(10, DETAIL_ZOOM - 1);
	const STOPS_ZOOM = 14.5;
	const STOP_NAMES_ZOOM = 16;
	const STOP_LINES_ZOOM = 17;
	const TRAFFIC_ZOOM = 15.5;
	const SIGNS_ZOOM = 16.5;
	const STATION_RADIUS_M = 90;
	const MAX_STOP_LINES = 5;
	const STOP_LAYERS = [
		'tcl-live-all-stops-circle',
		'tcl-live-base-stops-circle',
		'tcl-live-stops-circle',
	];
	const DOT_RADIUS = 7;
	const DISC_RADIUS = 12;
	const HOVER_ROUTE_WIDTH = 4;
	const TIP_GAP = 14;
	const TIP_DETAIL_GAP = 22;
	const TIP_MARGIN = 8;
	const TIP_ARROW_MARGIN = 16;
	const PATH_DIRECTIONS = ['outbound', 'inbound', 'any'];
	const FIT_PADDING = { top: 56, bottom: 56, left: 48, right: 64 };
	const GESTURES = {
		cooperativeGestures: true,
		locale: {
			'CooperativeGesturesHandler.WindowsHelpText': 'Ctrl + molette pour zoomer sur la carte',
			'CooperativeGesturesHandler.MacHelpText': '⌘ + molette pour zoomer sur la carte',
			'CooperativeGesturesHandler.MobileHelpText': 'Deux doigts pour déplacer la carte',
		},
	};
	const isEnd = ['==', ['get', 'end'], 1] as maplibregl.ExpressionSpecification;

	function networkWidth(casing: number) {
		return [
			'interpolate',
			['linear'],
			['zoom'],
			10,
			['+', ['*', ['get', 'width'], 0.5], casing],
			14,
			['+', ['get', 'width'], casing],
			17,
			['+', ['*', ['get', 'width'], 1.6], casing],
		] as maplibregl.ExpressionSpecification;
	}

	const radius = [
		'interpolate',
		['linear'],
		['zoom'],
		OVERVIEW_ZOOM,
		4,
		DETAIL_ZOOM - 0.01,
		DOT_RADIUS,
		DETAIL_ZOOM,
		11,
		16,
		13,
		18,
		15,
	] as maplibregl.ExpressionSpecification;
	const haloRadius = [
		'interpolate',
		['linear'],
		['zoom'],
		OVERVIEW_ZOOM,
		10,
		DETAIL_ZOOM - 0.01,
		13,
		DETAIL_ZOOM,
		20,
		18,
		25,
	] as maplibregl.ExpressionSpecification;
	const chevronSize = [
		'interpolate',
		['linear'],
		['zoom'],
		OVERVIEW_ZOOM,
		4 / DOT_RADIUS,
		DETAIL_ZOOM,
		1,
	] as maplibregl.ExpressionSpecification;
	const orbitSize = [
		'interpolate',
		['linear'],
		['zoom'],
		DETAIL_ZOOM,
		11 / DISC_RADIUS,
		16,
		13 / DISC_RADIUS,
		18,
		15 / DISC_RADIUS,
	] as maplibregl.ExpressionSpecification;
	const opacity = ['match', ['get', 'aging'], 1, 0.5, 1] as maplibregl.ExpressionSpecification;
	const fixOpacity = ['match', ['get', 'ahead'], 1, 0.5, 1] as maplibregl.ExpressionSpecification;

	const isNamed = ['==', ['get', 'named'], 1] as maplibregl.ExpressionSpecification;
	const linesStyle: { 'text-font': maplibregl.ExpressionSpecification; 'text-color': string } = {
		'text-font': ['literal', ['Noto Sans Bold']],
		'text-color': '#4b5563',
	};
	const stopLabel = [
		'step',
		['zoom'],
		['case', isNamed, ['format', ['get', 'name'], {}], ['format', '', {}]],
		STOP_LINES_ZOOM,
		[
			'case',
			['all', isNamed, ['!=', ['get', 'lines'], '']],
			['format', ['get', 'name'], {}, '\n', {}, ['get', 'lines'], linesStyle],
			isNamed,
			['format', ['get', 'name'], {}],
			['format', ['get', 'lines'], linesStyle],
		],
	] as maplibregl.ExpressionSpecification;

	const mapStyleState = createMapStyleState('cyclopolis');
	const baseLabels = $derived.by(() => {
		const supported = STYLE_LABEL_SUPPORT[mapStyleState.mapStyle];
		return {
			places: supported.includes('places'),
			roads: supported.includes('roads'),
			transit: false,
			pois: false,
			water: false,
		};
	});

	const tracks = new Map<string, Track>();
	let map = $state.raw<maplibregl.Map | undefined>();
	let geojson = $state.raw<{ type: 'FeatureCollection'; features: PointFeature[] }>({
		type: 'FeatureCollection',
		features: [],
	});
	let courseLine = $state.raw<{
		type: 'FeatureCollection';
		features: {
			type: 'Feature';
			properties: { color: string };
			geometry: { type: 'LineString'; coordinates: [number, number][] };
		}[];
	}>({ type: 'FeatureCollection', features: [] });
	let courseKey = '';
	let courseEnd: { path: RoutePath; key: string; s: number } | null = null;
	let rawFix = $state.raw<{ type: 'FeatureCollection'; features: PointFeature[] }>({
		type: 'FeatureCollection',
		features: [],
	});
	let frame = 0;
	let lastFrameAt = 0;
	let frameAt = 0;
	let frameMs = GLIDE_FRAME_MS;
	let epoch = 0;
	let seenPaths: Map<string, RoutePath[]> | null = null;
	let seenMotion = '';

	const browser = typeof document !== 'undefined';
	const reducedMotion = browser && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const canHover = browser && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

	function canvasImage(size: number, paint: (context: CanvasRenderingContext2D) => void) {
		const canvas = document.createElement('canvas');
		canvas.width = size;
		canvas.height = size;
		const context = canvas.getContext('2d');
		if (!context) {
			return null;
		}
		context.lineJoin = 'round';
		paint(context);
		return context.getImageData(0, 0, size, size);
	}

	function chevronImage(color: string) {
		return canvasImage(32, (context) => {
			context.beginPath();
			context.moveTo(16, 7);
			context.lineTo(23, 24);
			context.lineTo(16, 19.5);
			context.lineTo(9, 24);
			context.closePath();
			context.fillStyle = color;
			context.fill();
		});
	}

	function orbitImage(color: string) {
		return canvasImage(96, (context) => {
			context.beginPath();
			context.moveTo(48, 5);
			context.lineTo(60, 20);
			context.lineTo(36, 20);
			context.closePath();
			context.lineWidth = 4;
			context.strokeStyle = '#ffffff';
			context.stroke();
			context.fillStyle = color;
			context.fill();
		});
	}

	function fixImage(color: string) {
		return canvasImage(48, (context) => {
			context.beginPath();
			context.moveTo(24, 7);
			context.lineTo(41, 24);
			context.lineTo(24, 41);
			context.lineTo(7, 24);
			context.closePath();
			context.lineWidth = 7;
			context.strokeStyle = '#ffffff';
			context.stroke();
			context.fillStyle = color;
			context.fill();
		});
	}

	function colorKey(color: string): string {
		return color.replace(/[^0-9a-zA-Z]/g, '').toLowerCase();
	}

	function isDark(color: string): boolean {
		const hex = color.replace('#', '');
		if (hex.length !== 6) {
			return false;
		}
		const [red, green, blue] = [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16));
		return red * 0.299 + green * 0.587 + blue * 0.114 < 140;
	}

	function boatImage(color: string) {
		return canvasImage(64, (context) => {
			context.fillStyle = color;
			context.beginPath();
			context.moveTo(6, 36);
			context.lineTo(58, 36);
			context.lineTo(49, 52);
			context.lineTo(15, 52);
			context.closePath();
			context.fill();
			context.fillRect(20, 22, 26, 11);
			context.fillRect(29, 10, 7, 12);
		});
	}

	function octagon(context: CanvasRenderingContext2D, radius: number) {
		context.beginPath();
		for (let index = 0; index < 8; index++) {
			const angle = Math.PI / 8 + (index * Math.PI) / 4;
			context.lineTo(24 + radius * Math.cos(angle), 24 + radius * Math.sin(angle));
		}
		context.closePath();
	}

	function signalImage() {
		return canvasImage(48, (context) => {
			context.beginPath();
			context.roundRect(10, 0, 28, 48, 10);
			context.fillStyle = '#ffffff';
			context.fill();
			context.beginPath();
			context.roundRect(14, 4, 20, 40, 6);
			context.fillStyle = '#1f2937';
			context.fill();
			for (const [y, color] of [
				[11.5, '#ef4444'],
				[24, '#f59e0b'],
				[36.5, '#22c55e'],
			] as const) {
				context.beginPath();
				context.arc(24, y, 5, 0, 2 * Math.PI);
				context.fillStyle = color;
				context.fill();
			}
		});
	}

	function stopSignImage() {
		return canvasImage(48, (context) => {
			octagon(context, 23);
			context.fillStyle = '#ffffff';
			context.fill();
			octagon(context, 20);
			context.fillStyle = '#dc2626';
			context.fill();
			context.font = '800 14px system-ui, sans-serif';
			context.textAlign = 'center';
			context.textBaseline = 'middle';
			context.fillStyle = '#ffffff';
			context.fillText('STOP', 24, 25, 32);
		});
	}

	function giveWayImage() {
		return canvasImage(48, (context) => {
			context.beginPath();
			context.moveTo(5, 8);
			context.lineTo(43, 8);
			context.lineTo(24, 41);
			context.closePath();
			context.lineWidth = 10;
			context.strokeStyle = '#ffffff';
			context.stroke();
			context.fillStyle = '#ffffff';
			context.fill();
			context.lineWidth = 5;
			context.strokeStyle = '#dc2626';
			context.stroke();
		});
	}

	const trafficImages = browser
		? [
				{ id: 'tcl-live-signal', image: signalImage() },
				{ id: 'tcl-live-stop-sign', image: stopSignImage() },
				{ id: 'tcl-live-give-way', image: giveWayImage() },
			].filter((item): item is { id: string; image: ImageData } => item.image !== null)
		: [];

	const boats = browser
		? { light: boatImage('#ffffff'), dark: boatImage('#111827') }
		: { light: null, dark: null };

	const chevrons = browser
		? { light: chevronImage('#ffffff'), dark: chevronImage('#111827') }
		: { light: null, dark: null };

	const orbitImages = $derived.by(() => {
		if (!browser) {
			return [];
		}
		const images = new Map<string, ImageData>();
		for (const vehicle of vehicles) {
			const id = `tcl-live-orbit-${colorKey(vehicle.color)}`;
			if (!images.has(id)) {
				const image = orbitImage(vehicle.color);
				if (image) {
					images.set(id, image);
				}
			}
		}
		return [...images].map(([id, image]) => ({ id, image }));
	});

	const fixImages = $derived.by(() => {
		const color = browser && vehicles.find((vehicle) => vehicle.id === selectedId)?.color;
		const image = color ? fixImage(color) : null;
		return color && image ? [{ id: `tcl-live-fix-${colorKey(color)}`, image }] : [];
	});

	function ease(track: Track, now: number): number {
		if (track.duration <= 0) {
			return 1;
		}
		const progress = Math.min(1, Math.max(0, (now - track.start) / track.duration));
		if (track.smooth) {
			return progress * progress * (3 - 2 * progress);
		}
		return track.linear ? progress : 1 - (1 - progress) * (1 - progress);
	}

	function turnTo(from: number | null, to: number | null, progress: number): number | null {
		if (to === null) {
			return null;
		}
		if (from === null) {
			return to;
		}
		const turn = ((to - from + 540) % 360) - 180;
		return (from + turn * progress + 360) % 360;
	}

	function metersBetween(a: [number, number], b: [number, number]): number {
		const dLat = (b[1] - a[1]) * 111_320;
		const dLon = (b[0] - a[0]) * 111_320 * Math.cos((a[1] * Math.PI) / 180);
		return Math.hypot(dLat, dLon);
	}

	function advance(speed: number, seconds: number): number {
		const elapsed = Math.max(0, seconds);
		const tail =
			elapsed > HORIZON_S ? DECAY_S * (1 - Math.exp(-(elapsed - HORIZON_S) / DECAY_S)) : 0;
		return speed * (Math.min(elapsed, HORIZON_S) + tail);
	}

	function cruise(speed: number, seconds: number): number {
		return seconds <= HORIZON_S ? speed : speed * Math.exp(-(seconds - HORIZON_S) / DECAY_S);
	}

	function clampSpeed(speed: number): number {
		return Math.min(MAX_SPEED_MS, Math.max(0, speed));
	}

	function matchPath(vehicle: MapVehicle, track: Track | undefined) {
		const heading = vehicle.bearing !== null && vehicle.bearing !== 0 ? vehicle.bearing : null;
		if (track?.path && track.s !== null) {
			const anchor = track.mode === 'predict' ? track.fixS : track.s;
			const gap =
				vehicle.fixAt !== null && track.mode === 'predict'
					? Math.max(0, (vehicle.fixAt - track.fixAt) / 1000)
					: REPLAY_STEP_S;
			for (const filter of heading === null ? [null] : [heading, null]) {
				const near = projectOnPath(
					track.path,
					vehicle.lon,
					vehicle.lat,
					anchor - NEAR_BEHIND_M,
					anchor + NEAR_AHEAD_M + NEAR_AHEAD_MS * gap,
					filter,
				);
				if (near.distance <= OFF_ROUTE_M) {
					return { path: track.path, s: near.s, oriented: filter !== null || track.oriented };
				}
			}
		}
		const labelled = [
			...(paths.get(`${vehicle.line}|${vehicle.direction}`) ?? []),
			...(paths.get(`${vehicle.line}|any`) ?? []),
		];
		const searches: [RoutePath[], number | null][] =
			heading === null
				? [[labelled, null]]
				: [
						[
							[
								...(paths.get(`${vehicle.line}|outbound`) ?? []),
								...(paths.get(`${vehicle.line}|inbound`) ?? []),
								...(paths.get(`${vehicle.line}|any`) ?? []),
							],
							heading,
						],
						[labelled, null],
					];
		for (const [candidates, filter] of searches) {
			let best: { path: RoutePath; s: number; distance: number } | null = null;
			for (const path of candidates) {
				const projected = projectOnPath(
					path,
					vehicle.lon,
					vehicle.lat,
					-Infinity,
					Infinity,
					filter,
				);
				if (projected.distance <= OFF_ROUTE_M && (!best || projected.distance < best.distance)) {
					best = { path, s: projected.s, distance: projected.distance };
				}
			}
			if (best) {
				return { path: best.path, s: best.s, oriented: filter !== null };
			}
		}
		return null;
	}

	function retarget(list: MapVehicle[]) {
		const now = performance.now();
		const clock = Date.now() + clockOffset;
		const animate = !reducedMotion && document.visibilityState === 'visible';
		const estimate = motion === 'estimate';
		const seen = new Set<string>();
		for (const vehicle of list) {
			seen.add(vehicle.id);
			const track = tracks.get(vehicle.id);
			const fixAt = vehicle.fixAt ?? 0;
			if (
				track &&
				track.epoch === epoch &&
				track.rawLon === vehicle.lon &&
				track.rawLat === vehicle.lat &&
				(track.mode !== 'predict' || track.fixAt === fixAt)
			) {
				track.rawBearing = vehicle.bearing ?? track.rawBearing;
				continue;
			}
			const matched = estimate && !vehicle.theoretical ? matchPath(vehicle, track) : null;
			const shown: [number, number] = track ? [track.lon, track.lat] : [vehicle.lon, vehicle.lat];
			const next: Track = {
				epoch,
				rawLon: vehicle.lon,
				rawLat: vehicle.lat,
				rawBearing: vehicle.bearing ?? track?.rawBearing ?? null,
				mode: 'line',
				fromLon: vehicle.lon,
				fromLat: vehicle.lat,
				toLon: vehicle.lon,
				toLat: vehicle.lat,
				fromBearing: vehicle.bearing,
				toBearing: vehicle.bearing ?? track?.toBearing ?? null,
				path: matched?.path ?? null,
				fromS: matched?.s ?? 0,
				toS: matched?.s ?? 0,
				start: now,
				duration: 0,
				linear: glideEasing === 'linear',
				fixS: matched?.s ?? 0,
				fixAt,
				cap: Infinity,
				speed: 0,
				oriented: matched?.oriented ?? false,
				smooth: false,
				slow: false,
				stepAt: now,
				s: matched?.s ?? null,
				lon: shown[0],
				lat: shown[1],
				bearing: track?.bearing ?? vehicle.bearing,
			};
			const samePath = !!track && !!matched && track.path === matched.path && track.s !== null;
			if (matched && vehicle.fixAt !== null) {
				let speed = clampSpeed(vehicle.speed ?? 0);
				if (samePath && track.mode === 'predict') {
					const gap = (fixAt - track.fixAt) / 1000;
					const delta = matched.s - track.fixS;
					if (gap < 5) {
						speed = track.speed;
					} else {
						speed = delta < -REVERSE_M ? 0 : (clampSpeed(delta / gap) + track.speed) / 2;
					}
				}
				next.mode = 'predict';
				next.speed = !matched.oriented || speed < MIN_SPEED_MS ? 0 : speed;
				next.cap = stopAhead(matched.path, matched.s, STOP_MARGIN_M);
				const target = Math.min(next.cap, matched.s + advance(next.speed, (clock - fixAt) / 1000));
				let current: number | null = samePath ? track.s : null;
				if (current === null && track && animate) {
					const projected = projectOnPath(matched.path, track.lon, track.lat);
					current = projected.distance <= OFF_ROUTE_M ? projected.s : null;
				}
				next.s =
					current === null || !animate || Math.abs(current - target) > TELEPORT_M
						? target
						: current;
			} else if (
				matched &&
				samePath &&
				animate &&
				glideMs > 0 &&
				Math.abs(matched.s - (track.s as number)) <= maxGlideMeters &&
				matched.s - (track.s as number) >= -REVERSE_M
			) {
				next.mode = 'path';
				next.fromS = track.s as number;
				next.toS = matched.s;
				next.duration = glideMs;
			} else if (track) {
				const target: [number, number] = [vehicle.lon, vehicle.lat];
				const distance = metersBetween(shown, target);
				const smooth = !vehicle.theoretical && glideEasing === 'out';
				const duration = vehicle.theoretical
					? THEORETICAL_GLIDE_MS
					: smooth && glideMs > 0
						? Math.min(MAX_LINE_GLIDE_MS, Math.max(glideMs, distance * LINE_GLIDE_MS_PER_M))
						: glideMs;
				const reach = vehicle.theoretical ? THEORETICAL_MAX_M : maxGlideMeters;
				if (animate && duration > 0 && distance >= MIN_GLIDE_M && distance <= reach) {
					next.fromLon = shown[0];
					next.fromLat = shown[1];
					next.fromBearing = track.bearing;
					next.duration = duration;
					next.linear = vehicle.theoretical ? true : next.linear;
					next.smooth = smooth;
					next.slow = !!vehicle.theoretical;
				}
			}
			tracks.set(vehicle.id, next);
		}
		for (const id of tracks.keys()) {
			if (!seen.has(id)) {
				tracks.delete(id);
			}
		}
	}

	function draw() {
		frame = 0;
		const now = performance.now();
		const clock = Date.now() + clockOffset;
		lastFrameAt = now;
		let gliding = false;
		let predicting = false;
		let mark: PointFeature[] = [];
		let along: { path: RoutePath; s: number } | null = null;
		const features: PointFeature[] = [];
		for (const vehicle of vehicles) {
			const track = tracks.get(vehicle.id);
			let coordinates: [number, number] = [vehicle.lon, vehicle.lat];
			let bearing = vehicle.bearing;
			if (track && track.mode === 'predict' && track.path) {
				const elapsed = (clock - track.fixAt) / 1000;
				const reach = track.fixS + advance(track.speed, elapsed);
				const held = reach >= track.cap;
				const target = Math.min(track.path.length, track.cap, reach);
				const pause = now - track.stepAt;
				const from = track.s ?? target;
				let along = target;
				let drift = 0;
				if (pause <= RESUME_MS) {
					const lag = track.fixS - from;
					const hurry =
						lag * (target - from) > 0
							? 1 + LAG_BOOST * Math.min(1, Math.abs(lag) / LAG_BOOST_M)
							: 1;
					const fastest = Math.min(
						MAX_FOLLOW_MS,
						hurry * Math.max(MIN_FOLLOW_MS, 1.5 * track.speed + 4),
					);
					const rate = Math.max(
						track.speed > 0 ? 0 : -BACK_MS * hurry,
						Math.min(
							fastest,
							(held ? 0 : cruise(track.speed, elapsed)) + (hurry * (target - from)) / FOLLOW_S,
						),
					);
					drift = rate;
					along = from + (rate * pause) / 1000;
					if (from <= track.cap) {
						along = Math.min(along, track.cap);
					}
				}
				track.stepAt = now;
				track.s = along;
				const located = locateOnPath(track.path, along);
				coordinates = [located.lon, located.lat];
				bearing = track.oriented ? located.bearing : track.rawBearing;
				if (
					(track.speed > 0 && elapsed < HORIZON_S + 4 * DECAY_S) ||
					Math.abs(target - along) > 0.5
				) {
					predicting = true;
				}
				if (
					vehicle.id === selectedId &&
					metersBetween(coordinates, [track.rawLon, track.rawLat]) >= RAW_MARK_M
				) {
					mark = [
						{
							type: 'Feature',
							properties: {
								icon: `tcl-live-fix-${colorKey(vehicle.color)}`,
								ahead: (track.fixS - along) * drift > 0 ? 1 : 0,
							},
							geometry: { type: 'Point', coordinates: [track.rawLon, track.rawLat] },
						},
					];
				}
			} else if (track && track.mode === 'path' && track.path) {
				const along = track.fromS + (track.toS - track.fromS) * ease(track, now);
				const located = locateOnPath(track.path, along);
				track.s = along;
				coordinates = [located.lon, located.lat];
				bearing = track.oriented ? located.bearing : track.rawBearing;
				gliding ||= now < track.start + track.duration;
			} else if (track) {
				const progress = ease(track, now);
				coordinates = [
					track.fromLon + (track.toLon - track.fromLon) * progress,
					track.fromLat + (track.toLat - track.fromLat) * progress,
				];
				bearing = turnTo(track.fromBearing, track.toBearing, progress);
				if (now < track.start + track.duration) {
					if (track.slow) {
						predicting = true;
					} else {
						gliding = true;
					}
				}
			}
			if (track) {
				track.lon = coordinates[0];
				track.lat = coordinates[1];
				track.bearing = bearing;
				if (
					vehicle.id === selectedId &&
					track.path &&
					track.s !== null &&
					(track.mode === 'predict' || track.mode === 'path')
				) {
					along = { path: track.path, s: track.s };
				}
			}
			if (vehicle.id === tipId) {
				tipAt = coordinates;
			}
			const properties: Record<string, string | number> = {
				id: vehicle.id,
				line: vehicle.label ?? vehicle.line,
				color: vehicle.color,
				textColor: vehicle.textColor,
				chevron: isDark(vehicle.color) ? 'tcl-live-chevron-light' : 'tcl-live-chevron-dark',
				orbit: `tcl-live-orbit-${colorKey(vehicle.color)}`,
				selected: vehicle.id === selectedId ? 1 : 0,
				aging: vehicle.aging ? 1 : 0,
				theoretical: vehicle.theoretical ? 1 : 0,
			};
			if (vehicle.boat) {
				properties.glyph = isDark(vehicle.color) ? 'tcl-live-boat-light' : 'tcl-live-boat-dark';
			}
			if (bearing !== null && bearing !== 0) {
				properties.bearing = Math.round(bearing);
			}
			features.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } });
		}
		geojson = { type: 'FeatureCollection', features };
		drawCourse(along);
		placeTip();
		if (mark.length > 0 || rawFix.features.length > 0) {
			rawFix = { type: 'FeatureCollection', features: mark };
		}
		if (gliding || predicting) {
			frameMs = gliding ? GLIDE_FRAME_MS : PREDICT_FRAME_MS;
			schedule();
		}
	}

	function drawCourse(from: { path: RoutePath; s: number } | null) {
		const last = course?.stops.at(-1);
		if (!course || !last || !from) {
			if (courseLine.features.length > 0) {
				courseLine = { type: 'FeatureCollection', features: [] };
			}
			courseKey = '';
			return;
		}
		const endKey = `${last.lon}|${last.lat}`;
		if (courseEnd?.path !== from.path || courseEnd.key !== endKey) {
			const projected = projectOnPath(from.path, last.lon, last.lat, from.s);
			courseEnd = {
				path: from.path,
				key: endKey,
				s: projected.distance <= COURSE_END_GAP_M ? projected.s : from.path.length,
			};
		}
		const end = courseEnd.s;
		const key = `${course.color}|${endKey}|${Math.round(from.s / COURSE_STEP_M)}`;
		if (key === courseKey) {
			return;
		}
		courseKey = key;
		courseLine = {
			type: 'FeatureCollection',
			features:
				end - from.s > COURSE_STEP_M
					? [
							{
								type: 'Feature',
								properties: { color: course.color },
								geometry: { type: 'LineString', coordinates: slicePath(from.path, from.s, end) },
							},
						]
					: [],
		};
	}

	function schedule() {
		if (!browser) {
			return;
		}
		if (frame !== 0) {
			if (performance.now() - frameAt < STUCK_FRAME_MS) {
				return;
			}
			cancelAnimationFrame(frame);
		}
		frameAt = performance.now();
		frame = requestAnimationFrame(() => {
			frame = 0;
			if (performance.now() - lastFrameAt < frameMs) {
				schedule();
				return;
			}
			draw();
		});
	}

	$effect(() => {
		const list = vehicles;
		const currentPaths = paths;
		const currentMotion = motion;
		untrack(() => {
			if (currentPaths !== seenPaths || currentMotion !== seenMotion) {
				seenPaths = currentPaths;
				seenMotion = currentMotion;
				epoch += 1;
			}
			retarget(list);
			frameMs = GLIDE_FRAME_MS;
			schedule();
		});
	});

	$effect(() => {
		void selectedId;
		untrack(() => {
			frameMs = GLIDE_FRAME_MS;
			schedule();
		});
	});

	onDestroy(() => {
		if (frame !== 0) {
			cancelAnimationFrame(frame);
		}
	});

	function routeFeatures(list: MapShape[]) {
		return {
			type: 'FeatureCollection' as const,
			features: list.flatMap((shape) =>
				shape.routes.map((route) => ({
					type: 'Feature' as const,
					properties: { color: shape.color, width: shape.width },
					geometry: route.geometry,
				})),
			),
		};
	}

	function stopFeatures(list: MapShape[]) {
		return {
			type: 'FeatureCollection' as const,
			features: list.flatMap((shape) =>
				shape.stops.map((stop) => ({
					type: 'Feature' as const,
					properties: {
						id: stop.id,
						name: stop.name,
						color: shape.color,
						line: shape.line,
						end: stop.end ? 1 : 0,
					},
					geometry: { type: 'Point' as const, coordinates: [stop.lon, stop.lat] },
				})),
			),
		};
	}

	let hoveredId = $state<string | null>(null);

	function hover(id: string | null) {
		if (id !== hoveredId) {
			hoveredId = id;
			onHover?.(id);
		}
	}

	const hovered = $derived(
		hoveredId === null ? null : (vehicles.find((vehicle) => vehicle.id === hoveredId) ?? null),
	);
	const tipId = $derived(
		tooltip && canHover && hovered && hovered.id !== selectedId ? hovered.id : null,
	);
	let tip = $state<HTMLElement | null>(null);
	let tipWidth = $state(0);
	let tipHeight = $state(0);
	let tipAt: [number, number] | null = null;

	function placeTip() {
		if (!tip || !map || !tipAt) {
			return;
		}
		const point = map.project(tipAt);
		const gap = map.getZoom() >= DETAIL_ZOOM ? TIP_DETAIL_GAP : TIP_GAP;
		const { clientWidth: width, clientHeight: height } = map.getContainer();
		const room = point.y - gap - tipHeight;
		const above = room >= TIP_MARGIN || room > height - point.y - gap - tipHeight;
		const x = Math.max(TIP_MARGIN, Math.min(point.x - tipWidth / 2, width - tipWidth - TIP_MARGIN));
		const y = above ? point.y - gap - tipHeight : point.y + gap;
		const arrow = Math.max(TIP_ARROW_MARGIN, Math.min(point.x - x, tipWidth - TIP_ARROW_MARGIN));
		tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
		tip.style.setProperty('--tip-arrow', `${Math.round(arrow)}px`);
		tip.style.visibility = 'visible';
		tip.dataset.side = above ? 'top' : 'bottom';
	}

	$effect(() => {
		const id = tipId;
		void tip;
		void tipWidth;
		void tipHeight;
		untrack(() => {
			const feature = geojson.features.find((item) => item.properties.id === id);
			tipAt = feature ? feature.geometry.coordinates : null;
			placeTip();
		});
	});
	const hoverLine = $derived(
		hovered && !shapes.some((shape) => shape.line === hovered.line) ? hovered.line : null,
	);
	const hoverColor = $derived(hovered?.lineColor ?? hovered?.color ?? '');
	const hoverRouteData = $derived({
		type: 'FeatureCollection' as const,
		features:
			hoverLine === null
				? []
				: PATH_DIRECTIONS.flatMap((direction) => paths.get(`${hoverLine}|${direction}`) ?? []).map(
						(path) => ({
							type: 'Feature' as const,
							properties: { color: hoverColor },
							geometry: { type: 'LineString' as const, coordinates: pathCoordinates(path) },
						}),
					),
	});

	const zoneData = $derived.by(() => {
		if (!zones) {
			return EMPTY_ZONES;
		}
		const { cell, bins, metric } = zones;
		const floor = bins[0]?.min ?? 0;
		return {
			type: 'FeatureCollection' as const,
			features: zones.cells.flatMap(([latIndex, lonIndex, , lost, spent]) => {
				const value = metric === 'spent' ? spent : lost;
				if (value < floor) {
					return [];
				}
				const south = latIndex * cell.lat;
				const west = lonIndex * cell.lon;
				return [
					{
						type: 'Feature' as const,
						properties: { value },
						geometry: {
							type: 'Polygon' as const,
							coordinates: [
								[
									[west, south],
									[west + cell.lon, south],
									[west + cell.lon, south + cell.lat],
									[west, south + cell.lat],
									[west, south],
								],
							],
						},
					},
				];
			}),
		};
	});

	const zoneBins = $derived(zones?.bins.length ? zones.bins : [{ min: 0, color: 'transparent' }]);

	const zoneColor = $derived([
		'step',
		['get', 'value'],
		'transparent',
		...zoneBins.flatMap((bin) => [bin.min, bin.color]),
	] as unknown as maplibregl.ExpressionSpecification);

	const zoneOpacity = $derived([
		'step',
		['get', 'value'],
		0,
		...zoneBins.flatMap((bin, index) => [
			bin.min,
			ZONE_OPACITY[0] +
				((ZONE_OPACITY[1] - ZONE_OPACITY[0]) * index) / Math.max(1, zoneBins.length - 1),
		]),
	] as unknown as maplibregl.ExpressionSpecification);

	const networkData = $derived({
		type: 'FeatureCollection' as const,
		features: network.flatMap((item) =>
			PATH_DIRECTIONS.flatMap((direction) => paths.get(`${item.line}|${direction}`) ?? []).map(
				(path) => ({
					type: 'Feature' as const,
					properties: { line: item.line, color: item.color, width: item.width },
					geometry: { type: 'LineString' as const, coordinates: pathCoordinates(path) },
				}),
			),
		),
	});

	const hoverStopData = $derived(
		stopFeatures(hoverLine !== null && hoverShape?.line === hoverLine ? [hoverShape] : []),
	);
	const nextStopKey = $derived(
		nextStop
			? `${nextStop.lon}|${nextStop.lat}|${nextStop.name}|${nextStop.color}|${nextStop.time ?? ''}`
			: '',
	);
	const nextStopData = $derived.by(() => {
		const stop = nextStopKey === '' ? null : untrack(() => nextStop);
		return {
			type: 'FeatureCollection' as const,
			features: stop
				? [
						{
							type: 'Feature' as const,
							properties: {
								name: stop.name,
								color: stop.color,
								title: stop.time ? `Prochain arrêt · ${stop.time}\n` : 'Prochain arrêt\n',
							},
							geometry: { type: 'Point' as const, coordinates: [stop.lon, stop.lat] },
						},
					]
				: [],
		};
	});

	const courseStopKey = $derived(
		course
			? `${course.color}|${course.stops.map((stop) => `${stop.lon},${stop.lat},${stop.name},${stop.time ?? ''}`).join(';')}`
			: '',
	);
	const courseStopData = $derived.by(() => {
		const current = courseStopKey === '' ? null : untrack(() => course);
		return {
			type: 'FeatureCollection' as const,
			features: (current?.stops ?? []).map((stop, index, list) => ({
				type: 'Feature' as const,
				properties: {
					color: current?.color ?? '#6b7280',
					label: stop.time ? `${stop.time} · ${stop.name}` : stop.name,
					end: index === list.length - 1 ? 1 : 0,
				},
				geometry: { type: 'Point' as const, coordinates: [stop.lon, stop.lat] },
			})),
		};
	});

	$effect(() => {
		void courseStopKey;
		untrack(() => {
			courseKey = '';
			schedule();
		});
	});

	const routeData = $derived(routeFeatures(shapes));
	const stopData = $derived(stopFeatures(shapes));
	const baseRouteData = $derived(routeFeatures(baseShapes));
	const baseStopData = $derived(stopFeatures(baseShapes));
	function stationNameStops(list: MapStop[]): Set<number> {
		const byName = new Map<string, { lon: number; lat: number; members: MapStop[] }[]>();
		for (const stop of list) {
			const stations = byName.get(stop[1]) ?? [];
			byName.set(stop[1], stations);
			const station = stations.find(
				(item) => metersBetween([item.lon, item.lat], [stop[3], stop[2]]) <= STATION_RADIUS_M,
			);
			if (station) {
				station.members.push(stop);
				station.lon += (stop[3] - station.lon) / station.members.length;
				station.lat += (stop[2] - station.lat) / station.members.length;
			} else {
				stations.push({ lon: stop[3], lat: stop[2], members: [stop] });
			}
		}
		const named = new Set<number>();
		for (const stations of byName.values()) {
			for (const station of stations) {
				let best = station.members[0];
				let bestDistance = Infinity;
				for (const member of station.members) {
					const distance = metersBetween([station.lon, station.lat], [member[3], member[2]]);
					if (distance < bestDistance) {
						best = member;
						bestDistance = distance;
					}
				}
				named.add(best[0]);
			}
		}
		return named;
	}

	function linesLabel(lines: string): string {
		const codes = lines
			.split(',')
			.filter((code) => code !== '')
			.sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
		const shown = codes.slice(0, MAX_STOP_LINES).join(' · ');
		return codes.length > MAX_STOP_LINES ? `${shown} +${codes.length - MAX_STOP_LINES}` : shown;
	}

	const allStopData = $derived.by(() => {
		const named = stationNameStops(stops);
		return {
			type: 'FeatureCollection' as const,
			features: stops.map(([id, name, lat, lon, lines]) => ({
				type: 'Feature' as const,
				properties: { id, name, lines: linesLabel(lines), named: named.has(id) ? 1 : 0 },
				geometry: { type: 'Point' as const, coordinates: [lon, lat] },
			})),
		};
	});
	$effect(() => {
		const stop = selectedStop;
		if (!stop || !map) {
			return;
		}
		const current = map;
		untrack(() => {
			if (!current.getBounds().contains([stop.lon, stop.lat])) {
				current.easeTo({ center: [stop.lon, stop.lat], duration: REVEAL_STOP_MS });
			}
		});
	});

	const trafficData = $derived.by(() => {
		const features: PointFeature[] = [];
		if (trafficControls) {
			const wanted = trafficLines?.map((line) => line.toUpperCase());
			const kept =
				wanted === undefined
					? null
					: new Set(
							trafficControls.lines.flatMap((line, index) =>
								wanted.includes(line) ? [index] : [],
							),
						);
			for (const [kind, list] of [
				['signal', trafficControls.signals],
				['stop', trafficControls.stops],
				['give-way', trafficControls.giveWays],
			] as const) {
				for (const [lon, lat, ...lines] of list) {
					if (kept === null || lines.some((line) => kept.has(line))) {
						features.push({
							type: 'Feature',
							properties: { kind },
							geometry: { type: 'Point', coordinates: [lon / 1e5, lat / 1e5] },
						});
					}
				}
			}
		}
		return { type: 'FeatureCollection' as const, features };
	});

	const selectedStopData = $derived({
		type: 'FeatureCollection' as const,
		features: selectedStop
			? [
					{
						type: 'Feature' as const,
						properties: { label: selectedStop.label ?? '' },
						geometry: {
							type: 'Point' as const,
							coordinates: [selectedStop.lon, selectedStop.lat],
						},
					},
				]
			: [],
	});
	const fitKey = $derived(fitShapes ? shapes.map((shape) => shape.line).join(',') : '');
	let fitted = false;

	$effect(() => {
		const target = map;
		if (!target || fitKey === '') {
			return;
		}
		untrack(() => {
			const bounds = new maplibregl.LngLatBounds();
			for (const shape of [...shapes, ...baseShapes]) {
				for (const route of shape.routes) {
					const parts =
						route.geometry.type === 'MultiLineString'
							? route.geometry.coordinates
							: [route.geometry.coordinates];
					for (const part of parts) {
						for (const position of part) {
							bounds.extend(position);
						}
					}
				}
				for (const stop of shape.stops) {
					bounds.extend([stop.lon, stop.lat]);
				}
			}
			if (!bounds.isEmpty()) {
				target.fitBounds(bounds, {
					padding: FIT_PADDING,
					maxZoom: 15,
					duration: fitted ? 600 : 0,
				});
				fitted = true;
			}
		});
	});

	let detailNotified = false;

	function onzoomend() {
		if (!detailNotified && map && map.getZoom() >= STOPS_ZOOM - 0.5) {
			detailNotified = true;
			onDetailZoom?.();
		}
	}

	const startView = untrack(() => view);
	let appliedView = startView;

	$effect(() => {
		if (map && view && view !== appliedView) {
			appliedView = view;
			map.jumpTo({ center: [view.lon, view.lat], zoom: view.zoom });
		}
	});

	function onmoveend() {
		if (map) {
			const { lat, lng } = map.getCenter();
			onViewChange?.({ zoom: map.getZoom(), lat, lon: lng });
		}
	}

	$effect(() => {
		if (map) {
			untrack(onzoomend);
		}
	});

	function nearest<T>(
		point: { x: number; y: number },
		layers: string[],
		read: (properties: Record<string, unknown>) => T | null,
	): T | null {
		if (!map) {
			return null;
		}
		const features = map.queryRenderedFeatures(
			[
				[point.x - HIT_RADIUS, point.y - HIT_RADIUS],
				[point.x + HIT_RADIUS, point.y + HIT_RADIUS],
			],
			{ layers: layers.filter((layer) => map?.getLayer(layer)) },
		);
		let best: { value: T; distance: number } | null = null;
		for (const feature of features) {
			if (feature.geometry.type !== 'Point') {
				continue;
			}
			const projected = map.project(feature.geometry.coordinates as [number, number]);
			const distance = Math.hypot(projected.x - point.x, projected.y - point.y);
			const value = read(feature.properties);
			if (value !== null && (!best || distance < best.distance)) {
				best = { value, distance };
			}
		}
		return best?.value ?? null;
	}

	function onclick(event: maplibregl.MapMouseEvent) {
		const vehicle = nearest(event.point, ['tcl-live-vehicles-circle'], (properties) =>
			typeof properties.id === 'string' ? properties.id : null,
		);
		if (vehicle !== null) {
			onSelect(vehicle);
			return;
		}
		const stop = nearest(event.point, STOP_LAYERS, (properties) =>
			typeof properties.id === 'number' ? properties.id : null,
		);
		if (stop !== null) {
			onStopSelect?.(stop);
			return;
		}
		onSelect(null);
		onStopSelect?.(null);
	}

	function setCursor(cursor: string) {
		if (map) {
			map.getCanvas().style.cursor = cursor;
		}
	}
</script>

<MapLibre
	bind:map
	{onclick}
	{onzoomend}
	{onmoveend}
	onmove={placeTip}
	style={mapStyleState.getMapStyleUrl()}
	center={startView ? [startView.lon, startView.lat] : [4.85, 45.755]}
	zoom={startView?.zoom ?? 12}
	minZoom={9}
	maxZoom={18}
	class={className}
	{...cooperativeGestures ? GESTURES : {}}
>
	<NavigationControl position="bottom-right" showCompass={false} />
	<GeolocateControl
		position="bottom-right"
		positionOptions={{ enableHighAccuracy: true }}
		trackUserLocation
	/>
	<MapStyleToggle
		currentStyle={mapStyleState.mapStyle}
		onSelect={mapStyleState.setMapStyle}
		position="bottom-right"
		variant="thumbnail"
	/>
	{#if chevrons.light && chevrons.dark}
		<Image id="tcl-live-chevron-light" image={chevrons.light} options={{ pixelRatio: 2 }} />
		<Image id="tcl-live-chevron-dark" image={chevrons.dark} options={{ pixelRatio: 2 }} />
	{/if}
	{#if boats.light && boats.dark}
		<Image id="tcl-live-boat-light" image={boats.light} options={{ pixelRatio: 2 }} />
		<Image id="tcl-live-boat-dark" image={boats.dark} options={{ pixelRatio: 2 }} />
	{/if}
	{#each trafficImages as item (item.id)}
		<Image id={item.id} image={item.image} options={{ pixelRatio: 2 }} />
	{/each}
	{#each orbitImages as item (item.id)}
		<Image id={item.id} image={item.image} options={{ pixelRatio: 2 }} />
	{/each}
	{#each fixImages as item (item.id)}
		<Image id={item.id} image={item.image} options={{ pixelRatio: 2 }} />
	{/each}
	<GeoJSONSource id="tcl-live-network" data={networkData}>
		<LineLayer
			id="tcl-live-network-casing"
			layout={{ 'line-cap': 'round', 'line-join': 'round' }}
			paint={{
				'line-color': '#ffffff',
				'line-width': networkWidth(1.5),
				'line-opacity': 0.8,
			}}
		/>
		<LineLayer
			id="tcl-live-network-line"
			layout={{
				'line-cap': 'round',
				'line-join': 'round',
				'line-sort-key': ['get', 'width'],
			}}
			paint={{
				'line-color': ['get', 'color'],
				'line-width': networkWidth(0),
				'line-opacity': 0.75,
			}}
		/>
		<SymbolLayer
			id="tcl-live-network-label"
			minzoom={12.5}
			layout={{
				'symbol-placement': 'line',
				'symbol-spacing': 320,
				'text-field': ['get', 'line'],
				'text-font': ['Noto Sans Bold'],
				'text-size': ['interpolate', ['linear'], ['zoom'], 12.5, 9.5, 16, 12],
				'text-rotation-alignment': 'viewport',
				'text-padding': 6,
				'symbol-sort-key': ['-', 0, ['get', 'width']],
			}}
			paint={{
				'text-color': ['get', 'color'],
				'text-halo-color': '#ffffff',
				'text-halo-width': 2,
			}}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-base-routes" data={baseRouteData}>
		<LineLayer
			id="tcl-live-base-routes-casing"
			layout={{ 'line-cap': 'round', 'line-join': 'round' }}
			paint={{
				'line-color': '#ffffff',
				'line-width': ['+', ['get', 'width'], 2],
				'line-opacity': 0.8,
			}}
		/>
		<LineLayer
			id="tcl-live-base-routes-line"
			layout={{ 'line-cap': 'round', 'line-join': 'round' }}
			paint={{
				'line-color': ['get', 'color'],
				'line-width': ['get', 'width'],
				'line-opacity': 0.6,
			}}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-zones" data={zoneData}>
		<FillLayer
			id="tcl-live-zones-fill"
			beforeId="tcl-live-network-casing"
			paint={{ 'fill-color': zoneColor, 'fill-opacity': zoneOpacity, 'fill-antialias': false }}
		/>
	</GeoJSONSource>
	<MapLabels show={baseLabels} beforeId="tcl-live-network-casing" />
	<GeoJSONSource id="tcl-live-all-stops" data={allStopData}>
		<CircleLayer
			id="tcl-live-all-stops-circle"
			minzoom={STOPS_ZOOM}
			paint={{
				'circle-radius': ['interpolate', ['linear'], ['zoom'], STOPS_ZOOM, 3, 17, 5],
				'circle-color': '#ffffff',
				'circle-stroke-color': '#6b7280',
				'circle-stroke-width': 1.5,
			}}
			onmouseenter={() => setCursor('pointer')}
			onmouseleave={() => setCursor('')}
		/>
		<SymbolLayer
			id="tcl-live-all-stops-label"
			minzoom={STOP_NAMES_ZOOM}
			layout={{
				'text-field': stopLabel,
				'text-font': ['Noto Sans Regular'],
				'text-size': 10.5,
				'text-anchor': 'left',
				'text-justify': 'left',
				'text-offset': [0.8, 0],
				'text-optional': true,
				'symbol-sort-key': ['-', 1, ['get', 'named']],
			}}
			paint={{ 'text-color': '#4b5563', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-base-stops" data={baseStopData}>
		<CircleLayer
			id="tcl-live-base-stops-circle"
			minzoom={11}
			paint={{
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2, 14, 4, 17, 6],
				'circle-color': '#ffffff',
				'circle-stroke-color': ['get', 'color'],
				'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 14, 2.5],
			}}
			onmouseenter={() => setCursor('pointer')}
			onmouseleave={() => setCursor('')}
		/>
		<SymbolLayer
			id="tcl-live-base-stops-label"
			minzoom={13.5}
			layout={{
				'text-field': ['get', 'name'],
				'text-font': ['Noto Sans Regular'],
				'text-size': 11,
				'text-anchor': 'left',
				'text-offset': [0.9, 0],
				'text-optional': true,
			}}
			paint={{ 'text-color': '#374151', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-routes" data={routeData}>
		<LineLayer
			id="tcl-live-routes-casing"
			layout={{ 'line-cap': 'round', 'line-join': 'round' }}
			paint={{
				'line-color': '#ffffff',
				'line-width': ['+', ['get', 'width'], 2.5],
				'line-opacity': 0.9,
			}}
		/>
		<LineLayer
			id="tcl-live-routes-line"
			layout={{ 'line-cap': 'round', 'line-join': 'round' }}
			paint={{
				'line-color': ['get', 'color'],
				'line-width': ['get', 'width'],
				'line-opacity': 0.9,
			}}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-hover-route" data={hoverRouteData}>
		<LineLayer
			id="tcl-live-hover-route-casing"
			layout={{ 'line-cap': 'round', 'line-join': 'round' }}
			paint={{
				'line-color': '#ffffff',
				'line-width': HOVER_ROUTE_WIDTH + 2.5,
				'line-opacity': 0.9,
			}}
		/>
		<LineLayer
			id="tcl-live-hover-route-line"
			layout={{ 'line-cap': 'round', 'line-join': 'round' }}
			paint={{
				'line-color': ['get', 'color'],
				'line-width': HOVER_ROUTE_WIDTH,
				'line-opacity': 0.9,
			}}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-traffic" data={trafficData}>
		<SymbolLayer
			id="tcl-live-traffic-sign"
			minzoom={SIGNS_ZOOM}
			filter={['!=', ['get', 'kind'], 'signal']}
			layout={{
				'icon-image': ['match', ['get', 'kind'], 'stop', 'tcl-live-stop-sign', 'tcl-live-give-way'],
				'icon-size': ['interpolate', ['linear'], ['zoom'], SIGNS_ZOOM, 0.6, 18, 0.9],
				'icon-allow-overlap': true,
				'icon-ignore-placement': true,
			}}
			paint={{
				'icon-opacity': ['interpolate', ['linear'], ['zoom'], SIGNS_ZOOM, 0, SIGNS_ZOOM + 0.3, 1],
			}}
		/>
		<SymbolLayer
			id="tcl-live-traffic-signal"
			minzoom={TRAFFIC_ZOOM}
			filter={['==', ['get', 'kind'], 'signal']}
			layout={{
				'icon-image': 'tcl-live-signal',
				'icon-size': ['interpolate', ['linear'], ['zoom'], TRAFFIC_ZOOM, 0.6, 17, 0.8, 18, 1],
				'icon-allow-overlap': true,
				'icon-ignore-placement': true,
			}}
			paint={{
				'icon-opacity': [
					'interpolate',
					['linear'],
					['zoom'],
					TRAFFIC_ZOOM,
					0,
					TRAFFIC_ZOOM + 0.3,
					1,
				],
			}}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-hover-stops" data={hoverStopData}>
		<CircleLayer
			id="tcl-live-hover-stops-circle"
			paint={{
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 12.5, 2.5, 15, 4, 18, 6],
				'circle-color': '#ffffff',
				'circle-stroke-color': ['get', 'color'],
				'circle-stroke-width': 1.5,
			}}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-stops" data={stopData}>
		<CircleLayer
			id="tcl-live-stops-circle"
			minzoom={stopsZoom}
			paint={{
				'circle-radius': [
					'interpolate',
					['linear'],
					['zoom'],
					12.5,
					['case', isEnd, 4.5, 2],
					15,
					['case', isEnd, 6, 4],
					18,
					['case', isEnd, 8, 6],
				],
				'circle-color': '#ffffff',
				'circle-stroke-color': ['get', 'color'],
				'circle-stroke-width': ['case', isEnd, 3, 1.5],
			}}
			onmouseenter={() => setCursor('pointer')}
			onmouseleave={() => setCursor('')}
		/>
		<SymbolLayer
			id="tcl-live-stops-end-label"
			filter={isEnd}
			layout={{
				'text-field': ['get', 'name'],
				'text-font': ['Noto Sans Bold'],
				'text-size': 12,
				'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
				'text-radial-offset': 0.9,
				'text-optional': true,
			}}
			paint={{ 'text-color': '#111827', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
		/>
		<SymbolLayer
			id="tcl-live-stops-label"
			minzoom={stopNamesZoom}
			filter={['!', isEnd]}
			layout={{
				'text-field': ['get', 'name'],
				'text-font': ['Noto Sans Regular'],
				'text-size': 11,
				'text-anchor': 'left',
				'text-offset': [0.8, 0],
				'text-optional': true,
			}}
			paint={{ 'text-color': '#374151', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-selected-stop" data={selectedStopData}>
		<CircleLayer
			id="tcl-live-selected-stop-ring"
			paint={{
				'circle-radius': 10,
				'circle-color': '#23356b',
				'circle-opacity': 0.15,
				'circle-stroke-color': '#23356b',
				'circle-stroke-width': 2.5,
			}}
		/>
		<SymbolLayer
			id="tcl-live-selected-stop-label"
			filter={['!=', ['get', 'label'], '']}
			layout={{
				'text-field': ['get', 'label'],
				'text-font': ['Noto Sans Bold'],
				'text-size': 12.5,
				'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
				'text-radial-offset': 1.2,
				'text-allow-overlap': true,
				'text-ignore-placement': true,
			}}
			paint={{ 'text-color': '#23356b', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-course" data={courseLine}>
		<LineLayer
			id="tcl-live-course-casing"
			layout={{ 'line-cap': 'round', 'line-join': 'round' }}
			paint={{ 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.95 }}
		/>
		<LineLayer
			id="tcl-live-course-line"
			layout={{ 'line-cap': 'round', 'line-join': 'round' }}
			paint={{ 'line-color': ['get', 'color'], 'line-width': 5.5 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-course-stops" data={courseStopData}>
		<CircleLayer
			id="tcl-live-course-stop"
			paint={{
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 14, 4, 18, 6],
				'circle-color': '#ffffff',
				'circle-stroke-color': ['get', 'color'],
				'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 2.5],
			}}
		/>
		<SymbolLayer
			id="tcl-live-course-label"
			layout={{
				'text-field': [
					'step',
					['zoom'],
					['case', ['==', ['get', 'end'], 1], ['get', 'label'], ''],
					COURSE_LABEL_ZOOM,
					['get', 'label'],
				],
				'text-font': ['Noto Sans Regular'],
				'text-size': 11.5,
				'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
				'text-radial-offset': 0.8,
				'text-optional': true,
			}}
			paint={{ 'text-color': '#111827', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-next-stop" data={nextStopData}>
		<CircleLayer
			id="tcl-live-next-stop-ring"
			paint={{
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 5, 14, 7, 18, 9],
				'circle-color': '#ffffff',
				'circle-stroke-color': ['get', 'color'],
				'circle-stroke-width': 3,
			}}
		/>
		<CircleLayer
			id="tcl-live-next-stop-dot"
			paint={{
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 14, 2.5, 18, 3.5],
				'circle-color': ['get', 'color'],
			}}
		/>
		<SymbolLayer
			id="tcl-live-next-stop-label"
			layout={{
				'text-field': [
					'format',
					['get', 'title'],
					{ 'font-scale': 0.8, 'text-color': '#4b5563' },
					['get', 'name'],
					{ 'text-font': ['literal', ['Noto Sans Bold']] },
				],
				'text-font': ['Noto Sans Regular'],
				'text-size': 12.5,
				'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
				'text-radial-offset': 1.1,
				'text-allow-overlap': true,
				'text-ignore-placement': true,
			}}
			paint={{ 'text-color': '#111827', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-raw-fix" data={rawFix}>
		<SymbolLayer
			id="tcl-live-raw-fix-icon"
			layout={{
				'icon-image': ['get', 'icon'],
				'icon-allow-overlap': true,
				'icon-ignore-placement': true,
				'text-field': ['step', ['zoom'], '', RAW_LABEL_ZOOM, 'Dernière position reçue'],
				'text-font': ['Noto Sans Regular'],
				'text-size': 11.5,
				'text-anchor': 'top',
				'text-offset': [0, 0.9],
				'text-allow-overlap': true,
				'text-ignore-placement': true,
			}}
			paint={{
				'icon-opacity': fixOpacity,
				'text-opacity': fixOpacity,
				'text-color': '#374151',
				'text-halo-color': '#ffffff',
				'text-halo-width': 2,
			}}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-live-vehicles" data={geojson}>
		<CircleLayer
			id="tcl-live-vehicles-halo"
			filter={['==', ['get', 'selected'], 1]}
			paint={{
				'circle-radius': haloRadius,
				'circle-color': ['get', 'color'],
				'circle-opacity': 0.22,
				'circle-stroke-color': ['get', 'color'],
				'circle-stroke-width': 2,
			}}
		/>
		<SymbolLayer
			id="tcl-live-vehicles-orbit"
			minzoom={DETAIL_ZOOM}
			filter={['has', 'bearing']}
			layout={{
				'icon-image': ['get', 'orbit'],
				'icon-size': orbitSize,
				'icon-rotate': ['get', 'bearing'],
				'icon-rotation-alignment': 'map',
				'icon-allow-overlap': true,
				'icon-ignore-placement': true,
				'symbol-sort-key': ['get', 'selected'],
			}}
			paint={{ 'icon-opacity': opacity }}
		/>
		<CircleLayer
			id="tcl-live-vehicles-circle"
			layout={{ 'circle-sort-key': ['get', 'selected'] }}
			paint={{
				'circle-radius': radius,
				'circle-color': ['get', 'color'],
				'circle-opacity': opacity,
				'circle-stroke-color': [
					'match',
					['get', 'theoretical'],
					1,
					'#ffffff',
					'rgba(17, 24, 39, 0.35)',
				],
				'circle-stroke-width': ['match', ['get', 'theoretical'], 1, 3, 1],
				'circle-stroke-opacity': opacity,
			}}
			onmouseenter={() => setCursor('pointer')}
			onmousemove={(event) => {
				const id = event.features?.[0]?.properties.id;
				hover(typeof id === 'string' ? id : null);
			}}
			onmouseleave={() => {
				setCursor('');
				hover(null);
			}}
		/>
		<SymbolLayer
			id="tcl-live-vehicles-chevron"
			maxzoom={DETAIL_ZOOM}
			filter={['has', 'bearing']}
			layout={{
				'icon-image': ['get', 'chevron'],
				'icon-size': chevronSize,
				'icon-rotate': ['get', 'bearing'],
				'icon-rotation-alignment': 'map',
				'icon-allow-overlap': true,
				'icon-ignore-placement': true,
				'symbol-sort-key': ['get', 'selected'],
			}}
			paint={{ 'icon-opacity': opacity }}
		/>
		<SymbolLayer
			id="tcl-live-vehicles-glyph"
			filter={['has', 'glyph']}
			layout={{
				'icon-image': ['get', 'glyph'],
				'icon-size': [
					'interpolate',
					['linear'],
					['zoom'],
					OVERVIEW_ZOOM,
					0.2,
					DETAIL_ZOOM - 0.01,
					0.34,
					DETAIL_ZOOM,
					0.5,
					18,
					0.7,
				],
				'icon-allow-overlap': true,
				'icon-ignore-placement': true,
				'symbol-sort-key': ['get', 'selected'],
			}}
			paint={{ 'icon-opacity': opacity }}
		/>
		<SymbolLayer
			id="tcl-live-vehicles-label"
			minzoom={DETAIL_ZOOM}
			filter={['!', ['has', 'glyph']]}
			layout={{
				'text-field': ['get', 'line'],
				'text-font': ['Noto Sans Bold'],
				'text-size': ['interpolate', ['linear'], ['zoom'], DETAIL_ZOOM, 9, 16, 11, 18, 13],
				'text-allow-overlap': true,
				'text-ignore-placement': true,
				'symbol-sort-key': ['get', 'selected'],
			}}
			paint={{ 'text-color': ['get', 'textColor'], 'text-opacity': opacity }}
		/>
	</GeoJSONSource>
	{#if tooltip && tipId !== null}
		<div
			bind:this={tip}
			bind:offsetWidth={tipWidth}
			bind:offsetHeight={tipHeight}
			class="group pointer-events-none invisible absolute top-0 left-0 z-20"
			data-side="top"
		>
			<span
				class="absolute left-(--tip-arrow) size-3 -translate-x-1/2 rotate-45 bg-white shadow-md ring-1 ring-black/5 group-data-[side=bottom]:-top-1.5 group-data-[side=top]:-bottom-1.5"
				aria-hidden="true"
			></span>
			<div class="relative rounded-xl bg-white shadow-xl ring-1 ring-black/5">
				{@render tooltip(tipId)}
			</div>
		</div>
	{/if}
</MapLibre>
