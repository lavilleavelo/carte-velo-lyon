<script lang="ts">
	import PublicSpaceSymbol from './PublicSpaceSymbol.svelte';
	import {
		PUBLIC_SPACE_COLORS,
		PUBLIC_SPACE_SHORT_LABELS,
		ZONE30_BIKE_SHARE,
		publicSpaceShares,
		type PublicSpaceDenominator,
		type PublicSpaceLegendKey,
		type PublicSpaceOptions,
		type PublicSpaceZone,
		publicSpaceCountedKm,
	} from '$lib/utils/publicSpace';

	let { zone, options }: { zone: PublicSpaceZone; options: PublicSpaceOptions } = $props();

	interface Part {
		id: string;
		color: PublicSpaceLegendKey;
		label: string;
		width: number;
		chaussee: boolean;
	}

	interface Band extends Part {
		start: number;
	}

	const LEGEND: PublicSpaceLegendKey[] = [
		'pieton',
		'stationnement',
		'circulee',
		'velo',
		'bus',
		'rencontre',
		'veloPartage',
		'parkingHorsVoirie',
	];

	const decimal = new Intl.NumberFormat('fr-FR', {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	});
	const integer = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
	const formatM = (m: number) => `${m > 0 && m < 0.05 ? '< 0,1' : decimal.format(m)} m`;
	const formatPct = (pct: number | null) => (pct === null ? '—' : `${integer.format(pct)} %`);

	let trackWidth = $state(0);

	const countedKm = $derived(publicSpaceCountedKm(zone));
	const length = $derived(countedKm * 1000);

	const street = $derived.by(() => {
		const a = zone.m2;
		const per = (m2: number) => (length > 0 ? m2 / length : 0);
		const shared = options.shareZone30 ? ZONE30_BIKE_SHARE * a.circuleeZone30 : 0;
		const half = (id: string, color: PublicSpaceLegendKey, label: string, m2: number) => ({
			id,
			color,
			label,
			width: per(m2) / 2,
			chaussee: true,
		});
		const side: Part[] = [
			{ ...half('trottoir', 'pieton', 'trottoir', a.trottoir + a.airePietonne), chaussee: false },
			{ ...half('pisteTrottoir', 'velo', 'piste sur trottoir', a.veloTrottoir), chaussee: false },
			{ ...half('tram', 'bus', 'tram', a.tram), chaussee: false },
			...(options.includeOffStreet
				? [half('parkingHorsVoirie', 'parkingHorsVoirie', 'parkings', a.parkingHorsVoirie)]
				: []),
			half('stationnement', 'stationnement', 'stationnement', a.stationnement),
			half('bande', 'velo', 'vélo sur chaussée', a.veloChaussee),
			half('bus', 'bus', 'couloir de bus', a.bus),
			half('rencontre', 'rencontre', 'zone de rencontre', a.rencontre),
			...(options.shareZone30
				? [half('veloPartage', 'veloPartage', 'vélo en zone 30', shared)]
				: []),
		];
		const center: Part = {
			id: 'circulee',
			color: 'circulee',
			label: 'circulation',
			width: per(a.circulee - shared),
			chaussee: true,
		};
		const parts = [
			...side.map((part) => ({ ...part, id: `${part.id}-g` })),
			center,
			...[...side].reverse().map((part) => ({ ...part, id: `${part.id}-d` })),
		];
		const bands: Band[] = [];
		let start = 0;
		for (const part of parts) {
			bands.push({ ...part, start });
			start += part.width;
		}
		const total = start;
		const first = bands.find((band) => band.chaussee && band.width > 0);
		const chausseeStart = first?.start ?? 0;
		const chausseeWidth = total - 2 * chausseeStart;
		return { side, center, bands, total, chausseeStart, chausseeWidth };
	});

	const hasData = $derived(street.total > 0);

	const carPct = $derived.by(() => {
		const shareFor = (denominator: PublicSpaceDenominator) =>
			publicSpaceShares(zone, { ...options, denominator, hidden: [] }).motorisePct;
		return { voirie: shareFor('voirie'), chaussee: shareFor('chaussee') };
	});

	const legend = $derived.by(() => {
		const widths = new Map<PublicSpaceLegendKey, number>();
		for (const band of street.bands) {
			widths.set(band.color, (widths.get(band.color) ?? 0) + band.width);
		}
		return LEGEND.map((key) => ({
			key,
			label: PUBLIC_SPACE_SHORT_LABELS[key],
			width: widths.get(key) ?? null,
		}));
	});

	const pct = (m: number) => (street.total > 0 ? (m / street.total) * 100 : 0);

	const labelFits = (band: Band) =>
		trackWidth > 0 &&
		(band.width / street.total) * trackWidth >= formatM(band.width).length * 6.4 + 6;

	const ariaLabel = $derived.by(() => {
		if (!hasData) return `Rue moyenne de ${zone.name} : aucune rue mesurée.`;
		const sides = street.side
			.filter((part) => part.width > 0)
			.map((part) => `${part.label} ${formatM(part.width)}`)
			.join(', ');
		return `Coupe de la rue moyenne de ${zone.name}, ${formatM(street.total)} entre façades, dont ${formatM(street.chausseeWidth)} de chaussée. De chaque côté, du trottoir vers le centre : ${sides}. Au centre : circulation ${formatM(street.center.width)}. Part de la voiture : ${formatPct(carPct.voirie)} entre façades, ${formatPct(carPct.chaussee)} de la chaussée.`;
	});

	const active = $derived(options.denominator);
