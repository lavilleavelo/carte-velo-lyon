import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const BASE = '/transports-en-commun';

export const GET: RequestHandler = ({ params, url }) => {
	const rest = params.rest.replace(/\/+$/, '');
	const path = rest === '' ? `${BASE}/suivi-retard` : rest === 'direct' ? BASE : `${BASE}/${rest}`;
	redirect(301, `${path}${url.search}`);
};
