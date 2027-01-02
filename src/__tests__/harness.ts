/**
 * Shared acceptance-test harness: a fake Pulumi engine, a fake Cloudflare REST API and log capture.
 * Import it BEFORE anything from `src/`: the mocks must be in place when the package modules load.
 * It uses no jest API, so the child-process runner in `support/` loads it too.
 */
import * as pulumi from '@pulumi/pulumi';

export const STACK = 'unittest';
export const ACCOUNT_ID = 'acc-0001';
export const ZONE_ID = 'zone-0001';
export const ZONE_NAME = 'drunkcoding.net';
export const ACCOUNT_TOKEN_TYPE = 'cloudflare:index/accountToken:AccountToken';
export const USER_TOKEN_TYPE = 'cloudflare:index/apiToken:ApiToken';
export const ZONE_COMPONENT_TYPE = 'drunk:cloudflare:CloudflareZone';
export const ZERO_TRUST_COMPONENT_TYPE = 'drunk:cloudflare:CloudflareAccount';
export const DYNAMIC_TYPE = 'pulumi-nodejs:dynamic:Resource';
const PERMISSION_GROUPS_INVOKE =
  'cloudflare:index/getAccountApiTokenPermissionGroupsList:getAccountApiTokenPermissionGroupsList';

export const VAULT = {
  resourceName: 'kv-drunk-prod',
  resourceGroupName: 'rg-drunk-prod',
  id: '/subscriptions/0000/resourceGroups/rg-drunk-prod/providers/Microsoft.KeyVault/vaults/kv-drunk-prod',
};

export const ZONE_SCOPE = 'com.cloudflare.api.account.zone';
export const ACCOUNT_SCOPE = 'com.cloudflare.api.account';

export interface PermissionGroup {
  id: string;
  name: string;
  scopes: string[];
}

/** What the fake Cloudflare account offers. Ids are literals the tests assert against. */
export const PERMISSION_CATALOGUE: readonly PermissionGroup[] = [
  { id: 'pg-zone-read', name: 'Zone Read', scopes: [ZONE_SCOPE] },
  { id: 'pg-zone-settings-read', name: 'Zone Settings Read', scopes: [ZONE_SCOPE] },
  { id: 'pg-dns-read', name: 'DNS Read', scopes: [ZONE_SCOPE] },
  { id: 'pg-ssl-read', name: 'SSL and Certificates Read', scopes: [ZONE_SCOPE] },
  { id: 'pg-zone-waf-read', name: 'Zone WAF Read', scopes: [ZONE_SCOPE] },
  { id: 'pg-firewall-read', name: 'Firewall Services Read', scopes: [ZONE_SCOPE] },
  { id: 'pg-analytics-read', name: 'Analytics Read', scopes: [ZONE_SCOPE] },
  { id: 'pg-zone-logs-read', name: 'Logs Read', scopes: [ZONE_SCOPE] },
  { id: 'pg-account-settings-read', name: 'Account Settings Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-account-waf-read', name: 'Account WAF Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-account-rulesets-read', name: 'Account Rulesets Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-account-analytics-read', name: 'Account Analytics Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-account-logs-read', name: 'Logs Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-zero-trust-read', name: 'Zero Trust Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-access-apps-read', name: 'Access: Apps Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-access-policies-read', name: 'Access: Policies Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-access-audit-logs-read', name: 'Access: Audit Logs Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-tunnel-read', name: 'Cloudflare Tunnel Read', scopes: [ACCOUNT_SCOPE] },
  // Offered by Cloudflare, never wanted on a read-only token.
  { id: 'pg-zone-edit', name: 'Zone Edit', scopes: [ZONE_SCOPE] },
  { id: 'pg-dns-write', name: 'DNS Write', scopes: [ZONE_SCOPE] },
  { id: 'pg-logs-edit', name: 'Logs Edit', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-account-settings-write', name: 'Account Settings Write', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-zero-trust-pii-read', name: 'Zero Trust: PII Read', scopes: [ACCOUNT_SCOPE] },
  { id: 'pg-access-keys-read', name: 'Access: Keys Read', scopes: [ACCOUNT_SCOPE] },
];

