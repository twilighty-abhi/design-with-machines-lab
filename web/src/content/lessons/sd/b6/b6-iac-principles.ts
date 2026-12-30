import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = `package main

import (
	"fmt"
	"maps"
	"slices"
)

// Attrs are a resource's attributes, e.g. {"versioning": "Enabled"}.
type Attrs map[string]string

// World maps a resource address (aws_s3_bucket.assets) to its attributes.
type World map[string]Attrs

// refresh re-reads every resource recorded in state from the real world,
// reports drift, and returns the refreshed state. Resources that are not
// in state are invisible to the tool.
func refresh(state, real World) World {
	fresh := World{}
	for _, addr := range slices.Sorted(maps.Keys(state)) {
		got, ok := real[addr]
		if !ok {
			fmt.Printf("drift: %s was deleted outside the tool\\n", addr)
			continue
		}
		for _, k := range slices.Sorted(maps.Keys(got)) {
			if state[addr][k] != got[k] {
				fmt.Printf("drift: %s.%s changed outside the tool: %q -> %q\\n", addr, k, state[addr][k], got[k])
			}
		}
		fresh[addr] = maps.Clone(got)
	}
	return fresh
}

// plan diffs desired against current and prints the actions, sorted by address.
func plan(desired, current World) int {
	all := map[string]bool{}
	for a := range desired {
		all[a] = true
	}
	for a := range current {
		all[a] = true
	}
	changes := 0
	for _, a := range slices.Sorted(maps.Keys(all)) {
		want, inConfig := desired[a]
		have, exists := current[a]
		switch {
		case inConfig && !exists:
			fmt.Printf("  + %s (create)\\n", a)
		case !inConfig && exists:
			fmt.Printf("  - %s (destroy)\\n", a)
		case !maps.Equal(want, have):
			fmt.Printf("  ~ %s (update in place)\\n", a)
			for _, k := range slices.Sorted(maps.Keys(want)) {
				if want[k] != have[k] {
					fmt.Printf("      %s: %q -> %q\\n", k, have[k], want[k])
				}
			}
		default:
			continue
		}
		changes++
	}
	if changes == 0 {
		fmt.Println("  No changes. Infrastructure matches the configuration.")
	}
	return changes
}

func main() {
	config := World{
		"aws_s3_bucket.assets": {"versioning": "Enabled", "tag.env": "staging"},
		"aws_s3_bucket.logs":   {"versioning": "Suspended", "tag.env": "staging"},
	}
	state := World{
		"aws_s3_bucket.assets":    {"versioning": "Enabled", "tag.env": "staging"},
		"aws_s3_bucket.old_cache": {"versioning": "Suspended", "tag.env": "staging"},
	}
	// Someone suspended versioning in the cloud console.
	real := World{
		"aws_s3_bucket.assets":    {"versioning": "Suspended", "tag.env": "staging"},
		"aws_s3_bucket.old_cache": {"versioning": "Suspended", "tag.env": "staging"},
	}

	fmt.Println("$ plan")
	state = refresh(state, real)
	plan(config, state)

	fmt.Println("$ apply")
	real = maps.Clone(config) // the tool calls the cloud APIs
	state = maps.Clone(real)  // and records the result

	fmt.Println("$ plan")
	state = refresh(state, real)
	plan(config, state)
}
`

const planStarter = `package main

import (
	"fmt"
)

type Action string

const (
	Create  Action = "create"
	Update  Action = "update"
	Replace Action = "replace"
	Delete  Action = "delete"
)

type Change struct {
	Addr   string
	Action Action
}

// Summary counts like Terraform's "Plan: 1 to add, 2 to change, 0 to destroy".
// A replacement counts as one add and one destroy.
type Summary struct{ Add, Change, Destroy int }

// Plan compares desired (from configuration) with actual (refreshed state),
// both keyed by resource address. A resource whose attributes differ is
// updated in place, unless one of the differing attributes is in forceNew:
// then it must be replaced. Unchanged resources are omitted. Changes are
// sorted by address.
func Plan(desired, actual map[string]map[string]string, forceNew map[string]bool) ([]Change, Summary) {
	// TODO: union of addresses, sorted; create / delete / update / replace.
	return nil, Summary{}
}

func main() {
	desired := map[string]map[string]string{
		"aws_s3_bucket.assets": {"bucket": "hello-assets-v2", "tag.env": "staging"},
		"aws_s3_bucket.logs":   {"bucket": "hello-logs", "tag.env": "staging"},
	}
	actual := map[string]map[string]string{
		"aws_s3_bucket.assets": {"bucket": "hello-assets", "tag.env": "staging"},
	}
	fmt.Println(Plan(desired, actual, map[string]bool{"bucket": true}))
}
`

