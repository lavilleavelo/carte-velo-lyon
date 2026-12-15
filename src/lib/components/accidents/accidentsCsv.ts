import type { Feature, Point } from 'geojson';
import type { AccidentProps } from './types';

type Victim = Feature<Point, AccidentProps>;
type Value = string | number | null | undefined;

const SEPARATOR = ';';
const BOM = '﻿';

const COLUMNS: [name: string, value: (victim: Victim) => Value][] = [
	['id_accident', (v) => v.properties.id_accident],
	['date', (v) => v.properties.annee],
	['heure', (v) => v.properties.heure],
	['commune', (v) => v.properties.libelle_commune],
	['adresse', (v) => v.properties.adresse],
	['longitude', (v) => v.geometry.coordinates[0]],
	['latitude', (v) => v.geometry.coordinates[1]],
	['victime', (v) => v.properties.victim_vehicle],
	['categorie', (v) => v.properties.categorie],
	['sexe', (v) => v.properties.sexe_victime],
	['age', (v) => v.properties.age],
	['gravite', (v) => v.properties.gravite],
	['collision_avec', (v) => v.properties.collision_type],
	['autres_vehicules', (v) => v.properties.other_vehicles.join(', ')],
	['conducteur_adverse', (v) => v.properties.opposing_driver],
	['pietons', (v) => v.properties.pietons?.join(' ; ')],
	['intersection', (v) => v.properties.intersection],
	['type_de_choc', (v) => v.properties.collision_shape],
	['manoeuvre', (v) => v.properties.manoeuvre],
];

function cell(value: Value): string {
	const text = value == null ? '' : String(value);
	return /[";\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function accidentsCsv(victims: readonly Victim[]): Blob {
	const lines = [COLUMNS.map(([name]) => name).join(SEPARATOR)];
	for (const victim of victims) {
		lines.push(COLUMNS.map(([, value]) => cell(value(victim))).join(SEPARATOR));
	}
	return new Blob([BOM, lines.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' });
}