export interface RegisteredResource {
  type: string;
  name: string;
  id: string;
  inputs: Record<string, any>;
  outputs: Record<string, any>;
  /** `type::name` of the parent resource, or undefined for a top-level resource. */
  parent?: string;
}

export interface ApiCall {
  method: string;
  url: string;
  body?: any;
}

/** A call to the Cloudflare SDK client: `path` as written in the code, e.g. `zeroTrust.gateway.rules.list`. */
export interface SdkCall {
  path: string;
  args: any[];
}

/** A Zero Trust Gateway rule as the fake Cloudflare account stores it. */
export interface FakeGatewayRule {
  id: string;
  name: string;
  filters?: string[];
  [field: string]: unknown;
}

type DynamicProvider = pulumi.dynamic.ResourceProvider;

interface EngineState {
  id: string;
  inputs: Record<string, any>;
  outputs: Record<string, any>;
  provider?: DynamicProvider;
}

// ---- fake engine state (reset per test) --------------------------------------------------
let engineState = new Map<string, EngineState>();
let optionsByKey = new Map<string, pulumi.ResourceOptions>();
let parentByKey = new Map<string, string | undefined>();
let registered: RegisteredResource[] = [];
let captured: pulumi.Resource[] = [];
let catalogue: PermissionGroup[] = [...PERMISSION_CATALOGUE];
let permissionGroupsFailure: string | undefined;
let apiCalls: ApiCall[] = [];
let apiFailures: Array<{ method: string; url: RegExp; message: string }> = [];
let sdkCalls: SdkCall[] = [];
let sdkFailures: Array<{ path: string; status: number; id?: string }> = [];
let gatewayRules: FakeGatewayRule[] = [];
let certificateStatus: Record<string, string> = {};
let logLines: string[] = [];
let sequence = 0;
let tokensCreated = 0;

const keyOf = (type: string, name: string) => `${type}::${name}`;

// ---- dynamic providers: keep the provider object instead of serialising its closure ----------
const providers = new Map<string, DynamicProvider>();
// eslint-disable-next-line @typescript-eslint/no-require-imports
const closure = require('@pulumi/pulumi/runtime/closure/serializeClosure');
closure.serializeFunction = async (fn: () => DynamicProvider) => {
  const handle = `provider#${providers.size + 1}`;
  providers.set(handle, fn());
  return { text: handle, containsSecrets: false };
};

// Only this package's own providers run (against the fake API); third-party ones, such as
// the Azure Key Vault secret writer, are recorded with their inputs as outputs.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const isOwnProvider = (p: DynamicProvider) => p instanceof require('../base/BaseProvider').BaseProvider;

/** The engine sees secrets in plain text; unwrap Pulumi's secret envelopes. */
const unwrapSecrets = (v: any): any => {
  if (Array.isArray(v)) return v.map(unwrapSecrets);
  if (v === null || typeof v !== 'object') return v;
  if (v[pulumi.runtime.specialSigKey] === pulumi.runtime.specialSecretSig) return unwrapSecrets(v.value);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrapSecrets(x)]));
};

const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

async function applyDynamic(prev: EngineState | undefined, provider: DynamicProvider, news: Record<string, any>) {
  if (!prev) {
    const r = await provider.create(news);
    return { id: r.id, outputs: r.outs ?? {} };
  }
  const diff = provider.diff ? await provider.diff(prev.id, prev.outputs, news) : { changes: changed(prev.inputs, news) };
  if (!diff.changes) return { id: prev.id, outputs: prev.outputs };
  if (diff.replaces?.length) {
    const r = await provider.create(news);
    return { id: r.id, outputs: r.outs ?? {} };
  }
  // As the Pulumi SDK does (cmd/dynamic-provider `update`): with no `update`, the new inputs are saved as the
  // outputs and the provider is not called.
  const r = provider.update ? await provider.update(prev.id, prev.outputs, news) : undefined;
  return { id: prev.id, outputs: r?.outs ?? news };
}

