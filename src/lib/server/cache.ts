import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compactTrafficControls, type TrafficControls } from './trafficControls';
import type { VelovForecastBundle, VelovForecastIndex } from './velovForecastModel';

const store = new Map<string, unknown>();
const fetchers = new Map<string, () => Promise<unknown>>();
const lastFetched = new Map<string, number>();
const inflight = new Map<string, Promise<unknown>>();
const ttls = new Map<string, number>();
const backoffKeys = new Set<string>();
const failures = new Map<string, { count: number; retryAt: number }>();

const CACHE_DIR = process.env.CACHE_DIR ?? '.cache';
const TTL_MS = 5 * 60 * 1000;
const RETRY_BASE_MS = 5 * 60 * 1000;
const RETRY_MAX_MS = 60 * 60 * 1000;
let cacheDirReady: Promise<void> | null = null;

function isStale(key: string): boolean {
	const ts = lastFetched.get(key);
	const ttl = ttls.get(key) ?? TTL_MS;
	return ts === undefined || Date.now() - ts > ttl;
}

// Wait 5, 10, 20, 40 then 60 min between background retries
function recordFailure(key: string): void {
	if (!backoffKeys.has(key)) {
		return;
	}
	const count = (failures.get(key)?.count ?? 0) + 1;
	const delay = Math.min(RETRY_BASE_MS * 2 ** (count - 1), RETRY_MAX_MS);
	failures.set(key, { count, retryAt: Date.now() + delay });
}

function isBackingOff(key: string): boolean {
	return Date.now() < (failures.get(key)?.retryAt ?? 0);
}

function ensureCacheDir(): Promise<void> {
	if (!cacheDirReady) {
		cacheDirReady = mkdir(CACHE_DIR, { recursive: true }).then(() => undefined);
	}
	return cacheDirReady;
}

