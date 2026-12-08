import { transaction } from '$lib/server/counters/db';
import type { ApproachPair } from './approach';
import { getTclDb } from './db';
import { shiftDay } from './gtfs';
import {
	plannedApproaches,
	plannedCalls,
	type PlannedApproach,
	type PlannedCall,
} from './gtfsDiff';
import type { Direction } from './summary';

const PLANNED_DAYS = 21;
const PLANNED_FORMAT = 2;

type VersionRow = { id: number; importedAt: string; validTo: string | null; archive: string };

function parisDay(iso: string): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(iso));
}

function placeholders(values: unknown[]): string {
	return values.map(() => '?').join(',');
}

export async function recordPlanned(): Promise<void> {
	const db = getTclDb();
	const versions = db
		.prepare(
			'SELECT id, imported_at AS importedAt, valid_to AS validTo, archive FROM gtfs_versions WHERE archive IS NOT NULL AND (planned IS NULL OR (planned > 0 AND planned < ?)) ORDER BY id',
		)
		.all(PLANNED_FORMAT) as VersionRow[];
	for (const version of versions) {
		const first = shiftDay(parisDay(version.importedAt), 1);
		const last = [shiftDay(first, PLANNED_DAYS - 1), version.validTo ?? first].sort()[0];
		const days: string[] = [];
		for (let day = first; day <= last; day = shiftDay(day, 1)) {
			days.push(day);
		}
		const planned: [PlannedCall[], PlannedApproach[]] | null =
			days.length > 0
				? await Promise.all([
						plannedCalls(version.archive, days),
						plannedApproaches(version.archive, days),
					]).catch(() => null)
				: [[], []];
		transaction(db, () => {
			if (planned) {
				const [calls, approaches] = planned;
				const newer = new Set(
					(
						db
							.prepare(
								`SELECT day FROM planned_days WHERE version > ? AND day IN (${placeholders(days)})`,
							)
							.all(version.id, ...days) as { day: string }[]
					).map((row) => row.day),
				);
				const clear = db.prepare('DELETE FROM planned_calls WHERE day = ?');
				const clearApproaches = db.prepare('DELETE FROM planned_approaches WHERE day = ?');
				const cover = db.prepare(
					'INSERT INTO planned_days (day, version) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET version = excluded.version',
				);
				const insert = db.prepare(
					'INSERT INTO planned_calls (day, stop_id, line, hour, trips) VALUES (?, ?, ?, ?, ?)',
				);
				const insertApproach = db.prepare(
					'INSERT INTO planned_approaches (day, line, direction, hour, seconds, trips) VALUES (?, ?, ?, ?, ?, ?)',
				);
				for (const day of days.filter((item) => !newer.has(item))) {
					clear.run(day);
					clearApproaches.run(day);
					cover.run(day, version.id);
				}
				for (const call of calls.filter((item) => !newer.has(item.day))) {
					insert.run(call.day, call.stop, call.line, call.hour, call.trips);
				}
				for (const trip of approaches.filter((item) => !newer.has(item.day))) {
					insertApproach.run(
						trip.day,
						trip.line,
						trip.direction,
						trip.hour,
						trip.seconds,
						trip.trips,
					);
				}
			}
			db.prepare('UPDATE gtfs_versions SET planned = ? WHERE id = ?').run(
				planned ? PLANNED_FORMAT : 0,
				version.id,
			);
		});
	}
}

export function plannedHours(
	pairs: ApproachPair[],
	days: string[],
): Record<Direction, Map<string, number[]>> {
	const result: Record<Direction, Map<string, number[]>> = { east: new Map(), west: new Map() };
	if (days.length === 0) {
		return result;
	}
	const db = getTclDb();
	const covered = (
		db
			.prepare(`SELECT day FROM planned_days WHERE day IN (${placeholders(days)})`)
			.all(...days) as { day: string }[]
	).map((row) => row.day);
	for (const direction of ['east', 'west'] as const) {
		const stops = pairs.filter((pair) => pair.direction === direction);
		if (stops.length === 0 || covered.length === 0) {
			continue;
		}
		for (const day of covered) {
			result[direction].set(day, new Array(24).fill(0));
		}
		for (const pair of stops) {
			for (const row of db
				.prepare(
					`SELECT day, hour, SUM(trips) AS trips FROM planned_calls WHERE stop_id = ? AND line IN (${placeholders(pair.lines)}) AND day IN (${placeholders(covered)}) GROUP BY day, hour`,
				)
				.all(pair.from, ...pair.lines, ...covered) as {
				day: string;
				hour: number;
				trips: number;
			}[]) {
				const hours = result[direction].get(row.day);
				if (hours) {
					hours[row.hour] += row.trips;
				}
			}
		}
	}
	return result;
}

export function plannedApproachTimes(lines: string[], from: string, to: string): PlannedApproach[] {
	if (lines.length === 0) {
		return [];
	}
	return getTclDb()
		.prepare(
			`SELECT day, line, direction, hour, seconds, trips FROM planned_approaches WHERE line IN (${placeholders(lines)}) AND day BETWEEN ? AND ?`,
		)
		.all(...lines, from, to) as PlannedApproach[];
}