function applyCustom(prev: EngineState | undefined, key: string, type: string, inputs: Record<string, any>) {
  const replaceOn = optionsByKey.get(key)?.replaceOnChanges ?? [];
  const replace = !prev || replaceOn.some((p) => changed(prev.inputs[p], inputs[p]));
  if (!replace) return { id: prev!.id, outputs: { ...prev!.outputs, ...inputs } };
  sequence++;
  let generated: Record<string, string> = {};
  if (type === ACCOUNT_TOKEN_TYPE) generated = { value: tokenValue(++tokensCreated) };
  else if (type.startsWith('random:')) generated = { result: `random-value-${sequence}` };
  return { id: `id-${sequence}`, outputs: { ...inputs, ...generated } };
}

/** The secret Cloudflare returns for the n-th token the fake engine creates. */
export const tokenValue = (n: number) => `cf-secret-token-value-${n}`;

pulumi.runtime.setMocks(
  {
    newResource: async (args) => {
      const key = keyOf(args.type, args.name);
      const prev = engineState.get(key);
      const { __provider, ...inputs } = unwrapSecrets(args.inputs ?? {});
      const provider = __provider ? providers.get(__provider) : undefined;
      const result =
        provider && isOwnProvider(provider)
          ? await applyDynamic(prev, provider, inputs)
          : applyCustom(prev, key, args.type, inputs);
      engineState.set(key, {
        id: result.id,
        inputs,
        outputs: result.outputs,
        provider: provider && isOwnProvider(provider) ? provider : undefined,
      });
      registered.push({ type: args.type, name: args.name, id: result.id, inputs, outputs: result.outputs });
      return { id: result.id, state: result.outputs };
    },
    call: (args) => {
      if (args.token !== PERMISSION_GROUPS_INVOKE) return args.inputs;
      if (permissionGroupsFailure) throw new Error(permissionGroupsFailure);
      const { name, scope } = args.inputs ?? {};
      const results = catalogue.filter((g) => (!name || g.name === name) && (!scope || g.scopes.includes(scope)));
      return { ...args.inputs, results };
    },
  },
  'drunk-cloudflare',
  STACK,
  false,
);

// ---- fake Cloudflare REST API (global fetch) ---------------------------------------------
export const TUNNEL_TOKEN = 'cf-tunnel-token-value';

/** A DNS record as the fake Cloudflare zone stores it: `name` is the full name, as Cloudflare returns it. */
export interface FakeDnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  [field: string]: unknown;
}

let zoneNames: Record<string, string> = { [ZONE_ID]: ZONE_NAME };
let dnsStore = new Map<string, FakeDnsRecord[]>();

/** Cloudflare stores a relative name (`api`, `@`) as the full name in the zone. */
const fullName = (name: string, zone: string) => {
  const n = name.toLowerCase().replace(/\.$/, '');
  if (n === '@' || n === zone) return zone;
  return n.endsWith(`.${zone}`) ? n : `${n}.${zone}`;
};

type ApiAnswer = { status: number; result?: unknown; error?: string };

