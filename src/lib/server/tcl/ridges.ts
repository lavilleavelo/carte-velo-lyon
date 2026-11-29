import { getTclDb } from './db';
import { mainPatterns, patternStops, pointAt, project, segmentPaths } from './profiles';
import type { Period, Ranges, TravelDirection } from './report';
import { getTclRoutes, type RouteCollection } from './routes';

export const RIDGE_STEP_M = 25;

const MAX_OFFSET_M = 50;
const CELL_OFFSET_M = 75;
const TERMINUS_M = 150;
const BACK_M = 60;
const AHEAD_M = 1500;
const DETOUR_COST = 0.05;
const ROUTE_CHUNK = 40;
const KERNEL = [1, 2, 3, 2, 1];
const STRETCH_LEAD_BINS = 1;
const CELL_BINS = [-2, -1, 0, 1];
const PERIODS: Period[] = ['before', 'after'];
const DIRECTIONS: TravelDirection[] = ['outbound', 'inbound'];

type Position = [number, number];

type Shape = {
	points: Position[];
	xs: number[];
	ys: number[];
	lengths: number[];
	box: [minX: number, minY: number, maxX: number, maxY: number];
	bins: number;
};

export type RidgeTrack = Shape & {
	line: string;
	direction: TravelDirection;
	json: string;
	stops: { name: string; at: number }[];
};

type Sums = { passes: number[]; lost: number[]; spent: number[] };

export type RidgeRow = Sums & { line: string; direction: string; path: string };

export type RidgeValues = {
	passes: number[];
	lost: (number | null)[];
	spent: (number | null)[];
};

export type Ridge = {
	key: string;
	line: string;
	direction: TravelDirection;
	headsign: string;
	step: number;
	points: number[];
	stops: { name: string; bin: number }[];
	stretchLead: number;
	values: Record<Period, RidgeValues | null>;
};

const ridgeCache = new Map<string, Ridge[]>();

function shapeOf(points: Position[]): Shape {
	const xs: number[] = [];
	const ys: number[] = [];
	const lengths = [0];
	const box: Shape['box'] = [Infinity, Infinity, -Infinity, -Infinity];
	points.forEach((point, index) => {
		const { x, y } = project(point);
		xs.push(x);
		ys.push(y);
		box[0] = Math.min(box[0], x);
		box[1] = Math.min(box[1], y);
		box[2] = Math.max(box[2], x);
		box[3] = Math.max(box[3], y);
		if (index > 0) {
			lengths.push(lengths[index - 1] + Math.hypot(x - xs[index - 1], y - ys[index - 1]));
		}
	});
	return {
		points,
		xs,
		ys,
		lengths,
		box,
		bins: Math.max(1, Math.ceil(lengths[lengths.length - 1] / RIDGE_STEP_M)),
	};
}

function segmentIndex(lengths: number[], at: number): number {
	let low = 0;
	let high = lengths.length - 2;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (lengths[middle] <= at) {
			low = middle;
		} else {
			high = middle - 1;
		}
	}
	return low;
}

function nearest(
	shape: Shape,
	x: number,
	y: number,
	maxOffset: number,
	hint: number | null,
): number | null {
	const { xs, ys, lengths, box } = shape;
	if (
		x < box[0] - maxOffset ||
		y < box[1] - maxOffset ||
		x > box[2] + maxOffset ||
		y > box[3] + maxOffset
	) {
		return null;
	}
	const first = hint === null ? 0 : segmentIndex(lengths, hint - BACK_M);
	const last = hint === null ? xs.length - 2 : segmentIndex(lengths, hint + AHEAD_M);
	let best: number | null = null;
	let bestScore = Infinity;
	for (let index = first; index <= last; index++) {
		const dx = xs[index + 1] - xs[index];
		const dy = ys[index + 1] - ys[index];
		const squared = dx * dx + dy * dy;
		const u =
			squared === 0
				? 0
				: Math.max(0, Math.min(1, ((x - xs[index]) * dx + (y - ys[index]) * dy) / squared));
		const distance = Math.hypot(xs[index] + u * dx - x, ys[index] + u * dy - y);
		if (distance > maxOffset) {
			continue;
		}
		const at = lengths[index] + u * Math.sqrt(squared);
		const score = distance + (hint === null ? 0 : Math.abs(at - hint) * DETOUR_COST);
		if (score < bestScore) {
			bestScore = score;
			best = at;
		}
	}
	return best;
}

function binOf(shape: Shape, at: number): number {
	return Math.min(shape.bins - 1, Math.max(0, Math.floor(at / RIDGE_STEP_M)));
}

