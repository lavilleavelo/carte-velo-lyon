<script lang="ts">
	import 'svelte-maplibre-gl/vite';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import {
		MapLibre,
		AttributionControl,
		NavigationControl,
		CustomControl,
		GeoJSONSource,
		FillLayer,
		LineLayer,
		VectorTileSource,
	} from 'svelte-maplibre-gl';
	import { createQuery } from '@tanstack/svelte-query';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Minimize2 from '@lucide/svelte/icons/minimize-2';
	import PanelRightClose from '@lucide/svelte/icons/panel-right-close';
	import PanelRightOpen from '@lucide/svelte/icons/panel-right-open';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import type { FeatureCollection } from 'geojson';
	import type * as maplibregl from 'maplibre-gl';
	import { createMapStyleState } from '$lib/utils/mapStyleToggle.svelte';
	import MapStyleToggle from '$lib/components/map/MapStyleToggle.svelte';
	import MapContextMenu from '$lib/components/map/MapContextMenu.svelte';
	import GeocoderMarker from '$lib/components/GeocoderMarker.svelte';
	import PublicSpaceFilters from '$lib/components/public-space/PublicSpaceFilters.svelte';
	import PublicSpaceMapStreetCard from '$lib/components/public-space/PublicSpaceMapStreetCard.svelte';
	import PublicSpaceStreetDetail from '$lib/components/public-space/PublicSpaceStreetDetail.svelte';
	import { ATTRIBUTION_OSM_OMT } from '$lib/config/mapAttribution';
	import Buildings3DLayer from '$lib/components/map/layers/Buildings3DLayer.svelte';
	import TreesLayer from '$lib/components/map/layers/TreesLayer.svelte';
	import { AUTO_3D_LAYER_IDS, AUTO_3D_PITCH_THRESHOLD } from '$lib/utils/auto3DLayers.svelte';
	import { loadAuto3DLayers } from '$lib/utils/mapPreferences.svelte';
	import PublicSpaceMapZones, {
		CHOROPLETH_LAYER,
		CHOROPLETH_MAX_ZOOM,
		CHOROPLETH_NULL_COLOR,
		CHOROPLETH_RAMP,
		choroplethDomain,
	} from '$lib/components/public-space/PublicSpaceMapZones.svelte';
	import { LYON_ARRONDISSEMENT_INSEE_SET } from '$lib/config/lyon';
	import { loadDefaultProvider } from '$lib/config/navigationProviders';
	import {
		publicSpaceBoundariesQueryOptions,
		publicSpaceMapQueryOptions,
	} from '$lib/queries/publicSpaceQueries';
	import {
		PUBLIC_SPACE_COLORS,
		PUBLIC_SPACE_ESTIMATED,
		PUBLIC_SPACE_EXCLUDED,
		PUBLIC_SPACE_UNMEASURED,
		PUBLIC_SPACE_LABELS,
		PUBLIC_SPACE_ZCA,
		TRAM_TRACK_WIDTH,
		ZONE30_BIKE_SHARE,
		type PublicSpaceLegendKey,
		type PublicSpaceStreetProps,
	} from '$lib/utils/publicSpace';
	import {
		PUBLIC_SPACE_DEFAULT_OPACITY,
		type PublicSpaceSearchParams,
	} from '$lib/utils/publicSpaceParams';

	let {
		params,
		opacity = $bindable(PUBLIC_SPACE_DEFAULT_OPACITY),
		focus = null,
		clipInsees = null,
		clipLabel = null,
		zoneInsees = null,
		carShareByInsee = null,
		onOpenFilters,
		onSelectZone,
	}: {
		params: PublicSpaceSearchParams;
		opacity: number;
		focus?: { bbox: [number, number, number, number]; key: number } | null;
		clipInsees?: readonly number[] | null;
		clipLabel?: string | null;
		zoneInsees?: readonly number[] | null;
		carShareByInsee?: Readonly<Record<number, number | null>> | null;
		onOpenFilters?: () => void;
		onSelectZone?: (insee: string) => void;
	} = $props();

	const INITIAL_CENTER: [number, number] = [4.86, 45.76];
	const INITIAL_ZOOM = 10;
	const PPM_12 = 0.075;
	const PPM_22 = 76.8;
	const MIN_PX = 0.6;
	const UNCOUNTED_CYCLE_FACTOR = 0.55;
	const ESTIMATED_OPACITY = 0.55;
	const LAYER_PREFIX = 'ps-';
	const STREET_LAYERS = [
		'ps-driving',
		'ps-shared-pieton',
		'ps-shared-rencontre',
		'ps-bus',
		'ps-parking-left',
		'ps-parking-right',
		'ps-sidewalk-left',
		'ps-sidewalk-right',
		'ps-unknown',
		'ps-fast',
		'ps-excluded',
	];
	const HOVER_RADIUS = 4;
	const LONG_PRESS_MS = 500;
	const LONG_PRESS_TOLERANCE = 10;
	const TOOLTIP_WIDTH = 264;
	const TOOLTIP_PADDING = 20;
	const RIBBON_FADE_START = CHOROPLETH_MAX_ZOOM - 0.5;
	const RIBBON_FADE_END = CHOROPLETH_MAX_ZOOM + 0.5;

	const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

	const metres = (expr: any, min = 0): any => [
		'interpolate',
		['exponential', 2],
		['zoom'],
		12,
		min > 0 ? ['max', ['*', expr, PPM_12], min] : ['*', expr, PPM_12],
		22,
		['*', expr, PPM_22],
	];

	const num = (key: string): any => ['to-number', ['get', key], 0];
	const W = num('w');
	const C = num('c');
	const L = num('l');
	const R = num('r');
	const B = num('b');
	const Z = num('z');
	const E = num('e');
	const U = num('u');
	const PARKING = ['-', W, C];

	const knownFilter: any = ['>', W, 0];
	const notExcluded: any = ['!', ['has', 'ex']];
	const fastUnmeasured: any = ['==', U, PUBLIC_SPACE_UNMEASURED.fast];
	const unknownFilter: any = ['all', ['<=', W, 0], notExcluded, ['!', fastUnmeasured]];
	const fastFilter: any = ['all', ['<=', W, 0], notExcluded, fastUnmeasured];
	const excludedFilter: any = ['has', 'ex'];
	const carFilter: any = ['in', Z, ['literal', [PUBLIC_SPACE_ZCA.none, PUBLIC_SPACE_ZCA.zone30]]];
	const sharedPietonFilter: any = ['all', knownFilter, ['==', Z, PUBLIC_SPACE_ZCA.airePietonne]];
	const sharedRencontreFilter: any = ['all', knownFilter, ['==', Z, PUBLIC_SPACE_ZCA.rencontre]];
	const sidewalkLeftFilter: any = ['>', L, 0];
	const sidewalkRightFilter: any = ['>', R, 0];
	const parkingFilter: any = ['all', knownFilter, carFilter, ['>', PARKING, 0.05]];
	const drivingFilter: any = ['all', knownFilter, carFilter];
	const busFilter: any = ['all', knownFilter, ['>', B, 0]];
	const zone30Filter: any = [
		'all',
		knownFilter,
		['==', Z, PUBLIC_SPACE_ZCA.zone30],
		['!', ['has', 'cy']],
	];
	const uncountedCycleFilter: any = ['==', ['to-number', ['get', 'x'], 0], 1];

	const sidewalkLeftWidth = metres(L);
	const sidewalkLeftOffset = metres(['*', -1, ['+', ['/', W, 2], ['/', L, 2]]]);
	const sidewalkRightWidth = metres(R);
	const sidewalkRightOffset = metres(['+', ['/', W, 2], ['/', R, 2]]);
	const sharedWidth = metres(W, MIN_PX);
	const parkingWidth = metres(['/', PARKING, 2]);
	const parkingSideOffset: any = ['+', ['/', C, 2], ['/', PARKING, 4]];
	const parkingLeftOffset = metres(['*', -1, parkingSideOffset]);
	const parkingRightOffset = metres(parkingSideOffset);
	const drivingWidth = metres(C, MIN_PX);
	const busWidth = metres(B, MIN_PX);
	const busOffset = metres(['/', ['-', C, B], 2]);
	const zone30BikeWidth = metres(['*', ['-', C, B], ZONE30_BIKE_SHARE]);
	const cycleWidth = metres(['to-number', ['get', 'w'], 1.5], MIN_PX);
	const tramWidth = metres(TRAM_TRACK_WIDTH, MIN_PX);
	const cycleOffset = metres(num('o'));
	const selectedGap = metres(['+', L, W, R]);
	const selectedOffset = metres(['/', ['-', R, L], 2]);

	const isDesktop = new MediaQuery('(min-width: 1024px)');
	const isMd = new MediaQuery('(min-width: 768px)');
	const isCoarse = new MediaQuery('(pointer: coarse)');
	const widthFormatter = new Intl.NumberFormat('fr-FR', {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	});
	const fmt = (m: number) => widthFormatter.format(m);
	const areaFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
	const ACCESS_LABELS: Record<number, string> = {
		0: 'accès non renseigné',
		1: 'accès public',
		2: 'accès privé ou réservé',
	};

	const directAll = $derived(
		zoneInsees?.some((insee) => !LYON_ARRONDISSEMENT_INSEE_SET.has(String(insee))) ?? false,
	);
	let lyonSettled = $state(false);
	const allQuery = createQuery(() => publicSpaceMapQueryOptions('all', directAll || lyonSettled));
	const lyonQuery = createQuery(() =>
		publicSpaceMapQueryOptions('lyon', !directAll && !allQuery.data),
	);
	$effect(() => {
		if (lyonQuery.isSuccess || lyonQuery.isError) lyonSettled = true;
	});

	const mapData = $derived(allQuery.data ?? lyonQuery.data);
	const loadFailed = $derived(!mapData && allQuery.isError);
	const loadingFirst = $derived(!mapData && !loadFailed);
	const loadingRest = $derived(!!lyonQuery.data && !allQuery.data && !allQuery.isError);
	const restFailed = $derived(!!lyonQuery.data && !allQuery.data && allQuery.isError);

	function retry() {
		if (lyonQuery.isError) void lyonQuery.refetch();
		void allQuery.refetch();
	}

	const streetsData = $derived(mapData?.streets ?? EMPTY);
	const cycleData = $derived(mapData?.cycle ?? EMPTY);
	const sejourData = $derived(mapData?.sejour ?? EMPTY);
	const offStreetData = $derived(mapData?.offStreet ?? EMPTY);
	const tramData = $derived(mapData?.tram ?? EMPTY);

	const boundariesQuery = createQuery(() =>
		publicSpaceBoundariesQueryOptions(!!carShareByInsee || (zoneInsees?.length ?? 0) > 0),
	);
	const choroplethOn = $derived(!!carShareByInsee && !!boundariesQuery.data);
	const ribbonMinZoom = $derived(choroplethOn ? RIBBON_FADE_START : undefined);
	const domain = $derived(
		choroplethDomain(
			Object.values(carShareByInsee ?? {}).filter((v): v is number => typeof v === 'number'),
		),
	);
	const ribbonOpacity = (value: any): any =>
		choroplethOn
			? ['interpolate', ['linear'], ['zoom'], RIBBON_FADE_START, 0, RIBBON_FADE_END, value]
			: value;
	let pitch = $state(untrack(() => params.pitch));
	const auto3D = loadAuto3DLayers();
	const show3D = $derived(auto3D && pitch >= AUTO_3D_PITCH_THRESHOLD);
	const is3DLayerVisible = (id: string) =>
		show3D && (AUTO_3D_LAYER_IDS as readonly string[]).includes(id);

	const layerOpacity = $derived(ribbonOpacity(opacity));
	const uncountedCycleOpacity = $derived(ribbonOpacity(opacity * UNCOUNTED_CYCLE_FACTOR));
	const streetOpacity = $derived(
		ribbonOpacity(['case', ['has', 'e'], opacity * ESTIMATED_OPACITY, opacity]),
	);

	const hidden = $derived(new Set(params.hidden));
	const chausseeOnly = $derived(params.denominator === 'chaussee');
	const shown = (key: PublicSpaceLegendKey) =>
		!hidden.has(key) && !(key === 'pieton' && chausseeOnly);
	const estimatedFilter = $derived<any>([
		'in',
		E,
		[
			'literal',
			[
				shown('circulee') ? PUBLIC_SPACE_ESTIMATED.street : -1,
				shown('pieton') ? PUBLIC_SPACE_ESTIMATED.pedestrian : -1,
			],
		],
	]);
	const cycleFilter = $derived<any>(['!=', ['to-number', ['get', 'tr'], 0], chausseeOnly ? 1 : 2]);
	const clipFilter = $derived<any>(
		clipInsees ? ['in', ['to-number', ['get', 'i'], 0], ['literal', [...clipInsees]]] : null,
	);
	const clipped = (...filters: any[]): any => {
		const all = clipFilter ? [...filters, clipFilter] : filters;
		return all.length === 1 ? all[0] : ['all', ...all];
	};
	const visibility = (key: PublicSpaceLegendKey) => (shown(key) ? 'visible' : 'none');

	const mapStyleState = createMapStyleState(
		untrack(() => params.mapStyle),
		(style) => {
			params.mapStyle = style;
		},
	);

	$effect(() => {
		const style = params.mapStyle;
		untrack(() => {
			if (style !== mapStyleState.mapStyle) mapStyleState.mapStyle = style;
		});
	});

	let map: maplibregl.Map | undefined = $state();
	let mapWidth = $state(0);
	let mapHeight = $state(0);
	let lowZoom = $state(false);

	let labelLayerId: string | undefined = $state();
	$effect(() => {
		if (!map) return;
		const m = map;
		const update = () => {
			if (!m.style) return;
			labelLayerId = m
				.getLayersOrder()
				.find((id) => !id.startsWith(LAYER_PREFIX) && m.getLayer(id)?.type === 'symbol');
		};
		m.on('styledata', update);
		update();
		return () => {
			m.off('styledata', update);
		};
	});

	$effect(() => {
		if (!map) return;
		const m = map;
		const update = () => {
			lowZoom = m.getZoom() < CHOROPLETH_MAX_ZOOM;
		};
		m.on('zoom', update);
		update();
		return () => {
			m.off('zoom', update);
		};
	});

	let attributionCollapsed = false;
	$effect(() => {
		if (!map || isMd.current) return;
		const m = map;
		const collapse = () => {
			const el = m.getContainer().querySelector('.maplibregl-compact-show');
			if (!el || attributionCollapsed) return;
			el.classList.remove('maplibregl-compact-show');
			attributionCollapsed = true;
		};
		m.on('styledata', collapse);
		m.on('sourcedata', collapse);
		collapse();
		return () => {
			m.off('styledata', collapse);
			m.off('sourcedata', collapse);
		};
	});

	let zoneClickAt: maplibregl.LngLat | null = null;

	function fitFocus(f: { bbox: [number, number, number, number] }, animate: boolean) {
		if (!map) return;
		const [minX, minY, maxX, maxY] = f.bbox;
		const bounds: [[number, number], [number, number]] = [
			[minX, minY],
			[maxX, maxY],
		];
		const padding = isDesktop.current ? 48 : 16;
		const clickedAt = zoneClickAt;
		zoneClickAt = null;
		const fitZoom = map.cameraForBounds(bounds, { padding })?.zoom ?? 0;
		if (clickedAt && fitZoom < RIBBON_FADE_END) {
			map.easeTo({ center: clickedAt, zoom: RIBBON_FADE_END, animate, duration: 900 });
			params.update({
				zoom: RIBBON_FADE_END,
				lat: Number(clickedAt.lat.toFixed(5)),
				lng: Number(clickedAt.lng.toFixed(5)),
			});
			return;
		}
		map.fitBounds(bounds, { padding, animate, duration: 900 });
	}

	let lastFocusKey: number | null | undefined;
	$effect(() => {
		const f = focus;
		if (!map) return;
		untrack(() => {
			const key = f?.key ?? null;
			if (lastFocusKey === undefined) {
				lastFocusKey = key;
				if (params.zoom > 0 && params.lat !== 0 && params.lng !== 0) {
					map!.jumpTo({
						center: [params.lng, params.lat],
						zoom: params.zoom,
						pitch: params.pitch,
						bearing: params.bearing,
					});
				} else if (f) {
					fitFocus(f, false);
				}
				return;
			}
			if (key === lastFocusKey) return;
			lastFocusKey = key;
			if (f) fitFocus(f, true);
		});
	});

	$effect(() => {
		if (!map) return;
		const m = map;
		const onMoveStart = (e: { originalEvent?: unknown }) => {
			if (e.originalEvent) zoneClickAt = null;
		};
		const onMoveEnd = (e: { originalEvent?: unknown }) => {
			if (!e.originalEvent) return;
			const c = m.getCenter();
			params.update({
				zoom: Number(m.getZoom().toFixed(2)),
				lat: Number(c.lat.toFixed(5)),
				lng: Number(c.lng.toFixed(5)),
				pitch: Math.round(m.getPitch()),
				bearing: Math.round(m.getBearing()),
			});
		};
		m.on('movestart', onMoveStart);
		m.on('moveend', onMoveEnd);
		return () => {
			m.off('movestart', onMoveStart);
			m.off('moveend', onMoveEnd);
		};
	});

	$effect(() => {
		void params.fullscreen;
		void params.panel;
		if (!map) return;
		const m = map;
		const frame = requestAnimationFrame(() => m.resize());
		return () => cancelAnimationFrame(frame);
	});

	type Hover =
		| { kind: 'street'; props: PublicSpaceStreetProps; x: number; y: number }
		| { kind: 'sejour'; name: string; x: number; y: number }
		| { kind: 'tram'; x: number; y: number }
		| { kind: 'zone'; insee: string; name: string; pct: number | null; x: number; y: number }
		| {
				kind: 'offStreet';
				name: string | null;
				access: number;
				m2: number;
				capacity: number;
				x: number;
				y: number;
		  };

	let hover = $state<Hover | null>(null);
	let tooltipHeight = $state(0);
	const hoverInsee = $derived(hover?.kind === 'zone' ? hover.insee : null);
	const zoneClickable = $derived(hoverInsee !== null && !!onSelectZone);

	const selectedData = $derived.by((): FeatureCollection => {
		const g = params.street;
		if (!g) return EMPTY;
		return {
			type: 'FeatureCollection',
			features: streetsData.features.filter((feature) => Number(feature.properties?.g) === g),
		};
	});
	const selectedFeature = $derived(selectedData.features[0] ?? null);
	const selectedStreet = $derived(
		selectedFeature?.properties ? readStreet(selectedFeature.properties) : null,
	);
	const selectedCommune = $derived.by(() => {
		const insee = Number(selectedFeature?.properties?.i);
		if (!insee) return null;
		const boundary = boundariesQuery.data?.features.find(
			(feature) => Number(feature.properties?.insee) === insee,
		);
		return boundary ? zoneName(boundary.properties?.nom) : null;
	});
	let selectedClickAt: { lng: number; lat: number } | null = null;

	function closeSelectedStreet() {
		selectedClickAt = null;
		params.street = 0;
	}

	function openMenuForSelected() {
		if (!map || !selectedFeature) return;
		let at = selectedClickAt;
		if (!at && selectedFeature.geometry.type === 'LineString') {
			const coords = selectedFeature.geometry.coordinates;
			const index = Math.max(0, Math.floor((coords.length - 1) / 2));
			const a = coords[index];
			const b = coords[index + 1] ?? a;
			if (a) at = { lng: (a[0] + b[0]) / 2, lat: (a[1] + b[1]) / 2 };
		}
		if (!at) return;
		const point = map.project([at.lng, at.lat]);
		const rect = map.getContainer().getBoundingClientRect();
		openContextMenu(rect.left + point.x, rect.top + point.y, at);
	}

	$effect(() => {
		if (!map) return;
		const canvas = map.getCanvas();
		canvas.style.cursor = zoneClickable || hover?.kind === 'street' ? 'pointer' : '';
		return () => {
			canvas.style.cursor = '';
		};
	});

	function readStreet(p: Record<string, unknown>): PublicSpaceStreetProps {
		const n = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);
		const z = n(p.z);
		const ex = n(p.ex);
		const e = n(p.e);
		const u = n(p.u);
		return {
			g: n(p.g),
			n: typeof p.n === 'string' && p.n ? p.n : undefined,
			w: n(p.w),
			c: n(p.c),
			l: n(p.l),
			r: n(p.r),
			b: n(p.b),
			z: (z === 1 || z === 2 || z === 3 ? z : 0) as PublicSpaceStreetProps['z'],
			len: n(p.len),
			ex:
				ex === PUBLIC_SPACE_EXCLUDED.private || ex === PUBLIC_SPACE_EXCLUDED.tunnel
					? ex
					: undefined,
			cy: n(p.cy) === 1 ? 1 : undefined,
			e: e === 1 || e === 2 ? e : undefined,
			u: u === 1 || u === 2 ? u : undefined,
		};
	}

	function zoneName(name: unknown): string {
		return typeof name === 'string' ? name.replace(/ Arrondissement$/, '') : '';
	}

	function box(point: maplibregl.Point): [maplibregl.PointLike, maplibregl.PointLike] {
		return [
			[point.x - HOVER_RADIUS, point.y - HOVER_RADIUS],
			[point.x + HOVER_RADIUS, point.y + HOVER_RADIUS],
		];
	}

	function hoverAt(point: maplibregl.Point): Hover | null {
		if (!map) return null;
		const m = map;
		const { x, y } = point;
		if (choroplethOn && lowZoom && m.getLayer(CHOROPLETH_LAYER)) {
			const zone = m.queryRenderedFeatures(point, { layers: [CHOROPLETH_LAYER] })[0];
			if (!zone) return null;
			const insee = String(zone.properties?.insee ?? '');
			const pct = carShareByInsee?.[Number(insee)];
			return {
				kind: 'zone',
				insee,
				name: zoneName(zone.properties?.nom),
				pct: typeof pct === 'number' ? pct : null,
				x,
				y,
			};
		}
		if (!mapData) return null;
		const layers = STREET_LAYERS.filter(
			(id) => m.getLayer(id) && m.getLayoutProperty(id, 'visibility') !== 'none',
		);
		if (layers.length > 0) {
			const street = m.queryRenderedFeatures(box(point), { layers })[0];
			if (street?.properties) {
				return { kind: 'street', props: readStreet(street.properties), x, y };
			}
		}
		if (m.getLayer('ps-tram-lines') && shown('bus') && !chausseeOnly) {
			const tram = m.queryRenderedFeatures(box(point), { layers: ['ps-tram-lines'] })[0];
			if (tram) return { kind: 'tram', x, y };
		}
		if (m.getLayer('ps-offstreet-fill') && shown('parkingHorsVoirie')) {
			const parking = m.queryRenderedFeatures(point, { layers: ['ps-offstreet-fill'] })[0];
			if (parking) {
				const p = parking.properties ?? {};
				return {
					kind: 'offStreet',
					name: typeof p.n === 'string' && p.n ? p.n : null,
					access: Number(p.a) || 0,
					m2: Number(p.m2) || 0,
					capacity: Number(p.cap) || 0,
					x,
					y,
				};
			}
		}
		if (!m.getLayer('ps-sejour-fill') || !shown('sejour')) return null;
		const sejour = m.queryRenderedFeatures(point, { layers: ['ps-sejour-fill'] })[0];
		if (sejour) {
			const name = sejour.properties?.n;
			return {
				kind: 'sejour',
				name: typeof name === 'string' && name ? name : PUBLIC_SPACE_LABELS.sejour,
				x,
				y,
			};
		}
		return null;
	}

	let hoverFrame = 0;
	let hoverPoint: maplibregl.Point | null = null;

	function cancelHover() {
		if (hoverFrame) cancelAnimationFrame(hoverFrame);
		hoverFrame = 0;
		hoverPoint = null;
		hover = null;
	}

	function scheduleHover(point: maplibregl.Point) {
		hoverPoint = point;
		if (hoverFrame) return;
		hoverFrame = requestAnimationFrame(() => {
			hoverFrame = 0;
			const p = hoverPoint;
			hoverPoint = null;
			hover = p && !contextMenuVisible && !map?.isMoving() ? hoverAt(p) : null;
		});
	}

	$effect(() => {
		if (!map) return;
		const m = map;
		m.on('movestart', cancelHover);
		return () => {
			m.off('movestart', cancelHover);
			cancelHover();
		};
	});

	const tooltipLeft = $derived(
		hover ? Math.max(4, Math.min(hover.x + 12, mapWidth - TOOLTIP_WIDTH - 4)) : 0,
	);
	const tooltipTop = $derived.by(() => {
		if (!hover) return 0;
		const below = hover.y + 12;
		if (below + tooltipHeight <= mapHeight - 4) return below;
		return Math.max(4, hover.y - 12 - tooltipHeight);
	});

	let contextMenuVisible = $state(false);
	let contextMenuX = $state(0);
	let contextMenuY = $state(0);
	let contextMenuZoom = $state(INITIAL_ZOOM);
	let contextMenuLngLat: { lng: number; lat: number } | null = $state(null);
	let contextMenuPhotoLocation: { lng: number; lat: number } | null = $state(null);
	let defaultNavProvider = $state('osm');

	$effect(() => {
		defaultNavProvider = loadDefaultProvider();
	});

	function openContextMenu(x: number, y: number, lngLat: { lng: number; lat: number }) {
		cancelHover();
		contextMenuVisible = true;
		contextMenuX = x;
		contextMenuY = y;
		contextMenuZoom = map?.getZoom() ?? INITIAL_ZOOM;
		contextMenuLngLat = { lng: lngLat.lng, lat: lngLat.lat };
		contextMenuPhotoLocation = null;
	}

	function closeContextMenu() {
		contextMenuVisible = false;
		contextMenuLngLat = null;
		contextMenuPhotoLocation = null;
	}

	function handleContextMenu(e: maplibregl.MapMouseEvent) {
		e.preventDefault();
		openContextMenu(e.originalEvent.clientX, e.originalEvent.clientY, e.lngLat);
	}

	let touchTimeout: ReturnType<typeof setTimeout> | null = null;
	let touchStartPoint: { x: number; y: number } | null = null;

	function cancelLongPress() {
		if (touchTimeout) clearTimeout(touchTimeout);
		touchTimeout = null;
		touchStartPoint = null;
	}

	function handleTouchStart(e: maplibregl.MapTouchEvent) {
		cancelLongPress();
		if (e.points.length !== 1) return;
		const touch = e.originalEvent.touches[0];
		if (!touch) return;
		const { clientX, clientY } = touch;
		const lngLat = e.lngLat;
		touchStartPoint = { x: e.point.x, y: e.point.y };
		touchTimeout = setTimeout(() => {
			touchTimeout = null;
			touchStartPoint = null;
			openContextMenu(clientX, clientY, lngLat);
		}, LONG_PRESS_MS);
	}

	function handleTouchMove(e: maplibregl.MapTouchEvent) {
		if (!touchStartPoint) return;
		if (e.points.length !== 1) {
			cancelLongPress();
			return;
		}
		const dx = e.point.x - touchStartPoint.x;
		const dy = e.point.y - touchStartPoint.y;
		if (Math.hypot(dx, dy) > LONG_PRESS_TOLERANCE) cancelLongPress();
	}

	$effect(() => cancelLongPress);

	function handleMouseMove(e: maplibregl.MapMouseEvent) {
		scheduleHover(e.point);
	}

	function handleClick(e: maplibregl.MapMouseEvent) {
		if (hoverFrame) cancelAnimationFrame(hoverFrame);
		hoverFrame = 0;
		const hit = contextMenuVisible ? null : hoverAt(e.point);
		if (hit?.kind === 'zone' && hit.insee && onSelectZone) {
			hover = null;
			zoneClickAt = e.lngLat;
			onSelectZone(hit.insee);
			return;
		}
		if (hit?.kind === 'street') {
			hover = null;
			selectedClickAt = { lng: e.lngLat.lng, lat: e.lngLat.lat };
			params.street = hit.props.g;
			return;
		}
		if (params.street && !contextMenuVisible) closeSelectedStreet();
		hover = hit;
	}

	let legendOpenOverride: boolean | null = $state(null);
	const legendOpen = $derived(legendOpenOverride ?? isDesktop.current);
	const pctFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
