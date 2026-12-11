import type {
	Feature,
	FeatureCollection,
	Geometry,
	LineString,
	MultiPolygon,
	Polygon,
	Position,
} from 'geojson';
import communeMetadata from '$lib/data/communeMetadata.json';
import communesIndex from '$lib/data/communes/_index.json';
import gapWidths from '$lib/data/public-space-gaps.json';
import {
	LYON_ARRONDISSEMENT_INSEE,
	LYON_ARRONDISSEMENT_INSEE_SET,
	LYON_INSEE,
	isLyonArrondissementInsee,
} from '$lib/config/lyon';
import {
	getCachedGrandLyonData,
	getCachedOverpassCyclewaysData,
	getCachedOverpassParkingsData,
	getCachedOverpassTramTracksData,
} from '$lib/server/cache';
import { featureByInsee } from '$lib/server/communeBoundary';
import { compressedBody, type CompressedBody } from '$lib/server/compressedBody';
import { EMPTY_FEATURE_COLLECTION, bboxOfGeom, pointInGeom } from '$lib/utils/geoFilter';
import { classifyOsmCycleway } from '$lib/utils/osmCycleway';
import {
	FAST_ROAD_SPEED,
	NARROW_SIDEWALK_WIDTH,
	PUBLIC_SPACE_ACCESS,
	PUBLIC_SPACE_ESTIMATED,
	PUBLIC_SPACE_EXCLUDED,
	PUBLIC_SPACE_UNMEASURED,
	PUBLIC_SPACE_ZCA,
	TRAM_TRACK_WIDTH,
	type PublicSpaceAreas,
	type PublicSpaceCycleProps,
	type PublicSpaceMapData,
	type PublicSpaceMapScope,
	type PublicSpaceOffStreetProps,
	type PublicSpacePageData,
	type PublicSpaceSejourProps,
	type PublicSpaceStreetProps,
	type PublicSpaceTramProps,
	type PublicSpaceZone,
} from '$lib/utils/publicSpace';

const BANDE_WIDTH = 1.5;
const PISTE_WIDTH = 2;
const PISTE_BIDIRECTIONAL_WIDTH = 3;
const VOIE_VERTE_WIDTH = 3;
const BIKE_PARKING_M2_PER_PLACE = 1;
const UNKNOWN_DRIVING_WIDTH = 6;
const CYCLE_SAMPLE_M = 10;
const LANE_MATCH_DISTANCE = 8;
const TRACK_MATCH_DISTANCE = 30;
const TRACK_SIDE_MARGIN = 3;
const TRACK_KERB_GAP = 1.5;
const PARALLEL_MIN_COS = 0.8;
const PEDESTRIAN_SPEED = 5;
const TRAM_SAMPLE_M = 10;
const DEDICATED_CYCLE_SHARE = 0.5;
const TUNNEL_NAME = /^(tunnel|tremie)\b/;
const PATH_NAME = /^(chemin|sentier|sente|voie)\b/;
const FAST_ROAD_OWNER = /^État$|VRT|BPNL/;
const MIN_REFERENCE_STREETS = 30;

const METRES_PER_DEG_LAT = 110574;
const METRES_PER_DEG_LNG = 111320 * Math.cos((45.76 * Math.PI) / 180);
const GRID_CELL = 50;

type Props = Record<string, unknown>;
type Bbox = [number, number, number, number];
type Excluded = PublicSpaceStreetProps['ex'];
type StreetKind = 'measured' | 'excluded' | 'street' | 'pedestrian' | 'fast' | 'path';

const blockGaps: Record<string, number> = gapWidths;

interface OverpassPoint {
	lat: number;
	lon: number;
}

interface OverpassElement {
	type: string;
	tags?: Record<string, string>;
	geometry?: OverpassPoint[];
	members?: { role?: string; geometry?: OverpassPoint[] }[];
}

interface OverpassData {
	elements: OverpassElement[];
}

interface OffStreetParking {
	insee: string;
	coordinates: Position[][][];
	m2: number;
	name: string;
	access: PublicSpaceOffStreetProps['a'];
	capacity: number;
}

interface Sources {
	streets: FeatureCollection;
	cycle: OverpassData;
	parking: FeatureCollection;
	parks: FeatureCollection;
	osmParkings: OverpassData;
	osmTram: OverpassData;
}

interface TramRun {
	insee: string;
	coordinates: Position[];
	lengthM: number;
	onRoadM: number;
}

interface Raw {
	trottoir: number;
	airePietonne: number;
	rencontre: number;
	stationnement: number;
	bus: number;
	circulee: number;
	circuleeZone30: number;
	bande: number;
	pisteChaussee: number;
	pisteTrottoir: number;
	arceauxChaussee: number;
	arceauxTrottoir: number;
	offStreet: number;
	offStreetCount: number;
	tramM: number;
	tramOnRoadM: number;
	bandeM: number;
	pisteM: number;
	bikeParkingPlaces: number;
	sejour: number;
	measuredM: number;
	unmeasuredM: number;
	estimatedM: number;
	estimatedPedestrianM: number;
	estimatedM2: number;
	fastM: number;
	pathM: number;
	tunnelM: number;
	privateM: number;
	sideM: number;
	narrowSideM: number;
	noSideM: number;
}

interface CycleSide {
	kind: 'bande' | 'piste';
	width: number;
}

interface CycleTags {
	own: 'piste' | 'shared' | null;
	width: number;
	left: CycleSide | null;
	right: CycleSide | null;
}

interface CycleRun {
	insee: string;
	coordinates: Position[];
	width: number;
	offset: number;
	onTrottoir: boolean;
	counted: boolean;
}

type CycleTotals = Pick<Raw, 'bande' | 'pisteChaussee' | 'pisteTrottoir' | 'bandeM' | 'pisteM'>;

interface CycleNetwork {
	runs: CycleRun[];
	totals: Map<string, CycleTotals>;
	streetCycle: boolean[];
}

interface StreetMatch {
	street: number;
	distance: number;
	left: boolean;
	sameDirection: boolean;
}

interface StreetWidths {
	w: number;
	c: number;
}

interface MapWidths extends StreetWidths {
	l: number;
	r: number;
	b: number;
}

interface TypicalStreet {
	w: number;
	drivenShare: number;
	side: number;
}

interface StreetSegment {
	ax: number;
	ay: number;
	bx: number;
	by: number;
	street: number;
}

interface Derived {
	streetInsee: string[];
	streetExcluded: Excluded[];
	streetKind: StreetKind[];
	widths: MapWidths[];
	grid: Map<string, StreetSegment[]>;
	cycle: CycleNetwork;
	parkInsee: (string | null)[];
	offStreet: OffStreetParking[];
	tram: TramRun[];
}

