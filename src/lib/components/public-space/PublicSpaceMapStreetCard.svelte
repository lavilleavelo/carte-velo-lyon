<script lang="ts">
	import PublicSpaceSymbol from './PublicSpaceSymbol.svelte';
	import {
		PUBLIC_SPACE_COLORS,
		PUBLIC_SPACE_ESTIMATED,
		PUBLIC_SPACE_EXCLUDED,
		PUBLIC_SPACE_UNMEASURED,
		PUBLIC_SPACE_SHORT_LABELS,
		PUBLIC_SPACE_ZCA,
		ZONE30_BIKE_SHARE,
		type PublicSpaceLegendKey,
		type PublicSpaceStreetProps,
	} from '$lib/utils/publicSpace';

	let {
		street,
		shareZone30,
		chausseeOnly,
		width,
	}: {
		street: PublicSpaceStreetProps;
		shareZone30: boolean;
		chausseeOnly: boolean;
		width: number;
	} = $props();

	const LABEL_MIN_PX = 26;
	const ZONE_LABELS: Record<number, string> = {
		[PUBLIC_SPACE_ZCA.airePietonne]: 'Aire piétonne',
		[PUBLIC_SPACE_ZCA.rencontre]: 'Zone de rencontre',
		[PUBLIC_SPACE_ZCA.zone30]: 'Zone 30',
	};
	const UNMEASURED_LABELS: Record<number, string> = {
		[PUBLIC_SPACE_UNMEASURED.fast]: 'Autoroute ou voie rapide, hors calcul',
		[PUBLIC_SPACE_UNMEASURED.path]: 'Chemin, allée ou place, hors calcul',
	};
	const ESTIMATED_LABELS: Record<number, string> = {
		[PUBLIC_SPACE_ESTIMATED.street]: 'Largeur estimée d’après les rues de la commune',
		[PUBLIC_SPACE_ESTIMATED.pedestrian]: 'Largeur estimée d’après l’écart entre îlots',
	};
	const EXCLUDED_LABELS: Record<number, string> = {
		[PUBLIC_SPACE_EXCLUDED.private]: 'Voie privée, hors calcul',
		[PUBLIC_SPACE_EXCLUDED.tunnel]: 'Tunnel ou trémie, hors calcul',
	};

	const widthFormatter = new Intl.NumberFormat('fr-FR', {
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	});
	const fmt = (m: number) => widthFormatter.format(m);
	const pctFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

	type Band = { key: PublicSpaceLegendKey; m: number; car: boolean };

	const bands = $derived.by((): Band[] => {
		const s = street;
		const list: Band[] = [{ key: 'pieton', m: s.l, car: false }];
		if (s.z === PUBLIC_SPACE_ZCA.airePietonne) {
			list.push({ key: 'pieton', m: s.w, car: false });
		} else if (s.z === PUBLIC_SPACE_ZCA.rencontre) {
			list.push({ key: 'rencontre', m: s.w, car: false });
		} else {
			const bus = Math.min(s.b, s.c);
			const shared =
				shareZone30 && s.z === PUBLIC_SPACE_ZCA.zone30 && !s.cy
					? (s.c - bus) * ZONE30_BIKE_SHARE
					: 0;
			const parking = Math.max(0, s.w - s.c) / 2;
			list.push(
				{ key: 'stationnement', m: parking, car: true },
				{ key: 'circulee', m: s.c - bus - shared, car: true },
				{ key: 'veloPartage', m: shared, car: false },
				{ key: 'bus', m: bus, car: false },
				{ key: 'stationnement', m: parking, car: true },
			);
		}
		list.push({ key: 'pieton', m: s.r, car: false });
		return list.filter((band) => band.m > 0.05);
	});

	const total = $derived(street.l + street.w + street.r);
	const carM = $derived(bands.reduce((sum, band) => sum + (band.car ? band.m : 0), 0));
	const carDenominator = $derived(chausseeOnly ? street.w : total);
	const pxPerM = $derived(total > 0 ? (width - (bands.length - 1)) / total : 0);
	const excludedLabel = $derived(street.ex ? EXCLUDED_LABELS[street.ex] : null);
	const zoneLabel = $derived(
		street.e === PUBLIC_SPACE_ESTIMATED.pedestrian ? 'Rue piétonne' : ZONE_LABELS[street.z],
	);
	const estimatedLabel = $derived(street.e ? ESTIMATED_LABELS[street.e] : null);
	const unmeasuredLabel = $derived(
		(street.u ? UNMEASURED_LABELS[street.u] : null) ?? 'Largeur non renseignée',
	);
	const cycleNote = $derived.by((): { key: PublicSpaceLegendKey | null; text: string } | null => {
		const s = street;
		if (s.z === PUBLIC_SPACE_ZCA.airePietonne || s.z === PUBLIC_SPACE_ZCA.rencontre) return null;
		if (s.e === PUBLIC_SPACE_ESTIMATED.pedestrian) return null;
		if (s.cy) return { key: 'velo', text: 'Piste ou bande cyclable le long de la rue' };
		if (bands.some((band) => band.key === 'veloPartage')) {
			return {
				key: 'veloPartage',
				text: `En zone 30 sans piste ni bande cyclable, ${pctFormatter.format(ZONE30_BIKE_SHARE * 100)} % de la chaussée circulée est comptée pour le vélo`,
			};
		}
		return { key: null, text: 'Sans piste ni bande cyclable' };
	});
