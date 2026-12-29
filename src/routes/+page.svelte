<script lang="ts">
	import 'svelte-maplibre-gl/vite';
	import '../app.css';
	import { onMount, untrack } from 'svelte';
	import { type } from 'arktype';
	import { useSearchParams } from 'runed/kit';

	import {
		MapLibre,
		AttributionControl,
		CustomControl,
		GeolocateControl,
		NavigationControl,
		Popup,
		VectorTileSource,
	} from 'svelte-maplibre-gl';
	import * as maplibregl from 'maplibre-gl';
	import Layers from '@lucide/svelte/icons/layers';
	import Settings from '@lucide/svelte/icons/settings';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import PanelRightClose from '@lucide/svelte/icons/panel-right-close';
	import PanelRightOpen from '@lucide/svelte/icons/panel-right-open';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Info from '@lucide/svelte/icons/info';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Select from '$lib/components/ui/select';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Label } from '$lib/components/ui/label';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import Menu from '@lucide/svelte/icons/menu';
	import CommandPalette from '$lib/components/CommandPalette.svelte';
	import MapContextMenu from '$lib/components/map/MapContextMenu.svelte';
	import FilterPanel from '$lib/components/map/FilterPanel.svelte';
	import FeatureInfo from '$lib/components/map/FeatureInfo.svelte';
	import MobileDrawer from '$lib/components/MobileDrawer.svelte';
	import PanoramaxViewer from '$lib/components/PanoramaxViewer.svelte';
	import MapStyleToggle from '$lib/components/map/MapStyleToggle.svelte';
	import MapLabels from '$lib/components/map/labels/MapLabels.svelte';
	import { ATTRIBUTION_OSM_OMT } from '$lib/config/mapAttribution';
	import {
		loadDesktopSidebarOpen,
		saveDesktopSidebarOpen,
		loadAuto3DLayers,
		saveAuto3DLayers,
		velovPalettePreference,
		type LabelVisibility,
	} from '$lib/utils/mapPreferences.svelte';
	import { watchPitchForAuto3D } from '$lib/utils/auto3DLayers.svelte';
	import { stableDerived } from '$lib/utils/stableDerived.svelte';
	import {
		DEFAULT_LABELS_OFF,
		LABEL_CATEGORIES,
		STYLE_LABEL_SUPPORT,
		type LabelCategory,
	} from '$lib/components/map/labels/labelLayers';
	import {
		createMapStyleState,
		loadDefaultMapStyle,
		saveDefaultMapStyle,
		MAP_STYLE_IDS,
		type MapStyle,
	} from '$lib/utils/mapStyleToggle.svelte';
	import {
		getAllLayerConfigs,
		getInteractableLayerIds,
		preferDrawnCycleways,
		SHARED_LANE_LAYER_ID,
		createLayerToFeatureTypeMap,
	} from '$lib/config/layers';
	import { registerArrowIconsHandler } from '$lib/utils/mapUtils';
	import {
		availableLayers,
		DEFAULT_MAP_LAYERS,
		expandLayers,
		compactLayers,
		groupLayersByCategory,
		optionalCategories,
		loadVisibleOptionalCategories,
		saveVisibleOptionalCategories,
	} from '$lib/config/mapLayerCatalog';

	import { createQuery, useIsFetching, useQueryClient } from '@tanstack/svelte-query';
	import Geocoder from '$lib/components/Geocoder.svelte';
	import MapLoadingIndicator from '$lib/components/map/MapLoadingIndicator.svelte';
	import GeocoderMarker from '$lib/components/GeocoderMarker.svelte';
	import PanoramaxMarker from '$lib/components/PanoramaxMarker.svelte';

	import MetroLayer from '$lib/components/map/layers/MetroLayer.svelte';
	import TramLayer from '$lib/components/map/layers/TramLayer.svelte';
	import NavigoneLayer from '$lib/components/map/layers/NavigoneLayer.svelte';
	import BusLayer from '$lib/components/map/layers/BusLayer.svelte';
	import ParkingLayer from '$lib/components/map/layers/ParkingLayer.svelte';
	import VelovLayer from '$lib/components/map/layers/VelovLayer.svelte';
	import CommunesLayer from '$lib/components/map/layers/CommunesLayer.svelte';
	import CyclewayLayer from '$lib/components/map/layers/CyclewayLayer.svelte';
	import VoiesLyonnaisesLayer from '$lib/components/map/layers/VoiesLyonnaisesLayer.svelte';
	import VoiesLyonnaisesShields from '$lib/components/map/layers/VoiesLyonnaisesShields.svelte';
	import PumpLayer from '$lib/components/map/layers/PumpLayer.svelte';
	import WaterFountainLayer from '$lib/components/map/layers/WaterFountainLayer.svelte';
	import ToiletLayer from '$lib/components/map/layers/ToiletLayer.svelte';
	import SchoolLayer from '$lib/components/map/layers/SchoolLayer.svelte';
	import AccidentsVeloLayer from '$lib/components/map/layers/AccidentsVeloLayer.svelte';
	import TreesLayer from '$lib/components/map/layers/TreesLayer.svelte';
	import Buildings3DLayer from '$lib/components/map/layers/Buildings3DLayer.svelte';
	import AdditionalPOILayer from '$lib/components/map/layers/AdditionalPOILayer.svelte';
	import AteliersLayer from '$lib/components/map/layers/AteliersLayer.svelte';
	import CyclewayFilters from '$lib/components/map/filters/CyclewayFilters.svelte';
	import TargetNetworkLayer from '$lib/components/map/layers/TargetNetworkLayer.svelte';
	import ItinerairesLayer from '$lib/components/map/layers/ItinerairesLayer.svelte';
	import ItinerairesLabels from '$lib/components/map/layers/ItinerairesLabels.svelte';
	import TargetNetworkFilters from '$lib/components/map/filters/TargetNetworkFilters.svelte';
	import ProjectVLFilters from '$lib/components/map/filters/ProjectVLFilters.svelte';
	import OverpassVLLayer from '$lib/components/map/layers/OverpassVLLayer.svelte';
	import OverpassVLShields from '$lib/components/map/layers/OverpassVLShields.svelte';
	import OverpassOnewayArrowsLayer from '$lib/components/map/layers/OverpassOnewayArrowsLayer.svelte';
	import OsmCyclewayLayer from '$lib/components/map/layers/OsmCyclewayLayer.svelte';
	import SharedLaneLayer from '$lib/components/map/layers/SharedLaneLayer.svelte';
	import CyclewayLegendControl from '$lib/components/map/CyclewayLegendControl.svelte';
	import {
		toggleLegendId,
		soloInclusion,
		voirieFeatureToLegendId,
		isLegendFiltered,
		DEFAULT_LEGEND_IDS,
		type LegendId,
	} from '$lib/utils/cyclewayLegend';
	import SpeedLimitsLayer from '$lib/components/map/layers/SpeedLimitsLayer.svelte';
	import { SPEED_BUCKETS, type SpeedBucket } from '$lib/utils/speedLimits';

	const SPEED_BUCKET_LAYER_IDS: Record<SpeedBucket, string> = {
		'5': 'speed-limit-5',
		'30': 'speed-limit-30',
		'50': 'speed-limit-50',
		'70': 'speed-limit-70',
		unknown: 'speed-limit-unknown',
	};

	import {
		navigationProviders,
		loadDefaultProvider,
		saveDefaultProvider,
	} from '$lib/config/navigationProviders';
	import CountersLayer from '$lib/components/map/layers/CountersLayer.svelte';
	import { createQuickFilterState } from '$lib/config/quickFilters.svelte';
	import { cyclewayFilterOptions } from '$lib/config/cyclewayFilterOptions';

	const voirieQuery = createQuery(() => ({
		queryKey: ['voirie-data'],
		queryFn: async () => {
			const response = await fetch('/api/grandlyon/voirie');
			if (!response.ok) {
				throw new Error('Failed to fetch voirie data');
			}
			return response.json();
		},
		staleTime: Infinity,
		refetchOnWindowFocus: false,
		meta: { loadingLabel: 'Aménagements cyclables (Grand Lyon)' },
	}));

	const layerToFeatureType = createLayerToFeatureTypeMap();

	const mapSearchParamsSchema = type({
		layers: type('string[]').default(() => [...DEFAULT_MAP_LAYERS]),
		commune: 'string = ""',
		zoom: 'number = 13',
		center: type('number[]').default(() => [4.835659, 45.764043]),
		selected: type('number[]').default(() => []),
		mapStyle: type.enumerated(...MAP_STYLE_IDS).default(() => loadDefaultMapStyle()),
		cyclewayReseau: type('string[]').default(() => []),
		cyclewayType: type('string[]').default(() => []),
		cyclewayTypes: type('string[]').default(() => [...DEFAULT_LEGEND_IDS]),
		cyclewayLocalisation: type('string[]').default(() => []),
		targetNetworkHorizons: type('string[]').default(() => ['2030', '2035', '2040']),
		projectVLStatuses: type('string[]').default(() => ['wip', 'planned', 'postponed']),
		safety: type('boolean').default(() => false),
		labelsOff: type('string[]').default(() => [...DEFAULT_LABELS_OFF]),
	});

	const params = useSearchParams(mapSearchParamsSchema, {
		pushHistory: false,
	});

	const layersParam = stableDerived(() => params.layers ?? []);
	const cyclewayTypesParam = stableDerived(() => params.cyclewayTypes ?? []);
	const cyclewayReseauParam = stableDerived(() => params.cyclewayReseau ?? []);
	const cyclewayTypeParam = stableDerived(() => params.cyclewayType ?? []);
	const cyclewayLocalisationParam = stableDerived(() => params.cyclewayLocalisation ?? []);
	const targetNetworkHorizonsParam = stableDerived(() => params.targetNetworkHorizons ?? []);
	const projectVLStatusesParam = stableDerived(() => params.projectVLStatuses ?? []);
	const labelsOffParam = stableDerived(() => params.labelsOff ?? []);

	const projectVLSubLayers = [
		{
			id: 'wip',
			label: 'En travaux',
			statuses: ['wip', 'tested'],
			customStyle: {
				color: '#152B68',
				dashArray: [3, 1],
			},
		},
		{
			id: 'planned',
			label: 'Prévu pour 2026',
			statuses: ['planned', 'variante'],
			customStyle: {
				color: '#8B7FA0',
				dashArray: [2, 2],
			},
		},
	] as const;

	let visibleOptionalCategories = $state(loadVisibleOptionalCategories());
	let showConfigDialog = $state(false);
	let defaultNavProvider = $state(loadDefaultProvider());
	let defaultMapStyle = $state<MapStyle>(loadDefaultMapStyle());

	const mapStyleOptions: { id: MapStyle; label: string }[] = [
		{ id: 'cyclopolis', label: 'Par défaut' },
		{ id: 'neutrino', label: 'Neutre' },
		{ id: 'positron', label: 'Monochrome' },
		{ id: 'osm-bright', label: 'OSM Bright' },
		{ id: 'hybrid', label: 'Satellite hybride' },
		{ id: 'satellite', label: 'Satellite' },
		{ id: 'cyclosm', label: 'CyclOSM' },
	];

	function toggleOptionalCategory(category: string) {
		if (visibleOptionalCategories.has(category)) {
			visibleOptionalCategories.delete(category);
		} else {
			visibleOptionalCategories.add(category);
		}
		visibleOptionalCategories = new Set(visibleOptionalCategories);
		saveVisibleOptionalCategories(visibleOptionalCategories);
	}

	function resetLayers() {
		params.layers = [...DEFAULT_MAP_LAYERS];
	}

	const visibleLayers = $derived(new Set(expandLayers(layersParam.current)));

	function setLayers(layers: string[]) {
		params.layers = compactLayers(layers);
	}

	const qf = createQuickFilterState(
		availableLayers,
		() => visibleLayers,
		(layers) => setLayers(layers),
	);

	const dscArrowsShown = $derived.by(() => {
		const types = cyclewayTypesParam.current;
		return visibleLayers.has('osm-cycleways') && (types.length === 0 || types.includes('dsc'));
	});

	const hasNonDefaultFilters = $derived.by(() => {
		const defaultSet = new Set(expandLayers(DEFAULT_MAP_LAYERS));
		if (visibleLayers.size !== defaultSet.size) return true;
		for (const id of visibleLayers) {
			if (!defaultSet.has(id)) return true;
		}
		return false;
	});

	let map: maplibregl.Map | undefined = $state();
	let showMobileFilters = $state(false);
	let showDesktopSidebar = $state(loadDesktopSidebarOpen());
	$effect(() => {
		saveDesktopSidebarOpen(showDesktopSidebar);
	});

	const labelVisibility = $derived<LabelVisibility>(
		LABEL_CATEGORIES.reduce((acc, cat) => {
			acc[cat] = !labelsOffParam.current.includes(cat);
			return acc;
		}, {} as LabelVisibility),
	);
	function setLabelVisibility(next: LabelVisibility) {
		params.labelsOff = LABEL_CATEGORIES.filter((cat) => !next[cat]);
	}
	let showCyclewayLegend = $state(false);
	let hoveredLegendId: LegendId | null = $state(null);
	let cursor: string | undefined = $state();
	const safetyMode = $derived(params.safety);

	function toggleLegendType(id: string) {
		params.cyclewayTypes = toggleLegendId(params.cyclewayTypes ?? [], id);
	}

	function soloLegendType(id: string) {
		params.cyclewayTypes = soloInclusion(params.cyclewayTypes ?? [], id);
	}

	function resetLegendTypes() {
		params.cyclewayTypes = [...DEFAULT_LEGEND_IDS];
	}

	const legendFiltered = $derived(isLegendFiltered(cyclewayTypesParam.current));

	const mapStyleState = createMapStyleState(params.mapStyle, (style) => {
		params.mapStyle = style;
	});

	const supportedLabelCategories = $derived<Set<LabelCategory>>(
		new Set(STYLE_LABEL_SUPPORT[mapStyleState.mapStyle] ?? LABEL_CATEGORIES),
	);

	const effectiveLabelVisibility = $derived<LabelVisibility>(
		LABEL_CATEGORIES.reduce((acc, cat) => {
			acc[cat] = labelVisibility[cat] && supportedLabelCategories.has(cat);
			return acc;
		}, {} as LabelVisibility),
	);

	const LABEL_PREFIX = 'label-';
	function labelIdToCategory(id: string): LabelCategory | null {
		if (!id.startsWith(LABEL_PREFIX)) return null;
		const cat = id.slice(LABEL_PREFIX.length);
		return (LABEL_CATEGORIES as readonly string[]).includes(cat) ? (cat as LabelCategory) : null;
	}

	let geocoderHighlight: { lng: number; lat: number } | null = $state(null);
	let geocoderHighlightFading = $state(false);
	let geocoderHighlightTimeout: ReturnType<typeof setTimeout> | null = null;
	let geocoderFadeTimeout: ReturnType<typeof setTimeout> | null = null;
	let hoverTimeout: ReturnType<typeof setTimeout> | null = null;

	let contextMenuVisible = $state(false);
	let contextMenuX = $state(0);
	let contextMenuY = $state(0);

	let contextMenuLngLat: { lng: number; lat: number } | null = $state(null);
	let contextMenuPhotoLocation: { lng: number; lat: number; hasPhoto: boolean } | null =
		$state(null);
	let hoveredPhotoLocation: { lng: number; lat: number; hasPhoto: boolean } | null = $state(null);
	let hoverPopupFeatures: { features: any[]; lngLat: { lng: number; lat: number } } | null =
		$state(null);
	let hoveredCyclewayId = $state<string | number | null>(null);
	let hoveredOsmCyclewayId = $state<string | number | null>(null);
	let menuOpen = $state(false);
	let innerWidth = $state(0);
	let bearing = $state(0);
	let pitch = $state(0);

	let auto3DLayers = $state(loadAuto3DLayers());
	watchPitchForAuto3D({
		pitch: () => pitch,
		enabled: () => auto3DLayers,
		hasLayer: (id) => visibleLayers.has(id),
		addLayers: (ids) => setLayers([...visibleLayers, ...ids]),
		removeLayers: (ids) => setLayers([...visibleLayers].filter((id) => !ids.includes(id))),
	});

	let touchTimeout: ReturnType<typeof setTimeout> | null = null;
	let touchStartPoint: { x: number; y: number } | null = null;

	let collapsedCategories = $state(
		new Set<string>(
			availableLayers
				.map((layer) => layer.category)
				.filter((category, index, self) => self.indexOf(category) === index),
		),
	);

	let zoom = $state(params.zoom);
	let center = $state<{ lng: number; lat: number }>({
		lng: params.center[0],
		lat: params.center[1],
	});

	let lastMapMoveTime = 0;

	$effect(() => {
		const pZoom = params.zoom;
		const [pLng, pLat] = params.center;

		untrack(() => {
			if (Date.now() - lastMapMoveTime < 500) return;

			if (Math.abs(pZoom - zoom) > 0.001) {
				zoom = pZoom;
			}
			if (Math.abs(pLng - center.lng) > 0.0001 || Math.abs(pLat - center.lat) > 0.0001) {
				center = { lng: pLng, lat: pLat };
			}
		});
	});

	$effect(() => {
		const pMapStyle = params.mapStyle;
		untrack(() => {
			if (pMapStyle !== mapStyleState.mapStyle) {
				mapStyleState.mapStyle = pMapStyle;
			}
		});
	});

	const layersByCategory = $derived.by(() => {
		const grouped = new Map<string, Array<(typeof availableLayers)[number]>>();
		availableLayers.forEach((layer) => {
			const labelCat = labelIdToCategory(layer.id);
			if (labelCat && !supportedLabelCategories.has(labelCat)) {
				return;
			}
			const category = layer.category;
			if (!grouped.has(category)) {
				grouped.set(category, []);
			}
			grouped.get(category)!.push(layer);
		});
		return grouped;
	});

	const optionalCategoriesSet = new Set<string>(optionalCategories);

	const layerIdToCategory = new Map<string, string>(availableLayers.map((l) => [l.id, l.category]));

	const categoriesNeededByUrl = $derived.by(() => {
		const needed = new Set<string>();
		for (const id of visibleLayers) {
			const category = layerIdToCategory.get(id);
			if (category && optionalCategoriesSet.has(category)) {
				needed.add(category);
			}
		}
		return needed;
	});

	$effect(() => {
		showDesktopSidebar;
		if (!map) {
			return;
		}

		const m = map;
		const id = requestAnimationFrame(() => m.resize());
		return () => cancelAnimationFrame(id);
	});

	$effect(() => {
		let changed = false;
		for (const category of categoriesNeededByUrl) {
			if (!visibleOptionalCategories.has(category)) {
				visibleOptionalCategories.add(category);
				changed = true;
			}
		}
		if (changed) {
			visibleOptionalCategories = new Set(visibleOptionalCategories);
			saveVisibleOptionalCategories(visibleOptionalCategories);
		}
	});

	const filteredLayersByCategory = $derived.by(() => {
		const filtered = new Map<string, Array<(typeof availableLayers)[number]>>();
		for (const [category, layers] of layersByCategory) {
			if (
				!optionalCategoriesSet.has(category) ||
				visibleOptionalCategories.has(category) ||
				categoriesNeededByUrl.has(category)
			) {
				filtered.set(category, layers);
			}
		}
		return filtered;
	});

	function toggleLayer(layerId: string) {
		const labelCat = labelIdToCategory(layerId);
		if (labelCat) {
			setLabelVisibility({ ...labelVisibility, [labelCat]: !labelVisibility[labelCat] });
			return;
		}
		const currentLayers = new Set(visibleLayers);
		if (currentLayers.has(layerId)) {
			currentLayers.delete(layerId);
		} else {
			currentLayers.add(layerId);
		}
		setLayers(Array.from(currentLayers));
	}

	const enabledSpeedBuckets = $derived<SpeedBucket[]>(
		SPEED_BUCKETS.filter((b) => visibleLayers.has(SPEED_BUCKET_LAYER_IDS[b])),
	);
	const speedLimitsLayerActive = $derived(enabledSpeedBuckets.length > 0);

	function isLayerVisible(layerId: string): boolean {
		if (layerId === 'speed-limits') return speedLimitsLayerActive;
		const labelCat = labelIdToCategory(layerId);
		if (labelCat) return labelVisibility[labelCat];
		return visibleLayers.has(layerId);
	}

	const queryClient = useQueryClient();
	const totalFetching = useIsFetching();

	const loadingLayers = $derived.by(() => {
		void totalFetching.current;
		return queryClient
			.getQueryCache()
			.getAll()
			.filter((q) => q.state.fetchStatus === 'fetching')
			.map((q) => {
				const label = (q.meta as { loadingLabel?: string } | undefined)?.loadingLabel;
				return label ? { id: JSON.stringify(q.queryKey), label } : null;
			})
			.filter((x): x is { id: string; label: string } => x !== null);
	});

	function toggleCategory(category: string) {
		const categoryLayers = layersByCategory.get(category);
		if (!categoryLayers) return;

		const labelCats = categoryLayers
			.map((layer) => labelIdToCategory(layer.id))
			.filter((c): c is LabelCategory => c !== null);

		if (labelCats.length === categoryLayers.length && labelCats.length > 0) {
			const allOn = labelCats.every((c) => labelVisibility[c]);
			const next = { ...labelVisibility };
			for (const c of labelCats) next[c] = !allOn;
			setLabelVisibility(next);
			return;
		}

		const layerIds = categoryLayers.map((layer) => layer.id);
		const allVisible = layerIds.every((id) => visibleLayers.has(id));

		const currentLayers = new Set(visibleLayers);
		if (allVisible) {
			layerIds.forEach((id) => currentLayers.delete(id));
		} else {
			layerIds.forEach((id) => currentLayers.add(id));
		}
		setLayers(Array.from(currentLayers));
	}

	function isCategoryVisible(category: string): boolean {
		const categoryLayers = layersByCategory.get(category);
		if (!categoryLayers) return false;
		return categoryLayers.some((layer) => isLayerVisible(layer.id));
	}

	function isCategoryCollapsed(category: string): boolean {
		return collapsedCategories.has(category);
	}

	function toggleCategoryCollapse(category: string) {
		if (collapsedCategories.has(category)) {
			collapsedCategories.delete(category);
		} else {
			collapsedCategories.add(category);
		}
		collapsedCategories = new Set(collapsedCategories);
	}

	function toggleCyclewayReseau(value: string) {
		const current = [...(params.cyclewayReseau || [])];
		const index = current.indexOf(value);
		if (index >= 0) {
			current.splice(index, 1);
		} else {
			current.push(value);
		}
		params.cyclewayReseau = current;
	}

	function toggleCyclewayType(value: string) {
		const current = [...(params.cyclewayType || [])];
		const index = current.indexOf(value);
		if (index >= 0) {
			current.splice(index, 1);
		} else {
			current.push(value);
		}
		params.cyclewayType = current;
	}

	function toggleCyclewayLocalisation(value: string) {
		const current = [...(params.cyclewayLocalisation || [])];
		const index = current.indexOf(value);
		if (index >= 0) {
			current.splice(index, 1);
		} else {
			current.push(value);
		}
		params.cyclewayLocalisation = current;
	}

	function toggleTargetNetworkHorizon(value: string) {
		const current = [...(params.targetNetworkHorizons || [])];
		const index = current.indexOf(value);
		if (index >= 0) {
			current.splice(index, 1);
		} else {
			current.push(value);
		}
		params.targetNetworkHorizons = current;
	}

	function toggleProjectVLStatus(value: string) {
		const current = [...(params.projectVLStatuses || [])];
		const index = current.indexOf(value);
		if (index >= 0) {
			current.splice(index, 1);
		} else {
			current.push(value);
		}
		params.projectVLStatuses = current;
	}

	function isCyclewayReseauSelected(value: string): boolean {
		return cyclewayReseauParam.current.includes(value);
	}

	function isCyclewayTypeSelected(value: string): boolean {
		return cyclewayTypeParam.current.includes(value);
	}

	function isCyclewayLocalisationSelected(value: string): boolean {
		return cyclewayLocalisationParam.current.includes(value);
	}

	const filteredVoirieData = $derived.by(() => {
		const voirieData = voirieQuery.data;
		if (!voirieData) {
			return undefined;
		}

		const reseauFilters = cyclewayReseauParam.current;
		const typeFilters = cyclewayTypeParam.current;
		const localisationFilters = cyclewayLocalisationParam.current;
		const legendFilters = cyclewayTypesParam.current;

		if (
			reseauFilters.length === 0 &&
			typeFilters.length === 0 &&
			localisationFilters.length === 0 &&
			legendFilters.length === 0
		) {
			return voirieData;
		}

		const allowedLegend = new Set(legendFilters);

		const filteredFeatures = voirieData.features.filter((feature: any) => {
			const props = feature.properties;

			if (reseauFilters.length > 0 && !reseauFilters.includes(props.reseau)) {
				return false;
			}

			if (typeFilters.length > 0 && !typeFilters.includes(props.typeamenagement)) {
				return false;
			}

			if (localisationFilters.length > 0 && !localisationFilters.includes(props.localisation)) {
				return false;
			}

			if (legendFilters.length > 0) {
				const legendId = voirieFeatureToLegendId(props);
				if (!legendId || !allowedLegend.has(legendId)) return false;
			}

			return true;
		});

		return {
			...voirieData,
			features: filteredFeatures,
		};
	});

	let selectedFeatures: any[] = $state([]);
	let selectedLngLat: { lng: number; lat: number } | null = $state(null);
	let showPanoramax = $state(false);

	const selectedCyclewayIds = $derived(
		selectedFeatures
			.filter((f: any) => f.layer?.id === 'cycleways-layer-hitarea')
			.map((f: any) => f.id)
			.filter((id: any): id is string | number => id != null),
	);
	const selectedOsmCyclewayIds = $derived(
		selectedFeatures
			.filter((f: any) => f.layer?.id === 'osm-cycleways-layer-hitarea')
			.map((f: any) => f.id)
			.filter((id: any): id is string | number => id != null),
	);

	const highlightedSharedLaneIds = $derived.by(() =>
		[...selectedFeatures, ...(hoverPopupFeatures?.features ?? [])]
			.filter((f: any) => f.layer?.id === SHARED_LANE_LAYER_ID)
			.map((f: any) => f.properties.id as string),
	);

	const highlightedItineraireSlugs = $derived.by(() => {
		const slugs = new Set<string>();
		for (const f of selectedFeatures) {
			if (f.type === 'itineraire' && typeof f.properties?.slug === 'string') {
				slugs.add(f.properties.slug);
			}
		}
		for (const f of hoverPopupFeatures?.features ?? []) {
			if (f.type === 'itineraire' && typeof f.properties?.slug === 'string') {
				slugs.add(f.properties.slug);
			}
		}
		return [...slugs];
	});

	function selectFeaturesAt(point: { x: number; y: number }, lngLat: { lng: number; lat: number }) {
		if (!map) return;

		const interactableLayers = getInteractableLayerIds(isLayerVisible).filter((id) =>
			map!.getLayer(id),
		);

		if (interactableLayers.length === 0) {
			selectedFeatures = [];
			selectedLngLat = null;
			hoveredPhotoLocation = null;
			return;
		}

		const features = preferDrawnCycleways(
			map.queryRenderedFeatures(point, { layers: interactableLayers }),
		);

		if (features.length > 0) {
			const filtered = features
				.filter(
					(feature, index, self) =>
						index ===
						self.findIndex(
							(t) =>
								t.properties?.id === feature.properties?.id &&
								t.geometry.type === feature.geometry.type,
						),
				)
				.map((f) => {
					const baseLayerId = f.layer.id.replace('-hitarea', '');
					const allConfigs = getAllLayerConfigs();
					const config = allConfigs.find((c) => c.interactableLayerIds.includes(f.layer.id));
					const featureType =
						config?.featureType ||
						layerToFeatureType.get(f.layer.id) ||
						layerToFeatureType.get(baseLayerId) ||
						'default';
					return { ...f, type: featureType, config };
				})
				.filter((f) => {
					if (f.config?.minZoomPopup && zoom < f.config.minZoomPopup) {
						return false;
					}
					return true;
				});

			if (filtered.length > 0) {
				selectedFeatures = filtered;
				selectedLngLat = lngLat;
			} else {
				selectedFeatures = [];
				selectedLngLat = null;
				hoveredPhotoLocation = null;
				params.selected = [];
			}
		} else {
			selectedFeatures = [];
			selectedLngLat = null;
			hoveredPhotoLocation = null;
			params.selected = [];
		}
	}

	// Hover queries are skipped while the map moves and run at most once per frame.
	let pendingMouseMove: any = null;
	let mouseMoveRaf: number | null = null;

	function cancelPendingMouseMove() {
		if (mouseMoveRaf !== null) {
			cancelAnimationFrame(mouseMoveRaf);
			mouseMoveRaf = null;
		}
		pendingMouseMove = null;
	}

	function handleMapMouseMove(e: any) {
		if (!map || map.isMoving()) {
			return;
		}

		pendingMouseMove = e;
		if (mouseMoveRaf !== null) {
			return;
		}

		mouseMoveRaf = requestAnimationFrame(() => {
			mouseMoveRaf = null;
			const pending = pendingMouseMove;
			pendingMouseMove = null;
			if (pending) {
				processMouseMove(pending);
			}
		});
	}

	function processMouseMove(e: any) {
		if (!map || map.isMoving()) {
			return;
		}

		// Clear any pending timeout when moving mouse
		if (hoverTimeout) {
			clearTimeout(hoverTimeout);
			hoverTimeout = null;
		}

		const interactableLayers = getInteractableLayerIds(isLayerVisible).filter((id) =>
			map!.getLayer(id),
		);
		if (interactableLayers.length === 0) {
			hoverPopupFeatures = null;
			cursor = undefined;
			return;
		}

		const features = preferDrawnCycleways(
			map.queryRenderedFeatures(e.point, { layers: interactableLayers }),
		);

		const cyclewayHover = features.find((f: any) => f.layer.id === 'cycleways-layer-hitarea');
		const osmCyclewayHover = features.find(
			(f: any) => f.layer.id === 'osm-cycleways-layer-hitarea',
		);

		const nextCyclewayId = (cyclewayHover?.id as string | number | undefined) ?? null;
		const nextOsmCyclewayId = (osmCyclewayHover?.id as string | number | undefined) ?? null;

		if (nextCyclewayId !== hoveredCyclewayId) {
			hoveredCyclewayId = nextCyclewayId;
		}

		if (nextOsmCyclewayId !== hoveredOsmCyclewayId) {
			hoveredOsmCyclewayId = nextOsmCyclewayId;
		}

		if (features.length > 0) {
			const uniqueFeatures = features
				.filter(
					(feature, index, self) =>
						index ===
						self.findIndex(
							(t) =>
								t.properties?.id === feature.properties?.id &&
								t.geometry.type === feature.geometry.type &&
								t.layer.id === feature.layer.id,
						),
				)
				.map((f) => {
					const baseLayerId = f.layer.id.replace('-hitarea', '');
					const allConfigs = getAllLayerConfigs();
					const config = allConfigs.find((c) => c.interactableLayerIds.includes(f.layer.id));
					const featureType =
						config?.featureType ||
						layerToFeatureType.get(f.layer.id) ||
						layerToFeatureType.get(baseLayerId) ||
						'default';

					return { ...f, type: featureType, config };
				})
				.filter((f) => {
					if (f.config?.minZoomPopup && zoom < f.config.minZoomPopup) {
						return false;
					}
					return true;
				});

			if (uniqueFeatures.length > 0) {
				cursor = 'pointer';
				if (hoverPopupFeatures) {
					hoverPopupFeatures = {
						features: uniqueFeatures,
						lngLat: e.lngLat,
					};
				} else {
					const targetLngLat = e.lngLat;
					hoverTimeout = setTimeout(() => {
						hoverPopupFeatures = {
							features: uniqueFeatures,
							lngLat: targetLngLat,
						};
					}, 200);
				}
			} else {
				hoverPopupFeatures = null;
				cursor = undefined;
			}
		} else {
			hoverPopupFeatures = null;
			cursor = undefined;
		}
	}

	function handleMapMouseLeave() {
		if (hoverTimeout) {
			clearTimeout(hoverTimeout);
			hoverTimeout = null;
		}
		cancelPendingMouseMove();
		hoverPopupFeatures = null;
		hoveredCyclewayId = null;
		hoveredOsmCyclewayId = null;
		cursor = undefined;
	}

	function handleMapMoveStart() {
		if (hoverTimeout) {
			clearTimeout(hoverTimeout);
			hoverTimeout = null;
		}
		cancelPendingMouseMove();
		hoverPopupFeatures = null;
		hoveredCyclewayId = null;
		hoveredOsmCyclewayId = null;
		cursor = undefined;
	}

	function handleMapClick(e: any) {
		params.selected = [e.lngLat.lng, e.lngLat.lat];
		selectFeaturesAt(e.point, e.lngLat);
	}

	function handleMouseEnter() {
		cursor = 'pointer';
	}

	function handleMouseLeave() {
		cursor = undefined;
	}

	function handleGeocoderSelect(coordinates: [number, number], _name: string) {
		if (!map) return;
		map.flyTo({
			center: coordinates,
			zoom: 16,
			duration: 1500,
		});

		if (geocoderHighlightTimeout) {
			clearTimeout(geocoderHighlightTimeout);
		}
		if (geocoderFadeTimeout) {
			clearTimeout(geocoderFadeTimeout);
		}

		geocoderHighlightFading = false;
		geocoderHighlight = { lng: coordinates[0], lat: coordinates[1] };

		geocoderHighlightTimeout = setTimeout(() => {
			geocoderHighlightFading = true;
		}, 3000);

		geocoderFadeTimeout = setTimeout(() => {
			geocoderHighlight = null;
			geocoderHighlightFading = false;
		}, 4000);
	}

	function handleMapContextMenu(event: any) {
		event.preventDefault();
		const e = event.originalEvent as MouseEvent;
		contextMenuVisible = true;
		contextMenuX = e.clientX;
		contextMenuY = e.clientY;
		contextMenuLngLat = {
			lng: event.lngLat.lng,
			lat: event.lngLat.lat,
		};
		contextMenuPhotoLocation = null;
	}

	function closeContextMenu() {
		contextMenuVisible = false;
		contextMenuLngLat = null;
		contextMenuPhotoLocation = null;
	}

	function handleTouchStart(e: any) {
		if (e.points.length !== 1) return;
		const point = e.point;
		const lngLat = e.lngLat;

		touchStartPoint = point;
		touchTimeout = setTimeout(() => {
			contextMenuVisible = true;
			contextMenuX = e.originalEvent.touches[0].clientX;
			contextMenuY = e.originalEvent.touches[0].clientY;
			contextMenuLngLat = lngLat;
		}, 500);
	}

	function handleTouchMove(e: any) {
		if (!touchStartPoint) return;
		const point = e.point;
		const dist = Math.sqrt(
			Math.pow(point.x - touchStartPoint.x, 2) + Math.pow(point.y - touchStartPoint.y, 2),
		);
		if (dist > 10) {
			if (touchTimeout) clearTimeout(touchTimeout);
			touchTimeout = null;
			touchStartPoint = null;
		}
	}

	function handleTouchEnd() {
		if (touchTimeout) {
			clearTimeout(touchTimeout);
			touchTimeout = null;
		}
		touchStartPoint = null;
	}

	const LYON_BOUNDS: [number, number, number, number] = [4.6, 45.5, 5.1, 46.0];
	const MAP_BOUNDS: [[number, number], [number, number]] = [
		[4.2, 45.4],
		[5.5, 46.1],
	];

	let wakeLock: WakeLockSentinel | null = null;

	async function requestWakeLock() {
		try {
			if ('wakeLock' in navigator) {
				wakeLock = await navigator.wakeLock.request('screen');
				wakeLock.addEventListener('release', () => {
					wakeLock = null;
				});
			}
		} catch {}
	}

	function releaseWakeLock() {
		wakeLock?.release();
		wakeLock = null;
	}

	onMount(() => {
		document.body.style.overflow = 'hidden';
		document.documentElement.style.overflow = 'hidden';
		document.documentElement.classList.remove('settings-loading');

		if (window.matchMedia('(min-width: 1024px)').matches) {
			showCyclewayLegend = true;
		}

		const geoBtn = document.querySelector('.maplibregl-ctrl-geolocate');
		if (geoBtn) {
			const observer = new MutationObserver(() => {
				const isActive = geoBtn.classList.contains('maplibregl-ctrl-geolocate-active');
				if (isActive) {
					requestWakeLock();
				} else {
					releaseWakeLock();
				}
			});
			observer.observe(geoBtn, { attributes: true, attributeFilter: ['class'] });
		}

		return () => {
			document.body.style.overflow = '';
			document.documentElement.style.overflow = '';
			releaseWakeLock();
		};
	});