function cacheFilePath(key: string): string {
	return join(CACHE_DIR, `${key.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
}

async function persistEntry(key: string, data: unknown): Promise<void> {
	try {
		await ensureCacheDir();
		const path = cacheFilePath(key);
		const tmp = `${path}.tmp`;
		await writeFile(tmp, JSON.stringify(data));
		await rename(tmp, path);
	} catch (error) {
		console.error(`[cache] failed to persist "${key}" to disk:`, error);
	}
}

async function loadFromDisk(key: string): Promise<unknown | undefined> {
	try {
		const raw = await readFile(cacheFilePath(key), 'utf8');
		return JSON.parse(raw);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
			console.error(`[cache] failed to read "${key}" from disk:`, error);
		}
		return undefined;
	}
}

function fetchAndStore(key: string): Promise<unknown> {
	const existing = inflight.get(key);
	if (existing) {
		return existing;
	}

	const fetcher = fetchers.get(key);

	if (!fetcher) {
		return Promise.reject(new Error(`[cache] no fetcher registered for "${key}"`));
	}

	const promise = (async () => {
		try {
			const data = await fetcher();
			store.set(key, data);
			lastFetched.set(key, Date.now());
			failures.delete(key);
			await persistEntry(key, data);
			return data;
		} catch (error) {
			recordFailure(key);
			throw error;
		} finally {
			inflight.delete(key);
		}
	})();

	inflight.set(key, promise);
	return promise;
}

function refreshInBackground(key: string): void {
	if (inflight.has(key) || isBackingOff(key)) {
		return;
	}

	fetchAndStore(key).catch((error) => {
		console.error(`[cache] background refresh failed for "${key}":`, error);
	});
}

function registerEntry(key: string, fetcher: () => Promise<unknown>, ttlMs?: number): void {
	fetchers.set(key, fetcher);
	if (ttlMs !== undefined) {
		ttls.set(key, ttlMs);
	}
}

async function getCached<T>(key: string): Promise<T> {
	const cached = store.get(key);
	if (cached !== undefined) {
		if (isStale(key)) {
			refreshInBackground(key);
		}

		return cached as T;
	}
	const fromDisk = await loadFromDisk(key);
	if (fromDisk !== undefined) {
		store.set(key, fromDisk);
		refreshInBackground(key);
		return fromDisk as T;
	}
	try {
		return (await fetchAndStore(key)) as T;
	} catch (error) {
		const fallback = await loadFromDisk(key);
		if (fallback !== undefined) {
			console.warn(`[cache] upstream fetch failed for "${key}", serving stale disk copy`);
			store.set(key, fallback);
			return fallback as T;
		}
		throw error;
	}
}

// Background refresh: every ~5min (with random jitter) re-fetch all populated entries
const REFRESH_BASE_MS = 5 * 60 * 1000;
const REFRESH_JITTER_MS = 60 * 1000;

function scheduleNextRefresh(): void {
	const delay = REFRESH_BASE_MS + Math.random() * REFRESH_JITTER_MS;
	setTimeout(async () => {
		const keys = [...store.keys()];
		for (const key of keys) {
			if (!isStale(key)) {
				continue;
			}

			refreshInBackground(key);
			await new Promise((r) => setTimeout(r, 1000 + Math.random() * 4000));
		}
		scheduleNextRefresh();
	}, delay);
}

scheduleNextRefresh();

// --- Data source definitions ---

const GRAND_LYON_URLS = {
	tram: 'https://data.grandlyon.com/geoserver/sytral/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=sytral:tcl_sytral.tcllignetram_2_0_0&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
	metro:
		'https://data.grandlyon.com/geoserver/sytral/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=sytral:tcl_sytral.tcllignemf_2_0_0&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
	bus: 'https://data.grandlyon.com/geoserver/sytral/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=sytral:tcl_sytral.tcllignebus_2_0_0&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
	navigoneRoute:
		'https://data.grandlyon.com/geoserver/sytral/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=sytral:tcl_sytral.tcllignefluv&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
	navigoneStops:
		"https://data.grandlyon.com/geoserver/sytral/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=sytral:tcl_sytral.tclarret&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid&CQL_FILTER=desserte%20LIKE%20'%25NAVI%25'",
	parking:
		'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=metropole-de-lyon:pvo_patrimoine_voirie.pvostationnementvelo&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
	pumps:
		'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=metropole-de-lyon:pvo_patrimoine_voirie.pvostationvelovpompe&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
	fountains:
		'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=metropole-de-lyon:adr_voie_lieu.adrbornefontaine_latest&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
	velov:
		'https://data.grandlyon.com/fr/datapusher/ws/rdata/jcd_jcdecaux.jcdvelov/all.json?maxfeatures=1000&start=1',
	voirie:
		'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=metropole-de-lyon:pvo_patrimoine_voirie.pvoamenagementcyclable&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
	speedLimits:
		'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=metropole-de-lyon:pvo_patrimoine_voirie.pvochausseetrottoir&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
	parks:
		'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=metropole-de-lyon:evg_esp_veg.evgparcindiccanope_latest&outputFormat=application/json&SRSNAME=EPSG:4171&sortBy=gid',
} as const;

export type GrandLyonDataType = keyof typeof GRAND_LYON_URLS;
export { GRAND_LYON_URLS };

for (const type of Object.keys(GRAND_LYON_URLS) as GrandLyonDataType[]) {
	registerEntry(`grandlyon:${type}`, async () => {
		const url = GRAND_LYON_URLS[type];
		const response = await fetch(url);
		if (!response.ok) {
			throw new Error(`Failed to fetch ${type} data: ${response.statusText}`);
		}
		return response.json();
	});
}

export async function getCachedGrandLyonData(type: GrandLyonDataType): Promise<unknown> {
	return getCached(`grandlyon:${type}`);
}

export async function getCachedVelovStations(): Promise<{ data: unknown; fetchedAt: number }> {
	const key = 'grandlyon:velov';
	const data = lastFetched.has(key) ? await getCached(key) : await fetchAndStore(key);
	return { data, fetchedAt: lastFetched.get(key) ?? Date.now() };
}

const VELOV_FORECAST_URL = 'https://raw.githubusercontent.com/solal3105/alerte-tcl/velov-prevision';
const VELOV_FORECAST_KEY = 'velov-forecast';
const VELOV_FORECAST_TTL_MS = 6 * 60 * 60 * 1000;

export type VelovForecastFiles = { index: VelovForecastIndex; model: VelovForecastBundle };

async function fetchVelovForecastFile<T>(file: string): Promise<T> {
	const response = await fetch(`${VELOV_FORECAST_URL}/${file}`);
	if (!response.ok) {
		throw new Error(`Failed to fetch velov forecast ${file}: ${response.statusText}`);
	}
	return (await response.json()) as T;
}

registerEntry(
	VELOV_FORECAST_KEY,
	async (): Promise<VelovForecastFiles> => {
		const index = await fetchVelovForecastFile<VelovForecastIndex>('index.json');
		const held = store.get(VELOV_FORECAST_KEY) as VelovForecastFiles | undefined;
		const model =
			held?.model.version === index.version
				? held.model
				: await fetchVelovForecastFile<VelovForecastBundle>('modele.json');
		return { index, model };
	},
	VELOV_FORECAST_TTL_MS,
);

export async function getCachedVelovForecastFiles(): Promise<VelovForecastFiles> {
	return getCached<VelovForecastFiles>(VELOV_FORECAST_KEY);
}

const TREES_WFS_URL =
	'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows?SERVICE=WFS&VERSION=2.0.0&request=GetFeature&typename=metropole-de-lyon:abr_arbres_alignement.abrarbre&outputFormat=application/json&SRSNAME=EPSG:4326&count=9000';
const TREES_TTL_MS = 24 * 60 * 60 * 1000;

export async function getCachedGrandLyonTreesData(bbox: string): Promise<unknown> {
	const key = `grandlyon:arbres:${bbox}`;
	if (!fetchers.has(key)) {
		registerEntry(
			key,
			async () => {
				const response = await fetch(`${TREES_WFS_URL}&bbox=${bbox},EPSG:4326`);
				if (!response.ok) {
					throw new Error(`Failed to fetch arbres data: ${response.statusText}`);
				}
				return response.json();
			},
			TREES_TTL_MS,
		);
	}
	return getCached(key);
}

// Voies Lyonnaises

async function fetchVoieLyonnaise(lineNumber: number) {
	const url = `https://raw.githubusercontent.com/lavilleavelo/cyclopolis/refs/heads/main/content/voies-cyclables/ligne-${lineNumber}.json`;
	try {
		const response = await fetch(url);
		if (!response.ok) {
			console.error(`Failed to fetch VL ${lineNumber}: ${response.statusText}`);
			return null;
		}
		return await response.json();
	} catch (error) {
		console.error(`Error fetching VL ${lineNumber}:`, error);
		return null;
	}
}

async function fetchAllVoiesLyonnaises(): Promise<Record<number, any>> {
	const vlPromises = Array.from({ length: 12 }, (_, i) => fetchVoieLyonnaise(i + 1));
	const vlData = await Promise.all(vlPromises);

	return vlData.reduce(
		(acc, data, index) => {
			if (data) {
				acc[index + 1] = data;
			}
			return acc;
		},
		{} as Record<number, any>,
	);
}

registerEntry('voiesLyonnaises', fetchAllVoiesLyonnaises);

export async function getCachedVoiesLyonnaisesData(): Promise<Record<number, any>> {
	return getCached<Record<number, any>>('voiesLyonnaises');
}

// Overpass queries

const OVERPASS_BBOX = '45.55,4.6,45.95,5.1';
const OVERPASS_FETCH_TIMEOUT_MS = 5 * 60 * 1000;
const OVERPASS_TTL_MS = 60 * 60 * 1000;

function overpassFetcher(query: string): () => Promise<unknown> {
	return async () => {
		const response = await fetch('https://overpass-api.de/api/interpreter', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
				Accept: '*/*',
				'User-Agent': 'carte-velo-lyon/1.0 (+https://github.com/hverlin/carte-velo-lyon)',
			},
			body: `data=${encodeURIComponent(query)}`,
			signal: AbortSignal.timeout(OVERPASS_FETCH_TIMEOUT_MS),
		});
		if (!response.ok) {
			throw new Error(`Failed to fetch Overpass data: ${response.statusText}`);
		}
		return response.json();
	};
}

