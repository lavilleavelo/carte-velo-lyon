<script lang="ts">
	import { GeoJSONSource, SymbolLayer, CircleLayer } from 'svelte-maplibre-gl';
	import type { FeatureCollection } from 'geojson';
	import ateliers from '$lib/data/ateliers-velo.json';
	import { filterFeaturesInsideBoundary } from '$lib/utils/geoFilter';
	import { ATELIER_ICON_PIXEL_RATIO, createAtelierIcon } from '$lib/utils/atelierIcon';

	let {
		isLayerVisible,
		handleMouseEnter,
		handleMouseLeave,
		map,
		boundary,
	}: {
		isLayerVisible: (id: string) => boolean;
		handleMouseEnter?: () => void;
		handleMouseLeave?: () => void;
		map?: import('maplibre-gl').Map;
		boundary?: FeatureCollection;
	} = $props();

	const data = $derived.by<FeatureCollection>(() => {
		const base = ateliers as FeatureCollection;
		return boundary ? filterFeaturesInsideBoundary(base, boundary) : base;
	});

	const visibility = $derived(isLayerVisible('ateliers') ? 'visible' : 'none');

	$effect(() => {
		if (!map || map.hasImage('atelier')) {
			return;
		}
		const canvas = createAtelierIcon();
		const imageData = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height);
		if (imageData) {
			map.addImage('atelier', imageData, { pixelRatio: ATELIER_ICON_PIXEL_RATIO });
		}
	});
</script>

<GeoJSONSource id="ateliers-source" {data}>
	<SymbolLayer
		id="ateliers-layer"
		layout={{
			visibility,
			'icon-image': 'atelier',
			'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 13, 0.7, 17, 0.9],
			'icon-allow-overlap': true,
		}}
	/>

	<CircleLayer
		id="ateliers-layer-hitarea"
		layout={{ visibility }}
		paint={{
			'circle-opacity': 0,
			'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 12, 15, 18, 18, 24],
			'circle-color': 'transparent',
		}}
		onmouseenter={handleMouseEnter}
		onmouseleave={handleMouseLeave}
	/>

	<SymbolLayer
		id="ateliers-label"
		minzoom={13}
		layout={{
			visibility,
			'text-field': ['get', 'name'],
			'text-font': ['Open Sans Bold'],
			'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 18, 13],
			'text-offset': [0, 1.5],
			'text-anchor': 'top',
			'text-max-width': 9,
		}}
		paint={{
			'text-color': '#c2410c',
			'text-halo-color': '#ffffff',
			'text-halo-width': 2,
		}}
	/>
</GeoJSONSource>
