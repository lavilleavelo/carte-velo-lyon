#!/usr/bin/env node
// Build src/lib/data/accidents-velo.json and src/lib/data/accidents-tous.json
// from the official BAAC dataset on data.gouv.fr.
//
//   https://www.data.gouv.fr/datasets/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2025
//
// accidents-velo.json is a GeoJSON FeatureCollection of bicycle-involved
// accidents whose commune INSEE code is in the carte-velo-lyon perimeter
// (Métropole de Lyon + Lyon arrondissements). accidents-tous.json holds every
// accident of the same perimeter as compact rows of BAAC codes, decoded by
// src/lib/components/accidents/allAccidents.ts.
//
// Usage:
//   pnpm accidents:build                # all configured years
//   pnpm accidents:build --refresh      # re-download cached CSVs
//   pnpm accidents:build --years=2023,2024
//
// CSVs are cached in scripts/.cache/baac/ to avoid re-downloading on iteration.

import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { parse } from '@std/csv/parse';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CACHE_DIR = resolve(__dirname, '.cache/baac');
const COMMUNE_INDEX = resolve(ROOT, 'src/lib/data/communes/_index.json');
const OUT_PATH = resolve(ROOT, 'src/lib/data/accidents-velo.json');
const OUT_ALL_PATH = resolve(ROOT, 'src/lib/data/accidents-tous.json');
const OUT_FRANCE_PATH = resolve(ROOT, 'src/lib/data/accidents-france.json');

const args = process.argv.slice(2);
const refresh = args.includes('--refresh');
const yearsArg = args.find((a) => a.startsWith('--years='));
const YEARS = yearsArg
	? yearsArg
			.slice('--years='.length)
			.split(',')
			.map((s) => Number(s.trim()))
			.filter((n) => Number.isFinite(n))
	: [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];

// Resource URLs sourced from the data.gouv.fr API on 2026-04-29.
const RESOURCES = {
	2017: {
		caract:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20180927-111012/caracteristiques-2017.csv',
		lieux:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20180927-111131/lieux-2017.csv',
		usagers:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20180927-111153/usagers-2017.csv',
		vehicules:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20191104-164430/vehicules-2017.csv',
	},
	2018: {
		caract:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20191014-111741/caracteristiques-2018.csv',
		lieux:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20191014-112036/lieux-2018.csv',
		usagers:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20191014-112100/usagers-2018.csv',
		vehicules:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20191014-112113/vehicules-2018.csv',
	},
	2019: {
		caract:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20201105-104400/caracteristiques-2019.csv',
		lieux:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20201105-104338/lieux-2019.csv',
		usagers:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20201105-104232/usagers-2019.csv',
		vehicules:
			'https://static.data.gouv.fr/resources/base-de-donnees-accidents-corporels-de-la-circulation/20201105-104310/vehicules-2019.csv',
	},
	2020: {
		caract:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2019/20211110-111202/caracteristiques-2020.csv',
		lieux:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2019/20211110-111603/lieux-2020.csv',
		usagers:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2019/20211110-111817/usagers-2020.csv',
		vehicules:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2019/20211110-111722/vehicules-2020.csv',
	},
	2021: {
		caract:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2020/20221024-113743/carcteristiques-2021.csv',
		lieux:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2020/20221024-113901/lieux-2021.csv',
		usagers:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2022/20231009-140337/usagers-2021.csv',
		vehicules:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2020/20221024-113925/vehicules-2021.csv',
	},
	2022: {
		caract:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2021/20231005-093927/carcteristiques-2022.csv',
		lieux:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2021/20231005-094112/lieux-2022.csv',
		usagers:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2021/20231005-094229/usagers-2022.csv',
		vehicules:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2021/20231005-094147/vehicules-2022.csv',
	},
	2023: {
		caract:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2023/20241028-103125/caract-2023.csv',
		lieux:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2023/20241023-153219/lieux-2023.csv',
		usagers:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2023/20241023-153328/usagers-2023.csv',
		vehicules:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2023/20241023-153253/vehicules-2023.csv',
	},
	2024: {
		caract:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2024/20251021-115900/caract-2024.csv',
		lieux:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2024/20251021-115812/lieux-2024.csv',
		usagers:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2024/20251021-115506/usagers-2024.csv',
		vehicules:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2024/20251107-100240/vehicules-2024.csv',
	},
	2025: {
		caract:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2025/20261030-141517/caract-2025.csv',
		lieux:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2025/20261030-141502/lieux-2025.csv',
		usagers:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2025/20261030-141441/usagers-2025.csv',
		vehicules:
			'https://static.data.gouv.fr/resources/bases-de-donnees-annuelles-des-accidents-corporels-de-la-circulation-routiere-annees-de-2005-a-2025/20261201-160555/vehicules-2025.csv',
	},
};

// BAAC enums (subset used in resume + UI mapping)
const GRAVITE = { 1: 'Indemne', 2: 'Tué', 3: 'Blessé hospitalisé', 4: 'Blessé léger' };
const SEXE = { 1: 'Masculin', 2: 'Féminin' };
const AGG = { 1: 'Hors agglomération', 2: 'En agglomération' };
const LUM = {
	1: 'Plein jour',
	2: 'Crépuscule ou aube',
	3: 'Nuit sans éclairage public',
	4: 'Nuit avec éclairage public non allumé',
	5: 'Nuit avec éclairage public allumé',
};

const ATM = {
	1: 'Normale',
	2: 'Pluie légère',
	3: 'Pluie forte',
	4: 'Neige - grêle',
	5: 'Brouillard - fumée',
	6: 'Vent fort - tempête',
	7: 'Temps éblouissant',
	8: 'Temps couvert',
	9: 'Autre',
};

const SURF = {
	1: 'Normale',
	2: 'Mouillée',
	3: 'Flaques',
	4: 'Inondée',
	5: 'Enneigée',
	6: 'Boue',
	7: 'Verglacée',
	8: 'Corps gras - huile',
	9: 'Autre',
};