/** The zone (`GET /zones/<id>`) and its DNS records (`/zones/<id>/dns_records[/<record id>]`). */
const dnsAnswer = (call: ApiCall): ApiAnswer | undefined => {
  const url = new URL(call.url);
  const m = /\/zones\/([^/]+)(\/dns_records(?:\/([^/]+))?)?$/.exec(url.pathname);
  if (!m) return undefined;
  const [, zoneId, dns, recordId] = m;
  const zone = zoneNames[zoneId];
  if (!zone) return { status: 404, error: `zone ${zoneId} not found` };
  if (!dns) return call.method === 'GET' ? { status: 200, result: { id: zoneId, name: zone } } : undefined;

  const records = dnsStore.get(zoneId) ?? [];
  dnsStore.set(zoneId, records);
  const index = records.findIndex((r) => r.id === recordId);
  switch (call.method) {
    case 'GET': {
      const perPage = Number(url.searchParams.get('per_page') ?? 100);
      const page = Number(url.searchParams.get('page') ?? 1);
      return { status: 200, result: records.slice((page - 1) * perPage, page * perPage) };
    }
    case 'POST': {
      const record = { ...call.body, id: `api-${apiCalls.length}`, name: fullName(call.body.name, zone) };
      const same = (r: FakeDnsRecord) => r.type === record.type && r.name === record.name && r.content === record.content;
      if (records.some(same)) return { status: 400, error: 'An identical record already exists.' };
      records.push(record);
      return { status: 200, result: record };
    }
    case 'PUT': {
      if (index < 0) return { status: 404, error: `record ${recordId} not found` };
      records[index] = { ...call.body, id: recordId, name: fullName(call.body.name, zone) };
      return { status: 200, result: records[index] };
    }
    case 'DELETE': {
      if (index < 0) return { status: 404, error: `record ${recordId} not found` };
      records.splice(index, 1);
      return { status: 200, result: { id: recordId } };
    }
  }
  return undefined;
};

const apiAnswer = (call: ApiCall): ApiAnswer => {
  const failure = apiFailures.find((f) => f.method === call.method && f.url.test(call.url));
  if (failure) return { status: 400, error: failure.message };
  const dns = dnsAnswer(call);
  if (dns) return dns;
  if (/\/cfd_tunnel\/[^/]+\/token$/.test(call.url)) return { status: 200, result: TUNNEL_TOKEN };
  if (call.method === 'GET') return { status: 200, result: [] };
  return { status: 200, result: { id: `api-${apiCalls.length}`, ...(call.body ?? {}) } };
};

globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const call: ApiCall = {
    method: init?.method ?? 'GET',
    url: String(input),
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  };
  apiCalls.push(call);
  const { status, result, error } = apiAnswer(call);
  const payload = error
    ? JSON.stringify({ success: false, errors: [{ code: 1000, message: error }], messages: [], result: null })
    : JSON.stringify({ success: true, errors: [], messages: [], result });
  return new Response(payload, { status, headers: { 'Content-Type': 'application/json' } });
}) as typeof fetch;

// ---- fake Cloudflare SDK client: records every call; Gateway rules and certificates are stored ----
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { APIError } = require('cloudflare') as typeof import('cloudflare');
const sdkError = (status: number, message: string) => APIError.generate(status, { message }, undefined, new Headers());

const ruleAt = (id: string) => {
  const index = gatewayRules.findIndex((r) => r.id === id);
  if (index < 0) throw sdkError(404, `rule ${id} not found`);
  return index;
};
const withoutAccount = ({ account_id: _, ...rest }: Record<string, any>) => rest;

/** The stored answers; any other call answers with a plain object. */
const sdkAnswers: Record<string, (...args: any[]) => unknown> = {
  'zeroTrust.gateway.rules.list': () => ({ result: gatewayRules.map((r) => ({ ...r })) }),
  'zeroTrust.gateway.rules.create': (body) => {
    const rule = { ...withoutAccount(body), id: `rule-${++sequence}` } as FakeGatewayRule;
    gatewayRules.push(rule);
    return { ...rule };
  },
  'zeroTrust.gateway.rules.update': (id, body) => {
    gatewayRules[ruleAt(id)] = { ...withoutAccount(body), id } as FakeGatewayRule;
    return { ...gatewayRules[ruleAt(id)] };
  },
  'zeroTrust.gateway.rules.delete': (id) => ({ id: gatewayRules.splice(ruleAt(id), 1)[0].id }),
  'zeroTrust.gateway.certificates.get': (id) => ({ id, binding_status: certificateStatus[id] ?? 'available' }),
  'zeroTrust.gateway.certificates.activate': (id) => {
    if (!(id in certificateStatus)) return { id, binding_status: 'available' };
    certificateStatus[id] = 'pending_deployment';
    return { id, binding_status: certificateStatus[id] };
  },
};

