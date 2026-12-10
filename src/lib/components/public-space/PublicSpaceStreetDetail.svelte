<script lang="ts">
	import Camera from '@lucide/svelte/icons/camera';
	import X from '@lucide/svelte/icons/x';
	import PublicSpaceMapStreetCard from './PublicSpaceMapStreetCard.svelte';
	import PublicSpaceSymbol from './PublicSpaceSymbol.svelte';
	import { publicSpaceStreetBands } from './streetBands';
	import {
		PUBLIC_SPACE_ZCA,
		type PublicSpaceLegendKey,
		type PublicSpaceStreetProps,
	} from '$lib/utils/publicSpace';

	let {
		street,
		shareZone30,
		chausseeOnly,
		communeName = null,
		onClose,
		onOpenMenu,
	}: {
		street: PublicSpaceStreetProps;
		shareZone30: boolean;
		chausseeOnly: boolean;
		communeName?: string | null;
		onClose: () => void;
		onOpenMenu?: () => void;
	} = $props();

	const ROW_ORDER: readonly PublicSpaceLegendKey[] = [
		'pieton',
		'stationnement',
		'circulee',
		'veloPartage',
		'bus',
		'rencontre',
	];
	const ROW_LABELS: Partial<Record<PublicSpaceLegendKey, string>> = {
		pieton: 'Trottoirs',
		stationnement: 'Stationnement',
		circulee: 'Circulation',
		veloPartage: 'Vélo en zone 30',
		bus: 'Couloir de bus',
		rencontre: 'Zone de rencontre',
	};

	const widthFormatter = new Intl.NumberFormat('fr-FR', {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	});
	const integerFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

	let innerWidth = $state(0);

	const measured = $derived(!street.ex && street.w > 0);
	const sidewalks = $derived(street.l + street.r);
	const total = $derived(street.l + street.w + street.r);
	const denominator = $derived(chausseeOnly ? street.w : total);

	const rows = $derived.by(() => {
		if (!measured) return [];
		const bands = publicSpaceStreetBands(street, shareZone30);
		return ROW_ORDER.map((key) => {
			const m = bands.reduce((sum, band) => sum + (band.key === key ? band.m : 0), 0);
			const counted = chausseeOnly && key === 'pieton' ? Math.max(0, m - sidewalks) : m;
			return {
				key,
				label:
					key === 'pieton' && street.z === PUBLIC_SPACE_ZCA.airePietonne
						? 'Espace piéton'
						: (ROW_LABELS[key] ?? key),
				m,
				pct: denominator > 0 && counted > 0.05 ? (counted / denominator) * 100 : null,
			};
		}).filter((row) => row.m > 0.05);
	});
</script>

<section
	class="rounded-lg bg-white/95 p-3 text-xs text-gray-700 shadow-lg ring-1 ring-black/10"
	aria-label="Détail de la rue"
>
	<div class="flex items-start justify-between gap-2">
		<div class="min-w-0">
			<div class="text-sm leading-snug font-semibold text-gray-900">
				{street.n ?? 'Voie sans nom'}
			</div>
			{#if communeName}
				<div class="text-[11px] text-gray-500">{communeName}</div>
			{/if}
		</div>
		<button
			type="button"
			onclick={onClose}
			aria-label="Fermer le détail de la rue"
			class="-mt-1 -mr-1 flex size-8 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-brand-navy focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
		>
			<X class="size-4" aria-hidden="true" />
		</button>
	</div>

	<div bind:clientWidth={innerWidth}>
		<PublicSpaceMapStreetCard
			{street}
			{shareZone30}
			{chausseeOnly}
			width={innerWidth}
			showName={false}
		/>
	</div>

	{#if rows.length > 0}
		<table class="mt-2 w-full border-t border-gray-100 text-[11px] tabular-nums">
			<thead>
				<tr class="text-gray-500">
					<th scope="col" class="pt-1.5 pb-0.5 text-left font-medium">Usage</th>
					<th scope="col" class="pt-1.5 pb-0.5 text-right font-medium">Largeur</th>
					<th scope="col" class="pt-1.5 pb-0.5 text-right font-medium">Part</th>
					<th scope="col" class="pt-1.5 pb-0.5 text-right font-medium">Surface</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as row (row.key)}
					<tr>
						<th scope="row" class="py-0.5 text-left font-normal text-gray-800">
							<span class="flex items-center gap-1.5">
								<PublicSpaceSymbol segment={row.key} badge size={10} />
								{row.label}
							</span>
						</th>
						<td class="text-right">{widthFormatter.format(row.m)}&nbsp;m</td>
						<td class="text-right">
							{row.pct === null ? '—' : `${integerFormatter.format(row.pct)} %`}
						</td>
						<td class="text-right">
							{street.len > 0 ? `${integerFormatter.format(row.m * street.len)} m²` : '—'}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<p class="mt-1.5 text-[11px] leading-snug text-gray-500">
			{#if street.len > 0}
				Tronçon de {integerFormatter.format(street.len)}&nbsp;m, soit
				{integerFormatter.format(total * street.len)}&nbsp;m² entre façades.
			{/if}
			{#if chausseeOnly}
				Parts calculées sur la chaussée seule.
			{/if}
		</p>
	{:else if street.len > 0}
		<p class="mt-1.5 text-[11px] text-gray-500">
			Tronçon de {integerFormatter.format(street.len)}&nbsp;m.
		</p>
	{/if}

	{#if onOpenMenu}
		<button
			type="button"
			onclick={onOpenMenu}
			class="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3 py-1 text-xs font-semibold text-brand-navy hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:outline-none"
		>
			<Camera class="size-3.5" aria-hidden="true" />
			Photos de la rue et itinéraires
		</button>
	{/if}
</section>
