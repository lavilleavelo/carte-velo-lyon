<script lang="ts">
	import 'svelte-maplibre-gl/vite';
	import {
		MapLibre,
		AttributionControl,
		NavigationControl,
		FullScreenControl,
		GeoJSONSource,
		CircleLayer,
		HeatmapLayer,
		CustomControl,
		Marker,
		Popup,
	} from 'svelte-maplibre-gl';
	import { untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { createQuery } from '@tanstack/svelte-query';
	import { useSearchParams } from 'runed/kit';
	import { type } from 'arktype';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Label } from '$lib/components/ui/label';
	import YearRangeFilter from '$lib/components/map/YearRangeFilter.svelte';
	import FeatureInfo from '$lib/components/map/FeatureInfo.svelte';
	import MapStyleToggle from '$lib/components/map/MapStyleToggle.svelte';
	import MapLabels from '$lib/components/map/labels/MapLabels.svelte';
	import { STYLE_LABEL_SUPPORT } from '$lib/components/map/labels/labelLayers';
	import { createMapStyleState, MAP_STYLE_IDS } from '$lib/utils/mapStyleToggle.svelte';
	import { stableDerived } from '$lib/utils/stableDerived.svelte';
	import OsmCyclewayLayer from '$lib/components/map/layers/OsmCyclewayLayer.svelte';
	import VoiesLyonnaisesLayer from '$lib/components/map/layers/VoiesLyonnaisesLayer.svelte';
	import CountersLayer from '$lib/components/map/layers/CountersLayer.svelte';
	import { getAllLayerConfigs } from '$lib/config/layers';
	import MapContextMenu from '$lib/components/map/MapContextMenu.svelte';
	import PanoramaxViewer from '$lib/components/PanoramaxViewer.svelte';
	import GeocoderMarker from '$lib/components/GeocoderMarker.svelte';
	import { loadDefaultProvider } from '$lib/config/navigationProviders';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Info from '@lucide/svelte/icons/info';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import CircleDot from '@lucide/svelte/icons/circle-dot';
	import Flame from '@lucide/svelte/icons/flame';
	import Grip from '@lucide/svelte/icons/grip';
	import Shuffle from '@lucide/svelte/icons/shuffle';
	import X from '@lucide/svelte/icons/x';
	import MobileDrawer from '$lib/components/MobileDrawer.svelte';
	import accidentsUrl from '$lib/data/accidents-tous.json?url';
	import franceUrl from '$lib/data/accidents-france.json?url';
	import { franceBenchmark, type FranceCounts } from '$lib/components/accidents/benchmark';
	import communeIndex from '$lib/data/communes/_index.json';
	import type { FeatureCollection, Point } from 'geojson';
	import * as maplibregl from 'maplibre-gl';
	import {
		GRAVITIES,
		DEFAULT_GRAVITIES,
		ACCIDENT_SCOPES,
		EVERY_VICTIM_VEHICLE,
		SCOPE_VICTIM_VEHICLES,
		COLLISION_TYPES,
		AGE_BUCKETS,
		HOURS,
		SEX_FILTERS,
		ageBucketOf,
		currentTypes,
		arrondissementOf,
		cityOf,
		emptyBreakdown,
		hourOf,
		isHourInRange,
		streetIdOf,
		totalForBreakdown,
		type AccidentProps,
		type Breakdown,
		type GravityKey,
	} from '$lib/components/accidents/types';
	import MethodologyDialog from '$lib/components/accidents/MethodologyDialog.svelte';
	import MapPills from '$lib/components/accidents/MapPills.svelte';
	import YearHistogram from '$lib/components/accidents/YearHistogram.svelte';
	import SexFilter from '$lib/components/accidents/SexFilter.svelte';
	import AgeHistogram from '$lib/components/accidents/AgeHistogram.svelte';
	import CommuneFilter from '$lib/components/accidents/CommuneFilter.svelte';
	import StreetFilter from '$lib/components/accidents/StreetFilter.svelte';
	import HourFilter from '$lib/components/accidents/HourFilter.svelte';
	import AccidentInsights from '$lib/components/accidents/AccidentInsights.svelte';
	import CollapsibleSection from '$lib/components/accidents/CollapsibleSection.svelte';
	import AccidentCharts from '$lib/components/accidents/AccidentCharts.svelte';
	import { summarizeFilters } from '$lib/components/accidents/filterSummary';
	import {
		FLOW_DIMENSION_IDS,
		FLOW_EXTRA_IDS,
		VICTIM_FOCUS_IDS,
		type FlowSelection,
		type VictimSelection,
	} from '$lib/components/accidents/chartGroups';
	import {
		decodeAccidents,
		type AccidentDataset,
		type AccidentFeature,
		type AccidentPoint,
		type RawAccidents,
	} from '$lib/components/accidents/allAccidents';

	const DEFAULT_VICTIM_VEHICLES = EVERY_VICTIM_VEHICLE.slice();
	const VIEWS = [
		{ id: 'points', label: 'Points', icon: CircleDot },
		{ id: 'heatmap', label: 'Points chauds', icon: Flame },
		{ id: 'flow', label: 'Collisions', icon: Shuffle },
		{ id: 'dots', label: 'Répartition', icon: Grip },
	] as const;
	const SCOPES = [
		{
			id: 'velo',
			label: 'Vélos et EDPM',
			summary: 'Accidents impliquant au moins un vélo, VAE ou EDPM',
			other: 'tous',
			switchLabel: 'Voir tous les usagers',
		},
		{
			id: 'tous',
			label: 'Tous les usagers',
			summary: 'Accidents corporels de la circulation, tous usagers confondus',
			other: 'velo',
			switchLabel: 'Voir vélos et EDPM',
		},
	] as const;
	const HEATMAP_POINTS_ZOOM = 14.5;
	const GRAVITY_DRAW_ORDER = [...GRAVITIES].reverse();
	const MINOR_GRAVITIES = new Set(['Blessé léger', 'Indemne']);

	// Default range starts at 2019: there are issues before that for BH
	const MIN_YEAR_DEFAULT = 2019;
	const MAX_YEAR_DEFAULT = new Date().getFullYear();

	const DATA_FLOOR_YEAR = 2017;

	const LABEL_BREAK_YEAR = 2018;

	type CommuneEntry = { slug: string; name: string; insee: string };
	const ALL_COMMUNES: CommuneEntry[] = (communeIndex as CommuneEntry[])
		.slice()
		.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
	const ARRONDISSEMENTS = ALL_COMMUNES.filter((c) => c.slug.startsWith('lyon-'));
	const COMMUNES_OTHER = ALL_COMMUNES.filter((c) => !c.slug.startsWith('lyon-'));

	const paramsSchema = type({
		scope: type.enumerated(...ACCIDENT_SCOPES).default(() => 'velo'),
		view: type.enumerated(...VIEWS.map((v) => v.id)).default(() => 'points'),
		flowBy: type.enumerated(...FLOW_DIMENSION_IDS).default(() => 'victime'),
		focus: type.enumerated(...VICTIM_FOCUS_IDS).default(() => 'toutes'),
		extra: type.enumerated(...FLOW_EXTRA_IDS).default(() => 'aucune'),
		dotGravity: type('boolean').default(() => true),
		yearFrom: type('number').default(() => MIN_YEAR_DEFAULT),
		yearTo: type('number').default(() => MAX_YEAR_DEFAULT),
		hourFrom: type('number').default(() => 0),
		hourTo: type('number').default(() => 24),
		sex: type.enumerated(...SEX_FILTERS.map((s) => s.id)).default(() => 'tous'),
		ages: type('string[]').default(() => []),
		gravities: type('string[]').default(() => DEFAULT_GRAVITIES),
		vehicles: type('string[]').default(() => DEFAULT_VICTIM_VEHICLES),
		collisions: type('string[]').default(() => COLLISION_TYPES as unknown as string[]),
		communes: type('string[]').default(() => []),
		streets: type('string[]').default(() => []),
		showCycleways: type('boolean').default(() => true),
		showVL: type('boolean').default(() => false),
		showCounters: type('boolean').default(() => false),
		dimOverlay: type('boolean').default(() => true),
		showStreetNames: type('boolean').default(() => false),
		safety: type('boolean').default(() => false),
		mapStyle: type.enumerated(...MAP_STYLE_IDS).default(() => 'positron'),
		zoom: type('number').default(() => 0),
		lng: type('number').default(() => 0),
		lat: type('number').default(() => 0),
	});
	const params = useSearchParams(paramsSchema, { pushHistory: false, noScroll: true });
	const currentScope = $derived(params.scope);
	const currentView = $derived(params.view);
	const chartView = $derived(currentView === 'flow' || currentView === 'dots' ? currentView : null);
	let flowSelection = $state<FlowSelection | null>(null);
	let mapSelection = $state.raw<VictimSelection | null>(null);
	const activeSelection = $derived(chartView ? null : mapSelection);
	const yearFrom = $derived(params.yearFrom);
	const yearTo = $derived(params.yearTo);

	const gravitiesParam = stableDerived(() => params.gravities);
	const collisionsParam = stableDerived(() => params.collisions);
	const vehiclesParam = stableDerived(() => params.vehicles);
	const communesParam = stableDerived(() => params.communes);
	const streetsParam = stableDerived(() => params.streets);
	const agesParam = stableDerived(() => params.ages);
	const sexFilter = $derived(params.sex);

	let communeSearch = $state('');

	const mapStyleState = createMapStyleState(params.mapStyle, (style) => {
		params.mapStyle = style;
	});

	const streetNamesAvailable = $derived(
		STYLE_LABEL_SUPPORT[mapStyleState.mapStyle]?.includes('roads') ?? false,
	);

	$effect(() => {
		const pMapStyle = params.mapStyle;
		untrack(() => {
			if (pMapStyle !== mapStyleState.mapStyle) {
				mapStyleState.mapStyle = pMapStyle;
			}
		});
	});

	let mapInitialized = false;
	$effect(() => {
		if (!map) return;
		if (mapInitialized) return;
		mapInitialized = true;
		untrack(() => {
			if (params.zoom > 0 && params.lat !== 0 && params.lng !== 0) {
				map!.jumpTo({ center: [params.lng, params.lat], zoom: params.zoom });
			}
		});
	});

	$effect(() => {
		if (!map) return;
		const m = map;
		const onMoveEnd = () => {
			const c = m.getCenter();
			params.update({
				lng: Number(c.lng.toFixed(5)),
				lat: Number(c.lat.toFixed(5)),
				zoom: Number(m.getZoom().toFixed(2)),
			});
		};
		m.on('moveend', onMoveEnd);
		return () => {
			m.off('moveend', onMoveEnd);
		};
	});

	const accidentsQuery = createQuery(() => ({
		queryKey: ['accidents-tous'],
		queryFn: async (): Promise<AccidentDataset> => {
			const r = await fetch(accidentsUrl);
			if (!r.ok) throw new Error('Failed to fetch accidents data');
			return decodeAccidents((await r.json()) as RawAccidents);
		},
		staleTime: Infinity,
		structuralSharing: false,
	}));

	const franceQuery = createQuery(() => ({
		queryKey: ['accidents-france'],
		queryFn: async (): Promise<FranceCounts> => {
			const r = await fetch(franceUrl);
			if (!r.ok) throw new Error('Failed to fetch national accidents data');
			return (await r.json()) as FranceCounts;
		},
		staleTime: Infinity,
		enabled: chartView !== null,
	}));

	const dataset = $derived(accidentsQuery.data);
	const scopeFeatures = $derived<AccidentFeature[]>(
		(currentScope === 'tous' ? dataset?.features : dataset?.veloFeatures) ?? [],
	);
	const allFeatures = $derived(
		activeSelection
			? scopeFeatures.filter((f) => activeSelection.test(f.properties))
			: scopeFeatures,
	);
	const victimVehicles = $derived(SCOPE_VICTIM_VEHICLES[currentScope]);

	const dataYears = $derived.by(() => {
		let min = Infinity;
		let max = -Infinity;
		for (const f of dataset?.features ?? []) {
			if (f.properties.an < min) min = f.properties.an;
			if (f.properties.an > max) max = f.properties.an;
		}
		return Number.isFinite(min) ? { min, max } : { min: DATA_FLOOR_YEAR, max: MAX_YEAR_DEFAULT };
	});
	const dataMinYear = $derived(dataYears.min);
	const dataMaxYear = $derived(dataYears.max);

	const COMMUNES_NONE = '__none__';

	const gravitySet = $derived(new Set(gravitiesParam.current));
	const collisionSet = $derived(new Set(currentTypes(collisionsParam.current)));
	const vehicleSet = $derived(new Set(currentTypes(vehiclesParam.current)));
	const communeSet = $derived(new Set(communesParam.current));
	const communesAll = $derived(communeSet.size === 0);
	const communesNone = $derived(communeSet.size === 1 && communeSet.has(COMMUNES_NONE));

	const streetSet = $derived(new Set(streetsParam.current));
	const streetsActive = $derived(streetSet.size > 0);

	function matchesStreet(p: AccidentProps): boolean {
		return !streetsActive || streetSet.has(streetIdOf(p)) || streetSet.has(p.rue);
	}

	const clampHour = (value: number, min: number, max: number, fallback: number) =>
		Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
	const hourFrom = $derived(clampHour(params.hourFrom, 0, 23, 0));
	const hourTo = $derived(clampHour(params.hourTo, 1, 24, 24));
	const hourActive = $derived(hourFrom % 24 !== hourTo % 24);

	function matchesHour(p: AccidentProps): boolean {
		if (!hourActive) return true;
		const h = hourOf(p);
		return h !== null && isHourInRange(h, hourFrom, hourTo);
	}

	const sexOption = $derived(SEX_FILTERS.find((s) => s.id === sexFilter) ?? SEX_FILTERS[0]);
	const ageSet = $derived(new Set(agesParam.current));
	const ageActive = $derived(ageSet.size > 0 && AGE_BUCKETS.some((b) => !ageSet.has(b.key)));

	function matchesSex(p: AccidentProps): boolean {
		return sexOption.value === null || p.sexe_victime === sexOption.value;
	}

	function matchesAge(p: AccidentProps): boolean {
		if (!ageActive) return true;
		const key = ageBucketOf(p.age);
		return key !== null && ageSet.has(key);
	}

	function matchesProfile(p: AccidentProps): boolean {
		return matchesSex(p) && matchesAge(p);
	}

	function toggleAge(key: string) {
		const next = new Set(ageActive ? ageSet : []);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		params.ages =
			next.size === AGE_BUCKETS.length
				? []
				: AGE_BUCKETS.map((b) => b.key as string).filter((k) => next.has(k));
	}

	const gravityActive = $derived.by(() => {
		const def = new Set(DEFAULT_GRAVITIES);
		if (def.size !== gravitySet.size) {
			return true;
		}

		for (const g of def) {
			if (!gravitySet.has(g)) {
				return true;
			}
		}
		return false;
	});

	const selectedVehicleCount = $derived(victimVehicles.filter((v) => vehicleSet.has(v)).length);
	const vehicleActive = $derived(selectedVehicleCount !== victimVehicles.length);

	const selectedCollisionCount = $derived(
		COLLISION_TYPES.filter((t) => collisionSet.has(t)).length,
	);
	const collisionActive = $derived(selectedCollisionCount !== COLLISION_TYPES.length);

	const communeActive = $derived(!communesAll);

	const filteredAnyAge = $derived<AccidentFeature[]>(
		allFeatures.filter((f) => {
			const p = f.properties;
			if (p.an < yearFrom || p.an > yearTo) return false;
			if (!gravitySet.has(p.gravite)) return false;
			if (!vehicleSet.has(p.victim_vehicle)) return false;
			if (!collisionSet.has(p.collision_type)) return false;
			if (communesNone) return false;
			if (!communesAll && !communeSet.has(p.libelle_commune)) return false;
			if (!matchesStreet(p)) return false;
			if (!matchesHour(p)) return false;
			if (!matchesSex(p)) return false;
			return true;
		}),
	);

	const filtered = $derived(
		ageActive ? filteredAnyAge.filter((f) => matchesAge(f.properties)) : filteredAnyAge,
	);

	const benchmark = $derived.by(() => {
		const data = franceQuery.data;
		if (!data || hourActive || ageActive || sexOption.value !== null) return null;
		return franceBenchmark(data, {
			scope: currentScope,
			yearFrom,
			yearTo,
			gravities: gravitySet,
			vehicles: vehicleSet,
			collisions: collisionSet,
		});
	});

	const counts = $derived.by(() => {
		const acc = {
			total: 0,
			tues: 0,
			hospitalises: 0,
			legers: 0,
			uniqueAccidents: new Set<number>(),
		};
		for (const f of filtered) {
			const p = f.properties;
			acc.total += 1;
			acc.uniqueAccidents.add(p.id_accident);
			if (p.gravite === 'Tué') acc.tues += 1;
			else if (p.gravite === 'Blessé hospitalisé') acc.hospitalises += 1;
			else if (p.gravite === 'Blessé léger') acc.legers += 1;
		}
		return {
			total: acc.total,
			unique: acc.uniqueAccidents.size,
			tues: acc.tues,
			hospitalises: acc.hospitalises,
			legers: acc.legers,
		};
	});

	const collisionBreakdown = $derived.by(() => {
		const m = new Map<string, Breakdown>();
		for (const f of allFeatures) {
			const p = f.properties;
			if (p.an < yearFrom || p.an > yearTo) continue;
			if (!matchesProfile(p)) continue;
			if (!vehicleSet.has(p.victim_vehicle)) continue;
			if (!communesAll && (communesNone || !communeSet.has(p.libelle_commune))) continue;
			if (!matchesStreet(p)) continue;
			if (!matchesHour(p)) continue;
			let b = m.get(p.collision_type);
			if (!b) {
				b = emptyBreakdown();
				m.set(p.collision_type, b);
			}
			b[p.gravite as GravityKey] += 1;
		}
		return m;
	});

	const vehicleBreakdown = $derived.by(() => {
		const m = new Map<string, Breakdown>();
		for (const f of allFeatures) {
			const p = f.properties;
			if (p.an < yearFrom || p.an > yearTo) continue;
			if (!matchesProfile(p)) continue;
			if (!collisionSet.has(p.collision_type)) continue;
			if (!communesAll && (communesNone || !communeSet.has(p.libelle_commune))) continue;
			if (!matchesStreet(p)) continue;
			if (!matchesHour(p)) continue;
			let b = m.get(p.victim_vehicle);
			if (!b) {
				b = emptyBreakdown();
				m.set(p.victim_vehicle, b);
			}
			b[p.gravite as GravityKey] += 1;
		}
		return m;
	});

	const gravityCounts = $derived.by(() => {
		const m = new Map<string, number>();
		for (const f of allFeatures) {
			const p = f.properties;
			if (p.an < yearFrom || p.an > yearTo) continue;
			if (!matchesProfile(p)) continue;
			if (!vehicleSet.has(p.victim_vehicle)) continue;
			if (!collisionSet.has(p.collision_type)) continue;
			if (!communesAll && (communesNone || !communeSet.has(p.libelle_commune))) continue;
			if (!matchesStreet(p)) continue;
			if (!matchesHour(p)) continue;
			m.set(p.gravite, (m.get(p.gravite) ?? 0) + 1);
		}
		return m;
	});

	const communeBreakdown = $derived.by(() => {
		const m = new Map<string, Breakdown>();
		for (const f of allFeatures) {
			const p = f.properties;
			if (p.an < yearFrom || p.an > yearTo) continue;
			if (!matchesProfile(p)) continue;
			if (!vehicleSet.has(p.victim_vehicle)) continue;
			if (!collisionSet.has(p.collision_type)) continue;
			if (!matchesStreet(p)) continue;
			if (!matchesHour(p)) continue;
			let b = m.get(p.libelle_commune);
			if (!b) {
				b = emptyBreakdown();
				m.set(p.libelle_commune, b);
			}
			b[p.gravite as GravityKey] += 1;
		}
		return m;
	});

	const streetEntries = $derived.by(() => {
		type Bucket = { rue: string; city: string; arrondissements: Set<string>; breakdown: Breakdown };
		const m = new Map<string, Bucket>();
		for (const f of allFeatures) {
			const p = f.properties;
			if (p.an < yearFrom || p.an > yearTo) continue;
			if (!matchesProfile(p)) continue;
			if (!gravitySet.has(p.gravite)) continue;
			if (!vehicleSet.has(p.victim_vehicle)) continue;
			if (!collisionSet.has(p.collision_type)) continue;
			if (communesNone) continue;
			if (!communesAll && !communeSet.has(p.libelle_commune)) continue;
			if (!matchesHour(p)) continue;
			if (!p.rue) continue;
			const id = streetIdOf(p);
			let b = m.get(id);
			if (!b) {
				b = {
					rue: p.rue,
					city: cityOf(p.libelle_commune),
					arrondissements: new Set(),
					breakdown: emptyBreakdown(),
				};
				m.set(id, b);
			}
			const arrondissement = arrondissementOf(p.libelle_commune);
			if (arrondissement) b.arrondissements.add(arrondissement);
			b.breakdown[p.gravite as GravityKey] += 1;
		}
		const out: { id: string; rue: string; commune: string; breakdown: Breakdown; total: number }[] =
			[];
		for (const [id, b] of m) {
			const total = totalForBreakdown(b.breakdown, gravitySet);
			if (total === 0) continue;
			const arrondissements = [...b.arrondissements].sort(
				(x, y) => Number.parseInt(x, 10) - Number.parseInt(y, 10),
			);
			const commune = arrondissements.length ? `${b.city} ${arrondissements.join(', ')}` : b.city;
			out.push({ id, rue: b.rue, commune, breakdown: b.breakdown, total });
		}
		out.sort((a, b) => b.total - a.total || a.rue.localeCompare(b.rue, 'fr'));
		return out;
	});

	const hourHistogram = $derived.by(() => {
		const breakdowns = HOURS.map(() => emptyBreakdown());
		for (const f of allFeatures) {
			const p = f.properties;
			if (p.an < yearFrom || p.an > yearTo) continue;
			if (!matchesProfile(p)) continue;
			if (!collisionSet.has(p.collision_type)) continue;
			if (!vehicleSet.has(p.victim_vehicle)) continue;
			if (!communesAll && (communesNone || !communeSet.has(p.libelle_commune))) continue;
			if (!matchesStreet(p)) continue;
			const h = hourOf(p);
			if (h !== null) breakdowns[h][p.gravite as GravityKey] += 1;
		}
		return breakdowns.map((breakdown, hour) => ({
			hour,
			breakdown,
			total: totalForBreakdown(breakdown, gravitySet),
		}));
	});

	const hourHistogramMax = $derived(Math.max(1, ...hourHistogram.map((d) => d.total)));

	const yearHistogram = $derived.by(() => {
		const out: { year: number; breakdown: Breakdown; total: number }[] = [];
		const m = new Map<number, Breakdown>();
		for (let y = dataMinYear; y <= dataMaxYear; y++) m.set(y, emptyBreakdown());
		for (const f of allFeatures) {
			const p = f.properties;
			if (!matchesProfile(p)) continue;
			if (!collisionSet.has(p.collision_type)) continue;
			if (!vehicleSet.has(p.victim_vehicle)) continue;
			if (!communesAll && (communesNone || !communeSet.has(p.libelle_commune))) continue;
			if (!matchesStreet(p)) continue;
			if (!matchesHour(p)) continue;
			const b = m.get(p.an);
			if (b) b[p.gravite as GravityKey] += 1;
		}
		for (const [year, breakdown] of [...m.entries()].sort((a, b) => a[0] - b[0])) {
			const total = totalForBreakdown(breakdown, gravitySet);
			out.push({ year, breakdown, total });
		}
		return out;
	});

	const histogramMax = $derived(Math.max(1, ...yearHistogram.map((d) => d.total)));

	const ageHistogram = $derived.by(() => {
		const out = AGE_BUCKETS.map((b) => ({
			key: b.key,
			breakdown: emptyBreakdown(),
			total: 0,
			min: b.min,
			max: b.max,
		}));
		let unknown = 0;
		for (const f of filteredAnyAge) {
			const key = ageBucketOf(f.properties.age);
			const bucket = out.find((b) => b.key === key);
			if (!bucket) {
				unknown += 1;
				continue;
			}
			bucket.breakdown[f.properties.gravite as GravityKey] += 1;
		}
		for (const b of out) {
			b.total = totalForBreakdown(b.breakdown, gravitySet);
		}
		return { buckets: out, unknown };
	});

	const ageHistogramMax = $derived(Math.max(1, ...ageHistogram.buckets.map((d) => d.total)));

	const sortedCollisionTypes = $derived(
		[...COLLISION_TYPES].sort((a, b) => {
			const ta = totalForBreakdown(collisionBreakdown.get(a), gravitySet);
			const tb = totalForBreakdown(collisionBreakdown.get(b), gravitySet);
			return tb - ta;
		}),
	);

	const filteredFC = $derived.by<FeatureCollection<Point>>(() => {
		const points = dataset?.points ?? [];
		return { type: 'FeatureCollection', features: filtered.map((f) => points[f.id]) };
	});

	const filterSummary = $derived(
		summarizeFilters({
			scope: SCOPES.find((s) => s.id === currentScope)?.summary ?? '',
			yearFrom,
			yearTo,
			hours: hourActive ? [hourFrom, hourTo] : null,
			gravities: gravitySet,
			sex: sexOption.value === null ? null : sexOption.label,
			ages: ageActive ? AGE_BUCKETS.filter((b) => ageSet.has(b.key)) : null,
			victims: vehicleActive
				? {
						selected: victimVehicles.filter((v) => vehicleSet.has(v)),
						total: victimVehicles.length,
					}
				: null,
			collisions: collisionActive
				? {
						selected: COLLISION_TYPES.filter((t) => collisionSet.has(t)),
						total: COLLISION_TYPES.length,
					}
				: null,
			communes: communesAll ? null : communesNone ? [] : [...communeSet],
			streets: streetsActive ? [...streetSet] : null,
		}),
	);

	const HEAT_CELL_LNG = 0.0019;
	const HEAT_CELL_LAT = 0.00135;
	const heat = $derived.by(() => {
		const points = dataset?.points ?? [];
		const seen = new Set<number>();
		const cells = new Map<string, number>();
		const features: AccidentPoint[] = [];
		let peak = 0;
		if (currentView === 'heatmap') {
			for (const f of filtered) {
				if (seen.has(f.properties.id_accident)) continue;
				seen.add(f.properties.id_accident);
				features.push(points[f.id]);
				const [lng, lat] = f.geometry.coordinates;
				const key = `${Math.floor(lng / HEAT_CELL_LNG)}:${Math.floor(lat / HEAT_CELL_LAT)}`;
				const n = (cells.get(key) ?? 0) + 1;
				cells.set(key, n);
				if (n > peak) peak = n;
			}
		}
		const data: FeatureCollection<Point> = { type: 'FeatureCollection', features };
		return { data, weight: Math.min(1, 2.5 / Math.max(1, peak)) };
	});

	let map: maplibregl.Map | undefined = $state();
	let selectedFeatures: any[] = $state([]);
	let selectedLngLat: { lng: number; lat: number } | null = $state(null);

	let showPanoramax = $state(false);
	let hoveredPhotoLocation: { lng: number; lat: number } | null = $state(null);

	let contextMenuVisible = $state(false);
	let contextMenuX = $state(0);
	let contextMenuY = $state(0);
	let contextMenuLngLat: { lng: number; lat: number } | null = $state(null);
	let contextMenuPhotoLocation: { lng: number; lat: number } | null = $state(null);
	let defaultNavProvider = $state('osm');

	$effect(() => {
		defaultNavProvider = loadDefaultProvider();
	});

	function handleMapContextMenu(event: any) {
		event.preventDefault();
		const e = event.originalEvent as MouseEvent;
		contextMenuVisible = true;
		contextMenuX = e.clientX;
		contextMenuY = e.clientY;
		contextMenuLngLat = { lng: event.lngLat.lng, lat: event.lngLat.lat };
		contextMenuPhotoLocation = null;
	}
	function closeContextMenu() {
		contextMenuVisible = false;
		contextMenuLngLat = null;
		contextMenuPhotoLocation = null;
	}

	function toggleGravity(id: string) {
		const next = new Set(params.gravities);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		params.gravities = [...next];
	}
	function toggleCollision(id: string) {
		const next = new Set(currentTypes(params.collisions));
		if (next.has(id)) next.delete(id);
		else next.add(id);
		params.collisions = [...next];
	}
	function selectAllGravities() {
		params.gravities = GRAVITIES.map((g) => g.id) as string[];
	}
	function selectSevereGravities() {
		params.gravities = ['Tué', 'Blessé hospitalisé'];
	}
	function defaultGravities() {
		params.gravities = DEFAULT_GRAVITIES.slice();
	}
	function selectAllCollisions() {
		params.collisions = COLLISION_TYPES as unknown as string[];
	}
	function clearGravities() {
		params.gravities = [];
	}
	function clearCollisions() {
		params.collisions = [];
	}
	function toggleVehicle(v: string) {
		const next = new Set(currentTypes(params.vehicles));
		if (next.has(v)) next.delete(v);
		else next.add(v);
		params.vehicles = [...next];
	}
	function selectAllVehicles() {
		params.vehicles = DEFAULT_VICTIM_VEHICLES.slice();
	}
	function defaultVehicles() {
		params.vehicles = DEFAULT_VICTIM_VEHICLES.slice();
	}
	function clearVehicles() {
		params.vehicles = [];
	}
	function soloVehicle(v: string) {
		params.vehicles = [v];
	}
	function soloCollision(t: string) {
		params.collisions = [t];
	}
	function soloCommune(name: string) {
		params.communes = [name];
	}
	function toggleCommune(name: string) {
		// If we were in "all" or "none" mode, clicking a commune starts a fresh
		// explicit selection containing just that one (more intuitive than
		// inverting from "all" → all-but-one).
		if (communesAll || communesNone) {
			params.communes = [name];
			return;
		}
		const next = new Set(params.communes);
		if (next.has(name)) next.delete(name);
		else next.add(name);
		// Empty back to "all" rather than "none" (matches the All/Aucun buttons).
		params.communes = next.size === 0 ? [] : [...next];
	}
	function selectAllCommunes() {
		params.communes = [];
	}
	function clearCommunes() {
		params.communes = [COMMUNES_NONE];
	}
	function toggleStreet(name: string) {
		const next = new Set(params.streets);
		if (next.has(name)) next.delete(name);
		else next.add(name);
		params.streets = [...next];
	}
	function soloStreet(name: string) {
		params.streets = [name];
	}
	function clearStreets() {
		params.streets = [];
	}
	let streetSearch = $state('');

	function resetAll() {
		params.yearFrom = MIN_YEAR_DEFAULT;
		params.yearTo = dataMaxYear;
		params.update({ hourFrom: 0, hourTo: 24 });
		params.sex = 'tous';
		params.ages = [];
		defaultGravities();
		defaultVehicles();
		selectAllCollisions();
		selectAllCommunes();
		clearStreets();
		communeSearch = '';
		streetSearch = '';
	}

	function interactiveLayerIds(m: maplibregl.Map): string[] {
		const pointsHidden = currentView === 'heatmap' && m.getZoom() < HEATMAP_POINTS_ZOOM;
		const accidentLayerIds = pointsHidden
			? []
			: GRAVITIES.map((g) => `accidents-${g.slug}-hitarea`);
		const counterLayerIds = params.showCounters ? ['counters-velo-hitarea'] : [];
		return [...accidentLayerIds, ...counterLayerIds].filter((id) => m.getLayer(id));
	}

	function handleMapClick(event: maplibregl.MapMouseEvent) {
		if (!map) return;
		const layerIds = interactiveLayerIds(map);
		if (layerIds.length === 0) return;
		const features = map.queryRenderedFeatures(event.point, { layers: layerIds });
		if (features.length === 0) {
			selectedFeatures = [];
			selectedLngLat = null;
			return;
		}
		const f = features[0];
		const coords =
			f.geometry.type === 'Point' ? (f.geometry.coordinates as [number, number]) : null;
		selectedLngLat = coords ? { lng: coords[0], lat: coords[1] } : null;
		filtersDrawer?.snapTo(0);

		if (f.layer.id === 'counters-velo-hitarea') {
			selectedFeatures = [
				{
					type: 'counter',
					properties: { ...(f.properties ?? {}), counterType: 'velo' },
				},
			];
			return;
		}

		const props = dataset?.features[Number(f.id)]?.properties;
		if (!dataset || !props) {
			selectedFeatures = [];
			return;
		}

		selectedFeatures = [
			{
				type: 'accident',
				properties: {
					...props,
					resume: dataset.resumeOf(props),
					titre: currentScope === 'tous' ? 'Accident de la route' : 'Accident vélo',
				},
			},
		];
	}

	const accidentLayerConfigs = $derived.by(() => {
		const all = getAllLayerConfigs();
		const m = new Map<string, ReturnType<typeof getAllLayerConfigs>[number]>();
		for (const c of all) {
			if (c.featureType === 'accident' || c.featureType === 'counter') {
				for (const layerId of c.interactableLayerIds) m.set(layerId, c);
			}
		}
		return m;
	});

	let cursor = $state('');
	let hoverPopup: { html: string; lngLat: { lng: number; lat: number } } | null = $state(null);
	let hoverTimeout: ReturnType<typeof setTimeout> | null = null;

	function handleMouseMove(event: maplibregl.MapMouseEvent) {
		if (!map) {
			return;
		}

		const layerIds = interactiveLayerIds(map);

		if (layerIds.length === 0) {
			cursor = '';
			hoverPopup = null;
			return;
		}

		const features = map.queryRenderedFeatures(event.point, { layers: layerIds });
		if (features.length === 0) {
			cursor = '';
			if (hoverTimeout) {
				clearTimeout(hoverTimeout);
				hoverTimeout = null;
			}
			hoverPopup = null;
			return;
		}

		cursor = 'pointer';
		const f = features[0];

		const config = accidentLayerConfigs.get(f.layer.id);
		if (!config?.formatPopup) {
			hoverPopup = null;
			return;
		}

		const coords =
			f.geometry.type === 'Point' ? (f.geometry.coordinates as [number, number]) : null;

		const lngLat = coords ? { lng: coords[0], lat: coords[1] } : event.lngLat;
		const props =
			config.featureType === 'accident'
				? dataset?.features[Number(f.id)]?.properties
				: f.properties;
		const html = config.formatPopup(props ?? {});
		const next = { html, lngLat };

		if (hoverPopup) {
			hoverPopup = next;
		} else {
			if (hoverTimeout) clearTimeout(hoverTimeout);
			hoverTimeout = setTimeout(() => {
				hoverPopup = next;
			}, 200);
		}
	}

	function handleMouseLeave() {
		cursor = '';
		if (hoverTimeout) {
			clearTimeout(hoverTimeout);
			hoverTimeout = null;
		}
		hoverPopup = null;
	}

	const numFmt = new Intl.NumberFormat('fr-FR');

	function pointOpacity(opacity: number): maplibregl.ExpressionSpecification | number {
		return currentView === 'heatmap'
			? ['interpolate', ['linear'], ['zoom'], HEATMAP_POINTS_ZOOM - 0.5, 0, 15.5, opacity]
			: opacity;
	}

	let sourceDialogOpen = $state(false);
	const isNarrow = new MediaQuery('(max-width: 1023px)');
	let mobileFiltersOpen = $state(true);
	let filtersInitialSnap = $state(-1);
	let filtersDrawer = $state<MobileDrawer | null>(null);

	function openFilters() {
		if (mobileFiltersOpen) {
			filtersDrawer?.snapTo(1);
			return;
		}
		filtersInitialSnap = 0;
		mobileFiltersOpen = true;
	}

	function setView(view: (typeof VIEWS)[number]['id']) {
		if (view === 'flow' || view === 'dots') mapSelection = null;
		params.view = view;
	}

	function showSelectionOnMap(selection: VictimSelection) {
		let west = Infinity;
		let south = Infinity;
		let east = -Infinity;
		let north = -Infinity;
		for (const f of filtered) {
			if (!selection.test(f.properties)) continue;
			const [lng, lat] = f.geometry.coordinates;
			if (lng < west) west = lng;
			if (lng > east) east = lng;
			if (lat < south) south = lat;
			if (lat > north) north = lat;
		}
		mapSelection = selection;
		selectedFeatures = [];
		selectedLngLat = null;
		params.view = 'points';
		if (!Number.isFinite(west)) return;
		map?.fitBounds(
			[
				[west, south],
				[east, north],
			],
			{
				padding: { top: 90, right: 60, bottom: isNarrow.current ? 170 : 90, left: 60 },
				maxZoom: 16,
				duration: 0,
			},
		);
	}

	function headerAttribution(node: HTMLElement) {
		if (!map) {
			return;
		}

		const control = new maplibregl.AttributionControl({ compact: false });
		node.append(control.onAdd(map));
		return () => control.onRemove();
	}

	let collapsed = $state({
		profile: true,
		gravity: false,
		vehicle: false,
		commune: true,
		street: true,
		collision: true,
	});
