export type TrafficSign = [lon: number, lat: number, ...bearings: number[]];

export type TrafficControls = { signals: number[]; stops: TrafficSign[]; giveWays: TrafficSign[] };

export type LineTrafficControls = {
	lines: string[];
	signals: number[][];
	stops: number[][];
	giveWays: number[][];
};

type OverpassElement = {
	type: string;
	id: number;
	lat?: number;
	lon?: number;
	tags?: Record<string, string>;
	nodes?: number[];
	geometry?: { lat: number; lon: number }[];
};

type RouteCollection = {
	features?: {
		properties?: Record<string, unknown> | null;
		geometry?: { type?: string; coordinates?: unknown } | null;
	}[];
};

type Segment = { ax: number; ay: number; bx: number; by: number; bearing: number; line: number };

const MERGE_M = 20;
const SIGNAL_M = 15;
const SIGN_M = 12;
const PARALLEL_DEG = 35;
const CELL_M = 40;
const LAT0 = 45.76;
const LON0 = 4.85;
const METERS_PER_DEGREE = 111_320;
const LON_SCALE = Math.cos((LAT0 * Math.PI) / 180);

const toX = (lon: number) => (lon - LON0) * METERS_PER_DEGREE * LON_SCALE;
const toY = (lat: number) => (lat - LAT0) * METERS_PER_DEGREE;
const cellKey = (x: number, y: number) => `${Math.floor(x / CELL_M)}|${Math.floor(y / CELL_M)}`;

function axis(ax: number, ay: number, bx: number, by: number): number {
	return ((Math.atan2(bx - ax, by - ay) * 180) / Math.PI + 360) % 180 | 0;
}

function axisGap(a: number, b: number): number {
	const gap = Math.abs(a - b) % 180;
	return Math.min(gap, 180 - gap);
}

function signBearings(node: OverpassElement, ways: OverpassElement[]): number[] {
	const bearings: number[] = [];
	for (const way of ways) {
		const geometry = way.geometry ?? [];
		const index = way.nodes?.indexOf(node.id) ?? -1;
		if (index < 0 || geometry.length < 2) {
			continue;
		}
		const from = geometry[Math.max(0, index - 1)];
		const to = geometry[Math.min(geometry.length - 1, index + 1)];
		bearings.push(axis(toX(from.lon), toY(from.lat), toX(to.lon), toY(to.lat)));
	}
	return bearings;
}

export function compactTrafficControls(raw: {
	elements?: OverpassElement[];
	remark?: string;
}): TrafficControls {
	const elements = raw.elements ?? [];
	const nodes = elements.filter(
		(element): element is OverpassElement & { lat: number; lon: number } =>
			element.type === 'node' && Number.isFinite(element.lat) && Number.isFinite(element.lon),
	);
	if (nodes.length === 0 || (raw.remark && /error/i.test(raw.remark))) {
		throw new Error(`Overpass returned no traffic controls${raw.remark ? `: ${raw.remark}` : ''}`);
	}
	const waysByNode = new Map<number, OverpassElement[]>();
	for (const way of elements) {
		if (way.type !== 'way') {
			continue;
		}
		for (const id of way.nodes ?? []) {
			waysByNode.set(id, [...(waysByNode.get(id) ?? []), way]);
		}
	}
	const junctions = nodes.filter((node) => node.tags?.highway === 'traffic_signals');
	const grid = new Map<string, OverpassElement[]>();
	for (const node of junctions) {
		const key = cellKey(toX(node.lon), toY(node.lat));
		grid.set(key, [...(grid.get(key) ?? []), node]);
	}
	const nearJunction = (node: { lat: number; lon: number }) => {
		const x = toX(node.lon);
		const y = toY(node.lat);
		for (let dx = -1; dx <= 1; dx++) {
			for (let dy = -1; dy <= 1; dy++) {
				for (const other of grid.get(cellKey(x + dx * CELL_M, y + dy * CELL_M)) ?? []) {
					if (Math.hypot(toX(other.lon ?? 0) - x, toY(other.lat ?? 0) - y) <= MERGE_M) {
						return true;
					}
				}
			}
		}
		return false;
	};
	const signals = [
		...junctions,
		...nodes.filter(
			(node) =>
				node.tags?.highway !== 'traffic_signals' &&
				node.tags?.crossing === 'traffic_signals' &&
				!nearJunction(node),
		),
	];
	const signs = (kind: string) =>
		nodes
			.filter((node) => node.tags?.highway === kind)
			.map(
				(node): TrafficSign => [
					Math.round(node.lon * 1e5),
					Math.round(node.lat * 1e5),
					...signBearings(node, waysByNode.get(node.id) ?? []),
				],
			);
	return {
		signals: signals.flatMap((node) => [Math.round(node.lon * 1e5), Math.round(node.lat * 1e5)]),
		stops: signs('stop'),
		giveWays: signs('give_way'),
	};
}

