import { type } from 'arktype';
import type { useSearchParams } from 'runed/kit';
import { MAP_STYLE_IDS } from '$lib/utils/mapStyleToggle.svelte';
import { PUBLIC_SPACE_DEFAULT_OPTIONS, type PublicSpaceLegendKey } from '$lib/utils/publicSpace';

export const PUBLIC_SPACE_MAP_KEYS = [
	'circulee',
	'stationnement',
	'parkingHorsVoirie',
	'pieton',
	'velo',
	'bus',
	'rencontre',
	'sejour',
	'inconnu',
] as const satisfies readonly PublicSpaceLegendKey[];

export const PUBLIC_SPACE_SORTS = [
	'name',
	'car',
	'stationnement',
	'pieton',
	'velo',
	'bus',
] as const;

export type PublicSpaceSort = (typeof PUBLIC_SPACE_SORTS)[number];

export const PUBLIC_SPACE_DEFAULT_CONVERT = 10;
export const PUBLIC_SPACE_MAX_CONVERT = 50;

export const PUBLIC_SPACE_DEFAULT_OPACITY = 0.85;

export const publicSpaceParamsSchema = type({
	denominator: type
		.enumerated('voirie', 'chaussee')
		.default(() => PUBLIC_SPACE_DEFAULT_OPTIONS.denominator),
	shareZone30: type('boolean').default(() => PUBLIC_SPACE_DEFAULT_OPTIONS.shareZone30),
	offStreet: type('boolean').default(() => PUBLIC_SPACE_DEFAULT_OPTIONS.includeOffStreet),
	clip: type('boolean').default(() => false),
	zone: type('string').default(() => ''),
	street: type('number >= 0').default(() => 0),
	hidden: type('string[]').default(() => []),
	opacity: type('0 <= number <= 1').default(() => PUBLIC_SPACE_DEFAULT_OPACITY),
	method: type('boolean').default(() => false),
	convert: type('0 <= number <= 50').default(() => PUBLIC_SPACE_DEFAULT_CONVERT),
	arrondissements: type('boolean').default(() => false),
	communes: type('boolean').default(() => false),
	table: type('boolean').default(() => false),
	sort: type.enumerated(...PUBLIC_SPACE_SORTS).default(() => 'name'),
	fullscreen: type('boolean').default(() => false),
	panel: type('boolean').default(() => true),
	mapStyle: type.enumerated(...MAP_STYLE_IDS).default(() => 'satellite'),
	zoom: type('0 <= number <= 22').default(() => 0),
	lat: type('-90 <= number <= 90').default(() => 0),
	lng: type('-180 <= number <= 180').default(() => 0),
	pitch: type('0 <= number <= 60').default(() => 0),
	bearing: type('-180 <= number <= 180').default(() => 0),
});

export type PublicSpaceSearchParams = ReturnType<
	typeof useSearchParams<typeof publicSpaceParamsSchema>
>;

export function togglePublicSpaceHidden(
	hidden: readonly string[],
	key: PublicSpaceLegendKey,
): string[] {
	return hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
}
