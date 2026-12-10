<script lang="ts">
	import { resolve } from '$app/paths';

	interface Props {
		line: string;
		label?: string;
		color: string;
		text: string;
		link?: boolean;
		class?: string;
	}

	let {
		line,
		label = line,
		color,
		text,
		link = false,
		class: className = 'px-1.5 py-0.5 text-xs',
	}: Props = $props();
</script>

{#if link}
	<a
		href={resolve('/transports-en-commun/lignes/[ligne]', { ligne: line })}
		class={[
			'inline-block shrink-0 rounded text-center font-bold whitespace-nowrap inset-ring inset-ring-black/10 hover:brightness-110 focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-1 focus-visible:outline-none',
			className,
		]}
		style:background={color}
		style:color={text}
		aria-label={`Ligne ${label}`}>{label}</a
	>
{:else}
	<span
		class={[
			'inline-block shrink-0 rounded text-center font-bold whitespace-nowrap inset-ring inset-ring-black/10',
			className,
		]}
		style:background={color}
		style:color={text}>{label}</span
	>
{/if}
