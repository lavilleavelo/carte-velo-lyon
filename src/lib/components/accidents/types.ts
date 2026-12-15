export type GravityKey = 'Tué' | 'Blessé hospitalisé' | 'Blessé léger' | 'Indemne';

export type VictimVehicle =
	| 'Vélo'
	| 'VAE'
	| 'EDPM'
	| 'EDP non motorisé'
	| 'Piéton'
	| '2 roues motorisé'
	| 'Voiture'
	| 'Poids lourd'
	| 'Utilitaire'
	| 'Bus / Tram'
	| 'Autre';

export type AccidentProps = {
	id_accident: number;
	an: number;
	annee: string;
	heure: string;
	adresse: string;
	rue: string;
	libelle_commune: string;
	victime_type: string;
	victim_vehicle: VictimVehicle;
	categorie: string;
	gravite: GravityKey;
	age: number | null;
	sexe_victime: string;
	resume: string;
	tues: number;
	hospitalises: number;
	blesses_legers: number;
	indemnes: number;
	collision_type: string;
	opposing_driver?: string;
	other_vehicles: string[];
	manoeuvre: string;
	choc: string;
	collision_shape: string;
	lateral: boolean;
	intersection: string;
	at_intersection: boolean;
	pietons?: string[];
};

export type GravityDef = { id: GravityKey; slug: string; label: string; color: string };

export const GRAVITIES: readonly GravityDef[] = [
	{ id: 'Tué', slug: 'tue', label: 'Tué', color: '#111827' },
	{ id: 'Blessé hospitalisé', slug: 'hospitalise', label: 'Blessé hospitalisé', color: '#dc2626' },
	{ id: 'Blessé léger', slug: 'leger', label: 'Blessé léger', color: '#ca8a04' },
	{ id: 'Indemne', slug: 'indemne', label: 'Indemne', color: '#60a5fa' },
] as const;

export const DEFAULT_GRAVITIES: GravityKey[] = ['Tué', 'Blessé hospitalisé', 'Blessé léger'];

export const VICTIM_VEHICLES = ['Vélo', 'VAE', 'EDPM', 'EDP non motorisé', 'Piéton'] as const;

export const MULTIPLE_VEHICLES = 'Plusieurs véhicules';
export const SEVERAL_DRIVERS = 'Plusieurs';

export const COLLISION_TYPES = [
	'Voiture',
	'Poids lourd',
	'Utilitaire',
	'Bus / Tram',
	'2 roues motorisé',
	'Vélo / VAE',
	'Trottinette / EDP',
	'Piéton',
	MULTIPLE_VEHICLES,
	'Seul',
	'Autre',
] as const;

export const ACCIDENT_SCOPES = ['velo', 'tous'] as const;
export type AccidentScope = (typeof ACCIDENT_SCOPES)[number];

export const ALL_VICTIM_VEHICLES: readonly VictimVehicle[] = [
	'Piéton',
	'Vélo',
	'VAE',
	'EDPM',
	'EDP non motorisé',
	'2 roues motorisé',
	'Voiture',
	'Poids lourd',
	'Utilitaire',
	'Bus / Tram',
	'Autre',
];

const LEGACY_TYPES: Record<string, string[]> = { 'Camion / VU': ['Poids lourd', 'Utilitaire'] };

export function currentTypes(values: readonly string[]): string[] {
	return values.flatMap((value) => LEGACY_TYPES[value] ?? [value]);
}

export const EVERY_VICTIM_VEHICLE: readonly string[] = [
	...VICTIM_VEHICLES,
	...ALL_VICTIM_VEHICLES.filter((v) => !(VICTIM_VEHICLES as readonly string[]).includes(v)),
];

export const SCOPE_VICTIM_VEHICLES: Record<AccidentScope, readonly string[]> = {
	velo: VICTIM_VEHICLES,
	tous: ALL_VICTIM_VEHICLES,
};

