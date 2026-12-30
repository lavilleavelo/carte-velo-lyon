<script lang="ts">
	import { CustomControl } from 'svelte-maplibre-gl';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Info from '@lucide/svelte/icons/info';
	import Focus from '@lucide/svelte/icons/focus';
	import {
		DEFAULT_LEGEND_IDS,
		LIVING_STREET_LABEL,
		type LegendId,
	} from '$lib/utils/cyclewayLegend';
	import {
		CHAUCIDOU_COLOR,
		GREENWAY_COLOR,
		LIVING_STREET_COLOR,
		LIVING_STREET_OPACITY,
		LIVING_STREET_WIDTH,
	} from './layers/cyclewayStyles';

	type Render =
		| 'solid'
		| 'solid-thin'
		| 'double'
		| 'dashed'
		| 'dashed-long'
		| 'dashed-thin'
		| 'dotted'
		| 'dotted-bold'
		| 'velorue'
		| 'arrow';

	const items: { id: LegendId; label: string; render: Render; color?: string }[] = [
		{ id: 'piste-bidir', label: 'Piste cyclable (bidir.)', render: 'solid' },
		{ id: 'piste-unidir', label: 'Piste cyclable (unidir.)', render: 'solid-thin' },
		{ id: 'voie-verte', label: 'Voie verte', render: 'solid', color: GREENWAY_COLOR },
		{
			id: 'voie-verte-non-revetue',
			label: 'Voie verte non revêtue',
			render: 'dashed',
			color: GREENWAY_COLOR,
		},
		{
			id: 'zone-pietonne',
			label: 'Zone piétonne, allée de parc',
			render: 'dotted',
			color: GREENWAY_COLOR,
		},
		{
			id: 'zone-rencontre',
			label: LIVING_STREET_LABEL,
			render: 'solid',
			color: LIVING_STREET_COLOR,
		},
		{ id: 'bande', label: 'Bande cyclable', render: 'dashed' },
		{ id: 'chaucidou', label: 'Chaucidou (CVCB)', render: 'dashed-thin', color: CHAUCIDOU_COLOR },
		{ id: 'bus-velo', label: 'Voie bus-vélo', render: 'dotted' },
		{ id: 'velorue', label: 'Vélorue', render: 'velorue' },
		{ id: 'dsc', label: 'Double sens cyclable', render: 'arrow' },
		{ id: 'trottoir', label: 'Voie piétonne (vélos autorisés)', render: 'dashed-thin' },
	];

	type SafetyKey = 'safe' | 'unsafe' | 'pedestrian';

	let {
		activeIds,
		onToggle,
		onSolo,
		onHover,
		lengthByLegendId,
		hasLivingStreets = true,
		safetyMode = false,
		safetyLengths,
		activeSafety,
		onToggleSafety,
		onSoloSafety,
		onHoverSafety,
		onReset,
		position = 'bottom-right',
		initiallyOpen = true,
		grandLyon = false,
	}: {
		activeIds?: string[];
		onToggle?: (id: string) => void;
		onSolo?: (id: string) => void;
		onHover?: (id: LegendId | null) => void;
		hasLivingStreets?: boolean;
		lengthByLegendId?: Partial<Record<LegendId, number>>;
		safetyMode?: boolean;
		safetyLengths?: { safe: number; unsafe: number; pedestrian: number };
		activeSafety?: SafetyKey[];
		onToggleSafety?: (key: SafetyKey) => void;
		onSoloSafety?: (key: SafetyKey) => void;
		onHoverSafety?: (key: SafetyKey | null) => void;
		onReset?: () => void;
		position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
		initiallyOpen?: boolean;
		grandLyon?: boolean;
	} = $props();

	const color = $derived(grandLyon ? '#166534' : '#0369a1');
	const styledItems = $derived(
		grandLyon
			? items.map((item) => ({
					...item,
					color: undefined,
					render: item.id === 'voie-verte' ? ('dotted-bold' as const) : item.render,
				}))
			: items,
	);

	let open = $state(initiallyOpen);

	const isInteractive = $derived(!!onToggle);
	const allActive = $derived(!activeIds || activeIds.length === 0);

	function isActive(id: string): boolean {
		if (allActive) return true;
		return (activeIds ?? []).includes(id);
	}

	const kmFormatter = new Intl.NumberFormat('fr-FR', {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	});

	function formatKm(id: LegendId): string | null {
		if (!lengthByLegendId) return null;
		const meters = lengthByLegendId[id];
		if (!meters) return null;
		return `${kmFormatter.format(meters / 1000)}\u00a0km`;
	}

	function hasKm(id: LegendId): boolean {
		return !!(lengthByLegendId && (lengthByLegendId[id] ?? 0) > 0);
	}

	const visibleItems = $derived.by(() => {
		return styledItems.filter((item) =>
			item.id === 'zone-rencontre'
				? !grandLyon && hasLivingStreets
				: !lengthByLegendId || hasKm(item.id),
		);
	});

	const totalKm = $derived.by(() => {
		if (safetyMode && safetyLengths) {
			const total = safetyLengths.safe + safetyLengths.unsafe + safetyLengths.pedestrian;
			if (!total) return null;
			return `${kmFormatter.format(total / 1000)}\u00a0km`;
		}
		if (!lengthByLegendId) return null;
		let total = 0;
		for (const item of visibleItems) {
			if (!isActive(item.id)) continue;
			total += lengthByLegendId[item.id] ?? 0;
		}
		if (!total) return null;
		return `${kmFormatter.format(total / 1000)}\u00a0km`;
	});

	const safetyRows = $derived.by(() => {
		if (!safetyMode || !safetyLengths) return null;
		return [
			{
				key: 'safe' as const,
				label: 'S\u00e9curis\u00e9',
				color: '#2563eb',
				meters: safetyLengths.safe,
			},
			{
				key: 'pedestrian' as const,
				label: 'Partag\u00e9 pi\u00e9tons',
				color: '#ea580c',
				meters: safetyLengths.pedestrian,
			},
			{
				key: 'unsafe' as const,
				label: 'Non s\u00e9curis\u00e9',
				color: '#dc2626',
				meters: safetyLengths.unsafe,
			},
		];
	});

	function isSafetyActive(key: SafetyKey): boolean {
		if (!activeSafety || activeSafety.length === 0) {
			return true;
		}

		return activeSafety.includes(key);
	}

	const hiddenLabels = $derived([
		...(safetyRows ?? []).filter((row) => !isSafetyActive(row.key)).map((row) => row.label),
		...visibleItems
			.filter((item) => DEFAULT_LEGEND_IDS.includes(item.id) && !isActive(item.id))
			.map((item) => item.label),
	]);
