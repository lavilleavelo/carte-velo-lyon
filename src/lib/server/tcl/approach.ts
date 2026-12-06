import { grenetteLines } from './collector';
import { getTclDb } from './db';
import { getGtfsStatus } from './gtfs';
import { mainPatterns } from './profiles';
import type { Direction } from './summary';

export const APPROACH = { quay: 'La Feuillée', street: 'Cordeliers' };

const STOP_RADIUS_M = 40;
const MAX_SAMPLE_GAP_S = 95;
const MAX_SEGMENT_M = 1500;
const MAX_TRIP_S = 20 * 60;
const METERS_PER_DEGREE = 111_320;
const LON_SCALE = Math.cos((45.76 * Math.PI) / 180);

export type ApproachPair = {
	direction: Direction;
	from: number;
	to: number;
	lines: string[];
	routes: Map<string, string>;
};

export type ApproachTrip = {
	line: string;
	direction: Direction;
	enteredAt: number;
	seconds: number;
};

type Point = { t: number; x: number; y: number };

const plannedCache = new Map<string, Record<Direction, number | null>>();

function project(lat: number, lon: number): { x: number; y: number } {
	return { x: lon * METERS_PER_DEGREE * LON_SCALE, y: lat * METERS_PER_DEGREE };
}

function placeholders(values: unknown[]): string {
	return values.map(() => '?').join(',');
}

function median(values: number[]): number | null {
	if (values.length === 0) {
		return null;
	}
	const sorted = [...values].sort((a, b) => a - b);
	const middle = (sorted.length - 1) / 2;
	return Math.round((sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2);
}

export function approachPairs(lines: string[]): ApproachPair[] {
	const stopName = getTclDb().prepare(
		'SELECT COALESCE(s.name, g.name) AS name FROM gtfs_stops g LEFT JOIN stops s ON s.id = g.id WHERE g.id = ?',
	);
	const pairs = new Map<string, ApproachPair>();
	for (const line of lines) {
		for (const [route, stopIds] of mainPatterns(line)) {
			const names = stopIds.map((id) => (stopName.get(id) as { name: string } | undefined)?.name);
			const quay = names.indexOf(APPROACH.quay);
			const street = names.indexOf(APPROACH.street);
			if (quay < 0 || street < 0) {
				continue;
			}
			const from = stopIds[Math.min(quay, street)];
			const to = stopIds[Math.max(quay, street)];
			const pair: ApproachPair = pairs.get(`${from}|${to}`) ?? {
				direction: quay < street ? 'east' : 'west',
				from,
				to,
				lines: [],
				routes: new Map(),
			};
			pairs.set(`${from}|${to}`, pair);
			pair.lines.push(line);
			pair.routes.set(line, route);
		}
	}
	return [...pairs.values()];
}

export function plannedSeconds(pairs: ApproachPair[]): Record<Direction, number | null> {
	const key = `${getGtfsStatus().importedAt}|${pairs.map((pair) => `${pair.from}>${pair.to}:${pair.lines.join(',')}`).join(';')}`;
	const cached = plannedCache.get(key);
	if (cached) {
		return cached;
	}
	const db = getTclDb();
	const values: Record<Direction, number[]> = { east: [], west: [] };
	for (const pair of pairs) {
		const rows = db
			.prepare(
				`SELECT b.arrival - a.arrival AS seconds
				 FROM gtfs_stop_times a
				 JOIN gtfs_stop_times b ON b.trip = a.trip AND b.seq > a.seq
				 JOIN gtfs_trips t ON t.id = a.trip
				 WHERE a.stop_id = ? AND b.stop_id = ? AND t.line IN (${placeholders(pair.lines)})`,
			)
			.all(pair.from, pair.to, ...pair.lines) as { seconds: number }[];
		values[pair.direction].push(...rows.map((row) => row.seconds));
	}
	const planned = { east: median(values.east), west: median(values.west) };
	plannedCache.set(key, planned);
	return planned;
}

export function createApproachDetector() {
	const pairs = approachPairs(grenetteLines());
	const position = getTclDb().prepare('SELECT lat, lon FROM gtfs_stops WHERE id = ?');
	const stops = new Map<number, { x: number; y: number }>();
	for (const id of pairs.flatMap((pair) => [pair.from, pair.to])) {
		const row = position.get(id) as { lat: number; lon: number } | undefined;
		if (row) {
			stops.set(id, project(row.lat, row.lon));
		}
	}
	const byLine = new Map<string, Map<string, ApproachPair[]>>();
	for (const pair of pairs) {
		if (stops.has(pair.from) && stops.has(pair.to)) {
			for (const [line, route] of pair.routes) {
				const routes = byLine.get(line) ?? new Map<string, ApproachPair[]>();
				byLine.set(line, routes);
				routes.set(route, [...(routes.get(route) ?? []), pair]);
			}
		}
	}
	const tracks = new Map<
		string,
		{ last: Point | null; route: string; left: Map<ApproachPair, number> }
	>();
	const trips: ApproachTrip[] = [];

	function closest(stop: { x: number; y: number }, from: Point | null, to: Point): number | null {
		if (!from) {
			return Math.hypot(stop.x - to.x, stop.y - to.y) <= STOP_RADIUS_M ? to.t : null;
		}
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const squared = dx * dx + dy * dy;
		const u =
			squared === 0
				? 0
				: Math.max(0, Math.min(1, ((stop.x - from.x) * dx + (stop.y - from.y) * dy) / squared));
		const distance = Math.hypot(from.x + u * dx - stop.x, from.y + u * dy - stop.y);
		return distance <= STOP_RADIUS_M ? from.t + u * (to.t - from.t) : null;
	}

	return {
		add(key: string, line: string, route: string, t: number, lat: number, lon: number) {
			const routes = byLine.get(line);
			if (!routes) {
				return;
			}
			let track = tracks.get(key);
			if (!track) {
				track = { last: null, route, left: new Map() };
				tracks.set(key, track);
			}
			const last = track.last;
			if (last && t <= last.t) {
				return;
			}
			if (track.route !== route) {
				track.route = route;
				track.left.clear();
			}
			const point = { t, ...project(lat, lon) };
			track.last = point;
			const linked =
				last &&
				t - last.t <= MAX_SAMPLE_GAP_S &&
				Math.hypot(point.x - last.x, point.y - last.y) <= MAX_SEGMENT_M
					? last
					: null;
			for (const pair of routes.get(route) ?? []) {
				const leftAt = track.left.get(pair);
				const arrived = closest(stops.get(pair.to)!, linked, point);
				if (arrived !== null && leftAt !== undefined) {
					const seconds = arrived - leftAt;
					if (seconds > 0 && seconds <= MAX_TRIP_S) {
						trips.push({
							line,
							direction: pair.direction,
							enteredAt: Math.round(leftAt),
							seconds: Math.round(seconds),
						});
					}
					track.left.delete(pair);
				}
				const from = stops.get(pair.from)!;
				if (Math.hypot(from.x - point.x, from.y - point.y) <= STOP_RADIUS_M) {
					track.left.set(pair, t);
				} else {
					const passed = closest(from, linked, point);
					if (passed !== null) {
						track.left.set(pair, passed);
					}
				}
			}
		},
		trips(): ApproachTrip[] {
			return trips;
		},
	};
}
