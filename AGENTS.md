# Agent boundary

Work only inside this repository's stated ownership scope.

Do not copy implementation from sibling tool repositories. Shared location/freshness helpers belong in `izworskic/national-outdoor-core`. Cross-tool behavior must use explicit versioned package or HTTP contracts.

Preserve existing public canonical URLs unless a migration issue explicitly authorizes a URL change.

## Published-route release contract

**Hard rule: no indexable White Christmas URL may be added to a sitemap until the route is proven.** For every new funnel, hub, region, city, state, history, watch, or travel URL:

1. The backing file must exist under `public/` and its canonical must match the public `chrisizworski.com` URL.
2. Nested route families must have explicit `vercel.json` rewrites to their `index.html` backing files. A wildcard rewrite is fallback only and does **not** satisfy this gate.
3. The route must be registered in `public/white-christmas-route-manifest.json`.
4. `npm test` must pass the published-route contract, including backing-file, canonical, route-family, and city/region coverage checks.
5. Merge and verify the owning `national-white-christmas` production deployment **before** the main-site shell adds the URL to a sitemap.
6. The main-site shell must then add an explicit route family before its White Christmas wildcard and pass `npm run benchmark:extracted-routing` before merge.

If any step is red or unknown, do not publish the sitemap URL.

## Value for visitors

Apply the [portfolio decision standard](https://github.com/izworskic/chrisizworski-com/blob/main/docs/DECISION_VALUE.md) to every tool, site and guide. Identify the choice, combine relevant evidence and show what the visitor can decide that a single reading leaves unresolved. For example, distinguish snow falling during a trip from snow still on the ground on Christmas morning. Demonstrate the answer with a changed input and an unknown case. Preserve the existing ownership and release rules.

## Shared visitor-experience guidance (substantial UI work only)

This repository owns its source, data, deployment and release decisions. The central site does not automatically inject its agent instructions into this repository.

For a new visitor-facing tool, a major interactive feature, or a substantial redesign, first read this repository's instructions and tests, then resolve the active released central Experience OS manifest (`EXPERIENCE_OS_V1`, currently 2.0.0) and its `docs/EXPERIENCE_OS_2.md` governing specification:
https://github.com/izworskic/chrisizworski-com/tree/main/design-systems/experience-os-v1

For substantial changes, require three credible concepts, rendered evidence, independent EVS >=90 and each dimension >=85, all applicable vetoes, and separate engineering acceptance. Historical 1.2.1 is not a competing creative score. No blanket migration or self-approval. Narrow metadata changes retain proportionate existing gates.

Also review the Experience Investment skill for purpose-built design alternatives and proof:
https://github.com/izworskic/chrisizworski-com/tree/main/.agents/skills/experience-investment

Preserve this repository's existing safety, fact provenance, canonical URLs, advertising, ownership and CI rules. Use the smallest technically justified stack. Do not apply a universal page template or copy implementation across repositories. For small repairs, apply directly relevant guardrails without a full design exercise. Never interpret this reference as approval to merge or deploy.
