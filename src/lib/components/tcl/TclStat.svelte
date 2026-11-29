<script lang="ts">
	type Delta = { text: string; tone: 'worse' | 'better' | 'same' };

	interface Props {
		label: string;
		value: string;
		period?: { label: string; color: string } | null;
		reference?: string | null;
		delta?: Delta | null;
		pending?: string | null;
		note?: string | null;
	}

	let {
		label,
		value,
		period = null,
		reference = null,
		delta = null,
		pending = null,
		note = null,
	}: Props = $props();

	const TONES = {
		worse: { class: 'bg-red-50 text-red-800', icon: '▲' },
		better: { class: 'bg-emerald-50 text-emerald-800', icon: '▼' },
		same: { class: 'bg-gray-100 text-gray-700', icon: '=' },
	};
</script>

<div class="flex flex-col rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
	<div class="text-sm font-medium text-gray-800">{label}</div>
	<div class="mt-1 flex flex-wrap items-baseline gap-x-2">
		<span class="text-2xl font-semibold text-gray-900 tabular-nums md:text-3xl">{value}</span>
		{#if period}
			<span class="inline-flex items-center gap-1 text-xs text-gray-600">
				<span class="size-2 rounded-[2px]" style:background={period.color}></span>
				{period.label}
			</span>
		{/if}
	</div>
	{#if delta}
		<div class="mt-2 text-xs text-gray-700">
			<span
				class={[
					'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium tabular-nums',
					TONES[delta.tone].class,
				]}
			>
				<span aria-hidden="true">{TONES[delta.tone].icon}</span>
				{delta.text}
			</span>
			{#if reference !== null}
				<span class="ml-1 whitespace-nowrap"
					>avant : <span class="tabular-nums">{reference}</span></span
				>
			{/if}
		</div>
	{:else if pending}
		<div class="mt-2 rounded border border-dashed border-gray-300 px-2 py-1 text-xs text-gray-600">
			{pending}
		</div>
	{/if}
	{#if note}
		<div class="mt-2 text-xs leading-snug text-gray-500">{note}</div>
	{/if}
</div>
