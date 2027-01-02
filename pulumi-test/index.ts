import * as pulumi from '@pulumi/pulumi';
import { domain } from '@drunk-pulumi/cloudflare-components';

const cert = new domain.OriginCertResource('hbdstack.dev', { domain: 'hbdstack.dev' });

cert.id.apply((r) => {
  console.log(r);
});