const planSolution = `package main

import (
	"fmt"
	"maps"
	"slices"
)

type Action string

const (
	Create  Action = "create"
	Update  Action = "update"
	Replace Action = "replace"
	Delete  Action = "delete"
)

type Change struct {
	Addr   string
	Action Action
}

// Summary counts like Terraform's "Plan: 1 to add, 2 to change, 0 to destroy".
// A replacement counts as one add and one destroy.
type Summary struct{ Add, Change, Destroy int }

// Plan compares desired (from configuration) with actual (refreshed state),
// both keyed by resource address. A resource whose attributes differ is
// updated in place, unless one of the differing attributes is in forceNew:
// then it must be replaced. Unchanged resources are omitted. Changes are
// sorted by address.
func Plan(desired, actual map[string]map[string]string, forceNew map[string]bool) ([]Change, Summary) {
	all := map[string]bool{}
	for a := range desired {
		all[a] = true
	}
	for a := range actual {
		all[a] = true
	}
	var out []Change
	var sum Summary
	for _, addr := range slices.Sorted(maps.Keys(all)) {
		want, inConfig := desired[addr]
		have, exists := actual[addr]
		switch {
		case inConfig && !exists:
			out = append(out, Change{addr, Create})
			sum.Add++
		case !inConfig && exists:
			out = append(out, Change{addr, Delete})
			sum.Destroy++
		default:
			changed, replace := false, false
			keys := map[string]bool{}
			for k := range want {
				keys[k] = true
			}
			for k := range have {
				keys[k] = true
			}
			for k := range keys {
				wv, wok := want[k]
				hv, hok := have[k]
				if wv != hv || wok != hok {
					changed = true
					if forceNew[k] {
						replace = true
					}
				}
			}
			switch {
			case replace:
				out = append(out, Change{addr, Replace})
				sum.Add++
				sum.Destroy++
			case changed:
				out = append(out, Change{addr, Update})
				sum.Change++
			}
		}
	}
	return out, sum
}

func main() {
	desired := map[string]map[string]string{
		"aws_s3_bucket.assets": {"bucket": "hello-assets-v2", "tag.env": "staging"},
		"aws_s3_bucket.logs":   {"bucket": "hello-logs", "tag.env": "staging"},
	}
	actual := map[string]map[string]string{
		"aws_s3_bucket.assets": {"bucket": "hello-assets", "tag.env": "staging"},
	}
	fmt.Println(Plan(desired, actual, map[string]bool{"bucket": true}))
}
`

const planTest = `package main

import (
	"slices"
	"testing"
)

type res = map[string]map[string]string

var forceNew = map[string]bool{"bucket": true, "region": true}

func TestPlan(t *testing.T) {
	desired := res{
		"aws_s3_bucket.a": {"bucket": "a", "tag.env": "prod"},           // tag changes: update
		"aws_s3_bucket.b": {"bucket": "b-v2", "tag.env": "prod"},        // name changes: replace
		"aws_s3_bucket.c": {"bucket": "c"},                              // missing: create
		"aws_s3_bucket.d": {"bucket": "d", "tag.env": "prod"},           // unchanged
		"aws_s3_bucket.e": {"bucket": "e", "tag.env": "prod", "x": "1"}, // attribute added: update
		"aws_s3_bucket.g": {"bucket": "g", "tag.env": "prod"},           // region removed: replace
	}
	actual := res{
		"aws_s3_bucket.a": {"bucket": "a", "tag.env": "staging"},
		"aws_s3_bucket.b": {"bucket": "b", "tag.env": "prod"},
		"aws_s3_bucket.d": {"bucket": "d", "tag.env": "prod"},
		"aws_s3_bucket.e": {"bucket": "e", "tag.env": "prod"},
		"aws_s3_bucket.f": {"bucket": "f"}, // not in config: delete
		"aws_s3_bucket.g": {"bucket": "g", "tag.env": "prod", "region": "eu-west-1"},
	}
	got, sum := Plan(desired, actual, forceNew)
	want := []Change{
		{"aws_s3_bucket.a", Update},
		{"aws_s3_bucket.b", Replace},
		{"aws_s3_bucket.c", Create},
		{"aws_s3_bucket.e", Update},
		{"aws_s3_bucket.f", Delete},
		{"aws_s3_bucket.g", Replace},
	}
	if !slices.Equal(got, want) {
		t.Fatalf("changes:\\n got %v\\nwant %v", got, want)
	}
	if want := (Summary{Add: 3, Change: 2, Destroy: 3}); sum != want {
		t.Fatalf("summary = %+v, want %+v", sum, want)
	}
}

func TestNoChanges(t *testing.T) {
	r := res{"aws_s3_bucket.a": {"bucket": "a"}}
	got, sum := Plan(r, res{"aws_s3_bucket.a": {"bucket": "a"}}, forceNew)
	if len(got) != 0 || sum != (Summary{}) {
		t.Fatalf("identical worlds: got %v %+v, want no changes", got, sum)
	}
	got, sum = Plan(res{}, res{}, forceNew)
	if len(got) != 0 || sum != (Summary{}) {
		t.Fatalf("empty worlds: got %v %+v, want no changes", got, sum)
	}
}
`

