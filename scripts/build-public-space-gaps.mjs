#!/usr/bin/env node

import { writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = resolve(__dirname, '../src/lib/data/public-space-gaps.json');

const WFS =
	'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid&typename=metropole-de-lyon:';
const STREETS = 'pvo_patrimoine_voirie.pvochausseetrottoir';
const BLOCKS = 'fpc_fond_plan_communaut.fpcilot';

const PEDESTRIAN_SPEED = 5;
const TUNNEL_NAME = /^(tunnel|tremie)\b/;
const SAMPLE_STEP = 8;
const END_MARGIN = 10;
const RAY_MAX = 30;
const GAP_MAX = 30;
const GAP_MIN = 1.5;
const MIN_VALID_SHARE = 0.6;
const EDGE_CELL = 25;
const BLOCK_CELL = 200;

const METRES_PER_DEG_LAT = 110574;
const METRES_PER_DEG_LNG = 111320 * Math.cos((45.76 * Math.PI) / 180);

async function getLayer(layer) {
	const response = await fetch(WFS + layer);
	if (!response.ok) {
		throw new Error(`${response.status} ${layer}`);
	}
	const data = await response.json();
	return data.features;
}

function toMetres([lng, lat]) {
	return [lng * METRES_PER_DEG_LNG, lat * METRES_PER_DEG_LAT];
}

function num(value) {
	const n = Number(value);
	return Number.isFinite(n) ? n : 0;
}

function isCandidate(p) {
	if (num(p.surfacechaussee) > 0 || p.domanialite === 'Privé') return false;
	const name = String(p.nomvoie1 ?? '')
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase();
	if (TUNNEL_NAME.test(name)) return false;
	const speed = num(p.limitationvitesse);
	return p.reglementationzca === 'Aire Piétonne' || (speed > 0 && speed <= PEDESTRIAN_SPEED);
}

function lineParts(geometry) {
	if (!geometry) return [];
	return geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
}

function polygonParts(geometry) {
	if (!geometry) return [];
	return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

function cellKey(gx, gy) {
	return gx * 1e7 + gy;
}

function buildBlockIndex(features) {
	const edges = [];
	const edgeGrid = new Map();
	const polygons = [];
	const blockGrid = new Map();
	const add = (grid, key, value) => {
		const cell = grid.get(key);
		if (cell) cell.push(value);
		else grid.set(key, [value]);
	};

	for (const feature of features) {
		for (const polygon of polygonParts(feature.geometry)) {
			const rings = polygon.map((ring) => ring.map(toMetres));
			let minX = Infinity;
			let minY = Infinity;
			let maxX = -Infinity;
			let maxY = -Infinity;
			for (const ring of rings) {
				for (let k = 0; k < ring.length - 1; k++) {
					const [ax, ay] = ring[k];
					const [bx, by] = ring[k + 1];
					const index = edges.length / 4;
					edges.push(ax, ay, bx, by);
					const x0 = Math.floor(Math.min(ax, bx) / EDGE_CELL);
					const x1 = Math.floor(Math.max(ax, bx) / EDGE_CELL);
					const y0 = Math.floor(Math.min(ay, by) / EDGE_CELL);
					const y1 = Math.floor(Math.max(ay, by) / EDGE_CELL);
					for (let gx = x0; gx <= x1; gx++) {
						for (let gy = y0; gy <= y1; gy++) add(edgeGrid, cellKey(gx, gy), index);
					}
					minX = Math.min(minX, ax);
					minY = Math.min(minY, ay);
					maxX = Math.max(maxX, ax);
					maxY = Math.max(maxY, ay);
				}
			}
			const index = polygons.length;
			polygons.push({ rings, minX, minY, maxX, maxY });
			for (let gx = Math.floor(minX / BLOCK_CELL); gx <= Math.floor(maxX / BLOCK_CELL); gx++) {
				for (let gy = Math.floor(minY / BLOCK_CELL); gy <= Math.floor(maxY / BLOCK_CELL); gy++) {
					add(blockGrid, cellKey(gx, gy), index);
				}
			}
		}
	}

	return { edges, edgeGrid, polygons, blockGrid };
}

function insideRings(rings, x, y) {
	let inside = false;
	for (const ring of rings) {
		for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
			const [xi, yi] = ring[i];
			const [xj, yj] = ring[j];
			if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
		}
	}
	return inside;
}

function insideBlock(index, x, y) {
	const cell = index.blockGrid.get(cellKey(Math.floor(x / BLOCK_CELL), Math.floor(y / BLOCK_CELL)));
	if (!cell) return false;
	return cell.some((i) => {
		const polygon = index.polygons[i];
		return (
			x >= polygon.minX &&
			x <= polygon.maxX &&
			y >= polygon.minY &&
			y <= polygon.maxY &&
			insideRings(polygon.rings, x, y)
		);
	});
}

function rayDistance(index, px, py, dx, dy) {
	const ex = px + dx * RAY_MAX;
	const ey = py + dy * RAY_MAX;
	const x0 = Math.floor(Math.min(px, ex) / EDGE_CELL);
	const x1 = Math.floor(Math.max(px, ex) / EDGE_CELL);
	const y0 = Math.floor(Math.min(py, ey) / EDGE_CELL);
	const y1 = Math.floor(Math.max(py, ey) / EDGE_CELL);
	let best = null;
	for (let gx = x0; gx <= x1; gx++) {
		for (let gy = y0; gy <= y1; gy++) {
			const cell = index.edgeGrid.get(cellKey(gx, gy));
			if (!cell) continue;
			for (const edge of cell) {
				const ax = index.edges[edge * 4];
				const ay = index.edges[edge * 4 + 1];
				const rx = index.edges[edge * 4 + 2] - ax;
				const ry = index.edges[edge * 4 + 3] - ay;
				const den = dx * ry - dy * rx;
				if (Math.abs(den) < 1e-9) continue;
				const t = ((ax - px) * ry - (ay - py) * rx) / den;
				const u = ((ax - px) * dy - (ay - py) * dx) / den;
				if (t >= 0 && t <= RAY_MAX && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
			}
		}
	}
	return best;
}

function median(values) {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function gapWidth(index, geometry) {
	const gaps = [];
	let samples = 0;
	for (const part of lineParts(geometry)) {
		const points = part.map(toMetres);
		const lengths = [];
		let total = 0;
		for (let k = 0; k < points.length - 1; k++) {
			const length = Math.hypot(points[k + 1][0] - points[k][0], points[k + 1][1] - points[k][1]);
			lengths.push(length);
			total += length;
		}
		if (total <= 0) continue;
		const margin = Math.min(END_MARGIN, total * 0.25);
		const count = Math.max(1, Math.floor((total - 2 * margin) / SAMPLE_STEP));
		const targets = Array.from(
			{ length: count },
			(_, k) => margin + ((total - 2 * margin) * (k + 0.5)) / count,
		);
		let walked = 0;
		let next = 0;
		for (let k = 0; k < lengths.length && next < targets.length; k++) {
			const length = lengths[k];
			while (next < targets.length && targets[next] <= walked + length) {
				if (length > 0) {
					const t = (targets[next] - walked) / length;
					const [ax, ay] = points[k];
					const [bx, by] = points[k + 1];
					const px = ax + (bx - ax) * t;
					const py = ay + (by - ay) * t;
					const ux = (bx - ax) / length;
					const uy = (by - ay) / length;
					samples++;
					if (!insideBlock(index, px, py)) {
						const left = rayDistance(index, px, py, -uy, ux);
						const right = rayDistance(index, px, py, uy, -ux);
						if (left !== null && right !== null) gaps.push(left + right);
					}
				}
				next++;
			}
			walked += length;
		}
	}
	if (samples === 0 || gaps.length < samples * MIN_VALID_SHARE) return null;
	const width = median(gaps);
	return width >= GAP_MIN && width <= GAP_MAX ? width : null;
}

async function main() {
	const [streets, blocks] = await Promise.all([getLayer(STREETS), getLayer(BLOCKS)]);
	const index = buildBlockIndex(blocks);
	const candidates = streets.filter((feature) => isCandidate(feature.properties));
	const entries = [];
	for (const feature of candidates) {
		const width = gapWidth(index, feature.geometry);
		if (width !== null) {
			entries.push([feature.properties.codetroncon, Math.round(width * 10) / 10]);
		}
	}
	entries.sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }));
	await writeFile(OUT_PATH, `${JSON.stringify(Object.fromEntries(entries), null, '\t')}\n`);
	console.log(
		`${blocks.length} îlots, ${candidates.length} tronçons piétons sans largeur, ${entries.length} écarts mesurés -> ${OUT_PATH}`,
	);
}

await main();
