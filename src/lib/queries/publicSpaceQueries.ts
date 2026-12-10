import { queryOptions } from '@tanstack/svelte-query';
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import communesLimitUrl from '$lib/data/communes_limit_arrondissements.json?url';
import type { PublicSpaceMapData, PublicSpaceMapScope } from '$lib/utils/publicSpace';

const PARTIAL_RETRY_MS = 10_000;
const PARTIAL_MAX_RETRIES = 2;

export function publicSpaceMapQueryOptions(scope: PublicSpaceMapScope, enabled = true) {
	return queryOptions({
		queryKey: ['public-space-map', scope],
		queryFn: async (): Promise<PublicSpaceMapData> => {
			const response = await fetch(
				scope === 'all' ? '/api/public-space' : `/api/public-space?scope=${scope}`,
			);
			if (!response.ok) throw new Error('Failed to fetch public space data');
			return response.json();
		},
		staleTime: Infinity,
		refetchOnWindowFocus: false,
		retry: 1,
		refetchInterval: (query) =>
			query.state.data?.partial && query.state.dataUpdateCount <= PARTIAL_MAX_RETRIES
				? PARTIAL_RETRY_MS
				: false,
		enabled,
		meta: { loadingLabel: 'Partage de la voirie' },
	});
}

export type PublicSpaceBoundaryProps = { nom: string; insee: string };

export type PublicSpaceBoundaries = FeatureCollection<
	Polygon | MultiPolygon,
	PublicSpaceBoundaryProps
>;

export function publicSpaceBoundariesQueryOptions(enabled = true) {
	return queryOptions({
		queryKey: ['public-space-boundaries'],
		queryFn: async (): Promise<PublicSpaceBoundaries> => {
			const response = await fetch(communesLimitUrl);
			if (!response.ok) throw new Error('Failed to fetch boundaries');
			return response.json();
		},
		staleTime: Infinity,
		refetchOnWindowFocus: false,
		enabled,
	});
}
