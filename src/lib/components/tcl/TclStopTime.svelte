<script lang="ts">
	import type { StopTime } from './stopTimes';

	interface Props {
		time: StopTime | null;
	}

	let { time }: Props = $props();
</script>

{#if time}
	<dd class="col-span-2 flex flex-wrap justify-end gap-x-1 text-gray-500 tabular-nums">
		<span>prévu&nbsp;{time.planned}</span>
		{#if time.estimate}
			<span aria-hidden="true">→</span>
			<span class={['font-medium', time.tone]}><span class="sr-only">, </span>{time.estimate}</span>
		{/if}
	</dd>
{/if}
