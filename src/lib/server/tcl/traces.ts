import { getTclDb } from './db';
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
const LAT0 = 45.76;
const METERS_PER_DEGREE = 111_320;
const LON_SCALE = Math.cos((LAT0 * Math.PI) / 180);

type Position = [number, number];

export type TracePath = { d: 'outbound' | 'inbound' | 'any'; p: number[] };

export type LineStops = { outbound: number[]; inbound: number[] };

let lastFailureAt = 0;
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
	return Object.fromEntries(rows.map((row) => [row.line, JSON.parse(row.paths) as TracePath[]]));
}
