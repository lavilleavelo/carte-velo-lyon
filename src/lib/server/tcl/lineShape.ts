import { getTclDb } from './db';
import { lineName } from './lineNames';
import { getTclRoutes, type RouteFeature } from './routes';

export type LineStop = {
	id: number;
	name: string;
	lat: number;
	lon: number;
	outbound: boolean;
	inbound: boolean;
};

export type LineShape = { line: string; routes: RouteFeature[]; stops: LineStop[] };

export async function lineShape(line: string): Promise<LineShape | null> {
	if (!/^[A-Z0-9]+$/.test(line)) {
		return null;
	}
	const name = lineName(line);
	const rows = getTclDb()
		.prepare('SELECT id, name, lat, lon, lines FROM stops WHERE lines LIKE ?')
		.all(`%${name}:%`) as { id: number; name: string; lat: number; lon: number; lines: string }[];
	const stops: LineStop[] = [];
	for (const row of rows) {
		const sides = row.lines
			.split(',')
			.map((entry) => entry.split(':'))
			.filter(([code]) => code === name)
			.map(([, side]) => side);
		if (sides.length > 0) {
			stops.push({
				id: row.id,
				name: row.name,
				lat: Math.round(row.lat * 1e5) / 1e5,
				lon: Math.round(row.lon * 1e5) / 1e5,
				outbound: sides.includes('A'),
				inbound: sides.includes('R'),
			});
		}
	}
	if (stops.length === 0) {
		return null;
	}
	const routes = await getTclRoutes([name]);
	return { line, routes: routes.features, stops };
}

const UNDERGROUND_LINES = ['A', 'B', 'C', 'D', 'F1', 'F2'];

export async function undergroundShapes(): Promise<LineShape[]> {
	const shapes = await Promise.all(UNDERGROUND_LINES.map((line) => lineShape(line)));
	return shapes
		.filter((shape): shape is LineShape => shape !== null)
		.map((shape) => {
			const outbound = shape.routes.filter(
				(route) => route.properties.direction.toLowerCase() === 'aller',
			);
			const names = new Set<string>();
			return {
				line: shape.line,
				routes: outbound.length > 0 ? outbound : shape.routes.slice(0, 1),
				stops: shape.stops.filter((stop) => {
					if (names.has(stop.name)) {
						return false;
					}
					names.add(stop.name);
					return true;
				}),
			};
		});
}