function registerOverpassEntry(
	key: string,
	fetcher: () => Promise<unknown>,
	ttlMs = OVERPASS_TTL_MS,
): void {
	registerEntry(key, fetcher, ttlMs);
	backoffKeys.add(key);
}

const OVERPASS_VL_QUERY = `[out:json];nwr["cycle_network"="Les Voies Lyonnaises"](${OVERPASS_BBOX});out geom;`;
registerOverpassEntry('overpassVL', overpassFetcher(OVERPASS_VL_QUERY));

export async function getCachedOverpassVLData(): Promise<unknown> {
	return getCached('overpassVL');
}

const CYCLEWAY_TYPES =
	'^(lane|track|share_busway|shared_busway|opposite|opposite_lane|opposite_track)$';

const OVERPASS_CYCLEWAYS_QUERY = [
	`[out:json][timeout:180];`,
	`(`,
	// Dedicated cycleways and bicycle-priority streets
	`  way["highway"="cycleway"](${OVERPASS_BBOX});`,
	`  way["bicycle_road"="yes"](${OVERPASS_BBOX});`,
	`  way["cyclestreet"="yes"](${OVERPASS_BBOX});`,
	// Roads with cycleway infrastructure on the carriageway
	`  way["cycleway"~"${CYCLEWAY_TYPES}"](${OVERPASS_BBOX});`,
	`  way["cycleway:left"~"${CYCLEWAY_TYPES}"](${OVERPASS_BBOX});`,
	`  way["cycleway:right"~"${CYCLEWAY_TYPES}"](${OVERPASS_BBOX});`,
	`  way["cycleway:both"~"${CYCLEWAY_TYPES}"](${OVERPASS_BBOX});`,
	// Paths and pedestrian areas where bicycles are allowed
	`  way["highway"="path"]["bicycle"="designated"](${OVERPASS_BBOX});`,
	`  way["highway"="pedestrian"]["bicycle"~"^(yes|designated)$"](${OVERPASS_BBOX});`,
	`  way["highway"="footway"]["bicycle"~"^(yes|designated|permissive)$"](${OVERPASS_BBOX});`,
	`  way["highway"~"^(service|track|unclassified)$"]["bicycle"="designated"](${OVERPASS_BBOX});`,
	// Living streets and contraflow cycling
	`  way["highway"="living_street"](${OVERPASS_BBOX});`,
	`  way["oneway:bicycle"="no"]["oneway"="yes"](${OVERPASS_BBOX});`,
	`);`,
	`out geom;`,
].join('\n');
registerOverpassEntry('overpassCycleways', overpassFetcher(OVERPASS_CYCLEWAYS_QUERY));

