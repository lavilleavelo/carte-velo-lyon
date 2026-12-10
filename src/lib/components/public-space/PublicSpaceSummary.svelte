<script lang="ts">
	import PublicSpaceSymbol from './PublicSpaceSymbol.svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import * as Tooltip from '$lib/components/ui/tooltip';
	import PublicSpaceAverageStreet from '$lib/components/public-space/PublicSpaceAverageStreet.svelte';
	import PublicSpaceSettings from '$lib/components/public-space/PublicSpaceSettings.svelte';
	import {
		formatPublicSpaceDecimal,
		formatPublicSpaceHa,
		formatPublicSpaceInteger,
		formatPublicSpaceKm,
		formatPublicSpacePct,
		PUBLIC_SPACE_HIDDEN_COLOR,
		publicSpaceRoundedPcts,
		publicSpaceVisibleKeys,
	} from '$lib/components/public-space/segmentKeys';
	import { LYON_INSEE } from '$lib/config/lyon';
	import {
		CAR_SEGMENTS,
		PUBLIC_SPACE_CAR_LABEL,
		PUBLIC_SPACE_COLORS,
		PUBLIC_SPACE_LABELS,
		PUBLIC_SPACE_SHORT_LABELS,
		publicSpaceCountedKm,
		publicSpaceShares,
		type PublicSpaceOptions,
		type PublicSpaceSegment,
		type PublicSpaceShares,
		type PublicSpaceZone,
	} from '$lib/utils/publicSpace';
	import {
		togglePublicSpaceHidden,
		type PublicSpaceSearchParams,
	} from '$lib/utils/publicSpaceParams';

	let {
		zone,
		shares,
		segmentKeys,
		options,
		params,
		isDefaultZone,
		onClearZone,
		title,
	}: {
		zone: PublicSpaceZone;
		shares: PublicSpaceShares;
		segmentKeys: readonly PublicSpaceSegment[];
		options: PublicSpaceOptions;
		params: PublicSpaceSearchParams;
		isDefaultZone: boolean;
		onClearZone: () => void;
		title: Snippet;
	} = $props();

	interface Row {
		label: string;
		value: string;
		symbol?: PublicSpaceSegment;
	}

	interface Group {
		id: string;
		keys: readonly PublicSpaceSegment[];
		label: string;
		subject: string;
		symbol: PublicSpaceSegment;
		color: string;
		darkIcon?: boolean;
	}

	const GROUPS: Group[] = [
		{
			id: 'car',
			keys: CAR_SEGMENTS,
			label: PUBLIC_SPACE_CAR_LABEL,
			subject: 'la voiture occupe',
			symbol: 'circulee',
			color: PUBLIC_SPACE_COLORS.circulee,
			darkIcon: true,
		},
		{
			id: 'pieton',
			keys: ['pieton'],
			label: PUBLIC_SPACE_SHORT_LABELS.pieton,
			subject: 'les piétons occupent',
			symbol: 'pieton',
			color: PUBLIC_SPACE_COLORS.pieton,
		},
		{
			id: 'velo',
			keys: ['velo', 'veloPartage'],
			label: PUBLIC_SPACE_SHORT_LABELS.velo,
			subject: 'le vélo occupe',
			symbol: 'velo',
			color: PUBLIC_SPACE_COLORS.velo,
		},
		{
			id: 'bus',
			keys: ['bus'],
			label: PUBLIC_SPACE_LABELS.bus,
			subject: 'les bus et trams occupent',
			symbol: 'bus',
			color: PUBLIC_SPACE_COLORS.bus,
		},
		{
			id: 'rencontre',
			keys: ['rencontre'],
			label: PUBLIC_SPACE_LABELS.rencontre,
			subject: 'les zones de rencontre occupent',
			symbol: 'rencontre',
			color: PUBLIC_SPACE_COLORS.rencontre,
		},
	];

	const DARK_LABEL: readonly PublicSpaceSegment[] = [
		'circulee',
		'parkingHorsVoirie',
		'veloPartage',
	];

	let optionsOpen = $state(false);

	const visibleKeys = $derived(publicSpaceVisibleKeys(segmentKeys, params.hidden));
	const rounded = $derived(publicSpaceRoundedPcts(shares));
	const byKey = $derived(new Map(shares.segments.map((segment) => [segment.key, segment])));
	const filtered = $derived(segmentKeys.some((key) => params.hidden.includes(key)));
	const hasData = $derived(
		shares.segments.some((segment) => segmentKeys.includes(segment.key) && segment.m2 > 0),
	);
	const barSegments = $derived(
		shares.segments.filter((segment) => visibleKeys.includes(segment.key) && segment.pct > 0),
	);
	const carSegments = $derived(barSegments.filter((segment) => CAR_SEGMENTS.includes(segment.key)));
	const carWidth = $derived(carSegments.reduce((sum, segment) => sum + segment.pct, 0));

	const place = $derived(
		zone.kind === 'total' && zone.id !== LYON_INSEE ? `Dans la ${zone.name}` : `À ${zone.name}`,
	);

	const measuredPct = $derived.by(() => {
		const total = publicSpaceCountedKm(zone);
		return total > 0 ? Math.round((zone.measuredKm / total) * 100) : null;
	});

	const m2PerInhabitant = $derived.by(() => {
		const population = zone.facts.population ?? null;
		if (!population) return null;
		const street = publicSpaceShares(zone, { denominator: 'voirie', shareZone30: false });
		return street.totalM2 > 0 ? street.totalM2 / population : null;
	});

	const estimatedKm = $derived(zone.estimatedKm >= 0.5 ? zone.estimatedKm : null);

	const groups = $derived(
		GROUPS.map((group) => {
			const counted = group.keys.some((key) => segmentKeys.includes(key));
			const shown = group.keys.filter((key) => visibleKeys.includes(key));
			const segments = shares.segments.filter((segment) => shown.includes(segment.key));
			const m2 = segments.reduce((sum, segment) => sum + segment.m2, 0);
			const pct =
				shown.length > 0 && shares.totalM2 > 0
					? segments.reduce((sum, segment) => sum + segment.pct, 0)
					: null;
			return {
				...group,
				pct,
				m2,
				roundedPct: Math.round(pct ?? 0),
				status: !counted ? 'non compté' : pct === null ? 'masqué' : formatPublicSpaceHa(m2),
			};
		}),
	);

	const headline = $derived.by(() => {
		if (!hasData) return null;
		const withOffStreet = segmentKeys.includes('parkingHorsVoirie');
		const shown = groups.filter((group) => group.pct !== null);
		const lead =
			shown.find((group) => group.id === 'car') ??
			[...shown].sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))[0];
		if (!lead) return null;
		return {
			intro: lead.id === 'car' ? `${place}, ` : `${place}, sans la voiture, `,
			subject: lead.subject,
			value: lead.roundedPct,
			scope: filtered
				? "de l'espace affiché"
				: options.denominator === 'voirie'
					? withOffStreet
						? 'des rues et des parkings'
						: "de l'espace entre les façades"
					: withOffStreet
						? 'de la chaussée et des parkings'
						: 'de la chaussée, sans les trottoirs',
		};
	});

	function shownM2(keys: readonly PublicSpaceSegment[]): number {
		return keys.reduce(
			(sum, key) => sum + (visibleKeys.includes(key) ? (byKey.get(key)?.m2 ?? 0) : 0),
			0,
		);
	}

	function ratio(a: number, b: number): { text: string; same: boolean; more: boolean } | null {
		if (a <= 0 || b <= 0) return null;
		const value = a >= b ? a / b : b / a;
		const text = value >= 10 ? formatPublicSpaceInteger(value) : formatPublicSpaceDecimal(value);
		return { text, same: text === formatPublicSpaceDecimal(1), more: a > b };
	}

	function segmentRow(key: PublicSpaceSegment): Row {
		const segment = byKey.get(key);
		const label = PUBLIC_SPACE_LABELS[key];
		if (!segment || !segmentKeys.includes(key)) {
			return {
				label,
				value: `non comptés · ${formatPublicSpaceHa(zone.m2.parkingHorsVoirie)}`,
				symbol: key,
			};
		}
		if (segment.hidden) return { label, value: 'masqué', symbol: key };
		return {
			label,
			value: `${formatPublicSpacePct(segment.pct)} · ${formatPublicSpaceHa(segment.m2)}`,
			symbol: key,
		};
	}

	const notes = $derived.by((): Record<string, string | null> => {
		const parking = ratio(shownM2(['stationnement']), shownM2(['velo', 'veloPartage']));
		const car = ratio(shownM2(CAR_SEGMENTS), shownM2(['velo', 'veloPartage']));
		const narrow = zone.facts.narrowSidewalkPct ?? null;
		const none = zone.facts.noSidewalkPct ?? null;
		const sidewalks = [
			narrow === null
				? null
				: `${Math.round(narrow)} % des côtés de rue ont un trottoir de moins de 1,40 m`,
			none === null ? null : `${Math.round(none)} % n'en ont aucun`,
		].filter((part) => part !== null);

		return {
			car: !parking
				? null
				: parking.same
					? "Le stationnement occupe autant d'espace que le vélo."
					: parking.more
						? `Le stationnement occupe ${parking.text} fois l'espace du vélo.`
						: `Le vélo occupe ${parking.text} fois l'espace du stationnement.`,
			pieton: sidewalks.length > 0 ? `${sidewalks.join(', ')}.` : null,
			velo: !car
				? null
				: car.same
					? 'Autant que la voiture.'
					: car.more
						? `${car.text} fois moins que la voiture.`
						: `${car.text} fois plus que la voiture.`,
			bus:
				zone.facts.tramTrackKm > 0
					? `${formatPublicSpaceKm(zone.facts.tramTrackKm / 2)} de lignes de tram à double voie.`
					: null,
			rencontre: 'Rues partagées, piétons prioritaires, 20 km/h.',
		};
	});

	const rows = $derived<Record<string, Row[]>>({
		car: CAR_SEGMENTS.map(segmentRow),
		pieton: [
			{ label: 'Trottoirs', value: formatPublicSpaceHa(zone.m2.trottoir) },
			{ label: 'Aires piétonnes', value: formatPublicSpaceHa(zone.m2.airePietonne) },
		],
		velo: [
			{ label: 'Pistes', value: formatPublicSpaceKm(zone.facts.pisteKm) },
			{ label: 'Bandes', value: formatPublicSpaceKm(zone.facts.bandeKm) },
			{
				label: 'Arceaux',
				value: `${formatPublicSpaceInteger(zone.facts.bikeParkingPlaces)} places`,
			},
			{
				label: 'Part en zone 30',
				value: !params.shareZone30
					? 'non comptée'
					: byKey.get('veloPartage')?.hidden
						? 'masquée'
						: formatPublicSpaceHa(byKey.get('veloPartage')?.m2 ?? 0),
			},
		],
		bus: [
			{ label: 'Couloirs de bus', value: formatPublicSpaceHa(zone.m2.bus) },
			{
				label: 'Voies de tram',
				value:
					options.denominator === 'chaussee' ? 'non comptées' : formatPublicSpaceHa(zone.m2.tram),
			},
		],
		rencontre: [],
	});

	const optionsSummary = $derived(
		[
			options.denominator === 'voirie' ? 'façade à façade' : 'chaussée seulement',
			options.shareZone30 ? 'zone 30 partagée' : null,
			options.includeOffStreet ? 'parkings comptés' : null,
		]
			.filter((part) => part !== null)
			.join(', '),
	);
