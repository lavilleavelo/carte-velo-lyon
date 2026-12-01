const LAT0 = 45.76;
const LON0 = 4.85;
const METERS_PER_DEGREE = 111_320;
const LON_SCALE = Math.cos((LAT0 * Math.PI) / 180);
const MAX_HEADING_GAP = 75;
const MAX_STOP_GAP_M = 35;
const SAME_STOP_M = 20;

export type RoutePath = {
	x: Float64Array;
	y: Float64Array;
	cum: Float64Array;
	tangent: Float32Array;
	stops: Float64Array;
	length: number;
};

export type Located = { lon: number; lat: number; bearing: number };

function toX(lon: number): number {
	return (lon - LON0) * METERS_PER_DEGREE * LON_SCALE;
}

function toY(lat: number): number {
	return (lat - LAT0) * METERS_PER_DEGREE;
}

export function decodePath(encoded: number[]): RoutePath | null {
	const count = encoded.length >> 1;
	if (count < 2) {
		return null;
	}
	const x = new Float64Array(count);
	const y = new Float64Array(count);
	const cum = new Float64Array(count);
	const tangent = new Float32Array(count);
	let lon = 0;
	let lat = 0;
	for (let index = 0; index < count; index++) {
		lon += encoded[index * 2];
		lat += encoded[index * 2 + 1];
		x[index] = toX(lon / 1e5);
		y[index] = toY(lat / 1e5);
		if (index > 0) {
			const dx = x[index] - x[index - 1];
			const dy = y[index] - y[index - 1];
			cum[index] = cum[index - 1] + Math.hypot(dx, dy);
			tangent[index] = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
		}
	}
	return { x, y, cum, tangent, stops: new Float64Array(0), length: cum[count - 1] };
}

export function pathCoordinates(path: RoutePath): [number, number][] {
	return Array.from(path.x, (x, index): [number, number] => [
		LON0 + x / (METERS_PER_DEGREE * LON_SCALE),
		LAT0 + path.y[index] / METERS_PER_DEGREE,
	]);
}

export function projectOnPath(
	path: RoutePath,
	lon: number,
	lat: number,
	from = -Infinity,
	to = Infinity,
	bearing: number | null = null,
): { s: number; distance: number } {
	const px = toX(lon);
	const py = toY(lat);
	let best = { s: 0, distance: Infinity };
	for (let index = 1; index < path.x.length; index++) {
		if (path.cum[index] < from || path.cum[index - 1] > to) {
			continue;
		}
		if (
			bearing !== null &&
			Math.abs(((bearing - path.tangent[index] + 540) % 360) - 180) > MAX_HEADING_GAP
		) {
			continue;
		}
		const ax = path.x[index - 1];
		const ay = path.y[index - 1];
		const dx = path.x[index] - ax;
		const dy = path.y[index] - ay;
		const span = dx * dx + dy * dy;
		const ratio =
			span === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / span));
		const distance = Math.hypot(px - (ax + dx * ratio), py - (ay + dy * ratio));
		if (distance < best.distance) {
			best = { s: path.cum[index - 1] + Math.sqrt(span) * ratio, distance };
		}
	}
	return best;
}

export function locateOnPath(path: RoutePath, s: number): Located {
	const clamped = Math.min(path.length, Math.max(0, s));
	let low = 1;
	let high = path.x.length - 1;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (path.cum[middle] < clamped) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	const ax = path.x[low - 1];
	const ay = path.y[low - 1];
	const dx = path.x[low] - ax;
	const dy = path.y[low] - ay;
	const span = path.cum[low] - path.cum[low - 1];
	const ratio = span === 0 ? 0 : (clamped - path.cum[low - 1]) / span;
	return {
		lon: LON0 + (ax + dx * ratio) / (METERS_PER_DEGREE * LON_SCALE),
		lat: LAT0 + (ay + dy * ratio) / METERS_PER_DEGREE,
		bearing: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360,
	};
}

export function attachStops(path: RoutePath, encoded: number[]): void {
	const along: number[] = [];
	for (let index = 0; index + 1 < encoded.length; index += 2) {
		const projected = projectOnPath(path, encoded[index] / 1e5, encoded[index + 1] / 1e5);
		if (projected.distance <= MAX_STOP_GAP_M) {
			along.push(projected.s);
		}
	}
	along.sort((a, b) => a - b);
	path.stops = Float64Array.from(
		along.filter((value, index) => index === 0 || value - along[index - 1] > SAME_STOP_M),
	);
}

export function stopAhead(path: RoutePath, s: number, margin: number): number {
	for (const stop of path.stops) {
		if (stop > s + margin) {
			return stop;
		}
	}
	return Infinity;
}

export function slicePath(path: RoutePath, from: number, to: number): [number, number][] {
	const start = locateOnPath(path, from);
	const end = locateOnPath(path, to);
	const coordinates: [number, number][] = [[start.lon, start.lat]];
	for (let index = 0; index < path.x.length; index++) {
		if (path.cum[index] > from && path.cum[index] < to) {
			coordinates.push([
				LON0 + path.x[index] / (METERS_PER_DEGREE * LON_SCALE),
				LAT0 + path.y[index] / METERS_PER_DEGREE,
			]);
		}
	}
	coordinates.push([end.lon, end.lat]);
	return coordinates;
}

export type TraceResponse = {
	lines: Record<string, { d: string; p: number[] }[]>;
	stops?: Record<string, { outbound: number[]; inbound: number[] }>;
};

export function readTraces(body: TraceResponse): Map<string, RoutePath[]> {
	const found = new Map<string, RoutePath[]>();
	for (const [line, traces] of Object.entries(body.lines)) {
		for (const trace of traces) {
			const path = decodePath(trace.p);
			if (!path) {
				continue;
			}
			const stops = body.stops?.[line];
			if (stops) {
				attachStops(
					path,
					trace.d === 'outbound'
						? stops.outbound
						: trace.d === 'inbound'
							? stops.inbound
							: [...stops.outbound, ...stops.inbound],
				);
			}
			const key = `${line}|${trace.d}`;
			found.set(key, [...(found.get(key) ?? []), path]);
		}
	}
	return found;
}