const INT = {
	1: 'Hors intersection',
	2: 'Intersection en X',
	3: 'Intersection en T',
	4: 'Intersection en Y',
	5: 'Intersection à plus de 4 branches',
	6: 'Giratoire',
	7: 'Place',
	8: 'Passage à niveau',
	9: 'Autre intersection',
};

const CATR = {
	1: 'Autoroute',
	2: 'Route Nationale',
	3: 'Route Départementale',
	4: 'Voie Communale',
	5: 'Hors réseau public',
	6: 'Parc de stationnement ouvert à la circulation publique',
	7: 'Routes de métropole urbaine',
	9: 'Autre',
};

// Friendly French labels (shown in popups). The original BAAC jargon ("VL seul",
// "PL seul", etc.) is intentionally simplified: "seul" in BAAC just means "not
// towing", which is rarely interesting to a non-expert reader.
const CATV = {
	0: 'Véhicule indéterminé',
	1: 'Vélo',
	2: 'Cyclomoteur',
	3: 'Voiturette',
	7: 'Voiture',
	10: 'Véhicule utilitaire',
	13: 'Camion (3,5 - 7,5 T)',
	14: 'Camion (> 7,5 T)',
	15: 'Camion avec remorque',
	16: 'Tracteur routier',
	17: 'Semi-remorque',
	20: 'Engin spécial',
	21: 'Tracteur agricole',
	30: 'Scooter (< 50cm³)',
	31: 'Moto (50 - 125cm³)',
	32: 'Scooter (50 - 125cm³)',
	33: 'Moto (> 125cm³)',
	34: 'Scooter (> 125cm³)',
	35: 'Quad léger',
	36: 'Quad lourd',
	37: 'Bus',
	38: 'Autocar',
	39: 'Train',
	40: 'Tramway',
	41: '3 roues motorisé (< 50cm³)',
	42: '3 roues motorisé (50 - 125cm³)',
	43: '3 roues motorisé (> 125cm³)',
	50: 'EDPM',
	60: 'EDP non motorisé',
	80: 'Vélo électrique (VAE)',
	99: 'Autre véhicule',
};

const GRAV_SUFFIX = {
	2: 'tué',
	3: 'blessé hospitalisé',
	4: 'blessé léger',
	1: 'indemne',
};

// BAAC `manv` (manoeuvre principale avant l'accident) codes from the 2019+ codebook.
// Pre-2019 files use the same codes 1-26.
const MANV = {
	1: 'Sans changement de direction',
	2: 'Même sens, même file',
	3: 'Entre 2 files',
	4: 'En marche arrière',
	5: 'À contresens',
	6: 'En franchissant le terre-plein central',
	7: 'Dans le couloir bus, même sens',
	8: 'Dans le couloir bus, sens inverse',
	9: 'En s’insérant',
	10: 'En faisant demi-tour',
	11: 'Changement de file à gauche',
	12: 'Changement de file à droite',
	13: 'Déporté à gauche',
	14: 'Déporté à droite',
	15: 'Tournant à gauche',
	16: 'Tournant à droite',
	17: 'Dépassant à gauche',
	18: 'Dépassant à droite',
	19: 'Traversant la chaussée',
	20: 'Manœuvre de stationnement',
	21: 'Manœuvre d’évitement',
	22: 'Ouverture de porte',
	23: 'Arrêté (hors stationnement)',
	24: 'En stationnement',
	25: 'Circulant sur trottoir',
	26: 'Autre manœuvre',
};

// BAAC `choc` (point de choc initial sur le véhicule victime) codes.
const CHOC = {
	1: 'Avant',
	2: 'Avant droit',
	3: 'Avant gauche',
	4: 'Arrière',
	5: 'Arrière droit',
	6: 'Arrière gauche',
	7: 'Côté droit',
	8: 'Côté gauche',
	9: 'Chocs multiples (carambolage)',
};

const LOCP = {
	1: 'Sur la chaussée, à plus de 50 m d’un passage piéton',
	2: 'Sur la chaussée, à moins de 50 m d’un passage piéton',
	3: 'Sur un passage piéton sans feux',
	4: 'Sur un passage piéton avec feux',
	5: 'Sur le trottoir',
	6: 'Sur l’accotement',
	7: 'Sur un refuge ou une bande d’arrêt d’urgence',
	8: 'Sur une contre-allée',
};

const ACTP = {
	1: 'se déplaçant dans le sens du véhicule',
	2: 'se déplaçant en sens inverse du véhicule',
	3: 'traversant',
	4: 'masqué',
	5: 'jouant ou courant',
	6: 'avec un animal',
	10: 'montant ou descendant d’un véhicule',
};

// BAAC `col` (type de collision, accident-level).
const COL = {
	1: 'Frontale',
	2: 'Par l’arrière',
	3: 'Par le côté',
	4: 'En chaîne',
	5: 'Collisions multiples',
	6: 'Autre',
	7: 'Sans collision',
};

const GRAV_HEAD = {
	2: 'Accident mortel',
	3: 'Accident grave non mortel',
	4: 'Accident léger non mortel',
};

async function ensureFile(url, dest) {
	if (!refresh) {
		try {
			await stat(dest);
			return dest;
		} catch {}
	}
	process.stdout.write(`  ↓ ${url.split('/').pop()} ... `);
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
	await mkdir(dirname(dest), { recursive: true });
	await pipeline(res.body, createWriteStream(dest));
	console.log('done');
	return dest;
}

function detectSeparator(headerLine) {
	return headerLine.includes(';') ? ';' : ',';
}

async function loadCsv(path) {
	// Pre-2019 BAAC files are Latin1 / windows-1252; 2019+ are UTF-8.
	const buf = await readFile(path);
	let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
	if (text.includes('�')) {
		text = new TextDecoder('windows-1252').decode(buf);
	}
	const firstLine = text.split(/\r?\n/, 1)[0];
	const separator = detectSeparator(firstLine);
	const rows = parse(text, { skipFirstRow: true, separator, strip: true });
	// 2022 caract renamed Num_Acc → Accident_Id; normalize so downstream lookups work.
	for (const row of rows) {
		if (row.Accident_Id && !row.Num_Acc) row.Num_Acc = row.Accident_Id;
	}
	return rows;
}