</script>

{#if visibleItems.length > 0 || safetyRows}
	<CustomControl {position}>
		<div
			class="cycleway-legend-control rounded-lg bg-white/85 shadow-md backdrop-blur-sm {hiddenLabels.length
				? 'ring-2 ring-amber-400'
				: 'ring-1 ring-black/5'}"
			data-open={open}
		>
			<div class="flex flex-wrap items-center gap-2 rounded-lg p-2 text-left">
				<span class="text-xs font-semibold tracking-wide text-brand-navy uppercase">Légende</span>
				<a
					href="/legende"
					class="text-gray-400 transition-colors hover:text-brand-navy"
					aria-label="Documentation de la légende"
					title="Documentation de la légende"
				>
					<Info size={14} />
				</a>
				{#if hiddenLabels.length}
					<span
						class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-amber-900"
						title="Masqué{hiddenLabels.length > 1 ? 's' : ''} : {hiddenLabels.join(', ')}"
					>
						Filtrée · {hiddenLabels.length} masqué{hiddenLabels.length > 1 ? 's' : ''}
						{#if onReset}
							<button
								type="button"
								onclick={onReset}
								class="font-semibold underline hover:no-underline"
								title="Réafficher les types masqués">Tout afficher</button
							>
						{/if}
					</span>
				{/if}
				{#if totalKm}
					<span class="ml-auto text-xs font-semibold text-gray-700 tabular-nums">{totalKm}</span>
				{/if}
				<button type="button" onclick={() => (open = !open)} aria-expanded={open}>
					<ChevronDown
						size={16}
						class="{totalKm ? '' : 'ml-auto'} text-gray-500 transition-transform duration-200 {open
							? 'rotate-180'
							: ''}"
					/>
				</button>
			</div>

			{#if open && safetyRows}
				<ul class="flex flex-col gap-0.5 border-b border-gray-200/70 px-3 pb-2">
					{#each safetyRows as row (row.key)}
						{@const active = isSafetyActive(row.key)}
						<li class="group flex w-full items-center gap-2 rounded-md py-0.5 text-xs">
							<button
								type="button"
								onclick={() => onToggleSafety?.(row.key)}
								onpointerenter={() => active && onHoverSafety?.(row.key)}
								onpointerleave={() => onHoverSafety?.(null)}
								onfocus={() => active && onHoverSafety?.(row.key)}
								onblur={() => onHoverSafety?.(null)}
								aria-pressed={active}
								class="flex items-center gap-2 text-left whitespace-nowrap text-gray-700 transition-colors hover:text-brand-navy [&_svg]:shrink-0"
								class:opacity-40={!active}
							>
								<svg
									viewBox="0 0 48 12"
									class="h-3 w-10 shrink-0"
									role="presentation"
									aria-hidden="true"
								>
									<line
										x1="0"
										y1="6"
										x2="48"
										y2="6"
										stroke={row.color}
										stroke-width="4"
										stroke-linecap="round"
									/>
								</svg>
								<span class="leading-tight">{row.label}</span>
							</button>
							<div class="flex items-center gap-1" class:opacity-40={!active}>
								{#if row.meters > 0}
									<span class="text-gray-500 tabular-nums">
										{kmFormatter.format(row.meters / 1000)}&nbsp;km
									</span>
								{/if}
								{#if onSoloSafety}
									<button
										type="button"
										onclick={(e) => {
											e.stopPropagation();
											onSoloSafety?.(row.key);
										}}
										aria-label="N'afficher que {row.label.toLowerCase()}"
										title="N'afficher que cette catégorie"
										class="pointer-events-none rounded-sm text-gray-500 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 hover:text-brand-navy"
									>
										<Focus size={12} />
									</button>
								{/if}
							</div>
						</li>
					{/each}
				</ul>
			{/if}

			{#if open}
				<ul
					class="cycleway-legend-grid grid grid-cols-1 gap-x-4 gap-y-1 px-3 pb-2 sm:grid-flow-col sm:grid-cols-2"
					style="--legend-rows: {Math.ceil(visibleItems.length / 2)};"
				>
					{#each visibleItems as item (item.id)}
						{@const active = isActive(item.id)}
						{@const km = formatKm(item.id)}
						<li class="group flex w-full items-center gap-2 rounded-md py-0.5 text-xs">
							{#if isInteractive}
								<button
									type="button"
									onclick={() => onToggle?.(item.id)}
									onpointerenter={() => active && onHover?.(item.id)}
									onpointerleave={() => onHover?.(null)}
									onfocus={() => active && onHover?.(item.id)}
									onblur={() => onHover?.(null)}
									aria-pressed={active}
									class="flex items-center gap-2 text-left whitespace-nowrap text-gray-700 transition-colors hover:text-brand-navy [&_svg]:shrink-0"
									class:opacity-40={!active}
								>
									<svg
										viewBox="0 0 48 12"
										class="h-3 w-10 shrink-0"
										role="presentation"
										aria-hidden="true"
									>
										{#if item.render === 'solid'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width={item.id === 'zone-rencontre' ? LIVING_STREET_WIDTH : 4}
												stroke-opacity={item.id === 'zone-rencontre' ? LIVING_STREET_OPACITY : 1}
												stroke-linecap="round"
											/>
										{:else if item.render === 'solid-thin'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="2"
												stroke-linecap="round"
											/>
										{:else if item.render === 'double'}
											<line
												x1="0"
												y1="3"
												x2="48"
												y2="3"
												stroke={item.color ?? color}
												stroke-width="1.5"
											/>
											<line
												x1="0"
												y1="9"
												x2="48"
												y2="9"
												stroke={item.color ?? color}
												stroke-width="1.5"
											/>
										{:else if item.render === 'dashed'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="3"
												stroke-dasharray="5 3"
											/>
										{:else if item.render === 'dashed-long'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="3"
												stroke-dasharray="6 6"
											/>
										{:else if item.render === 'dashed-thin'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="1.5"
												stroke-dasharray="3 3"
											/>
										{:else if item.render === 'dotted'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="3"
												stroke-linecap="round"
												stroke-dasharray="0.1 5"
											/>
										{:else if item.render === 'dotted-bold'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="4"
												stroke-linecap="round"
												stroke-dasharray="0.1 6"
											/>
										{:else if item.render === 'velorue'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="4"
												stroke-dasharray="8 4"
											/>
										{:else if item.render === 'arrow'}
											<line x1="0" y1="6" x2="48" y2="6" stroke="#73b3e0" stroke-width="1.5" />
											<g transform="translate(14 0.5) scale(0.5)">
												<g
													fill="#ffffff"
													stroke="#ffffff"
													stroke-width="2.6"
													stroke-linejoin="round"
												>
													<path d="M2 6 L10 1 V4.5 H37 V7.5 H10 V11 Z" />
													<path d="M38 16 L31 11.5 V14.8 H6 V17.2 H31 V20.5 Z" />
												</g>
												<path fill="#0369a1" d="M2 6 L10 1 V4.5 H37 V7.5 H10 V11 Z" />
												<path fill="#6b7280" d="M38 16 L31 11.5 V14.8 H6 V17.2 H31 V20.5 Z" />
											</g>
										{/if}
									</svg>
									<span class="leading-tight">{item.label}</span>
								</button>
								<div class="flex items-center gap-1" class:opacity-40={!active}>
									{#if km}
										<span class="text-gray-500 tabular-nums">{km}</span>
									{/if}
									{#if onSolo}
										<button
											type="button"
											onclick={(e) => {
												e.stopPropagation();
												onSolo?.(item.id);
											}}
											aria-label="N'afficher que {item.label.toLowerCase()}"
											title="N'afficher que cette catégorie"
											class="pointer-events-none rounded-sm text-gray-500 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 hover:text-brand-navy"
										>
											<Focus size={12} />
										</button>
									{/if}
								</div>
							{:else}
								<div
									class="flex items-center gap-2 py-0.5 text-xs whitespace-nowrap text-gray-700"
									class:opacity-40={!active}
								>
									<svg
										viewBox="0 0 48 12"
										class="h-3 w-10 shrink-0"
										role="presentation"
										aria-hidden="true"
									>
										{#if item.render === 'solid'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width={item.id === 'zone-rencontre' ? LIVING_STREET_WIDTH : 4}
												stroke-opacity={item.id === 'zone-rencontre' ? LIVING_STREET_OPACITY : 1}
												stroke-linecap="round"
											/>
										{:else if item.render === 'solid-thin'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="2"
												stroke-linecap="round"
											/>
										{:else if item.render === 'double'}
											<line
												x1="0"
												y1="3"
												x2="48"
												y2="3"
												stroke={item.color ?? color}
												stroke-width="1.5"
											/>
											<line
												x1="0"
												y1="9"
												x2="48"
												y2="9"
												stroke={item.color ?? color}
												stroke-width="1.5"
											/>
										{:else if item.render === 'dashed'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="3"
												stroke-dasharray="5 3"
											/>
										{:else if item.render === 'dashed-long'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="3"
												stroke-dasharray="6 6"
											/>
										{:else if item.render === 'dashed-thin'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="1.5"
												stroke-dasharray="3 3"
											/>
										{:else if item.render === 'dotted'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="3"
												stroke-linecap="round"
												stroke-dasharray="0.1 5"
											/>
										{:else if item.render === 'dotted-bold'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="4"
												stroke-linecap="round"
												stroke-dasharray="0.1 6"
											/>
										{:else if item.render === 'velorue'}
											<line
												x1="0"
												y1="6"
												x2="48"
												y2="6"
												stroke={item.color ?? color}
												stroke-width="4"
												stroke-dasharray="8 4"
											/>
										{:else if item.render === 'arrow'}
											<line x1="0" y1="6" x2="48" y2="6" stroke="#73b3e0" stroke-width="1.5" />
											<g transform="translate(14 0.5) scale(0.5)">
												<g
													fill="#ffffff"
													stroke="#ffffff"
													stroke-width="2.6"
													stroke-linejoin="round"
												>
													<path d="M2 6 L10 1 V4.5 H37 V7.5 H10 V11 Z" />
													<path d="M38 16 L31 11.5 V14.8 H6 V17.2 H31 V20.5 Z" />
												</g>
												<path fill="#0369a1" d="M2 6 L10 1 V4.5 H37 V7.5 H10 V11 Z" />
												<path fill="#6b7280" d="M38 16 L31 11.5 V14.8 H6 V17.2 H31 V20.5 Z" />
											</g>
										{/if}
									</svg>
									<span class="leading-tight">{item.label}</span>
									{#if km}
										<span class="pl-1 text-gray-500 tabular-nums">{km}</span>
									{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</CustomControl>
{/if}
