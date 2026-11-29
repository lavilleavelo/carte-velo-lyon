import { getTclDb } from './db';
import { getGtfsStatus } from './gtfs';
import type { Period, Ranges, TravelDirection } from './report';
import type { RouteCollection } from './routes';
import { parisHour } from './summary';

const MIN_SAMPLES = 3;
const MIN_DWELL_SAMPLES = 10;
const MAX_DWELL_S = 600;
const MAX_SNAP_M = 60;
const MAX_DETOUR = 3;
const METERS_PER_DEGREE = 111_320;
const LON_SCALE = Math.cos((45.76 * Math.PI) / 180);
const PERIODS: Period[] = ['before', 'after'];
const DIRECTION_ORDER: TravelDirection[] = ['outbound', 'inbound'];

type Position = [number, number];

type Point = { x: number; y: number };

export type SegmentStat = [n: number, planned: number, actual: number] | null;

export type StopStat = [n: number, delay: number] | null;

export type ProfileStop = { id: number; name: string; lat: number; lon: number };

export type RouteProfile<Window extends string = string> = {
	key: string;
	line: string;
	direction: TravelDirection;
	headsign: string;
	stops: ProfileStop[];
	paths: Position[][];
	segments: Record<Window, Record<Period, SegmentStat[]>>;
	delays: Record<Window, Record<Period, StopStat[]>>;
	dwells: Record<Window, Record<Period, StopStat[]>>;
};

type Samples = { planned: number[]; actual: number[] };

type Collector = {
	line: string;
	direction: TravelDirection;
	stopIds: number[];
	index: Map<number, number>;
	segments: Record<Period, Samples[][]>;
	delays: Record<Period, number[][][]>;
	dwells: Record<Period, { n: number; total: number }[][]>;
};

const patternCache = new Map<string, { version: string | null; patterns: Map<string, number[]> }>();
const profileCache = new Map<string, RouteProfile[]>();

export function mainPatterns(line: string): Map<string, number[]> {
	const version = getGtfsStatus().importedAt;
	const cached = patternCache.get(line);
	if (cached && cached.version === version) {
		return cached.patterns;
	}
	const counts = new Map<string, { direction: string; stopIds: number[]; trips: number }>();
	let trip: number | null = null;
	let direction = '';
	let stopIds: number[] = [];
	const flush = () => {
		if (stopIds.length < 2) {
			return;
		}
		const key = `${direction}|${stopIds.join(',')}`;
		const known = counts.get(key);
		if (known) {
			known.trips++;
		} else {
			counts.set(key, { direction, stopIds, trips: 1 });
		}
	};
	const rows = getTclDb()
		.prepare(
			`SELECT st.trip, t.direction, st.stop_id AS stopId
			 FROM gtfs_trips t JOIN gtfs_stop_times st ON st.trip = t.id
			 WHERE t.line = ? ORDER BY st.trip, st.seq`,
		)
		.iterate(line) as IterableIterator<{ trip: number; direction: string; stopId: number }>;
	for (const row of rows) {
		if (row.trip !== trip) {
			flush();
			trip = row.trip;
			direction = row.direction;
			stopIds = [];
		}
		stopIds.push(row.stopId);
	}
	flush();

	const patterns = new Map<string, number[]>();
	const best = new Map<string, number>();
	for (const pattern of counts.values()) {
		const known = best.get(pattern.direction) ?? 0;
		const score = pattern.trips * 1000 + pattern.stopIds.length;
		if (score > known) {
			best.set(pattern.direction, score);
			patterns.set(pattern.direction, pattern.stopIds);
		}
	}
	patternCache.set(line, { version, patterns });
	return patterns;
}

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = (sorted.length - 1) / 2;
	return Math.round((sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2);
}

export function project([lon, lat]: Position): Point {
	return { x: lon * METERS_PER_DEGREE * LON_SCALE, y: lat * METERS_PER_DEGREE };
}

function round(value: number): number {
	return Math.round(value * 1e5) / 1e5;
}