function emptyRaw(): Raw {
	return {
		trottoir: 0,
		airePietonne: 0,
		rencontre: 0,
		stationnement: 0,
		bus: 0,
		circulee: 0,
		circuleeZone30: 0,
		bande: 0,
		pisteChaussee: 0,
		pisteTrottoir: 0,
		arceauxChaussee: 0,
		arceauxTrottoir: 0,
		offStreet: 0,
		offStreetCount: 0,
		tramM: 0,
		tramOnRoadM: 0,
		bandeM: 0,
		pisteM: 0,
		bikeParkingPlaces: 0,
		sejour: 0,
		measuredM: 0,
		unmeasuredM: 0,
		estimatedM: 0,
		estimatedPedestrianM: 0,
		estimatedM2: 0,
		fastM: 0,
		pathM: 0,
		tunnelM: 0,
		privateM: 0,
		sideM: 0,
		narrowSideM: 0,
		noSideM: 0,
	};
}

function num(value: unknown): number {
	const n = typeof value === 'number' ? value : Number(value);
	return Number.isFinite(n) ? n : 0;
}

function str(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

function props(feature: Feature): Props {
	return (feature.properties ?? {}) as Props;
}

function round(value: number, digits: number): number {
	const k = 10 ** digits;
	return Math.round(value * k) / k;
}

function roundPosition(p: Position): Position {
	return [round(p[0], 6), round(p[1], 6)];
}

function toMetres(p: Position): [number, number] {
	return [(p[0] - 4.85) * METRES_PER_DEG_LNG, (p[1] - 45.75) * METRES_PER_DEG_LAT];
}

function distanceM(a: Position, b: Position): number {
	const [ax, ay] = toMetres(a);
	const [bx, by] = toMetres(b);
	return Math.hypot(bx - ax, by - ay);
}

function streetName(p: Props): string {
	return str(p.nomvoie1)
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
}

function streetExclusion(p: Props): Excluded {
	if (p.domanialite === 'Privé') return PUBLIC_SPACE_EXCLUDED.private;
	return TUNNEL_NAME.test(streetName(p)) ? PUBLIC_SPACE_EXCLUDED.tunnel : undefined;
}

function isFastRoad(p: Props): boolean {
	return num(p.limitationvitesse) >= FAST_ROAD_SPEED;
}

function isPedestrianStreet(p: Props, zca: PublicSpaceStreetProps['z']): boolean {
	const speed = num(p.limitationvitesse);
	return zca === PUBLIC_SPACE_ZCA.airePietonne || (speed > 0 && speed <= PEDESTRIAN_SPEED);
}

function streetWidths(p: Props, excluded: Excluded): MapWidths {
	const surface = num(p.surfacechaussee);
	if (excluded !== undefined || surface <= 0) return { w: 0, c: 0, l: 0, r: 0, b: 0 };
	const length = num(p.longueurcalculee);
	const w = num(p.largeurchaussee) || (length > 0 ? surface / length : 0);
	const b = Math.min(num(p.largeurcouloirbus), w);
	const c = isFastRoad(p) ? w : Math.max(Math.min(num(p.largeurcirculeechaussee) || w, w), b);
	return {
		w,
		c,
		l: num(p.largeurtrottoirgauche),
		r: num(p.largeurtrottoirdroit),
		b,
	};
}

function streetKind(p: Props, excluded: Excluded): StreetKind {
	if (excluded !== undefined) return 'excluded';
	if (num(p.surfacechaussee) > 0) return 'measured';
	if (isFastRoad(p) || FAST_ROAD_OWNER.test(str(p.domanialite))) return 'fast';
	if (!isPedestrianStreet(p, zcaCode(p))) return 'street';
	return !PATH_NAME.test(streetName(p)) && blockGaps[str(p.codetroncon)] > 0
		? 'pedestrian'
		: 'path';
}

function median(values: number[]): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function typicalStreets(
	streets: Feature[],
	kinds: StreetKind[],
	insees: string[],
	measured: MapWidths[],
): (insee: string) => TypicalStreet {
	const all: MapWidths[] = [];
	const byInsee = new Map<string, MapWidths[]>();
	streets.forEach((feature, index) => {
		const p = props(feature);
		if (kinds[index] !== 'measured' || isFastRoad(p) || !carZca(zcaCode(p))) return;
		all.push(measured[index]);
		const list = byInsee.get(insees[index]);
		if (list) list.push(measured[index]);
		else byInsee.set(insees[index], [measured[index]]);
	});
	const typical = (list: MapWidths[]): TypicalStreet => ({
		w: median(list.map((s) => s.w)),
		drivenShare: median(list.map((s) => (s.w > 0 ? s.c / s.w : 1))),
		side: median(list.map((s) => (s.l + s.r) / 2)),
	});
	const fallback = typical(all);
	const cache = new Map<string, TypicalStreet>();
	return (insee) => {
		let value = cache.get(insee);
		if (!value) {
			const list = byInsee.get(insee) ?? [];
			value = list.length >= MIN_REFERENCE_STREETS ? typical(list) : fallback;
			cache.set(insee, value);
		}
		return value;
	};
}

function estimatedWidths(p: Props, kind: StreetKind, typical: TypicalStreet): MapWidths {
	if (kind === 'pedestrian') return { w: blockGaps[str(p.codetroncon)], c: 0, l: 0, r: 0, b: 0 };
	return {
		w: typical.w,
		c: typical.w * typical.drivenShare,
		l: num(p.largeurtrottoirgauche) || typical.side,
		r: num(p.largeurtrottoirdroit) || typical.side,
		b: 0,
	};
}

function zcaCode(p: Props): PublicSpaceStreetProps['z'] {
	const zca = p.reglementationzca;
	if (zca === 'Aire Piétonne') return PUBLIC_SPACE_ZCA.airePietonne;
	if (zca === 'Zone de rencontre') return PUBLIC_SPACE_ZCA.rencontre;
	if (zca === 'Zone 30') return PUBLIC_SPACE_ZCA.zone30;
	return PUBLIC_SPACE_ZCA.none;
}

function carZca(zca: PublicSpaceStreetProps['z']): boolean {
	return zca === PUBLIC_SPACE_ZCA.none || zca === PUBLIC_SPACE_ZCA.zone30;
}

function ringArea(ring: Position[]): number {
	let sum = 0;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const [xi, yi] = toMetres(ring[i]);
		const [xj, yj] = toMetres(ring[j]);
		sum += xj * yi - xi * yj;
	}
	return Math.abs(sum) / 2;
}

function polygonParts(geom: Geometry): Position[][][] {
	if (geom.type === 'Polygon') return [geom.coordinates];
	if (geom.type === 'MultiPolygon') return geom.coordinates;
	return [];
}

