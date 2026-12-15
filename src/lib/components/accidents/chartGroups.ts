import {
	AGE_BUCKETS,
	GRAVITIES,
	MULTIPLE_VEHICLES,
	SEVERAL_DRIVERS,
	type AccidentProps,
	type GravityKey,
} from './types';

export type ChartGroup = {
	key: string;
	label: string;
	color: string;
	phrase?: string;
	noun?: readonly [one: string, many: string];
	feminine?: boolean;
	feminineForms?: readonly [one: string, many: string];
	qualifier?: string;
};

export type FlowSelection =
	| { kind: 'node'; column: number; key: string }
	| { kind: 'link'; column: number; source: string; target: string };

export type VictimSelection = { label: string; test: (p: AccidentProps) => boolean };

const NEUTRAL_DARK = '#565656';
const NEUTRAL = '#8b8b8b';
const NEUTRAL_LIGHT = '#c2c2c2';

const collision = (key: string, color: string, phrase: string): ChartGroup => ({
	key,
	label: key,
	color,
	phrase,
	qualifier: `dans un accident ${phrase}`,
});

export const COLLISION_GROUPS: ChartGroup[] = [
	collision('Voiture', '#257de0', 'avec une voiture'),
	collision('Poids lourd', '#f47230', 'avec un poids lourd'),
	collision('Utilitaire', '#00b894', 'avec un utilitaire'),
	collision('Bus / Tram', '#ec4647', 'avec un bus ou un tram'),
	collision('2 roues motorisé', '#f2a600', 'avec un deux-roues motorisé'),
	collision('Vélo / VAE', '#ee7fac', 'avec un vélo'),
	collision('Trottinette / EDP', '#008a17', 'avec une trottinette ou un EDP'),
	collision('Piéton', '#6a4ce2', 'avec un piéton'),
	collision(MULTIPLE_VEHICLES, NEUTRAL_DARK, 'avec plusieurs autres véhicules'),
	collision('Seul', NEUTRAL, 'sans autre usager'),
	collision('Autre', NEUTRAL_LIGHT, 'avec un autre véhicule'),
];

export const DRIVER_GROUPS: ChartGroup[] = [
	{ key: 'Féminin', label: 'Femmes', color: '#f47230', qualifier: 'face à une conductrice' },
	{
		key: 'Masculin',
		label: 'Hommes',
		color: '#257de0',
		qualifier: 'face à un conducteur homme',
	},
	{
		key: SEVERAL_DRIVERS,
		label: 'Plusieurs',
		color: NEUTRAL_DARK,
		qualifier: '',
	},
	{
		key: 'Non renseigné',
		label: 'Non renseigné',
		color: NEUTRAL_LIGHT,
		qualifier: 'face à un conducteur de sexe non renseigné',
	},
	{ key: 'Aucun', label: 'Aucun', color: NEUTRAL, qualifier: 'sans véhicule adverse' },
];

const GRAVITY_NOUNS: Record<GravityKey, readonly [string, string]> = {
	Tué: ['tué', 'tués'],
	'Blessé hospitalisé': ['blessé hospitalisé', 'blessés hospitalisés'],
	'Blessé léger': ['blessé léger', 'blessés légers'],
	Indemne: ['indemne', 'indemnes'],
};

const GRAVITY_FEMININE: Record<GravityKey, readonly [string, string]> = {
	Tué: ['tuée', 'tuées'],
	'Blessé hospitalisé': ['blessée hospitalisée', 'blessées hospitalisées'],
	'Blessé léger': ['blessée légère', 'blessées légères'],
	Indemne: ['indemne', 'indemnes'],
};

export const GRAVITY_GROUPS: ChartGroup[] = GRAVITIES.map((g) => ({
	key: g.id,
	label: g.label,
	color: g.color,
	noun: GRAVITY_NOUNS[g.id],
	feminineForms: GRAVITY_FEMININE[g.id],
}));

export const FLOW_EXTRAS = [
	{ id: 'aucune', label: 'Aucune' },
	{ id: 'gravite', label: 'Gravité' },
	{ id: 'conducteur', label: 'Conducteur adverse' },
] as const;
export const FLOW_EXTRA_IDS = FLOW_EXTRAS.map((e) => e.id);
export type FlowExtraId = (typeof FLOW_EXTRAS)[number]['id'];

export const SEVERITY_LEVELS = [
	{ key: 'Tué', label: 'tué', one: 'tué', many: 'tués', style: 'ring' },
	{
		key: 'Blessé hospitalisé',
		label: 'hospitalisé',
		one: 'hospitalisé',
		many: 'hospitalisés',
		style: 'solid',
	},
	{
		key: 'Blessé léger',
		label: 'blessé léger',
		one: 'blessé léger',
		many: 'blessés légers',
		style: 'faded',
	},
	{ key: 'Indemne', label: 'indemne', one: 'indemne', many: 'indemnes', style: 'hollow' },
] as const;
export type SeverityLevel = (typeof SEVERITY_LEVELS)[number];

const colorOf = (key: string) => COLLISION_GROUPS.find((g) => g.key === key)?.color ?? NEUTRAL;