const fakeSdk = (path: string[] = []): any =>
  new Proxy(function () {}, {
    get: (_t, prop) => (prop === 'then' ? undefined : fakeSdk([...path, String(prop)])),
    apply: async (_t, _this, args: any[]) => {
      const call = { path: path.join('.'), args };
      sdkCalls.push(call);
      const failure = sdkFailures.find((f) => f.path === call.path && (f.id === undefined || f.id === args[0]));
      if (failure) throw sdkError(failure.status, `${call.path} failed`);
      return sdkAnswers[call.path]?.(...args) ?? { id: `sdk-${++sequence}`, binding_status: 'available' };
    },
  });
const fakeClient = async () => fakeSdk();
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('../base/helpers').getCloudflareClient = fakeClient;
} catch {
  // tsx (the child-process runner) exports read-only bindings: handled below.
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
if (require('../base/helpers').getCloudflareClient !== fakeClient) {
  // The binding did not take (tsx): `import('cloudflare')` in src/base loads the fake instead.
  const FAKE = 'drunk.test.fakeCloudflare';
  (globalThis as any)[Symbol.for(FAKE)] = fakeSdk;
  const fakeModule = `data:text/javascript,export default function () { return globalThis[Symbol.for('${FAKE}')](); }`;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require('node:module') as typeof import('node:module')).registerHooks({
    resolve: (specifier, context, next) =>
      specifier === 'cloudflare' && /\/src\/base\//.test(context.parentURL ?? '')
        ? { url: fakeModule, shortCircuit: true }
        : next(specifier, context),
  });
}

// ---- log capture: pulumi.log and console ------------------------------------------------
const record =
  (target: Record<string, any>, method: string) =>
  (...args: unknown[]) => {
    logLines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    return target[`__original_${method}`]?.(...args);
  };
for (const [target, methods] of [
  [pulumi.log as Record<string, any>, ['debug', 'info', 'warn', 'error']],
  [console as Record<string, any>, ['debug', 'info', 'log', 'warn', 'error']],
] as const) {
  for (const m of methods) {
    target[`__original_${m}`] = target[m];
    target[m] = record(target, m);
  }
}

// ---- test API -----------------------------------------------------------------------------

/** Forget every deployment: a fresh account, a fresh stack. */
export function resetCloud(): void {
  engineState = new Map();
  optionsByKey = new Map();
  parentByKey = new Map();
  registered = [];
  captured = [];
  catalogue = [...PERMISSION_CATALOGUE];
  permissionGroupsFailure = undefined;
  apiCalls = [];
  apiFailures = [];
  logLines = [];
  sequence = 0;
  tokensCreated = 0;
  zoneNames = { [ZONE_ID]: ZONE_NAME };
  dnsStore = new Map();
  sdkCalls = [];
  sdkFailures = [];
  gatewayRules = [];
  certificateStatus = {};
}

/** Gateway rules that already exist in the account, in the order Cloudflare lists them. */
export function seedGatewayRules(rules: FakeGatewayRule[]): void {
  gatewayRules.push(...rules.map((r) => ({ ...r })));
}

/** The Gateway rules the account holds now. */
export const gatewayRulesIn = (): FakeGatewayRule[] => gatewayRules.map((r) => ({ ...r }));

/** The certificate `id` exists with this `binding_status`; activating it moves it to `pending_deployment`. */
export function seedCertificate(id: string, bindingStatus: string): void {
  certificateStatus[id] = bindingStatus;
}

/** Every SDK call to `path` (for the object `id` only, when given) fails with an `APIError` of this HTTP status. */
export function failSdk(path: string, status: number, id?: string): void {
  sdkFailures.push({ path, status, id });
}

/** Stops every failure injected with `failApi` and `failSdk`. */
export function clearFailures(): void {
  apiFailures = [];
  sdkFailures = [];
}

