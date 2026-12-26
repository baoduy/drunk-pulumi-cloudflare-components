/** Self-check: `npx tsx src/services/__tests__/ruleHelpers.check.ts`
 *
 *  Every expected string below is the output of the PREVIOUS implementation, for inputs that
 *  are live in a deployed ruleset today. Cloudflare compares rules by their expression text,
 *  so any drift here rewrites a production ruleset - that is what this file is guarding.
 *  Excluded from the build by tsconfig's `**\/__tests__`. */
import assert from 'node:assert/strict';
import {allowsIpListsRule, allowsSpecificIPsRule, defaultRateLimitsRule, pathStartsWith, rateLimitRule, rateLimitsRule} from '../ruleHelpers';

const checks: Array<[string, () => void]> = [
    ['host-wide rule keeps its clause order', () =>
        assert.equal(
            allowsSpecificIPsRule('api.monxa.co', ['1.1.1.1', '2.2.2.2']).expression,
            '(not ip.src in {1.1.1.1 2.2.2.2} and http.host eq "api.monxa.co")',
        )],

    ['path-scoped rule keeps its clause order', () =>
        assert.equal(
            allowsSpecificIPsRule('api.monxa.co', ['1.1.1.1'], {pathCondition: pathStartsWith('/hooks/launcx/')}).expression,
            '(http.host eq "api.monxa.co" and starts_with(http.request.uri.path, "/hooks/launcx/") and not ip.src in {1.1.1.1})',
        )],

    ['path-scoped with no IPs drops the clause, blocking the path', () =>
        assert.equal(
            allowsSpecificIPsRule('api.monxa.co', [], {pathCondition: pathStartsWith('/proxy')}).expression,
            '(http.host eq "api.monxa.co" and starts_with(http.request.uri.path, "/proxy"))',
        )],

    ['composed path condition survives verbatim', () =>
        assert.equal(
            allowsSpecificIPsRule('api.monxa.co', ['1.1.1.1'], {
                pathCondition: `not ${pathStartsWith('/hooks/')} and not ${pathStartsWith('/proxy')}`,
            }).expression,
            '(http.host eq "api.monxa.co" and not starts_with(http.request.uri.path, "/hooks/") and not starts_with(http.request.uri.path, "/proxy") and not ip.src in {1.1.1.1})',
        )],

    // `ip.src in {}` is not valid Cloudflare syntax; host-wide it would also block everyone.
    ['host-wide with no IPs throws rather than locking the zone out', () =>
        assert.throws(() => allowsSpecificIPsRule('api.monxa.co', []), /would block every request/)],

    ['list-backed host-wide rule mirrors the literal form', () =>
        assert.equal(
            allowsIpListsRule('api.monxa.co', ['monxa_merchants', 'monxa_platform']).expression,
            '(not (ip.src in $monxa_merchants or ip.src in $monxa_platform) and http.host eq "api.monxa.co")',
        )],

    ['list-backed path-scoped rule mirrors the literal form', () =>
        assert.equal(
            allowsIpListsRule('api.monxa.co', ['monxa_partner_launcx'], {pathCondition: pathStartsWith('/hooks/launcx/')}).expression,
            '(http.host eq "api.monxa.co" and starts_with(http.request.uri.path, "/hooks/launcx/") and not (ip.src in $monxa_partner_launcx))',
        )],

    ['list-backed path-scoped with no list drops the clause, blocking the path', () =>
        assert.equal(
            allowsIpListsRule('api.monxa.co', [], {pathCondition: pathStartsWith('/hooks/durian/')}).expression,
            '(http.host eq "api.monxa.co" and starts_with(http.request.uri.path, "/hooks/durian/"))',
        )],

    ['list-backed host-wide with no list throws rather than locking the zone out', () =>
        assert.throws(() => allowsIpListsRule('api.monxa.co', []), /would block every request/)],

    ['host-scoped rate limit', () => {
        const rule = rateLimitRule({host: 'api.monxa.co', condition: pathStartsWith('/hooks/'), requests: 60, period: 60});
        assert.equal(rule.expression, '(http.host eq "api.monxa.co" and starts_with(http.request.uri.path, "/hooks/"))');
        assert.deepEqual(rule.ratelimit, {
            characteristics: ['ip.src', 'cf.colo.id'],
            requests_to_origin: false,
            requests_per_period: 60,
            period: 60,
            mitigation_timeout: 60,
        });
    }],

    ['published rateLimitsRule is unchanged', () => {
        const rule = rateLimitsRule('/hooks', 6);
        assert.equal(rule.expression, '(http.request.uri.path wildcard "/hooks*")');
        assert.deepEqual(rule.ratelimit, {
            characteristics: ['ip.src', 'cf.colo.id'],
            requests_to_origin: false,
            requests_per_period: 60,
            period: 10,
            mitigation_timeout: 10,
        });
    }],

    ['published defaultRateLimitsRule is unchanged', () =>
        assert.equal(defaultRateLimitsRule().expression, '(http.request.uri.path wildcard "/*")')],

    ['a rate limit matching nothing is refused', () =>
        assert.throws(() => rateLimitRule({requests: 10, period: 60}), /host or a condition/)],
];

let failed = 0;
for (const [name, run] of checks) {
    try {
        run();
        console.log(`  ok   ${name}`);
    } catch (e) {
        failed++;
        console.error(`  FAIL ${name}\n       ${(e as Error).message.split('\n').join('\n       ')}`);
    }
}
console.log(`\n${checks.length - failed}/${checks.length} passed`);
process.exit(failed ? 1 : 0);