function stretchOf(track: RidgeTrack): number[] {
	const starts = track.stops.map((stop) => binOf(track, stop.at) - STRETCH_LEAD_BINS);
	let index = 0;
	return Array.from({ length: track.bins }, (_, bin) => {
		while (index + 1 < starts.length && starts[index + 1] <= bin) {
			index++;
		}
		return index;
	});
}

function emptySums(bins: number): Sums {
	const zeros = () => Array.from({ length: bins }, () => 0);
	return { passes: zeros(), lost: zeros(), spent: zeros() };
}

export function lineTrack(
	routes: RouteCollection,
	line: string,
	direction: TravelDirection,
): RidgeTrack | null {
	const stopIds = mainPatterns(line).get(direction);
	if (!stopIds) {
		return null;
	}
	const known = patternStops(stopIds);
	const stops = stopIds.flatMap((id) => known.get(id) ?? []);
	if (stops.length !== stopIds.length) {
		return null;
	}
	const points: Position[] = [];
	const starts: number[] = [];
	for (const path of segmentPaths(routes, line, direction, stops)) {
		const joined = points.length > 0 && points[points.length - 1].join() === path[0].join();
		starts.push(joined ? points.length - 1 : points.length);
		for (const point of path) {
			if (points.length === 0 || points[points.length - 1].join() !== point.join()) {
				points.push(point);
			}
		}
	}
	if (points.length < 2) {
		return null;
	}
	const shape = shapeOf(points);
	return {
		...shape,
		line,
		direction,
		json: JSON.stringify(points),
		stops: stops.map((stop, index) => ({
			name: stop.name,
			at: shape.lengths[Math.min(starts[index] ?? points.length - 1, points.length - 1)],
		})),
	};
}

export async function ridgeTracks(): Promise<Map<string, RidgeTrack>> {
	const db = getTclDb();
	const seen = db
		.prepare("SELECT DISTINCT line FROM delays WHERE line NOT LIKE '\\_%' ESCAPE '\\'")
		.all() as { line: string }[];
	const lines = (
		seen.length > 0
			? seen
			: (db.prepare('SELECT DISTINCT line FROM gtfs_trips').all() as { line: string }[])
	).map((row) => row.line);
	const tracks = new Map<string, RidgeTrack>();
	for (let start = 0; start < lines.length; start += ROUTE_CHUNK) {
		const chunk = lines.slice(start, start + ROUTE_CHUNK);
		const routes = await getTclRoutes(chunk);
		for (const line of chunk) {
			for (const direction of DIRECTIONS) {
				const track = lineTrack(routes, line, direction);
				if (track) {
					tracks.set(`${line}|${direction}`, track);
				}
			}
		}
	}
	return tracks;
}

export function createRidgeCollector(tracks: Map<string, RidgeTrack>) {
	const sums = new Map<string, Sums>();
	return {
		locate(lineKey: string, lat: number, lon: number, hint: number | null): number | null {
			const track = tracks.get(lineKey);
			if (!track) {
				return null;
			}
			const { x, y } = project([lon, lat]);
			return (
				(hint === null ? null : nearest(track, x, y, MAX_OFFSET_M, hint)) ??
				nearest(track, x, y, MAX_OFFSET_M, null)
			);
		},
		add(
			lineKey: string,
			from: number | null,
			to: number | null,
			lost: number,
			seconds: number,
		): void {
			const track = tracks.get(lineKey);
			if (!track || from === null || to === null || from - to > BACK_M) {
				return;
			}
			let sum = sums.get(lineKey);
			if (!sum) {
				sum = emptySums(track.bins);
				sums.set(lineKey, sum);
			}
			const a = to < from ? (from + to) / 2 : from;
			const b = to < from ? a : to;
			const span = b - a;
			const first = binOf(track, a);
			if (span < 1) {
				sum.lost[first] += lost;
				sum.spent[first] += seconds;
				return;
			}
			const last = binOf(track, b);
			for (let bin = first; bin <= last; bin++) {
				const start = bin * RIDGE_STEP_M;
				const share = (Math.min(b, start + RIDGE_STEP_M) - Math.max(a, start)) / span;
				if (share <= 0) {
					continue;
				}
				sum.lost[bin] += lost * share;
				sum.spent[bin] += seconds * share;
				const middle = start + RIDGE_STEP_M / 2;
				if (a <= middle && middle < b) {
					sum.passes[bin]++;
				}
			}
		},
		rows(): RidgeRow[] {
			return [...sums].flatMap(([lineKey, sum]) => {
				const track = tracks.get(lineKey);
				if (!track || !sum.passes.some((count) => count > 0)) {
					return [];
				}
				return [
					{
						line: track.line,
						direction: track.direction,
						path: track.json,
						passes: sum.passes,
						lost: sum.lost.map(Math.round),
						spent: sum.spent.map(Math.round),
					},
				];
			});
		},
	};
}