export function victimGroupOfVehicle(vehicle: string): string {
	if (vehicle === 'Vélo' || vehicle === 'VAE') return 'Vélo / VAE';
	if (vehicle === 'EDPM' || vehicle === 'EDP non motorisé') return 'Trottinette / EDP';
	return vehicle;
}

export function victimGroupOf(p: AccidentProps): string {
	return victimGroupOfVehicle(p.victim_vehicle);
}

export const VICTIM_FOCUS = [
	{ id: 'toutes', key: null, label: 'Toutes', one: 'victime', many: 'victimes', feminine: true },
	{
		id: 'pieton',
		key: 'Piéton',
		label: 'Piétons',
		one: 'piéton',
		many: 'piétons',
		feminine: false,
	},
	{
		id: 'velo',
		key: 'Vélo / VAE',
		label: 'Cyclistes',
		one: 'cycliste',
		many: 'cyclistes',
		feminine: false,
	},
	{
		id: 'edp',
		key: 'Trottinette / EDP',
		label: 'Trottinettes / EDP',
		one: "usager de trottinette ou d'EDP",
		many: "usagers de trottinette ou d'EDP",
		feminine: false,
	},
	{
		id: '2rm',
		key: '2 roues motorisé',
		label: '2 roues motorisés',
		one: 'usager de deux-roues motorisé',
		many: 'usagers de deux-roues motorisé',
		feminine: false,
	},
	{
		id: 'voiture',
		key: 'Voiture',
		label: 'Voitures',
		one: 'occupant de voiture',
		many: 'occupants de voiture',
		feminine: false,
	},
	{
		id: 'pl',
		key: 'Poids lourd',
		label: 'Poids lourds',
		one: 'occupant de poids lourd',
		many: 'occupants de poids lourd',
		feminine: false,
	},
	{
		id: 'vu',
		key: 'Utilitaire',
		label: 'Utilitaires',
		one: "occupant d'utilitaire",
		many: "occupants d'utilitaire",
		feminine: false,
	},
	{
		id: 'bus',
		key: 'Bus / Tram',
		label: 'Bus / Tram',
		one: 'occupant de bus ou de tram',
		many: 'occupants de bus ou de tram',
		feminine: false,
	},
	{
		id: 'autre',
		key: 'Autre',
		label: 'Autres',
		one: 'autre usager',
		many: 'autres usagers',
		feminine: false,
	},
] as const satisfies readonly {
	id: string;
	key: string | null;
	label: string;
	one: string;
	many: string;
	feminine: boolean;
}[];

export const VICTIM_FOCUS_IDS = VICTIM_FOCUS.map((f) => f.id);

const VICTIM_GROUPS: ChartGroup[] = VICTIM_FOCUS.flatMap((focus) =>
	focus.key === null
		? []
		: [
				{
					key: focus.key,
					label: focus.key,
					color: colorOf(focus.key),
					noun: [focus.one, focus.many] as const,
				},
			],
);
export type VictimFocusId = (typeof VICTIM_FOCUS)[number]['id'];

const AGE_COLORS = ['#84b9f3', '#519ced', '#257de0', '#1757ac', '#0e3d7e'];

function ageGroupOf(p: AccidentProps): string {
	const age = p.age;
	if (age == null || !Number.isFinite(age) || age < 0) return 'inconnu';
	return AGE_BUCKETS.find((b) => age >= b.min && age <= b.max)?.key ?? 'inconnu';
}

export const FLOW_DIMENSIONS = [
	{
		id: 'victime',
		label: 'Type de victime',
		groups: VICTIM_GROUPS,
		of: victimGroupOf,
	},
	{
		id: 'sexe',
		label: 'Sexe',
		groups: [
			{
				key: 'Féminin',
				label: 'Femmes',
				color: '#f47230',
				noun: ['femme', 'femmes'],
				feminine: true,
			},
			{ key: 'Masculin', label: 'Hommes', color: '#257de0', noun: ['homme', 'hommes'] },
			{
				key: '',
				label: 'Sexe non renseigné',
				color: NEUTRAL_LIGHT,
				qualifier: 'de sexe non renseigné',
			},
		],
		of: (p: AccidentProps) => p.sexe_victime,
	},
	{
		id: 'gravite',
		label: 'Gravité',
		groups: GRAVITY_GROUPS,
		of: (p: AccidentProps) => p.gravite,
	},
	{
		id: 'age',
		label: 'Âge',
		groups: [
			...AGE_BUCKETS.map((b, i) => ({
				key: b.key,
				label: `${b.key} ans`,
				color: AGE_COLORS[i],
				qualifier: b.key.endsWith('+') ? `de ${b.min} ans et plus` : `de ${b.min} à ${b.max} ans`,
			})),
			{
				key: 'inconnu',
				label: 'Âge non renseigné',
				color: NEUTRAL_LIGHT,
				qualifier: "d'âge non renseigné",
			},
		],
		of: ageGroupOf,
	},
] as const satisfies readonly {
	id: string;
	label: string;
	groups: ChartGroup[];
	of: (p: AccidentProps) => string;
}[];

export const FLOW_DIMENSION_IDS = FLOW_DIMENSIONS.map((d) => d.id);
export type FlowDimensionId = (typeof FLOW_DIMENSIONS)[number]['id'];