function polygonArea(geom: Geometry): number {
	let area = 0;
	for (const rings of polygonParts(geom)) {
		area += ringArea(rings[0]);
		for (let i = 1; i < rings.length; i++) area -= ringArea(rings[i]);
	}
	return Math.max(area, 0);
}

function lineParts(geom: Geometry | null): Position[][] {
	if (!geom) return [];
	if (geom.type === 'LineString') return [geom.coordinates];
	if (geom.type === 'MultiLineString') return geom.coordinates;
	return [];
}

const communeShapes = [...featureByInsee.entries()].map(([insee, feature]) => ({
	insee,
	geometry: feature.geometry,
	bbox: bboxOfGeom(feature.geometry),
}));

const METROPOLE_INSEE = communeShapes.map((c) => c.insee);
const METROPOLE_INSEE_SET = new Set(METROPOLE_INSEE);

const populationByInsee = new Map(
	Object.entries(communeMetadata as Record<string, { population?: number | null }>).map(
		([insee, meta]) => [insee, meta.population ?? null],
	),
);

function communeAt(x: number, y: number): string | null {
	for (const c of communeShapes) {
		if (x < c.bbox[0] || x > c.bbox[2] || y < c.bbox[1] || y > c.bbox[3]) continue;
		if (pointInGeom(x, y, c.geometry)) return c.insee;
	}
	return null;
}

function lineMidpoint(parts: Position[][]): Position | null {
	const total = parts.reduce(
		(sum, part) => sum + part.slice(1).reduce((s, p, k) => s + distanceM(part[k], p), 0),
		0,
	);
	let rest = total / 2;
	for (const part of parts) {
		for (let k = 0; k < part.length - 1; k++) {
			const d = distanceM(part[k], part[k + 1]);
			if (rest <= d) {
				const t = d > 0 ? rest / d : 0;
				const [a, b] = [part[k], part[k + 1]];
				return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
			}
			rest -= d;
		}
	}
	return parts[0]?.[0] ?? null;
}

function featureInsee(insee: unknown, geom: Geometry | null): string {
	const known = str(insee);
	if (METROPOLE_INSEE_SET.has(known)) return known;
	const point = geom?.type === 'Point' ? geom.coordinates : lineMidpoint(lineParts(geom));
	return (point && communeAt(point[0], point[1])) ?? '';
}

function interiorPoint(rings: Position[][]): Position {
	const [, minY, , maxY] = bboxOfGeom({ type: 'Polygon', coordinates: [rings[0]] });
	const y = (minY + maxY) / 2;
	const xs: number[] = [];
	for (const ring of rings) {
		for (let k = 0; k < ring.length - 1; k++) {
			const [a, b] = [ring[k], ring[k + 1]];
			if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
		}
	}
	xs.sort((a, b) => a - b);
	let best: Position = rings[0][0];
	let width = 0;
	for (let k = 0; k + 1 < xs.length; k += 2) {
		if (xs[k + 1] - xs[k] > width) {
			width = xs[k + 1] - xs[k];
			best = [(xs[k] + xs[k + 1]) / 2, y];
		}
	}
	return best;
}

function polygonInsee(geom: Geometry): string | null {
	const polygons = polygonParts(geom).filter((rings) => rings[0]?.length >= 4);
	if (polygons.length === 0) return null;
	const [minX, minY, maxX, maxY] = bboxOfGeom(geom);
	const centre = communeAt((minX + maxX) / 2, (minY + maxY) / 2);
	if (centre) return centre;
	const largest = polygons.reduce((a, b) => (ringArea(b[0]) > ringArea(a[0]) ? b : a));
	const [x, y] = interiorPoint(largest);
	const inside = communeAt(x, y);
	if (inside) return inside;
	for (const p of largest[0]) {
		const insee = communeAt(p[0], p[1]);
		if (insee) return insee;
	}
	return null;
}

function unionBbox(insees: readonly string[]): Bbox | null {
	let box: Bbox | null = null;
	for (const c of communeShapes) {
		if (!insees.includes(c.insee)) continue;
		box = box
			? [
					Math.min(box[0], c.bbox[0]),
					Math.min(box[1], c.bbox[1]),
					Math.max(box[2], c.bbox[2]),
					Math.max(box[3], c.bbox[3]),
				]
			: [...c.bbox];
	}
	return box;
}

const EXCLUDED_PARKING_KINDS = new Set([
	'underground',
	'multi-storey',
	'rooftop',
	'garage_boxes',
	'carports',
	'sheds',
	'street_side',
	'lane',
	'on_kerb',
	'half_on_kerb',
	'shoulder',
	'layby',
]);
const PUBLIC_ACCESS = new Set(['yes', 'public', 'permissive']);
const RESTRICTED_ACCESS = new Set([
	'private',
	'customers',
	'permit',
	'residents',
	'employees',
	'delivery',
	'no',
]);

function overpassRing(points: OverpassPoint[] | undefined): Position[] {
	return (points ?? []).map((point) => [point.lon, point.lat]);
}

function samePosition(a: Position, b: Position): boolean {
	return a[0] === b[0] && a[1] === b[1];
}

function isClosedRing(ring: Position[]): boolean {
	return ring.length >= 4 && samePosition(ring[0], ring[ring.length - 1]);
}

function stitchRings(ways: Position[][]): Position[][] {
	const open = ways.filter((way) => way.length >= 2).map((way) => [...way]);
	const rings: Position[][] = [];
	while (open.length > 0) {
		let ring = open.pop()!;
		let extended = true;
		while (extended && !isClosedRing(ring)) {
			extended = false;
			const end = ring[ring.length - 1];
			for (let i = 0; i < open.length; i++) {
				const way = open[i];
				if (samePosition(way[0], end)) ring = ring.concat(way.slice(1));
				else if (samePosition(way[way.length - 1], end)) {
					ring = ring.concat([...way].reverse().slice(1));
				} else continue;
				open.splice(i, 1);
				extended = true;
				break;
			}
		}
		if (isClosedRing(ring)) rings.push(ring);
	}
	return rings;
}

function parkingPolygons(element: OverpassElement): Position[][][] {
	if (element.type === 'way') {
		const ring = overpassRing(element.geometry);
		return isClosedRing(ring) ? [[ring]] : [];
	}
	if (element.type !== 'relation') return [];
	const members = element.members ?? [];
	const ringsOf = (inner: boolean) =>
		stitchRings(
			members
				.filter((member) => (member.role === 'inner') === inner)
				.map((member) => overpassRing(member.geometry)),
		);
	const polygons = ringsOf(false).map((outer) => [outer]);
	for (const hole of ringsOf(true)) {
		const [x, y] = hole[0];
		const owner = polygons.find((rings) =>
			pointInGeom(x, y, { type: 'Polygon', coordinates: [rings[0]] }),
		);
		owner?.push(hole);
	}
	return polygons;
}

