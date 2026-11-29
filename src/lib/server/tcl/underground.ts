import { getTclDb } from './db';
import { activeServices, getGtfsStatus, serviceDayStart } from './gtfs';

const LINES = ['A', 'B', 'C', 'D', 'F1', 'F2'];
const AHEAD_S = 15 * 60;
const CACHE_MS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;

type IndexedTrip = {
	id: number;
	line: string;
	direction: string;
	service: string;
	start: number;
	end: number;
};

export type UndergroundTrip = {
	id: string;
	line: string;
	direction: string;
	destination: string;
	stops: [lat: number, lon: number, at: number, name: string, id: number][];
};

const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' });

let index: { key: string; trips: IndexedTrip[] } | null = null;
let cached: { at: number; trips: UndergroundTrip[] } | null = null;

function tripIndex(): IndexedTrip[] {
	const key = getGtfsStatus().importedAt ?? '';
	if (!index || index.key !== key) {
		const trips = getTclDb()
			.prepare(
				`SELECT t.id, t.line, t.direction, t.service_id AS service,
				        MIN(st.arrival) AS start, MAX(st.arrival) AS end
				 FROM gtfs_trips t JOIN gtfs_stop_times st ON st.trip = t.id
				 WHERE t.line IN (${LINES.map(() => '?').join(',')})
				 GROUP BY t.id`,
			)
			.all(...LINES) as IndexedTrip[];
		index = { key, trips };
	}
	return index.trips;
}

export function undergroundTrips(now = Date.now()): UndergroundTrip[] {
	if (cached && now - cached.at < CACHE_MS) {
		return cached.trips;
	}
	const seconds = now / 1000;
	const running: { trip: IndexedTrip; day: string; base: number }[] = [];
	for (const day of [parisDay.format(now), parisDay.format(now - DAY_MS)]) {
		const services = activeServices(day);
		const base = serviceDayStart(day);
		for (const trip of tripIndex()) {
			if (
				services.has(trip.service) &&
				base + trip.start - AHEAD_S <= seconds &&
				seconds <= base + trip.end
			) {
				running.push({ trip, day, base });
			}
		}
	}
	const trips: UndergroundTrip[] = [];
	if (running.length > 0) {
		const rows = getTclDb()
			.prepare(
				`SELECT st.trip, st.arrival, st.stop_id AS id, s.name, s.lat, s.lon
				 FROM gtfs_stop_times st JOIN gtfs_stops s ON s.id = st.stop_id
				 WHERE st.trip IN (${running.map(() => '?').join(',')})
				 ORDER BY st.trip, st.seq`,
			)
			.all(...running.map((item) => item.trip.id)) as {
			trip: number;
			arrival: number;
			id: number;
			name: string;
			lat: number;
			lon: number;
		}[];
		const byTrip = new Map<number, typeof rows>();
		for (const row of rows) {
			const list = byTrip.get(row.trip) ?? [];
			list.push(row);
			byTrip.set(row.trip, list);
		}
		for (const { trip, day, base } of running) {
			const stops = byTrip.get(trip.id) ?? [];
			if (stops.length < 2) {
				continue;
			}
			trips.push({
				id: `${day}:${trip.id}`,
				line: trip.line,
				direction: trip.direction,
				destination: stops[stops.length - 1].name,
				stops: stops.map((stop) => [
					Math.round(stop.lat * 1e5) / 1e5,
					Math.round(stop.lon * 1e5) / 1e5,
					base + stop.arrival,
					stop.name,
					stop.id,
				]),
			});
		}
	}
	cached = { at: now, trips };
	return trips;
}