export async function getCachedOverpassCyclewaysData(): Promise<unknown> {
	return getCached('overpassCycleways');
}

const OVERPASS_SHARED_LANES_QUERY = [
	`[out:json][timeout:60];`,
	`(`,
	`  way["cycleway"="shared_lane"](${OVERPASS_BBOX});`,
	`  way["cycleway:left"="shared_lane"](${OVERPASS_BBOX});`,
	`  way["cycleway:right"="shared_lane"](${OVERPASS_BBOX});`,
	`  way["cycleway:both"="shared_lane"](${OVERPASS_BBOX});`,
	`);`,
	`out geom;`,
].join('\n');
registerOverpassEntry('overpassSharedLanes', overpassFetcher(OVERPASS_SHARED_LANES_QUERY));

export async function getCachedOverpassSharedLanesData(): Promise<unknown> {
	return getCached('overpassSharedLanes');
}

const OVERPASS_TOILETS_QUERY = `[out:json][timeout:60];(node["amenity"="toilets"](${OVERPASS_BBOX});way["amenity"="toilets"](${OVERPASS_BBOX});relation["amenity"="toilets"](${OVERPASS_BBOX}););out center;`;
registerOverpassEntry('overpassToilets', overpassFetcher(OVERPASS_TOILETS_QUERY));