</script>

<section class="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
	<div class="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
		<div class="flex min-w-0 flex-col">
			<div class="flex flex-wrap items-center gap-2">
				<h2>{@render title()}</h2>
				{#if !isDefaultZone}
					<button
						type="button"
						onclick={onClearZone}
						class="inline-flex min-h-8 items-center gap-1 rounded-full border border-gray-200 px-2.5 text-xs font-medium text-gray-600 hover:border-brand-navy/40 hover:text-brand-navy"
					>
						<X size={12} aria-hidden="true" />
						Revenir à la Métropole
					</button>
				{/if}
			</div>
			<p
				class="mt-1 min-h-[3lh] text-lg leading-snug text-gray-800 sm:min-h-[2lh] sm:text-xl xl:min-h-[1lh]"
			>
				{#if headline}
					{headline.intro}{headline.subject}
					<strong class="font-bold text-brand-navy tabular-nums">{headline.value}&nbsp;%</strong>
					{headline.scope}.
				{:else if hasData}
					Toutes les classes sont masquées.
				{:else}
					Aucune surface mesurée pour ce territoire.
				{/if}
			</p>
			<p class="mt-1 flex flex-wrap gap-x-1.5 text-sm text-gray-600">
				<span>
					<span class="font-semibold text-brand-navy tabular-nums"
						>{formatPublicSpaceHa(shares.totalM2)}</span
					>
					{filtered ? 'affichés' : 'comptés'}
				</span>
				{#if m2PerInhabitant !== null}
					<span class="text-gray-400" aria-hidden="true">·</span>
					<span>
						<span class="tabular-nums">{formatPublicSpaceInteger(m2PerInhabitant)}&nbsp;m²</span> de
						voirie par habitant
					</span>
				{/if}
				{#if measuredPct !== null}
					<span class="text-gray-400" aria-hidden="true">·</span>
					<span>
						largeur mesurée pour <span class="tabular-nums">{measuredPct}&nbsp;%</span> des rues
					</span>
				{/if}
			</p>

			<div class="hidden flex-1 lg:block" aria-hidden="true"></div>

			<div class="relative mt-3 h-7" aria-hidden="true">
				{#if carSegments.length > 0}
					<div
						class="absolute bottom-0 left-0 flex flex-col gap-0.5 {carWidth < 30
							? 'items-start'
							: 'items-center'}"
						style:width="{carWidth}%"
					>
						<span class="text-sm font-bold whitespace-nowrap text-brand-navy tabular-nums">
							{PUBLIC_SPACE_CAR_LABEL}
							{formatPublicSpacePct(carWidth)}
						</span>
						<span class="h-2 w-full rounded-t-sm border-x-2 border-t-2 border-brand-navy/70"></span>
					</div>
				{/if}
			</div>

			<Tooltip.Provider delayDuration={100}>
				<div
					class="mt-1 flex h-10 w-full gap-[2px] rounded-lg bg-gray-100"
					role="group"
					aria-label="Répartition de l'espace"
				>
					{#each barSegments as segment (segment.key)}
						{@const value = rounded.get(segment.key) ?? 0}
						<Tooltip.Root>
							<Tooltip.Trigger
								aria-label="{PUBLIC_SPACE_LABELS[segment.key]} : {formatPublicSpacePct(
									segment.pct,
								)}, {formatPublicSpaceHa(segment.m2)}"
								class="@container flex h-full min-w-[3px] cursor-default items-center justify-center gap-1.5 overflow-hidden text-sm font-bold tabular-nums first:rounded-l-lg last:rounded-r-lg focus-visible:z-10 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-brand-navy {DARK_LABEL.includes(
									segment.key,
								)
									? 'text-gray-900'
									: 'text-white'}"
								style="flex: {segment.pct} 1 0; background-color: {PUBLIC_SPACE_COLORS[
									segment.key
								]}"
							>
								<PublicSpaceSymbol
									segment={segment.key}
									size={16}
									class="hidden {value >= 5
										? '@min-[5rem]:inline-flex'
										: '@min-[1.5rem]:inline-flex'}"
								/>
								{#if value >= 5}
									<span class={value >= 10 ? '' : 'hidden sm:inline'} aria-hidden="true">
										{value}&nbsp;%
									</span>
								{/if}
							</Tooltip.Trigger>
							<Tooltip.Content
								side="bottom"
								sideOffset={6}
								class="border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-800 shadow-lg"
								arrowClasses="bg-white border-l border-t border-gray-200"
							>
								<span class="font-semibold text-brand-navy">{PUBLIC_SPACE_LABELS[segment.key]}</span
								>
								<span class="tabular-nums">
									· {formatPublicSpacePct(segment.pct)} · {formatPublicSpaceHa(segment.m2)}
								</span>
							</Tooltip.Content>
						</Tooltip.Root>
					{/each}
				</div>
			</Tooltip.Provider>

			<ul
				class="mt-2 grid min-h-[10.75rem] grid-cols-2 content-start gap-1 sm:flex sm:min-h-[3.75rem] sm:flex-wrap"
				aria-label="Légende, cliquer pour masquer ou afficher une classe"
			>
				{#each segmentKeys as key (key)}
					{@const shown = !params.hidden.includes(key)}
					<li>
						<button
							type="button"
							aria-pressed={shown}
							title={PUBLIC_SPACE_LABELS[key]}
							onclick={() => (params.hidden = togglePublicSpaceHidden(params.hidden, key))}
							class="flex h-10 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-xs hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none sm:h-7 sm:w-auto {shown
								? 'text-gray-700'
								: 'text-gray-400'}"
						>
							<PublicSpaceSymbol segment={key} badge muted={!shown} size={11} />
							<span class={shown ? '' : 'line-through'}>{PUBLIC_SPACE_SHORT_LABELS[key]}</span>
							<span class="font-semibold tabular-nums {shown ? 'text-brand-navy' : ''}">
								{shown ? `${rounded.get(key) ?? 0} %` : '—'}
							</span>
						</button>
					</li>
				{/each}
			</ul>
			<p class="mt-1 min-h-8 px-1.5 text-xs text-gray-500 sm:min-h-4">
				{#if filtered}
					Parts recalculées sur les classes affichées.
					<button
						type="button"
						class="underline hover:text-gray-900"
						onclick={() => (params.hidden = [])}
					>
						Tout afficher
					</button>
				{:else}
					Cliquez sur une classe de la légende pour la masquer&nbsp;: les parts sont recalculées.
				{/if}
			</p>
		</div>

		<div
			class="order-3 min-w-0 rounded-xl border border-gray-200 bg-gray-50/70 lg:order-none lg:self-start"
		>
			<h3 class="text-sm font-semibold text-brand-navy">
				<button
					type="button"
					aria-expanded={optionsOpen}
					aria-controls="public-space-options"
					onclick={() => (optionsOpen = !optionsOpen)}
					class="flex min-h-11 w-full items-center gap-2 px-3 text-left lg:hidden"
				>
					<span class="shrink-0">Options de calcul</span>
					<span class="min-w-0 flex-1 truncate text-xs font-normal text-gray-500">
						{optionsSummary}
					</span>
					<ChevronDown
						class="size-4 shrink-0 text-gray-400 transition-transform {optionsOpen
							? 'rotate-180'
							: ''}"
						aria-hidden="true"
					/>
				</button>
				<span class="hidden px-4 pt-3 lg:block">Options de calcul</span>
			</h3>
			<div
				id="public-space-options"
				class="px-3 pb-3 lg:block lg:px-4 lg:pt-2 lg:pb-4 {optionsOpen ? 'block' : 'hidden'}"
			>
				<PublicSpaceSettings {params} />
			</div>
		</div>

		<div class="order-2 min-w-0 lg:order-none lg:col-span-2">
			<dl class="grid gap-2 sm:grid-cols-2 sm:gap-3 lg:flex">
				{#each groups as card (card.id)}
					{@const cardRows = rows[card.id]}
					{@const note = notes[card.id]}
					<div
						class="flex flex-col gap-1.5 rounded-xl border border-gray-200 bg-gray-50/70 p-3 lg:basis-0 {card.id ===
						'car'
							? 'sm:col-span-2 lg:flex-[1.5]'
							: 'lg:flex-1'}"
					>
						<dt class="flex items-center gap-2 text-sm font-semibold text-brand-navy">
							<span
								class="flex size-7 shrink-0 items-center justify-center rounded-lg {card.darkIcon
									? 'text-gray-900'
									: 'text-white'} {card.pct === null ? 'opacity-50' : ''}"
								style:background-color={card.color}
								aria-hidden="true"
							>
								<PublicSpaceSymbol segment={card.symbol} size={16} />
							</span>
							{card.label}
							<span class="ml-auto flex items-baseline gap-1.5 sm:hidden">
								<span class="text-xs font-normal text-gray-500 tabular-nums">{card.status}</span>
								<span
									class="text-lg font-bold tabular-nums {card.pct === null
										? 'text-gray-400'
										: 'text-brand-navy'}"
								>
									{card.pct === null ? '—' : formatPublicSpacePct(card.pct)}
								</span>
							</span>
						</dt>
						<dd class="flex flex-1 flex-col gap-1.5">
							<p class="hidden flex-wrap items-baseline gap-x-2 sm:flex">
								<span
									class="text-3xl leading-none font-bold tabular-nums {card.pct === null
										? 'text-gray-400'
										: 'text-brand-navy'}"
								>
									{card.pct === null ? '—' : formatPublicSpaceDecimal(card.pct)}<span
										class="text-base font-semibold text-gray-400 {card.pct === null
											? 'invisible'
											: ''}">&nbsp;%</span
									>
								</span>
								<span class="text-xs text-gray-500 tabular-nums">{card.status}</span>
							</p>
							{#if cardRows.length > 0}
								<ul class="space-y-0.5 text-xs text-gray-600">
									{#each cardRows as row (row.label)}
										<li class="flex items-center justify-between gap-2">
											<span class="flex min-w-0 items-center gap-1.5">
												{#if row.symbol}
													<PublicSpaceSymbol segment={row.symbol} badge size={9} />
												{/if}
												{row.label}
											</span>
											<span class="font-medium whitespace-nowrap text-gray-800 tabular-nums">
												{row.value}
											</span>
										</li>
									{/each}
								</ul>
							{/if}
							<p class="mt-auto min-h-8 text-xs leading-4 text-gray-500">{note ?? ''}</p>
						</dd>
					</div>
				{/each}
			</dl>

			<div
				class="mt-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs text-gray-500"
			>
				{#if estimatedKm !== null}
					<p>
						Largeur estimée pour {formatPublicSpaceKm(estimatedKm)} de rues, soit
						{formatPublicSpaceHa(zone.facts.estimatedHa * 10000)}.
					</p>
				{/if}
			</div>
		</div>

		<div class="order-4 min-w-0 lg:order-none lg:col-span-2">
			<PublicSpaceAverageStreet {zone} {options} />
		</div>
	</div>
</section>
