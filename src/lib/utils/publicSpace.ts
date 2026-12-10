import type {
	FeatureCollection,
	LineString,
	MultiLineString,
	MultiPolygon,
	Polygon,
} from 'geojson';

export const PUBLIC_SPACE_SEGMENTS = [
	'circulee',
	'stationnement',
	'parkingHorsVoirie',
	'pieton',
	'velo',
	'veloPartage',
	'bus',
	'rencontre',
] as const;

export type PublicSpaceSegment = (typeof PUBLIC_SPACE_SEGMENTS)[number];

export type PublicSpaceLegendKey = PublicSpaceSegment | 'sejour' | 'inconnu';

export const PUBLIC_SPACE_COLORS: Record<PublicSpaceLegendKey, string> = {
	circulee: '#f2a600',
	stationnement: '#9a5200',
	parkingHorsVoirie: '#e0704a',
	bus: '#257de0',
	velo: '#d83a8e',
	veloPartage: '#eb9cc6',
	rencontre: '#6a4ce2',
	pieton: '#008a17',
	sejour: '#00a3b8',
	inconnu: '#9aa19d',
};

export const PUBLIC_SPACE_LABELS: Record<PublicSpaceLegendKey, string> = {
	circulee: 'Voies de circulation',
	stationnement: 'Stationnement sur voirie',
	parkingHorsVoirie: 'Parkings hors voirie',
	bus: 'Bus et tram',
	velo: 'Vélo',
	veloPartage: 'Vélo en zone 30',
	rencontre: 'Zones de rencontre',
	pieton: 'Trottoirs et aires piétonnes',
	sejour: 'Places, parcs et jardins',
	inconnu: 'Autoroutes, chemins et allées',
};

export const PUBLIC_SPACE_SHORT_LABELS: Record<PublicSpaceLegendKey, string> = {
	circulee: 'Circulation',
	stationnement: 'Stationnement',
	parkingHorsVoirie: 'Parkings hors voirie',
	bus: 'Bus et tram',
	velo: 'Vélo',
	veloPartage: 'Vélo en zone 30',
	rencontre: 'Rencontre',
	pieton: 'Piétons',
	sejour: 'Places et parcs',
	inconnu: 'Hors calcul',
};

export const PUBLIC_SPACE_CAR_LABEL = 'Voiture';

export const ZONE30_BIKE_SHARE = 0.3;
export const NARROW_SIDEWALK_WIDTH = 1.4;
export const FAST_ROAD_SPEED = 70;
export const BIKE_LANE_WIDTH = 1.5;
export const BIKE_PATH_WIDTH = 2;
export const BIKE_PATH_TWO_WAY_WIDTH = 3;
export const BIKE_RACK_AREA = 1;
export const CAR_SPACE_AREA = 12;

export interface PublicSpaceAreas {
	circulee: number;
	circuleeZone30: number;
	stationnement: number;
	parkingHorsVoirie: number;
	bus: number;
	tram: number;
	veloChaussee: number;
	veloTrottoir: number;
	rencontre: number;
	trottoir: number;
	airePietonne: number;
	sejour: number;
}

export interface PublicSpaceFacts {
	pisteKm: number;
	bandeKm: number;
	bikeParkingPlaces: number;
	offStreetParkingCount: number;
	tramTrackKm: number;
	population: number | null;
	narrowSidewalkPct: number | null;
	noSidewalkPct: number | null;
	estimatedPedestrianKm: number;
	estimatedHa: number;
	fastRoadKm: number;
	pathKm: number;
	excludedTunnelKm: number;
	excludedPrivateKm: number;
}

export interface PublicSpaceZone {
	id: string;
	name: string;
	kind: 'arrondissement' | 'commune' | 'total';
	bbox: [number, number, number, number] | null;
	m2: PublicSpaceAreas;
	facts: PublicSpaceFacts;
	measuredKm: number;
	estimatedKm: number;
	unmeasuredKm: number;
}

export type PublicSpaceDenominator = 'voirie' | 'chaussee';

export interface PublicSpaceOptions {
	denominator: PublicSpaceDenominator;
	shareZone30: boolean;
	includeOffStreet?: boolean;
	hidden?: readonly string[];
}

export const PUBLIC_SPACE_DEFAULT_OPTIONS = {
	denominator: 'voirie',
	shareZone30: true,
	includeOffStreet: true,
} as const satisfies PublicSpaceOptions;

export interface PublicSpaceShare {
	key: PublicSpaceSegment;
	m2: number;
	pct: number;
	hidden: boolean;
}

