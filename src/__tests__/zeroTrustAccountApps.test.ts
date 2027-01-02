// DRK-3126 (added in the Build): an account tunnel app still receives the account's Access policies
import { VAULT, deploy, ofType, resetCloud } from './harness';
import { CloudflareZeroTrustAccount } from '../index';

beforeEach(resetCloud);

const POLICY = 'cloudflare:index/zeroTrustAccessPolicy:ZeroTrustAccessPolicy';
const ACCESS_APP = 'cloudflare:index/zeroTrustAccessApplication:ZeroTrustAccessApplication';

it('a tunnel app that asks for device posture, SSO and groups gets those three policies, in that order', async () => {
  const d = await deploy(
    (opts) =>
      new CloudflareZeroTrustAccount(
        'drunk-prod',
        {
          organization: { name: 'drunk' },
          enableAzIdentity: true,
          enableDeviceIntuneIntegration: true,
          vaultInfo: VAULT,
          deviceProfiles: { localIncludesIpAddressSpaces: ['192.168.1.0/24'] },
          tunnels: [
            {
              name: 'app',
              applications: [
                {
                  name: 'Web',
                  publicHostNames: [{ fqdn: 'web.drunkcoding.net', protocol: 'http', ipAddress: '10.0.0.5' }],
                  policies: { requiredSso: true, requiredDevicePosture: true, groupIds: ['group-0001'] },
                },
              ],
            },
          ],
        },
        opts,
      ),
  );

  expect(d.error).toBeUndefined();
  expect(d.failures).toEqual([]);
  const policyId = (name: string) => ofType(d, POLICY).find((p) => p.name === name)?.id;
  const app = ofType(d, ACCESS_APP).find((a) => a.name === 'drunk-prod-web-private-app');
  expect(policyId('drunk-prod-device-posture-policy')).toBeDefined();
  expect(app?.inputs.policies).toEqual([
    { id: policyId('drunk-prod-device-posture-policy') },
    { id: policyId('drunk-prod-sso-policy') },
    { id: policyId('drunk-prod-web-group-policy') },
  ]);
});