export function storeRidges(day: string, rows: RidgeRow[]): void {
	const db = getTclDb();
	const insertPath = db.prepare(
		'INSERT OR IGNORE INTO ridge_paths (line, direction, points) VALUES (?, ?, ?)',
	);
	const pathId = db.prepare(
		'SELECT id FROM ridge_paths WHERE line = ? AND direction = ? AND points = ?',
	);
	const insert = db.prepare(
		'INSERT INTO ridges (line, direction, day, path, passes, lost, spent) VALUES (?, ?, ?, ?, ?, ?, ?)',
	);
	for (const row of rows) {
		insertPath.run(row.line, row.direction, row.path);
		const { id } = pathId.get(row.line, row.direction, row.path) as { id: number };
		insert.run(
			row.line,
			row.direction,
			day,
			id,
			JSON.stringify(row.passes),
			JSON.stringify(row.lost),
			JSON.stringify(row.spent),
		);
	}
}

function binMapping(track: RidgeTrack, pathId: number, cache: Map<number, number[] | null>) {
	if (cache.has(pathId)) {
		return cache.get(pathId) ?? null;
	}
	const row = getTclDb().prepare('SELECT points FROM ridge_paths WHERE id = ?').get(pathId) as
		| { points: string }
		| undefined;
	let mapping: number[] | null = null;
	if (row && row.points !== track.json) {
		const old = shapeOf(JSON.parse(row.points) as Position[]);
		mapping = Array.from({ length: old.bins }, (_, bin) => {
			const { x, y } = project(pointAt(old.points, old.lengths, (bin + 0.5) * RIDGE_STEP_M));
			const at = nearest(track, x, y, MAX_OFFSET_M, null);
			return at === null ? -1 : binOf(track, at);
		});
	}
	cache.set(pathId, mapping);
	return mapping;
}

function dayFilter(weekdays: readonly number[] | null): string {
	return weekdays ? `AND CAST(strftime('%w', day) AS INTEGER) IN (${weekdays.join(',')})` : '';
}

function addCells(
	sums: Sums,
	track: RidgeTrack,
	range: { from: string; to: string },
	weekdays: readonly number[] | null,
	cell: { lat: number; lon: number },
): void {
	const rows = getTclDb()
		.prepare(
			`SELECT lat_index, lon_index, SUM(journeys) AS journeys, SUM(lost_s) AS lost, SUM(bus_s) AS spent
			 FROM cells c
			 WHERE line = ? AND direction = ? AND day BETWEEN ? AND ? ${dayFilter(weekdays)}
			   AND NOT EXISTS (
			     SELECT 1 FROM ridges r
			     WHERE r.line = c.line AND r.direction = c.direction AND r.day = c.day
			   )
			 GROUP BY lat_index, lon_index`,
		)
		.all(track.line, track.direction, range.from, range.to) as {
		lat_index: number;
		lon_index: number;
		journeys: number;
		lost: number;
		spent: number;
	}[];
	let journeys = 0;
	for (const row of rows) {
		const { x, y } = project([(row.lon_index + 0.5) * cell.lon, (row.lat_index + 0.5) * cell.lat]);
		const at = nearest(track, x, y, CELL_OFFSET_M, null);
		if (at === null) {
			continue;
		}
		journeys = Math.max(journeys, row.journeys);
		const center = Math.round(at / RIDGE_STEP_M);
		const bins = CELL_BINS.map((offset) => center + offset).filter(
			(bin) => bin >= 0 && bin < track.bins,
		);
		for (const bin of bins) {
			sums.lost[bin] += row.lost / bins.length;
			sums.spent[bin] += row.spent / bins.length;
		}
	}
	for (let bin = 0; bin < track.bins; bin++) {
		sums.passes[bin] += journeys;
	}
}

