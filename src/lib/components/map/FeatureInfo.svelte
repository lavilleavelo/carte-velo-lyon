<script lang="ts">
	import VelovDetails from './details/VelovDetails.svelte';
	import ParkingDetails from './details/ParkingDetails.svelte';
	import VoieLyonnaiseDetails from './details/VoieLyonnaiseDetails.svelte';
	import CyclewayDetails from './details/CyclewayDetails.svelte';
	import OsmCyclewayDetails from './details/OsmCyclewayDetails.svelte';
	import NavigoneDetails from './details/NavigoneDetails.svelte';
	import SpeedLimitDetails from './details/SpeedLimitDetails.svelte';
	import PumpDetails from './details/PumpDetails.svelte';
	import WaterFountainDetails from './details/WaterFountainDetails.svelte';
	import ToiletDetails from './details/ToiletDetails.svelte';
	import AtelierDetails from './details/AtelierDetails.svelte';
	import CounterDetails from './details/CounterDetails.svelte';
	import AccidentDetails from './details/AccidentDetails.svelte';
	import ItineraireDetails from './details/ItineraireDetails.svelte';
	import DefaultDetails from './details/DefaultDetails.svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Maximize2 from '@lucide/svelte/icons/maximize-2';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import Camera from '@lucide/svelte/icons/camera';
	import NavigationButtons from './NavigationButtons.svelte';
	import { searchPanoramaxPhoto } from '$lib/utils/panoramax';
	import { velovStationUrl } from '$lib/utils/velovUtils';
	import { createQuery } from '@tanstack/svelte-query';

	let {
		features = [],
		coordinates,
		onClose,
		onOpenPanoramax,
		onPhotoHover,
		onOpenSettings,
		defaultNavProvider,
	} = $props();

	let currentIndex = $state(0);
	let selectedFeature = $derived(features[currentIndex]);
	const tall = $derived(selectedFeature?.type === 'velov');
	const photoHeight = $derived.by(() => {
		if (tall) {
			return 'h-28';
		}

		return selectedFeature?.type === 'accident' ? 'h-24 md:h-40' : 'h-40';
	});
	const navPrimaryOverride = $derived.by(() => {
		if (selectedFeature?.type === 'counter' && selectedFeature.properties?.cyclopolisUrl) {
			return {
				label: 'Cyclopolis',
				shortLabel: 'Cyclopolis',
				url: selectedFeature.properties.cyclopolisUrl as string,
			};
		}
		if (selectedFeature?.type === 'velov' && selectedFeature.properties?.idstation) {
			return {
				label: "Vélo'v",
				shortLabel: "Vélo'v",
				url: velovStationUrl(selectedFeature.properties.idstation as number | string),
			};
		}
		return undefined;
	});

	function getComponent(type: string) {
		if (type === 'velov') return VelovDetails;
		if (type === 'parking') return ParkingDetails;
		if (type === 'cycleway') return CyclewayDetails;
		if (type === 'osm-cycleway') return OsmCyclewayDetails;
		if (type === 'speed-limit') return SpeedLimitDetails;
		if (type === 'counter') return CounterDetails;
		if (type === 'pump') return PumpDetails;
		if (type === 'navigone') return NavigoneDetails;
		if (type === 'water-fountain') return WaterFountainDetails;
		if (type === 'toilet') return ToiletDetails;
		if (type === 'atelier') return AtelierDetails;
		if (type === 'accident') return AccidentDetails;
		if (type === 'itineraire') return ItineraireDetails;
		if (type && type.startsWith('vl-')) return VoieLyonnaiseDetails;
		return DefaultDetails;
	}

	function nextFeature() {
		currentIndex = (currentIndex + 1) % features.length;
	}

	function prevFeature() {
		currentIndex = (currentIndex - 1 + features.length) % features.length;
	}

	const panoramaxQuery = createQuery(() => ({
		queryKey: ['panoramax-preview', coordinates],
		queryFn: async () => {
			if (!coordinates) return null;
			try {
				return await searchPanoramaxPhoto([coordinates.lng, coordinates.lat]);
			} catch (e) {
				return null;
			}
		},
		enabled: !!coordinates,
		retry: false,
	}));

	$effect(() => {
		if (!onPhotoHover) return;
		if (panoramaxQuery.isLoading) {
			onPhotoHover(null);
			return;
		}

		const coords = panoramaxQuery.data?.coordinates;
		if (coords) {
			onPhotoHover({ lng: coords[0], lat: coords[1], hasPhoto: true });
		} else if (coordinates) {
			onPhotoHover({ lng: coordinates.lng, lat: coordinates.lat, hasPhoto: false });
		} else {
			onPhotoHover(null);
		}
	});

	$effect(() => {
		return () => {
			if (onPhotoHover) onPhotoHover(null);
		};
	});
