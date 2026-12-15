export type IpAccessRuleOptions = {
    /** Extra condition ANDed with the host, e.g. `starts_with(http.request.uri.path, "/hooks/")`.
     *  Omit for a host-wide rule. */
    pathCondition?: string;
};

/** Blocks everything reaching `domain` (optionally only `options.pathCondition`) that is not in `ipAddresses`.
 *
 *  Cloudflare rejects `ip.src in {}` as invalid syntax, so an empty list can never be rendered as an
 *  IP clause. What "no IPs" means depends on the rule:
 *  - host-wide: the rule would block every request to the host, which is never what the caller meant,
 *    so it throws at preview instead of locking the zone out at apply time.
 *  - path-scoped: the clause is dropped, which blocks that path outright - the safe reading of
 *    "no IPs known" for one partner's path.
 */
export const allowsSpecificIPsRule = (domain: string, ipAddresses: string[], options?: IpAccessRuleOptions) => {
    // The two forms order their clauses differently on purpose. Both are already deployed, and
    // reordering either rewrites the live ruleset for no change in behaviour.
    if (!options?.pathCondition) {
        if (!ipAddresses.length)
            throw new Error(`allowsSpecificIPsRule("${domain}"): empty IP list would block every request to the host.`);
        return {expression: `(not ip.src in {${ipAddresses.join(' ')}} and http.host eq "${domain}")`};
    }

    const ipClause = ipAddresses.length ? ` and not ip.src in {${ipAddresses.join(' ')}}` : '';
    return {expression: `(http.host eq "${domain}" and ${options.pathCondition}${ipClause})`};
};

export type RateLimitRuleOptions = {
    /** Scope the limit to one host. Omit to match every host in the zone. */
    host?: string;
    /** Raw Cloudflare expression ANDed with the host, e.g. a path test. */
    condition?: string;
    /** Requests allowed per `period`. */
    requests: number;
    /** Counting window in seconds. Cloudflare restricts the allowed values by plan. */
    period: number;
    /** How long to keep mitigating after the limit trips. Defaults to `period`. */
    mitigationTimeout?: number;
};

/** Rate limit keyed on the real client IP per colo.
 *  `ip.src` rather than a header, so a caller behind the proxy is counted individually instead of
 *  sharing one counter with every other caller arriving through the same edge IP. */
export const rateLimitRule = ({host, condition, requests, period, mitigationTimeout}: RateLimitRuleOptions) => {
    const clauses = [host ? `http.host eq "${host}"` : undefined, condition].filter(Boolean);
    if (!clauses.length) throw new Error('rateLimitRule: needs a host or a condition; an empty expression matches nothing.');

    return {
        expression: `(${clauses.join(' and ')})`,
        ratelimit: {
            "characteristics": [
                "ip.src",
                "cf.colo.id"
            ],
            "requests_to_origin": false,
            "requests_per_period": requests,
            "period": period,
            "mitigation_timeout": mitigationTimeout ?? period,
        },
    };
};

/** Zone-wide limit on a path wildcard, counted over a fixed 10s window.
 *  Kept for the published signature; `rateLimitRule` takes a host and an arbitrary window. */
export const rateLimitsRule = (path: string, allowsRequestPerSecond: number = 10) => {
    path = path.endsWith('*') ? path : `${path}*`;
    return rateLimitRule({
        condition: `http.request.uri.path wildcard "${path}"`,
        requests: allowsRequestPerSecond * 10,
        period: 10,
    });
}

export const defaultRateLimitsRule = (allowsRequestPerSecond: number = 10) =>
    rateLimitsRule('/*', allowsRequestPerSecond);

/** `starts_with` test on the request path, for `allowsSpecificIPsRule`'s `pathCondition`. */
export const pathStartsWith = (prefix: string) => `starts_with(http.request.uri.path, "${prefix}")`;