export function victimRole(vehicle: string | undefined, categorie: string | undefined): string {
	const passenger = categorie === 'Passager';
	switch (vehicle ?? 'Vélo') {
		case 'Piéton':
			return 'Piéton·ne';
		case 'EDPM':
		case 'EDP non motorisé':
			return passenger ? `Passager·ère ${vehicle}` : String(vehicle);
		case 'VAE':
			return passenger ? 'Passager·ère VAE' : 'Cycliste (VAE)';
		case '2 roues motorisé':
			return passenger ? 'Passager·ère de 2 roues motorisé' : 'Conducteur·rice de 2 roues motorisé';
		case 'Voiture':
			return passenger ? 'Passager·ère de voiture' : 'Automobiliste';
		case 'Poids lourd':
			return passenger ? 'Passager·ère de poids lourd' : 'Conducteur·rice de poids lourd';
		case 'Utilitaire':
			return passenger ? "Passager·ère d'utilitaire" : "Conducteur·rice d'utilitaire";
		case 'Bus / Tram':
			return passenger ? 'Passager·ère de bus ou tram' : 'Conducteur·rice de bus ou tram';
		case 'Autre':
			return passenger ? 'Passager·ère' : 'Conducteur·rice';
		default:
			return passenger ? 'Passager·ère vélo' : 'Cycliste';
	}
}

export const AGE_BUCKETS = [
	{ key: '0-15', min: 0, max: 15 },
	{ key: '16-29', min: 16, max: 29 },
	{ key: '30-49', min: 30, max: 49 },
	{ key: '50-64', min: 50, max: 64 },
	{ key: '65+', min: 65, max: 200 },
] as const;

export function ageBucketOf(age: number | null | undefined): string | null {
	if (age == null || !Number.isFinite(age) || age < 0) return null;
	return AGE_BUCKETS.find((b) => age >= b.min && age <= b.max)?.key ?? null;
}

export const SEX_FILTERS = [
	{ id: 'tous', label: 'Tous', value: null },
	{ id: 'F', label: 'Femmes', value: 'Féminin' },
	{ id: 'M', label: 'Hommes', value: 'Masculin' },
] as const;
export type SexFilterId = (typeof SEX_FILTERS)[number]['id'];

// https://cyclopolis.fr/compteurs/velo
export const VELO_INTENSITY: Record<number, number> = {
	2019: 100.0,
	2020: 104.0,
	2021: 129.5,
	2022: 147.1,
	2023: 160.1,
	2024: 165.3,
	2025: 180.6,
};
export const VELO_INTENSITY_AXIS_MAX = 190;

export type Breakdown = Record<GravityKey, number>;

export const emptyBreakdown = (): Breakdown => ({
	Tué: 0,
	'Blessé hospitalisé': 0,
	'Blessé léger': 0,
	Indemne: 0,
});

export function totalForBreakdown(b: Breakdown | undefined, selected: Set<string>): number {
	if (!b) return 0;
	let sum = 0;
	for (const g of GRAVITIES) {
		if (selected.has(g.id)) {
			sum += b[g.id];
		}
	}
	return sum;
}

export function shortCommuneLabel(name: string): string {
	return name.replace(/Arrondissement\b/g, 'Arr.');
}

export function normalizeSearch(text: string | null | undefined): string {
	if (!text) {
		return '';
	}

	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase()
		.trim()
		.replace(/\s+/g, ' ');
}

const ARRONDISSEMENT = / (\d+er?) Arrondissement$/;
const cityCache = new Map<string, string>();

export function cityOf(commune: string): string {
	let city = cityCache.get(commune);
	if (city === undefined) {
		city = commune.replace(ARRONDISSEMENT, '');
		cityCache.set(commune, city);
	}
	return city;
}

export function arrondissementOf(commune: string): string | null {
	return commune.match(ARRONDISSEMENT)?.[1] ?? null;
}

export function streetIdOf(p: Pick<AccidentProps, 'rue' | 'libelle_commune'>): string {
	return `${p.rue}, ${cityOf(p.libelle_commune)}`;
}

export const HOURS = Array.from({ length: 24 }, (_, h) => h);

export function hourOf(p: Pick<AccidentProps, 'heure'>): number | null {
	const h = Number.parseInt(p.heure, 10);
	return Number.isNaN(h) ? null : h;
}

export function isHourInRange(h: number, from: number, to: number): boolean {
	return from < to ? h >= from && h < to : h >= from || h < to;
}
