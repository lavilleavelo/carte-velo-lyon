<script lang="ts">
	import { Checkbox } from '$lib/components/ui/checkbox';
	import PublicSpaceToggle from '$lib/components/public-space/PublicSpaceToggle.svelte';
	import type { PublicSpaceDenominator } from '$lib/utils/publicSpace';
	import type { PublicSpaceSearchParams } from '$lib/utils/publicSpaceParams';

	let { params }: { params: PublicSpaceSearchParams } = $props();

	const DENOMINATORS: { id: PublicSpaceDenominator; label: string }[] = [
		{ id: 'voirie', label: 'Toute la rue (façade à façade)' },
		{ id: 'chaussee', label: 'Chaussée seulement' },
	];
</script>

{#snippet checkbox(checked: boolean, onChange: (checked: boolean) => void, label: string)}
	<label
		class="flex min-h-10 cursor-pointer items-center gap-2 text-xs font-semibold text-gray-700 sm:min-h-7"
	>
		<Checkbox
			{checked}
			onCheckedChange={(value) => onChange(value === true)}
			class="border-gray-400"
		/>
		{label}
	</label>
{/snippet}

<div class="space-y-3">
	<div class="space-y-1">
		<PublicSpaceToggle
			label="Surface comptée"
			choices={DENOMINATORS}
			bind:value={params.denominator}
		/>
		<p class="text-xs leading-snug text-gray-500">
			La chaussée seule laisse de côté les trottoirs, les pistes sur trottoir et les voies de tram.
		</p>
	</div>
	<div>
		{@render checkbox(
			params.shareZone30,
			(checked) => (params.shareZone30 = checked),
			'En zone 30 sans piste ni bande cyclable, attribuer 30 % de la chaussée au vélo',
		)}
		<p class="pl-6 text-xs leading-snug text-gray-500">
			Les vélos y roulent sur la chaussée, avec les voitures.
		</p>
	</div>
	<div>
		{@render checkbox(
			params.offStreet,
			(checked) => (params.offStreet = checked),
			'Compter les parkings hors voirie',
		)}
		<p class="pl-6 text-xs leading-snug text-gray-500">
			Parkings de surface relevés dans OpenStreetMap, souvent privés.
		</p>
	</div>
</div>
