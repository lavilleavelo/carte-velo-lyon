<script lang="ts">
	import { DELAY_BINS, delayBin } from './delays';

	type Hour = { hour: number; n: number; median: number };
	type DayType = 'week' | 'weekend';

	interface Props {
		n: number;
		median: number;
		late: number;
		bins: number[];
		week: Hour[];
		weekend: Hour[];
		currentHour: number;
		today: DayType;
	}

	let { n, median, late, bins, week, weekend, currentHour, today }: Props = $props();

	const SPARSE = 3;
	const FEW = 20;
	const SERVICE_HOURS = [...Array.from({ length: 19 }, (_, index) => index + 5), 0, 1, 2, 3, 4];
	const DAY_TYPES: { key: DayType; label: string }[] = [
		{ key: 'week', label: 'Semaine' },
		{ key: 'weekend', label: 'Week-end' },
	];

	let chosen = $state<DayType | null>(null);
	let hovered = $state<number | null>(null);
	let pinned = $state<number | null>(null);

	const sets = $derived({ week, weekend });
	const dayTypes = $derived(DAY_TYPES.filter((type) => sets[type.key].length > 0));
	const dayType = $derived(
		chosen && sets[chosen].length > 0
			? chosen
			: sets[today].length > 0
				? today
				: (dayTypes[0]?.key ?? today),
	);
	const byHour = $derived(new Map(sets[dayType].map((item) => [item.hour, item])));
	const axis = $derived(
		SERVICE_HOURS.filter(
			(hour) => hour >= 5 || [...week, ...weekend].some((item) => item.hour === hour),
		),
	);
	const shares = $derived(
		DELAY_BINS.map((bin, index) => ({ ...bin, share: (bins[index] ?? 0) / n })).filter(
			(bin) => bin.share > 0,
		),
	);
	const scale = $derived.by(() => {
		const medians = [...week, ...weekend].map((item) => item.median);
		const high = Math.max(0, ...medians);
		const low = Math.min(0, ...medians);
		const step = high <= 360 ? 120 : high <= 900 ? 300 : 600;
		const top = Math.max(step * 2, Math.ceil(high / step) * step);
		const bottom = low <= -60 ? Math.ceil(-low / 60) * 60 : 0;
		return {
			top,
			bottom,
			span: top + bottom,
			ticks: [
				...(bottom > 0 ? [-bottom] : []),
				...Array.from({ length: top / step + 1 }, (_, index) => index * step),
			],
		};
	});
	const nowHour = $derived(dayType === today && byHour.has(currentHour) ? currentHour : null);
	const shownHour = $derived(hovered ?? pinned ?? nowHour);
	const shown = $derived(shownHour === null ? null : (byHour.get(shownHour) ?? null));
	const sparse = $derived(sets[dayType].some((item) => item.n < SPARSE));
	const lateShare = $derived.by(() => {
		const tenths = Math.round(late * 10);
		if (tenths === 0) {
			return 'Presque aucun passage n’a plus de 3 min de retard.';
		}
		if (tenths === 10) {
			return 'Presque tous les passages ont plus de 3 min de retard.';
		}
		return tenths === 1
			? '1 passage sur 10 a plus de 3 min de retard.'
			: `${tenths} passages sur 10 ont plus de 3 min de retard.`;
	});

	function wording(seconds: number): string {
		if (Math.abs(seconds) < 60) {
			return 'à l’heure';
		}
		const minutes = Math.round(Math.abs(seconds) / 60);
		return seconds > 0 ? `${minutes} min de retard` : `${minutes} min d’avance`;
	}

	function percent(share: number): string {
		const value = Math.round(share * 100);
		return value === 0 ? '< 1 %' : `${value} %`;
	}

	function range(hour: number): string {
		return `${hour} h à ${(hour + 1) % 24} h`;
	}

	function level(seconds: number): string {
		return `${((scale.bottom + seconds) / scale.span) * 100}%`;
	}

	function bar(seconds: number): string {
		const anchor = seconds >= 0 ? `bottom:${level(0)}` : `top:${(scale.top / scale.span) * 100}%`;
		return `${anchor};height:${(Math.abs(seconds) / scale.span) * 100}%`;
	}
</script>

<p class="text-xs font-medium text-gray-900">
	En général, passe ici {Math.abs(median) < 60 ? '' : 'avec environ '}{wording(median)}.
</p>
<p class="mt-0.5 text-xs text-gray-700">{lateShare}</p>