</script>

<div
	class="relative h-full min-h-0 overflow-hidden {params.fullscreen ? '' : 'rounded-lg shadow'}"
	role="region"
	aria-label="Carte du partage de la rue"
	bind:clientWidth={mapWidth}
	bind:clientHeight={mapHeight}
>
	<MapLibre
		bind:map
		bind:pitch
		class="h-full w-full"
		style={mapStyleState.getMapStyleUrl()}
		center={INITIAL_CENTER}
		zoom={INITIAL_ZOOM}
		minZoom={10}
		maxZoom={20}
		attributionControl={false}
		onclick={handleClick}
		onmousemove={handleMouseMove}
		onmouseout={cancelHover}
		oncontextmenu={handleContextMenu}
		ontouchstart={handleTouchStart}
		ontouchmove={handleTouchMove}
		ontouchend={cancelLongPress}
		ontouchcancel={cancelLongPress}
	>
		<AttributionControl compact={true} position="bottom-right" />
		<NavigationControl position="top-right" showCompass={true} visualizePitch={true} />
		<CustomControl position="top-right">
			<button
				type="button"
				onclick={() => (params.fullscreen = !params.fullscreen)}
				class="pl-1!"
				aria-label={params.fullscreen ? 'Quitter le plein écran' : 'Carte en plein écran'}
				title={params.fullscreen ? 'Quitter le plein écran (Échap)' : 'Carte en plein écran'}
			>
				{#if params.fullscreen}
					<Minimize2 size={18} />
				{:else}
					<Maximize2 size={18} />
				{/if}
			</button>
		</CustomControl>
		{#if params.fullscreen && isMd.current}
			<CustomControl position="top-right">
				<button
					type="button"
					onclick={() => (params.panel = !params.panel)}
					class="pl-1!"
					aria-label={params.panel ? 'Masquer les filtres' : 'Afficher les filtres'}
					title={params.panel ? 'Masquer les filtres' : 'Afficher les filtres'}
				>
					{#if params.panel}
						<PanelRightClose size={18} />
					{:else}
						<PanelRightOpen size={18} />
					{/if}
				</button>
			</CustomControl>
		{/if}
		<MapStyleToggle
			currentStyle={mapStyleState.mapStyle}
			onSelect={mapStyleState.setMapStyle}
			position="top-right"
		/>

		<GeoJSONSource id="ps-sejour" data={sejourData} maxzoom={16}>
			<FillLayer
				id="ps-sejour-fill"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(['all'])}
				layout={{ visibility: visibility('sejour') }}
				paint={{ 'fill-color': PUBLIC_SPACE_COLORS.sejour, 'fill-opacity': layerOpacity }}
			/>
		</GeoJSONSource>

		<GeoJSONSource
			id="ps-offstreet"
			data={offStreetData}
			maxzoom={16}
			attribution="Vélo, tram et parkings hors voirie&nbsp;: © OpenStreetMap"
		>
			<FillLayer
				id="ps-offstreet-fill"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(['all'])}
				layout={{ visibility: visibility('parkingHorsVoirie') }}
				paint={{
					'fill-color': PUBLIC_SPACE_COLORS.parkingHorsVoirie,
					'fill-opacity': layerOpacity,
				}}
			/>
		</GeoJSONSource>

		<GeoJSONSource id="ps-streets" data={streetsData} maxzoom={16}>
			<LineLayer
				id="ps-sidewalk-left"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(sidewalkLeftFilter)}
				layout={{ 'line-cap': 'butt', 'line-join': 'round', visibility: visibility('pieton') }}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.pieton,
					'line-width': sidewalkLeftWidth,
					'line-offset': sidewalkLeftOffset,
					'line-opacity': streetOpacity,
				}}
			/>
			<LineLayer
				id="ps-sidewalk-right"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(sidewalkRightFilter)}
				layout={{ 'line-cap': 'butt', 'line-join': 'round', visibility: visibility('pieton') }}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.pieton,
					'line-width': sidewalkRightWidth,
					'line-offset': sidewalkRightOffset,
					'line-opacity': streetOpacity,
				}}
			/>
			<LineLayer
				id="ps-shared-pieton"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(sharedPietonFilter)}
				layout={{ 'line-cap': 'butt', 'line-join': 'round', visibility: visibility('pieton') }}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.pieton,
					'line-width': sharedWidth,
					'line-opacity': streetOpacity,
				}}
			/>
			<LineLayer
				id="ps-shared-rencontre"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(sharedRencontreFilter)}
				layout={{
					'line-cap': 'butt',
					'line-join': 'round',
					visibility: visibility('rencontre'),
				}}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.rencontre,
					'line-width': sharedWidth,
					'line-opacity': streetOpacity,
				}}
			/>
			<LineLayer
				id="ps-parking-left"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(parkingFilter)}
				layout={{
					'line-cap': 'butt',
					'line-join': 'round',
					visibility: visibility('stationnement'),
				}}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.stationnement,
					'line-width': parkingWidth,
					'line-offset': parkingLeftOffset,
					'line-opacity': streetOpacity,
				}}
			/>
			<LineLayer
				id="ps-parking-right"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(parkingFilter)}
				layout={{
					'line-cap': 'butt',
					'line-join': 'round',
					visibility: visibility('stationnement'),
				}}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.stationnement,
					'line-width': parkingWidth,
					'line-offset': parkingRightOffset,
					'line-opacity': streetOpacity,
				}}
			/>
			<LineLayer
				id="ps-driving"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(drivingFilter)}
				layout={{ 'line-cap': 'round', 'line-join': 'round', visibility: visibility('circulee') }}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.circulee,
					'line-width': drivingWidth,
					'line-opacity': streetOpacity,
				}}
			/>
			<LineLayer
				id="ps-zone30-bike"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(zone30Filter)}
				layout={{
					'line-cap': 'butt',
					'line-join': 'round',
					visibility: params.shareZone30 && shown('veloPartage') ? 'visible' : 'none',
				}}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.veloPartage,
					'line-width': zone30BikeWidth,
					'line-opacity': streetOpacity,
				}}
			/>
			<LineLayer
				id="ps-bus"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(busFilter)}
				layout={{ 'line-cap': 'butt', 'line-join': 'round', visibility: visibility('bus') }}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.bus,
					'line-width': busWidth,
					'line-offset': busOffset,
					'line-opacity': streetOpacity,
				}}
			/>
			<LineLayer
				id="ps-estimated"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(estimatedFilter)}
				layout={{ 'line-cap': 'butt', 'line-join': 'round' }}
				paint={{
					'line-color': '#374151',
					'line-width': 1,
					'line-dasharray': [3, 3],
					'line-opacity': layerOpacity,
				}}
			/>
			<LineLayer
				id="ps-fast"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(fastFilter)}
				layout={{ 'line-cap': 'butt', 'line-join': 'round', visibility: visibility('inconnu') }}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.inconnu,
					'line-width': 3,
					'line-opacity': layerOpacity,
				}}
			/>
			<LineLayer
				id="ps-unknown"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(unknownFilter)}
				layout={{ 'line-cap': 'butt', 'line-join': 'round', visibility: visibility('inconnu') }}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.inconnu,
					'line-width': 1.5,
					'line-dasharray': [2, 2],
					'line-opacity': layerOpacity,
				}}
			/>
			<LineLayer
				id="ps-excluded"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(excludedFilter)}
				layout={{ 'line-cap': 'round', 'line-join': 'round', visibility: visibility('inconnu') }}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.inconnu,
					'line-width': 1,
					'line-dasharray': [0.5, 2.5],
					'line-opacity': layerOpacity,
				}}
			/>
		</GeoJSONSource>

		<GeoJSONSource id="ps-tram" data={tramData} maxzoom={16}>
			<LineLayer
				id="ps-tram-lines"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(['all'])}
				layout={{
					'line-cap': 'butt',
					'line-join': 'round',
					visibility: shown('bus') && !chausseeOnly ? 'visible' : 'none',
				}}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.bus,
					'line-width': tramWidth,
					'line-opacity': layerOpacity,
				}}
			/>
		</GeoJSONSource>

		<GeoJSONSource id="ps-cycle" data={cycleData} maxzoom={16}>
			<LineLayer
				id="ps-cycle-lines"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(cycleFilter, ['!', uncountedCycleFilter])}
				layout={{ 'line-cap': 'round', 'line-join': 'round', visibility: visibility('velo') }}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.velo,
					'line-width': cycleWidth,
					'line-offset': cycleOffset,
					'line-opacity': layerOpacity,
				}}
			/>
			<LineLayer
				id="ps-cycle-uncounted"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				filter={clipped(cycleFilter, uncountedCycleFilter)}
				layout={{
					'line-join': 'round',
					visibility: chausseeOnly ? 'none' : visibility('velo'),
				}}
				paint={{
					'line-color': PUBLIC_SPACE_COLORS.velo,
					'line-width': cycleWidth,
					'line-offset': cycleOffset,
					'line-opacity': uncountedCycleOpacity,
					'line-dasharray': [2, 1.5],
				}}
			/>
		</GeoJSONSource>

		{#if boundariesQuery.data}
			<PublicSpaceMapZones
				boundaries={boundariesQuery.data}
				{zoneInsees}
				{carShareByInsee}
				{domain}
				{clipInsees}
				{hoverInsee}
				beforeId={labelLayerId}
			/>
		{/if}

		<GeoJSONSource id="ps-selected" data={selectedData} maxzoom={16}>
			<LineLayer
				id="ps-selected-casing"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				layout={{ 'line-cap': 'butt', 'line-join': 'round' }}
				paint={{
					'line-color': '#111827',
					'line-width': 5,
					'line-gap-width': selectedGap,
					'line-offset': selectedOffset,
				}}
			/>
			<LineLayer
				id="ps-selected-line"
				beforeId={labelLayerId}
				minzoom={ribbonMinZoom}
				layout={{ 'line-cap': 'butt', 'line-join': 'round' }}
				paint={{
					'line-color': '#ffffff',
					'line-width': 2.5,
					'line-gap-width': selectedGap,
					'line-offset': selectedOffset,
				}}
			/>
		</GeoJSONSource>

		<VectorTileSource
			id="osm-vector"
			url="https://tiles.openfreemap.org/planet"
			attribution={ATTRIBUTION_OSM_OMT}
		/>
		<Buildings3DLayer isLayerVisible={is3DLayerVisible} />
		<TreesLayer isLayerVisible={is3DLayerVisible} {map} />

		{#if contextMenuPhotoLocation}
			<GeocoderMarker pulse={false} lnglat={contextMenuPhotoLocation} />
		{/if}
	</MapLibre>

	{#if loadingFirst || loadFailed}
		<div class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
			{#if loadFailed}
				<div
					class="pointer-events-auto flex max-w-xs flex-col items-center gap-2 rounded-lg bg-white/95 px-4 py-3 text-center text-sm text-gray-700 shadow-md ring-1 ring-black/5"
					role="alert"
				>
					Impossible de charger les données de voirie.
					<button
						type="button"
						onclick={retry}
						class="inline-flex items-center gap-1.5 rounded-full bg-brand-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-navy/90"
					>
						<RotateCw class="h-3.5 w-3.5" aria-hidden="true" />
						Réessayer
					</button>
				</div>
			{:else}
				<p
					class="inline-flex items-center gap-2 rounded-full bg-white/90 px-3 py-1.5 text-xs text-gray-600 shadow-sm ring-1 ring-black/5"
					role="status"
				>
					<LoaderCircle class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
					Chargement des rues…
				</p>
			{/if}
		</div>
	{/if}

	{#if loadingRest || restFailed}
		<div
			class="pointer-events-none absolute inset-x-0 z-10 flex justify-center px-4 {params.fullscreen &&
			!isMd.current
				? 'bottom-16'
				: 'bottom-9'}"
		>
			{#if restFailed}
				<p
					class="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-white/95 py-1 pr-1 pl-3 text-[11px] text-gray-600 shadow-sm ring-1 ring-black/5"
					role="alert"
				>
					Reste de la Métropole non chargé
					<button
						type="button"
						onclick={retry}
						class="rounded-full px-2 py-0.5 font-semibold text-brand-navy hover:bg-gray-100"
					>
						Réessayer
					</button>
				</p>
			{:else}
				<p
					class="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-[11px] text-gray-500 shadow-sm ring-1 ring-black/5"
					role="status"
				>
					<LoaderCircle class="h-3 w-3 animate-spin" aria-hidden="true" />
					Chargement du reste de la Métropole…
				</p>
			{/if}
		</div>
	{/if}

	{#if !params.fullscreen}
		<div
			class="pointer-events-none absolute top-2.5 left-2.5 flex max-w-[calc(100%-4.5rem)] flex-col gap-2"
		>
			<div class="pointer-events-auto w-60 max-w-full rounded-lg bg-white/95 px-3 py-2 shadow">
				<div class="flex items-center justify-between gap-2">
					<h2 class="text-[11px] font-bold tracking-wider text-brand-navy uppercase">
						Partage de la rue
					</h2>
					<button
						type="button"
						onclick={() => (legendOpenOverride = !legendOpen)}
						aria-expanded={legendOpen}
						aria-label={legendOpen ? 'Masquer la légende' : 'Afficher la légende'}
						class="rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-brand-navy"
					>
						<ChevronDown class="h-4 w-4 transition-transform {legendOpen ? 'rotate-180' : ''}" />
					</button>
				</div>

				{#if legendOpen}
					<div class="mt-1.5">
						<PublicSpaceFilters {params} bind:opacity {clipLabel} />
					</div>
				{/if}
			</div>
		</div>
	{/if}

	{#if choroplethOn && lowZoom}
		<div
			class="pointer-events-none absolute left-2.5 z-10 w-44 rounded-lg bg-white/95 px-2.5 py-2 text-[11px] text-gray-700 shadow {params.fullscreen
				? isMd.current
					? 'top-2.5'
					: 'bottom-16'
				: 'bottom-2.5'}"
		>
			<div class="font-semibold text-gray-900">Part de la voiture</div>
			<div
				class="mt-1 h-2.5 rounded-sm"
				style:background="linear-gradient(to right, {CHOROPLETH_RAMP.join(', ')})"
				aria-hidden="true"
			></div>
			<div class="mt-0.5 flex justify-between text-[10px] text-gray-500 tabular-nums">
				<span>{domain.belowMin ? '≤ ' : ''}{domain.min}&nbsp;%</span>
				<span>{domain.aboveMax ? '≥ ' : ''}{domain.max}&nbsp;%</span>
			</div>
			<div class="mt-1 flex items-center gap-1.5 text-[10px] text-gray-500">
				<span
					class="inline-block h-2.5 w-3 rounded-sm"
					style:background-color={CHOROPLETH_NULL_COLOR}
					aria-hidden="true"
				></span>
				Non mesuré
			</div>
			<div class="mt-1 text-[10px] leading-snug text-gray-400">
				{onSelectZone
					? `${isCoarse.current ? 'Touchez' : 'Cliquez sur'} une commune pour voir ses rues`
					: 'Zoomez pour voir les rues'}
			</div>
		</div>
	{/if}

	{#if params.fullscreen && !isMd.current}
		<button
			type="button"
			onclick={() => onOpenFilters?.()}
			class="absolute bottom-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-sm font-semibold text-brand-navy shadow-md hover:bg-gray-50"
		>
			<SlidersHorizontal class="h-4 w-4" />
			Filtres
		</button>
	{/if}

	{#if hover && !(hover.kind === 'street' && hover.props.g === params.street)}
		<div
			class="pointer-events-none absolute z-20 rounded-md bg-white/95 px-2.5 py-2 text-xs text-gray-700 shadow-md ring-1 ring-black/5"
			style="left: {tooltipLeft}px; top: {tooltipTop}px; width: {TOOLTIP_WIDTH}px"
			bind:clientHeight={tooltipHeight}
		>
			{#if hover.kind === 'zone'}
				<div class="font-semibold text-gray-900">{hover.name}</div>
				<div class="text-[11px] text-gray-600 tabular-nums">
					{#if hover.pct === null}
						Part de la voiture non mesurée
					{:else}
						Voiture&nbsp;: <strong class="text-gray-900"
							>{pctFormatter.format(hover.pct)}&nbsp;%</strong
						> de l'espace de la rue
					{/if}
				</div>
				{#if onSelectZone}
					<div class="mt-1.5 border-t border-gray-100 pt-1 text-[10px] text-gray-400">
						Clic&nbsp;: zoomer sur ce territoire
					</div>
				{/if}
			{:else if hover.kind === 'sejour'}
				<div class="font-semibold text-gray-900">{hover.name}</div>
			{:else if hover.kind === 'tram'}
				<div class="font-semibold text-gray-900">Voie de tram</div>
				<div class="mt-0.5 text-[11px] leading-snug text-gray-600 tabular-nums">
					Largeur estimée&nbsp;: {fmt(TRAM_TRACK_WIDTH)}&nbsp;m par voie
				</div>
				<div class="text-[10px] text-gray-400">Source&nbsp;: OpenStreetMap</div>
			{:else if hover.kind === 'offStreet'}
				<div class="font-semibold text-gray-900">
					{hover.name ?? PUBLIC_SPACE_LABELS.parkingHorsVoirie}
				</div>
				<div class="text-[11px] text-gray-500">
					{hover.name ? 'Parking hors voirie · ' : ''}{ACCESS_LABELS[hover.access] ??
						ACCESS_LABELS[0]}
				</div>
				<div class="mt-1 text-[11px] leading-snug text-gray-600 tabular-nums">
					{areaFormatter.format(hover.m2)}&nbsp;m²{hover.capacity > 0
						? ` · ${areaFormatter.format(hover.capacity)} places`
						: ''}
				</div>
				<div class="text-[10px] text-gray-400">Source&nbsp;: OpenStreetMap</div>
			{:else}
				<PublicSpaceMapStreetCard
					street={hover.props}
					shareZone30={params.shareZone30}
					{chausseeOnly}
					width={TOOLTIP_WIDTH - TOOLTIP_PADDING}
				/>
			{/if}
			{#if hover.kind !== 'zone'}
				<div class="mt-1.5 border-t border-gray-100 pt-1 text-[10px] text-gray-400">
					{#if hover.kind === 'street'}Clic&nbsp;: détail ·{/if}
					{isCoarse.current ? 'Appui long' : 'Clic droit'}&nbsp;: photo de la rue
				</div>
			{/if}
		</div>
	{/if}

	{#if selectedStreet}
		<div
			class="absolute inset-x-2 bottom-2 z-20 max-h-[calc(100%-1rem)] overflow-y-auto rounded-lg md:inset-x-auto md:right-3 md:bottom-10 md:max-h-[calc(100%-3.5rem)] md:w-80"
		>
			<PublicSpaceStreetDetail
				street={selectedStreet}
				shareZone30={params.shareZone30}
				{chausseeOnly}
				communeName={selectedCommune}
				onClose={closeSelectedStreet}
				onOpenMenu={openMenuForSelected}
			/>
		</div>
	{/if}

	<MapContextMenu
		visible={contextMenuVisible}
		x={contextMenuX}
		y={contextMenuY}
		lngLat={contextMenuLngLat}
		zoom={contextMenuZoom}
		{defaultNavProvider}
		onClose={closeContextMenu}
		onPhotoFound={(loc) => (contextMenuPhotoLocation = loc)}
	/>
</div>
