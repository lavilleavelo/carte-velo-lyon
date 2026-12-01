<script lang="ts" module>
	export type Situation = {
		id: string;
		title: string;
		text: string;
		from: number | null;
		to: number | null;
		active: boolean;
		lines?: string[];
	};
</script>

<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { SvelteSet } from 'svelte/reactivity';

	interface Props {
		situations: Situation[];
		compact?: boolean;
		showLines?: boolean;
		limit?: number;
		class?: string;
	}

	const MAX_LINES = 10;
	const CLAMP_CHARS = 90;

	let {
		situations,
		compact = false,
		showLines = false,
		limit = Infinity,
		class: className = 'space-y-2',
	}: Props = $props();

	const opened = new SvelteSet<string>();
	let expanded = $state(false);
	const listed = $derived(expanded ? situations : situations.slice(0, limit));

	const momentFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Paris',
	});

	const yearMomentFormat = new Intl.DateTimeFormat('fr-FR', {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Paris',
	});

	function moment(epochMs: number): string {
		return new Date(epochMs).getFullYear() === new Date().getFullYear()
			? momentFormat.format(epochMs)
			: yearMomentFormat.format(epochMs);
	}

	function validity(from: number | null, to: number | null): string {
		if (from === null) {
			return to === null ? '' : `Jusqu’au ${moment(to)}`;
		}
		return to === null ? `Depuis le ${moment(from)}` : `Du ${moment(from)} au ${moment(to)}`;
	}

	function toggle(id: string) {
		if (opened.has(id)) {
			opened.delete(id);
		} else {
			opened.add(id);
		}
	}
</script>

<ul class={className}>
	{#each listed as situation (situation.id)}
		{@const open = !compact || situation.text.length <= CLAMP_CHARS || opened.has(situation.id)}
		<li
			class={[
				'flex rounded-xl border border-amber-300 bg-amber-50',
				compact ? 'gap-2 px-2.5 py-2 text-xs' : 'gap-3 px-4 py-3 text-sm',
			]}
		>
			<TriangleAlert
				class={['shrink-0 text-amber-700', compact ? 'mt-px size-3.5' : 'mt-0.5 size-4']}
			/>
			<div class="min-w-0 flex-1">
				<p class="flex flex-wrap items-center gap-x-2 gap-y-1">
					{#if situation.title}
						<span class="font-semibold text-gray-900">{situation.title}</span>
					{/if}
					<span
						class={[
							'rounded-full px-2 py-0.5 text-xs font-medium',
							situation.active ? 'bg-amber-200 text-amber-900' : 'bg-white text-gray-700',
						]}>{situation.active ? 'En cours' : 'À venir'}</span
					>
					{#if situation.from !== null || situation.to !== null}
						<span class="text-xs text-gray-600">{validity(situation.from, situation.to)}</span>
					{/if}
				</p>
				{#if showLines && situation.lines && situation.lines.length > 0}
					<p class="mt-0.5 text-xs text-gray-600">
						{situation.lines.length > 1 ? 'Lignes' : 'Ligne'}
						{situation.lines.slice(0, MAX_LINES).join(', ')}{situation.lines.length > MAX_LINES
							? ` et ${situation.lines.length - MAX_LINES} autres`
							: ''}
					</p>
				{/if}
				{#if situation.text}
					<p
						class={[
							'mt-1 leading-relaxed whitespace-pre-line text-gray-800',
							!open && 'line-clamp-2',
						]}
					>
						{situation.text}
					</p>
					{#if compact && situation.text.length > CLAMP_CHARS}
						<button
							type="button"
							class="mt-0.5 inline-flex items-center gap-0.5 font-medium text-amber-900 underline-offset-2 hover:underline"
							aria-expanded={open}
							onclick={() => toggle(situation.id)}
						>
							{open ? 'Voir moins' : 'Voir plus'}
							<ChevronDown class={['size-3.5 transition-transform', open && 'rotate-180']} />
						</button>
					{/if}
				{/if}
			</div>
		</li>
	{/each}
	{#if listed.length < situations.length}
		<li>
			<button
				type="button"
				class="text-sm font-medium text-amber-900 underline-offset-2 hover:underline"
				onclick={() => (expanded = true)}
				>{situations.length - listed.length === 1
					? 'Voir l’autre perturbation'
					: `Voir les ${situations.length - listed.length} autres perturbations`}</button
			>
		</li>
	{/if}
</ul>
