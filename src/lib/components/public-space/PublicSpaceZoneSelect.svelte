<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import * as Command from '$lib/components/ui/command/index.js';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { containsFilter } from '$lib/components/tcl/search';
	import type { PublicSpaceZone } from '$lib/utils/publicSpace';

	let {
		lyon,
		arrondissements,
		communes,
		metropole,
		value,
		variant = 'field',
		onChange,
	}: {
		lyon: PublicSpaceZone;
		arrondissements: PublicSpaceZone[];
		communes: PublicSpaceZone[];
		metropole: PublicSpaceZone;
		value: PublicSpaceZone;
		variant?: 'field' | 'title';
		onChange: (zone: PublicSpaceZone) => void;
	} = $props();

	let open = $state(false);

	const groups = $derived([
		{ heading: 'Ensemble', zones: [metropole, lyon] },
		{ heading: 'Arrondissements de Lyon', zones: arrondissements },
		{ heading: 'Autres communes', zones: communes },
	]);

	function choose(zone: PublicSpaceZone) {
		open = false;
		onChange(zone);
	}
</script>

<Popover.Root bind:open>
	<Popover.Trigger
		aria-label="Choisir un territoire, actuellement {value.name}"
		class={variant === 'title'
			? '-mx-1.5 inline-flex items-center gap-1.5 rounded-lg px-1.5 py-0.5 text-left text-xl font-bold text-brand-navy hover:bg-gray-100 sm:text-2xl'
			: 'flex h-9 w-full items-center justify-between gap-2 rounded-md border border-gray-300 bg-white px-3 text-left text-sm font-medium text-brand-navy hover:bg-gray-50'}
	>
		<span class={variant === 'title' ? '' : 'truncate'}>{value.name}</span>
		<ChevronDown
			class="shrink-0 text-gray-400 {variant === 'title' ? 'size-5' : 'size-4'}"
			aria-hidden="true"
		/>
	</Popover.Trigger>
	<Popover.Content class="z-[60] w-72 border border-gray-200 bg-white p-0 shadow-lg" align="start">
		<Command.Root class="bg-white" filter={containsFilter}>
			<Command.Input placeholder="Rechercher une commune" />
			<Command.List class="max-h-72 overflow-y-auto">
				<Command.Empty class="py-6 text-center text-sm">Aucun territoire trouvé.</Command.Empty>
				{#each groups as group (group.heading)}
					<Command.Group heading={group.heading}>
						{#each group.zones as zone (zone.id)}
							<Command.Item
								value={`${zone.id} ${zone.name}`}
								keywords={[zone.name]}
								onSelect={() => choose(zone)}
							>
								<Check class={value.id === zone.id ? 'size-4 opacity-100' : 'size-4 opacity-0'} />
								{zone.name}
							</Command.Item>
						{/each}
					</Command.Group>
				{/each}
			</Command.List>
		</Command.Root>
	</Popover.Content>
</Popover.Root>
