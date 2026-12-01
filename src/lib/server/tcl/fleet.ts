import { getTclDb } from './db';
import { getLatestVehicles } from './vehicles';

export type FleetVehicle = {
	vehicle: string;
	lines: { line: string; trips: number }[];
	days: number;
	trips: number;
	last: number;
	live: string | null;
};

export type VehicleJourney = {
	line: string;
	direction: string;
	first: number;
	last: number;
	delay: number | null;
	cancelled: boolean;
};

export type VehicleDay = {
	day: string;
	first: number;
	last: number;
	lines: { line: string; trips: number; first: number; last: number }[];
	journeys: VehicleJourney[];
};

function liveLines(): Map<string, string> {
	const snapshot = getLatestVehicles();
	const map = new Map<string, string>();
	const now = Date.now();
	for (const vehicle of snapshot?.vehicles ?? []) {
		if (now - Date.parse(vehicle.recordedAt) < 150_000) {
			map.set(vehicle.id, vehicle.line);
		}
	}
	return map;
}

export function fleet(since: string, line: string | null = null): FleetVehicle[] {
	const db = getTclDb();
	const rows = db
		.prepare(
			`SELECT vehicle, line, COUNT(*) AS trips, COUNT(DISTINCT day) AS days, MAX(last_at) AS last
			 FROM journeys WHERE day >= ? AND cancelled = 0 GROUP BY vehicle, line`,
		)
		.all(since) as { vehicle: string; line: string; trips: number; days: number; last: number }[];
	const days = new Map(
		(
			db
				.prepare(
					'SELECT vehicle, COUNT(DISTINCT day) AS days FROM journeys WHERE day >= ? AND cancelled = 0 GROUP BY vehicle',
				)
				.all(since) as { vehicle: string; days: number }[]
		).map((row) => [row.vehicle, row.days]),
	);
	const live = liveLines();
	const byVehicle = new Map<string, FleetVehicle>();
	for (const row of rows) {
		let entry = byVehicle.get(row.vehicle);
		if (!entry) {
			entry = {
				vehicle: row.vehicle,
				lines: [],
				days: days.get(row.vehicle) ?? row.days,
				trips: 0,
				last: row.last,
				live: live.get(row.vehicle) ?? null,
			};
			byVehicle.set(row.vehicle, entry);
		}
		entry.lines.push({ line: row.line, trips: row.trips });
		entry.trips += row.trips;
		entry.last = Math.max(entry.last, row.last);
	}
	return [...byVehicle.values()]
		.filter((entry) => line === null || entry.lines.some((item) => item.line === line))
		.map((entry) => ({ ...entry, lines: entry.lines.sort((a, b) => b.trips - a.trips) }))
		.sort((a, b) => a.vehicle.localeCompare(b.vehicle, 'fr', { numeric: true }));
}

export function vehicleHistory(vehicle: string, since: string) {
	const rows = getTclDb()
		.prepare(
			`SELECT day, line, direction, first_at AS first, last_at AS last, delay, cancelled
			 FROM journeys WHERE vehicle = ? AND day >= ? ORDER BY first_at`,
		)
		.all(vehicle, since) as (Omit<VehicleJourney, 'cancelled'> & {
		day: string;
		cancelled: number;
	})[];
	const days = new Map<string, VehicleDay>();
	for (const row of rows) {
		let entry = days.get(row.day);
		if (!entry) {
			entry = { day: row.day, first: row.first, last: row.last, lines: [], journeys: [] };
			days.set(row.day, entry);
		}
		entry.first = Math.min(entry.first, row.first);
		entry.last = Math.max(entry.last, row.last);
		entry.journeys.push({
			line: row.line,
			direction: row.direction,
			first: row.first,
			last: row.last,
			delay: row.delay,
			cancelled: row.cancelled === 1,
		});
		if (row.cancelled === 1) {
			continue;
		}
		const line = entry.lines.find((item) => item.line === row.line);
		if (line) {
			line.trips++;
			line.first = Math.min(line.first, row.first);
			line.last = Math.max(line.last, row.last);
		} else {
			entry.lines.push({ line: row.line, trips: 1, first: row.first, last: row.last });
		}
	}
	const current = getLatestVehicles()?.vehicles.find(
		(item) => item.id === vehicle && Date.now() - Date.parse(item.recordedAt) < 150_000,
	);
	return {
		vehicle,
		since,
		days: [...days.values()].sort((a, b) => b.day.localeCompare(a.day)),
		live: current
			? {
					line: current.line,
					direction: current.direction,
					delay: current.delay,
					recordedAt: current.recordedAt,
				}
			: null,
	};
}
