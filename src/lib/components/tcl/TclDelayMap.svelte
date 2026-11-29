<script lang="ts">
	import 'svelte-maplibre-gl/vite';
	import {
		MapLibre,
		GeoJSONSource,
		FillLayer,
		LineLayer,
		CircleLayer,
		SymbolLayer,
		FullScreenControl,
		NavigationControl,
		Popup,
	} from 'svelte-maplibre-gl';
	import * as maplibregl from 'maplibre-gl';
	import { MediaQuery } from 'svelte/reactivity';
	import { untrack } from 'svelte';
	import MapLabels from '$lib/components/map/labels/MapLabels.svelte';
	import { STYLE_LABEL_SUPPORT } from '$lib/components/map/labels/labelLayers';
	import MapStyleToggle from '$lib/components/map/MapStyleToggle.svelte';
	import { createMapStyleState } from '$lib/utils/mapStyleToggle.svelte';
	import TclRidgeLayer, { type RidgeHit } from './TclRidgeLayer.svelte';

	type Cell = [latIndex: number, lonIndex: number, journeys: number, lost: number, spent: number];

	type Routes = {
		type: 'FeatureCollection';
		features: {
			type: 'Feature';
			properties: { line: string; direction: string; name: string };
			geometry:
				| { type: 'MultiLineString'; coordinates: [number, number][][] }
				| { type: 'LineString'; coordinates: [number, number][] };
		}[];
	};

	type Ridge = {
		key: string;
		line: string;
		headsign: string;
		points: number[];
		stops: { name: string; bin: number }[];
		values: {
			passes: number[];
			lost: (number | null)[];
			spent: (number | null)[];
		} | null;
	};

	interface Props {
		cells: Cell[];
		cellSize: { lat: number; lon: number };
		bins: { min: number; color: string; label: string }[];
		neutralColor: string;
		metric?: 'lost' | 'spent';
		routes: Routes;
		fitKey: string;
		stops?: { id: number; name: string; lat: number; lon: number }[];
		fromStop?: number | null;
		toStop?: number | null;
		focus?: {
			route: [number, number][][];
			segment: [number, number][] | null;
			stops: { name: string; lat: number; lon: number }[];
		} | null;
		relief?: boolean;
		ridges?: Ridge[];
		groundColor?: string;
		fullscreenContainer?: HTMLElement | null;
		onStopClick?: (id: number) => void;
		onStopHover?: (id: number | null) => void;
	}

	let {
		cells,
		cellSize,
		bins,
		neutralColor,
		metric = 'lost',
		routes,
		fitKey,
		stops = [],
		fromStop = null,
		toStop = null,
		focus = null,
		relief = false,
		ridges = [],
		groundColor = '#7cc5a1',
		fullscreenContainer = null,
		onStopClick,
		onStopHover,
	}: Props = $props();

	const FOCUS = '#2563eb';
	const RELIEF_CAMERA = { pitch: 55, bearing: -17 };
	const FLAT_CAMERA = { pitch: 0, bearing: 0 };
	const REFIT_DELAY_MS = 150;

	const mapStyleState = createMapStyleState('positron');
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
	const wide = new MediaQuery('(min-width: 64rem)');
	let fullscreen = $state(false);
	let moved = false;

	const LOCALE = {
		'CooperativeGesturesHandler.WindowsHelpText': 'Ctrl + molette pour zoomer sur la carte',
		'CooperativeGesturesHandler.MacHelpText': '⌘ + molette pour zoomer sur la carte',
		'CooperativeGesturesHandler.MobileHelpText': 'Deux doigts pour déplacer la carte',
		'FullscreenControl.Enter': 'Afficher la carte en plein écran',
		'FullscreenControl.Exit': 'Quitter le plein écran',
		'NavigationControl.ZoomIn': 'Zoomer',
		'NavigationControl.ZoomOut': 'Dézoomer',
		'NavigationControl.ResetBearing': 'Remettre le nord en haut',
	};

	let hoveredStop = $state.raw<{ lngLat: maplibregl.LngLat; name: string } | null>(null);

	const stopFeatures = $derived({
		type: 'FeatureCollection' as const,
		features: stops.map((stop) => ({
			type: 'Feature' as const,
			properties: {
				id: stop.id,
				name: stop.name,
				role: stop.id === fromStop ? 'from' : stop.id === toStop ? 'to' : '',
			},
			geometry: { type: 'Point' as const, coordinates: [stop.lon, stop.lat] },
		})),
	});

	let hoveredStopId: number | null = null;

	function hoverStop(id: number | null) {
		if (id !== hoveredStopId) {
			hoveredStopId = id;
			onStopHover?.(id);
		}
	}

	function onStopMove(event: maplibregl.MapLayerMouseEvent) {
		const feature = event.features?.[0];
		hoveredStop = feature ? { lngLat: event.lngLat, name: String(feature.properties.name) } : null;
		hoverStop(feature ? Number(feature.properties.id) : null);
	}

	function onStopLeave() {
		hoveredStop = null;
		hoverStop(null);
	}

	const focusFeatures = $derived({
		type: 'FeatureCollection' as const,
		features: focus
			? [
					{
						type: 'Feature' as const,
						properties: { kind: 'route', name: '' },
						geometry: { type: 'MultiLineString' as const, coordinates: focus.route },
					},
					...(focus.segment
						? [
								{
									type: 'Feature' as const,
									properties: { kind: 'segment', name: '' },
									geometry: { type: 'LineString' as const, coordinates: focus.segment },
								},
							]
						: []),
					...focus.stops.map((stop) => ({
						type: 'Feature' as const,
						properties: { kind: 'stop', name: stop.name },
						geometry: { type: 'Point' as const, coordinates: [stop.lon, stop.lat] },
					})),
				]
			: [],
	});

	function onStopSelect(event: maplibregl.MapLayerMouseEvent) {
		const id = Number(event.features?.[0]?.properties.id);
		if (Number.isFinite(id)) {
			onStopClick?.(id);
		}
	}

	let map = $state.raw<maplibregl.Map | undefined>();

	let hovered = $state.raw<{
		lngLat: maplibregl.LngLat;
		lost: number;
		spent: number;
		journeys: number;
	} | null>(null);

	const geojson = $derived({
		type: 'FeatureCollection' as const,
		features: cells.map(([latIndex, lonIndex, journeys, lost, spent]) => {
			const south = latIndex * cellSize.lat;
			const west = lonIndex * cellSize.lon;
			return {
				type: 'Feature' as const,
				properties: { lost, spent, journeys },
				geometry: {
					type: 'Polygon' as const,
					coordinates: [
						[
							[west, south],
							[west + cellSize.lon, south],
							[west + cellSize.lon, south + cellSize.lat],
							[west, south + cellSize.lat],
							[west, south],
						],
					],
				},
			};
		}),
	});

	const ridgeShapes = $derived(
		ridges.map((ridge) => {
			const positions: [number, number][] = [];
			let lon = 0;
			let lat = 0;
			for (let index = 0; index < ridge.points.length; index += 2) {
				lon += ridge.points[index];
				lat += ridge.points[index + 1];
				positions.push([lon / 1e5, lat / 1e5]);
			}
			return { ridge, positions };
		}),
	);

	const ridgeLines = $derived(
		ridgeShapes.flatMap(({ ridge, positions }) =>
			ridge.values ? [{ key: ridge.key, positions, values: ridge.values[metric] }] : [],
		),
	);

	const ridgeRamp = $derived([
		{ value: bins[0].min, color: groundColor },
		...bins.map((bin, index) => ({
			value: index < bins.length - 1 ? (bin.min + bins[index + 1].min) / 2 : bin.min,
			color: bin.color,
		})),
	]);

	const ridgeBase = $derived({
		type: 'FeatureCollection' as const,
		features: ridgeLines.flatMap((line) => {
			const runs: [number, number][][] = [];
			let run: [number, number][] = [];
			line.values.forEach((value, bin) => {
				if (value !== null) {
					run.push(line.positions[bin]);
				} else if (run.length > 0) {
					runs.push(run);
					run = [];
				}
			});
			runs.push(run);
			return runs
				.filter((positions) => positions.length > 1)
				.map((positions) => ({
					type: 'Feature' as const,
					properties: {},
					geometry: { type: 'LineString' as const, coordinates: positions },
				}));
		}),
	});

	let ridgeHit = $state.raw<RidgeHit | null>(null);

	const ridgeInfo = $derived.by(() => {
		const hit = ridgeHit;
		const shape = hit ? ridgeShapes.find((item) => item.ridge.key === hit.key) : undefined;
		const values = shape?.ridge.values;
		if (!hit || !shape || !values) {
			return null;
		}
		const { stops } = shape.ridge;
		const next = stops.findIndex((stop) => stop.bin > hit.bin);
		return {
			lngLat: hit.lngLat,
			position: shape.positions[hit.bin],
			line: shape.ridge.line,
			headsign: shape.ridge.headsign,
			from: next > 0 ? stops[next - 1].name : null,
			to: next > 0 ? stops[next].name : null,
			lost: values.lost[hit.bin],
			spent: values.spent[hit.bin],
			passes: values.passes[hit.bin],
		};
	});

	const ridgeMarker = $derived({
		type: 'FeatureCollection' as const,
		features: ridgeInfo
			? [
					{
						type: 'Feature' as const,
						properties: {},
						geometry: { type: 'Point' as const, coordinates: ridgeInfo.position },
					},
				]
			: [],
	});

	function seconds(value: number): string {
		return `${value.toLocaleString('fr-FR', { maximumFractionDigits: Math.abs(value) < 10 ? 1 : 0 })} s`;
	}

	const fillColor = $derived([
		'step',
		['get', metric],
		neutralColor,
		...bins.flatMap((bin) => [bin.min, bin.color]),
	] as unknown as maplibregl.ExpressionSpecification);

	function fitView(target: maplibregl.Map) {
		const bounds = new maplibregl.LngLatBounds();
		for (const feature of routes.features) {
			const parts =
				feature.geometry.type === 'MultiLineString'
					? feature.geometry.coordinates
					: [feature.geometry.coordinates];
			for (const part of parts) {
				for (const position of part) {
					bounds.extend(position);
				}
			}
		}
		if (routes.features.length === 0) {
			for (const [latIndex, lonIndex] of cells) {
				bounds.extend([lonIndex * cellSize.lon, latIndex * cellSize.lat]);
			}
		}
		if (!bounds.isEmpty()) {
			target.fitBounds(bounds, {
				padding: 32,
				maxZoom: 15,
				duration: 600,
				...(relief ? RELIEF_CAMERA : FLAT_CAMERA),
			});
		}
	}

	$effect(() => {
		const target = map;
		void fitKey;
		if (target) {
			moved = false;
			untrack(() => fitView(target));
		}
	});

	$effect(() => {
		const target = map;
		if (!target) {
			return;
		}
		let timer: ReturnType<typeof setTimeout> | undefined;
		const onMove = (event: { originalEvent?: unknown }) => {
			if (event.originalEvent) {
				moved = true;
			}
		};
		const onResize = () => {
			clearTimeout(timer);
			if (!moved) {
				timer = setTimeout(() => fitView(target), REFIT_DELAY_MS);
			}
		};
		target.on('movestart', onMove);
		target.on('resize', onResize);
		return () => {
			clearTimeout(timer);
			target.off('movestart', onMove);
			target.off('resize', onResize);
		};
	});

	let tilted = false;

	$effect(() => {
		const target = map;
		const wanted = relief;
		if (target && wanted !== tilted) {
			tilted = wanted;
			hovered = null;
			target.easeTo({ ...(wanted ? RELIEF_CAMERA : FLAT_CAMERA), duration: 800 });
		}
	});

	$effect(() => {
		const target = map;
		const segment = focus?.segment;
		if (!target || !segment) {
			return;
		}
		const timer = setTimeout(() => {
			const { clientWidth, clientHeight } = target.getContainer();
			const visible = segment.every((position) => {
				const point = target.project(position);
				return (
					point.x >= 24 &&
					point.x <= clientWidth - 24 &&
					point.y >= 24 &&
					point.y <= clientHeight - 24
				);
			});
			if (!visible) {
				const bounds = new maplibregl.LngLatBounds();
				for (const position of segment) {
					bounds.extend(position);
				}
				target.easeTo({ center: bounds.getCenter(), duration: 500 });
			}
		}, 220);
		return () => clearTimeout(timer);
	});

	function onmousemove(event: maplibregl.MapLayerMouseEvent) {
		const feature = event.features?.[0];
		if (!feature) {
			hovered = null;
			return;
		}
		hovered = {
			lngLat: event.lngLat,
			lost: Number(feature.properties.lost),
			spent: Number(feature.properties.spent),
			journeys: Number(feature.properties.journeys),
		};
	}