<p class="mt-2.5 mb-1 text-[11px] text-gray-600">Retard des passages</p>
<div class="flex h-2.5 gap-px overflow-hidden rounded-full" aria-hidden="true">
	{#each shares as bin (bin.label)}
		<span
			class="min-w-0.5 basis-0"
			style:flex-grow={bin.share}
			style:background={bin.color}
			title={`${bin.label} : ${percent(bin.share)}`}
		></span>
	{/each}
</div>
<ul class="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-gray-700">
	{#each shares as bin (bin.label)}
		<li class="inline-flex items-center gap-1">
			<span class="size-2 shrink-0 rounded-full" style:background={bin.color}></span>
			{bin.label}
			<span class="font-medium text-gray-900 tabular-nums">{percent(bin.share)}</span>
		</li>
	{/each}
</ul>

<div class="mt-2.5 flex min-h-6 flex-wrap items-center justify-between gap-x-2 gap-y-1">
	<p class="text-[11px] text-gray-600">Retard habituel par heure</p>
	{#if dayTypes.length > 1}
		<div class="inline-flex rounded-md bg-gray-100 p-0.5" role="radiogroup" aria-label="Jours">
			{#each dayTypes as type (type.key)}
				<button
					type="button"
					role="radio"
					aria-checked={dayType === type.key}
					class={[
						'cursor-pointer rounded px-1.5 py-0.5 text-[11px] leading-4 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
						dayType === type.key
							? 'bg-white font-medium text-gray-900 shadow-sm'
							: 'text-gray-600 hover:text-gray-900',
					]}
					onclick={() => {
						chosen = type.key;
						pinned = null;
					}}
				>
					{type.label}
				</button>
			{/each}
		</div>
	{:else if dayTypes.length === 1}
		<span class="text-[11px] text-gray-500">{dayTypes[0].label.toLowerCase()} uniquement</span>
	{/if}
</div>
<div class="mt-2 flex">
	<div class="relative h-24 w-11 shrink-0 text-[10px] text-gray-500" aria-hidden="true">
		{#each scale.ticks as tick (tick)}
			<span
				class="absolute right-1.5 translate-y-1/2 leading-none whitespace-nowrap"
				style:bottom={level(tick)}
			>
				{tick === 0 ? 'à l’heure' : `${tick > 0 ? '+' : '−'}${Math.abs(tick) / 60} min`}
			</span>
		{/each}
	</div>
	<div class="relative h-24 min-w-0 flex-1">
		{#each scale.ticks as tick (tick)}
			<span
				class={[
					'absolute inset-x-0 border-t',
					tick === 0 ? 'border-gray-400' : 'border-dashed border-gray-200',
				]}
				style:bottom={level(tick)}
			></span>
		{/each}
		<div class="absolute inset-0 flex">
			{#each axis as hour (hour)}
				{@const item = byHour.get(hour)}
				{#if item}
					<button
						type="button"
						class={[
							'relative min-w-0 flex-1 cursor-pointer focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none',
							shownHour === hour && 'bg-gray-900/5',
						]}
						aria-label={`De ${range(hour)} : ${wording(item.median)} en général, ${item.n} passage${item.n > 1 ? 's' : ''}`}
						aria-pressed={pinned === hour}
						onmouseenter={() => (hovered = hour)}
						onmouseleave={() => (hovered = null)}
						onfocus={() => (hovered = hour)}
						onblur={() => (hovered = null)}
						onclick={() => (pinned = pinned === hour ? null : hour)}
					>
						<span
							class={[
								'absolute inset-x-px min-h-[3px]',
								item.median >= 0 ? 'rounded-t-[2px]' : 'rounded-b-[2px]',
								item.n < SPARSE && 'opacity-40',
							]}
							style={bar(item.median)}
							style:background={DELAY_BINS[delayBin(item.median)].color}
						></span>
					</button>
				{:else}
					<span class="min-w-0 flex-1"></span>
				{/if}
			{/each}
		</div>
	</div>
</div>
<div class="flex pl-11 text-[10px] text-gray-500" aria-hidden="true">
	{#each axis as hour (hour)}
		<span class="relative h-4 min-w-0 flex-1">
			{#if hour % 3 === 0}
				<span class="absolute top-1 left-1/2 -translate-x-1/2 leading-none whitespace-nowrap">
					{hour} h
				</span>
			{/if}
		</span>
	{/each}
</div>
<p class="mt-1.5 min-h-8 text-[11px] leading-4 text-gray-700" aria-live="polite">
	{#if shown && shownHour !== null}
		<span class="font-medium text-gray-900">
			{shownHour === nowHour ? 'En ce moment, de' : 'De'}
			{range(shownHour)}
		</span>
		: {wording(shown.median)} en général
		<span class="text-gray-500">
			· {shown.n} passage{shown.n > 1 ? 's' : ''} mesuré{shown.n > 1 ? 's' : ''}
		</span>
	{:else}
		Survolez ou touchez une barre pour voir le détail d’une heure.
	{/if}
</p>
<p class="text-[11px] text-gray-500">
	D’après {n.toLocaleString('fr-FR')} passage{n > 1 ? 's' : ''} mesuré{n > 1 ? 's' : ''}{n < FEW
		? ' : encore peu de relevés, à prendre avec prudence'
		: ''}.
	{#if sparse}Barres pâles : moins de {SPARSE} passages.{/if}
</p>
