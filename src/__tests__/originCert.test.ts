// Reproduction for DRK-3077: an origin certificate belongs to a domain only when one of its hostnames is exactly the
// domain or exactly its wildcard, and a zone with no such certificate gives empty outputs and says none was created.
import { ZONE_ID, ZONE_NAME, deploy, resetCloud } from './harness';
import { domain } from '../index';
import { CfDomainClient } from '../domain/CloudflareClient';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const helpers = require('../base/helpers');
const harnessSdk = helpers.getCloudflareClient;

const ORIGIN_CERT_ID = '70e4ab7b23a5190c162c156b9dc08ffcd47c04ec';
const NONE_CREATED = 'No origin certificate found for domain drunkcoding.net; none was created.';

/** The "drunkcoding.net" zone, whose Origin CA certificate list returns `certs` in this order. */
const useOriginCerts = (certs: object[]) => {
  helpers.getCloudflareClient = async () => ({
    zones: { list: async () => ({ result: [{ id: ZONE_ID, name: ZONE_NAME }] }) },
    originCACertificates: {
      list: async function* () {
        yield* certs;
      },
    },
  });
};

const deployOriginCert = () =>
  deploy((opts) => new domain.OriginCertResource('drunk-origin', { domain: 'drunkcoding.net' }, opts));

beforeEach(resetCloud);
afterEach(() => {
  helpers.getCloudflareClient = harnessSdk;
});

describe('@new Scenario: only a certificate for the domain or its wildcard is returned', () => {
  it.each([
    [
      'another hostname first, then the domain (DRK-3127)',
      [
        { id: 'other', hostnames: ['other.example'] },
        { id: 'own', hostnames: ['drunkcoding.net'] },
      ],
      [{ id: 'own', hostnames: ['drunkcoding.net'] }],
    ],
    [
      'a sub-domain certificate, then a wildcard certificate',
      [
        { id: 'sub', hostnames: ['api.drunkcoding.net'] },
        { id: 'wild', hostnames: ['*.drunkcoding.net'] },
      ],
      [{ id: 'wild', hostnames: ['*.drunkcoding.net'] }],
    ],
    ['a hostname that only contains the domain', [{ id: 'substring', hostnames: ['notdrunkcoding.net'] }], []],
    ['a sub-domain only', [{ id: 'sub', hostnames: ['api.drunkcoding.net'] }], []],
    ['an empty or missing hostname list', [{ id: 'empty', hostnames: [] }, { id: 'none' }], []],
    [
      'two matching certificates around another one, in Cloudflare order',
      [
        { id: 'first', hostnames: ['drunkcoding.net', 'www.drunkcoding.net'] },
        { id: 'other', hostnames: ['example.org'] },
        { id: 'second', hostnames: ['*.drunkcoding.net'] },
      ],
      [
        { id: 'first', hostnames: ['drunkcoding.net', 'www.drunkcoding.net'] },
        { id: 'second', hostnames: ['*.drunkcoding.net'] },
      ],
    ],
  ])('getOriginCerts() with %s', async (_, certs, expected) => {
    useOriginCerts(certs);

    expect(await new CfDomainClient('drunkcoding.net').getOriginCerts()).toEqual(expected);
  });

  it('the origin-certificate resource outputs the first certificate for the domain', async () => {
    useOriginCerts([
      { id: 'other', certificate: 'other-pem', expires_on: '2030-01-01', hostnames: ['other.example'] },
      { id: 'own', certificate: 'own-pem', expires_on: '2031-01-01', hostnames: ['*.drunkcoding.net'] },
    ]);

    const d = await deployOriginCert();

    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    expect(d.resources.map((r) => [r.name, r.id, r.outputs])).toEqual([
      [
        'drunk:cloudflare:OriginCertProvider:drunk-origin',
        ORIGIN_CERT_ID,
        { id: 'own', certificate: 'own-pem', expires_on: '2031-01-01', hostnames: ['*.drunkcoding.net'] },
      ],
    ]);
  });
});

describe('@new Scenario: a zone with no certificate for the domain gives empty outputs and the "none was created" log', () => {
  it.each([
    ['certificates for other hostnames only', [{ id: 'other', hostnames: ['other.example', 'api.drunkcoding.net'] }]],
    ['no certificate at all', []],
  ])('a zone with %s deploys with empty outputs', async (_, certs) => {
    useOriginCerts(certs);

    const d = await deployOriginCert();

    expect(d.error).toBeUndefined();
    expect(d.failures).toEqual([]);
    expect(d.resources.map((r) => [r.name, r.id, r.outputs])).toEqual([
      ['drunk:cloudflare:OriginCertProvider:drunk-origin', ORIGIN_CERT_ID, {}],
    ]);
    expect(d.logs).toContain(NONE_CREATED);
  });
});