function locate(line: Point[], lengths: number[], point: Point): { at: number; distance: number } {
	let best = { at: 0, distance: Infinity };
	for (let index = 0; index < line.length - 1; index++) {
		const a = line[index];
		const b = line[index + 1];
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const squared = dx * dx + dy * dy;
		const u =
			squared === 0
				? 0
				: Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared));
		const distance = Math.hypot(a.x + u * dx - point.x, a.y + u * dy - point.y);
		if (distance < best.distance) {
			best = { at: lengths[index] + u * Math.sqrt(squared), distance };
		}
	}
	return best;
}

export function pointAt(line: Position[], lengths: number[], at: number): Position {
	let index = 0;
	while (index < lengths.length - 2 && lengths[index + 1] < at) {
		index++;
	}
	const span = lengths[index + 1] - lengths[index];
	const u = span === 0 ? 0 : (at - lengths[index]) / span;
	return [
		round(line[index][0] + u * (line[index + 1][0] - line[index][0])),
		round(line[index][1] + u * (line[index + 1][1] - line[index][1])),
	];
}

function slice(line: Position[], lengths: number[], from: number, to: number): Position[] {
	const low = Math.min(from, to);
	const high = Math.max(from, to);
	const path = [
		pointAt(line, lengths, low),
		...line.filter((_, index) => lengths[index] > low && lengths[index] < high),
		pointAt(line, lengths, high),
	];
	return from <= to ? path : path.reverse();
}

export function segmentPaths(
	routes: RouteCollection,
	line: string,
	direction: TravelDirection,
	stops: ProfileStop[],
): Position[][] {
	const wanted = direction === 'outbound' ? 'aller' : 'retour';
	const features = routes.features.filter((feature) => feature.properties.line === line);
	const sameDirection = features.filter(
		(feature) => feature.properties.direction.toLowerCase() === wanted,
	);
	const lines = (sameDirection.length > 0 ? sameDirection : features)
		.flatMap((feature) =>
			feature.geometry.type === 'MultiLineString'
				? feature.geometry.coordinates
				: [feature.geometry.coordinates],
		)
		.filter((part) => part.length > 1);
	const points = stops.map((stop) => project([stop.lon, stop.lat]));

	let best: {
		line: Position[];
		lengths: number[];
		found: (number | null)[];
		score: number;
	} | null = null;
	for (const part of lines) {
		const projected = part.map(project);
		const lengths = [0];
		for (let index = 1; index < projected.length; index++) {
			lengths.push(
				lengths[index - 1] +
					Math.hypot(
						projected[index].x - projected[index - 1].x,
						projected[index].y - projected[index - 1].y,
					),
			);
		}
		const found = points.map((point) => {
			const nearest = locate(projected, lengths, point);
			return nearest.distance <= MAX_SNAP_M ? nearest.at : null;
		});
		const score = found.filter((at) => at !== null).length;
		if (!best || score > best.score) {
			best = { line: part, lengths, found, score };
		}
	}

	let forward = 0;
	if (best) {
		for (let index = 0; index < stops.length - 1; index++) {
			const from = best.found[index];
			const to = best.found[index + 1];
			if (from !== null && to !== null) {
				forward += Math.sign(to - from);
			}
		}
	}

	return stops.slice(0, -1).map((stop, index) => {
		const next = stops[index + 1];
		const chord: Position[] = [
			[round(stop.lon), round(stop.lat)],
			[round(next.lon), round(next.lat)],
		];
		const from = best?.found[index] ?? null;
		const to = best?.found[index + 1] ?? null;
		if (!best || from === null || to === null || (to - from) * forward <= 0) {
			return chord;
		}
		const straight = Math.hypot(
			points[index + 1].x - points[index].x,
			points[index + 1].y - points[index].y,
		);
		if (Math.abs(to - from) > straight * MAX_DETOUR + 150) {
			return chord;
		}
		return slice(best.line, best.lengths, from, to);
	});
}

function placeholders(values: unknown[]): string {
	return values.map(() => '?').join(',');
}

