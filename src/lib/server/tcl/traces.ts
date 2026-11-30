import { getTclDb } from './db';
import { getGtfsStatus } from './gtfs';
import { lineName } from './lineNames';

const WFS_URL = 'https://data.grandlyon.com/geoserver/sytral/ows';
const LAYERS = [
	'sytral:tcl_sytral.tcllignebus_2_0_0',
	'sytral:tcl_sytral.tcllignetram_2_0_0',
	'sytral:tcl_sytral.tcllignemf_2_0_0',
	'sytral:tcl_sytral.tcllignefluv',
	'sytral:rx_rhonexpress.rxligne_2_0_0',
];
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const EMPTY_AGE_MS = 60 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
const CHUNK = 25;
const MAX_LINES = 300;
const KNOWN_TTL_MS = 60 * 60 * 1000;
const JOIN_M = 30;
const TOLERANCE_M = 3;
const STOP_REACH_M = 60;
const LAT0 = 45.76;
const METERS_PER_DEGREE = 111_320;
const LON_SCALE = Math.cos((LAT0 * Math.PI) / 180);

type Position = [number, number];

export type TracePath = { d: 'outbound' | 'inbound' | 'any'; p: number[] };

export type LineStops = { outbound: number[]; inbound: number[] };

type Side = 'outbound' | 'inbound';

const SIDES: Side[] = ['outbound', 'inbound'];
const OPPOSITE: Record<Side, Side> = { outbound: 'inbound', inbound: 'outbound' };

let lastFailureAt = 0;
let sampleTrips: { version: string; byLine: Map<string, Record<Side, number[]>> } | null = null;
const orientedCache = new Map<string, { key: string; paths: TracePath[] }>();
let known: { at: number; lines: Set<string>; stops: Map<string, LineStops> } | null = null;
let queue: Promise<void> = Promise.resolve();

function meters(a: Position, b: Position): number {
	return Math.hypot(
		(b[0] - a[0]) * METERS_PER_DEGREE * LON_SCALE,
		(b[1] - a[1]) * METERS_PER_DEGREE,
	);
}

function stitch(parts: Position[][]): Position[][] {
	const remaining = parts.filter((part) => part.length > 1).map((part) => [...part]);
	const chains: Position[][] = [];
	while (remaining.length > 0) {
		let chain = remaining.shift() as Position[];
		let grown = true;
		while (grown) {
			grown = false;
			for (let index = 0; index < remaining.length; index++) {
				const part = remaining[index];
				const head = chain[0];
				const tail = chain[chain.length - 1];
				const first = part[0];
				const last = part[part.length - 1];
				if (meters(tail, first) <= JOIN_M) {
					chain = [...chain, ...part.slice(1)];
				} else if (meters(tail, last) <= JOIN_M) {
					chain = [...chain, ...part.reverse().slice(1)];
				} else if (meters(head, last) <= JOIN_M) {
					chain = [...part, ...chain.slice(1)];
				} else if (meters(head, first) <= JOIN_M) {
					chain = [...part.reverse(), ...chain.slice(1)];
				} else {
					continue;
				}
				remaining.splice(index, 1);
				grown = true;
				break;
			}
		}
		chains.push(chain);
	}
	return chains;
}