const driftStarter = `package main

import (
	"fmt"
)

// Drift compares the recorded state with what really exists (both keyed by
// resource address) and describes every difference, sorted:
//   - "ADDR: deleted outside the tool" if a recorded resource no longer exists;
//   - "ADDR.ATTR: \\"OLD\\" -> \\"NEW\\"" (with %q quoting) for every attribute whose
//     value differs; an attribute missing on one side counts as "".
//
// Real resources that are not in the state are not managed by the tool and
// are ignored.
func Drift(state, real map[string]map[string]string) []string {
	// TODO
	return nil
}

func main() {
	state := map[string]map[string]string{
		"aws_s3_bucket.assets": {"versioning": "Enabled"},
	}
	real := map[string]map[string]string{
		"aws_s3_bucket.assets": {"versioning": "Suspended"},
	}
	for _, d := range Drift(state, real) {
		fmt.Println(d)
	}
}
`

const driftSolution = `package main

import (
	"fmt"
	"maps"
	"slices"
)

// Drift compares the recorded state with what really exists (both keyed by
// resource address) and describes every difference, sorted:
//   - "ADDR: deleted outside the tool" if a recorded resource no longer exists;
//   - "ADDR.ATTR: \\"OLD\\" -> \\"NEW\\"" (with %q quoting) for every attribute whose
//     value differs; an attribute missing on one side counts as "".
//
// Real resources that are not in the state are not managed by the tool and
// are ignored.
func Drift(state, real map[string]map[string]string) []string {
	var out []string
	for addr, rec := range state {
		got, ok := real[addr]
		if !ok {
			out = append(out, addr+": deleted outside the tool")
			continue
		}
		keys := maps.Clone(rec)
		maps.Copy(keys, got)
		for k := range keys {
			if rec[k] != got[k] {
				out = append(out, fmt.Sprintf("%s.%s: %q -> %q", addr, k, rec[k], got[k]))
			}
		}
	}
	slices.Sort(out)
	return out
}

func main() {
	state := map[string]map[string]string{
		"aws_s3_bucket.assets": {"versioning": "Enabled"},
	}
	real := map[string]map[string]string{
		"aws_s3_bucket.assets": {"versioning": "Suspended"},
	}
	for _, d := range Drift(state, real) {
		fmt.Println(d)
	}
}
`

const driftTest = `package main

import (
	"slices"
	"testing"
)

func TestDrift(t *testing.T) {
	state := map[string]map[string]string{
		"aws_s3_bucket.assets":        {"versioning": "Enabled", "tag.env": "prod"},
		"aws_s3_bucket.logs":          {"versioning": "Enabled"},
		"aws_security_group.web":      {"ingress": "443", "egress": "all"},
		"aws_security_group.internal": {"ingress": "8080"},
	}
	real := map[string]map[string]string{
		"aws_s3_bucket.assets":        {"versioning": "Suspended", "tag.env": "prod"},
		"aws_security_group.web":      {"ingress": "443,22", "egress": "all", "tag.owner": "bob"},
		"aws_security_group.internal": {"ingress": "8080"},
		"aws_instance.handmade":       {"type": "t3.micro"},
	}
	want := []string{
		\`aws_s3_bucket.assets.versioning: "Enabled" -> "Suspended"\`,
		\`aws_s3_bucket.logs: deleted outside the tool\`,
		\`aws_security_group.web.ingress: "443" -> "443,22"\`,
		\`aws_security_group.web.tag.owner: "" -> "bob"\`,
	}
	if got := Drift(state, real); !slices.Equal(got, want) {
		t.Fatalf("Drift:\\n got %q\\nwant %q", got, want)
	}
}

func TestNoDrift(t *testing.T) {
	s := map[string]map[string]string{"a.b": {"x": "1"}}
	if got := Drift(s, map[string]map[string]string{"a.b": {"x": "1"}, "c.d": {}}); len(got) != 0 {
		t.Fatalf("Drift = %q, want none", got)
	}
}

func TestRemovedAttribute(t *testing.T) {
	got := Drift(map[string]map[string]string{"a.b": {"x": "1", "y": "2"}}, map[string]map[string]string{"a.b": {"x": "1"}})
	want := []string{\`a.b.y: "2" -> ""\`}
	if !slices.Equal(got, want) {
		t.Fatalf("Drift = %q, want %q", got, want)
	}
}
`