function routeSegments(routes: RouteCollection[]): { lines: string[]; segments: Segment[] } {
	const lines: string[] = [];
	const indexes = new Map<string, number>();
	const segments: Segment[] = [];
	for (const collection of routes) {
		for (const feature of collection.features ?? []) {
			const name = String(feature.properties?.ligne ?? '')
				.trim()
				.toUpperCase();
			const geometry = feature.geometry;
			if (name === '' || !geometry || !Array.isArray(geometry.coordinates)) {
				continue;
			}
			if (!indexes.has(name)) {
				indexes.set(name, lines.length);
				lines.push(name);
			}
			const line = indexes.get(name) as number;
			const parts = (
				geometry.type === 'MultiLineString' ? geometry.coordinates : [geometry.coordinates]
			) as [number, number][][];
			for (const part of parts) {
				for (let index = 1; index < part.length; index++) {
					const ax = toX(part[index - 1][0]);
					const ay = toY(part[index - 1][1]);
					const bx = toX(part[index][0]);
					const by = toY(part[index][1]);
					if (ax !== bx || ay !== by) {
						segments.push({ ax, ay, bx, by, bearing: axis(ax, ay, bx, by), line });
					}
				}
			}
		}
	}
	return { lines, segments };
}

function segmentGrid(segments: Segment[]): Map<string, Segment[]> {
	const grid = new Map<string, Segment[]>();
	for (const segment of segments) {
		const minX = Math.floor((Math.min(segment.ax, segment.bx) - SIGNAL_M) / CELL_M);
		const maxX = Math.floor((Math.max(segment.ax, segment.bx) + SIGNAL_M) / CELL_M);
		const minY = Math.floor((Math.min(segment.ay, segment.by) - SIGNAL_M) / CELL_M);
		const maxY = Math.floor((Math.max(segment.ay, segment.by) + SIGNAL_M) / CELL_M);
		for (let x = minX; x <= maxX; x++) {
			for (let y = minY; y <= maxY; y++) {
				const key = `${x}|${y}`;
				const list = grid.get(key);
				if (list) {
					list.push(segment);
				} else {
					grid.set(key, [segment]);
				}
			}
		}
	}
	return grid;
}

function distance(segment: Segment, x: number, y: number): number {
	const dx = segment.bx - segment.ax;
	const dy = segment.by - segment.ay;
	const ratio = Math.min(
		1,
		Math.max(0, ((x - segment.ax) * dx + (y - segment.ay) * dy) / (dx * dx + dy * dy)),
	);
	return Math.hypot(x - (segment.ax + dx * ratio), y - (segment.ay + dy * ratio));
}

export function trafficControlsOnLines(
	controls: TrafficControls,
	routes: RouteCollection[],
): LineTrafficControls {
	const { lines, segments } = routeSegments(routes);
	const grid = segmentGrid(segments);
	const linesAt = (lon: number, lat: number, radius: number, bearings: number[] | null) => {
		const x = toX(lon / 1e5);
		const y = toY(lat / 1e5);
		const found = new Set<number>();
		for (const segment of grid.get(cellKey(x, y)) ?? []) {
			if (
				!found.has(segment.line) &&
				distance(segment, x, y) <= radius &&
				(bearings === null ||
					bearings.every((bearing) => axisGap(bearing, segment.bearing) <= PARALLEL_DEG))
			) {
				found.add(segment.line);
			}
		}
		return [...found].sort((a, b) => a - b);
	};
	const signals: number[][] = [];
	for (let index = 0; index + 1 < controls.signals.length; index += 2) {
		const [lon, lat] = [controls.signals[index], controls.signals[index + 1]];
		const on = linesAt(lon, lat, SIGNAL_M, null);
		if (on.length > 0) {
			signals.push([lon, lat, ...on]);
		}
	}
	const signs = (list: TrafficSign[]) =>
		list.flatMap(([lon, lat, ...bearings]) => {
			const on = bearings.length > 0 ? linesAt(lon, lat, SIGN_M, bearings) : [];
			return on.length > 0 ? [[lon, lat, ...on]] : [];
		});
	return { lines, signals, stops: signs(controls.stops), giveWays: signs(controls.giveWays) };
}
