<script lang="ts">
	import { GeoJSONSource, LineLayer } from 'svelte-maplibre-gl';
	import { createQuery } from '@tanstack/svelte-query';
	import type { FeatureCollection } from 'geojson';
	import { EMPTY_FEATURE_COLLECTION, filterFeaturesInsideBoundary } from '$lib/utils/geoFilter';
	import { osmSharedLanesQueryOptions } from '$lib/queries/cyclewayQueries';

	let {
		isLayerVisible,
		boundary,
		highlightedIds = [],
	}: {
		isLayerVisible: (id: string) => boolean;
		boundary?: FeatureCollection;
		highlightedIds?: readonly string[];
	} = $props();

	const enabled = $derived(isLayerVisible('osm-cycleways'));
	const visibility = $derived(enabled ? 'visible' : 'none');

	const query = createQuery(() => osmSharedLanesQueryOptions(enabled));

	const displayData = $derived(
		query.data && boundary ? filterFeaturesInsideBoundary(query.data, boundary) : query.data,
	);
	const highlightFilter: any = $derived(['in', ['get', 'id'], ['literal', [...highlightedIds]]]);
</script>

<!-- Streets tagged shared_lane are not drawn: only an invisible line to click, and its highlight -->
<GeoJSONSource data={displayData ?? EMPTY_FEATURE_COLLECTION} id="osm-shared-lanes-source">
	<LineLayer
		id="osm-shared-lanes-highlight"
		filter={highlightFilter}
		minzoom={14}
		paint={{
			'line-color': '#f97316',
			'line-width': ['interpolate', ['linear'], ['zoom'], 14, 6, 17, 11],
			'line-opacity': 0.5,
		}}
		layout={{ 'line-cap': 'round', 'line-join': 'round', visibility }}
	/>

	<LineLayer
		id="osm-shared-lanes-hitarea"
		minzoom={14}
		paint={{ 'line-color': 'transparent', 'line-width': 20, 'line-opacity': 0 }}
		layout={{ visibility }}
	/>
</GeoJSONSource>