</script>

<div
	class="flex w-full flex-col overflow-hidden bg-white/95 backdrop-blur-sm md:w-80 md:rounded-xl md:border md:border-gray-100 md:shadow-xl {tall
		? 'feature-info-tall'
		: ''}"
>
	{#if panoramaxQuery.isLoading}
		<div
			class="flex {photoHeight} w-full shrink-0 items-center justify-center bg-gray-100 text-gray-500"
		>
			<Loader2 class="h-6 w-6 animate-spin" />
		</div>
	{:else if panoramaxQuery.data}
		<button
			onclick={onOpenPanoramax}
			class="group relative {photoHeight} w-full shrink-0 overflow-hidden bg-gray-100"
		>
			<img
				src={panoramaxQuery.data.thumbPicture}
				alt="Aperçu Panoramax"
				class="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
			/>
			<div class="absolute inset-0 bg-linear-to-t from-black/50 to-transparent opacity-60"></div>
			<div class="absolute bottom-2 left-3 flex items-center gap-1.5 text-white/90">
				<span class="text-xs font-bold tracking-wider uppercase">Panoramax</span>
				<Maximize2 size={12} />
			</div>
		</button>
	{:else}
		<div
			class="flex {photoHeight} w-full shrink-0 flex-col items-center justify-center bg-gray-100 text-sm text-gray-500"
		>
			<Camera class="mb-2 h-6 w-6" />
			<span>Aucune photo</span>
		</div>
	{/if}

	<div class="absolute top-0 left-0 z-10 flex w-full items-center justify-between p-2">
		{#if features.length > 1}
			<div class="flex items-center gap-1 rounded-full bg-white/80 p-1 shadow-sm backdrop-blur-md">
				<button
					onclick={prevFeature}
					class="rounded-full p-1 text-gray-700 hover:bg-black/5"
					aria-label="Précédent"
				>
					<ChevronLeft size={16} />
				</button>
				<span class="min-w-[30px] text-center text-xs font-bold text-gray-700">
					{currentIndex + 1} / {features.length}
				</span>
				<button
					onclick={nextFeature}
					class="rounded-full p-1 text-gray-700 hover:bg-black/5"
					aria-label="Suivant"
				>
					<ChevronRight size={16} />
				</button>
			</div>
		{:else}
			<div></div>
		{/if}

		<button
			onclick={onClose}
			class="rounded-full bg-white/80 p-2 text-gray-500 shadow-sm backdrop-blur-md transition-colors hover:bg-white hover:text-gray-900"
			aria-label="Fermer"
		>
			<svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
				<path
					stroke-linecap="round"
					stroke-linejoin="round"
					stroke-width="2"
					d="M6 18L18 6M6 6l12 12"
				/>
			</svg>
		</button>
	</div>

	<div
		class="flex max-h-[50vh] flex-col overflow-y-auto {tall
			? 'md:max-h-[max(350px,calc(100svh-17.5rem))]'
			: 'md:max-h-[350px]'}"
	>
		<div class="p-4">
			{#if selectedFeature}
				{@const Component = getComponent(selectedFeature.type)}
				<Component properties={selectedFeature.properties} />
			{/if}
		</div>
	</div>

	{#if coordinates}
		<div class="border-t border-gray-100 px-4 py-2">
			<NavigationButtons
				lat={coordinates.lat}
				lng={coordinates.lng}
				defaultProviderId={defaultNavProvider}
				primaryOverride={navPrimaryOverride}
				{onOpenSettings}
			/>
		</div>
	{/if}
</div>

<style>
	@media (min-width: 768px) {
		:global(*:has(> * > .feature-info-tall) > .maplibregl-map .maplibregl-ctrl-bottom-left) {
			left: 21.5rem;
		}
	}
</style>