/** REST calls made since the last `deploy`/`destroy` started (for a helper called outside a deployment). */
export const apiCallsSoFar = (): ApiCall[] => [...apiCalls];

/** The fake account also holds the zone `id` named `name`. */
export function addZone(id: string, name: string): void {
  zoneNames[id] = name;
}

/** DNS records that already exist in a zone, in the order Cloudflare lists them. */
export function seedDnsRecords(zoneId: string, records: FakeDnsRecord[]): void {
  dnsStore.set(zoneId, [...(dnsStore.get(zoneId) ?? []), ...records]);
}

/** The DNS records a zone holds now. */
export const dnsRecordsIn = (zoneId: string): FakeDnsRecord[] => [...(dnsStore.get(zoneId) ?? [])];

/** Every REST call with this method whose URL matches `url` fails with `message`. */
export function failApi(method: string, url: RegExp, message: string): void {
  apiFailures.push({ method, url, message });
}

/** Cloudflare stops offering a permission group (at every scope, or one). */
export function withdrawPermission(name: string, scope?: string): void {
  catalogue = catalogue.filter((g) => g.name !== name || (scope !== undefined && !g.scopes.includes(scope)));
}

/** The permission-groups lookup itself fails. */
export function failPermissionLookup(message: string): void {
  permissionGroupsFailure = message;
}

export interface Deployment<T> {
  result?: T;
  error?: unknown;
  /** Resources the engine created or updated in this deployment. */
  resources: RegisteredResource[];
  /** Calls made to the Cloudflare REST API in this deployment. */
  apiCalls: ApiCall[];
  /** Calls made to the Cloudflare SDK client in this deployment. */
  sdkCalls: SdkCall[];
  /** Every log line written in this deployment. */
  logs: string[];
  /** Registration errors: what a real `pulumi up` would report as a failed deployment. */
  failures: string[];
  /** `type::name` of each resource the last deployment had and this one dropped, which the engine deletes. */
  deleted: string[];
  /** Dropped resources with `retainOnDelete`: the engine forgets them without deleting them. */
  retained: string[];
}

const outputsOf = (r: pulumi.Resource) =>
  Object.values(r).filter((v): v is pulumi.Output<unknown> => pulumi.Output.isInstance(v));

/** Runs one `pulumi up`. `build` receives the options to pass to the component under test. */
export async function deploy<T>(build: (opts: pulumi.ComponentResourceOptions) => T): Promise<Deployment<T>> {
  registered = [];
  captured = [];
  apiCalls = [];
  sdkCalls = [];
  logLines = [];
  const opts: pulumi.ComponentResourceOptions = {
    transformations: [
      (a) => {
        captured.push(a.resource);
        optionsByKey.set(keyOf(a.type, a.name), a.opts);
        const p = a.opts.parent as any;
        parentByKey.set(keyOf(a.type, a.name), p ? keyOf(p.__pulumiType, p.__name) : undefined);
        return undefined;
      },
    ],
  };

  const deployment: Deployment<T> = {
    resources: [],
    apiCalls: [],
    sdkCalls: [],
    logs: [],
    failures: [],
    deleted: [],
    retained: [],
  };
  try {
    deployment.result = build(opts);
  } catch (e) {
    deployment.error = e;
  }

  // Wait until every resource - including ones created inside applies - has settled.
  let seen = -1;
  while (seen !== captured.length) {
    seen = captured.length;
    const settled = await Promise.allSettled(
      captured.flatMap(outputsOf).map((o) => (o as any).promise() as Promise<unknown>),
    );
    for (const s of settled) if (s.status === 'rejected') deployment.failures.push(String(s.reason?.message ?? s.reason));
    await new Promise((r) => setImmediate(r));
  }

  deployment.resources = registered.map((r) => ({ ...r, parent: parentByKey.get(keyOf(r.type, r.name)) }));
  // A successful deployment removes from the stack what the program no longer declares (a failed one keeps it).
  if (deployment.error === undefined && deployment.failures.length === 0) {
    const kept = new Set(registered.map((r) => keyOf(r.type, r.name)));
    for (const key of [...engineState.keys()].filter((k) => !kept.has(k))) {
      (optionsByKey.get(key)?.retainOnDelete ? deployment.retained : deployment.deleted).push(key);
      engineState.delete(key);
    }
  }
  deployment.apiCalls = [...apiCalls];
  deployment.sdkCalls = [...sdkCalls];
  deployment.logs = [...logLines];
  deployment.failures = [...new Set(deployment.failures)];
  return deployment;
}