export async function getCachedOverpassToiletsData(): Promise<unknown> {
	return getCached('overpassToilets');
}

const OVERPASS_SCHOOLS_QUERY = `[out:json][timeout:60];(node["amenity"="kindergarten"](${OVERPASS_BBOX});way["amenity"="kindergarten"](${OVERPASS_BBOX});relation["amenity"="kindergarten"](${OVERPASS_BBOX});node["amenity"="school"](${OVERPASS_BBOX});way["amenity"="school"](${OVERPASS_BBOX});relation["amenity"="school"](${OVERPASS_BBOX}););out center;`;
registerOverpassEntry('overpassSchools', overpassFetcher(OVERPASS_SCHOOLS_QUERY));

export async function getCachedOverpassSchoolsData(): Promise<unknown> {
	return getCached('overpassSchools');
}

const OVERPASS_POIS_QUERY = `[out:json][timeout:90];(node["shop"="bicycle"](${OVERPASS_BBOX});way["shop"="bicycle"](${OVERPASS_BBOX});node["amenity"="bicycle_repair_station"](${OVERPASS_BBOX});way["amenity"="bicycle_repair_station"](${OVERPASS_BBOX});node["amenity"="bicycle_rental"](${OVERPASS_BBOX});way["amenity"="bicycle_rental"](${OVERPASS_BBOX});node["club"="bicycle"](${OVERPASS_BBOX});way["club"="bicycle"](${OVERPASS_BBOX});node["amenity"="bench"](${OVERPASS_BBOX});node["leisure"="picnic_table"](${OVERPASS_BBOX});node["amenity"="pharmacy"](${OVERPASS_BBOX});way["amenity"="pharmacy"](${OVERPASS_BBOX});node["emergency"="defibrillator"](${OVERPASS_BBOX}););out center;`;
registerOverpassEntry('overpassPOIs', overpassFetcher(OVERPASS_POIS_QUERY));

export async function getCachedOverpassPOIsData(): Promise<unknown> {
	return getCached('overpassPOIs');
}

// One-way streets — limited to drivable highway classes so we can render arrows
// at lower zooms (z11+) than the OpenMapTiles vector layer allows (z14+).
const ONEWAY_HIGHWAY_TYPES =
	'^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|primary_link|secondary_link|tertiary_link)$';
const OVERPASS_ONEWAYS_QUERY = [
	`[out:json][timeout:120];`,
	`(`,
	`  way["highway"~"${ONEWAY_HIGHWAY_TYPES}"]["oneway"="yes"](${OVERPASS_BBOX});`,
	`  way["highway"~"${ONEWAY_HIGHWAY_TYPES}"]["oneway"="-1"](${OVERPASS_BBOX});`,
	`);`,
	`out geom;`,
].join('\n');

registerOverpassEntry('overpassOneways', overpassFetcher(OVERPASS_ONEWAYS_QUERY));

export async function getCachedOverpassOnewaysData(): Promise<unknown> {
	return getCached('overpassOneways');
}

const OVERPASS_PARKINGS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OVERPASS_PARKINGS_QUERY = `[out:json][timeout:120];(way["amenity"="parking"](${OVERPASS_BBOX});relation["amenity"="parking"](${OVERPASS_BBOX}););out geom;`;
registerOverpassEntry(
	'overpassParkings',
	overpassFetcher(OVERPASS_PARKINGS_QUERY),
	OVERPASS_PARKINGS_TTL_MS,
);