export function patternStops(stopIds: number[]): Map<number, ProfileStop> {
	const rows = getTclDb()
		.prepare(
			`SELECT g.id, COALESCE(s.name, g.name) AS name, COALESCE(s.lat, g.lat) AS lat, COALESCE(s.lon, g.lon) AS lon
			 FROM gtfs_stops g LEFT JOIN stops s ON s.id = g.id WHERE g.id IN (${placeholders(stopIds)})`,
		)
		.all(...stopIds) as ProfileStop[];
	return new Map(rows.map((stop) => [stop.id, stop]));
}

export function routeProfiles<Window extends string>(options: {
	cacheKey: string;
	lines: string[];
	directions: Record<string, TravelDirection> | null;
	ranges: Ranges;
	counted?: Set<string>;
	windows: Record<Window, readonly number[] | null>;
	routes: RouteCollection;
}): RouteProfile<Window>[] {
	const cached = profileCache.get(options.cacheKey);
	if (cached) {
		return cached as RouteProfile<Window>[];
	}
	const { lines, directions, ranges, counted, routes } = options;
	const windowKeys = Object.keys(options.windows) as Window[];
	const db = getTclDb();

	const collectors = new Map<string, Collector>();
	for (const line of lines) {
		const patterns = mainPatterns(line);
		for (const side of DIRECTION_ORDER) {
			const stopIds = patterns.get(side);
			const wanted = directions?.[line];
			if (!stopIds || (wanted && wanted !== side)) {
				continue;
			}
			const perPeriod = <T>(size: number, empty: () => T) =>
				Object.fromEntries(
					PERIODS.map((period) => [
						period,
						Array.from({ length: size }, () => windowKeys.map(empty)),
					]),
				) as Record<Period, T[][]>;
			collectors.set(`${line}|${side}`, {
				line,
				direction: side,
				stopIds,
				index: new Map(stopIds.map((id, index) => [id, index])),
				segments: perPeriod(stopIds.length - 1, () => ({ planned: [], actual: [] })),
				delays: perPeriod(stopIds.length, () => []),
				dwells: perPeriod(stopIds.length, () => ({ n: 0, total: 0 })),
			});
		}
	}
	if (collectors.size === 0) {
		return [];
	}

	const from = ranges.before.from < ranges.after.from ? ranges.before.from : ranges.after.from;
	const to = ranges.before.to > ranges.after.to ? ranges.before.to : ranges.after.to;
	const periodOf = (day: string): Period | null =>
		counted && !counted.has(day)
			? null
			: day >= ranges.before.from && day <= ranges.before.to
				? 'before'
				: day >= ranges.after.from && day <= ranges.after.to
					? 'after'
					: null;
	const hours = new Map<number, number[]>();
	const windowsAt = (epoch: number): number[] => {
		const slot = Math.floor(epoch / 3600);
		let matching = hours.get(slot);
		if (!matching) {
			const hour = parisHour(epoch * 1000);
			matching = windowKeys.flatMap((key, index) => {
				const allowed = options.windows[key];
				return allowed === null || allowed.includes(hour) ? [index] : [];
			});
			hours.set(slot, matching);
		}
		return matching;
	};

	type Row = {
		day: string;
		journey: string;
		line: string;
		direction: string;
		stopId: number;
		seq: number;
		aimed: number;
		actual: number;
		near: number | null;
	};
	const journeys = new Map<string, Row[]>();
	const rows = db
		.prepare(
			`SELECT day, journey, line, direction, stop_id AS stopId, stop_order AS seq, aimed, actual, near
			 FROM passages
			 WHERE line IN (${placeholders(lines)}) AND day BETWEEN ? AND ?`,
		)
		.iterate(...lines, from, to) as IterableIterator<Row>;
	for (const row of rows) {
		if (!collectors.has(`${row.line}|${row.direction}`)) {
			continue;
		}
		const key = `${row.day}|${row.journey}`;
		const list = journeys.get(key);
		if (list) {
			list.push(row);
		} else {
			journeys.set(key, [row]);
		}
	}

	for (const passages of journeys.values()) {
		const period = periodOf(passages[0].day);
		const collector = collectors.get(`${passages[0].line}|${passages[0].direction}`);
		if (!period || !collector) {
			continue;
		}
		passages.sort((a, b) => a.seq - b.seq);
		const timed = passages.some((row) => row.near !== null);
		let previous: { row: Row; index: number } | null = null;
		let anchor: { seq: number; index: number } | null = null;
		for (const row of passages) {
			const index = collector.index.get(row.stopId);
			if (index === undefined) {
				previous = null;
				anchor = null;
				continue;
			}
			if (timed && anchor && row.seq - anchor.seq === index - anchor.index) {
				for (let missed = anchor.index + 1; missed < index; missed++) {
					for (const window of windowsAt(row.aimed)) {
						collector.dwells[period][missed][window].n++;
					}
				}
			}
			anchor = { seq: row.seq, index };
			if (row.seq <= 1) {
				continue;
			}
			for (const window of windowsAt(row.aimed)) {
				collector.delays[period][index][window].push(row.actual - row.aimed);
				if (row.near !== null) {
					const dwell = collector.dwells[period][index][window];
					dwell.n++;
					dwell.total += Math.min(row.near, MAX_DWELL_S);
				}
			}
			if (previous && previous.index + 1 === index) {
				const planned = row.aimed - previous.row.aimed;
				const actual = row.actual - previous.row.actual;
				if (actual > 0 && actual < planned * 3 + 600) {
					for (const window of windowsAt(previous.row.aimed)) {
						const samples = collector.segments[period][previous.index][window];
						samples.planned.push(planned);
						samples.actual.push(actual);
					}
				}
			}
			previous = { row, index };
		}
	}

	const stopsById = patternStops([
		...new Set([...collectors.values()].flatMap((item) => item.stopIds)),
	]);

	const byWindow = <T>(pick: (window: number) => Record<Period, T[]>) =>
		Object.fromEntries(windowKeys.map((key, index) => [key, pick(index)])) as Record<
			Window,
			Record<Period, T[]>
		>;
	const byPeriod = <T>(pick: (period: Period) => T[]) =>
		Object.fromEntries(PERIODS.map((period) => [period, pick(period)])) as Record<Period, T[]>;

	const profiles: RouteProfile<Window>[] = [];
	for (const collector of collectors.values()) {
		const stops = collector.stopIds.map((id) => stopsById.get(id));
		if (stops.some((stop) => !stop)) {
			continue;
		}
		const known = stops as ProfileStop[];
		const segments = byWindow((window) =>
			byPeriod((period) =>
				collector.segments[period].map((perWindow): SegmentStat => {
					const samples = perWindow[window];
					return samples.actual.length >= MIN_SAMPLES
						? [samples.actual.length, median(samples.planned), median(samples.actual)]
						: null;
				}),
			),
		);
		const delays = byWindow((window) =>
			byPeriod((period) =>
				collector.delays[period].map((perWindow): StopStat => {
					const values = perWindow[window];
					return values.length >= MIN_SAMPLES ? [values.length, median(values)] : null;
				}),
			),
		);
		const dwells = byWindow((window) =>
			byPeriod((period) =>
				collector.dwells[period].map((perWindow): StopStat => {
					const { n, total } = perWindow[window];
					return n >= MIN_DWELL_SAMPLES ? [n, Math.round(total / n)] : null;
				}),
			),
		);
		const measured = windowKeys.some((key) =>
			PERIODS.some((period) => segments[key][period].some((stat) => stat !== null)),
		);
		if (!measured) {
			continue;
		}
		profiles.push({
			key: `${collector.line}|${collector.direction}`,
			line: collector.line,
			direction: collector.direction,
			headsign: known.at(-1)!.name,
			stops: known.map((stop) => ({ ...stop, lat: round(stop.lat), lon: round(stop.lon) })),
			paths: segmentPaths(routes, collector.line, collector.direction, known),
			segments,
			delays,
			dwells,
		});
	}

	if (profileCache.size > 40) {
		profileCache.clear();
	}
	profileCache.set(options.cacheKey, profiles);
	return profiles;
}