</script>

<div
	class="flex flex-col gap-2 pt-2 max-lg:min-h-[26rem] max-md:h-[calc(100svh-2.75rem-1px)] md:max-lg:h-[calc(100svh-4rem-1px)] lg:gap-4 lg:py-4"
>
	<header class="flex flex-wrap items-center gap-3 px-3 lg:px-6">
		<div class="flex flex-1 flex-col gap-0.5 lg:gap-1">
			<div class="flex items-center gap-x-5 max-lg:justify-between">
				<div class="grid text-lg font-bold text-brand-navy md:text-2xl lg:text-3xl">
					<h1 class="col-start-1 row-start-1">
						{currentScope === 'tous' ? 'Accidents de la route' : 'Accidents vélo'}
					</h1>
					<span class="invisible col-start-1 row-start-1" aria-hidden="true">
						Accidents de la route
					</span>
				</div>
				<div
					class="inline-flex shrink-0 rounded-md bg-gray-100 p-0.5 text-xs"
					role="group"
					aria-label="Vue"
				>
					{#each VIEWS as v (v.id)}
						<button
							type="button"
							class="inline-flex items-center gap-1.5 rounded px-2 py-1 {currentView === v.id
								? 'bg-white font-semibold text-brand-navy shadow-sm'
								: 'text-gray-500 hover:text-gray-800'}"
							aria-pressed={currentView === v.id}
							aria-label={v.label}
							title={v.label}
							onclick={() => setView(v.id)}
						>
							<v.icon size={14} />
							<span class="max-sm:hidden">{v.label}</span>
						</button>
					{/each}
				</div>
			</div>
			<p class="text-xs text-gray-600 lg:text-sm">
				<span class="inline-grid align-top">
					{#each SCOPES as scope (scope.id)}
						<span
							class="col-start-1 row-start-1 {currentScope === scope.id ? '' : 'invisible'}"
							aria-hidden={currentScope !== scope.id}
						>
							{scope.summary}, sur la Métropole de Lyon
							<button
								type="button"
								class="ml-1 font-medium whitespace-nowrap text-brand-navy underline hover:no-underline"
								onclick={() => (params.scope = scope.other)}
							>
								{scope.switchLabel}
							</button>
						</span>
					{/each}
				</span>
				<span
					class="max-lg:mt-0.5 max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:justify-between max-lg:gap-x-3"
				>
					<button
						type="button"
						onclick={() => (sourceDialogOpen = true)}
						class="inline-flex items-center gap-1 align-baseline text-[10px] text-gray-500 underline hover:text-brand-navy lg:ml-1 lg:text-xs"
					>
						<Info size={12} />
						Source et méthodologie
					</button>
					{#if isNarrow.current}
						<span
							class="text-[10px] text-gray-500 [&_.maplibregl-ctrl-attrib]:bg-transparent! [&_.maplibregl-ctrl-attrib]:p-0!"
							{@attach headerAttribution}
						></span>
					{/if}
				</span>
			</p>
		</div>
	</header>

	<div class="flex flex-col gap-4 max-lg:min-h-0 max-lg:flex-1 lg:flex-row lg:items-stretch">
		<div class="flex-1 max-lg:min-h-0">
			<div
				class="relative overflow-hidden shadow max-lg:h-full lg:h-[calc(100svh-160px)] lg:min-h-[480px] lg:rounded-lg"
			>
				<MapPills
					bind:showCycleways={params.showCycleways}
					bind:showVL={params.showVL}
					bind:showCounters={params.showCounters}
					bind:dimOverlay={params.dimOverlay}
					bind:showStreetNames={params.showStreetNames}
					{streetNamesAvailable}
				/>

				{#if accidentsQuery.isLoading}
					<div
						class="absolute inset-0 z-10 flex items-center justify-center bg-white/80"
						role="status"
					>
						<span class="text-sm text-gray-600">Chargement des données…</span>
					</div>
				{/if}
				<MapLibre
					bind:map
					class="h-full w-full"
					style={mapStyleState.getMapStyleUrl()}
					center={[4.835, 45.755]}
					zoom={13.5}
					minZoom={9}
					maxZoom={18}
					attributionControl={false}
					{cursor}
					onclick={handleMapClick}
					onmousemove={handleMouseMove}
					onmouseleave={handleMouseLeave}
					oncontextmenu={handleMapContextMenu}
				>
					{#if !isNarrow.current}
						<AttributionControl compact={true} position="bottom-right" />
					{/if}
					<NavigationControl position="top-right" showCompass={false} />
					<FullScreenControl position="top-right" />
					<MapStyleToggle
						currentStyle={mapStyleState.mapStyle}
						onSelect={mapStyleState.setMapStyle}
						position="top-right"
						variant="thumbnail"
					/>

					{#if params.showCycleways}
						<CustomControl position="top-right">
							<button
								type="button"
								onclick={() => (params.safety = !params.safety)}
								class="rounded-lg pl-1! shadow-md focus:ring-2 focus:ring-blue-500 focus:outline-none {params.safety
									? 'bg-blue-600! text-white! hover:bg-blue-700!'
									: 'bg-white! text-gray-700! hover:bg-gray-50!'}"
								aria-pressed={params.safety}
								aria-label={params.safety
									? 'Désactiver le mode sécurité'
									: 'Activer le mode sécurité'}
								title={params.safety
									? 'Mode sécurité activé (bleu = sûr, rouge = non sûr)'
									: 'Colorer par sécurité (sûr / non sûr)'}
							>
								<ShieldCheck size={20} />
							</button>
						</CustomControl>
					{/if}

					{@const overlayOpacity = params.dimOverlay ? 0.4 : 1}
					{#if params.showCycleways}
						<OsmCyclewayLayer
							isLayerVisible={(id) => id === 'osm-cycleways'}
							{map}
							opacityScale={overlayOpacity}
							safetyMode={params.safety}
						/>
					{/if}
					{#if params.showVL}
						<VoiesLyonnaisesLayer
							isLayerVisible={(id) => id.startsWith('vl-')}
							{map}
							opacityScale={overlayOpacity}
						/>
					{/if}
					{#if params.showCounters}
						<CountersLayer
							isLayerVisible={(id) => id === 'counters-velo'}
							handleMouseEnter={() => {}}
							handleMouseLeave={() => {}}
						/>
					{/if}

					<GeoJSONSource id="accidents-heat-source" data={heat.data}>
						<HeatmapLayer
							id="accidents-heatmap"
							layout={{ visibility: currentView === 'heatmap' ? 'visible' : 'none' }}
							paint={{
								'heatmap-weight': heat.weight,
								'heatmap-intensity': [
									'interpolate',
									['linear'],
									['zoom'],
									10,
									0.35,
									13,
									1,
									16,
									5,
									18,
									12,
								],
								'heatmap-radius': [
									'interpolate',
									['linear'],
									['zoom'],
									10,
									6,
									13,
									16,
									16,
									40,
									18,
									70,
								],
								'heatmap-color': [
									'interpolate',
									['linear'],
									['heatmap-density'],
									0,
									'rgba(253,208,162,0)',
									0.12,
									'#fdd0a2',
									0.35,
									'#fdae6b',
									0.55,
									'#fd8d3c',
									0.75,
									'#e6550d',
									1,
									'#a63603',
								],
								'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.85, 17, 0.45],
							}}
						/>
					</GeoJSONSource>

					<!-- Accidents drawn LAST so they sit on top of cycleways/VL lines. -->
					<GeoJSONSource id="accidents-page-source" data={filteredFC}>
						{#each GRAVITY_DRAW_ORDER as g (g.slug)}
							{@const r = MINOR_GRAVITIES.has(g.id) ? 0.75 : 1}
							<CircleLayer
								id={`accidents-${g.slug}-layer`}
								filter={['==', ['get', 'gravite'], g.id]}
								paint={{
									'circle-color': g.color,
									'circle-radius': [
										'interpolate',
										['linear'],
										['zoom'],
										10,
										2.5 * r,
										14,
										4.5 * r,
										17,
										7 * r,
									],
									'circle-stroke-color': '#ffffff',
									'circle-stroke-width': 1,
									'circle-opacity': pointOpacity(0.9),
									'circle-stroke-opacity': pointOpacity(1),
								}}
							/>
							<CircleLayer
								id={`accidents-${g.slug}-hitarea`}
								filter={['==', ['get', 'gravite'], g.id]}
								paint={{
									'circle-opacity': 0,
									'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 8, 15, 14, 18, 22],
									'circle-color': 'transparent',
								}}
							/>
						{/each}
					</GeoJSONSource>

					{#if params.showStreetNames && streetNamesAvailable}
						<MapLabels
							show={{ places: false, roads: true, transit: false, pois: false, water: false }}
							beforeId={`accidents-${GRAVITY_DRAW_ORDER[0].slug}-layer`}
						/>
					{/if}

					{#if hoverPopup && !selectedFeatures.length}
						<Popup lnglat={hoverPopup.lngLat} closeButton={false} closeOnClick={false} offset={14}>
							<div class="flex max-h-64 flex-col gap-2 overflow-y-auto">
								{@html hoverPopup.html}
							</div>
						</Popup>
					{/if}

					{#if selectedLngLat}
						<Marker lnglat={selectedLngLat} />
					{/if}

					{#if hoveredPhotoLocation}
						<Marker lnglat={hoveredPhotoLocation} />
					{/if}

					{#if contextMenuPhotoLocation}
						<GeocoderMarker pulse={false} lnglat={contextMenuPhotoLocation} />
					{/if}
				</MapLibre>

				<MapContextMenu
					visible={contextMenuVisible}
					x={contextMenuX}
					y={contextMenuY}
					lngLat={contextMenuLngLat}
					{defaultNavProvider}
					onClose={closeContextMenu}
					onPhotoFound={(loc) => (contextMenuPhotoLocation = loc)}
				/>

				{#if activeSelection || currentView === 'heatmap'}
					<div
						class="pointer-events-none absolute z-10 flex flex-col items-start gap-2 max-lg:inset-x-3 lg:right-60 lg:bottom-6.5 lg:left-[118px] {mobileFiltersOpen
							? 'max-lg:bottom-22'
							: 'max-lg:bottom-3'}"
					>
						{#if activeSelection}
							<div
								class="pointer-events-auto flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-white/95 py-1.5 pr-1.5 pl-2.5 text-xs text-gray-700 shadow-sm ring-1 ring-gray-200"
							>
								<p>
									<span class="font-semibold text-brand-navy">Sélection du graphique</span>
									· {activeSelection.label} · {numFmt.format(filtered.length)}
									victime{filtered.length > 1 ? 's' : ''}
								</p>
								<span class="flex items-center gap-1">
									<button
										type="button"
										class="font-medium text-brand-navy underline hover:no-underline"
										onclick={() => setView('flow')}
									>
										Retour au graphique
									</button>
									<button
										type="button"
										class="inline-flex size-6 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900"
										aria-label="Retirer la sélection"
										title="Retirer la sélection"
										onclick={() => (mapSelection = null)}
									>
										<X size={14} />
									</button>
								</span>
							</div>
						{/if}
						{#if currentView === 'heatmap'}
							<div
								class="rounded-md bg-white/90 px-2 py-1.5 text-[10px] text-gray-600 shadow-sm ring-1 ring-gray-200"
							>
								<p class="font-medium text-gray-700">Densité d'accidents</p>
								<div class="mt-1 flex items-center gap-1.5">
									<span>faible</span>
									<span
										class="h-2 w-24 rounded-full"
										style="background: linear-gradient(to right, #fdd0a2, #fdae6b, #fd8d3c, #e6550d, #a63603);"
									></span>
									<span>forte</span>
								</div>
							</div>
						{/if}
					</div>
				{/if}

				{#if chartView}
					<div class="absolute inset-0 z-20">
						<AccidentCharts
							chart={chartView}
							onEditFilters={openFilters}
							onShowOnMap={showSelectionOnMap}
							bind:selection={flowSelection}
							features={filtered}
							filters={filterSummary}
							scope={currentScope}
							{benchmark}
							bind:dimension={params.flowBy}
							bind:extra={params.extra}
							bind:severity={params.dotGravity}
							bind:focus={params.focus}
						/>
					</div>
				{/if}

				{#if selectedFeatures.length > 0 && !chartView}
					<div
						class="pointer-events-none absolute top-3 left-3 z-20 max-w-sm *:pointer-events-auto max-lg:right-3 max-lg:flex max-lg:flex-col {mobileFiltersOpen
							? 'max-lg:bottom-22'
							: 'max-lg:bottom-3'}"
					>
						<FeatureInfo
							features={selectedFeatures}
							coordinates={selectedLngLat}
							{defaultNavProvider}
							onOpenPanoramax={() => (showPanoramax = true)}
							onPhotoHover={(loc: { lng: number; lat: number } | null) =>
								(hoveredPhotoLocation = loc)}
							onClose={() => {
								selectedFeatures = [];
								selectedLngLat = null;
								hoveredPhotoLocation = null;
							}}
						/>
					</div>
				{/if}

				<!-- Mobile-only floating trigger to open the filters drawer.
				     Hidden on lg+ where the sidebar is always visible. -->
				{#if !mobileFiltersOpen}
					<button
						type="button"
						onclick={openFilters}
						class="absolute right-3 bottom-6 z-20 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs font-semibold text-brand-navy shadow-md ring-1 ring-gray-200 transition-all hover:bg-gray-50 active:scale-95 lg:hidden"
						aria-label="Ouvrir les filtres"
					>
						<SlidersHorizontal size={14} />
						Filtres
						<span
							class="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600 tabular-nums"
						>
							{numFmt.format(counts.unique)}
						</span>
					</button>
				{/if}
			</div>
		</div>

		<!-- Filter content extracted into a snippet so we can render it both
		     in the desktop sidebar and inside the mobile drawer. -->
		{#snippet filtersHeader()}
			<div class="flex items-center justify-between gap-2">
				<div class="flex items-baseline gap-2">
					<h2 class="text-sm font-bold text-brand-navy uppercase">Filtres</h2>
					<span class="text-xs text-gray-500 tabular-nums">
						{numFmt.format(counts.unique)} acc. · {numFmt.format(counts.total)} victimes
					</span>
				</div>
				<button
					type="button"
					onclick={resetAll}
					title="Réinitialiser les filtres"
					aria-label="Réinitialiser les filtres"
					class="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
				>
					<RotateCcw size={14} />
				</button>
			</div>
		{/snippet}

		{#snippet filtersBody()}
			<div
				class="inline-flex w-full rounded-md bg-gray-100 p-0.5 text-xs"
				role="group"
				aria-label="Usagers pris en compte"
			>
				{#each SCOPES as scope (scope.id)}
					<button
						type="button"
						class="flex-1 rounded px-2 py-1 {currentScope === scope.id
							? 'bg-white font-semibold text-brand-navy shadow-sm'
							: 'text-gray-500 hover:text-gray-800'}"
						aria-pressed={currentScope === scope.id}
						onclick={() => (params.scope = scope.id)}
					>
						{scope.label}
					</button>
				{/each}
			</div>

			<div>
				<YearRangeFilter
					range={[yearFrom, yearTo]}
					min={dataMinYear}
					max={dataMaxYear}
					label="Période"
					plain={true}
					onRangeChange={(r) => {
						params.yearFrom = r[0];
						params.yearTo = r[1];
					}}
				/>
				<!-- Per-year stacked histogram with cycling intensity overlay. -->
				<div class="mt-3">
					<YearHistogram
						{yearHistogram}
						{histogramMax}
						{gravitySet}
						{yearFrom}
						{yearTo}
						{dataMinYear}
						{dataMaxYear}
						labellisationBreakYear={LABEL_BREAK_YEAR}
						showIntensity={currentScope === 'velo'}
						onSelectYear={(year) => {
							params.yearFrom = year;
							params.yearTo = year;
						}}
					/>
				</div>

				<HourFilter
					histogram={hourHistogram}
					max={hourHistogramMax}
					{gravitySet}
					from={hourFrom}
					to={hourTo}
					active={hourActive}
					onChange={(from, to) => params.update({ hourFrom: from, hourTo: to })}
				/>

				<AgeHistogram
					buckets={ageHistogram.buckets}
					unknown={ageHistogram.unknown}
					max={ageHistogramMax}
					{gravitySet}
					selected={ageSet}
					active={ageActive}
					onToggle={toggleAge}
				/>

				<SexFilter value={sexFilter} onChange={(value) => (params.sex = value)} />
			</div>

			<CollapsibleSection title="Profil des victimes" bind:collapsed={collapsed.profile}>
				<AccidentInsights features={filtered} />
			</CollapsibleSection>

			<CollapsibleSection title="Gravité" bind:collapsed={collapsed.gravity} active={gravityActive}>
				{#snippet collapsedSummary()}
					<span class="flex items-center gap-1">
						{#each GRAVITIES as g (g.id)}
							{#if gravitySet.has(g.id)}
								<span
									class="inline-block h-2 w-2 rounded-full ring-1 ring-white"
									style="background-color: {g.color}"
									title={g.label}
								></span>
							{/if}
						{/each}
					</span>
				{/snippet}
				{#snippet headerActions()}
					<div class="flex gap-1 text-[10px]">
						<button
							type="button"
							onclick={selectAllGravities}
							class="text-gray-400 hover:text-gray-700">tout</button
						>
						<span class="text-gray-300">·</span>
						<button
							type="button"
							onclick={selectSevereGravities}
							title="Sélectionner uniquement les tués et les blessés hospitalisés"
							class="text-gray-400 hover:text-gray-700">graves</button
						>
						<span class="text-gray-300">·</span>
						<button type="button" onclick={clearGravities} class="text-gray-400 hover:text-gray-700"
							>aucun</button
						>
					</div>
				{/snippet}
				<div class="flex flex-col">
					{#each GRAVITIES as g (g.id)}
						{@const total = gravityCounts.get(g.id) ?? 0}
						<label
							class="group relative flex cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 hover:bg-gray-50"
						>
							<Checkbox
								checked={gravitySet.has(g.id)}
								onCheckedChange={() => toggleGravity(g.id)}
								class="border-gray-300"
							/>
							<span
								class="inline-block h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white"
								style="background-color: {g.color}"
							></span>
							<span class="flex-1 text-xs text-gray-700">{g.label}</span>
							<button
								type="button"
								onclick={(e) => {
									e.preventDefault();
									e.stopPropagation();
									params.gravities = [g.id];
								}}
								title="Sélectionner uniquement « {g.label} »"
								class="hidden text-[10px] font-semibold text-brand-navy group-hover:inline hover:underline"
							>
								seul
							</button>
							<span class="text-[10px] text-gray-400 tabular-nums group-hover:hidden"
								>{numFmt.format(total)}</span
							>
						</label>
					{/each}
				</div>
			</CollapsibleSection>

			<CollapsibleSection
				title="Type de victime"
				bind:collapsed={collapsed.vehicle}
				active={vehicleActive}
			>
				{#snippet collapsedSummary()}
					<span class="text-[10px] text-gray-500 tabular-nums">
						{selectedVehicleCount}/{victimVehicles.length}
					</span>
				{/snippet}
				{#snippet headerActions()}
					<div class="flex gap-1 text-[10px]">
						<button
							type="button"
							onclick={selectAllVehicles}
							class="text-gray-400 hover:text-gray-700">tout</button
						>
						<span class="text-gray-300">·</span>
						<button type="button" onclick={clearVehicles} class="text-gray-400 hover:text-gray-700"
							>aucun</button
						>
					</div>
				{/snippet}
				<div class="flex flex-col">
					{#each victimVehicles as v (v)}
						{@const breakdown = vehicleBreakdown.get(v)}
						{@const total = totalForBreakdown(breakdown, gravitySet)}
						<label
							class="group relative flex cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 hover:bg-gray-50"
						>
							<Checkbox
								checked={vehicleSet.has(v)}
								onCheckedChange={() => toggleVehicle(v)}
								class="border-gray-300"
							/>
							<span class="flex-1 text-xs text-gray-700">{v}</span>
							<button
								type="button"
								onclick={(e) => {
									e.preventDefault();
									e.stopPropagation();
									soloVehicle(v);
								}}
								title="Sélectionner uniquement « {v} »"
								class="hidden text-[10px] font-semibold text-brand-navy group-hover:inline hover:underline"
							>
								seul
							</button>
							{#if gravitySet.size > 1 && breakdown}
								<span class="flex items-center gap-1.5 group-hover:hidden">
									{#each GRAVITIES as g (g.id)}
										{#if gravitySet.has(g.id)}
											<span
												class="flex items-center gap-0.5 text-[10px] tabular-nums"
												title={g.label}
											>
												<span
													class="inline-block h-1.5 w-1.5 rounded-full"
													style="background-color: {g.color}"
												></span>
												<span class="text-gray-500">{numFmt.format(breakdown[g.id])}</span>
											</span>
										{/if}
									{/each}
								</span>
							{:else}
								<span class="text-[10px] text-gray-400 tabular-nums group-hover:hidden">
									{numFmt.format(total)}
								</span>
							{/if}
						</label>
					{/each}
				</div>
			</CollapsibleSection>

			<CollapsibleSection title="Rues" bind:collapsed={collapsed.street} active={streetsActive}>
				{#snippet collapsedSummary()}
					{#if streetsActive}
						<span class="text-[10px] text-gray-500 tabular-nums">
							{params.streets.length} sélectionnée{params.streets.length > 1 ? 's' : ''}
						</span>
					{/if}
				{/snippet}
				{#snippet headerActions()}
					<div class="flex items-center gap-2">
						{#if streetsActive}
							<span
								class="rounded bg-brand-navy/10 px-1.5 py-0.5 text-[10px] font-bold text-brand-navy tabular-nums"
								>{params.streets.length}</span
							>
						{/if}
						{#if streetsActive}
							<button
								type="button"
								onclick={clearStreets}
								class="text-[10px] text-gray-400 hover:text-gray-700">aucun</button
							>
						{/if}
					</div>
				{/snippet}
				<StreetFilter
					entries={streetEntries}
					selected={streetSet}
					{gravitySet}
					bind:search={streetSearch}
					onToggle={toggleStreet}
					onSolo={soloStreet}
					onClear={clearStreets}
				/>
			</CollapsibleSection>

			<CollapsibleSection
				title="Communes"
				bind:collapsed={collapsed.commune}
				active={communeActive}
			>
				{#snippet collapsedSummary()}
					{#if communesNone}
						<span class="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700"
							>aucune</span
						>
					{:else if !communesAll}
						<span class="text-[10px] text-gray-500 tabular-nums">
							{communeSet.size} sélectionnée{communeSet.size > 1 ? 's' : ''}
						</span>
					{/if}
				{/snippet}
				{#snippet headerActions()}
					<div class="flex items-center gap-2">
						{#if !communesAll && !communesNone}
							<span
								class="rounded bg-brand-navy/10 px-1.5 py-0.5 text-[10px] font-bold text-brand-navy tabular-nums"
								>{communeSet.size}</span
							>
						{:else if communesNone}
							<span class="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700"
								>aucune</span
							>
						{/if}
						<div class="flex gap-1 text-[10px]">
							<button
								type="button"
								onclick={selectAllCommunes}
								class="text-gray-400 hover:text-gray-700">tout</button
							>
							<span class="text-gray-300">·</span>
							<button
								type="button"
								onclick={clearCommunes}
								class="text-gray-400 hover:text-gray-700">aucun</button
							>
						</div>
					</div>
				{/snippet}
				<CommuneFilter
					arrondissements={ARRONDISSEMENTS}
					other={COMMUNES_OTHER}
					{communeSet}
					{communesAll}
					{communesNone}
					{communeBreakdown}
					{gravitySet}
					bind:search={communeSearch}
					onToggle={toggleCommune}
					onSolo={soloCommune}
					onSelectAll={selectAllCommunes}
					onClear={clearCommunes}
				/>
			</CollapsibleSection>

			<CollapsibleSection
				title="Type de collision"
				bind:collapsed={collapsed.collision}
				active={collisionActive}
			>
				{#snippet collapsedSummary()}
					{#if collisionActive}
						<span class="text-[10px] text-gray-500 tabular-nums">
							{selectedCollisionCount}/{COLLISION_TYPES.length}
						</span>
					{/if}
				{/snippet}
				{#snippet headerActions()}
					<div class="flex gap-1 text-[10px]">
						<button
							type="button"
							onclick={selectAllCollisions}
							class="text-gray-400 hover:text-gray-700">tout</button
						>
						<span class="text-gray-300">·</span>
						<button
							type="button"
							onclick={clearCollisions}
							class="text-gray-400 hover:text-gray-700">aucun</button
						>
					</div>
				{/snippet}
				<div class="flex flex-col">
					{#each sortedCollisionTypes as t (t)}
						{@const breakdown = collisionBreakdown.get(t)}
						{@const total = totalForBreakdown(breakdown, gravitySet)}
						<label
							class="group relative flex cursor-pointer items-center gap-2 rounded-md p-1 hover:bg-gray-50"
						>
							<Checkbox
								checked={collisionSet.has(t)}
								onCheckedChange={() => toggleCollision(t)}
								class="border-gray-300"
							/>
							<span class="flex-1 text-xs text-gray-700">{t}</span>
							<button
								type="button"
								onclick={(e) => {
									e.preventDefault();
									e.stopPropagation();
									soloCollision(t);
								}}
								title="Sélectionner uniquement « {t} »"
								class="hidden text-[10px] font-semibold text-brand-navy group-hover:inline hover:underline"
							>
								seul
							</button>
							{#if gravitySet.size > 1 && breakdown}
								<span class="flex items-center gap-1.5 group-hover:hidden">
									{#each GRAVITIES as g (g.id)}
										{#if gravitySet.has(g.id)}
											<span
												class="flex items-center gap-0.5 text-[10px] tabular-nums"
												title={g.label}
											>
												<span
													class="inline-block h-1.5 w-1.5 rounded-full"
													style="background-color: {g.color}"
												></span>
												<span class="text-gray-500">{numFmt.format(breakdown[g.id])}</span>
											</span>
										{/if}
									{/each}
								</span>
							{:else}
								<span class="text-[10px] text-gray-400 tabular-nums group-hover:hidden">
									{numFmt.format(total)}
								</span>
							{/if}
						</label>
					{/each}
				</div>
			</CollapsibleSection>
		{/snippet}

		<!-- Desktop sidebar: same height as the map, with internal scrolling. -->
		<aside
			class="hidden w-full shrink-0 flex-col gap-4 rounded-lg border border-gray-200 bg-white p-4 shadow lg:flex lg:w-80 lg:overflow-y-auto"
			style="max-height: calc(100svh - 160px); min-height: 480px;"
		>
			<div class="-mt-1 border-b border-gray-100 pb-2">
				{@render filtersHeader()}
			</div>
			{@render filtersBody()}
		</aside>

		<!-- Mobile filter drawer: same snippet, shown as a bottom bar by
		     default and reopened via the floating "Filtres" button. Lives
		     inside this scope so it can reference the `filtersBody` snippet
		     defined above. -->
		{#if isNarrow.current}
			<MobileDrawer
				bind:this={filtersDrawer}
				bind:open={mobileFiltersOpen}
				snapPoints={[0.5, 0.92]}
				initialSnapPoint={filtersInitialSnap}
				peek
				backdrop={false}
				dismissible={false}
				closeButton
				closeLabel="Fermer les filtres"
				class="z-30"
			>
				{#snippet header()}
					{@render filtersHeader()}
				{/snippet}
				<div class="flex flex-col gap-4 px-2 py-2">
					{@render filtersBody()}
				</div>
			</MobileDrawer>
		{/if}
	</div>
</div>

{#if showPanoramax && selectedLngLat}
	<PanoramaxViewer
		coordinates={[selectedLngLat.lng, selectedLngLat.lat]}
		onClose={() => (showPanoramax = false)}
	/>
{/if}

<MethodologyDialog bind:open={sourceDialogOpen} {dataMaxYear} scope={currentScope} />