export interface PublicSpaceShares {
	segments: PublicSpaceShare[];
	totalM2: number;
	motorisePct: number | null;
	pietonPct: number;
}

export const CAR_SEGMENTS: readonly PublicSpaceSegment[] = [
	'circulee',
	'stationnement',
	'parkingHorsVoirie',
];

export function publicSpaceShares(
	zone: PublicSpaceZone,
	options: PublicSpaceOptions,
): PublicSpaceShares {
	const a = zone.m2;
	const shared = options.shareZone30 ? ZONE30_BIKE_SHARE * a.circuleeZone30 : 0;
	const onlyChaussee = options.denominator === 'chaussee';

	const values: Record<PublicSpaceSegment, number> = {
		circulee: a.circulee - shared,
		stationnement: a.stationnement,
		parkingHorsVoirie: options.includeOffStreet ? a.parkingHorsVoirie : 0,
		bus: onlyChaussee ? a.bus : a.bus + a.tram,
		velo: onlyChaussee ? a.veloChaussee : a.veloChaussee + a.veloTrottoir,
		veloPartage: shared,
		rencontre: a.rencontre,
		pieton: onlyChaussee ? 0 : a.trottoir + a.airePietonne,
	};

	const hidden = options.hidden ?? [];
	const counted = (key: PublicSpaceSegment) => (hidden.includes(key) ? 0 : values[key]);
	const totalM2 = PUBLIC_SPACE_SEGMENTS.reduce((sum, key) => sum + counted(key), 0);
	const pct = (m2: number) => (totalM2 > 0 ? (m2 / totalM2) * 100 : 0);

	return {
		segments: PUBLIC_SPACE_SEGMENTS.map((key) => ({
			key,
			m2: values[key],
			pct: pct(counted(key)),
			hidden: hidden.includes(key),
		})),
		totalM2,
		motorisePct:
			totalM2 > 0 && CAR_SEGMENTS.some((key) => values[key] > 0 && !hidden.includes(key))
				? pct(CAR_SEGMENTS.reduce((sum, key) => sum + counted(key), 0))
				: null,
		pietonPct: pct(counted('pieton')),
	};
}

export const PUBLIC_SPACE_ZCA = { none: 0, airePietonne: 1, rencontre: 2, zone30: 3 } as const;

export interface PublicSpaceStreetProps {
	g: number;
	n?: string;
	w: number;
	c: number;
	l: number;
	r: number;
	b: number;
	z: 0 | 1 | 2 | 3;
	len: number;
	i?: number;
	ex?: 1 | 2;
	cy?: 1;
	e?: 1 | 2;
	u?: 1 | 2;
}

export const PUBLIC_SPACE_EXCLUDED = { private: 1, tunnel: 2 } as const;
export const PUBLIC_SPACE_ESTIMATED = { street: 1, pedestrian: 2 } as const;
export const PUBLIC_SPACE_UNMEASURED = { fast: 1, path: 2 } as const;

export function publicSpaceCountedKm(zone: PublicSpaceZone): number {
	return zone.measuredKm + zone.estimatedKm;
}

export interface PublicSpaceCycleProps {
	t: 'bande' | 'piste' | 'voieverte';
	w: number;
	o: number;
	tr?: 1;
	n?: string;
	i?: number;
}

export interface PublicSpaceSejourProps {
	n?: string;
	i?: number;
}

export const TRAM_TRACK_WIDTH = 3.25;

export interface PublicSpaceTramProps {
	i: number;
}

export const PUBLIC_SPACE_ACCESS = { unknown: 0, public: 1, restricted: 2 } as const;

export interface PublicSpaceOffStreetProps {
	n?: string;
	a: 0 | 1 | 2;
	m2: number;
	cap?: number;
	i: number;
}

export interface PublicSpaceMapData {
	streets: FeatureCollection<LineString | MultiLineString, PublicSpaceStreetProps>;
	cycle: FeatureCollection<LineString | MultiLineString, PublicSpaceCycleProps>;
	sejour: FeatureCollection<Polygon | MultiPolygon, PublicSpaceSejourProps>;
	offStreet: FeatureCollection<MultiPolygon, PublicSpaceOffStreetProps>;
	tram: FeatureCollection<LineString, PublicSpaceTramProps>;
	partial?: true;
}

export type PublicSpaceMapScope = 'lyon' | 'all';

export interface PublicSpacePageData {
	lyon: PublicSpaceZone;
	arrondissements: PublicSpaceZone[];
	communes: PublicSpaceZone[];
	metropole: PublicSpaceZone;
}