function ringCentroid(ring: Position[]): Position {
	let x = 0;
	let y = 0;
	for (let i = 0; i < ring.length - 1; i++) {
		x += ring[i][0];
		y += ring[i][1];
	}
	const n = Math.max(ring.length - 1, 1);
	return [x / n, y / n];
}

function onRoadway(
	grid: Map<string, StreetSegment[]>,
	roadwayWidths: number[],
	position: Position,
): boolean {
	const [x, y] = toMetres(position);
	const i = Math.floor(x / GRID_CELL);
	const j = Math.floor(y / GRID_CELL);
	for (let a = i - 1; a <= i + 1; a++) {
		for (let b = j - 1; b <= j + 1; b++) {
			for (const segment of grid.get(`${a},${b}`) ?? []) {
				const half = roadwayWidths[segment.street] / 2;
				if (half > 0 && distanceToSegment(x, y, segment) <= half) return true;
			}
		}
	}
	return false;
}

function offStreetParkings(
	osm: OverpassData,
	grid: Map<string, StreetSegment[]>,
	widths: MapWidths[],
): OffStreetParking[] {
	const value: OffStreetParking[] = [];
	const roadwayWidths = widths.map((s) => s.w);
	for (const element of osm.elements) {
		const tags = element.tags ?? {};
		if (EXCLUDED_PARKING_KINDS.has(tags.parking) || tags.location === 'underground') continue;
		const coordinates = parkingPolygons(element);
		if (coordinates.length === 0) continue;
		const m2 = polygonArea({ type: 'MultiPolygon', coordinates });
		if (m2 <= 0) continue;
		const largest = coordinates.reduce((a, b) => (ringArea(b[0]) > ringArea(a[0]) ? b : a));
		const centroid = ringCentroid(largest[0]);
		const insee = communeAt(centroid[0], centroid[1]);
		if (!insee || onRoadway(grid, roadwayWidths, centroid)) continue;
		value.push({
			insee,
			coordinates,
			m2,
			name: str(tags.name),
			access: PUBLIC_ACCESS.has(tags.access)
				? PUBLIC_SPACE_ACCESS.public
				: RESTRICTED_ACCESS.has(tags.access)
					? PUBLIC_SPACE_ACCESS.restricted
					: PUBLIC_SPACE_ACCESS.unknown,
			capacity: Math.max(0, Math.round(num(tags.capacity))),
		});
	}
	return value;
}

const EXCLUDED_TRAM_TUNNELS = new Set(['yes', 'building_passage', 'covered']);

function onRoadLength(
	grid: Map<string, StreetSegment[]>,
	drivenWidths: number[],
	a: Position,
	b: Position,
	length: number,
): number {
	const steps = Math.max(1, Math.ceil(length / TRAM_SAMPLE_M));
	let onRoad = 0;
	for (let s = 0; s < steps; s++) {
		const t = (s + 0.5) / steps;
		const point = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
		if (onRoadway(grid, drivenWidths, point)) onRoad += length / steps;
	}
	return onRoad;
}

function tramRuns(
	osm: OverpassData,
	grid: Map<string, StreetSegment[]>,
	drivenWidths: number[],
): TramRun[] {
	const value: TramRun[] = [];
	for (const element of osm.elements) {
		const tags = element.tags ?? {};
		if (element.type !== 'way' || tags.service || tags.covered === 'yes') continue;
		if (EXCLUDED_TRAM_TUNNELS.has(tags.tunnel)) continue;
		const line = overpassRing(element.geometry);
		let run: TramRun | null = null;
		for (let k = 0; k < line.length - 1; k++) {
			const a = line[k];
			const b = line[k + 1];
			const insee = communeAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
			if (!insee) {
				run = null;
				continue;
			}
			if (!run || run.insee !== insee) {
				run = { insee, coordinates: [a], lengthM: 0, onRoadM: 0 };
				value.push(run);
			}
			const length = distanceM(a, b);
			run.coordinates.push(b);
			run.lengthM += length;
			run.onRoadM += onRoadLength(grid, drivenWidths, a, b, length);
		}
	}
	return value;
}

const CYCLE_TOTAL_KEYS = ['bande', 'pisteChaussee', 'pisteTrottoir', 'bandeM', 'pisteM'] as const;

function cycleTags(tags: Record<string, string>): CycleTags | null {
	const spec: CycleTags = { own: null, width: 0, left: null, right: null };
	for (const c of classifyOsmCycleway(tags)) {
		if (c.typeamenagement === 'Voie verte') {
			if (tags.highway === 'pedestrian') return null;
			return { ...spec, own: 'shared', width: VOIE_VERTE_WIDTH };
		}
		const piste = c.typeamenagement === 'Piste Cyclable';
		if (!piste && (c.typeamenagement !== 'Bande Cyclable' || c.advisory)) continue;
		const oneway =
			c.side === 'center'
				? tags.oneway
				: (tags[`cycleway:${c.side}:oneway`] ?? tags['cycleway:both:oneway']);
		const twoWay = c.bidirectional && oneway !== '-1';
		const width = !piste ? BANDE_WIDTH : twoWay ? PISTE_BIDIRECTIONAL_WIDTH : PISTE_WIDTH;
		if (piste && tags.highway === 'cycleway') return { ...spec, own: 'piste', width };
		spec[c.side === 'right' ? 'right' : 'left'] = { kind: piste ? 'piste' : 'bande', width };
	}
	return spec.left || spec.right ? spec : null;
}

function parallelStreet(
	grid: Map<string, StreetSegment[]>,
	x: number,
	y: number,
	ux: number,
	uy: number,
	maxDistance: number,
): StreetMatch | null {
	const i = Math.floor(x / GRID_CELL);
	const j = Math.floor(y / GRID_CELL);
	let best: StreetMatch | null = null;
	for (let a = i - 1; a <= i + 1; a++) {
		for (let b = j - 1; b <= j + 1; b++) {
			for (const segment of grid.get(`${a},${b}`) ?? []) {
				const dx = segment.bx - segment.ax;
				const dy = segment.by - segment.ay;
				const dot = dx * ux + dy * uy;
				if (Math.abs(dot) < PARALLEL_MIN_COS * Math.hypot(dx, dy)) continue;
				const distance = distanceToSegment(x, y, segment);
				if (distance > maxDistance || (best && distance >= best.distance)) continue;
				best = {
					street: segment.street,
					distance,
					left: dx * (y - segment.ay) - dy * (x - segment.ax) > 0,
					sameDirection: dot > 0,
				};
			}
		}
	}
	return best;
}

