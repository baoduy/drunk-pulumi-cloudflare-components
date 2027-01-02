import * as pulumi from '@pulumi/pulumi';
import { BaseProvider, BaseResource } from '../base';

export interface DefaultExpiryOutputs {
  /** RFC 3339 date one year after the resource was first created. */
  expiresOn: string;
}

/** Stamps "now + 1 year" once at creation and never diffs, so later deployments keep the first date. */
class DefaultExpiryProvider extends BaseProvider<object, DefaultExpiryOutputs> {
  public async create(): Promise<pulumi.dynamic.CreateResult<DefaultExpiryOutputs>> {
    const date = new Date();
    date.setUTCFullYear(date.getUTCFullYear() + 1);
    const expiresOn = date.toISOString().replace(/\.\d{3}Z$/, 'Z');
    return { id: expiresOn, outs: { expiresOn } };
  }

  public async diff(): Promise<pulumi.dynamic.DiffResult> {
    return { changes: false };
  }
}

export class DefaultExpiryResource extends BaseResource<object, DefaultExpiryOutputs> {
  declare readonly expiresOn: pulumi.Output<string>;

  constructor(name: string, opts?: pulumi.CustomResourceOptions) {
    super(new DefaultExpiryProvider(), `drunk:cloudflare:DefaultExpiry:${name}`, { expiresOn: undefined }, opts);
  }
}
