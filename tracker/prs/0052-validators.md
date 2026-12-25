---
id: 52
title: "Validate config snippets (Actions, Kubernetes, Dockerfile, Terraform, nginx) with real tools"
status: merged
branch: content/validators
base: main
closes: [43]
merge_commit: b901ccd
---

## Summary
Adds `web/scripts/validate-snippets.ts`, which runs every config snippet in the course through the real tool for its kind, and fixes or marks the snippets it flagged. It covers fenced blocks in all lessons, projects, challenges, the glossary and the reference; mistake `right` code; the lab files in `src/labs/cloud/snippets`; config-shaped top-level constants of the cloud lab scenarios; and the lab generators (`BG_SVC`, `HTTPROUTE`, `svcYaml`, `sliceYaml`, the 8 `hcl()` edit combinations, and the Ingress `Exact` variant). The fragment convention and how to run the script are documented in `docs/CONTENT-GUIDE.md` under "Config snippets".

**Fragment convention:** a fence info string like ```` ```yaml fragment ```` (with the helpers, `fence(code, 'yaml fragment')`). `Markdown.tsx` reads only `\w*`, so the word is not rendered. Kubernetes and Actions fragments are wrapped into a minimal Pod or workflow and still validated. A partial snippet that is not marked fails the check.

## Content changes (config snippets only)
- Marked as fragments, since each is a deliberate excerpt:
  - `l7-container-images` (distroless stage, `dockerfile fragment`);
  - `l7-container-runtime-tuning` ×2 (container excerpt, env excerpt);
  - `l7-k8s-probes-shutdown` ×2 (pod spec excerpt, lifecycle excerpt);
  - `l7-github-actions-ci` (the `test-matrix` job);
  - `b6-iac-principles` (the `module "assets"` call, whose local module is not shown).
- `b6-cloud-kubernetes`: Ingress `ingressClassName: nginx` → `example-ingress` with the comment `# your controller; the community ingress-nginx was retired in 2026`. This was a B5–B8 review request. The kubernetes/ingress-nginx repo is archived, and `b6-traffic-ingress-gateways` already explains the retirement.
- `b6-iac-principles` prose, one phrase: "supports `use_lockfile = true` since 1.10" → "supports `use_lockfile = true`, added in 1.10 and generally available since 1.11". Per the Terraform CHANGELOG, 1.10.0 added S3 native locking and 1.11 made it GA and deprecated DynamoDB locking. The lab note "Terraform ≥ 1.10" and `required_version = ">= 1.10"` are still correct, so they are unchanged.

None of the tools found a schema, lint or syntax error in the content. Every flagged item was an unmarked fragment or a limitation of the script, which is now fixed.

## Version references checked (L7 and B5–B8 review requests)
All of these exist, so nothing changed:
- **Action tags** (`git ls-remote`, plus `--online` fetching each `action.yml` at the pinned ref and checking the inputs): `actions/checkout@v7`, `actions/setup-go@v7`, `docker/setup-buildx-action@v4`, `docker/login-action@v4`, `docker/build-push-action@v7`, `docker/metadata-action@v6`, `actions/attest@v4`, `golang/govulncheck-action@v1`. `actions/cache@v4` (in a `wrong` example) also exists; the latest is v6.
- **Images** (Docker Hub / gcr.io): `postgres:18`, `postgres:17`, `alpine:3.23`, `alpine:3.22`, `golang:1.27`, `golang:1.27-alpine`, `gcr.io/distroless/static-debian13:nonroot`.
- **setup-go cache key:** the setup-go README at v7 lists "Cache key update: by default, the cache key for Go modules is based on `go.mod`" under "Breaking changes in V6". The lesson's "Since v6 the default key uses `go.mod`" is correct.

## Tools (installed in a scratch dir, not in the repo)
kubeconform v0.8.0 (Kubernetes **1.38.0** standalone-strict schemas; CRDs from datreeio/CRDs-catalog), actionlint 1.7.12 + shellcheck 0.11.0 (severity warning and above), hadolint 2.17.0, Terraform 1.17.3 (hashicorp/aws provider 6.75.0), nginx 1.31.11 (nginx.org mainline .deb, extracted), Caddy 2.11.9, promtool 3.17.0, otelcol 0.167.0 (core), Docker Compose 2.40.3 (`docker compose config` only), yamllint 1.38.0.

**Not used:**
- the docker daemon: no socket permission, so no `docker build --check` and no docker images;
- `nft -c`: needs CAP_NET_ADMIN, so it is skipped;
- the two `ini` snippets (pgbouncer.ini, postgresql.conf): no validator.

