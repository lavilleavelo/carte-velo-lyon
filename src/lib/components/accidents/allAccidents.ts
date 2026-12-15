import type { Feature, Point } from 'geojson';
import {
	MULTIPLE_VEHICLES,
	SEVERAL_DRIVERS,
	type AccidentProps,
	type GravityKey,
	type VictimVehicle,
} from './types';

type RawVehicle = [catv: number, manv: number, choc: number];
type RawUser = [
	vehicle: number,
	catu: number,
	grav: number,
	sexe: number,
	age: number,
	locp?: number,
	actp?: number,
];
type RawAccident = [
	id: number,
	date: number,
	time: number,
	lng: number,
	lat: number,
	commune: number,
	rue: number,
	numero: string,
	int: number,
	col: number,
	lum: number,
	atm: number,
	surf: number,
	catr: number,
	vma: number,
	agg: number,
	vehicles: RawVehicle[],
	users: RawUser[],
];
type Labels = Record<string, string>;

export type RawAccidents = {
	labels: Record<
		'catv' | 'manv' | 'choc' | 'col' | 'int' | 'lum' | 'atm' | 'surf' | 'catr' | 'agg',
		Labels
	> &
		Partial<Record<'locp' | 'actp', Labels>>;
	communes: string[];
	rues: string[];
	accidents: RawAccident[];
};

export type AccidentFeature = Feature<Point, AccidentProps> & { id: number };
export type AccidentPoint = Feature<Point, { gravite: GravityKey }> & { id: number };

export type AccidentDataset = {
	features: AccidentFeature[];
	veloFeatures: AccidentFeature[];
	points: AccidentPoint[];
	resumeOf: (props: AccidentProps) => string;
};

const GRAVITE: Record<number, GravityKey> = {
	1: 'Indemne',
	2: 'Tué',
	3: 'Blessé hospitalisé',
	4: 'Blessé léger',
};
const SEXE: Record<number, string> = { 1: 'Masculin', 2: 'Féminin' };
const GRAVITY_HEAD: Record<number, string> = {
	2: 'Accident mortel',
	3: 'Accident grave non mortel',
	4: 'Accident léger non mortel',
};
const GRAVITY_SUFFIX: Record<number, string> = {
	1: 'indemne',
	2: 'tué',
	3: 'blessé hospitalisé',
	4: 'blessé léger',
};

const CYCLES = new Set([1, 80, 50, 60]);
const MOTORBIKES = new Set([2, 30, 31, 32, 33, 34, 41, 42, 43]);
const VAN = 10;
const TRUCKS = new Set([13, 14, 15, 16, 17]);
const PUBLIC_TRANSPORT = new Set([37, 38, 39, 40]);
const COLLISION_PRIORITY = [
	'Voiture',
	'Poids lourd',
	'Utilitaire',
	'Bus / Tram',
	'2 roues motorisé',
	'Autre',
	'Piéton',
	'Vélo / VAE',
	'Trottinette / EDP',
];

function victimVehicleOf(catv: number): VictimVehicle {
	if (catv === 1) return 'Vélo';
	if (catv === 80) return 'VAE';
	if (catv === 50) return 'EDPM';
	if (catv === 60) return 'EDP non motorisé';
	if (catv === 7 || catv === 3) return 'Voiture';
	if (TRUCKS.has(catv)) return 'Poids lourd';
	if (catv === VAN) return 'Utilitaire';
	if (PUBLIC_TRANSPORT.has(catv)) return 'Bus / Tram';
	if (MOTORBIKES.has(catv)) return '2 roues motorisé';
	return 'Autre';
}

function collisionGroupOf(catv: number): string {
	if (catv === 1 || catv === 80) return 'Vélo / VAE';
	if (catv === 50 || catv === 60) return 'Trottinette / EDP';
	return victimVehicleOf(catv);
}

function isPedestrian(user: RawUser): boolean {
	return user[1] === 3 || user[1] === 4;
}

