const LAT0 = 45.76;
const LON0 = 4.85;
const METERS_PER_DEGREE = 111_320;
const LON_SCALE = Math.cos((LAT0 * Math.PI) / 180);

export type RoutePath = {
	x: Float64Array;
	y: Float64Array;
	cum: Float64Array;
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
	let lon = 0;
	let lat = 0;
	for (let index = 0; index < count; index++) {
		lon += encoded[index * 2];
		lat += encoded[index * 2 + 1];
		x[index] = toX(lon / 1e5);
		y[index] = toY(lat / 1e5);
		cum[index] =
			index === 0
				? 0
				: cum[index - 1] + Math.hypot(x[index] - x[index - 1], y[index] - y[index - 1]);
	}
	return { x, y, cum, length: cum[count - 1] };
}

export function projectOnPath(
	path: RoutePath,
	lon: number,
	lat: number,
	from = -Infinity,
	to = Infinity,
): { s: number; distance: number } {
	const px = toX(lon);
	const py = toY(lat);
	let best = { s: 0, distance: Infinity };
	for (let index = 1; index < path.x.length; index++) {
		if (path.cum[index] < from || path.cum[index - 1] > to) {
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