// Pre-2019 dep is "690", post-2019 is "069".  Normalize to canonical INSEE 2-char.
function normalizeDep(rawDep) {
	if (rawDep == null) return '';
	const d = String(rawDep).trim();
	if (!d) {
		return '';
	}

	// Corsica: "201" → "2A", "202" → "2B"
	if (d === '201' || d === '2A') return '2A';
	if (d === '202' || d === '2B') return '2B';
	if (d.length === 3 && d.startsWith('0')) return d.slice(1); // "069" → "69"
	if (d.length === 3 && d.endsWith('0') && /^\d{3}$/.test(d)) return d.slice(0, 2); // "690" → "69"
	if (d.length === 2) return d;
	if (d.length === 1) return '0' + d;
	return d;
}

// Pre-2019: com is 3 last digits.  Post-2019: full 5-char INSEE.
function normalizeCom(rawCom, dep) {
	if (rawCom == null) return '';
	const c = String(rawCom).trim();
	if (!c) return '';
	if (c.length === 5) return c;
	const padded = c.padStart(3, '0');
	return dep + padded;
}

function normalizeCoord(rawLat, rawLong) {
	if (rawLat == null || rawLong == null) return null;
	const cleanLat = String(rawLat).trim();
	const cleanLong = String(rawLong).trim();
	if (!cleanLat || !cleanLong || cleanLat === '0' || cleanLong === '0') return null;

	// 2019+ format: "47,56277000" decimal with comma
	if (cleanLat.includes(',') || cleanLat.includes('.')) {
		const lat = Number(cleanLat.replace(',', '.'));
		const lng = Number(cleanLong.replace(',', '.'));
		if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
		if (lat === 0 && lng === 0) return null;
		return [lng, lat];
	}

	// Pre-2019 format: integer string scaled by 1e5, optional sign for South / West.
	// E.g. "5051326" → 50.51326, "0292191" → 02.92191
	const sign = (s) => (s.startsWith('-') ? -1 : 1);
	const digits = (s) => s.replace(/^[-+]/, '');
	const latNum = (Number(digits(cleanLat)) / 1e5) * sign(cleanLat);
	const lngNum = (Number(digits(cleanLong)) / 1e5) * sign(cleanLong);
	if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null;
	if (latNum === 0 && lngNum === 0) return null;
	return [lngNum, latNum];
}

function pad2(n) {
	return String(n).padStart(2, '0');
}

function isoDate(year, mois, jour) {
	const m = Number(mois);
	const d = Number(jour);
	if (!Number.isFinite(m) || !Number.isFinite(d)) return '';
	return `${year}-${pad2(m)}-${pad2(d)}`;
}

function buildResume({ caract, lieu, vehicles, usagers, focusUsager, focusVehicle }) {
	const grav = Number(focusUsager.grav);
	const head = GRAV_HEAD[grav] || 'Accident corporel';
	const aggLabel = AGG[Number(caract.agg)] || '';
	const intLabel = INT[Number(caract.int)] || '';
	const lumLabel = LUM[Number(caract.lum)] || '';
	const atmLabel = ATM[Number(caract.atm)] || '';
	const surfLabel = SURF[Number(lieu?.surf)] || '';

	const intro = [head, aggLabel, intLabel, lumLabel].filter(Boolean).join(', ');
	const meteo = atmLabel
		? `, avec une météo ${atmLabel}${surfLabel ? ` et une surface chaussée : ${surfLabel}` : ''}.`
		: '.';

	// One sentence per vehicle: "1 Bicyclette circulant sur Voie Communale (VMA à 30) conduit par 1 usager Masculin de 22 ans (BL)..."
	const sentences = [];
	for (const v of vehicles) {
		const catv = Number(v.catv);
		const catvLabel = CATV[catv] || `Véhicule (${catv})`;
		const catr = Number(lieu?.catr);
		const catrLabel = CATR[catr] || '';
		const vma = lieu?.vma && Number(lieu.vma) > 0 ? ` (VMA à ${Number(lieu.vma)})` : '';
		const conducteurs = usagers.filter((u) => u.num_veh === v.num_veh && Number(u.catu) === 1);
		const passagers = usagers.filter((u) => u.num_veh === v.num_veh && Number(u.catu) === 2);
		const pietons = usagers.filter((u) => Number(u.catu) === 3);

		const conductorPart = conducteurs.length
			? conducteurs
					.map((u) => {
						const sex = SEXE[Number(u.sexe ?? u.sex)] || '';
						const age = ageFromYear(u.an_nais, caract.year);
						const ageStr = age != null ? `de ${age} ans ` : '';
						const suffix = GRAV_SUFFIX[Number(u.grav)] || '';
						return `1 usager ${sex} ${ageStr}(${suffix})`;
					})
					.join(' et ')
			: '';
		const passengerPart = passagers.length ? ` avec ${passagers.length} passager(s)` : '';
		let sentence = `1 ${catvLabel} circulant sur ${catrLabel}${vma} conduit par ${conductorPart}${passengerPart}`;

		if (pietons.length && v === focusVehicle) {
			const pieton = pietons
				.map((p) => {
					const sex = SEXE[Number(p.sexe ?? p.sex)] || '';
					const age = ageFromYear(p.an_nais, caract.year);
					const suffix = GRAV_SUFFIX[Number(p.grav)] || '';
					return `${sex}${age != null ? ` ${age} ans` : ''} ${suffix}`;
				})
				.join(', ');
			sentence += `  heurte ${pietons.length} piéton(s) (${pieton})`;
		}
		sentences.push(sentence);
	}

	return `${intro}${meteo} ${sentences.join('. ')}`.replace(/\s+/g, ' ').trim() + '  ';
}

