export type TrafficControls = { signals: number[]; stops: number[]; giveWays: number[] };

type OverpassNode = { type: string; lat: number; lon: number; tags?: Record<string, string> };

const MERGE_M = 20;
const METERS_PER_DEGREE = 111_320;
const LON_SCALE = Math.cos((45.76 * Math.PI) / 180);

function cellOf(node: OverpassNode): [number, number] {
	return [
		Math.floor((node.lon * METERS_PER_DEGREE * LON_SCALE) / MERGE_M),
		Math.floor((node.lat * METERS_PER_DEGREE) / MERGE_M),
	];
}

function meters(a: OverpassNode, b: OverpassNode): number {
	return Math.hypot(
		(b.lon - a.lon) * METERS_PER_DEGREE * LON_SCALE,
		(b.lat - a.lat) * METERS_PER_DEGREE,
	);
}

function encode(nodes: OverpassNode[]): number[] {
	return nodes.flatMap((node) => [Math.round(node.lon * 1e5), Math.round(node.lat * 1e5)]);
}

export function compactTrafficControls(raw: {
	elements?: OverpassNode[];
	remark?: string;
}): TrafficControls {
	const nodes = (raw.elements ?? []).filter(
		(element) => element.type === 'node' && Number.isFinite(element.lat),
	);
	if (nodes.length === 0 || (raw.remark && /error/i.test(raw.remark))) {
		throw new Error(`Overpass returned no traffic controls${raw.remark ? `: ${raw.remark}` : ''}`);
	}
	const junctions = nodes.filter((node) => node.tags?.highway === 'traffic_signals');
	const grid = new Map<string, OverpassNode[]>();
	for (const node of junctions) {
		const [x, y] = cellOf(node);
		const key = `${x}|${y}`;
		grid.set(key, [...(grid.get(key) ?? []), node]);
	}
	const nearJunction = (node: OverpassNode) => {
		const [x, y] = cellOf(node);
		for (let dx = -1; dx <= 1; dx++) {
			for (let dy = -1; dy <= 1; dy++) {
				for (const other of grid.get(`${x + dx}|${y + dy}`) ?? []) {
					if (meters(node, other) <= MERGE_M) {
						return true;
					}
				}
			}
		}
		return false;
	};
	const crossings = nodes.filter(
		(node) =>
			node.tags?.highway !== 'traffic_signals' &&
			node.tags?.crossing === 'traffic_signals' &&
			!nearJunction(node),
	);
	return {
		signals: encode([...junctions, ...crossings]),
		stops: encode(nodes.filter((node) => node.tags?.highway === 'stop')),
		giveWays: encode(nodes.filter((node) => node.tags?.highway === 'give_way')),
	};
}