function cycleNetwork(
	osm: OverpassData,
	streets: Feature[],
	grid: Map<string, StreetSegment[]>,
	widths: MapWidths[],
	kinds: StreetKind[],
): CycleNetwork {
	const matched = new Float64Array(streets.length);
	const carStreet = streets.map((feature) => carZca(zcaCode(props(feature))));
	const usable = kinds.map(
		(kind) => kind === 'measured' || kind === 'street' || kind === 'pedestrian',
	);
	const totals = new Map<string, CycleTotals>();
	const runs: CycleRun[] = [];

	const totalsFor = (insee: string): CycleTotals => {
		let value = totals.get(insee);
		if (!value) {
			value = { bande: 0, pisteChaussee: 0, pisteTrottoir: 0, bandeM: 0, pisteM: 0 };
			totals.set(insee, value);
		}
		return value;
	};

	const addRun = (spec: CycleTags, insee: string, coordinates: Position[]) => {
		const maxDistance = spec.own ? TRACK_MATCH_DISTANCE : LANE_MATCH_DISTANCE;
		const perStreet = new Map<number, number>();
		let lengthM = 0;
		let alongM = 0;
		let trottoirM = 0;
		let lateral = 0;
		for (let k = 0; k < coordinates.length - 1 && spec.own !== 'shared'; k++) {
			const [ax, ay] = toMetres(coordinates[k]);
			const [bx, by] = toMetres(coordinates[k + 1]);
			const length = Math.hypot(bx - ax, by - ay);
			if (length === 0) continue;
			lengthM += length;
			const steps = Math.ceil(length / CYCLE_SAMPLE_M);
			const step = length / steps;
			const ux = (bx - ax) / length;
			const uy = (by - ay) / length;
			for (let n = 0; n < steps; n++) {
				const t = (n + 0.5) / steps;
				const match = parallelStreet(
					grid,
					ax + t * (bx - ax),
					ay + t * (by - ay),
					ux,
					uy,
					maxDistance,
				);
				if (!match || !usable[match.street]) continue;
				const s = widths[match.street];
				if (spec.own) {
					const gap = match.distance - s.w / 2;
					if (gap > (match.left ? s.l : s.r) + TRACK_SIDE_MARGIN) continue;
					if (gap > TRACK_KERB_GAP || !carStreet[match.street]) trottoirM += step;
				} else {
					lateral += (match.left === match.sameDirection ? -1 : 1) * match.distance * step;
				}
				perStreet.set(match.street, (perStreet.get(match.street) ?? 0) + step);
				alongM += step;
			}
		}
		const counted = alongM > 0 && alongM * 2 >= lengthM;
		const total = counted ? totalsFor(insee) : null;
		if (counted) for (const [street, length] of perStreet) matched[street] += length;
		if (spec.own) {
			const onTrottoir = trottoirM * 2 > alongM;
			if (total && spec.own === 'piste') {
				total.pisteM += lengthM;
				total[onTrottoir ? 'pisteTrottoir' : 'pisteChaussee'] += alongM * spec.width;
			}
			runs.push({ insee, coordinates, width: spec.width, offset: 0, onTrottoir, counted });
			return;
		}
		let main = -1;
		for (const [street, length] of perStreet) {
			if (main < 0 || length > perStreet.get(main)!) main = street;
		}
		const driving = main >= 0 && widths[main].c > 0 ? widths[main].c : UNKNOWN_DRIVING_WIDTH;
		const shift = alongM > 0 ? lateral / alongM : 0;
		if (total && (spec.left?.kind === 'bande' || spec.right?.kind === 'bande')) {
			total.bandeM += lengthM;
		}
		if (total && (spec.left?.kind === 'piste' || spec.right?.kind === 'piste')) {
			total.pisteM += lengthM;
		}
		for (const sign of [1, -1]) {
			const side = sign > 0 ? spec.right : spec.left;
			if (!side) continue;
			const { width } = side;
			if (total) total[side.kind === 'bande' ? 'bande' : 'pisteChaussee'] += alongM * width;
			runs.push({
				insee,
				coordinates,
				width,
				offset: sign * Math.max(driving / 2 - width / 2, width / 2) - shift,
				onTrottoir: false,
				counted,
			});
		}
	};

	for (const element of osm.elements) {
		if (element.type !== 'way') continue;
		const spec = cycleTags(element.tags ?? {});
		if (!spec) continue;
		const line = overpassRing(element.geometry);
		let insee: string | null = null;
		let coordinates: Position[] = [];
		const flush = () => {
			if (insee && coordinates.length > 1) addRun(spec, insee, coordinates);
			coordinates = [];
		};
		for (let k = 0; k < line.length - 1; k++) {
			const a = line[k];
			const b = line[k + 1];
			const here = communeAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
			if (here !== insee) {
				flush();
				insee = here;
			}
			if (!here) continue;
			if (coordinates.length === 0) coordinates.push(a);
			coordinates.push(b);
		}
		flush();
	}

	return {
		runs,
		totals,
		streetCycle: streets.map((feature, index) => {
			const length = num(props(feature).longueurcalculee);
			return length > 0 && matched[index] >= length * DEDICATED_CYCLE_SHARE;
		}),
	};
}

function computeDerived(sources: Sources): Derived {
	const streets = sources.streets.features;
	const streetExcluded = streets.map((feature) => streetExclusion(props(feature)));
	const streetInsee = streets.map((feature) =>
		featureInsee(props(feature).insee1, feature.geometry),
	);
	const kinds = streets.map((feature, index) => streetKind(props(feature), streetExcluded[index]));
	const measured = streets.map((feature, index) =>
		streetWidths(props(feature), streetExcluded[index]),
	);
	const typical = typicalStreets(streets, kinds, streetInsee, measured);
	const widths = measured.map((s, index) => {
		const kind = kinds[index];
		return kind === 'street' || kind === 'pedestrian'
			? estimatedWidths(props(streets[index]), kind, typical(streetInsee[index]))
			: s;
	});
	const grid = buildStreetGrid(sources.streets);
	const drivenWidths = streets.map((feature, index) =>
		carZca(zcaCode(props(feature))) ? widths[index].c : 0,
	);
	return {
		streetInsee,
		streetExcluded,
		streetKind: kinds,
		widths,
		grid,
		cycle: cycleNetwork(sources.cycle, streets, grid, widths, kinds),
		parkInsee: sources.parks.features.map((feature) =>
			feature.geometry ? polygonInsee(feature.geometry) : null,
		),
		offStreet: offStreetParkings(sources.osmParkings, grid, widths),
		tram: tramRuns(sources.osmTram, grid, drivenWidths),
	};
}

