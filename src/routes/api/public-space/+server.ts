import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { matchesEtag, pickEncoding } from '$lib/server/compressedBody';
import { getPublicSpaceMapBody } from '$lib/server/publicSpace';
import type { PublicSpaceMapScope } from '$lib/utils/publicSpace';

const SCOPES: readonly PublicSpaceMapScope[] = ['lyon', 'all'];

export const GET: RequestHandler = async ({ url, request }) => {
	const scope = (url.searchParams.get('scope') ?? 'all') as PublicSpaceMapScope;
	if (!SCOPES.includes(scope)) return json({ error: 'Unknown scope' }, { status: 400 });
	try {
		const { body, partial } = await getPublicSpaceMapBody(scope);
		const encoding = pickEncoding(request.headers.get('accept-encoding'));
		const etag = await body.etag(encoding);
		const headers: Record<string, string> = {
			'Cache-Control': partial ? 'no-store' : 'public, max-age=300, stale-while-revalidate=300',
			ETag: etag,
			Vary: 'Accept-Encoding',
		};
		if (matchesEtag(request.headers.get('if-none-match'), etag)) {
			return new Response(null, { status: 304, headers });
		}
		const bytes = (await body.bytes(encoding)) as Uint8Array<ArrayBuffer>;
		return new Response(bytes, {
			headers: {
				...headers,
				'Content-Type': 'application/json',
				...(encoding === 'identity' ? {} : { 'Content-Encoding': encoding }),
			},
		});
	} catch (error) {
		console.error('Error computing public space map data:', error);
		return json({ error: 'Failed to fetch data' }, { status: 500 });
	}
};