</script>

<div class="font-semibold text-gray-900">{street.n ?? 'Voie sans nom'}</div>
{#if excludedLabel}
	<div class="text-[11px] text-gray-500">{excludedLabel}</div>
{:else if street.w <= 0}
	<div class="text-[11px] text-gray-500">{unmeasuredLabel}</div>
	{#if street.l > 0 || street.r > 0}
		<div class="mt-0.5 text-[11px] text-gray-600 tabular-nums">
			Trottoirs {fmt(street.l)} / {fmt(street.r)}&nbsp;m, chaussée inconnue
		</div>
	{/if}
{:else}
	{#if zoneLabel}
		<div class="text-[11px] text-gray-500">{zoneLabel}</div>
	{/if}
	{#if estimatedLabel}
		<div class="text-[11px] text-amber-700">{estimatedLabel}</div>
	{/if}
	<div class="mt-1.5 flex gap-px" aria-hidden="true">
		{#each bands as band, i (i)}
			<div class="min-w-0" style="flex: {band.m} 1 0">
				<div
					class="@container flex h-5 items-center justify-center overflow-hidden {i === 0
						? 'rounded-l-sm'
						: ''} {i === bands.length - 1 ? 'rounded-r-sm' : ''}"
					style:background-color={PUBLIC_SPACE_COLORS[band.key]}
					title={PUBLIC_SPACE_SHORT_LABELS[band.key]}
				>
					<PublicSpaceSymbol segment={band.key} class="hidden @min-[20px]:inline-flex" />
				</div>
				{#if band.m * pxPerM >= LABEL_MIN_PX}
					<div class="mt-0.5 text-center text-[10px] leading-none text-gray-500 tabular-nums">
						{fmt(band.m)}
					</div>
				{/if}
			</div>
		{/each}
	</div>
	<div class="mt-1.5 flex items-baseline justify-between gap-2 text-[11px] tabular-nums">
		<span class="text-gray-600">{fmt(total)}&nbsp;m entre façades</span>
		{#if carDenominator > 0}
			<span class="text-gray-900">
				Voiture&nbsp;: <strong>{pctFormatter.format((carM / carDenominator) * 100)}&nbsp;%</strong>
				{chausseeOnly ? 'de la chaussée' : ''}
			</span>
		{/if}
	</div>
	{#if cycleNote}
		<div class="mt-1 flex items-start gap-1.5 text-[11px] leading-snug text-gray-600">
			{#if cycleNote.key}
				<PublicSpaceSymbol segment={cycleNote.key} badge size={10} class="mt-px" />
			{/if}
			<span>{cycleNote.text}</span>
		</div>
	{/if}
{/if}