function computeRaw(sources: Sources, derived: Derived): Map<string, Raw> {
	const byInsee = new Map<string, Raw>();
	const rawFor = (insee: unknown): Raw => {
		const key = str(insee);
		let raw = byInsee.get(key);
		if (!raw) {
			raw = emptyRaw();
			byInsee.set(key, raw);
		}
		return raw;
	};

	sources.streets.features.forEach((feature, index) => {
		const p = props(feature);
		const raw = rawFor(derived.streetInsee[index]);
		const length = num(p.longueurcalculee);
		const excluded = derived.streetExcluded[index];
		if (excluded === PUBLIC_SPACE_EXCLUDED.tunnel) {
			raw.tunnelM += length;
			return;
		}
		if (excluded === PUBLIC_SPACE_EXCLUDED.private) {
			raw.privateM += length;
			return;
		}
		const sidewalkRight = num(p.surfacetrottoirdroit);
		const sidewalkLeft = num(p.surfacetrottoirgauche);
		raw.trottoir += sidewalkRight + sidewalkLeft;
		const kind = derived.streetKind[index];
		if (kind === 'fast' || kind === 'path') {
			raw.unmeasuredM += length;
			if (kind === 'fast') raw.fastM += length;
			else raw.pathM += length;
			return;
		}
		const s = derived.widths[index];
		if (kind === 'pedestrian') {
			const area = Math.max(s.w * length - sidewalkRight - sidewalkLeft, 0);
			raw.airePietonne += area;
			raw.estimatedM += length;
			raw.estimatedPedestrianM += length;
			raw.estimatedM2 += area;
			return;
		}
		const estimated = kind === 'street';
		const zca = zcaCode(p);
		const chaussee = estimated ? s.w * length : num(p.surfacechaussee);
		if (estimated) {
			const sidewalks =
				(sidewalkLeft > 0 ? 0 : s.l * length) + (sidewalkRight > 0 ? 0 : s.r * length);
			raw.trottoir += sidewalks;
			raw.estimatedM += length;
			raw.estimatedM2 += chaussee + sidewalks;
		} else {
			raw.measuredM += length;
		}
		if (zca === PUBLIC_SPACE_ZCA.airePietonne) {
			raw.airePietonne += chaussee;
			return;
		}
		if (zca === PUBLIC_SPACE_ZCA.rencontre) {
			raw.rencontre += chaussee;
			return;
		}
		if (!estimated) {
			for (const side of [p.largeurtrottoirdroit, p.largeurtrottoirgauche]) {
				const width = num(side);
				raw.sideM += length;
				if (width <= 0) raw.noSideM += length;
				else if (width < NARROW_SIDEWALK_WIDTH) raw.narrowSideM += length;
			}
		}
		const drivenSurface = estimated ? s.c * length : num(p.surfacecirculeechaussee);
		const circulee = isFastRoad(p) ? chaussee : Math.min(drivenSurface || chaussee, chaussee);
		const bus = Math.min(num(p.largeurcouloirbus) * length, chaussee);
		const driving = circulee - Math.min(bus, circulee);
		raw.stationnement += Math.max(0, chaussee - circulee - Math.max(0, bus - circulee));
		raw.bus += bus;
		raw.circulee += driving;
		if (zca === PUBLIC_SPACE_ZCA.zone30 && !derived.cycle.streetCycle[index]) {
			raw.circuleeZone30 += driving;
		}
	});

	for (const [insee, totals] of derived.cycle.totals) {
		const raw = rawFor(insee);
		for (const key of CYCLE_TOTAL_KEYS) raw[key] += totals[key];
	}

	for (const feature of sources.parking.features) {
		const p = props(feature);
		if (p.validite !== 'Validé') continue;
		const raw = rawFor(featureInsee(p.codeinsee, feature.geometry));
		const places = num(p.capacite);
		const area = places * BIKE_PARKING_M2_PER_PLACE;
		if (p.localisation === 'Sur chaussée') {
			raw.arceauxChaussee += area;
			raw.bikeParkingPlaces += places;
		} else if (p.localisation === 'Sur trottoir' || p.localisation === 'Sur espace public') {
			raw.arceauxTrottoir += area;
			raw.bikeParkingPlaces += places;
		}
	}

	sources.parks.features.forEach((feature, index) => {
		const insee = derived.parkInsee[index];
		if (insee && feature.geometry) rawFor(insee).sejour += polygonArea(feature.geometry);
	});

	for (const parking of derived.offStreet) {
		const raw = rawFor(parking.insee);
		raw.offStreet += parking.m2;
		raw.offStreetCount += 1;
	}

	for (const run of derived.tram) {
		const raw = rawFor(run.insee);
		raw.tramM += run.lengthM;
		raw.tramOnRoadM += run.onRoadM;
	}

	return byInsee;
}

function sumRaw(raws: Iterable<Raw>): Raw {
	const total = emptyRaw();
	for (const raw of raws) {
		for (const key of Object.keys(total) as (keyof Raw)[]) total[key] += raw[key];
	}
	return total;
}

function toAreas(raw: Raw): PublicSpaceAreas {
	const circulee = Math.max(
		raw.circulee - raw.bande - raw.pisteChaussee - raw.tramOnRoadM * TRAM_TRACK_WIDTH,
		0,
	);
	return {
		circulee: Math.round(circulee),
		circuleeZone30: Math.round(
			raw.circulee > 0 ? (circulee * raw.circuleeZone30) / raw.circulee : 0,
		),
		stationnement: Math.round(Math.max(raw.stationnement - raw.arceauxChaussee, 0)),
		parkingHorsVoirie: Math.round(raw.offStreet),
		bus: Math.round(raw.bus),
		tram: Math.round(raw.tramM * TRAM_TRACK_WIDTH),
		veloChaussee: Math.round(raw.bande + raw.pisteChaussee + raw.arceauxChaussee),
		veloTrottoir: Math.round(raw.pisteTrottoir + raw.arceauxTrottoir),
		rencontre: Math.round(raw.rencontre),
		trottoir: Math.round(Math.max(raw.trottoir - raw.pisteTrottoir - raw.arceauxTrottoir, 0)),
		airePietonne: Math.round(raw.airePietonne),
		sejour: Math.round(raw.sejour),
	};
}

function population(insees: readonly string[]): number | null {
	let total = 0;
	for (const insee of insees) {
		const value = populationByInsee.get(insee);
		if (value == null) return null;
		total += value;
	}
	return insees.length > 0 ? total : null;
}

function sidePct(part: number, total: number): number | null {
	return total > 0 ? round((part / total) * 100, 1) : null;
}

