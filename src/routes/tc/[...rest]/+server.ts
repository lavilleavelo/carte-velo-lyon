import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, url }) => {
	const rest = params.rest.replace(/\/+$/, '');
	redirect(302, `/transports-en-commun${rest ? `/${rest}` : ''}${url.search}`);
};