</script>

{#snippet building()}
	<svg
		viewBox="0 0 44 72"
		preserveAspectRatio="none"
		class="block h-[72px] w-full"
		aria-hidden="true"
	>
		<rect x="0" y="5" width="44" height="67" fill="#cbd5e1" />
		<rect x="0" y="2" width="44" height="5" rx="1" fill="#94a3b8" />
		{#each [14, 27, 40] as y (y)}
			{#each [6, 19, 32] as x (x)}
				<rect {x} {y} width="6" height="8" rx="0.5" fill="#f8fafc" />
			{/each}
		{/each}
		<rect x="5" y="57" width="9" height="9" fill="#f8fafc" />
		<rect x="30" y="57" width="9" height="9" fill="#f8fafc" />
		<rect x="18" y="57" width="8" height="15" fill="#64748b" />
	</svg>
{/snippet}

<section class="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
	<div class="space-y-0.5">
		<h3 class="text-base font-semibold text-brand-navy">
			Comment une rue est-elle partagée en moyenne&nbsp;?
		</h3>
		<p class="truncate text-sm text-gray-600">
			{zone.name} · coupe à l’échelle
		</p>
	</div>

	<div
		class="mt-4 grid grid-cols-[26px_minmax(0,1fr)_26px] grid-rows-[20px_12px_40px_18px_12px_20px] gap-x-1 sm:grid-cols-[44px_minmax(0,1fr)_44px]"
		role="img"
		aria-label={ariaLabel}
	>
		<span class="col-start-1 row-span-3 row-start-1 border-b border-gray-300" aria-hidden="true">
			{@render building()}
		</span>
		<span class="col-start-3 row-span-3 row-start-1 border-b border-gray-300" aria-hidden="true">
			{@render building()}
		</span>
		<span
			class="col-start-1 row-start-4 hidden text-center text-[10px] leading-[18px] text-gray-500 sm:block"
			aria-hidden="true">bâtiment</span
		>
		<span
			class="col-start-3 row-start-4 hidden text-center text-[10px] leading-[18px] text-gray-500 sm:block"
			aria-hidden="true">bâtiment</span
		>

		{#if hasData}
			<p
				class="col-start-2 row-start-1 truncate text-center text-xs leading-5 tabular-nums {active ===
				'voirie'
					? 'text-brand-navy'
					: 'text-gray-500'}"
				aria-hidden="true"
			>
				<span class="sm:hidden"
					>{options.includeOffStreet ? 'Rue + parkings' : 'Toute la rue'}&nbsp;:</span
				>
				<span class="hidden sm:inline"
					>{options.includeOffStreet
						? 'Toute la rue, parkings hors voirie compris'
						: 'Toute la rue, d’un bâtiment à l’autre'}&nbsp;:</span
				>
				<span class="font-semibold">{formatM(street.total)}</span>
				<span class="text-gray-400">·</span>
				<span class="hidden sm:inline">la voiture en occupe</span>
				<span class="sm:hidden">voiture</span>
				<span class="font-semibold">{formatPct(carPct.voirie)}</span>
			</p>
			<span class="relative col-start-2 row-start-2" aria-hidden="true">
				<span
					class="absolute inset-x-0 top-1 bottom-0.5 rounded-t-[4px] border-x-2 border-t-2 {active ===
					'voirie'
						? 'border-brand-navy'
						: 'border-gray-300'}"
				></span>
				<span
					class="absolute top-0 left-1/2 h-1 w-0.5 -translate-x-1/2 {active === 'voirie'
						? 'bg-brand-navy'
						: 'bg-gray-300'}"
				></span>
			</span>

			<span
				class="relative col-start-2 row-start-3 border-b border-gray-300"
				bind:clientWidth={trackWidth}
				aria-hidden="true"
			>
				{#each street.bands as band (band.id)}
					{#if band.width > 0}
						<span
							class="absolute inset-y-0 block"
							style:left="{pct(band.start)}%"
							style:width="{pct(band.width)}%"
						>
							<span
								class="@container absolute inset-y-0 right-px left-px flex items-center justify-center overflow-hidden rounded-[2px]"
								style:background-color={PUBLIC_SPACE_COLORS[band.color]}
							>
								<PublicSpaceSymbol
									segment={band.color}
									size={16}
									class="hidden @min-[26px]:inline-flex"
								/>
							</span>
						</span>
					{/if}
				{/each}
			</span>

			<span class="relative col-start-2 row-start-4" aria-hidden="true">
				{#each street.bands as band (band.id)}
					{#if band.width > 0 && labelFits(band)}
						<span
							class="absolute top-0.5 -translate-x-1/2 text-[11px] leading-4 whitespace-nowrap text-gray-600 tabular-nums"
							style:left="{pct(band.start + band.width / 2)}%"
						>
							{formatM(band.width)}
						</span>
					{/if}
				{/each}
			</span>

			<span class="relative col-start-2 row-start-5" aria-hidden="true">
				<span
					class="absolute top-0.5 bottom-1 rounded-b-[4px] border-x-2 border-b-2 {active ===
					'chaussee'
						? 'border-brand-navy'
						: 'border-gray-300'}"
					style:left="{pct(street.chausseeStart)}%"
					style:width="{pct(street.chausseeWidth)}%"
				></span>
				<span
					class="absolute bottom-0 left-1/2 h-1 w-0.5 -translate-x-1/2 {active === 'chaussee'
						? 'bg-brand-navy'
						: 'bg-gray-300'}"
				></span>
			</span>
			<p
				class="col-start-2 row-start-6 truncate text-center text-xs leading-5 tabular-nums {active ===
				'chaussee'
					? 'text-brand-navy'
					: 'text-gray-500'}"
				aria-hidden="true"
			>
				<span class="sm:hidden"
					>{options.includeOffStreet ? 'Chaussée + parkings' : 'Chaussée'}&nbsp;:</span
				>
				<span class="hidden sm:inline"
					>{options.includeOffStreet
						? 'La chaussée et les parkings hors voirie'
						: 'La chaussée seule, sans les trottoirs'}&nbsp;:</span
				>
				<span class="font-semibold">{formatM(street.chausseeWidth)}</span>
				<span class="text-gray-400">·</span>
				<span class="hidden sm:inline">la voiture en occupe</span>
				<span class="sm:hidden">voiture</span>
				<span class="font-semibold">{formatPct(carPct.chaussee)}</span>
			</p>
		{:else}
			<p
				class="col-start-2 row-start-3 flex items-center justify-center rounded-[3px] bg-gray-100 text-xs text-gray-500"
			>
				Aucune rue mesurée sur ce territoire.
			</p>
		{/if}
	</div>

	<ul
		class="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-600 sm:flex sm:min-h-9 sm:flex-wrap sm:content-start sm:gap-x-5"
		aria-label="Largeur moyenne totale de chaque usage"
	>
		{#each legend as item (item.key)}
			<li class="flex items-center gap-1.5 {item.width === null ? 'text-gray-400' : ''}">
				<PublicSpaceSymbol
					segment={item.key}
					badge
					size={10}
					class={item.width === null ? 'opacity-30' : ''}
				/>
				<span class="min-w-0 leading-tight">{item.label}</span>
				<span
					class="ml-auto tabular-nums sm:ml-0 {item.width === null
						? ''
						: 'font-medium text-gray-800'}"
				>
					{#if item.width === null}
						<span aria-hidden="true">—</span><span class="sr-only">non compté</span>
					{:else}
						{hasData ? formatM(item.width) : '—'}
					{/if}
				</span>
			</li>
		{/each}
	</ul>

	<p class="mt-3 min-h-[4lh] text-xs leading-snug text-gray-500 sm:min-h-[2lh]">
		Chaque bande a la largeur moyenne de son usage (surface divisée par la longueur), calculée sur {hasData
			? `les ${integer.format(countedKm)} km de rues`
			: 'l’ensemble des rues'} du territoire dont la largeur est mesurée ou estimée.
	</p>
</section>