function computePageData(sources: Sources, derived: Derived): PublicSpacePageData {
	const byInsee = computeRaw(sources, derived);
	const zone = (
		id: string,
		name: string,
		kind: PublicSpaceZone['kind'],
		insees: readonly string[],
	): PublicSpaceZone => {
		const raw = sumRaw(insees.flatMap((insee) => byInsee.get(insee) ?? []));
		return {
			id,
			name,
			kind,
			bbox: unionBbox(insees),
			m2: toAreas(raw),
			facts: {
				pisteKm: round(raw.pisteM / 1000, 1),
				bandeKm: round(raw.bandeM / 1000, 1),
				bikeParkingPlaces: Math.round(raw.bikeParkingPlaces),
				offStreetParkingCount: raw.offStreetCount,
				tramTrackKm: round(raw.tramM / 1000, 1),
				population: population(insees),
				narrowSidewalkPct: sidePct(raw.narrowSideM, raw.sideM),
				noSidewalkPct: sidePct(raw.noSideM, raw.sideM),
				estimatedPedestrianKm: round(raw.estimatedPedestrianM / 1000, 1),
				estimatedHa: round(raw.estimatedM2 / 10000, 1),
				fastRoadKm: round(raw.fastM / 1000, 1),
				pathKm: round(raw.pathM / 1000, 1),
				excludedTunnelKm: round(raw.tunnelM / 1000, 1),
				excludedPrivateKm: round(raw.privateM / 1000, 1),
			},
			measuredKm: round(raw.measuredM / 1000, 1),
			estimatedKm: round(raw.estimatedM / 1000, 1),
			unmeasuredKm: round(raw.unmeasuredM / 1000, 1),
		};
	};

	return {
		lyon: zone(LYON_INSEE, 'Lyon', 'total', LYON_ARRONDISSEMENT_INSEE),
		arrondissements: LYON_ARRONDISSEMENT_INSEE.map((insee, i) =>
			zone(insee, `Lyon ${i + 1}${i === 0 ? 'er' : 'e'}`, 'arrondissement', [insee]),
		),
		communes: communesIndex
			.filter((c) => !isLyonArrondissementInsee(c.insee))
			.sort((a, b) => a.name.localeCompare(b.name, 'fr'))
			.map((c) => zone(c.insee, c.name, 'commune', [c.insee])),
		metropole: zone('metropole', 'Métropole de Lyon', 'total', METROPOLE_INSEE),
	};
}

function buildStreetGrid(streets: FeatureCollection): Map<string, StreetSegment[]> {
	const grid = new Map<string, StreetSegment[]>();
	streets.features.forEach((feature, street) => {
		for (const part of lineParts(feature.geometry)) {
			for (let k = 0; k < part.length - 1; k++) {
				const [ax, ay] = toMetres(part[k]);
				const [bx, by] = toMetres(part[k + 1]);
				const segment = { ax, ay, bx, by, street };
				const i0 = Math.floor(Math.min(ax, bx) / GRID_CELL);
				const i1 = Math.floor(Math.max(ax, bx) / GRID_CELL);
				const j0 = Math.floor(Math.min(ay, by) / GRID_CELL);
				const j1 = Math.floor(Math.max(ay, by) / GRID_CELL);
				for (let i = i0; i <= i1; i++) {
					for (let j = j0; j <= j1; j++) {
						const key = `${i},${j}`;
						const cell = grid.get(key);
						if (cell) cell.push(segment);
						else grid.set(key, [segment]);
					}
				}
			}
		}
	});
	return grid;
}

function distanceToSegment(x: number, y: number, s: StreetSegment): number {
	const dx = s.bx - s.ax;
	const dy = s.by - s.ay;
	const lengthSq = dx * dx + dy * dy;
	const t = lengthSq ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / lengthSq)) : 0;
	return Math.hypot(x - s.ax - t * dx, y - s.ay - t * dy);
}

function kindProps(kind: StreetKind): Pick<PublicSpaceStreetProps, 'e' | 'u'> {
	if (kind === 'street') return { e: PUBLIC_SPACE_ESTIMATED.street };
	if (kind === 'pedestrian') return { e: PUBLIC_SPACE_ESTIMATED.pedestrian };
	if (kind === 'fast') return { u: PUBLIC_SPACE_UNMEASURED.fast };
	if (kind === 'path') return { u: PUBLIC_SPACE_UNMEASURED.path };
	return {};
}

function inseeProp(insee: unknown): { i?: number } {
	const value = Number(insee);
	return Number.isFinite(value) && value > 0 ? { i: value } : {};
}

function computeMapData(sources: Sources, derived: Derived, partial: boolean): PublicSpaceMapData {
	const { widths } = derived;
	const streets: Feature<LineString, PublicSpaceStreetProps>[] = [];

	sources.streets.features.forEach((feature, index) => {
		const p = props(feature);
		const s = widths[index];
		const excluded = derived.streetExcluded[index];
		const kind = derived.streetKind[index];
		const name = str(p.nomvoie1);
		for (const part of lineParts(feature.geometry)) {
			streets.push({
				type: 'Feature',
				geometry: { type: 'LineString', coordinates: part.map(roundPosition) },
				properties: {
					g: num(p.gid),
					...(name ? { n: name } : {}),
					w: round(s.w, 2),
					c: round(s.c, 2),
					l: round(s.l, 2),
					r: round(s.r, 2),
					b: round(s.b, 2),
					z: kind === 'pedestrian' ? PUBLIC_SPACE_ZCA.airePietonne : zcaCode(p),
					len: round(num(p.longueurcalculee), 1),
					...inseeProp(derived.streetInsee[index]),
					...(excluded !== undefined ? { ex: excluded } : {}),
					...(derived.cycle.streetCycle[index] ? { cy: 1 as const } : {}),
					...kindProps(kind),
				},
			});
		}
	});

	const cycle = derived.cycle.runs.map(
		(run): Feature<LineString, PublicSpaceCycleProps> => ({
			type: 'Feature',
			geometry: { type: 'LineString', coordinates: run.coordinates.map(roundPosition) },
			properties: {
				w: run.width,
				o: round(run.offset, 2),
				...(run.counted ? (run.onTrottoir ? { tr: 1 as const } : {}) : { x: 1 as const }),
				i: Number(run.insee),
			},
		}),
	);

	const sejour: Feature<Polygon | MultiPolygon, PublicSpaceSejourProps>[] = [];
	sources.parks.features.forEach((feature, index) => {
		const geometry = feature.geometry;
		if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) return;
		const name = str(props(feature).nom);
		const rings = (polygon: Position[][]) => polygon.map((ring) => ring.map(roundPosition));
		sejour.push({
			type: 'Feature',
			geometry:
				geometry.type === 'Polygon'
					? { type: 'Polygon', coordinates: rings(geometry.coordinates) }
					: { type: 'MultiPolygon', coordinates: geometry.coordinates.map(rings) },
			properties: { ...(name ? { n: name } : {}), ...inseeProp(derived.parkInsee[index]) },
		});
	});

	const offStreet = derived.offStreet.map(
		(parking): Feature<MultiPolygon, PublicSpaceOffStreetProps> => ({
			type: 'Feature',
			geometry: {
				type: 'MultiPolygon',
				coordinates: parking.coordinates.map((rings) =>
					rings.map((ring) => ring.map(roundPosition)),
				),
			},
			properties: {
				...(parking.name ? { n: parking.name } : {}),
				a: parking.access,
				m2: Math.round(parking.m2),
				...(parking.capacity > 0 ? { cap: parking.capacity } : {}),
				i: Number(parking.insee),
			},
		}),
	);

	const tram = derived.tram.map(
		(run): Feature<LineString, PublicSpaceTramProps> => ({
			type: 'Feature',
			geometry: { type: 'LineString', coordinates: run.coordinates.map(roundPosition) },
			properties: { i: Number(run.insee) },
		}),
	);

	return {
		streets: { type: 'FeatureCollection', features: streets },
		cycle: { type: 'FeatureCollection', features: cycle },
		sejour: { type: 'FeatureCollection', features: sejour },
		offStreet: { type: 'FeatureCollection', features: offStreet },
		tram: { type: 'FeatureCollection', features: tram },
		...(partial ? { partial: true as const } : {}),
	};
}

