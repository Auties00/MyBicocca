import type { LabBuilding } from './building.ts';
import { ANNOUNCEMENT_IMAGES } from './protocol.ts';
import type { LabRegistry } from './registry.ts';

export interface Env {
	ASSETS: Fetcher;
	FILES: R2Bucket;
	BUILDINGS: DurableObjectNamespace<LabBuilding>;
	REGISTRY: DurableObjectNamespace<LabRegistry>;
	/** The web Lab's host, behind Cloudflare Access. */
	ADMIN_HOST: string;
	/** The host phones and labtools use, with a token each. */
	API_HOST: string;
	/** The web app, the only site that may read the announcement. */
	WEB_ORIGIN: string;
	/** On localhost only: where the announcement and its images are instead of on API_HOST. */
	PUBLIC_URL?: string;
	/** The buildings that exist, separated by commas. */
	LAB_BUILDINGS: string;
	/** `https://<team>.cloudflareaccess.com`. */
	ACCESS_TEAM_DOMAIN?: string;
	/** The Access application's audience tag. */
	ACCESS_AUD?: string;
	/** Emails of the admins there always are, separated by commas; they choose the others. */
	LAB_EDITORS?: string;
	/** Where the checks page and the previews of every pull request are. */
	CI_PAGES?: string;
	/** Where the apps' usage data is, and a token that may only read it. */
	CLOUDFLARE_ACCOUNT_ID?: string;
	CLOUDFLARE_ANALYTICS_TOKEN?: string;
	/** The JSON key of a Google service account that reads crashes and changes the announcement. */
	FIREBASE_KEY?: string;
	/** The ids of the apps in Firebase whose crashes are shown, separated by commas. */
	FIREBASE_APPS?: string;
	/** On localhost only: who is signed in, without Access. */
	LAB_DEV_USER?: string;
	/** Where the data is kept; unset where the local runtime can't place it. */
	JURISDICTION?: string;
}

export const listed = (csv: string | undefined) =>
	(csv ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);

export const publicUrl = (env: Env) => env.PUBLIC_URL ?? `https://${env.API_HOST}`;
export const imageUrl = (env: Env, sha: string) => publicUrl(env) + ANNOUNCEMENT_IMAGES + sha;

export const buildings = (env: Env) => listed(env.LAB_BUILDINGS);
export const fixedAdmins = (env: Env) => listed(env.LAB_EDITORS).map((e) => e.toLowerCase());

function placed<T extends Rpc.DurableObjectBranded | undefined>(
	namespace: DurableObjectNamespace<T>,
	env: Env
): DurableObjectNamespace<T> {
	return env.JURISDICTION
		? namespace.jurisdiction(env.JURISDICTION as DurableObjectJurisdiction)
		: namespace;
}

export function buildingStub(env: Env, building: string) {
	const namespace = placed(env.BUILDINGS, env);
	return namespace.get(namespace.idFromName(building));
}

export function registryStub(env: Env) {
	const namespace = placed(env.REGISTRY, env);
	return namespace.get(namespace.idFromName('registry'));
}