/** Runs one `pulumi destroy`: this package's own providers delete what they manage. */
export async function destroy(): Promise<{ apiCalls: ApiCall[]; sdkCalls: SdkCall[]; errors: unknown[] }> {
  apiCalls = [];
  sdkCalls = [];
  const errors: unknown[] = [];
  for (const s of engineState.values()) await s.provider?.delete?.(s.id, s.outputs).catch((e) => errors.push(e));
  engineState = new Map();
  return { apiCalls: [...apiCalls], sdkCalls: [...sdkCalls], errors };
}

/** Resolves every Output nested in a value (e.g. a component's `getOutputs()`). */
export function resolveAll<T>(value: T): Promise<pulumi.Unwrap<T>> {
  return new Promise((resolve) => pulumi.output(value).apply((v) => resolve(v as pulumi.Unwrap<T>)));
}

/** Every component resource created in the last deployment that exposes `getOutputs()`. */
export function componentsWithOutputs(): Array<{ getOutputs(): unknown }> {
  return captured.filter((r) => typeof (r as any).getOutputs === 'function') as any;
}

export const ofType = (d: Deployment<unknown>, type: string) => d.resources.filter((r) => r.type === type);

/** The options a resource was last declared with. */
export const optionsOf = (type: string, name: string) => optionsByKey.get(keyOf(type, name));

/** The Key Vault secrets written in a deployment (Azure Key Vault secret writer's inputs). */
export const vaultSecretsOf = (d: Deployment<unknown>) =>
  d.resources
    .filter((r) => r.type === DYNAMIC_TYPE && 'vaultName' in r.inputs && 'value' in r.inputs)
    .map((r) => ({ vaultName: r.inputs.vaultName, name: r.inputs.name, value: r.inputs.value }));

export const permissionName = (id: string) => PERMISSION_CATALOGUE.find((g) => g.id === id)?.name;

/** DNS records the fake Cloudflare API was asked to create, with the name of their zone. */
export const dnsRecordsCreated = (d: Deployment<unknown>) =>
  d.apiCalls
    .filter((c) => c.method === 'POST' && /\/zones\/[^/]+\/dns_records$/.test(c.url))
    .map((c) => ({ zone: zoneNames[c.url.split('/zones/')[1].split('/')[0]], name: c.body.name as string }));

/**
 * Runs `support/<script>` in its own Node process and returns what it printed after `RESULT:`.
 * A failed resource registration is an unhandled rejection Pulumi never exposes (a real
 * `pulumi up` reports it as a failed deployment); only a separate process can observe it.
 */
export function runInOwnProcess<T>(script: string, ...args: string[]): T {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('node:path') as typeof import('node:path');
  const r = spawnSync(process.execPath, ['--import', 'tsx', path.join(__dirname, 'support', script), ...args], {
    cwd: path.join(__dirname, '..', '..'),
    env: {
      ...process.env,
      CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
      CLOUDFLARE_API_TOKEN: 'deploy-token-for-tests',
      CLOUDFLARE_ZONE_ID: ZONE_ID,
    },
    encoding: 'utf8',
    timeout: 60_000,
  });
  const line = r.stdout?.split('\n').find((l) => l.startsWith('RESULT:'));
  if (!line) throw new Error(`${script} printed no result (exit ${r.status}):\n${r.stderr}`);
  return JSON.parse(line.slice('RESULT:'.length)) as T;
}