// BAAC stores addresses inconsistently: fixed-width caps with trailing
// suffix codes ("MORELLET (R )"), inverted forms ("HUILES (PLACE AUX)"),
// or modern title case ("Allée des Tilleuls").  Normalize them all to a
// French-styled "Type De Particule Nom" form.
const STREET_TYPE_MAP = {
	R: 'Rue',
	RUE: 'Rue',
	RU: 'Ruelle',
	RUELLE: 'Ruelle',
	AV: 'Avenue',
	AVE: 'Avenue',
	AVENUE: 'Avenue',
	BD: 'Boulevard',
	BLD: 'Boulevard',
	BOULEVARD: 'Boulevard',
	PL: 'Place',
	PLACE: 'Place',
	IMP: 'Impasse',
	IMPASSE: 'Impasse',
	CH: 'Chemin',
	CHM: 'Chemin',
	CHEM: 'Chemin',
	CHEMIN: 'Chemin',
	AL: 'Allée',
	ALL: 'Allée',
	ALLEE: 'Allée',
	PAS: 'Passage',
	PASSAGE: 'Passage',
	Q: 'Quai',
	QU: 'Quai',
	QUAI: 'Quai',
	CR: 'Cours',
	CO: 'Cours',
	CRS: 'Cours',
	COURS: 'Cours',
	RO: 'Route',
	RTE: 'Route',
	ROUTE: 'Route',
	SQ: 'Square',
	SQUARE: 'Square',
	RP: 'Rond-point',
	RDPT: 'Rond-point',
	'ROND-POINT': 'Rond-point',
	'ROND POINT': 'Rond-point',
	ROCADE: 'Rocade',
	PT: 'Pont',
	PONT: 'Pont',
	TUNNEL: 'Tunnel',
	CHAUSSEE: 'Chaussée',
	VO: 'Voie',
	VOIE: 'Voie',
	CARREFOUR: 'Carrefour',
	CITE: 'Cité',
	MO: 'Montée',
	MTE: 'Montée',
	MONT: 'Montée',
	MONTEE: 'Montée',
	VC: 'Voie Communale',
	GR: 'Grande Rue',
	'GRANDE RUE': 'Grande Rue',
	'PETITE RUE': 'Petite Rue',
	TR: 'Traverse',
	TRAVERSE: 'Traverse',
	VLA: 'Villa',
	VILLA: 'Villa',
	PROMENADE: 'Promenade',
	ESPLANADE: 'Esplanade',
};

const LOWERCASE_PARTICLES = new Set([
	'de',
	'du',
	'des',
	'la',
	'le',
	'les',
	'l',
	'd',
	'à',
	'au',
	'aux',
	'et',
	'sur',
	'sous',
	'en',
	'lès',
]);

const ROMAN_NUMERAL = /^(?=[ivx]{2,}$)x{0,3}(ix|iv|v?i{0,3})$/;