function inLyon<G extends Geometry, P extends { i?: number }>(
	collection: FeatureCollection<G, P>,
): FeatureCollection<G, P> {
	return {
		type: 'FeatureCollection',
		features: collection.features.filter((feature) =>
			LYON_ARRONDISSEMENT_INSEE_SET.has(String(feature.properties.i)),
		),
	};
}

function lyonMapData(data: PublicSpaceMapData): PublicSpaceMapData {
	return {
		streets: inLyon(data.streets),
		cycle: inLyon(data.cycle),
		sejour: inLyon(data.sejour),
		offStreet: inLyon(data.offStreet),
		tram: inLyon(data.tram),
		...(data.partial ? { partial: data.partial } : {}),
	};
}

const EMPTY_OVERPASS: OverpassData = { elements: [] };
const OVERPASS_WAIT_MS = 4000;
const OVERPASS_RETRY_MS = 60 * 1000;
const overpassSkipUntil = new Map<string, number>();

async function loadOverpass(label: string, load: () => Promise<unknown>): Promise<OverpassData> {
	const fetched = load().then(
		(data) => {
			const elements = (data as Partial<OverpassData> | null)?.elements;
			return Array.isArray(elements) ? (data as OverpassData) : null;
		},
		(error) => {
			console.error(`Failed to load OSM ${label} for public space:`, error);
			return null;
		},
	);
	const wait = Date.now() < (overpassSkipUntil.get(label) ?? 0) ? 0 : OVERPASS_WAIT_MS;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), wait);
	});
	const data = await Promise.race([fetched, timeout]).finally(() => clearTimeout(timer));
	if (data) {
		overpassSkipUntil.delete(label);
		return data;
	}
	if (wait > 0) overpassSkipUntil.set(label, Date.now() + OVERPASS_RETRY_MS);
	return EMPTY_OVERPASS;
}

async function loadOptional(type: 'parking' | 'parks', label: string): Promise<FeatureCollection> {
	try {
		return (await getCachedGrandLyonData(type)) as FeatureCollection;
	} catch (error) {
		console.error(`Failed to load ${label} for public space:`, error);
		return EMPTY_FEATURE_COLLECTION;
	}
}

async function loadSources(): Promise<Sources> {
	const [streets, cycle, parking, parks, osmParkings, osmTram] = await Promise.all([
		getCachedGrandLyonData('speedLimits') as Promise<FeatureCollection>,
		loadOverpass('cycleways', getCachedOverpassCyclewaysData),
		loadOptional('parking', 'bike parking'),
		loadOptional('parks', 'parks'),
		loadOverpass('parkings', getCachedOverpassParkingsData),
		loadOverpass('tram tracks', getCachedOverpassTramTracksData),
	]);
	return { streets, cycle, parking, parks, osmParkings, osmTram };
}

const SOURCE_KEYS = ['streets', 'cycle', 'parking', 'parks', 'osmParkings', 'osmTram'] as const;

interface Snapshot {
	keys: WeakRef<object>[];
	partial: boolean;
	sources: Sources | null;
	derived: Derived | null;
	pageData: PublicSpacePageData | null;
	mapBodies: Record<PublicSpaceMapScope, CompressedBody> | null;
}

let current: Snapshot | null = null;
let loading: Promise<Sources> | null = null;

function isPartial(sources: Sources): boolean {
	return (
		sources.osmParkings === EMPTY_OVERPASS ||
		sources.osmTram === EMPTY_OVERPASS ||
		sources.cycle === EMPTY_OVERPASS ||
		sources.parking === EMPTY_FEATURE_COLLECTION ||
		sources.parks === EMPTY_FEATURE_COLLECTION
	);
}

async function snapshot(): Promise<Snapshot> {
	loading ??= loadSources().finally(() => {
		loading = null;
	});
	const sources = await loading;
	const same = current?.keys.every((ref, k) => ref.deref() === sources[SOURCE_KEYS[k]]);
	if (!current || !same) {
		current = {
			keys: SOURCE_KEYS.map((key) => new WeakRef(sources[key])),
			partial: isPartial(sources),
			sources,
			derived: null,
			pageData: null,
			mapBodies: null,
		};
	}
	return current;
}

function derivedOf(snap: Snapshot): { sources: Sources; derived: Derived } {
	const sources = snap.sources!;
	snap.derived ??= computeDerived(sources);
	return { sources, derived: snap.derived };
}

function release(snap: Snapshot): void {
	if (!snap.pageData || !snap.mapBodies) return;
	snap.sources = null;
	snap.derived = null;
}

export async function getPublicSpacePageData(): Promise<PublicSpacePageData> {
	const snap = await snapshot();
	if (!snap.pageData) {
		const { sources, derived } = derivedOf(snap);
		snap.pageData = computePageData(sources, derived);
		release(snap);
	}
	return snap.pageData;
}

export async function getPublicSpaceMapBody(
	scope: PublicSpaceMapScope,
): Promise<{ body: CompressedBody; partial: boolean }> {
	const snap = await snapshot();
	if (!snap.mapBodies) {
		const { sources, derived } = derivedOf(snap);
		const data = computeMapData(sources, derived, snap.partial);
		snap.mapBodies = {
			all: compressedBody(JSON.stringify(data)),
			lyon: compressedBody(JSON.stringify(lyonMapData(data))),
		};
		release(snap);
	}
	return { body: snap.mapBodies[scope], partial: snap.partial };
}
