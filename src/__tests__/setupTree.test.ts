// Additions to the frozen ATs: where each part sits in the resource tree, and the default expiry's exact format.
import * as pulumi from '@pulumi/pulumi';
import { ACCOUNT_TOKEN_TYPE, VAULT, componentsWithOutputs, deploy, ofType, resetCloud } from './harness';
import { CloudflareSetup } from '../index';

beforeEach(resetCloud);
afterEach(() => jest.useRealTimers());

const urnOf = (r: unknown) => new Promise<string>((resolve) => (r as pulumi.Resource).urn.apply((u) => resolve(u)));

// The fake engine's URN carries the type of the immediate parent only: `<parent type>$<type>::<name>`.
it('creates every part under the setup, and the token secret under the token part', async () => {
  await deploy(
    (opts) => new CloudflareSetup('drunk-prod', { zone: {}, zeroTrust: {}, readOnlyToken: {}, vaultInfo: VAULT }, opts),
  );

  const urns = await Promise.all(componentsWithOutputs().map(urnOf));
  expect(urns.map((u) => u.split('::').slice(2).join('::')).sort()).toEqual([
    'drunk:cloudflare:CloudflareReadOnlyToken$drunk:azure:VaultSecret::cloudflare-readonly-token',
    'drunk:cloudflare:CloudflareSetup$drunk:cloudflare:CloudflareAccount::drunk-prod',
    'drunk:cloudflare:CloudflareSetup$drunk:cloudflare:CloudflareReadOnlyToken::drunk-prod-readonly',
    'drunk:cloudflare:CloudflareSetup$drunk:cloudflare:CloudflareZone::drunk-prod',
    'drunk:cloudflare:CloudflareSetup::drunk-prod',
  ]);
});

it('stamps the default expiry as an RFC 3339 date without milliseconds', async () => {
  jest.useFakeTimers({
    now: new Date('2027-01-10T08:30:15.123Z'),
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'queueMicrotask'],
  });
  const d = await deploy((opts) => new CloudflareSetup('drunk-prod', { readOnlyToken: {}, vaultInfo: VAULT }, opts));

  expect(ofType(d, ACCOUNT_TOKEN_TYPE).map((t) => t.inputs.expiresOn)).toEqual(['2028-01-10T08:30:15Z']);
});

it('names the token as given instead of "<setup name>-readonly"', async () => {
  const d = await deploy(
    (opts) => new CloudflareSetup('drunk-prod', { readOnlyToken: { name: 'ai-monitor' }, vaultInfo: VAULT }, opts),
  );

  expect(ofType(d, ACCOUNT_TOKEN_TYPE).map((t) => t.inputs.name)).toEqual(['ai-monitor']);
});