function stripDiacritics(s) {
	return s.normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function typeKeyOf(words) {
	return stripDiacritics(words.join(' ')).toUpperCase().replace(/[.,]/g, '');
}

function titleCaseFr(s) {
	const lower = s.toLowerCase();
	return lower.replace(/[\p{L}]+/gu, (word, offset) => {
		if (offset > 0 && (LOWERCASE_PARTICLES.has(word) || /\d/.test(lower[offset - 1]))) return word;
		if (ROMAN_NUMERAL.test(word)) return word.toUpperCase();
		if (word === 'st') return 'Saint';
		if (word === 'ste') return 'Sainte';
		return word.charAt(0).toUpperCase() + word.slice(1);
	});
}

function isParticleWord(w) {
	return LOWERCASE_PARTICLES.has(w.toLowerCase().replace(/['’]$/, ''));
}

function matchLeadingType(words) {
	for (const n of [2, 1]) {
		if (words.length < n) continue;
		const expanded = STREET_TYPE_MAP[typeKeyOf(words.slice(0, n))];
		if (expanded) return { type: expanded, rest: words.slice(n) };
	}
	return null;
}

function parseAddress(raw, year) {
	const empty = {
		number: '',
		type: '',
		particles: '',
		name: '',
		truncated: false,
		inverted: false,
	};
	if (raw == null) return empty;
	const rawStr = String(raw);
	let s = rawStr
		.replace(/\s+/g, ' ')
		.replace(/’/g, "'")
		.replace(/\b([dl])'(?=\p{L})/giu, "$1' ")
		.trim();

	// Strip BAAC placeholder punctuation prefix (e.g. "., Antonin Perrin (R")
	s = s.replace(/^[.,\s]+/, '').trim();
	s = s.replace(/\s+-\s+.*$/, '').trim();
	if (!s) return empty;

	let truncated = year <= 2018 && rawStr.length >= 24;

	// Optional leading street number with bis/ter (pre-2019 format "01, Name")
	let number = '';
	const numMatch = s.match(/^(\d+\s*(?:bis|ter|quater|[a-z])?)\s*,\s*/i);
	if (numMatch) {
		number = numMatch[1];
		s = s.slice(numMatch[0].length);
	} else {
		const m = s.match(/^(\d+\s?(?:bis|ter|quater|[a-z])?)\s+(.*)$/i);
		if (m && matchLeadingType(m[2].split(' '))) {
			number = m[1];
			s = m[2];
		}
	}

	// Inverted form: "NAME (TYPE PARTICLES)".  Several variants in the wild:
	//   - close paren may be missing ("Antonin Perrin (R")
	//   - multiple parens ("Forts (des) (Mo)")
	//   - parens with only particles ("Etats Unis (des)")
	let type = '';
	let particles = '';
	let given = '';
	let inverted = false;
	for (const m of s.matchAll(/\(([^)]*)(\)?)/g)) {
		const words = m[1].trim().split(/\s+/).filter(Boolean);
		const closed = m[2] === ')';
		if (!closed) truncated = true;
		if (words.length === 0) continue;
		const key = typeKeyOf(words.slice(0, 1));
		const expanded = STREET_TYPE_MAP[key];
		const trusted = closed || (key.length >= 2 && key !== 'RU');
		if (expanded && trusted && words.slice(1).every(isParticleWord)) {
			type = expanded;
			if (words.length > 1) particles = words.slice(1).join(' ').toLowerCase();
		} else if (words.every(isParticleWord)) {
			particles = words.join(' ').toLowerCase();
			inverted = true;
		} else if (closed && !expanded && words.every((w) => /^\p{L}{3,}$/u.test(w))) {
			given = words.join(' ');
		}
	}
	s = s
		.replace(/\([^)]*\)?/g, ' ')
		.replace(/\s+/g, ' ')
		.replace(/[.,\s]+$/, '')
		.trim();

	let words = s.split(' ').filter(Boolean);
	const leading = matchLeadingType(words);
	if (leading && (!type || leading.type === type)) {
		type = leading.type;
		words = leading.rest;
	} else if (!type && words.length > 1 && s === s.toUpperCase()) {
		const last = words[words.length - 1];
		const expanded = last.length <= 3 ? STREET_TYPE_MAP[typeKeyOf([last])] : undefined;
		if (expanded) {
			type = expanded;
			words = words.slice(0, -1);
		}
	}

	const roadNumber = words.join(' ').match(/^(?:r\.?d\.?|d|d[ée]partementale)\s*(\d+)\b/i);
	if (roadNumber && (!type || type === 'Route')) return { ...empty, name: `D${roadNumber[1]}` };

	if (!particles) {
		const run = [];
		while (words.length > 1 && isParticleWord(words[0])) run.push(words.shift());
		particles = run.join(' ');
		if (particles === particles.toUpperCase()) particles = particles.toLowerCase();
	}

	let name = [given, ...words].filter(Boolean).join(' ');
	if (name === name.toUpperCase() || name === name.toLowerCase()) name = titleCaseFr(name);
	else name = name.charAt(0).toUpperCase() + name.slice(1);

	return {
		number: number.replace(/\s+/g, ' '),
		type,
		particles,
		name,
		truncated,
		inverted,
	};
}

function joinStreet({ type, particles, name, inverted }) {
	const parts = type || !inverted ? [type, particles, name] : [name];
	const s = parts
		.filter(Boolean)
		.join(' ')
		.replace(/\b([dl])'\s+/gi, "$1'");
	return s.charAt(0).toUpperCase() + s.slice(1);
}

function streetKey(s) {
	return stripDiacritics(s)
		.toLowerCase()
		.replace(/[-'.]/g, ' ')
		.replace(/\bst\b/g, 'saint')
		.replace(/\bste\b/g, 'sainte')
		.replace(/\s+/g, ' ')
		.trim();
}

function cityOf(communeName) {
	return communeName.replace(/ \d+er? Arrondissement$/, '');
}

function distanceMeters(a, b) {
	const rad = Math.PI / 180;
	const x = (b[0] - a[0]) * rad * Math.cos(((a[1] + b[1]) / 2) * rad);
	const y = (b[1] - a[1]) * rad;
	return Math.sqrt(x * x + y * y) * 6371000;
}

const TYPE_MATCH_MAX_METERS = 300;

function canonicalizeStreets(entries) {
	const byCity = new Map();
	for (const e of entries) {
		e.core = streetKey(e.name) || streetKey(e.type);
		e.typeKey = streetKey(e.type);
		const list = byCity.get(e.city) ?? [];
		list.push(e);
		byCity.set(e.city, list);
	}

	for (const list of byCity.values()) {
		const fullCores = new Set(list.filter((e) => !e.truncated).map((e) => e.core));
		for (const e of list) {
			if (!e.truncated || fullCores.has(e.core) || e.core.length < 8) continue;
			const matches = [...fullCores].filter((c) => c.startsWith(e.core));
			if (matches.length === 1) e.core = matches[0];
		}

		const byCore = new Map();
		for (const e of list) {
			const group = byCore.get(e.core) ?? [];
			group.push(e);
			byCore.set(e.core, group);
		}

		for (const group of byCore.values()) {
			const typed = group.filter((e) => e.typeKey);
			const typeKeys = new Set(typed.map((e) => e.typeKey));
			const dominantType = [...typeKeys].find(
				(key) => typed.filter((e) => e.typeKey === key).length >= typed.length * 0.9,
			);
			for (const e of group) {
				if (e.typeKey || typed.length === 0) continue;
				if (typeKeys.size === 1) {
					e.typeKey = typed[0].typeKey;
					continue;
				}
				let best = null;
				let bestDistance = TYPE_MATCH_MAX_METERS;
				for (const t of typed) {
					const d = distanceMeters(e.coords, t.coords);
					if (d <= bestDistance) {
						best = t;
						bestDistance = d;
					}
				}
				if (best) e.typeKey = best.typeKey;
				else if (dominantType) e.typeKey = dominantType;
			}

			const byType = new Map();
			for (const e of group) {
				const sub = byType.get(e.typeKey) ?? [];
				sub.push(e);
				byType.set(e.typeKey, sub);
			}
			for (const [typeKey, sub] of byType) {
				const labels = new Map();
				for (const e of sub) {
					if (streetKey(e.type) !== typeKey || streetKey(e.name) !== e.core) continue;
					const label = joinStreet(e);
					const score = labels.get(label) ?? { modern: 0, count: 0 };
					score.count += 1;
					if (e.year >= 2022) score.modern += 1;
					labels.set(label, score);
				}
				const ranked = [...labels.entries()].sort(
					(a, b) =>
						b[1].modern - a[1].modern || b[1].count - a[1].count || a[0].localeCompare(b[0]),
				);
				const rue = ranked.length ? ranked[0][0] : joinStreet(sub[0]);
				for (const e of sub) e.rue = rue;
			}
		}
	}

	const out = new Map();
	for (const e of entries) {
		out.set(e.id, { rue: e.rue, adresse: [e.number, e.rue].filter(Boolean).join(' ') });
	}
	return out;
}

function normalizeHour(rawHrmn) {
	const s = String(rawHrmn ?? '').trim();
	if (!s) return '';
	const m = s.match(/^(\d{1,2}):(\d{2})$/);
	const [h, min] = m
		? [Number(m[1]), Number(m[2])]
		: /^\d{1,4}$/.test(s)
			? [Math.floor(Number(s) / 100), Number(s) % 100]
			: [NaN, NaN];
	if (!(h >= 0 && h <= 23 && min >= 0 && min <= 59)) return '';
	return `${pad2(h)}:${pad2(min)}`;
}

function code(raw) {
	const n = Number(String(raw ?? '').trim());
	return Number.isInteger(n) && n > 0 ? n : 0;
}

function actionCode(raw) {
	const value = String(raw ?? '')
		.trim()
		.toUpperCase();
	if (value === 'A') return 10;
	if (value === 'B') return 11;
	return code(value);
}

function isPedestrian(usager) {
	const catu = Number(usager.catu);
	return catu === 3 || catu === 4;
}

function pedestrianNote(usager) {
	const text = [LOCP[code(usager.locp)], ACTP[actionCode(usager.actp)]].filter(Boolean).join(', ');
	return text.charAt(0).toUpperCase() + text.slice(1);
}

function compactAccident({ id, caract, lieu, coords, heure, commune, vehicles, usagers }) {
	const vehicleIndex = new Map(vehicles.map((v, i) => [v.num_veh, i]));
	return [
		id,
		caract.year * 10000 + code(caract.mois) * 100 + code(caract.jour),
		heure ? Number(heure.replace(':', '')) : -1,
		Number(coords[0].toFixed(5)),
		Number(coords[1].toFixed(5)),
		commune,
		0,
		'',
		code(caract.int),
		code(caract.col),
		code(caract.lum),
		code(caract.atm),
		code(lieu?.surf),
		code(lieu?.catr),
		code(lieu?.vma),
		code(caract.agg),
		vehicles.map((v) => [code(v.catv), code(v.manv), code(v.choc)]),
		usagers.map((u) => {
			const row = [
				vehicleIndex.get(u.num_veh) ?? -1,
				code(u.catu),
				code(u.grav),
				code(u.sexe ?? u.sex),
				ageFromYear(u.an_nais, caract.year) ?? -1,
			];
			const locp = code(u.locp);
			const actp = actionCode(u.actp);
			if (isPedestrian(u) && (locp || actp)) row.push(locp, actp);
			return row;
		}),
	];
}

function ageFromYear(an_nais, accidentYear) {
	const n = Number(String(an_nais ?? '').trim());
	if (!Number.isFinite(n) || n < 1900) return null;
	return accidentYear - n;
}

const MULTIPLE_VEHICLES = 'Plusieurs véhicules';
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

function collisionGroupOf(catv) {
	const c = Number(catv);
	if (c === 1 || c === 80) return 'Vélo / VAE';
	if (c === 50 || c === 60) return 'Trottinette / EDP';
	if (c === 7 || c === 3) return 'Voiture';
	if (c >= 13 && c <= 17) return 'Poids lourd';
	if (c === 10) return 'Utilitaire';
	if (c >= 37 && c <= 40) return 'Bus / Tram';
	if (c === 2 || (c >= 30 && c <= 34) || (c >= 41 && c <= 43)) return '2 roues motorisé';
	return 'Autre';
}

function deriveCollision(accVehicles, accUsagers, victim) {
	const label = (v) => CATV[Number(v.catv)] || `Véhicule (${v.catv})`;
	const own = accVehicles.find((v) => v.num_veh === victim.num_veh);
	if (isPedestrian(victim)) {
		const otherLabels = accVehicles.map(label);
		if (own) return { type: collisionGroupOf(own.catv), otherLabels };
		if (accVehicles.length > 1) return { type: MULTIPLE_VEHICLES, otherLabels };
		const only = accVehicles[0];
		return { type: only ? collisionGroupOf(only.catv) : 'Autre', otherLabels };
	}
	const others = accVehicles.filter((v) => v !== own);
	const otherLabels = others.map(label);
	if (others.length > 1) return { type: MULTIPLE_VEHICLES, otherLabels };
	const groups = others.map((v) => collisionGroupOf(v.catv));
	if (accUsagers.some(isPedestrian)) groups.push('Piéton');
	const type =
		groups.length === 0 ? 'Seul' : (COLLISION_PRIORITY.find((g) => groups.includes(g)) ?? 'Autre');
	return { type, otherLabels };
}

const FRANCE_VICTIMS = [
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
const FRANCE_COLLISIONS = [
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
];
const FRANCE_GRAVITIES = ['Tué', 'Blessé hospitalisé', 'Blessé léger', 'Indemne'];
const CYCLE_CATV = new Set([1, 80, 50, 60]);
const FRANCE_YEAR_SIZE =
	2 * FRANCE_VICTIMS.length * FRANCE_COLLISIONS.length * FRANCE_GRAVITIES.length;

function victimVehicleOf(catv) {
	const c = Number(catv);
	if (c === 1) return 'Vélo';
	if (c === 80) return 'VAE';
	if (c === 50) return 'EDPM';
	if (c === 60) return 'EDP non motorisé';
	return collisionGroupOf(c);
}

function groupByAccident(rows) {
	const byAccident = new Map();
	for (const row of rows) {
		const list = byAccident.get(row.Num_Acc);
		if (list) list.push(row);
		else byAccident.set(row.Num_Acc, [row]);
	}
	return byAccident;
}

function tallyFrance(vehicules, usagers) {
	const counts = new Array(FRANCE_YEAR_SIZE).fill(0);
	const vehiclesByAcc = groupByAccident(vehicules);
	for (const [numAcc, accUsagers] of groupByAccident(usagers)) {
		const accVehicles = vehiclesByAcc.get(numAcc) ?? [];
		const cycle = accVehicles.some((v) => CYCLE_CATV.has(Number(v.catv))) ? 1 : 0;
		for (const u of accUsagers) {
			const gravity = FRANCE_GRAVITIES.indexOf(GRAVITE[Number(u.grav)]);
			if (gravity < 0) continue;
			const own = accVehicles.find((v) => v.num_veh === u.num_veh);
			const victimLabel = isPedestrian(u) ? 'Piéton' : own ? victimVehicleOf(own.catv) : 'Autre';
			const victim = FRANCE_VICTIMS.indexOf(victimLabel);
			const collision = FRANCE_COLLISIONS.indexOf(deriveCollision(accVehicles, accUsagers, u).type);
			if (victim < 0 || collision < 0) continue;
			const index =
				((cycle * FRANCE_VICTIMS.length + victim) * FRANCE_COLLISIONS.length + collision) *
					FRANCE_GRAVITIES.length +
				gravity;
			counts[index] += 1;
		}
	}
	return counts;
}

function tallyGravity(usagers) {
	let tues = 0;
	let blesses_legers = 0;
	let hospitalises = 0;
	let indemnes = 0;
	for (const u of usagers) {
		const g = Number(u.grav);
		if (g === 2) tues++;
		else if (g === 3) hospitalises++;
		else if (g === 4) blesses_legers++;
		else if (g === 1) indemnes++;
	}
	return { tues, blesses_legers, hospitalises, indemnes };
}

async function main() {
	console.log(`Building accidents-velo dataset for ${YEARS.length} year(s): ${YEARS.join(', ')}`);

	// Load commune INSEE → name lookup
	const communeIndex = JSON.parse(await readFile(COMMUNE_INDEX, 'utf8'));
	const inseeToName = new Map();
	for (const c of communeIndex) {
		if (c.insee) inseeToName.set(c.insee, c.name);
	}
	console.log(`Perimeter: ${inseeToName.size} commune(s)`);
	const inseeSet = new Set(inseeToName.keys());

	const features = [];
	const streetEntries = [];
	const allAccidents = [];
	const communeNames = [...new Set(inseeToName.values())].sort((a, b) => a.localeCompare(b, 'fr'));
	const communeIndexOf = new Map(communeNames.map((name, i) => [name, i]));
	const france = { years: [], counts: [] };
	let totalAccidents = 0;

	for (const year of YEARS) {
		const urls = RESOURCES[year];
		if (!urls) {
			console.warn(`No resource URLs for year ${year}, skipping.`);
			continue;
		}
		console.log(`\n[${year}] downloading…`);
		await mkdir(CACHE_DIR, { recursive: true });
		const paths = {};
		for (const key of ['caract', 'lieux', 'usagers', 'vehicules']) {
			paths[key] = await ensureFile(urls[key], resolve(CACHE_DIR, `${key}-${year}.csv`));
		}

		console.log(`[${year}] parsing…`);
		const [caracts, lieux, vehicules, usagers] = await Promise.all([
			loadCsv(paths.caract),
			loadCsv(paths.lieux),
			loadCsv(paths.vehicules),
			loadCsv(paths.usagers),
		]);
		france.years.push(year);
		france.counts.push(...tallyFrance(vehicules, usagers));

		// Index lookups
		const caractByAcc = new Map();
		for (const row of caracts) {
			const dep = normalizeDep(row.dep);
			const com = normalizeCom(row.com, dep);
			if (!inseeSet.has(com)) continue;
			caractByAcc.set(row.Num_Acc, { ...row, dep, com, year });
		}
		if (caractByAcc.size === 0) {
			console.log(`[${year}] no accidents within perimeter`);
			continue;
		}

		const lieuByAcc = new Map();
		for (const row of lieux) {
			if (caractByAcc.has(row.Num_Acc)) lieuByAcc.set(row.Num_Acc, row);
		}

		const vehiclesByAcc = new Map();
		for (const row of vehicules) {
			if (!caractByAcc.has(row.Num_Acc)) continue;
			const list = vehiclesByAcc.get(row.Num_Acc) ?? [];
			list.push(row);
			vehiclesByAcc.set(row.Num_Acc, list);
		}

		const usagersByAcc = new Map();
		for (const row of usagers) {
			if (!caractByAcc.has(row.Num_Acc)) continue;
			const list = usagersByAcc.get(row.Num_Acc) ?? [];
			list.push(row);
			usagersByAcc.set(row.Num_Acc, list);
		}

		// For each accident in perimeter that involves at least one bicycle, emit
		// one feature per cyclist usager
		let yearCount = 0;
		for (const [numAcc, caract] of caractByAcc) {
			const accVehicles = vehiclesByAcc.get(numAcc) ?? [];
			const accUsagers = usagersByAcc.get(numAcc) ?? [];
			const lieu = lieuByAcc.get(numAcc);
			// Bikes + VAE + EDP (engins de déplacement personnel: trottinettes etc).
			// Each victim feature carries `victim_vehicle` so the UI can filter on it.
			const VICTIM_VEHICLE_LABELS = { 1: 'Vélo', 80: 'VAE', 50: 'EDPM', 60: 'EDP non motorisé' };
			const bikeVehicles = accVehicles.filter((v) => {
				const c = Number(v.catv);
				return VICTIM_VEHICLE_LABELS[c] !== undefined;
			});
			const coords = normalizeCoord(caract.lat, caract.long);
			if (!coords) continue;

			const heure = normalizeHour(caract.hrmn);
			const communeName = inseeToName.get(caract.com) || caract.com;
			const idAccident = Number(numAcc);
			streetEntries.push({
				id: idAccident,
				city: cityOf(communeName),
				coords,
				year,
				...parseAddress(caract.adr, year),
			});
			if (accUsagers.length > 0) {
				allAccidents.push(
					compactAccident({
						id: idAccident,
						caract,
						lieu,
						coords,
						heure,
						commune: communeIndexOf.get(communeName) ?? -1,
						vehicles: accVehicles,
						usagers: accUsagers,
					}),
				);
			}

			if (bikeVehicles.length === 0) continue;

			const tally = tallyGravity(accUsagers);
			const isoDateStr = isoDate(caract.year, caract.mois, caract.jour);

			const intCode = Number(caract.int);
			const intersectionLabel = INT[intCode] || '';
			const atIntersection = Number.isFinite(intCode) && intCode > 1; // 1 = "Hors intersection"

			const colCode = Number(caract.col);
			const collisionShape = COL[colCode] || '';
			const isLateral = colCode === 3;
			const pedestrianNotes = accUsagers.filter(isPedestrian).map(pedestrianNote).filter(Boolean);

			for (const bv of bikeVehicles) {
				const cyclistUsagers = accUsagers.filter(
					(u) => u.num_veh === bv.num_veh && (Number(u.catu) === 1 || Number(u.catu) === 2),
				);
				for (const u of cyclistUsagers) {
					const grav = Number(u.grav);
					const gravLabel = GRAVITE[grav];
					if (!gravLabel) continue;
					const sexe = SEXE[Number(u.sexe ?? u.sex)] || '';
					const age = ageFromYear(u.an_nais, caract.year);
					const collision = deriveCollision(accVehicles, accUsagers, u);
					const resume = buildResume({
						caract,
						lieu,
						vehicles: accVehicles,
						usagers: accUsagers,
						focusUsager: u,
						focusVehicle: bv,
					});

					const vehicleLabel = VICTIM_VEHICLE_LABELS[Number(bv.catv)] || 'Vélo';
					// Victim-vehicle manoeuvre and point of impact (informative).
					const manvCode = Number(bv.manv);
					const chocCode = Number(bv.choc);
					const manvLabel = MANV[manvCode] || '';
					const chocLabel = CHOC[chocCode] || '';
					features.push({
						type: 'Feature',
						geometry: { type: 'Point', coordinates: coords },
						properties: {
							id_accident: idAccident,
							an: caract.year,
							adresse: '',
							rue: '',
							annee: isoDateStr,
							heure,
							libelle_commune: communeName,
							victime_type: 'Vélo',
							victim_vehicle: vehicleLabel,
							categorie: Number(u.catu) === 1 ? 'Conducteur' : 'Passager',
							gravite: gravLabel,
							age,
							sexe_victime: sexe,
							resume,
							tues: tally.tues,
							blesses_legers: tally.blesses_legers,
							hospitalises: tally.hospitalises,
							indemnes: tally.indemnes,
							collision_type: collision.type,
							other_vehicles: collision.otherLabels,
							manoeuvre: manvLabel,
							choc: chocLabel,
							collision_shape: collisionShape,
							lateral: isLateral,
							intersection: intersectionLabel,
							at_intersection: atIntersection,
							...(pedestrianNotes.length > 0 && { pietons: pedestrianNotes }),
						},
					});
				}
			}

			// Pedestrians (catu=3) struck during a bike-involved accident: emit one
			// feature per pedestrian victim so they're filterable as "Piéton".
			const pedestrianUsagers = accUsagers.filter((u) => Number(u.catu) === 3);
			for (const u of pedestrianUsagers) {
				const grav = Number(u.grav);
				const gravLabel = GRAVITE[grav];
				if (!gravLabel) continue;
				const sexe = SEXE[Number(u.sexe ?? u.sex)] || '';
				const age = ageFromYear(u.an_nais, caract.year);
				const collision = deriveCollision(accVehicles, accUsagers, u);
				const resume = buildResume({
					caract,
					lieu,
					vehicles: accVehicles,
					usagers: accUsagers,
					focusUsager: u,
					focusVehicle: bikeVehicles[0],
				});

				// Pedestrian victims have no own vehicle, so manoeuvre/choc are
				// inherited from the colliding bike for context.
				const focusBike = bikeVehicles[0];
				const manvCode = Number(focusBike?.manv);
				const chocCode = Number(focusBike?.choc);
				const manvLabel = MANV[manvCode] || '';
				const chocLabel = CHOC[chocCode] || '';
				const ownNote = pedestrianNote(u);
				features.push({
					type: 'Feature',
					geometry: { type: 'Point', coordinates: coords },
					properties: {
						id_accident: idAccident,
						an: caract.year,
						adresse: '',
						rue: '',
						annee: isoDateStr,
						heure,
						libelle_commune: communeName,
						victime_type: 'Piéton',
						victim_vehicle: 'Piéton',
						categorie: 'Piéton',
						gravite: gravLabel,
						age,
						sexe_victime: sexe,
						resume,
						tues: tally.tues,
						blesses_legers: tally.blesses_legers,
						hospitalises: tally.hospitalises,
						indemnes: tally.indemnes,
						collision_type: collision.type,
						other_vehicles: collision.otherLabels,
						manoeuvre: manvLabel,
						choc: chocLabel,
						collision_shape: collisionShape,
						lateral: isLateral,
						intersection: intersectionLabel,
						at_intersection: atIntersection,
						...(ownNote && { pietons: [ownNote] }),
					},
				});
			}
			yearCount++;
		}
		totalAccidents += yearCount;
		console.log(
			`[${year}] ${yearCount} bicycle accident(s) in perimeter, ${features.length} feature(s) cumulated`,
		);
	}

	const streets = canonicalizeStreets(streetEntries);
	for (const f of features) Object.assign(f.properties, streets.get(f.properties.id_accident));

	const fc = { type: 'FeatureCollection', features };
	await writeFile(OUT_PATH, JSON.stringify(fc));
	console.log(
		`\n✓ wrote ${features.length} features (${totalAccidents} unique accidents) → ${OUT_PATH}`,
	);

	const numbers = new Map(streetEntries.map((e) => [e.id, e.number]));
	const rueIndexOf = new Map();
	for (const row of allAccidents) {
		const rue = streets.get(row[0])?.rue ?? '';
		let index = rueIndexOf.get(rue);
		if (index === undefined) {
			index = rueIndexOf.size;
			rueIndexOf.set(rue, index);
		}
		row[6] = index;
		row[7] = numbers.get(row[0]) ?? '';
	}
	const all = {
		labels: {
			catv: CATV,
			manv: MANV,
			choc: CHOC,
			col: COL,
			int: INT,
			lum: LUM,
			atm: ATM,
			surf: SURF,
			catr: CATR,
			agg: AGG,
			locp: LOCP,
			actp: ACTP,
		},
		communes: communeNames,
		rues: [...rueIndexOf.keys()],
		accidents: allAccidents,
	};
	await writeFile(OUT_ALL_PATH, JSON.stringify(all));
	console.log(`✓ wrote ${allAccidents.length} accidents → ${OUT_ALL_PATH}`);

	await writeFile(
		OUT_FRANCE_PATH,
		JSON.stringify({
			years: france.years,
			victims: FRANCE_VICTIMS,
			collisions: FRANCE_COLLISIONS,
			gravities: FRANCE_GRAVITIES,
			counts: france.counts,
		}),
	);
	const victimsInFrance = france.counts.reduce((sum, n) => sum + n, 0);
	console.log(`✓ wrote ${victimsInFrance} victims in France → ${OUT_FRANCE_PATH}`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