const mainTf = `terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
  backend "s3" {
    bucket       = "example-terraform-state"
    key          = "hello/staging.tfstate"
    region       = "eu-west-1"
    use_lockfile = true
  }
}

provider "aws" {
  region = "eu-west-1"
}

resource "aws_s3_bucket" "assets" {
  bucket = "example-hello-assets-staging"
  tags = {
    env = "staging"
  }
}

resource "aws_s3_bucket_versioning" "assets" {
  bucket = aws_s3_bucket.assets.id
  versioning_configuration {
    status = "Enabled"
  }
}

output "assets_bucket_arn" {
  value = aws_s3_bucket.assets.arn
}`

export const lesson: Lesson = {
  id: 'b6-iac-principles',
  moduleId: 'b6-m6-iac',
  title: 'Infrastructure as code',
  minutes: 16,
  glossary: ['sd-iac', 'sd-drift', 'sd-immutable-infrastructure'],
  objectives: [
    'Explain declarative desired state and how a tool turns it into a plan of create, update, replace and delete actions',
    'Describe the role of the state file, refresh and locking, and what drift is',
    'Read a Terraform configuration and plan, and recognize changes that force replacement',
    'Compare Terraform/OpenTofu, Pulumi and CloudFormation and organize code into modules and environments',
  ],
  skills: ['cloud', 'production'],
  intro: md(
    "Clicking through a cloud console works for one bucket. It does not work for three environments with dozens of networks, databases, queues and permissions that must match, be reviewed, and be rebuilt after a disaster. Nobody remembers which checkbox was ticked eight months ago.",
    "**Infrastructure as code (IaC)** describes infrastructure in text files kept in version control. Changes go through the same review, history and CI as application code, and the same files can create an identical staging and production environment. Most modern tools are **declarative**: you describe the end state (\"a bucket named X with versioning on\"), and the tool works out which API calls get there from wherever things are now.",
    "This lesson builds the core loop that Terraform, OpenTofu, Pulumi and CloudFormation share, **refresh → diff → plan → apply**, and the two problems that come with it: keeping the tool's **state** correct, and **drift** when someone changes infrastructure behind the tool's back.",
  ),
  analogy: md(
    "IaC is a building's blueprint plus an inventory. The **blueprint** (configuration) says what should exist. The **inventory** (state) records what the builders believe they built and which physical object corresponds to each line of the blueprint. Before any work, a surveyor walks the site (**refresh**) and notes anything that differs from the inventory: someone knocked down a wall without telling anyone (**drift**).",
    "The foreman then compares blueprint and surveyed reality and writes a work order (**plan**): build this, repaint that, demolish and rebuild this one because foundations cannot be moved. Only after someone signs the work order do the builders start (**apply**). Lose the inventory, and the foreman no longer knows the existing house is \"his\", so he orders a second one.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'iac' } },
    caption: md(
      "Simulation (model) of Terraform's three views: the configuration (desired state), the state file (what Terraform last recorded) and the real infrastructure. Play the tour: the first plan adds 2 resources, apply creates them, and the next plan says \"No changes\". Then add a tag (an in-place `~` update), toggle versioning in the \"console\" (drift reported by refresh), or rename the bucket (`-/+` replacement: the narration turns red).",
    ),
  },
  internals: md(
    "### Three views of the world",
    "- **Configuration**: the desired state you write (`.tf` files, a Pulumi program, a CloudFormation template).\n- **State**: the tool's record of what it manages, mapping each resource address (`aws_s3_bucket.assets`) to a real object id and its last known attributes. Terraform keeps it in a state file, usually in a remote backend; CloudFormation keeps it inside the service as a stack; Pulumi in its backend.\n- **Reality**: what the cloud APIs report right now.",
    "### The loop",
    "1. **Refresh**: for every resource in state, read the real object and update the recorded attributes. Differences between the old state and reality are **drift**. Resources the tool has no state for are invisible to it.\n2. **Diff**: compare configuration with the refreshed state, resource by resource and attribute by attribute.\n3. **Plan**: turn the diff into actions: `+` create (in config, not in state), `-` destroy (in state, not in config), `~` update in place, and `-/+` replace when an attribute cannot be changed in place (the provider marks it \"forces replacement\", e.g. a bucket's name). Dependencies between resources (`aws_s3_bucket.assets.id` referenced by the versioning resource) order the actions as a graph.\n4. **Apply**: call the APIs in dependency order, then write the new state. Running it again with no config change produces an empty plan: declarative tools are **idempotent**.",
    "### State is critical data",
    "State maps code to real objects, may contain secrets (generated passwords, connection strings), and must have a single writer at a time. Store it in a remote backend with encryption, versioning and **locking** (Terraform's S3 backend supports `use_lockfile = true`, added in 1.10 and generally available since 1.11; other backends lock natively), so two `apply`s never run at once. Never hand-edit it; use `terraform state mv`/`rm` or `import` blocks.",
    "### Declarative vs imperative",
    "A script of API calls (`aws s3api create-bucket ...`) is imperative: it says *how*, and running it twice fails or creates duplicates. A declarative config says *what*; the tool computes the how from the current state. Pulumi and the AWS CDK let you write the desired state in a general-purpose language (Go, TypeScript, Python), but the engine underneath is still declarative: the program produces a resource graph that is diffed against state.",
  ),
  deepDive: md(
    "### Modules and environments",
    "A **module** is a reusable group of resources with inputs (variables) and outputs, like a function. Environments are usually separate root configurations (or workspaces) with **separate state**, each calling the same modules with different inputs:",
    fence(`module "assets" {
  source = "../../modules/bucket"
  name   = "example-hello-assets-prod"
  env    = "prod"
}`, 'hcl fragment'),
    "Separate state per environment (and per large system) limits the **blast radius** of a mistaken apply and keeps plans fast. Very large single states make every plan slow and every apply risky.",
    "### Immutable infrastructure",
    "Declarative tools can patch resources in place, but for servers the more robust pattern is to replace them: bake a new machine or container image and roll it out, rather than SSH-ing in to change packages. Lesson b6-iac-gitops covers this and GitOps, which applies the same desired-state loop continuously instead of on demand.",
  ),
  tradeoffs: md(
    "### Choosing a tool",
    "- **Terraform / OpenTofu** (HCL, many providers for clouds, DNS, SaaS): one language for everything, large ecosystem, explicit plan step. Cost: you operate the state backend, and HCL is limited for complex logic. OpenTofu is an open-source fork of Terraform with a compatible language.\n- **Pulumi / AWS CDK** (Go, TypeScript, Python...): loops, functions, tests and types from a real language. Cost: easier to write clever, hard-to-review code; CDK targets CloudFormation on AWS only.\n- **CloudFormation / Azure Resource Manager (Bicep)**: native to one cloud, state managed by the provider, no backend to run. Cost: one cloud only, and new services sometimes arrive in the native tool later than in the cloud's API (or earlier than in third-party providers).",
    "### What to manage as code",
    "Long-lived, shared infrastructure (networks, clusters, databases, IAM, DNS) benefits most. Short-lived application deployments often live in a different loop (Kubernetes manifests via CI/CD or GitOps). Putting everything in one giant Terraform state couples teams and slows everyone; splitting too finely makes cross-references painful. Split along ownership and change rate.",
    "### Plan review is the safety net",
    "IaC makes destructive changes as easy as constructive ones: one renamed attribute can plan to destroy a production database. Human review of the plan (not just the code diff), `prevent_destroy` on critical resources, and policy checks in CI are the counterweight.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `$ plan
drift: aws_s3_bucket.assets.versioning changed outside the tool: "Enabled" -> "Suspended"
  ~ aws_s3_bucket.assets (update in place)
      versioning: "Suspended" -> "Enabled"
  + aws_s3_bucket.logs (create)
  - aws_s3_bucket.old_cache (destroy)
$ apply
$ plan
  No changes. Infrastructure matches the configuration.`,
  },
  walkthrough: [
    { lines: [9, 13], text: "A deliberately tiny model: each resource is an address and a map of attributes. Real tools add ids, types, provider schemas and dependency edges, but the core data is the same." },
    { lines: [15, 34], text: "**Refresh**. Only addresses that are in state are read back from reality; anything that differs from the recorded value is reported as drift, and the refreshed state holds the real values. Iterating over `slices.Sorted(maps.Keys(...))` keeps output deterministic (Go map iteration order is random)." },
    { lines: [37, 45], text: "**Plan** starts from the union of addresses in the configuration and in the (refreshed) state." },
    { lines: [46, 60], text: "For each address: in config only → create; in state only → destroy (that is how deleting a block of code deletes infrastructure); in both but different → update, listing each attribute that changes from the current value to the desired one." },
    { lines: [66, 69], text: "An empty plan is the success condition of a declarative tool: reality already matches the configuration." },
    { lines: [72, 85], text: "The scenario: config wants `assets` and `logs`; state knows `assets` and a forgotten `old_cache`; in reality someone suspended versioning on `assets` in the console." },
    { lines: [87, 97], text: "The first plan reports the drift and proposes to fix it, create `logs` and destroy `old_cache`. Apply makes reality equal the configuration and records it. The second plan is empty: running the tool again is safe." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'iac' } },
    instructions: md(
      "**In the simulation:**",
      "1. After the tour has applied, tick \"rename the bucket\" and plan. The plan shows `-/+` (must be replaced) and \"2 to destroy\": a rename destroys the bucket and every object in it. Read every plan for `destroy` before applying.\n2. Use \"console: toggle versioning\" and plan: refresh reports \"Objects have changed outside of Terraform\" and the plan sets it back. Decide whether the manual change was an emergency fix that belongs in the code, or drift to revert.",
      "**In the Go example (real execution):**",
      "1. Delete line 78 (the `assets` entry in the state): the state file has lost track of an existing bucket. Run it: no drift is reported for `assets`, and the plan says `+ aws_s3_bucket.assets (create)` for a bucket that already exists. A real apply would fail (bucket names are unique) or, for resources without unique names, create a duplicate. Recovery is to **import** the existing object into state, not to create it.\n2. Restore line 78 and delete line 74 instead (someone removed the `assets` block while \"cleaning up\" the code). The plan now says `- aws_s3_bucket.assets (destroy)`: removing code is how you ask a declarative tool to destroy a resource, so deleting a block is never a harmless refactor.",
      "Why: the tool can only reason about what its state tells it. Losing or corrupting state, or editing infrastructure outside the tool, breaks the mapping between code and reality, and the plan becomes wrong in ways that look perfectly reasonable.",
    ),
  },
  production: md(
    "### A minimal Terraform configuration",
    fence(mainTf, 'hcl'),
    "- `required_providers` pins the provider source and a version range; commit the generated `.terraform.lock.hcl` so every run uses the same provider build.\n- The `s3` backend stores state remotely, and `use_lockfile = true` (Terraform 1.10+) takes a lock so two applies cannot run at once. Enable versioning and encryption on the state bucket.\n- Resources refer to each other (`aws_s3_bucket.assets.id`), which gives Terraform the dependency graph.",
    "### Workflow in CI",
    fence(`terraform fmt -check
terraform init -input=false
terraform validate
terraform plan -input=false -out=tfplan     # on the pull request; post the plan for review
terraform apply -input=false tfplan         # after merge: apply exactly the reviewed plan`, 'bash'),
    "- Apply the **saved plan** (`-out` then `apply tfplan`), so what runs is what was reviewed; Terraform refuses to apply a saved plan if the state changed since it was made.\n- Run a scheduled `terraform plan -refresh-only` (or `plan -detailed-exitcode`, which exits 2 when there are changes) to detect drift and alert on it.\n- Give CI short-lived cloud credentials (OIDC federation) scoped to the environment; humans get read-only console access in production so drift stays rare.\n- Protect critical resources with `lifecycle { prevent_destroy = true }` and policy checks (e.g. \"no public buckets\") on the plan.",
  ),
  mistakes: [
    {
      title: 'Local state on a laptop',
      wrong: `terraform {
  # no backend block: state is written to ./terraform.tfstate
}`,
      right: `terraform {
  backend "s3" {
    bucket       = "example-terraform-state"
    key          = "hello/prod.tfstate"
    region       = "eu-west-1"
    use_lockfile = true
  }
}`,
      explanation: "Local state lives on one machine: colleagues and CI cannot see it, two people can apply at once, and a lost laptop means a lost mapping between code and infrastructure. It may also contain secrets that end up committed by accident. Use a remote, locked, versioned, encrypted backend from day one.",
    },
    {
      title: 'Applying without reading the plan',
      wrong: `terraform apply -auto-approve`,
      right: `terraform plan -out=tfplan   # reviewed: 0 to destroy
terraform apply tfplan`,
      explanation: "A renamed resource, a changed `forces replacement` attribute or a deleted module call can destroy production data, and `-auto-approve` against an unreviewed plan gives no chance to notice. Review the plan, and look specifically for `destroy` and `-/+`.",
    },
    {
      title: 'Fixing things in the console',
      explanation: "A manual change during an incident is sometimes necessary, but if it is not written back into code, the next `apply` silently reverts it (or the next plan is full of surprises). Either codify the change right after the incident, or revert it. Detect drift on a schedule so it never piles up.",
    },
    {
      title: 'Renaming a resource address without telling the tool',
      wrong: `# before: resource "aws_s3_bucket" "assets" { ... }
resource "aws_s3_bucket" "static_assets" {
  bucket = "example-hello-assets-staging"
}`,
      right: `resource "aws_s3_bucket" "static_assets" {
  bucket = "example-hello-assets-staging"
}

moved {
  from = aws_s3_bucket.assets
  to   = aws_s3_bucket.static_assets
}`,
      explanation: "To the tool, a new address is a new resource: the plan destroys `assets` and creates `static_assets`, even though only the name in code changed. A `moved` block (or `terraform state mv`) updates the state mapping instead, and the plan shows no infrastructure change.",
    },
  ],
  bestPractices: [
    "Keep all long-lived infrastructure in code, reviewed through pull requests, with the plan posted for review.",
    "Store state remotely with locking, versioning and encryption; split state by environment and ownership.",
    "Apply only saved, reviewed plans from CI with short-lived credentials; keep humans read-only in production consoles.",
    "Detect drift on a schedule and either codify or revert every manual change.",
    "Use modules for repeated patterns, pin provider versions, and protect critical resources with prevent_destroy.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "What does refresh (the first step of `terraform plan`) do?",
      options: [
        'Downloads the latest provider versions',
        'Reads the real objects for every resource in state and updates the recorded attributes, revealing drift',
        'Scans the cloud account for all resources and adds them to state',
        'Re-applies the last configuration',
      ],
      answer: 1,
      explanation: "Refresh reads back the resources the state already knows about. It does not discover unmanaged resources (bringing those under management is an explicit `import`) and does not change infrastructure.",
    },
    {
      kind: 'predict',
      prompt: "A tiny plan function decides actions per resource. What does it print?",
      code: `package main

import "fmt"

func action(inConfig, inState, changed, forceNew bool) string {
	switch {
	case inConfig && !inState:
		return "create"
	case !inConfig && inState:
		return "destroy"
	case changed && forceNew:
		return "replace"
	case changed:
		return "update"
	}
	return "no-op"
}

func main() {
	fmt.Println(action(true, true, true, true))   // bucket renamed
	fmt.Println(action(true, true, true, false))  // tag changed
	fmt.Println(action(false, true, false, false)) // block deleted from code
	fmt.Println(action(true, true, false, false)) // nothing changed
}`,
      answer: `replace
update
destroy
no-op`,
      explanation: "A changed attribute that cannot be updated in place (a bucket's name) forces **replacement**: destroy and create. A tag is updated in place. Removing a resource from the configuration while it is still in state plans a **destroy**. Matching config and state is a no-op, which is why repeated applies are safe.",
    },
    {
      kind: 'mcq',
      prompt: "Two engineers run `terraform apply` against the same state at the same time. What prevents them from corrupting it?",
      options: ['The provider version lock file', 'State locking in the backend', 'The plan file', 'Nothing: Terraform merges the two states'],
      answer: 1,
      explanation: "The backend's lock (for example the S3 backend with `use_lockfile = true`) lets only one operation write state at a time; the second waits or fails. `.terraform.lock.hcl` pins provider versions, which is a different kind of lock.",
    },
    {
      kind: 'findbug',
      prompt: "A refactor of this configuration was meant to be a no-op, but the plan wants to destroy and recreate the bucket. Which line is responsible?",
      code: `resource "aws_s3_bucket" "assets" {
  bucket = "example-hello-assets-prod"
  tags = {
    env  = "prod"
    team = "web"
  }
}

resource "aws_s3_bucket_versioning" "assets" {
  bucket = aws_s3_bucket.assets.id
  versioning_configuration {
    status = "Enabled"
  }
}

# previously: bucket = "example-hello-assets-production"`,
      bugLines: [2],
      explanation: "The bucket's name changed from `example-hello-assets-production` to `example-hello-assets-prod`. A bucket name cannot be changed in place, so the plan is `-/+` (destroy and create), which deletes the existing bucket. Tags are updated in place and are harmless.",
    },
  ],
  exercises: [
    {
      id: 'b6-iac-ex1',
      title: 'Compute a plan with replacements',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Plan(desired, actual, forceNew)`. Both worlds map a resource address to its attributes. For each address in either world, sorted:",
        "- only in `desired` → `Create`; only in `actual` → `Delete`;\n- in both with differing attributes → `Update`, or `Replace` if any differing attribute is listed in `forceNew` (an attribute present on one side only counts as differing);\n- identical → no entry.",
        "Also return a `Summary` like Terraform's \"Plan: N to add, N to change, N to destroy\", where a replacement counts as one add and one destroy.",
      ),
      starter: planStarter,
      solution: planSolution,
      hints: [
        "Collect the union of addresses into a map, then iterate `slices.Sorted(maps.Keys(all))`.",
        "For a resource in both worlds, take the union of attribute keys and compare with the comma-ok form so a missing key differs from an empty value.",
        "Decide replace vs update only after looking at every differing attribute.",
      ],
      check: { type: 'test', testCode: planTest },
      expectedOutputDescription: "`go test` passes `TestPlan` and `TestNoChanges`.",
    },
    {
      id: 'b6-iac-ex2',
      title: 'Detect drift',
      kind: 'challenge',
      difficulty: 'easy',
      prompt: md(
        "Implement `Drift(state, real)`, the report a scheduled drift check would send:",
        "- for each address in `state` that is missing from `real`: `\"ADDR: deleted outside the tool\"`;\n- for each attribute whose value differs (missing counts as `\"\"`): `ADDR.ATTR: \"OLD\" -> \"NEW\"`, formatted with `fmt.Sprintf(\"%s.%s: %q -> %q\", ...)`;\n- resources in `real` but not in `state` are unmanaged: ignore them;\n- return the lines sorted.",
      ),
      starter: driftStarter,
      solution: driftSolution,
      hints: [
        "Build the union of attribute keys with `maps.Clone` and `maps.Copy`, then compare `rec[k]` with `got[k]` (a missing key reads as \"\").",
        "Collect all lines, then `slices.Sort` once at the end.",
      ],
      check: { type: 'test', testCode: driftTest },
      expectedOutputDescription: "`go test` passes `TestDrift`, `TestNoDrift` and `TestRemovedAttribute`.",
    },
  ],
  realWorld: md(
    "- **Terraform**: the official docs describe the plan command, state, remote backends (including the S3 backend's lock file option) and the `lifecycle` and `moved` blocks used above. OpenTofu documents the same workflow for its open-source fork.\n- **Pulumi and CloudFormation**: Pulumi's docs describe programs in general-purpose languages (including Go) producing a desired resource graph; AWS CloudFormation's user guide describes stacks, change sets (its equivalent of a plan) and drift detection.\n- **The idea**: Martin Fowler's bliki entry on infrastructure as code summarizes the practices (definition files, self-documented systems, versioned and reviewed changes) and links IaC to immutable and disposable infrastructure.",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l2-maps-idioms', 'l3-iterators', 'l7-cicd-pipeline'],
    note: md(
      "The example is map and slice code: `maps.Keys`, `slices.Sorted`, `maps.Equal` and `maps.Clone` from the standard library make deterministic diffs short. Terraform itself and most of its providers are written in Go, and the Kubernetes controllers in the next lessons run the same desired-vs-actual comparison continuously. The Go track's map and iterator lessons cover these helpers, and its CI/CD lessons show where a `terraform plan` step fits in a pipeline.",
    ),
  },
  summary: [
    'IaC keeps infrastructure in versioned, reviewed files; declarative tools compute actions from desired state.',
    'The loop is refresh → diff → plan → apply; a second apply with no change is a no-op.',
    'State maps code to real objects: keep it remote, locked, versioned and encrypted; lost state means the tool forgets what it owns.',
    'Drift is any change made outside the tool; detect it on a schedule, then codify or revert.',
    'Read every plan for destroy and replace (-/+); apply only reviewed, saved plans.',
  ],
  furtherReading: [
    { title: 'Terraform language documentation', url: 'https://developer.hashicorp.com/terraform/language', kind: 'official' },
    { title: 'Terraform: plan command', url: 'https://developer.hashicorp.com/terraform/cli/commands/plan', kind: 'official' },
    { title: 'Terraform: state', url: 'https://developer.hashicorp.com/terraform/language/state', kind: 'official' },
    { title: 'Terraform: S3 backend', url: 'https://developer.hashicorp.com/terraform/language/backend/s3', kind: 'official' },
    { title: 'OpenTofu documentation', url: 'https://opentofu.org/docs/', kind: 'official' },
    { title: 'AWS CloudFormation user guide', url: 'https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/Welcome.html', kind: 'official' },
    { title: 'Martin Fowler: Infrastructure As Code', url: 'https://martinfowler.com/bliki/InfrastructureAsCode.html', kind: 'blog' },
  ],
  thinking: {
    model:
      'Infrastructure as code is a three-way conversation between what the files say, what the state file remembers, and what really exists. Every surprise is two of those three disagreeing, and the plan is where you find out before it matters.',
    questions: [
      'Does the plan show any destroy or replace, and do we understand why?',
      'Where is the state stored, is it locked during applies, and is it backed up?',
      'Has anything been changed by hand outside the tool since the last apply?',
      'If we rename or move a resource in code, will the tool think it is a new one?',
      'Can we apply the same code twice and get no changes?',
    ],
    approach: [
      'Keep state remote, locked, versioned and encrypted from the first day.',
      'Run plan on every change in CI, save it, and have a human read it for -/+ and destroy lines.',
      'Apply only the reviewed, saved plan, from automation rather than laptops.',
      'Detect drift on a schedule; for each finding, either codify the change or revert it.',
      'Use moved blocks or state commands when refactoring resource addresses, so renames do not destroy and recreate.',
    ],
    rulesOfThumb: [
      'Read every plan; destroy is one line among hundreds.',
      'Console changes are debt; codify them or they will be reverted at the next apply.',
      'Lost state means the tool forgets what it owns; protect state like a database.',
      'Small, separate state files limit the blast radius of a bad apply.',
    ],
    misconceptions: [
      {
        myth: 'The code is the truth about what exists.',
        reality: 'Reality can drift, and the tool only knows what is in state; all three must be reconciled.',
      },
      {
        myth: 'Renaming a resource in code is harmless.',
        reality: 'Without telling the tool, it plans to destroy the old address and create a new one.',
      },
    ],
    models: ['where-is-the-state', 'blast-radius', 'reversible-decisions'],
  },
}
