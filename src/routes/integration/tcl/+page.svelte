<script lang="ts">
	import TclLiveMap, {
		type MapShape,
		type MapVehicle,
	} from '$lib/components/tcl/TclLiveMap.svelte';
	import TclLineBadge from '$lib/components/tcl/TclLineBadge.svelte';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { DELAY_BINS } from '$lib/components/tcl/delays';
	import { readTraces, type RoutePath, type TraceResponse } from '$lib/components/tcl/routePath';
	import { SvelteMap } from 'svelte/reactivity';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type LineShape = { routes: MapShape['routes']; stops: MapShape['stops'] };

	const FALLBACK_COLOR = '#6b7280';
	const UNKNOWN = '#d1d5db';
	const AGING_S = 90;
	const GONE_S = 150;
	const LIVE_GLIDE_MS = 5_000;
	const FALLBACK_POLL_MS = 15_000;
	const MAX_SHAPE_LINES = 6;
	const TRACE_CHUNK = 200;
	const BOAT_LINES = ['7601', 'NAVI1'];

	let live = $state(data.live);
	let now = $state(Date.now());
	let clockOffset = $state(0);
	let selectedId = $state<string | null>(null);
	let paths = $state.raw(new Map<string, RoutePath[]>());
	const requestedTraces = new Set<string>();
	const lineShapes = new SvelteMap<string, LineShape | 'loading' | 'missing'>();

	const lineFilter = $derived(data.lines ? new Set(data.lines) : null);
	const coarseNow = $derived(Math.floor(now / 5_000) * 5_000);

	function label(line: string): string {
		return BOAT_LINES.includes(line) ? 'Navigône' : line;
	}

	function delayColor(delay: number | null): string {
		if (delay === null) {
			return UNKNOWN;
		}
		return DELAY_BINS.find((bin) => delay < bin.max)?.color ?? UNKNOWN;
	}

	function delayLabel(delay: number | null): string {
		if (delay === null) {
			return 'retard inconnu';
		}
		if (Math.abs(delay) < 60) {
			return 'à l’heure';
		}
		const minutes = Math.round(Math.abs(delay) / 60);
		return delay > 0 ? `${minutes} min de retard` : `${minutes} min d’avance`;
	}

	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 1_000);
		return () => clearInterval(timer);
	});

	$effect(() => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let stopped = false;
		let errors = 0;
		const plan = (delay: number) => {
			clearTimeout(timer);
			timer = setTimeout(refresh, delay);
		};
		const refresh = async () => {
			if (document.visibilityState !== 'visible') {
				plan(FALLBACK_POLL_MS);
				return;
			}
			const since = live.receivedAt ? `?apres=${encodeURIComponent(live.receivedAt)}` : '';
			const response = await fetch(`/api/tcl/vehicules${since}`).catch(() => null);
			if (stopped) {
				return;
			}
			if (!response?.ok) {
				errors += 1;
				plan(Math.min(60_000, FALLBACK_POLL_MS * 1.5 ** (errors - 1)));
				return;
			}
			errors = 0;
			const serverTime = Date.parse(response.headers.get('Date') ?? '');
			if (!Number.isNaN(serverTime)) {
				clockOffset = serverTime - Date.now();
			}
			if (response.status === 200) {
				live = await response.json();
			}
			const hint = Number(response.headers.get('X-Refresh-In'));
			const wait = hint > 0 ? Math.min(30, Math.max(3, hint)) * 1_000 : FALLBACK_POLL_MS;
			plan(wait + Math.random() * 1_000);
		};
		plan(FALLBACK_POLL_MS / 3);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	const shown = $derived(
		live.vehicles
			.filter((vehicle) => !lineFilter || lineFilter.has(vehicle.line))
			.map((vehicle) => ({
				...vehicle,
				key: `${vehicle.id}|${vehicle.line}`,
				age: (coarseNow + clockOffset - Date.parse(vehicle.recordedAt)) / 1000,
			}))
			.filter((vehicle) => vehicle.age < GONE_S),
	);

	const mapVehicles = $derived(
		shown.map(
			(vehicle): MapVehicle => ({
				id: vehicle.key,
				line: vehicle.line,
				lat: vehicle.lat,
				lon: vehicle.lon,
				bearing: vehicle.bearing,
				direction: vehicle.direction,
				fixAt: Date.parse(vehicle.recordedAt),
				speed: vehicle.speed ?? null,
				boat: BOAT_LINES.includes(vehicle.line),
				color:
					data.colorMode === 'delay'
						? delayColor(vehicle.delay)
						: (data.colors[vehicle.line]?.color ?? FALLBACK_COLOR),
				lineColor: data.colors[vehicle.line]?.color ?? FALLBACK_COLOR,
				textColor:
					data.colorMode === 'delay' ? '#111827' : (data.colors[vehicle.line]?.text ?? '#ffffff'),
				aging: vehicle.age >= AGING_S,
			}),
		),
	);

	const selected = $derived(shown.find((vehicle) => vehicle.key === selectedId) ?? null);

	$effect(() => {
		const wanted = [...new Set(shown.map((vehicle) => vehicle.line))].filter(
			(line) => !requestedTraces.has(line),
		);
		for (let start = 0; start < wanted.length; start += TRACE_CHUNK) {
			const chunk = wanted.slice(start, start + TRACE_CHUNK);
			for (const line of chunk) {
				requestedTraces.add(line);
			}
			fetch(`/api/tcl/traces?lignes=${chunk.map(encodeURIComponent).join(',')}`)
				.then(async (response) => {
					if (!response.ok) {
						throw new Error(String(response.status));
					}
					const found = readTraces((await response.json()) as TraceResponse);
					const next = new Map(paths);
					for (const [key, list] of found) {
						next.set(key, [...(next.get(key) ?? []), ...list]);
					}
					paths = next;
				})
				.catch(() => {
					for (const line of chunk) {
						requestedTraces.delete(line);
					}
				});
		}
	});

	const shapeLines = $derived(data.lines && data.lines.length <= MAX_SHAPE_LINES ? data.lines : []);

	$effect(() => {
		for (const line of shapeLines) {
			if (lineShapes.has(line)) {
				continue;
			}
			lineShapes.set(line, 'loading');
			fetch(`/api/tcl/lignes/${encodeURIComponent(line)}`)
				.then(async (response) => {
					lineShapes.set(line, response.ok ? ((await response.json()) as LineShape) : 'missing');
				})
				.catch(() => lineShapes.set(line, 'missing'));
		}
	});

	const shapes = $derived(
		shapeLines.flatMap((line): MapShape[] => {
			const shape = lineShapes.get(line);
			return shape && typeof shape !== 'string'
				? [
						{
							line,
							color: data.colors[line]?.color ?? FALLBACK_COLOR,
							width: 3,
							routes: shape.routes,
							stops: shape.stops,
						},
					]
				: [];
		}),
	);

	const fullHref = $derived.by(() => {
		const params = new URLSearchParams();
		for (const line of data.lines ?? []) {
			params.append('ligne', line);
		}
		if (data.colorMode === 'delay') {
			params.set('couleur', 'retard');
		}
		if (selected) {
			params.set('vehicule', `${selected.line}.${selected.id}`);
		}
		const query = params.toString();
		return `${page.url.origin}${resolve('/suivi-retard-tcl/direct')}${query ? `?${query}` : ''}`;
	});
</script>

<div class="relative h-dvh w-full overflow-hidden bg-gray-100">
	<TclLiveMap
		vehicles={mapVehicles}
		{shapes}
		{selectedId}
		{paths}
		motion="estimate"
		{clockOffset}
		glideMs={LIVE_GLIDE_MS}
		maxGlideMeters={3_000}
		cooperativeGestures
		fitShapes={shapes.length > 0}
		class="h-full w-full"
		onSelect={(id) => (selectedId = id)}
	/>

	<div
		class="pointer-events-none absolute top-2 left-2 z-10 flex max-w-[calc(100%-1rem)] flex-col items-start gap-1.5 sm:max-w-[calc(100%-16rem)]"
	>
		<div
			class="inline-flex max-w-full items-center gap-2 rounded-full bg-white/95 px-3 py-1.5 text-xs font-medium text-gray-800 shadow"
		>
			<span class="size-2 shrink-0 rounded-full bg-emerald-500"></span>
			<span class="truncate">
				{shown.length} véhicule{shown.length > 1 ? 's' : ''} TCL en direct
			</span>
			{#if data.lines && data.lines.length <= 6}
				<span class="flex shrink-0 gap-1">
					{#each data.lines as line (line)}
						<TclLineBadge
							{line}
							label={label(line)}
							color={data.colors[line]?.color ?? FALLBACK_COLOR}
							text={data.colors[line]?.text ?? '#ffffff'}
							class="px-1 py-0 text-[11px]"
						/>
					{/each}
				</span>
			{/if}
		</div>
		{#if data.colorMode === 'delay'}
			<div
				class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-white/95 px-2.5 py-1.5 text-[11px] text-gray-700 shadow"
			>
				{#each DELAY_BINS as bin (bin.max)}
					<span class="inline-flex items-center gap-1">
						<span class="size-2.5 rounded-full" style:background={bin.color}></span>
						{bin.label}
					</span>
				{/each}
			</div>
		{/if}
		{#if selected}
			<div
				class="pointer-events-auto w-64 max-w-full rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-lg"
			>
				<div class="flex items-start justify-between gap-2">
					<div class="flex min-w-0 items-center gap-2">
						<TclLineBadge
							line={selected.line}
							label={label(selected.line)}
							color={data.colors[selected.line]?.color ?? FALLBACK_COLOR}
							text={data.colors[selected.line]?.text ?? '#ffffff'}
							class="px-2 py-0.5 text-sm"
						/>
						<span class="truncate font-medium text-gray-900">
							{selected.destinationName ? `→ ${selected.destinationName}` : ''}
						</span>
					</div>
					<button
						type="button"
						class="-mt-1 -mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-lg text-gray-500 hover:bg-gray-100"
						aria-label="Fermer"
						onclick={() => (selectedId = null)}>×</button
					>
				</div>
				<p class="mt-1.5 text-xs text-gray-700">
					{delayLabel(selected.delay)}{selected.nextStopName
						? ` · prochain arrêt ${selected.nextStopName}`
						: ''}
				</p>
			</div>
		{/if}
	</div>

	<a
		href={fullHref}
		target="_blank"
		rel="noopener"
		class="absolute z-10 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-brand-navy shadow hover:bg-white max-sm:bottom-2 max-sm:left-1/2 max-sm:-translate-x-1/2 sm:top-2 sm:right-2"
	>
		Carte complète · La Ville à Vélo
		<ExternalLink class="size-3.5" />
	</a>
</div>