</script>

<MapLibre
	bind:map
	style={mapStyleState.getMapStyleUrl()}
	center={[4.8345, 45.7632]}
	zoom={13}
	minZoom={10}
	maxZoom={18}
	maxPitch={70}
	cooperativeGestures
	canvasContextAttributes={{ antialias: true }}
	locale={LOCALE}
	class="h-[60dvh] max-h-[620px] min-h-[360px] w-full rounded-lg"
>
	<FullScreenControl
		position="top-right"
		container={fullscreenContainer ?? undefined}
		onfullscreenstart={() => (fullscreen = true)}
		onfullscreenend={() => (fullscreen = false)}
	/>
	{#if relief}
		<NavigationControl position="top-right" visualizePitch />
	{/if}
	{#if wide.current || !fullscreen}
		<MapStyleToggle
			currentStyle={mapStyleState.mapStyle}
			onSelect={mapStyleState.setMapStyle}
			position="top-right"
			variant="thumbnail"
		/>
	{/if}
	<GeoJSONSource id="tcl-delay-cells" data={geojson}>
		<FillLayer
			id="tcl-delay-cells-fill"
			layout={{ visibility: relief ? 'none' : 'visible' }}
			paint={{ 'fill-color': fillColor, 'fill-opacity': 0.8 }}
			{onmousemove}
			onmouseleave={() => (hovered = null)}
		/>
		<LineLayer
			id="tcl-delay-cells-outline"
			layout={{ visibility: relief ? 'none' : 'visible' }}
			paint={{ 'line-color': '#ffffff', 'line-width': 1, 'line-opacity': 0.8 }}
		/>
	</GeoJSONSource>
	<MapLabels show={baseLabels} beforeId="tcl-delay-cells-fill" />
	<GeoJSONSource id="tcl-routes" data={routes}>
		<LineLayer
			id="tcl-routes-casing"
			layout={{ 'line-join': 'round', 'line-cap': 'round' }}
			paint={{ 'line-color': '#ffffff', 'line-width': 4, 'line-opacity': 0.9 }}
		/>
		<LineLayer
			id="tcl-routes-line"
			layout={{ 'line-join': 'round', 'line-cap': 'round' }}
			paint={{ 'line-color': relief ? '#94a3b8' : '#1e293b', 'line-width': 1.5 }}
		/>
		<SymbolLayer
			id="tcl-routes-label"
			layout={{
				'text-field': ['get', 'line'],
				'text-font': ['Noto Sans Bold'],
				'text-size': 12,
				'symbol-placement': 'line',
				'symbol-spacing': 280,
			}}
			paint={{ 'text-color': '#1e293b', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource
		id="tcl-ridge-base"
		data={relief ? ridgeBase : { type: 'FeatureCollection', features: [] }}
	>
		<LineLayer
			id="tcl-ridge-base-line"
			layout={{ 'line-join': 'round', 'line-cap': 'round' }}
			paint={{ 'line-color': groundColor, 'line-width': 3, 'line-offset': 3 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-ridge-marker" data={ridgeMarker}>
		<CircleLayer
			id="tcl-ridge-marker-circle"
			paint={{
				'circle-radius': 5,
				'circle-color': '#ffffff',
				'circle-stroke-color': FOCUS,
				'circle-stroke-width': 3,
			}}
		/>
	</GeoJSONSource>
	{#if relief && map}
		<TclRidgeLayer
			{map}
			lines={ridgeLines}
			ramp={ridgeRamp}
			peak={bins[bins.length - 1].min}
			beforeId="tcl-ridge-marker-circle"
			onHover={(hit) => (ridgeHit = hit)}
		/>
	{/if}
	<GeoJSONSource id="tcl-stops" data={stopFeatures}>
		<CircleLayer
			id="tcl-stops-circle"
			paint={{
				'circle-radius': [
					'interpolate',
					['linear'],
					['zoom'],
					11,
					['match', ['get', 'role'], '', 2, 6],
					15,
					['match', ['get', 'role'], '', 5, 9],
				],
				'circle-color': ['match', ['get', 'role'], 'from', '#1e3a8a', 'to', '#f54900', '#ffffff'],
				'circle-stroke-color': '#1e293b',
				'circle-stroke-width': ['match', ['get', 'role'], '', 1.5, 2.5],
			}}
			onmousemove={onStopMove}
			onmouseleave={onStopLeave}
			onclick={onStopSelect}
		/>
		<SymbolLayer
			id="tcl-stops-label"
			filter={['!=', ['get', 'role'], '']}
			layout={{
				'text-field': ['get', 'name'],
				'text-font': ['Noto Sans Bold'],
				'text-size': 13,
				'text-offset': [0, 1.3],
				'text-anchor': 'top',
			}}
			paint={{ 'text-color': '#1e293b', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
		/>
	</GeoJSONSource>
	<GeoJSONSource id="tcl-focus" data={focusFeatures}>
		<LineLayer
			id="tcl-focus-route"
			filter={['==', ['get', 'kind'], 'route']}
			layout={{ 'line-join': 'round', 'line-cap': 'round' }}
			paint={{ 'line-color': FOCUS, 'line-width': 6, 'line-opacity': 0.4 }}
		/>
		<LineLayer
			id="tcl-focus-casing"
			filter={['==', ['get', 'kind'], 'segment']}
			layout={{ 'line-join': 'round', 'line-cap': 'round' }}
			paint={{ 'line-color': '#ffffff', 'line-width': 11 }}
		/>
		<LineLayer
			id="tcl-focus-segment"
			filter={['==', ['get', 'kind'], 'segment']}
			layout={{ 'line-join': 'round', 'line-cap': 'round' }}
			paint={{ 'line-color': FOCUS, 'line-width': 6 }}
		/>
		<CircleLayer
			id="tcl-focus-stops"
			filter={['==', ['get', 'kind'], 'stop']}
			paint={{
				'circle-radius': 6,
				'circle-color': '#ffffff',
				'circle-stroke-color': FOCUS,
				'circle-stroke-width': 3,
			}}
		/>
		<SymbolLayer
			id="tcl-focus-label"
			filter={['==', ['get', 'kind'], 'stop']}
			layout={{
				'text-field': ['get', 'name'],
				'text-font': ['Noto Sans Bold'],
				'text-size': 13,
				'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
				'text-radial-offset': 1,
				'text-optional': true,
			}}
			paint={{ 'text-color': '#1e3a8a', 'text-halo-color': '#ffffff', 'text-halo-width': 2 }}
		/>
	</GeoJSONSource>
	{#if hoveredStop}
		<Popup lnglat={hoveredStop.lngLat} closeButton={false} closeOnClick={false} offset={10}>
			<div class="p-1 text-xs font-semibold">{hoveredStop.name}</div>
		</Popup>
	{:else if ridgeInfo}
		<Popup lnglat={ridgeInfo.lngLat} closeButton={false} closeOnClick={false} offset={14}>
			<div class="space-y-1 p-1 text-xs">
				<div class="font-semibold">
					{ridgeInfo.line} vers {ridgeInfo.headsign}
				</div>
				{#if ridgeInfo.from && ridgeInfo.to}
					<div class="text-gray-600">entre {ridgeInfo.from} et {ridgeInfo.to}</div>
				{/if}
				{#if ridgeInfo.spent !== null && ridgeInfo.lost !== null}
					<div class={metric === 'spent' ? 'font-semibold' : 'text-gray-600'}>
						{seconds(ridgeInfo.spent)} passées aux 100 m
					</div>
					<div class={metric === 'lost' ? 'font-semibold' : 'text-gray-600'}>
						{ridgeInfo.lost > 0
							? `${seconds(ridgeInfo.lost)} de retard pris aux 100 m`
							: `${seconds(-ridgeInfo.lost)} regagnées aux 100 m`}
					</div>
				{/if}
				<div class="text-gray-600">
					{ridgeInfo.passes.toLocaleString('fr-FR')} passages
				</div>
			</div>
		</Popup>
	{:else if hovered}
		<Popup lnglat={hovered.lngLat} closeButton={false} closeOnClick={false} offset={12}>
			<div class="space-y-1 p-1 text-xs">
				<div class="font-semibold">
					{metric === 'spent'
						? `${hovered.spent} s passées dans le carré`
						: hovered.lost > 0
							? `${hovered.lost} s de retard pris`
							: `${-hovered.lost} s regagnées`}
				</div>
				<div class="text-gray-600">
					{metric === 'spent'
						? hovered.lost > 0
							? `${hovered.lost} s de retard pris`
							: `${-hovered.lost} s regagnées`
						: `${hovered.spent} s passées dans le carré`}, en moyenne sur
					{hovered.journeys.toLocaleString('fr-FR')} passages
				</div>
			</div>
		</Popup>
	{/if}
</MapLibre>