function pad2(n: number): string {
	return String(n).padStart(2, '0');
}

export function decodeAccidents(raw: RawAccidents): AccidentDataset {
	const { labels } = raw;
	const vehicleLabel = (catv: number) => labels.catv[catv] ?? 'Véhicule indéterminé';
	const pedestrianNote = (user: RawUser) => {
		const text = [labels.locp?.[user[5] ?? 0], labels.actp?.[user[6] ?? 0]]
			.filter(Boolean)
			.join(', ');
		return text.charAt(0).toUpperCase() + text.slice(1);
	};
	const features: AccidentFeature[] = [];
	const veloFeatures: AccidentFeature[] = [];
	const points: AccidentPoint[] = [];
	const byId = new Map<number, RawAccident>();

	for (const row of raw.accidents) {
		const [id, date, time, lng, lat, commune, rueIndex, numero, int, col] = row;
		const vehicles = row[16];
		const users = row[17];
		byId.set(id, row);

		const year = Math.floor(date / 10000);
		const annee = `${year}-${pad2(Math.floor(date / 100) % 100)}-${pad2(date % 100)}`;
		const heure = time < 0 ? '' : `${pad2(Math.floor(time / 100))}:${pad2(time % 100)}`;
		const rue = raw.rues[rueIndex] ?? '';
		const adresse = [numero, rue].filter(Boolean).join(' ');
		const libelle_commune = raw.communes[commune] ?? '';
		const geometry: Point = { type: 'Point', coordinates: [lng, lat] };
		const hasPedestrian = users.some(isPedestrian);
		const hasCycle = vehicles.some((v) => CYCLES.has(v[0]));
		const groups = vehicles.map((v) => collisionGroupOf(v[0]));
		const vehicleLabels = vehicles.map((v) => vehicleLabel(v[0]));
		const drivers = vehicles.map((_, i) => users.find((u) => u[0] === i && u[1] === 1));
		const pedestrianNotes = users.filter(isPedestrian).map(pedestrianNote).filter(Boolean);

		let tues = 0;
		let hospitalises = 0;
		let blesses_legers = 0;
		let indemnes = 0;
		for (const u of users) {
			if (u[2] === 2) tues += 1;
			else if (u[2] === 3) hospitalises += 1;
			else if (u[2] === 4) blesses_legers += 1;
			else if (u[2] === 1) indemnes += 1;
		}

		for (const user of users) {
			const gravite = GRAVITE[user[2]];
			if (!gravite) continue;
			const pedestrian = isPedestrian(user);
			const own = vehicles[user[0]];
			const reference = own ?? vehicles[0];

			let collision_type: string;
			let other_vehicles: string[];
			let opposing = -1;
			if (pedestrian) {
				other_vehicles = vehicleLabels;
				if (own) {
					collision_type = groups[user[0]];
					opposing = user[0];
				} else if (groups.length > 1) {
					collision_type = MULTIPLE_VEHICLES;
				} else {
					collision_type = groups[0] ?? 'Autre';
					opposing = groups.length - 1;
				}
			} else {
				const others = groups.filter((_, i) => i !== user[0]);
				other_vehicles = vehicleLabels.filter((_, i) => i !== user[0]);
				if (others.length > 1) {
					collision_type = MULTIPLE_VEHICLES;
				} else {
					if (hasPedestrian) others.push('Piéton');
					collision_type =
						others.length === 0
							? 'Seul'
							: (COLLISION_PRIORITY.find((g) => others.includes(g)) ?? 'Autre');
					opposing = groups.findIndex((g, i) => i !== user[0] && g === collision_type);
				}
			}
			let opposing_driver = 'Aucun';
			if (collision_type === MULTIPLE_VEHICLES) opposing_driver = SEVERAL_DRIVERS;
			else if (opposing >= 0)
				opposing_driver = SEXE[drivers[opposing]?.[3] ?? 0] ?? 'Non renseigné';

			const victim_vehicle: VictimVehicle = pedestrian
				? 'Piéton'
				: own
					? victimVehicleOf(own[0])
					: 'Autre';
			const pietons = pedestrian ? [pedestrianNote(user)].filter(Boolean) : pedestrianNotes;

			const feature: AccidentFeature = {
				type: 'Feature',
				id: features.length,
				geometry,
				properties: {
					id_accident: id,
					an: year,
					annee,
					heure,
					adresse,
					rue,
					libelle_commune,
					victime_type: victim_vehicle,
					victim_vehicle,
					categorie: pedestrian ? 'Piéton' : user[1] === 1 ? 'Conducteur' : 'Passager',
					gravite,
					age: user[4] < 0 ? null : user[4],
					sexe_victime: SEXE[user[3]] ?? '',
					resume: '',
					tues,
					hospitalises,
					blesses_legers,
					indemnes,
					collision_type,
					opposing_driver,
					other_vehicles,
					manoeuvre: reference ? (labels.manv[reference[1]] ?? '') : '',
					choc: reference ? (labels.choc[reference[2]] ?? '') : '',
					collision_shape: labels.col[col] ?? '',
					lateral: col === 3,
					intersection: labels.int[int] ?? '',
					at_intersection: int > 1,
					...(pietons.length > 0 && { pietons }),
				},
			};
			features.push(feature);
			points.push({ type: 'Feature', id: feature.id, geometry, properties: { gravite } });
			if (hasCycle && (pedestrian || (own && CYCLES.has(own[0])))) veloFeatures.push(feature);
		}
	}

	function describe(user: RawUser): string {
		const sex = SEXE[user[3]] ?? '';
		const age = user[4] < 0 ? '' : `de ${user[4]} ans `;
		return `1 usager ${sex} ${age}(${GRAVITY_SUFFIX[user[2]] ?? ''})`;
	}

	function resumeOf(props: AccidentProps): string {
		const row = byId.get(props.id_accident);
		if (!row) return '';
		const vehicles = row[16];
		const users = row[17];
		const worst = [2, 3, 4].find((g) => users.some((u) => u[2] === g));
		const intro = [
			(worst && GRAVITY_HEAD[worst]) || 'Accident corporel',
			labels.agg[row[15]],
			labels.int[row[8]],
			labels.lum[row[10]],
		]
			.filter(Boolean)
			.join(', ');
		const atm = labels.atm[row[11]];
		const surf = labels.surf[row[12]];
		const meteo = atm
			? `, avec une météo ${atm}${surf ? ` et une surface chaussée : ${surf}` : ''}.`
			: '.';
		const road = labels.catr[row[13]] ?? '';
		const vma = row[14] > 0 ? ` (VMA à ${row[14]})` : '';

		const sentences = vehicles.map((vehicle, index) => {
			const drivers = users.filter((u) => u[0] === index && u[1] === 1);
			const passengers = users.filter((u) => u[0] === index && u[1] === 2);
			const pedestrians = users.filter((u) => u[0] === index && isPedestrian(u));
			let sentence = `1 ${vehicleLabel(vehicle[0])}${road ? ` circulant sur ${road}${vma}` : ''}`;
			sentence += drivers.length
				? ` conduit par ${drivers.map(describe).join(' et ')}`
				: ' (conducteur non renseigné)';
			if (passengers.length) sentence += ` avec ${passengers.length} passager(s)`;
			if (pedestrians.length) {
				const list = pedestrians
					.map((p) =>
						[SEXE[p[3]], p[4] < 0 ? '' : `${p[4]} ans`, GRAVITY_SUFFIX[p[2]]]
							.filter(Boolean)
							.join(' '),
					)
					.join(', ');
				sentence += ` heurte ${pedestrians.length} piéton(s) (${list})`;
			}
			return sentence;
		});

		return `${intro}${meteo} ${sentences.join('. ')}`.replace(/\s+/g, ' ').trim();
	}

	return { features, veloFeatures, points, resumeOf };
}
