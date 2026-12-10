import {
	CAR_SEGMENTS,
	PUBLIC_SPACE_SEGMENTS,
	type PublicSpaceOptions,
	type PublicSpaceSegment,
	type PublicSpaceShares,
} from '$lib/utils/publicSpace';
import type { PublicSpaceSort } from '$lib/utils/publicSpaceParams';

export function publicSpaceSegmentKeys(options: PublicSpaceOptions): PublicSpaceSegment[] {
	return PUBLIC_SPACE_SEGMENTS.filter(
		(key) =>
			(key !== 'veloPartage' || options.shareZone30) &&
			(key !== 'parkingHorsVoirie' || options.includeOffStreet === true) &&
			(key !== 'pieton' || options.denominator === 'voirie'),
	);
}

export const PUBLIC_SPACE_HIDDEN_COLOR = '#e5e7eb';

export type PublicSpaceMetric = Exclude<PublicSpaceSort, 'name'>;

export const PUBLIC_SPACE_METRIC_SEGMENTS: Record<
	PublicSpaceMetric,
	readonly PublicSpaceSegment[]
> = {
	car: CAR_SEGMENTS,
	stationnement: ['stationnement'],
	pieton: ['pieton'],
	velo: ['velo', 'veloPartage'],
	bus: ['bus'],
};

export const PUBLIC_SPACE_METRIC_LABELS: Record<PublicSpaceMetric, string> = {
	car: 'Part de la voiture',
	stationnement: 'Part du stationnement',
	pieton: 'Part des piétons',
	velo: 'Part du vélo',
	bus: 'Part des bus et trams',
};

export function publicSpaceVisibleKeys(
	segmentKeys: readonly PublicSpaceSegment[],
	hidden: readonly string[],
): PublicSpaceSegment[] {
	return segmentKeys.filter((key) => !hidden.includes(key));
}

export function publicSpaceGroupPct(
	shares: PublicSpaceShares,
	keys: readonly PublicSpaceSegment[],
	visibleKeys: readonly PublicSpaceSegment[],
): number | null {
	const shown = keys.filter((key) => visibleKeys.includes(key));
	if (shown.length === 0 || shares.totalM2 <= 0) return null;
	return shares.segments
		.filter((segment) => shown.includes(segment.key))
		.reduce((sum, segment) => sum + segment.pct, 0);
}

export function publicSpaceRoundedPcts(shares: PublicSpaceShares): Map<PublicSpaceSegment, number> {
	return new Map(shares.segments.map((segment) => [segment.key, Math.round(segment.pct)]));
}

const decimal = new Intl.NumberFormat('fr-FR', {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1,
});
const integer = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

export const formatPublicSpacePct = (value: number) => `${decimal.format(value)}\u00a0%`;

export const formatPublicSpaceHa = (m2: number) => {
	const ha = m2 / 10_000;
	return `${ha >= 100 ? integer.format(ha) : decimal.format(ha)}\u00a0ha`;
};

export const formatPublicSpaceKm = (km: number) =>
	`${km >= 10 ? integer.format(km) : decimal.format(km)}\u00a0km`;

export const formatPublicSpaceInteger = (value: number) => integer.format(value);

export const formatPublicSpaceDecimal = (value: number) => decimal.format(value);