function periodValues(
	track: RidgeTrack,
	range: { from: string; to: string },
	weekdays: readonly number[] | null,
	cell: { lat: number; lon: number },
	minJourneys: number,
	mappings: Map<number, number[] | null>,
): RidgeValues | null {
	const sums = emptySums(track.bins);
	const rows = getTclDb()
		.prepare(
			`SELECT path, passes, lost, spent FROM ridges
			 WHERE line = ? AND direction = ? AND day BETWEEN ? AND ? ${dayFilter(weekdays)}`,
		)
		.all(track.line, track.direction, range.from, range.to) as {
		path: number;
		passes: string;
		lost: string;
		spent: string;
	}[];
	for (const row of rows) {
		const mapping = binMapping(track, row.path, mappings);
		for (const key of ['passes', 'lost', 'spent'] as const) {
			const target = sums[key];
			(JSON.parse(row[key]) as number[]).forEach((value, bin) => {
				const to = mapping ? mapping[bin] : bin;
				if (to >= 0 && to < target.length) {
					target[to] += value;
				}
			});
		}
	}
	addCells(sums, track, range, weekdays, cell);

	const values: RidgeValues = { passes: [], lost: [], spent: [] };
	const reach = (KERNEL.length - 1) / 2;
	const edge = TERMINUS_M / RIDGE_STEP_M;
	const first = Math.min(edge, track.bins);
	const last = Math.max(first, track.bins - edge) - 1;
	for (let bin = 0; bin < track.bins; bin++) {
		let weight = 0;
		let passes = 0;
		let lost = 0;
		let spent = 0;
		for (let offset = -reach; offset <= reach; offset++) {
			const at = bin + offset;
			if (at < first || at > last) {
				continue;
			}
			const factor = KERNEL[offset + reach];
			weight += factor;
			passes += factor * sums.passes[at];
			lost += factor * sums.lost[at];
			spent += factor * sums.spent[at];
		}
		const measured = bin >= first && bin <= last && passes / weight >= minJourneys;
		const per100 = 1000 / RIDGE_STEP_M / passes;
		values.passes.push(weight > 0 ? Math.round(passes / weight) : 0);
		values.lost.push(measured ? Math.round(lost * per100) / 10 || 0 : null);
		values.spent.push(measured ? Math.round(spent * per100) / 10 || 0 : null);
	}
	const stretch = stretchOf(track);
	const totals = new Map<number, { lost: number; passes: number }>();
	for (let bin = first; bin <= last; bin++) {
		const total = totals.get(stretch[bin]) ?? { lost: 0, passes: 0 };
		total.lost += sums.lost[bin];
		total.passes += sums.passes[bin];
		totals.set(stretch[bin], total);
	}
	values.lost = values.lost.map((value, bin) => {
		const total = totals.get(stretch[bin]);
		if (value === null || !total || total.passes === 0) {
			return value;
		}
		return Math.round((total.lost * 1000) / RIDGE_STEP_M / total.passes) / 10 || 0;
	});
	return values.spent.some((value) => value !== null) ? values : null;
}

function encode(points: Position[]): number[] {
	const encoded: number[] = [];
	let previousLon = 0;
	let previousLat = 0;
	for (const [lon, lat] of points) {
		const scaledLon = Math.round(lon * 1e5);
		const scaledLat = Math.round(lat * 1e5);
		encoded.push(scaledLon - previousLon, scaledLat - previousLat);
		previousLon = scaledLon;
		previousLat = scaledLat;
	}
	return encoded;
}

export function ridgeProfiles(options: {
	cacheKey: string;
	lines: string[];
	directions: Record<string, TravelDirection> | null;
	ranges: Ranges;
	weekdays: readonly number[] | null;
	routes: RouteCollection;
	cell: { lat: number; lon: number };
	minJourneys: number;
}): Ridge[] {
	const cached = ridgeCache.get(options.cacheKey);
	if (cached) {
		return cached;
	}
	const ridges: Ridge[] = [];
	for (const line of options.lines) {
		for (const direction of DIRECTIONS) {
			const wanted = options.directions?.[line];
			const track =
				wanted && wanted !== direction ? null : lineTrack(options.routes, line, direction);
			if (!track) {
				continue;
			}
			const mappings = new Map<number, number[] | null>();
			const values = Object.fromEntries(
				PERIODS.map((period) => [
					period,
					periodValues(
						track,
						options.ranges[period],
						options.weekdays,
						options.cell,
						options.minJourneys,
						mappings,
					),
				]),
			) as Record<Period, RidgeValues | null>;
			if (PERIODS.every((period) => values[period] === null)) {
				continue;
			}
			ridges.push({
				key: `${line}|${direction}`,
				line,
				direction,
				headsign: track.stops[track.stops.length - 1].name,
				step: RIDGE_STEP_M,
				points: encode(
					Array.from({ length: track.bins }, (_, bin) =>
						pointAt(
							track.points,
							track.lengths,
							Math.min((bin + 0.5) * RIDGE_STEP_M, track.lengths[track.lengths.length - 1]),
						),
					),
				),
				stops: track.stops.map((stop) => ({ name: stop.name, bin: binOf(track, stop.at) })),
				stretchLead: STRETCH_LEAD_BINS,
				values,
			});
		}
	}
	if (ridgeCache.size > 40) {
		ridgeCache.clear();
	}
	ridgeCache.set(options.cacheKey, ridges);
	return ridges;
}