## Verification
- `PATH=<tools>:$PATH SNIPPETS_CACHE=<scratch> node scripts/validate-snippets.ts --online` gives 103 snippets, 0 invalid (output below).
- I sanity-checked that it catches errors: a temporary `failureTreshold` typo in a fragment, and `actions/checkout@v99`, both failed as expected. Both were reverted.
- `node scripts/verify-content.ts <id>` for each of the 6 touched lessons: 0 failures, 0 warnings.
- `flock … npx tsc -b`: clean. The script is not in a tsconfig yet (platform chunk), so I checked it separately with a strict nodenext config (`tsc -p` on just the script): clean.

```
kubernetes schemas: 1.38.0 (strict), CRDs from datreeio/CRDs-catalog; --online: action refs checked against GitHub
  kubeconform  v0.8.0
  actionlint   1.7.12
  shellcheck   version: 0.11.0
  hadolint     Haskell Dockerfile Linter 2.17.0
  terraform    Terraform v1.17.3
  nginx        nginx version: nginx/1.31.11
  caddy        v2.11.9 h1:bhZtcRKQOq0fuLvEgCdPYvUxXyGn9kzjG4lh2332DTE=
  promtool     promtool, version 3.17.0 (branch: HEAD, revision: 09044a3c117f4690a75518ae0ef591a9c7181939)
  otelcol      otelcol version 0.167.0
  docker       2.40.3+ds1-0ubuntu1~24.04.1
  yamllint     yamllint 1.38.0
  nft          nftables v1.0.9 (Old Doc Yak #3)
  openssl      OpenSSL 3.0.13 30 Jan 2024 (Library: OpenSSL 3.0.13 30 Jan 2024)

ok    json             l2-exported-identifiers.exercises[0].prompt#1  [JSON.parse]
ok    json             b2-arch-api-design.internals#2  [JSON.parse]
ok    dockerfile       b6-cloud-containers.production#1  [hadolint]
ok    dockerfile       b6-cloud-containers.mistakes[1].right  [hadolint]
ok    dockerfile       b6-cloud-containers.mistakes[3].right (fragment)  [hadolint (fragment)]
ok    kubernetes       b6-cloud-kubernetes.production#1  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       b6-cloud-kubernetes.production#2  [yamllint, kubeconform (k8s 1.38.0)]
ok    prometheus-rules b7-rel-observability-slos.production#1  [yamllint, promtool check rules]
skip  ini              b3-access-connection-pooling.deepDive#1  — no validator for ini snippets
skip  nftables         b6-linux-networking.internals#2  — nft -c needs CAP_NET_ADMIN
ok    json             b6-cont-images.internals#1  [JSON.parse]
ok    dockerfile       b6-cont-images.deepDive#1  [hadolint]
ok    kubernetes       b6-k8s-config-probes.internals#1  [yamllint, kubeconform (k8s 1.38.0)]
ok    nginx            b6-traffic-reverse-proxies.internals#1  [nginx -t]
ok    kubernetes       b6-traffic-ingress-gateways.internals#1  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       b6-traffic-ingress-gateways.internals#2  [yamllint, kubeconform (k8s 1.38.0)]
ok    actions          b6-delivery-cicd.production#1  [yamllint, actionlint --online]
ok    kubernetes       b6-delivery-strategies.production#1  [yamllint, kubeconform (k8s 1.38.0)]
ok    terraform        b6-iac-principles.deepDive#1 (fragment)  [terraform fmt (local module: no validate)]
ok    terraform        b6-iac-principles.production#1  [terraform fmt + validate]
ok    terraform        b6-iac-principles.mistakes[0].right (fragment)  [terraform fmt + validate (fragment)]
ok    terraform        b6-iac-principles.mistakes[3].right (fragment)  [terraform fmt + validate (fragment)]
ok    kubernetes       b6-iac-gitops.production#1  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       b6-iac-gitops.production#2  [yamllint, kubeconform (k8s 1.38.0)]
ok    terraform        b6-cloud-networking.deepDive#1  [terraform fmt + validate]
ok    terraform        b6-cloud-networking.mistakes[0].right (fragment)  [terraform fmt + validate (fragment)]
ok    otel-collector   b7-obs-opentelemetry.production#1  [yamllint, otelcol validate]
ok    prometheus-rules b7-obs-alerting.production#1  [yamllint, promtool check rules]
ok    yaml             b7-ops-error-budgets.production#1  [yamllint]
skip  ini              b7-ops-disaster-recovery.production#1  — no validator for ini snippets
ok    json             l3-json-basics.exercises[0].prompt#1  [JSON.parse]
ok    json             l3-json-streaming-custom.exercises[0].prompt#1  [JSON.parse (JSON Lines)]
ok    json             l3-slog-basics.exercises[0].prompt#1  [JSON.parse]
ok    json             l3-slog-advanced.exercises[1].prompt#1  [JSON.parse]
ok    json             l5-responses-json.internals#1  [JSON.parse]
ok    openapi          l5-api-docs.internals#1  [yamllint]
ok    buf              l7-protobuf-evolution.deepDive#1  [yamllint]
ok    dockerfile       l7-docker-basics.deepDive#1  [hadolint]
ok    compose          l7-docker-basics.deepDive#3  [yamllint, docker compose config]
ok    dockerfile       l7-docker-basics.mistakes[0].right  [hadolint]
ok    dockerfile       l7-docker-multistage.deepDive#1  [hadolint]
ok    dockerfile       l7-docker-multistage.mistakes[0].right  [hadolint]
ok    dockerfile       l7-docker-multistage.mistakes[1].right  [hadolint]
ok    dockerfile       l7-container-images.deepDive#1 (fragment)  [hadolint (fragment)]
ok    dockerfile       l7-container-images.deepDive#2  [hadolint]
ok    dockerfile       l7-container-images.mistakes[0].right (fragment)  [hadolint (fragment)]
ok    kubernetes       l7-container-runtime-tuning.deepDive#1 (fragment)  [yamllint, kubeconform (k8s 1.38.0, wrapped fragment)]
ok    kubernetes       l7-container-runtime-tuning.deepDive#2 (fragment)  [yamllint, kubeconform (k8s 1.38.0, wrapped fragment)]
ok    kubernetes       l7-k8s-deploying.deepDive#1  [yamllint, kubeconform (k8s 1.38.0)]
ok    yaml             l7-k8s-deploying.mistakes[2].right  [yamllint]
ok    kubernetes       l7-k8s-probes-shutdown.deepDive#1 (fragment)  [yamllint, kubeconform (k8s 1.38.0, wrapped fragment)]
ok    kubernetes       l7-k8s-probes-shutdown.deepDive#3 (fragment)  [yamllint, kubeconform (k8s 1.38.0, wrapped fragment)]
ok    actions          l7-cicd-pipeline.mistakes[0].right (fragment)  [yamllint, actionlint --online (wrapped fragment)]
ok    kustomize        l7-cicd-delivery.deepDive#1  [yamllint]
ok    actions          l7-github-actions-ci.deepDive#1  [yamllint, actionlint --online]
ok    actions          l7-github-actions-ci.deepDive#3 (fragment)  [yamllint, actionlint --online (wrapped fragment)]
ok    actions          l7-github-actions-ci.mistakes[0].right (fragment)  [yamllint]
ok    actions          l7-github-actions-ci.mistakes[1].right (fragment)  [yamllint, actionlint --online (wrapped fragment)]
ok    actions          l7-github-actions-ci.mistakes[3].right (fragment)  [yamllint, actionlint --online (wrapped fragment)]
ok    actions          l7-github-actions-release.deepDive#1  [yamllint, actionlint --online]
ok    actions          l7-github-actions-release.mistakes[0].right (fragment)  [yamllint, actionlint --online (wrapped fragment)]
ok    yaml             l7-govulncheck.mistakes[1].right  [yamllint]
ok    actions          l7-govulncheck.mistakes[3].right (fragment)  [yamllint, actionlint --online (wrapped fragment)]
ok    dependabot       l7-dependency-hygiene.deepDive#2  [yamllint]
ok    json             challenges[0].api.reference#1  [JSON.parse]
ok    json             challenges[0].api.reference#2  [JSON.parse]
ok    json             challenges[1].api.reference#1  [JSON.parse]
ok    json             challenges[1].api.reference#2  [JSON.parse]
ok    json             challenges[2].api.reference#2  [JSON.parse]
ok    json             challenges[2].api.reference#3  [JSON.parse]
ok    json             challenges[4].api.reference#1  [JSON.parse (JSON Lines)]
ok    json             challenges[4].api.reference#2  [JSON.parse (JSON Lines)]
ok    json             challenges[6].api.reference#2  [JSON.parse]
ok    caddy            labs/cloud/snippets/Caddyfile  [caddy validate]
ok    dockerfile       labs/cloud/snippets/Dockerfile  [hadolint]
ok    actions          labs/cloud/snippets/ci.yml  [yamllint, actionlint --online]
ok    kubernetes       labs/cloud/snippets/deployment.yaml  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/snippets/ingress.yaml  [yamllint, kubeconform (k8s 1.38.0)]
ok    terraform        labs/cloud/snippets/main.tf  [terraform fmt + validate]
ok    nginx            labs/cloud/snippets/nginx.conf  [nginx -t]
ok    kubernetes       labs/cloud/snippets/service.yaml  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/DeploymentRollout.tsx:BG_SVC(blue)  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/DeploymentRollout.tsx:BG_SVC(green)  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/DeploymentRollout.tsx:HTTPROUTE(0)  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/DeploymentRollout.tsx:HTTPROUTE(10)  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/DeploymentRollout.tsx:HTTPROUTE(100)  [yamllint, kubeconform (k8s 1.38.0)]
ok    terraform        labs/cloud/scenarios/Iac.tsx:hcl({"rename":false,"owner":false,"suspend":false})  [terraform fmt + validate]
ok    terraform        labs/cloud/scenarios/Iac.tsx:hcl({"rename":true,"owner":false,"suspend":false})  [terraform fmt + validate]
ok    terraform        labs/cloud/scenarios/Iac.tsx:hcl({"rename":false,"owner":true,"suspend":false})  [terraform fmt + validate]
ok    terraform        labs/cloud/scenarios/Iac.tsx:hcl({"rename":true,"owner":true,"suspend":false})  [terraform fmt + validate]
ok    terraform        labs/cloud/scenarios/Iac.tsx:hcl({"rename":false,"owner":false,"suspend":true})  [terraform fmt + validate]
ok    terraform        labs/cloud/scenarios/Iac.tsx:hcl({"rename":true,"owner":false,"suspend":true})  [terraform fmt + validate]
ok    terraform        labs/cloud/scenarios/Iac.tsx:hcl({"rename":false,"owner":true,"suspend":true})  [terraform fmt + validate]
ok    terraform        labs/cloud/scenarios/Iac.tsx:hcl({"rename":true,"owner":true,"suspend":true})  [terraform fmt + validate]
ok    kubernetes       labs/cloud/scenarios/Ingress.tsx:GATEWAY  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/Ingress.tsx:ingressYaml (Exact)  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/Pods.tsx:POD_YAML  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/ServiceDiscovery.tsx:HEADLESS_YAML  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/Services.tsx:svcYaml(ClusterIP)  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/Services.tsx:svcYaml(NodePort)  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/Services.tsx:svcYaml(LoadBalancer)  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/Services.tsx:sliceYaml(pods)  [yamllint, kubeconform (k8s 1.38.0)]
ok    kubernetes       labs/cloud/scenarios/Services.tsx:sliceYaml([])  [yamllint, kubeconform (k8s 1.38.0)]

snippets by kind:
  actions           11 total, 11 ok, 0 failed, 0 skipped, 7 fragments
  buf                1 total, 1 ok, 0 failed, 0 skipped
  caddy              1 total, 1 ok, 0 failed, 0 skipped
  compose            1 total, 1 ok, 0 failed, 0 skipped
  dependabot         1 total, 1 ok, 0 failed, 0 skipped
  dockerfile        13 total, 13 ok, 0 failed, 0 skipped, 3 fragments
  ini                2 total, 0 ok, 0 failed, 2 skipped
  json              17 total, 17 ok, 0 failed, 0 skipped
  kubernetes        30 total, 30 ok, 0 failed, 0 skipped, 4 fragments
  kustomize          1 total, 1 ok, 0 failed, 0 skipped
  nftables           1 total, 0 ok, 0 failed, 1 skipped
  nginx              2 total, 2 ok, 0 failed, 0 skipped
  openapi            1 total, 1 ok, 0 failed, 0 skipped
  otel-collector     1 total, 1 ok, 0 failed, 0 skipped
  prometheus-rules   2 total, 2 ok, 0 failed, 0 skipped
  terraform         15 total, 15 ok, 0 failed, 0 skipped, 4 fragments
  yaml               3 total, 3 ok, 0 failed, 0 skipped
not validated:
     2  asm blocks (not config)
    12  bash blocks (not config)
     3  diff blocks (not config)
   319  go blocks (not config)
     1  js blocks (not config)
     1  lab snippet files (not config)
     1  markdown blocks (not config)
    31  mistake `wrong` / quiz code (deliberately flawed)
     4  proto blocks (not config)
     2  protobuf blocks (not config)
     6  sh blocks (not config)
    38  sql blocks (not config)
   529  text blocks (not config)
  1381  untagged blocks (not config)

103 snippets, 0 invalid
```

## Follow-ups
- Platform: add `web/scripts` to a tsconfig so `validate-snippets.ts` is type-checked by `tsc -b`, and decide whether CI runs it. It needs the tools listed in the content guide; `--online` needs network access.
- The script reads the lab scenarios' top-level declarations by text: it splits each file at top-level `const`/`function`/`import`, drops statements that contain JSX, and strips types. If `labs/cloud` changes how it generates config, update `LAB_GENERATORS` in the script.
- Shell blocks (`bash`/`sh`, 18) are out of scope; they contain prompts and output.
