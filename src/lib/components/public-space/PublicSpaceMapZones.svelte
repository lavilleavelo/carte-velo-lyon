<script lang="ts" module>
	import type { Feature, FeatureCollection, MultiLineString, Position } from 'geojson';
	import type { PublicSpaceBoundaries } from '$lib/queries/publicSpaceQueries';

	export const CHOROPLETH_MAX_ZOOM = 12.5;
	export const CHOROPLETH_LAYER = 'ps-choropleth-fill';
	export const CHOROPLETH_NULL_COLOR = '#d4d4d4';
	export const CHOROPLETH_RAMP = ['#e2a94a', '#cc861a', '#a8620a', '#7a4205', '#482503'];

	export type ChoroplethDomain = {
		min: number;
		max: number;
		belowMin: boolean;
		aboveMax: boolean;
	};

	export function choroplethDomain(values: readonly number[]): ChoroplethDomain {
		if (values.length === 0) return { min: 0, max: 100, belowMin: false, aboveMax: false };
		const sorted = [...values].sort((a, b) => a - b);
		const at = (q: number) => sorted[Math.round(q * (sorted.length - 1))];
		const min = Math.floor(at(0.05) / 5) * 5;
		const max = Math.max(min + 5, Math.ceil(at(0.95) / 5) * 5);
		return {
			min,
			max,
			belowMin: sorted[0] < min,
			aboveMax: sorted[sorted.length - 1] > max,
		};
	}

	function hexToRgb(hex: string): [number, number, number] {
		const n = parseInt(hex.slice(1), 16);
		return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
	}

	export function choroplethColor(value: number | null, { min, max }: ChoroplethDomain): string {
		if (value === null) return CHOROPLETH_NULL_COLOR;
		const t = Math.min(1, Math.max(0, (value - min) / (max - min))) * (CHOROPLETH_RAMP.length - 1);
		const i = Math.min(CHOROPLETH_RAMP.length - 2, Math.floor(t));
		const a = hexToRgb(CHOROPLETH_RAMP[i]);
		const b = hexToRgb(CHOROPLETH_RAMP[i + 1]);
		const rgb = a.map((c, k) => Math.round(c + (b[k] - c) * (t - i)));
		return `rgb(${rgb.join(',')})`;
	}

	const edgeKey = (a: Position, b: Position) => {
		const p = `${a[0]},${a[1]}`;
		const q = `${b[0]},${b[1]}`;
		return p < q ? `${p}|${q}` : `${q}|${p}`;
	};

	export function dissolvedOutline(
		boundaries: PublicSpaceBoundaries,
		insees: ReadonlySet<string>,
	): FeatureCollection<MultiLineString> {
		const rings: Position[][] = [];
		for (const f of boundaries.features) {
			if (!insees.has(f.properties.insee)) continue;
			const polygons =
				f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
			for (const polygon of polygons) rings.push(...polygon);
		}
		const counts = new Map<string, number>();
		for (const ring of rings) {
			for (let k = 1; k < ring.length; k++) {
				const key = edgeKey(ring[k - 1], ring[k]);
				counts.set(key, (counts.get(key) ?? 0) + 1);
			}
		}
		const lines: Position[][] = [];
		for (const ring of rings) {
			let current: Position[] = [];
			for (let k = 1; k < ring.length; k++) {
				if (counts.get(edgeKey(ring[k - 1], ring[k])) === 1) {
					if (current.length === 0) current.push(ring[k - 1]);
					current.push(ring[k]);
				} else if (current.length > 0) {
					lines.push(current);
					current = [];
				}
			}
			if (current.length > 0) lines.push(current);
		}
		const feature: Feature<MultiLineString> = {
			type: 'Feature',
			properties: {},
			geometry: { type: 'MultiLineString', coordinates: lines },
		};
		return { type: 'FeatureCollection', features: lines.length > 0 ? [feature] : [] };
	}
</script>

<script lang="ts">
	import { GeoJSONSource, FillLayer, LineLayer } from 'svelte-maplibre-gl';

	let {
		boundaries,
		zoneInsees = null,
		carShareByInsee = null,
		domain,
		clipInsees = null,
		hoverInsee = null,
		beforeId,
	}: {
		boundaries: PublicSpaceBoundaries;
		zoneInsees?: readonly number[] | null;
		carShareByInsee?: Readonly<Record<number, number | null>> | null;
		domain: ChoroplethDomain;
		clipInsees?: readonly number[] | null;
		hoverInsee?: string | null;
		beforeId?: string;
	} = $props();

	const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
	const FADE_START = CHOROPLETH_MAX_ZOOM - 0.5;
	const FADE_END = CHOROPLETH_MAX_ZOOM + 0.5;

	const outline = $derived(
		zoneInsees && zoneInsees.length > 0
			? dissolvedOutline(boundaries, new Set(zoneInsees.map(String)))
			: EMPTY,
	);

	const fillColor = $derived.by((): any => {
		const entries = Object.entries(carShareByInsee ?? {});
		if (entries.length === 0) return CHOROPLETH_NULL_COLOR;
		return [
			'match',
			['get', 'insee'],
			...entries.flatMap(([insee, value]) => [insee, choroplethColor(value, domain)]),
			CHOROPLETH_NULL_COLOR,
		];
	});

	const choroplethFilter = $derived<any>(
		clipInsees ? ['in', ['get', 'insee'], ['literal', clipInsees.map(String)]] : ['has', 'insee'],
	);

	const hoverFilter = $derived<any>(['==', ['get', 'insee'], hoverInsee ?? '']);

	const fade = (value: number): any => [
		'interpolate',
		['linear'],
		['zoom'],
		FADE_START,
		value,
		FADE_END,
		0,
	];
</script>

{#if carShareByInsee}
	<GeoJSONSource id="ps-choropleth" data={boundaries} maxzoom={13}>
		<FillLayer
			id={CHOROPLETH_LAYER}
			{beforeId}
			maxzoom={FADE_END}
			filter={choroplethFilter}
			paint={{ 'fill-color': fillColor, 'fill-opacity': fade(0.9) }}
		/>
		<LineLayer
			id="ps-choropleth-line"
			{beforeId}
			maxzoom={FADE_END}
			filter={choroplethFilter}
			paint={{ 'line-color': '#ffffff', 'line-width': 1, 'line-opacity': fade(0.9) }}
		/>
		<FillLayer
			id="ps-choropleth-hover-fill"
			{beforeId}
			maxzoom={FADE_END}
			filter={hoverFilter}
			paint={{ 'fill-color': '#ffffff', 'fill-opacity': fade(0.25) }}
		/>
		<LineLayer
			id="ps-choropleth-hover-line"
			{beforeId}
			maxzoom={FADE_END}
			filter={hoverFilter}
			layout={{ 'line-join': 'round' }}
			paint={{ 'line-color': '#ffffff', 'line-width': 2.5, 'line-opacity': fade(1) }}
		/>
	</GeoJSONSource>
{/if}

<GeoJSONSource id="ps-zone-outline" data={outline}>
	<LineLayer
		id="ps-zone-outline-casing"
		{beforeId}
		layout={{ 'line-cap': 'round', 'line-join': 'round' }}
		paint={{ 'line-color': '#ffffff', 'line-width': 6, 'line-opacity': 0.85 }}
	/>
	<LineLayer
		id="ps-zone-outline-line"
		{beforeId}
		layout={{ 'line-cap': 'round', 'line-join': 'round' }}
		paint={{ 'line-color': '#23356b', 'line-width': 2.5 }}
	/>
</GeoJSONSource>