function simplify(points: Position[]): Position[] {
	if (points.length < 3) {
		return points;
	}
	const flat = points.map(
		([lon, lat]) =>
			[lon * METERS_PER_DEGREE * LON_SCALE, lat * METERS_PER_DEGREE] as [number, number],
	);
	const keep = new Uint8Array(points.length);
	keep[0] = 1;
	keep[points.length - 1] = 1;
	const stack: [number, number][] = [[0, points.length - 1]];
	while (stack.length > 0) {
		const [from, to] = stack.pop() as [number, number];
		const [ax, ay] = flat[from];
		const [bx, by] = flat[to];
		const dx = bx - ax;
		const dy = by - ay;
		const length = Math.hypot(dx, dy) || 1e-9;
		let worst = -1;
		let worstDistance = TOLERANCE_M;
		for (let index = from + 1; index < to; index++) {
			const [px, py] = flat[index];
			const distance = Math.abs((px - ax) * dy - (py - ay) * dx) / length;
			if (distance > worstDistance) {
				worstDistance = distance;
				worst = index;
			}
		}
		if (worst >= 0) {
			keep[worst] = 1;
			stack.push([from, worst], [worst, to]);
		}
	}
	return points.filter((_, index) => keep[index] === 1);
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

function decode(encoded: number[]): Position[] {
	const points: Position[] = [];
	let lon = 0;
	let lat = 0;
	for (let index = 0; index + 1 < encoded.length; index += 2) {
		lon += encoded[index];
		lat += encoded[index + 1];
		points.push([lon / 1e5, lat / 1e5]);
	}
	return points;
}

function stopSequences(line: string): Record<Side, Position[][]> {
	const db = getTclDb();
	const version = getGtfsStatus().importedAt ?? '';
	if (!sampleTrips || sampleTrips.version !== version) {
		const byLine = new Map<string, Record<Side, number[]>>();
		const rows = db
			.prepare(
				'SELECT line, direction, MIN(id) AS low, MAX(id) AS high FROM gtfs_trips GROUP BY line, direction',
			)
			.all() as { line: string; direction: string; low: number; high: number }[];
		for (const row of rows) {
			if (row.direction !== 'outbound' && row.direction !== 'inbound') {
				continue;
			}
			const trips = byLine.get(row.line) ?? { outbound: [], inbound: [] };
			trips[row.direction] = [...new Set([row.low, row.high])];
			byLine.set(row.line, trips);
		}
		sampleTrips = { version, byLine };
	}
	const trips = sampleTrips.byLine.get(line) ?? sampleTrips.byLine.get(lineName(line));
	const stops = db.prepare(
		`SELECT s.lon, s.lat FROM gtfs_stop_times st JOIN gtfs_stops s ON s.id = st.stop_id
		 WHERE st.trip = ? ORDER BY st.seq`,
	);
	const read = (side: Side) =>
		(trips?.[side] ?? []).map((trip) =>
			(stops.all(trip) as { lon: number; lat: number }[]).map(
				(row): Position => [row.lon, row.lat],
			),
		);
	return { outbound: read('outbound'), inbound: read('inbound') };
}

function fit(points: Position[], sequences: Position[][]): { score: number; gap: number } {
	const x = points.map(([lon]) => lon * METERS_PER_DEGREE * LON_SCALE);
	const y = points.map(([, lat]) => lat * METERS_PER_DEGREE);
	const cum = [0];
	for (let index = 1; index < points.length; index++) {
		cum.push(cum[index - 1] + Math.hypot(x[index] - x[index - 1], y[index] - y[index - 1]));
	}
	let score = 0;
	let total = 0;
	let count = 0;
	for (const sequence of sequences) {
		let previous: number | null = null;
		for (const [lon, lat] of sequence) {
			const px = lon * METERS_PER_DEGREE * LON_SCALE;
			const py = lat * METERS_PER_DEGREE;
			let along = 0;
			let nearest = Infinity;
			for (let index = 1; index < points.length; index++) {
				const dx = x[index] - x[index - 1];
				const dy = y[index] - y[index - 1];
				const span = dx * dx + dy * dy;
				const ratio =
					span === 0
						? 0
						: Math.min(
								1,
								Math.max(0, ((px - x[index - 1]) * dx + (py - y[index - 1]) * dy) / span),
							);
				const distance = Math.hypot(
					px - (x[index - 1] + dx * ratio),
					py - (y[index - 1] + dy * ratio),
				);
				if (distance < nearest) {
					nearest = distance;
					along = cum[index - 1] + Math.sqrt(span) * ratio;
				}
			}
			if (nearest > STOP_REACH_M) {
				continue;
			}
			if (previous !== null) {
				score += Math.sign(along - previous);
			}
			previous = along;
			total += nearest;
			count += 1;
		}
	}
	return { score, gap: count > 0 ? total / count : Infinity };
}

function orient(line: string, paths: TracePath[]): TracePath[] {
	const sequences = stopSequences(line);
	if (sequences.outbound.length + sequences.inbound.length === 0) {
		return paths;
	}
	const traces = paths.map((path) => {
		const points = decode(path.p);
		const fits = {
			outbound: fit(points, sequences.outbound),
			inbound: fit(points, sequences.inbound),
		};
		const score = fits.outbound.score - fits.inbound.score;
		const runs: Side | null = score > 0 ? 'outbound' : score < 0 ? 'inbound' : null;
		const backward = path.d !== 'any' && runs === OPPOSITE[path.d];
		const mislabelled = backward && fits[path.d as Side].gap > fits[OPPOSITE[path.d as Side]].gap;
		return { path, points, runs, backward, mislabelled };
	});
	const backward = traces.filter((trace) => trace.backward);
	const swapped =
		backward.every((trace) => trace.mislabelled) &&
		SIDES.every((side) => backward.some((trace) => trace.path.d === side));
	const oriented = traces.map(
		({ path, points, runs, backward }): TracePath & { runs: Side | null } =>
			backward && !swapped
				? { d: path.d, p: encode(points.reverse()), runs: OPPOSITE[runs as Side] }
				: { ...path, runs },
	);
	for (const side of SIDES) {
		if (oriented.some((trace) => trace.runs === side)) {
			continue;
		}
		for (const trace of [...oriented]) {
			if (trace.d === 'any' && trace.runs === OPPOSITE[side]) {
				oriented.push({ d: 'any', p: encode(decode(trace.p).reverse()), runs: side });
			}
		}
	}
	return oriented.map(({ d, p }) => ({ d, p }));
}

function orientedPaths(row: { line: string; fetched_at: number; paths: string }): TracePath[] {
	const key = `${row.fetched_at}|${getGtfsStatus().importedAt ?? ''}`;
	const cached = orientedCache.get(row.line);
	if (cached?.key === key) {
		return cached.paths;
	}
	let paths = JSON.parse(row.paths) as TracePath[];
	try {
		paths = orient(row.line, paths);
	} catch (error) {
		console.error('[tcl] traces orientation failed:', error);
	}
	orientedCache.set(row.line, { key, paths });
	return paths;
}

async function download(layer: string, lines: string[]): Promise<Map<string, TracePath[]>> {
	const list = lines.map((line) => `'${line}'`).join(',');
	const params = new URLSearchParams({
		SERVICE: 'WFS',
		VERSION: '2.0.0',
		request: 'GetFeature',
		typename: layer,
		outputFormat: 'application/json',
		SRSNAME: 'EPSG:4326',
		CQL_FILTER: `ligne IN (${list}) OR code_ligne IN (${list})`,
	});
	const response = await fetch(`${WFS_URL}?${params}`, {
		headers: { 'User-Agent': 'carte-velo-lyon' },
		signal: AbortSignal.timeout(30_000),
	});
	if (!response.ok) {
		throw new Error(`HTTP ${response.status}`);
	}
	const data = (await response.json()) as {
		features?: { properties?: Record<string, unknown>; geometry?: Record<string, unknown> }[];
	};
	const byLine = new Map<string, TracePath[]>();
	for (const feature of data.features ?? []) {
		const names = new Set(
			[feature.properties?.ligne, feature.properties?.code_ligne]
				.map((value) => String(value ?? '').toUpperCase())
				.filter((value) => value !== ''),
		);
		const geometry = feature.geometry ?? {};
		if (names.size === 0 || !Array.isArray(geometry.coordinates)) {
			continue;
		}
		const parts = (
			geometry.type === 'MultiLineString' ? geometry.coordinates : [geometry.coordinates]
		) as Position[][];
		const sens = String(feature.properties?.sens ?? '').toLowerCase();
		const direction = sens === 'aller' ? 'outbound' : sens === 'retour' ? 'inbound' : 'any';
		const encoded = stitch(parts).map(
			(chain): TracePath => ({ d: direction, p: encode(simplify(chain)) }),
		);
		for (const name of names) {
			byLine.set(name, [...(byLine.get(name) ?? []), ...encoded]);
		}
	}
	return byLine;
}

async function refresh(lines: string[]): Promise<void> {
	const db = getTclDb();
	const known = new Set(
		(
			db
				.prepare(
					`SELECT line FROM traces
					 WHERE fetched_at > ? AND (paths != '[]' OR fetched_at > ?)
					   AND line IN (${lines.map(() => '?').join(',')})`,
				)
				.all(Date.now() - MAX_AGE_MS, Date.now() - EMPTY_AGE_MS, ...lines) as { line: string }[]
		).map((row) => row.line),
	);
	const missing = lines.filter((line) => !known.has(line));
	const upsert = db.prepare(
		`INSERT INTO traces (line, fetched_at, paths) VALUES (?, ?, ?)
		 ON CONFLICT(line) DO UPDATE SET fetched_at = excluded.fetched_at, paths = excluded.paths`,
	);
	for (let start = 0; start < missing.length; start += CHUNK) {
		const chunk = missing.slice(start, start + CHUNK);
		const settled = await Promise.allSettled(LAYERS.map((layer) => download(layer, chunk)));
		const results = settled.flatMap((result) =>
			result.status === 'fulfilled' ? [result.value] : [],
		);
		if (results.length === 0) {
			throw new Error('no line layer answered');
		}
		for (const line of chunk) {
			const paths = results.flatMap((byLine) => byLine.get(line) ?? []);
			upsert.run(line, Date.now(), JSON.stringify(paths));
		}
	}
}

function knownStops() {
	if (!known || Date.now() - known.at > KNOWN_TTL_MS) {
		const rows = getTclDb().prepare('SELECT lat, lon, lines FROM stops').all() as {
			lat: number;
			lon: number;
			lines: string;
		}[];
		const stops = new Map<string, LineStops>();
		for (const row of rows) {
			for (const entry of row.lines.split(',')) {
				const [line, side] = entry.split(':');
				if (!line) {
					continue;
				}
				const sides = stops.get(line) ?? { outbound: [], inbound: [] };
				(side === 'R' ? sides.inbound : sides.outbound).push(
					Math.round(row.lon * 1e5),
					Math.round(row.lat * 1e5),
				);
				stops.set(line, sides);
			}
		}
		known = { at: Date.now(), lines: new Set(stops.keys()), stops };
	}
	return known;
}

function safeLines(lines: string[]): string[] {
	const served = knownStops().lines;
	return [...new Set(lines.map((line) => line.toUpperCase()))]
		.filter((line) => /^[A-Z0-9]+$/.test(line) && (served.has(line) || served.has(lineName(line))))
		.slice(0, MAX_LINES);
}

export function lineStops(lines: string[]): Record<string, LineStops> {
	const stops = knownStops().stops;
	return Object.fromEntries(
		safeLines(lines).flatMap((line) => {
			const found = stops.get(line) ?? stops.get(lineName(line));
			return found ? [[line, found]] : [];
		}),
	);
}

export async function lineTraces(lines: string[]): Promise<Record<string, TracePath[]>> {
	const safe = safeLines(lines);
	if (safe.length === 0) {
		return {};
	}
	const read = () =>
		getTclDb()
			.prepare(
				`SELECT line, fetched_at, paths FROM traces WHERE line IN (${safe.map(() => '?').join(',')})`,
			)
			.all(...safe) as { line: string; fetched_at: number; paths: string }[];
	let rows = read();
	const fresh = new Set(
		rows
			.filter(
				(row) => Date.now() - row.fetched_at < (row.paths === '[]' ? EMPTY_AGE_MS : MAX_AGE_MS),
			)
			.map((row) => row.line),
	);
	if (safe.some((line) => !fresh.has(line)) && Date.now() - lastFailureAt >= RETRY_MS) {
		queue = queue.then(() =>
			refresh(safe).catch((error) => {
				lastFailureAt = Date.now();
				console.error('[tcl] traces download failed:', error);
			}),
		);
		await queue;
		rows = read();
	}
	return Object.fromEntries(rows.map((row) => [row.line, orientedPaths(row)]));
}
