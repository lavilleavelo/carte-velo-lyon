const LEAD_START_MS = 10_000;
const LEAD_MIN_MS = 2_000;
const LEAD_MAX_MS = 45_000;
const LEAD_DOWN_MS = 250;
const LEAD_DOWN_MAX_MS = 1_000;
const LEAD_SLACK_MS = 1_500;
const RETRIES_MS = [0, 5_000, 15_000];
const MIN_WAIT_MS = 3_000;
const STALLED_PERIODS = 4;
const MIN_BATCH = 20;

export function batchStamp(stamps: (string | null)[]): number | null {
	const counts = new Map<number, number>();
	for (const stamp of stamps) {
		const at = stamp === null ? NaN : Math.floor(Date.parse(stamp) / 1000);
		if (!Number.isNaN(at)) {
			counts.set(at, (counts.get(at) ?? 0) + 1);
		}
	}
	let latest: number | null = null;
	for (const [at, count] of counts) {
		const size = count + (counts.get(at - 1) ?? 0) + (counts.get(at + 1) ?? 0);
		if (size >= MIN_BATCH && size * 4 >= stamps.length && (latest === null || at > latest)) {
			latest = at;
		}
	}
	return latest === null ? null : latest * 1000;
}

export function createBatchSync(periodMs: number) {
	let batch = 0;
	let lead = LEAD_START_MS;
	let misses = 0;
	let polledAt = 0;
	let step = LEAD_DOWN_MS;
	return {
		next(now: number, stamp: number | null): { waitMs: number; retried: boolean } {
			const retried = misses % RETRIES_MS.length !== 0;
			const fresh = stamp !== null && stamp > batch + 1000;
			if (fresh) {
				const age = now - (stamp as number);
				if (batch > 0 && (stamp as number) - batch < periodMs * STALLED_PERIODS) {
					if (age <= lead + LEAD_SLACK_MS) {
						lead -= step;
						step = Math.min(LEAD_DOWN_MAX_MS, step * 1.5);
					} else if (misses > 0) {
						lead = age - (now - polledAt) / 2;
						step = LEAD_DOWN_MS;
					}
					lead = Math.min(LEAD_MAX_MS, Math.max(LEAD_MIN_MS, lead));
				}
				batch = stamp as number;
				misses = 0;
			} else {
				misses++;
			}
			polledAt = now;
			if (batch === 0 || now - batch > periodMs * STALLED_PERIODS) {
				return { waitMs: periodMs, retried };
			}
			const due =
				batch +
				periodMs * (1 + Math.floor(misses / RETRIES_MS.length)) +
				lead +
				RETRIES_MS[misses % RETRIES_MS.length];
			return { waitMs: Math.max(MIN_WAIT_MS, due - now), retried };
		},
	};
}