export async function getCachedOverpassParkingsData(): Promise<unknown> {
	return getCached('overpassParkings');
}

const OVERPASS_TRAM_TRACKS_QUERY = `[out:json][timeout:120];way["railway"="tram"](${OVERPASS_BBOX});out geom;`;
registerOverpassEntry(
	'overpassTramTracks',
	overpassFetcher(OVERPASS_TRAM_TRACKS_QUERY),
	OVERPASS_PARKINGS_TTL_MS,
);

export async function getCachedOverpassTramTracksData(): Promise<unknown> {
	return getCached('overpassTramTracks');
}

const TRAFFIC_CONTROLS_TTL_MS = 24 * 60 * 60 * 1000;
const OVERPASS_TRAFFIC_CONTROLS_QUERY = [
	`[out:json][timeout:180];`,
	`(`,
	`  node["highway"="traffic_signals"](${OVERPASS_BBOX});`,
	`  node["highway"="crossing"]["crossing"="traffic_signals"](${OVERPASS_BBOX});`,
	`);`,
	`out qt;`,
	`(`,
	`  node["highway"="stop"](${OVERPASS_BBOX});`,
	`  node["highway"="give_way"](${OVERPASS_BBOX});`,
	`);`,
	`out qt;`,
	`way(bn)["highway"];`,
	`out geom qt;`,
].join('\n');
const fetchOverpassTrafficControls = overpassFetcher(OVERPASS_TRAFFIC_CONTROLS_QUERY);

registerOverpassEntry(
	'overpassTrafficSigns',
	async () =>
		compactTrafficControls(
			(await fetchOverpassTrafficControls()) as Parameters<typeof compactTrafficControls>[0],
		),
	TRAFFIC_CONTROLS_TTL_MS,
);

export async function getCachedTrafficControls(): Promise<TrafficControls> {
	return getCached<TrafficControls>('overpassTrafficSigns');
}

// Counters
const COUNTERS_BASE_URL =
	'https://raw.githubusercontent.com/lavilleavelo/cyclopolis/refs/heads/main/content/compteurs';

async function fetchCounterFile(type: 'velo' | 'voiture', slug: string): Promise<unknown | null> {
	const url = `${COUNTERS_BASE_URL}/${type}/${slug}.json`;
	try {
		const response = await fetch(url);
		if (!response.ok) return null;
		const data = await response.json();
		return { ...data, slug };
	} catch {
		return null;
	}
}

async function fetchCounterDirectory(type: 'velo' | 'voiture'): Promise<string[]> {
	const url = `https://api.github.com/repos/lavilleavelo/cyclopolis/contents/content/compteurs/${type}`;
	try {
		const response = await fetch(url, {
			headers: { Accept: 'application/vnd.github.v3+json' },
		});
		if (!response.ok) return [];
		const files = (await response.json()) as { name: string }[];
		return files.filter((f) => f.name.endsWith('.json')).map((f) => f.name.replace('.json', ''));
	} catch {
		return [];
	}
}

async function fetchAllCounters(): Promise<{ velo: unknown[]; voiture: unknown[] }> {
	const [veloSlugs, voitureSlugs] = await Promise.all([
		fetchCounterDirectory('velo'),
		fetchCounterDirectory('voiture'),
	]);

	const [veloData, voitureData] = await Promise.all([
		Promise.all(veloSlugs.map((slug) => fetchCounterFile('velo', slug))),
		Promise.all(voitureSlugs.map((slug) => fetchCounterFile('voiture', slug))),
	]);

	return {
		velo: veloData.filter(Boolean),
		voiture: voitureData.filter(Boolean),
	};
}

registerEntry('counters', fetchAllCounters);

export async function getCachedCountersData(): Promise<{ velo: unknown[]; voiture: unknown[] }> {
	return getCached<{ velo: unknown[]; voiture: unknown[] }>('counters');
}