</script>

<svelte:window bind:innerWidth />

<div
	class="relative flex h-[calc(100dvh-2.75rem)] w-full flex-row overflow-hidden md:h-[calc(100dvh-4rem)]"
>
	<div class="relative h-full flex-1">
		<CommandPalette bind:open={menuOpen} showTrigger={false} />

		<div
			class="absolute top-3 left-1/2 z-20 flex w-full max-w-xs -translate-x-1/2 flex-col gap-2 px-4 sm:max-w-sm md:max-w-md"
		>
			<div class="rounded-lg shadow-md">
				<Geocoder onSelect={handleGeocoderSelect} bbox={LYON_BOUNDS} />
			</div>
			<div class="flex flex-wrap items-center justify-center gap-1" data-settings-dependent>
				{#each qf.activeFilters as qfItem}
					<button
						onclick={() => qf.toggle(qfItem)}
						class="rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap shadow-sm transition-all active:scale-95"
						style="
							background-color: {qf.isActive(qfItem) ? qfItem.color : 'white'};
							color: {qf.isActive(qfItem) ? 'white' : qfItem.color};
							border: 1.5px solid {qfItem.color};
						"
					>
						{qfItem.label}
					</button>
				{/each}
				<button
					onclick={() => {
						if (innerWidth >= 768) {
							showDesktopSidebar = !showDesktopSidebar;
						} else {
							showMobileFilters = true;
						}
					}}
					class="relative rounded-full bg-white p-1.5 shadow-sm transition-all hover:bg-gray-50 active:scale-95"
					style="border: 1.5px solid #9ca3af;"
					title="Plus de filtres"
				>
					<Ellipsis size={14} class="text-gray-500" />
					{#if hasNonDefaultFilters}
						<span
							class="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-blue-500 ring-2 ring-white"
						></span>
					{/if}
				</button>
			</div>
		</div>

		<div
			class="pointer-events-none absolute bottom-14 left-1/2 z-10 w-full max-w-xs -translate-x-1/2 px-4 sm:max-w-sm md:bottom-3 md:max-w-md"
		>
			<MapLoadingIndicator layers={loadingLayers} />
		</div>

		{#if selectedFeatures.length > 0}
			<div class="absolute top-4 left-4 z-20 hidden md:block">
				<FeatureInfo
					features={selectedFeatures}
					coordinates={selectedLngLat}
					{defaultNavProvider}
					onOpenPanoramax={() => (showPanoramax = true)}
					onOpenSettings={() => (showConfigDialog = true)}
					onClose={() => {
						selectedFeatures = [];
						hoveredPhotoLocation = null;
					}}
					onPhotoHover={(loc) => (hoveredPhotoLocation = loc)}
				/>
			</div>
		{/if}

		<MapLibre
			class="h-full w-full"
			style={mapStyleState.getMapStyleUrl()}
			bind:map
			bind:zoom
			bind:center
			bind:bearing
			bind:pitch
			maxBounds={MAP_BOUNDS}
			{cursor}
			attributionControl={false}
			minZoom={8}
			maxZoom={18}
			onload={async () => {
				if (map) {
					registerArrowIconsHandler(map);
					if (params.selected && params.selected.length === 2) {
						setTimeout(() => {
							if (!map) return;
							const [lng, lat] = params.selected;
							const point = map.project([lng, lat]);
							selectFeaturesAt(point, { lng, lat });
						}, 100);
					}
				}
			}}
			oncontextmenu={handleMapContextMenu}
			onclick={handleMapClick}
			onmousemove={handleMapMouseMove}
			onmouseleave={handleMapMouseLeave}
			ontouchstart={handleTouchStart}
			ontouchmove={handleTouchMove}
			ontouchend={handleTouchEnd}
			onmovestart={handleMapMoveStart}
			onzoomstart={handleMapMoveStart}
			onmoveend={() => {
				lastMapMoveTime = Date.now();
				params.update({ zoom, center: [center.lng, center.lat] });
			}}
		>
			<AttributionControl compact={true} position="bottom-left" />

			{#if innerWidth >= 768}
				<NavigationControl
					position="top-right"
					showCompass={true}
					showZoom={false}
					visualizePitch={true}
				/>
				<GeolocateControl position="top-right" />
				{#if isLayerVisible('osm-cycleways')}
					<CustomControl position="top-right">
						<button
							onclick={() => (params.safety = !params.safety)}
							class="rounded-lg pl-1! shadow-md focus:ring-2 focus:ring-blue-500 focus:outline-none {safetyMode
								? 'bg-blue-600! text-white! hover:bg-blue-700!'
								: 'bg-white! text-gray-700! hover:bg-gray-50!'}"
							aria-pressed={safetyMode}
							aria-label={safetyMode ? 'Désactiver le mode sécurité' : 'Activer le mode sécurité'}
							title={safetyMode
								? 'Mode sécurité activé (bleu = sûr, rouge = non sûr)'
								: 'Colorer par sécurité (sûr / non sûr)'}
						>
							<ShieldCheck size={20} />
						</button>
					</CustomControl>
					<CustomControl position="top-right">
						<button
							onclick={() => (showCyclewayLegend = !showCyclewayLegend)}
							class="relative rounded-lg pl-1! shadow-md focus:ring-2 focus:ring-blue-500 focus:outline-none {showCyclewayLegend
								? 'bg-brand-navy! text-white! hover:bg-brand-navy/90!'
								: 'bg-white! text-gray-700! hover:bg-gray-50!'}"
							aria-pressed={showCyclewayLegend}
							aria-label={showCyclewayLegend ? 'Masquer la légende' : 'Afficher la légende'}
							title={showCyclewayLegend
								? 'Masquer la légende'
								: legendFiltered
									? 'Afficher la légende (filtre actif)'
									: 'Afficher la légende'}
						>
							<Info size={20} />
							{#if legendFiltered}
								<span
									class="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white"
									aria-hidden="true"
								></span>
							{/if}
						</button>
					</CustomControl>
				{/if}
				<CustomControl position="top-right">
					<button
						onclick={() => (showDesktopSidebar = !showDesktopSidebar)}
						class="rounded-lg bg-white pl-1! text-gray-700 shadow-md hover:bg-gray-50 focus:ring-2 focus:ring-blue-500 focus:outline-none"
						aria-label={showDesktopSidebar ? 'Masquer les calques' : 'Afficher les calques'}
						title={showDesktopSidebar ? 'Masquer les calques' : 'Afficher les calques'}
					>
						{#if showDesktopSidebar}
							<PanelRightClose size={20} />
						{:else}
							<PanelRightOpen size={20} />
						{/if}
					</button>
				</CustomControl>
				<MapStyleToggle
					currentStyle={mapStyleState.mapStyle}
					onSelect={mapStyleState.setMapStyle}
					position="top-right"
					variant="thumbnail"
				/>
			{:else}
				<CustomControl position="bottom-left">
					<button
						type="button"
						onclick={() => (menuOpen = true)}
						class="m-1! rounded-lg bg-white p-1! text-gray-700 hover:bg-gray-50 focus:ring-2 focus:ring-blue-500 focus:outline-none"
						aria-label="Ouvrir le menu"
						title="Ouvrir le menu"
					>
						<Menu size={20} />
					</button>
				</CustomControl>
				<MapStyleToggle
					currentStyle={mapStyleState.mapStyle}
					onSelect={mapStyleState.setMapStyle}
					position="bottom-left"
					buttonClass="p-1! m-1! shadow-none"
				/>
				{#if isLayerVisible('osm-cycleways')}
					<CustomControl position="bottom-left">
						<button
							onclick={() => (params.safety = !params.safety)}
							class="m-1! rounded-lg p-1! focus:ring-2 focus:ring-blue-500 focus:outline-none {safetyMode
								? 'bg-blue-600! text-white! hover:bg-blue-700!'
								: 'bg-white! text-gray-700! hover:bg-gray-50!'}"
							aria-pressed={safetyMode}
							aria-label={safetyMode ? 'Désactiver le mode sécurité' : 'Activer le mode sécurité'}
							title={safetyMode
								? 'Mode sécurité activé (bleu = sûr, rouge = non sûr)'
								: 'Colorer par sécurité (sûr / non sûr)'}
						>
							<ShieldCheck size={20} />
						</button>
					</CustomControl>
					<CustomControl position="bottom-left">
						<button
							onclick={() => (showCyclewayLegend = !showCyclewayLegend)}
							class="relative m-1! rounded-lg p-1! focus:ring-2 focus:ring-blue-500 focus:outline-none {showCyclewayLegend
								? 'bg-brand-navy! text-white! hover:bg-brand-navy/90!'
								: 'bg-white! text-gray-700! hover:bg-gray-50!'}"
							aria-pressed={showCyclewayLegend}
							aria-label={showCyclewayLegend ? 'Masquer la légende' : 'Afficher la légende'}
							title={showCyclewayLegend
								? 'Masquer la légende'
								: legendFiltered
									? 'Afficher la légende (filtre actif)'
									: 'Afficher la légende'}
						>
							<Info size={20} />
							{#if legendFiltered}
								<span
									class="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white"
									aria-hidden="true"
								></span>
							{/if}
						</button>
					</CustomControl>
				{/if}
				<NavigationControl
					position="bottom-right"
					showCompass={true}
					showZoom={false}
					visualizePitch={true}
				/>
				<GeolocateControl
					position="bottom-right"
					trackUserLocation={true}
					showAccuracyCircle={true}
					positionOptions={{ enableHighAccuracy: true }}
				/>
			{/if}

			{#if geocoderHighlight}
				<GeocoderMarker lnglat={geocoderHighlight} fading={geocoderHighlightFading} />
			{/if}

			{#if contextMenuPhotoLocation}
				<PanoramaxMarker
					lnglat={contextMenuPhotoLocation}
					hasPhoto={contextMenuPhotoLocation.hasPhoto}
				/>
			{/if}

			{#if hoverPopupFeatures && hoverPopupFeatures.features.length > 0}
				<Popup lnglat={hoverPopupFeatures.lngLat} closeButton={false} closeOnClick={false}>
					<div class="flex max-h-64 animate-[fade-in_0.2s_ease-out] flex-col gap-2 overflow-y-auto">
						{#each hoverPopupFeatures.features as feature, i}
							{#if i > 0}
								<hr class="border-gray-200" />
							{/if}
							<div class="flex flex-col gap-1">
								{#if feature.config?.formatPopup}
									{@html feature.config.formatPopup(feature.properties, { isLayerVisible })}
								{:else}
									<span class="text-sm font-bold">
										{feature.properties.name ||
											feature.properties.nom ||
											feature.properties.label ||
											'Inconnu'}
									</span>
								{/if}
							</div>
						{/each}
					</div>
				</Popup>
			{/if}

			{#if hoveredPhotoLocation}
				<PanoramaxMarker lnglat={hoveredPhotoLocation} hasPhoto={hoveredPhotoLocation.hasPhoto} />
			{/if}

			<CommunesLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} />

			<SharedLaneLayer {isLayerVisible} highlightedIds={highlightedSharedLaneIds} />

			<CyclewayLayer
				{isLayerVisible}
				voirieData={filteredVoirieData}
				hoveredFeatureId={hoveredCyclewayId}
				selectedFeatureIds={selectedCyclewayIds}
			/>

			<TargetNetworkLayer
				{isLayerVisible}
				targetNetworkHorizons={targetNetworkHorizonsParam.current}
			/>

			<VectorTileSource
				id="osm-vector"
				url="https://tiles.openfreemap.org/planet"
				attribution={ATTRIBUTION_OSM_OMT}
			/>

			<OverpassOnewayArrowsLayer {map} hideOnDsc={dscArrowsShown} />

			<SpeedLimitsLayer {isLayerVisible} enabledBuckets={enabledSpeedBuckets} />

			<VoiesLyonnaisesLayer
				{isLayerVisible}
				{map}
				projectVLStatuses={projectVLStatusesParam.current}
				{projectVLSubLayers}
			/>

			<OverpassVLLayer {isLayerVisible} {map} />

			<OsmCyclewayLayer
				{isLayerVisible}
				{map}
				{safetyMode}
				activeLegendIds={cyclewayTypesParam.current}
				{hoveredLegendId}
				hoveredFeatureId={hoveredOsmCyclewayId}
				selectedFeatureIds={selectedOsmCyclewayIds}
				declutterOverview
			/>

			<ItinerairesLayer
				{isLayerVisible}
				highlightedSlugs={highlightedItineraireSlugs}
				beforeId="cw-hover"
			/>

			{#if isLayerVisible('osm-cycleways') && showCyclewayLegend}
				<CyclewayLegendControl
					activeIds={cyclewayTypesParam.current}
					onToggle={toggleLegendType}
					onSolo={soloLegendType}
					onHover={(id) => (hoveredLegendId = id)}
					onReset={resetLegendTypes}
					position="bottom-right"
					initiallyOpen={true}
				/>
			{/if}

			<BusLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} {map} />

			<MetroLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} {map} />

			<TramLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} {map} />

			<NavigoneLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} />

			<VoiesLyonnaisesShields {isLayerVisible} {map} />

			<OverpassVLShields {isLayerVisible} {map} />

			<ItinerairesLabels {isLayerVisible} />

			<ParkingLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} />

			<CountersLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} />

			<PumpLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} />

			<WaterFountainLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} />

			<ToiletLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} {map} />

			<SchoolLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} {map} />

			<AdditionalPOILayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} {map} />

			<AteliersLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} {map} />

			<VelovLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} {map} />

			<AccidentsVeloLayer {isLayerVisible} {handleMouseEnter} {handleMouseLeave} {map} />

			<Buildings3DLayer {isLayerVisible} />

			<TreesLayer {isLayerVisible} {map} />

			<MapLabels show={effectiveLabelVisibility} offsetDscStreets={dscArrowsShown} />
		</MapLibre>
	</div>

	{#if showDesktopSidebar}
		<div class="hidden h-full w-80 border-l bg-white shadow-xl md:flex md:flex-col">
			<div class="flex items-center justify-between border-b p-3">
				<h2 class="flex items-center gap-2 text-lg font-bold">
					<Layers size={20} />
					Calques
				</h2>
				<div class="flex items-center gap-1">
					<button
						onclick={resetLayers}
						class="rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
						title="Réinitialiser les calques"
					>
						<RotateCcw size={18} />
					</button>
					<button
						onclick={() => (showConfigDialog = true)}
						class="rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
						title="Configurer les couches"
					>
						<Settings size={18} />
					</button>
				</div>
			</div>
			<div class="flex-1 overflow-y-auto p-3">
				<FilterPanel
					layersByCategory={filteredLayersByCategory}
					{isCategoryVisible}
					{isCategoryCollapsed}
					{toggleCategory}
					{toggleCategoryCollapse}
					{toggleLayer}
					{isLayerVisible}
					compact
				>
					{#snippet layerSubFilters(layerId: string)}
						{#if layerId === 'cycleways'}
							<CyclewayFilters
								filterOptions={cyclewayFilterOptions}
								toggleReseau={toggleCyclewayReseau}
								toggleType={toggleCyclewayType}
								toggleLocalisation={toggleCyclewayLocalisation}
								isReseauSelected={isCyclewayReseauSelected}
								isTypeSelected={isCyclewayTypeSelected}
								isLocalisationSelected={isCyclewayLocalisationSelected}
							/>
						{:else if layerId === 'target-network'}
							<TargetNetworkFilters
								targetNetworkHorizons={targetNetworkHorizonsParam.current}
								toggleHorizon={toggleTargetNetworkHorizon}
							/>
						{:else if layerId === 'project-vl'}
							<ProjectVLFilters
								subLayers={projectVLSubLayers}
								selectedStatuses={projectVLStatusesParam.current}
								toggleStatus={toggleProjectVLStatus}
							/>
						{/if}
					{/snippet}
				</FilterPanel>
			</div>
		</div>
	{/if}

	<div class="md:hidden">
		<MobileDrawer bind:open={showMobileFilters} snapPoints={[0.4, 0.9]} initialSnapPoint={0}>
			<div class="px-2 py-2">
				<div class="mb-2 flex items-center justify-between">
					<h2 class="text-base font-bold">Calques</h2>
					<div class="flex items-center gap-1">
						<button
							onclick={resetLayers}
							class="rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
							title="Réinitialiser les calques"
						>
							<RotateCcw size={18} />
						</button>
						<button
							onclick={() => (showConfigDialog = true)}
							class="rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
							title="Configurer les couches"
						>
							<Settings size={18} />
						</button>
					</div>
				</div>
				<FilterPanel
					layersByCategory={filteredLayersByCategory}
					{isCategoryVisible}
					{isCategoryCollapsed}
					{isLayerVisible}
					{toggleCategory}
					{toggleCategoryCollapse}
					{toggleLayer}
					compact
				>
					{#snippet layerSubFilters(layerId: string)}
						{#if layerId === 'cycleways'}
							<CyclewayFilters
								filterOptions={cyclewayFilterOptions}
								toggleReseau={toggleCyclewayReseau}
								toggleType={toggleCyclewayType}
								toggleLocalisation={toggleCyclewayLocalisation}
								isReseauSelected={isCyclewayReseauSelected}
								isTypeSelected={isCyclewayTypeSelected}
								isLocalisationSelected={isCyclewayLocalisationSelected}
							/>
						{:else if layerId === 'target-network'}
							<TargetNetworkFilters
								targetNetworkHorizons={targetNetworkHorizonsParam.current}
								toggleHorizon={toggleTargetNetworkHorizon}
							/>
						{:else if layerId === 'project-vl'}
							<ProjectVLFilters
								subLayers={projectVLSubLayers}
								selectedStatuses={projectVLStatusesParam.current}
								toggleStatus={toggleProjectVLStatus}
							/>
						{/if}
					{/snippet}
				</FilterPanel>
				<div class="mt-4 border-t pt-3">
					<a
						href="/a-propos"
						class="text-sm text-gray-500 transition-colors hover:text-brand-navy hover:underline"
					>
						À propos
					</a>
				</div>
			</div>
		</MobileDrawer>

		<!-- Mobile Feature Info Drawer -->
		{#if selectedFeatures.length > 0}
			<MobileDrawer
				open={true}
				snapPoints={[0.4, 0.8]}
				initialSnapPoint={0}
				backdrop={false}
				onClose={() => (selectedFeatures = [])}
			>
				<div class="p-0">
					<FeatureInfo
						features={selectedFeatures}
						coordinates={selectedLngLat}
						onOpenPanoramax={() => (showPanoramax = true)}
						onClose={() => {
							selectedFeatures = [];
							hoveredPhotoLocation = null;
						}}
						onPhotoHover={(loc) => (hoveredPhotoLocation = loc)}
					/>
				</div>
			</MobileDrawer>
		{/if}
	</div>

	<MapContextMenu
		visible={contextMenuVisible}
		x={contextMenuX}
		y={contextMenuY}
		lngLat={contextMenuLngLat}
		{defaultNavProvider}
		onClose={closeContextMenu}
		onPhotoFound={(loc) => (contextMenuPhotoLocation = loc)}
	/>
</div>

{#if showPanoramax && selectedLngLat}
	<PanoramaxViewer
		coordinates={[selectedLngLat.lng, selectedLngLat.lat]}
		onClose={() => (showPanoramax = false)}
	/>
{/if}

<Dialog.Root bind:open={showConfigDialog}>
	<Dialog.Content class="flex max-h-[85dvh] flex-col gap-4 overflow-hidden">
		<Dialog.Header>
			<Dialog.Title>Configuration</Dialog.Title>
			<Dialog.Description>
				Personnalisez l'affichage de la carte. Les paramètres sont enregistrés sur cet appareil
				uniquement.
			</Dialog.Description>
		</Dialog.Header>

		<div class="-mr-2 flex flex-1 flex-col gap-5 overflow-y-auto py-2 pr-2">
			<div>
				<div class="mb-2 flex items-center justify-between">
					<h3 class="text-sm font-semibold text-gray-900">Raccourcis rapides</h3>
					<button
						onclick={() => qf.resetToDefaults()}
						class="text-[11px] text-gray-400 transition-colors hover:text-gray-600 hover:underline"
					>
						Réinitialiser
					</button>
				</div>
				<p class="mb-3 text-xs text-gray-500">
					Choisissez les filtres affichés sous la barre de recherche.
				</p>
				<div class="flex flex-wrap gap-2">
					{#each qf.presets as preset}
						<button
							onclick={() => qf.toggleVisibility(preset.id)}
							class="rounded-full px-2.5 py-1 text-xs font-semibold transition-all active:scale-95"
							style="
								background-color: {qf.activeIds.includes(preset.id) ? preset.color : 'white'};
								color: {qf.activeIds.includes(preset.id) ? 'white' : preset.color};
								border: 1.5px solid {preset.color};
							"
						>
							{preset.label}
						</button>
					{/each}
					{#each qf.activeIds.filter((id) => id.startsWith('qf-layer-')) as customId}
						{@const customQf = qf.allQuickFilterMap.get(customId)}
						{#if customQf}
							<button
								onclick={() => qf.remove(customId)}
								class="group flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-all active:scale-95"
								style="
									background-color: {customQf.color};
									color: white;
									border: 1.5px solid {customQf.color};
								"
								title="Retirer"
							>
								{customQf.label}
								<X size={12} class="opacity-60 group-hover:opacity-100" />
							</button>
						{/if}
					{/each}
				</div>
				{#if qf.availableExtras.length > 0}
					<div class="mt-3">
						<Select.Root
							type="single"
							onValueChange={(value) => {
								if (value) qf.addCustom(value);
							}}
						>
							<Select.Trigger size="sm" class="text-xs text-gray-500">
								<Plus size={14} />
								<span>Ajouter un raccourci...</span>
							</Select.Trigger>
							<Select.Content>
								{#each qf.availableExtras as extra}
									<Select.Item value={extra.id} label={extra.label}>
										<span class="flex items-center gap-2">
											<span
												class="inline-block h-2.5 w-2.5 rounded-full"
												style="background-color: {extra.color}"
											></span>
											{extra.label}
										</span>
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				{/if}
			</div>

			<hr class="border-gray-100" />

			<div>
				<h3 class="mb-2 text-sm font-semibold text-gray-900">Style de carte par défaut</h3>
				<p class="mb-3 text-xs text-gray-500">
					Style utilisé au premier chargement (modifiable ensuite via le bouton de style).
				</p>
				<Select.Root
					type="single"
					value={defaultMapStyle}
					onValueChange={(value) => {
						if (value) {
							const style = value as MapStyle;
							defaultMapStyle = style;
							saveDefaultMapStyle(style);
							mapStyleState.setMapStyle(style);
						}
					}}
				>
					<Select.Trigger size="sm" class="w-full text-sm">
						{mapStyleOptions.find((s) => s.id === defaultMapStyle)?.label ?? 'Par défaut'}
					</Select.Trigger>
					<Select.Content>
						{#each mapStyleOptions as style}
							<Select.Item value={style.id} label={style.label} />
						{/each}
					</Select.Content>
				</Select.Root>
			</div>

			<hr class="border-gray-100" />

			<div>
				<h3 class="mb-2 text-sm font-semibold text-gray-900">Navigation</h3>
				<p class="mb-3 text-xs text-gray-500">Application par défaut pour ouvrir un lieu.</p>
				<Select.Root
					type="single"
					value={defaultNavProvider}
					onValueChange={(value) => {
						if (value) {
							defaultNavProvider = value;
							saveDefaultProvider(value);
						}
					}}
				>
					<Select.Trigger size="sm" class="w-full text-sm">
						{navigationProviders.find((p) => p.id === defaultNavProvider)?.label ?? 'OpenStreetMap'}
					</Select.Trigger>
					<Select.Content>
						{#each navigationProviders as provider}
							<Select.Item value={provider.id} label={provider.label} />
						{/each}
					</Select.Content>
				</Select.Root>
			</div>

			<hr class="border-gray-100" />

			<div>
				<h3 class="mb-2 text-sm font-semibold text-gray-900">3D</h3>
				<div class="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50">
					<Checkbox
						id="config-auto-3d"
						checked={auto3DLayers}
						onCheckedChange={() => {
							auto3DLayers = !auto3DLayers;
							saveAuto3DLayers(auto3DLayers);
						}}
						class="border-gray-300 data-[state=checked]:border-brand-navy data-[state=checked]:bg-brand-navy"
					/>
					<Label for="config-auto-3d" class="cursor-pointer text-sm font-medium text-gray-700">
						Afficher les bâtiments et arbres en 3D quand la carte est inclinée
					</Label>
				</div>
			</div>

			<hr class="border-gray-100" />

			<div>
				<h3 class="mb-2 text-sm font-semibold text-gray-900">Stations Vélo’v</h3>
				<div class="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50">
					<Checkbox
						id="config-velov-palette"
						checked={velovPalettePreference.id === 'daltonien'}
						onCheckedChange={(checked) => {
							velovPalettePreference.id = checked ? 'daltonien' : 'classique';
						}}
						class="border-gray-300 data-[state=checked]:border-brand-navy data-[state=checked]:bg-brand-navy"
					/>
					<Label
						for="config-velov-palette"
						class="cursor-pointer text-sm font-medium text-gray-700"
					>
						Couleurs adaptées aux daltoniens : vélos électriques en bleu, mécaniques en orange
					</Label>
				</div>
			</div>

			<hr class="border-gray-100" />

			<div>
				<h3 class="mb-2 text-sm font-semibold text-gray-900">Couches supplémentaires</h3>
				<p class="mb-3 text-xs text-gray-500">
					Affichez des catégories avancées dans le panneau des calques.
				</p>
				<div class="flex flex-col gap-2">
					{#each optionalCategories as category}
						<div class="flex items-center gap-3 rounded-lg p-2 transition-colors hover:bg-gray-50">
							<Checkbox
								id={`config-${category}`}
								checked={visibleOptionalCategories.has(category)}
								onCheckedChange={() => toggleOptionalCategory(category)}
								class="border-gray-300 data-[state=checked]:border-brand-navy data-[state=checked]:bg-brand-navy"
							/>
							<Label
								for={`config-${category}`}
								class="cursor-pointer text-sm font-medium text-gray-700"
							>
								{category}
							</Label>
						</div>
					{/each}
				</div>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>
