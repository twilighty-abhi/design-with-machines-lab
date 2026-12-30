import type { Lesson } from '../../../../types/content.ts'
import { md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"fmt"
	"slices"
	"strings"
)

type User struct {
	ID    string
	Roles []string
	Dept  string
}

type Doc struct {
	ID, Owner, Dept string
	Confidential    bool
}

// ---- RBAC: users get roles, roles get permissions ----

var rolePerms = map[string][]string{
	"viewer": {"doc:read"},
	"editor": {"doc:read", "doc:write"},
	"admin":  {"doc:read", "doc:write", "doc:delete"},
}

func hasPerm(u User, perm string) bool {
	for _, r := range u.Roles {
		if slices.Contains(rolePerms[r], perm) {
			return true
		}
	}
	return false // deny by default
}

// ---- ABAC: rules over attributes of user, resource, action ----

func abac(u User, action string, d Doc) bool {
	if d.Confidential && u.Dept != d.Dept {
		return false // confidential docs stay inside their department
	}
	return action == "doc:read" || u.ID == d.Owner
}

// ---- ReBAC: relationship tuples, Zanzibar style ----

type Tuple struct{ Object, Relation, Subject string }

var tuples = []Tuple{
	{"doc:roadmap", "owner", "user:alice"},
	{"doc:roadmap", "viewer", "group:eng#member"}, // a userset, not a user
	{"group:eng", "member", "user:carol"},
}

// Check: does subject have relation on object? owner implies viewer.
func Check(object, relation, subject string) bool {
	for _, t := range tuples {
		if t.Object != object {
			continue
		}
		if t.Relation == relation || (relation == "viewer" && t.Relation == "owner") {
			if t.Subject == subject {
				return true
			}
			if obj, rel, ok := strings.Cut(t.Subject, "#"); ok && Check(obj, rel, subject) {
				return true
			}
		}
	}
	return false
}

// ---- One decision point combining role and object-level checks ----

func Authorize(u User, action string, d Doc) bool {
	return hasPerm(u, action) && abac(u, action, d)
}

func main() {
	alice := User{ID: "alice", Roles: []string{"editor"}, Dept: "eng"}
	bob := User{ID: "bob", Roles: []string{"editor"}, Dept: "sales"}
	vic := User{ID: "vic", Roles: []string{"viewer"}, Dept: "eng"}
	spec := Doc{ID: "spec", Owner: "alice", Dept: "eng", Confidential: true}
	memo := Doc{ID: "memo", Owner: "bob", Dept: "sales"}

	fmt.Println("RBAC only, bob write spec:", hasPerm(bob, "doc:write"))
	for _, c := range []struct {
		u      User
		action string
		d      Doc
	}{
		{alice, "doc:write", spec},
		{bob, "doc:write", spec},
		{bob, "doc:read", spec},
		{vic, "doc:read", spec},
		{vic, "doc:write", spec},
		{alice, "doc:write", memo},
		{alice, "doc:delete", spec},
	} {
		fmt.Printf("%-5s %-10s %-4s -> %v\\n", c.u.ID, c.action, c.d.ID, Authorize(c.u, c.action, c.d))
	}

	fmt.Println("ReBAC carol viewer roadmap:", Check("doc:roadmap", "viewer", "user:carol"))
	fmt.Println("ReBAC alice viewer roadmap:", Check("doc:roadmap", "viewer", "user:alice"))
	fmt.Println("ReBAC dave  viewer roadmap:", Check("doc:roadmap", "viewer", "user:dave"))
	fmt.Println("ReBAC carol owner  roadmap:", Check("doc:roadmap", "owner", "user:carol"))
}
`

const rbacHead = `package main

import (
	"fmt"
	"slices"
)

type Role struct {
	Perms    []string
	Inherits []string // roles whose permissions this role also has
}

type Policy map[string]Role

`

const rbacMain = `
func main() {
	p := Policy{
		"viewer": {Perms: []string{"doc:read"}},
		"editor": {Perms: []string{"doc:write"}, Inherits: []string{"viewer"}},
		"admin":  {Perms: []string{"doc:delete", "user:manage"}, Inherits: []string{"editor"}},
	}
	fmt.Println(p.Can([]string{"admin"}, "doc:read"))
	fmt.Println(p.Can([]string{"viewer"}, "doc:write"))
}
`

const rbacStarter = rbacHead + `// Can reports whether any of the user's roles grants perm, directly or through
// inheritance (transitively). Unknown roles grant nothing. Inheritance data may
// contain cycles (a misconfiguration) and Can must still terminate.
func (p Policy) Can(roles []string, perm string) bool {
	// TODO: follow Inherits transitively, remembering visited roles.
	for _, r := range roles {
		if slices.Contains(p[r].Perms, perm) {
			return true
		}
	}
	return false
}
` + rbacMain

const rbacSolution = rbacHead + `// Can reports whether any of the user's roles grants perm, directly or through
// inheritance (transitively). Unknown roles grant nothing. Inheritance data may
// contain cycles (a misconfiguration) and Can must still terminate.
func (p Policy) Can(roles []string, perm string) bool {
	seen := map[string]bool{}
	stack := slices.Clone(roles)
	for len(stack) > 0 {
		r := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if seen[r] {
			continue
		}
		seen[r] = true
		role, ok := p[r]
		if !ok {
			continue // unknown role: grants nothing
		}
		if slices.Contains(role.Perms, perm) {
			return true
		}
		stack = append(stack, role.Inherits...)
	}
	return false // deny by default
}
` + rbacMain

const rbacTest = `package main

import "testing"

func policy() Policy {
	return Policy{
		"viewer":  {Perms: []string{"doc:read"}},
		"editor":  {Perms: []string{"doc:write"}, Inherits: []string{"viewer"}},
		"admin":   {Perms: []string{"doc:delete", "user:manage"}, Inherits: []string{"editor"}},
		"auditor": {Perms: []string{"log:read"}},
		"loopA":   {Perms: []string{"a"}, Inherits: []string{"loopB"}},
		"loopB":   {Perms: []string{"b"}, Inherits: []string{"loopA"}},
	}
}

func TestDirect(t *testing.T) {
	p := policy()
	if !p.Can([]string{"viewer"}, "doc:read") {
		t.Fatal("viewer should read")
	}
	if !p.Can([]string{"auditor", "viewer"}, "doc:read") {
		t.Fatal("any role may grant the permission")
	}
}

func TestInheritance(t *testing.T) {
	p := policy()
	if !p.Can([]string{"editor"}, "doc:read") {
		t.Fatal("editor inherits doc:read from viewer")
	}
	if !p.Can([]string{"admin"}, "doc:read") {
		t.Fatal("admin inherits doc:read through editor -> viewer")
	}
}

func TestNoUpwardLeak(t *testing.T) {
	p := policy()
	if p.Can([]string{"viewer"}, "doc:write") {
		t.Fatal("viewer must not get editor permissions")
	}
	if p.Can([]string{"editor"}, "user:manage") {
		t.Fatal("editor must not get admin permissions")
	}
}

func TestDenyByDefault(t *testing.T) {
	p := policy()
	if p.Can(nil, "doc:read") {
		t.Fatal("no roles must grant nothing")
	}
	if p.Can([]string{"superuser"}, "doc:read") {
		t.Fatal("an unknown role must grant nothing")
	}
}

func TestCycleTerminates(t *testing.T) {
	p := policy()
	if !p.Can([]string{"loopA"}, "b") {
		t.Fatal("loopA inherits b from loopB")
	}
	if p.Can([]string{"loopA"}, "doc:read") {
		t.Fatal("cycle must not invent permissions")
	}
}
`

const rebacHead = `package main

import (
	"fmt"
	"slices"
	"strings"
)

// Tuple says Subject has Relation on Object. Subject is either a user
// ("user:carol") or a userset ("group:eng#member": everyone who is a member of group:eng).
type Tuple struct{ Object, Relation, Subject string }

type Store struct{ Tuples []Tuple }

// grantedBy lists the relations that imply a relation: an owner is also an
// editor and a viewer. Relations not listed imply only themselves.
var grantedBy = map[string][]string{
	"viewer": {"viewer", "editor", "owner"},
	"editor": {"editor", "owner"},
}

func rels(relation string) []string {
	if r, ok := grantedBy[relation]; ok {
		return r
	}
	return []string{relation}
}

`

const rebacMain = `
func main() {
	s := Store{Tuples: []Tuple{
		{"doc:roadmap", "viewer", "group:eng#member"},
		{"group:eng", "member", "group:backend#member"},
		{"group:backend", "member", "user:carol"},
	}}
	fmt.Println(s.Check("doc:roadmap", "viewer", "user:carol"))
	fmt.Println(s.Check("doc:roadmap", "editor", "user:carol"))
}
`

const rebacStarter = rebacHead + `// Check reports whether subject has relation on object, following usersets
// (nested groups) and implied relations. It must terminate on cyclic data.
func (s Store) Check(object, relation, subject string) bool {
	// TODO: when a tuple's Subject is a userset "obj#rel", check recursively
	// whether subject has rel on obj. Track visited "object#relation" pairs.
	_ = strings.Cut
	for _, t := range s.Tuples {
		if t.Object == object && slices.Contains(rels(relation), t.Relation) && t.Subject == subject {
			return true
		}
	}
	return false
}
` + rebacMain

const rebacSolution = rebacHead + `// Check reports whether subject has relation on object, following usersets
// (nested groups) and implied relations. It must terminate on cyclic data.
func (s Store) Check(object, relation, subject string) bool {
	return s.check(object, relation, subject, map[string]bool{})
}

func (s Store) check(object, relation, subject string, seen map[string]bool) bool {
	key := object + "#" + relation
	if seen[key] {
		return false // already being explored: a cycle adds nothing new
	}
	seen[key] = true
	for _, t := range s.Tuples {
		if t.Object != object || !slices.Contains(rels(relation), t.Relation) {
			continue
		}
		if t.Subject == subject {
			return true
		}
		if obj, rel, ok := strings.Cut(t.Subject, "#"); ok && s.check(obj, rel, subject, seen) {
			return true
		}
	}
	return false
}
` + rebacMain

const rebacTest = `package main

import "testing"

func store() Store {
	return Store{Tuples: []Tuple{
		{"doc:roadmap", "owner", "user:alice"},
		{"doc:roadmap", "viewer", "group:eng#member"},
		{"group:eng", "member", "group:backend#member"},
		{"group:backend", "member", "user:carol"},
		{"doc:budget", "editor", "user:dan"},
		{"group:a", "member", "group:b#member"},
		{"group:b", "member", "group:a#member"},
		{"group:b", "member", "user:erin"},
		{"doc:loop", "viewer", "group:a#member"},
	}}
}

func TestDirectAndImplied(t *testing.T) {
	s := store()
	if !s.Check("doc:roadmap", "owner", "user:alice") {
		t.Fatal("direct owner tuple")
	}
	if !s.Check("doc:roadmap", "viewer", "user:alice") {
		t.Fatal("owner implies viewer")
	}
	if !s.Check("doc:budget", "viewer", "user:dan") {
		t.Fatal("editor implies viewer")
	}
	if s.Check("doc:budget", "owner", "user:dan") {
		t.Fatal("editor must not imply owner")
	}
}

func TestNestedGroups(t *testing.T) {
	s := store()
	if !s.Check("doc:roadmap", "viewer", "user:carol") {
		t.Fatal("carol is in backend, backend is in eng, eng members view roadmap")
	}
	if s.Check("doc:roadmap", "editor", "user:carol") {
		t.Fatal("group viewers must not become editors")
	}
	if s.Check("doc:roadmap", "viewer", "user:mallory") {
		t.Fatal("unrelated user must be denied")
	}
}

func TestCycles(t *testing.T) {
	s := store()
	if !s.Check("doc:loop", "viewer", "user:erin") {
		t.Fatal("erin is in b, b is in a, a members view doc:loop")
	}
	if s.Check("doc:loop", "viewer", "user:mallory") {
		t.Fatal("cyclic groups must not grant access to outsiders")
	}
}
`

export const lesson: Lesson = {
  id: 'b7-sec-authz-models',
  moduleId: 'b7-m5-identity',
  title: 'Authorization models: RBAC, ABAC and ReBAC',
  minutes: 22,
  objectives: [
    'Explain role-based, attribute-based and relationship-based access control and the questions each answers well',
    'Check authorization at the object level, not just the route, and deny by default',
    'Separate policy decision from enforcement, and decide when a central policy service is worth it',
    'Implement role inheritance and a Zanzibar-style relationship check in Go, safely handling cycles',
  ],
  skills: ['security', 'backend'],
  intro: md(
    "Authentication tells you **who** is calling. Authorization decides **whether this caller may do this action on this resource, right now**. It is also where most API breaches happen: the OWASP API Security Top 10 (2023) lists Broken Object Level Authorization first, Broken Object Property Level Authorization third and Broken Function Level Authorization fifth. A logged-in user changes `/invoices/1001` to `/invoices/1002` and reads someone else's invoice because the handler checked only that *some* user was logged in.",
    "Three models cover most systems. **RBAC** (role-based) grants permissions to roles and roles to users: simple, auditable, good for \"what can an editor do?\". **ABAC** (attribute-based) evaluates rules over attributes of the user, resource, action and environment: \"a doctor may read records of patients in their own ward during their shift\". **ReBAC** (relationship-based) decides from a graph of relationships: \"Carol can view this doc because she is in a group that was shared on its parent folder\", the model behind Google Zanzibar and document-sharing products. Real systems combine them.",
  ),
  analogy: md(
    "An office building. **RBAC** is the badge colour: blue badges open floors 1 to 3, red badges every floor. **ABAC** is the smart lock that also looks at the time and your department: finance staff, in finance rooms, on weekdays. **ReBAC** is a meeting room booked by Alice: Alice can open it, and so can anyone she invited, and anyone in the team she invited. Whichever lock you use, it must be on **each door** (object), not only on the front entrance (route).",
  ),
  visual: {
    spec: { kind: 'http', props: { routes: ['GET /docs/{id}', 'PUT /docs/{id}', 'DELETE /docs/{id}'], middleware: ['logging', 'auth', 'authz'] } },
    caption: md(
      "Simulation (model). `auth` resolves the caller; a route-level `authz` middleware can check **function-level** permissions (\"may this role call DELETE at all?\"). The **object-level** check (\"may this user delete *this* doc?\") needs the loaded resource, so it happens in the handler or service layer, by asking the same policy decision point.",
    ),
  },
  internals: md(
    "### RBAC",
    "- Users → roles → permissions (`doc:read`, `doc:write`). Roles can inherit (admin ⊇ editor ⊇ viewer). NIST's RBAC model formalizes this, including constraints like separation of duty.\n- Strengths: easy to explain, review and audit (\"who has admin?\").\n- Limits: roles know nothing about **which** object. `editor` can edit *documents*, not \"documents they own\" or \"documents in their tenant\". Trying to encode that leads to **role explosion** (`editor-tenant-42`, `editor-project-7`...).",
    "### ABAC",
    "- A policy is a rule over attributes: `allow if user.dept == doc.dept && action in {read} && !doc.confidential || user.id == doc.owner`. NIST SP 800-162 describes ABAC with policy decision and enforcement points.\n- Strengths: expresses context (tenant, ownership, classification, time, location, device posture) without new roles.\n- Limits: rules are harder to audit (\"who can read doc X?\" means evaluating rules over all users), and every decision needs the right attributes loaded and fresh.",
    "### ReBAC",
    "- Authorization data is a set of **relationship tuples** `object#relation@subject`, e.g. `doc:roadmap#viewer@group:eng#member`. Subjects can be **usersets** (everyone with a relation on another object), so permissions flow through groups, folders and organizations.\n- Relations can imply others (owner ⇒ editor ⇒ viewer) and inherit along the graph (viewer of a folder ⇒ viewer of its docs).\n- The **check** is graph reachability: is there a path from the object's relation to the user? Google's Zanzibar paper (USENIX ATC 2019) describes this model serving Google Drive, Calendar, YouTube and others, and inspired open-source systems such as SpiceDB and OpenFGA.\n- Strengths: natural for sharing and hierarchies; \"who can see X?\" is answerable. Cost: a separate, highly available, consistent store and careful handling of cycles and depth.",
    "### Where checks happen",
    "- **Function level**: may this caller use this endpoint at all? (role check, often in middleware or the gateway.)\n- **Object level**: may this caller act on **this** object? Needs the object (or its owner/tenant), so it lives in the handler or service layer. This is the check BOLA is about.\n- **Property level**: may this caller see or change **this field** (`role`, `price`, `is_admin`)? Filter outputs and allow-list writable fields.\n- In every case: **deny by default**, check on the server for every request, and never trust client-side hiding of buttons.",
    "### Policy decision vs enforcement",
    "XACML-era vocabulary that is still useful: the **policy enforcement point** (PEP) is the code that asks and obeys (`if !authz.Allow(...) { 403 }`); the **policy decision point** (PDP) evaluates policy. Keeping the PDP behind a single interface (a function, a library, or a service such as Open Policy Agent or a ReBAC service) means policy changes in one place and decisions can be logged consistently.",
  ),
  deepDive: md(
    "### The new-enemy problem and consistency",
    "If a user removes Bob from a folder and then adds a secret doc to it, a ReBAC system that evaluates the check on a stale replica could still let Bob see the new doc. Zanzibar solves this with *zookies*: consistency tokens that make a check at least as fresh as the content change it protects. Any distributed authorization cache faces the same question: how stale may a \"yes\" be?",
    "### Policy as code",
    "Engines like Open Policy Agent (Rego) or Cedar let you write ABAC-style policies as versioned, testable code, evaluated by a library in-process or a sidecar. They help when many services share rules; they add a language and a deployment to operate.",
    "### Multi-tenancy",
    "In SaaS systems the most important attribute is usually the **tenant**. Put the tenant ID in the session or token, and enforce it in every query (`WHERE tenant_id = $1 AND id = $2`) or with database row-level security, so a missing check cannot leak data across customers.",
    "### List filtering",
    "\"Show me the docs I can see\" cannot be answered by calling `Check` on every row. RBAC/ABAC usually translate the policy into a query filter (`WHERE owner_id = $1 OR dept = $2`); ReBAC systems offer a reverse lookup (Zanzibar's *Expand*, SpiceDB's `LookupResources`) or you denormalize ACLs into a search index.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Enforcement in each service, decisions in one place',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Client', x: 80, y: 280 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway', x: 260, y: 280, config: { authn: 'validates token', 'function-level': 'route → required scope/role' } },
            { id: 'docs', kind: 'go-service', label: 'docs service', x: 480, y: 180, replicas: 3, config: { PEP: 'authz.Check(user, "edit", doc)' } },
            { id: 'billing', kind: 'go-service', label: 'billing service', x: 480, y: 400, replicas: 2, config: { PEP: 'tenant + role check' } },
            { id: 'pdp', kind: 'microservice', label: 'authz service (PDP)', x: 740, y: 280, replicas: 3, config: { model: 'ReBAC tuples + RBAC roles', cache: 'short TTL' } },
            { id: 'tuples', kind: 'postgres', label: 'Relationship tuples', x: 920, y: 180, replicas: 2 },
            { id: 'docsdb', kind: 'postgres', label: 'docs DB', x: 740, y: 100 },
            { id: 'audit', kind: 'monitoring', label: 'Decision log', x: 920, y: 420 },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'gw', protocol: 'https' },
            { id: 'e2', from: 'gw', to: 'docs', protocol: 'grpc' },
            { id: 'e3', from: 'gw', to: 'billing', protocol: 'grpc' },
            { id: 'e4', from: 'docs', to: 'pdp', protocol: 'grpc', label: 'Check' },
            { id: 'e5', from: 'billing', to: 'pdp', protocol: 'grpc', label: 'Check' },
            { id: 'e6', from: 'pdp', to: 'tuples', protocol: 'sql' },
            { id: 'e7', from: 'docs', to: 'docsdb', protocol: 'sql' },
            { id: 'e8', from: 'pdp', to: 'audit', protocol: 'otlp', async: true, label: 'allow/deny + reason' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'PUT /docs/roadmap by carol',
              steps: [
                { edge: 'e1' },
                { edge: 'e2', note: 'The gateway authenticated carol and checked that the route needs docs:write scope.' },
                { edge: 'e7', note: 'The docs service loads the doc (or at least its ID and tenant).' },
                { edge: 'e7', reverse: true },
                { edge: 'e4', note: 'Object-level question: may user:carol edit doc:roadmap?' },
                { edge: 'e6', note: 'The PDP walks tuples: carol ∈ backend ⊂ eng; eng members are viewers only.' },
                { edge: 'e6', reverse: true },
                { edge: 'e8' },
                { edge: 'e4', reverse: true, note: 'deny' },
                { edge: 'e2', reverse: true, note: '403 (or 404 to avoid revealing that the doc exists)' },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "The gateway can enforce authentication and coarse, function-level rules, but only the service that owns the data can enforce object-level rules. It asks a policy decision point through one interface; decisions are logged for audit. Whether the PDP is a library or a separate service is a trade-off (below).",
    ),
  },
  tradeoffs: md(
    "| Model | Answers well | Struggles with | Typical fit |\n|---|---|---|---|\n| RBAC | \"What can an editor do?\", audits | Per-object rules, role explosion | Internal tools, admin consoles, coarse API permissions |\n| ABAC | Context: tenant, ownership, classification, time | \"Who can access X?\", attribute freshness | Regulated data, multi-tenant SaaS, combined with RBAC |\n| ReBAC | Sharing, hierarchies, groups of groups | Needs its own consistent, available store | Collaboration products, file sharing, org hierarchies |",
    "### Library vs central authorization service",
    "An in-process library (a Go package, or OPA embedded) has no network hop and no extra outage mode, but every service must ship policy updates and have the data the policy needs. A central service gives one source of truth, consistent audit and reverse lookups, at the cost of latency on every request (mitigated by caching, which reintroduces staleness) and a critical dependency: if the PDP is down, do you fail closed (safe, an outage) or open (available, a breach)? For authorization the answer is almost always **fail closed**.",
    "### 403 or 404?",
    "Returning `404 Not Found` for objects the caller may not see avoids revealing that they exist (useful for private resources with guessable IDs). `403 Forbidden` is clearer for users who know the object exists. Be consistent per resource type.",
    "### Start simple",
    "Most applications start well with RBAC plus an ownership/tenant check in every query. Move to ReBAC when sharing and hierarchies become the product, not before.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `RBAC only, bob write spec: true
alice doc:write  spec -> true
bob   doc:write  spec -> false
bob   doc:read   spec -> false
vic   doc:read   spec -> true
vic   doc:write  spec -> false
alice doc:write  memo -> false
alice doc:delete spec -> false
ReBAC carol viewer roadmap: true
ReBAC alice viewer roadmap: true
ReBAC dave  viewer roadmap: false
ReBAC carol owner  roadmap: false`,
  },
  walkthrough: [
    { lines: [9, 18], text: "The subject (a user with roles and a department) and the resource (a doc with an owner, a department and a classification). Authorization decisions need attributes of both." },
    { lines: [20, 35], text: "**RBAC**: a role-to-permissions table. `hasPerm` grants if any role has the permission and otherwise returns false: **deny by default**." },
    { lines: [37, 44], text: "**ABAC**: a rule over attributes. Confidential docs are visible only inside their department; anyone allowed may read, but only the owner may modify. This is where ownership (the object-level check) lives." },
    { lines: [46, 54], text: "**ReBAC** data: relationship tuples. `group:eng#member` is a **userset**: \"everyone who is a member of group:eng\"." },
    { lines: [56, 72], text: "`Check` scans tuples for the object; a relation matches directly or by implication (owner ⇒ viewer). If the subject is a userset, it recurses into that group. (It has no cycle protection; the second exercise adds it.)" },
    { lines: [74, 78], text: "One decision function used by every handler: the role must allow the action **and** the object-level rule must allow it on this doc." },
    { lines: [80, 87], text: "Bob is an editor, so a role-only check says he may write `spec`. That is the BOLA trap: the role is right, the object is not his." },
    { lines: [88, 102], text: "The combined decision: bob is denied on alice's confidential `spec` (other department), vic may read but not write, alice may not edit bob's `memo` (not the owner) and may not delete anything (editors lack `doc:delete`)." },
    { lines: [104, 107], text: "ReBAC: carol views through group membership, alice views because owner implies viewer, dave has no path, and being a viewer does not make carol an owner." },
  ],
  failureExperiment: {
    instructions: md(
      "**In the Go example (real execution):**",
      "1. Change `Authorize` (line 77) to `return hasPerm(u, action)`. Now `bob doc:write spec` and `alice doc:write memo` both print `true`: a role check alone lets any editor edit any document. This is broken object-level authorization in one line.\n2. Change `return false // deny by default` in `hasPerm` to `return true`. `alice doc:delete spec` flips to `true`: an editor may now delete, because a permission nobody granted is treated as granted. The other rows stay as they were only because the ABAC rule still runs; a fail-open default turns every remaining bug into a breach.\n3. Add the tuple `{\"group:eng\", \"member\", \"group:eng#member\"}` (a group containing itself) and check `user:dave`. `Check` recurses forever: the program is stopped by the runtime's `fatal error: stack overflow` or by the sandbox's time or memory limit, whichever comes first. Real tuple data is edited by users and admins, so cycles happen; the second exercise makes `Check` cycle-safe.",
    ),
  },
  production: md(
    "- **Enforce in the data layer too**: scope queries by owner or tenant (`WHERE tenant_id = $1 AND id = $2`) so a forgotten `if` cannot leak rows. PostgreSQL row-level security is a stronger backstop for multi-tenant tables.\n- **Use unpredictable IDs** (UUIDs) for external resource identifiers. This is defence in depth only: guessing is harder, but authorization must still be checked.\n- **Test authorization explicitly**: for every endpoint, a test that user A cannot read, modify or delete user B's object, and that each role cannot call functions above its level. These tests catch regressions that functional tests never notice.\n- **Log decisions** (who, action, object, allow/deny, policy version), never the credentials. Audit logs answer \"who accessed this record?\" after an incident.\n- **Review roles regularly** and grant least privilege; remove access on role change and offboarding automatically.\n- **Caching decisions**: cache for seconds, not hours, and invalidate on relationship changes where possible; stale \"allow\" is a security bug, stale \"deny\" is an availability bug.\n- **Fail closed** when the policy engine or its data is unavailable.",
  ),
  mistakes: [
    {
      title: 'Checking the role but not the object',
      wrong: `func (h *Handler) getInvoice(w http.ResponseWriter, r *http.Request) {
	user := auth.User(r.Context())
	if !user.HasRole("customer") {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	inv, err := h.store.Invoice(r.Context(), r.PathValue("id"))
	// ... writes inv: any customer can read any invoice by changing the ID
}`,
      right: `	inv, err := h.store.InvoiceForOwner(r.Context(), r.PathValue("id"), user.ID)
	if errors.Is(err, store.ErrNotFound) {
		http.NotFound(w, r) // not found or not yours: same answer
		return
	}`,
      explanation: "Broken Object Level Authorization (OWASP API1:2023). The role says the caller may read invoices in general; nothing says this invoice is theirs. Scope the lookup by owner or tenant, or call an object-level `Allow(user, \"read\", inv)` after loading it.",
    },
    {
      title: 'Allow by default',
      wrong: `func allowed(u User, action string) bool {
	if rules[action] == nil {
		return true // no rule configured yet
	}
	return rules[action](u)
}`,
      right: `func allowed(u User, action string) bool {
	rule, ok := rules[action]
	if !ok {
		return false // unknown actions are denied
	}
	return rule(u)
}`,
      explanation: "A new endpoint or a typo in an action name should fail closed. Allow-by-default means every missing rule is an open door, and nobody notices because nothing breaks.",
    },
    {
      title: 'Trusting client-supplied authorization data',
      wrong: `var req struct {
	Name  string
	Role  string // taken from the JSON body
	Owner string
}
json.NewDecoder(r.Body).Decode(&req)
store.UpdateUser(id, req.Name, req.Role, req.Owner)`,
      right: `var req struct{ Name string } // only the fields this caller may change
json.NewDecoder(r.Body).Decode(&req)
store.UpdateUserName(id, req.Name)`,
      explanation: "Mass assignment (part of Broken Object Property Level Authorization, OWASP API3:2023): a user sends `\"role\": \"admin\"` and promotes themselves. Decode into a type with only the writable fields, and take ownership and roles from the server-side identity, never the request.",
    },
    {
      title: 'One role per customer and per project',
      wrong: `roles: editor-acme, editor-globex, viewer-acme-project-7, ...`,
      right: `role: editor        (RBAC: what kind of actions)
tenant: acme        (ABAC attribute checked on every object)
doc:7#editor@user:x (ReBAC tuple for per-object sharing)`,
      explanation: "Encoding objects into role names causes role explosion: thousands of roles nobody can audit. Keep roles for kinds of actions and express \"which objects\" with attributes or relationships.",
    },
  ],
  bestPractices: [
    "Deny by default; every new action, role or endpoint starts with no access.",
    "Check authorization on every request at the object level, in the service that owns the data, and scope queries by owner or tenant.",
    "Put decisions behind one interface (a policy decision point), log every decision, and fail closed when it cannot decide.",
    "Use RBAC for kinds of actions, attributes (tenant, ownership, classification) for context, and ReBAC when sharing and hierarchies are central.",
    "Write tests that one user cannot access another user's objects, for every endpoint.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A multi-tenant SaaS has the role `editor`. An editor at tenant Acme can edit documents of tenant Globex by changing the ID in the URL. What is missing?",
      options: [
        'A stronger password policy',
        'An object-level check that the document belongs to the caller\'s tenant',
        'More roles, one per tenant',
        'TLS between the gateway and the service',
      ],
      answer: 1,
      explanation: "The role (function level) is fine; the object check is missing. Add a tenant/ownership condition to the lookup or an explicit `Allow(user, \"edit\", doc)`. One role per tenant is role explosion and still needs the same check.",
    },
    {
      kind: 'predict',
      prompt: "What does this RBAC check print?",
      code: `package main

import (
	"fmt"
	"slices"
)

var perms = map[string][]string{
	"viewer": {"read"},
	"editor": {"read", "write"},
}

func can(roles []string, p string) bool {
	for _, r := range roles {
		if slices.Contains(perms[r], p) {
			return true
		}
	}
	return false
}

func main() {
	fmt.Println(can([]string{"viewer"}, "write"))
	fmt.Println(can([]string{"viewer", "editor"}, "write"))
	fmt.Println(can([]string{"admin"}, "read"))
	fmt.Println(can(nil, "read"))
}`,
      answer: `false
true
false
false`,
      explanation: "Permissions are the union over all roles. `admin` is not in the table, so `perms[\"admin\"]` is a nil slice and grants nothing; no roles grant nothing. Deny by default falls out of the code shape.",
    },
    {
      kind: 'mcq',
      prompt: "Which requirement is the best fit for **ReBAC**?",
      options: [
        'Only users in the finance department may approve payments, on weekdays',
        'Support staff can view any ticket, admins can delete them',
        'Anyone a folder is shared with, including members of shared groups, can view the documents in it',
        'API clients with the read scope may call GET endpoints',
      ],
      answer: 2,
      explanation: "Sharing through groups and folder hierarchies is a graph of relationships: ReBAC. The first is ABAC (attributes: department, time), the second RBAC, the last OAuth scopes (function-level).",
    },
    {
      kind: 'findbug',
      prompt: "This handler deletes a project. Which line allows any member of the organization to delete any project?",
      code: `func (h *H) deleteProject(w http.ResponseWriter, r *http.Request) {
	u := auth.User(r.Context())
	p, err := h.db.Project(r.Context(), r.PathValue("id"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if p.OrgID != u.OrgID {
		http.NotFound(w, r)
		return
	}
	if !u.HasRole("member") {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	h.db.DeleteProject(r.Context(), p.ID)
	w.WriteHeader(http.StatusNoContent)
}`,
      bugLines: [12],
      explanation: "The tenant check is right, but the permission check asks for `member`, which every org member has. Deleting should require a project-level permission, e.g. `h.authz.Allow(u, \"project:delete\", p)` (owner or org admin). Function-level authorization must match the action's risk.",
    },
  ],
  exercises: [
    {
      id: 'b7-authz-ex1',
      title: 'RBAC with role inheritance',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Policy.Can(roles, perm)`: true if any role grants `perm` directly **or through inheritance**, transitively (admin inherits editor, which inherits viewer).",
        "Unknown roles grant nothing, an empty role list grants nothing, and the policy data may contain an inheritance cycle (a misconfiguration): `Can` must terminate and must not invent permissions.",
      ),
      starter: rbacStarter,
      solution: rbacSolution,
      hints: [
        "Walk the role graph with a stack (or queue) initialised with the user's roles.",
        "Keep a `seen` set so each role is expanded at most once; that also handles cycles.",
        "Return true as soon as a role's `Perms` contains `perm`; return false at the end.",
      ],
      check: { type: 'test', testCode: rbacTest },
      expectedOutputDescription: "`go test` passes: direct and inherited permissions, no upward leaks, deny by default, and termination on cycles.",
    },
    {
      id: 'b7-authz-ex2',
      title: 'A cycle-safe ReBAC check with nested groups',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Store.Check(object, relation, subject)` over Zanzibar-style tuples:",
        "- A tuple matches if its `Object` equals `object` and its `Relation` is one of `rels(relation)` (owner ⇒ editor ⇒ viewer).\n- If the tuple's `Subject` equals `subject`, the answer is true.\n- If the tuple's `Subject` is a userset `obj#rel` (contains `#`), the answer is true if `subject` has `rel` on `obj`, recursively (groups inside groups).\n- Tuple data can contain cycles (group a ⊂ group b ⊂ group a). `Check` must terminate and must not grant access to outsiders.",
      ),
      starter: rebacStarter,
      solution: rebacSolution,
      hints: [
        "`strings.Cut(t.Subject, \"#\")` splits a userset into object and relation.",
        "Pass a `seen` map of `object#relation` keys through the recursion; return false when you revisit one.",
        "Returning false on a revisit is safe: any path through the cycle was already being explored.",
      ],
      check: { type: 'test', testCode: rebacTest },
      expectedOutputDescription: "`go test` passes: direct and implied relations, nested groups, and cyclic group data.",
    },
  ],
  realWorld: md(
    "- **Google Zanzibar** (Pang et al., USENIX ATC 2019) describes a global ReBAC system with relationship tuples, usersets, userset rewrites (owner ⇒ editor ⇒ viewer) and consistency tokens, serving many Google products. Open-source systems inspired by it include SpiceDB and OpenFGA.\n- **NIST** defines ABAC in SP 800-162 (policy decision and enforcement points, attribute sources) and maintains the RBAC standard model.\n- **OWASP**: three of the API Security Top 10 (2023) risks are authorization failures at the object, property and function levels; the OWASP Authorization Cheat Sheet recommends deny by default, checks on every request and least privilege.\n- **Open Policy Agent** (CNCF) is widely used for policy-as-code authorization, for example as a Kubernetes admission controller and in API gateways.",
  ),
  goConnection: {
    lessons: ['l5-authz', 'l5-authn-middleware', 'l3-middleware-pattern', 'l3-http-handlers'],
    note: md(
      "In Go, put function-level checks in middleware (`func RequirePerm(p string) func(http.Handler) http.Handler`) and object-level checks in the service layer behind a small interface such as `type Authorizer interface { Allow(ctx context.Context, u User, action string, obj Object) error }`, so handlers cannot forget them and tests can swap in a fake. Read the caller from a typed context key set by the auth middleware, and route parameters with `r.PathValue` (Go 1.22+ `ServeMux` patterns). Graph checks like ReBAC are plain maps, slices and recursion with a visited set.",
    ),
  },
  summary: [
    'Authorization decides whether this caller may do this action on this object now; most API breaches are authorization failures.',
    'RBAC maps roles to permissions; ABAC evaluates rules over attributes; ReBAC follows relationship tuples through groups and hierarchies.',
    'Check at the object level in the service that owns the data, and scope queries by owner or tenant; deny by default.',
    'Separate enforcement (PEP) from decision (PDP), log decisions and fail closed.',
    'Graph-based checks must handle cycles and depth, and caches must not serve stale allows for long.',
  ],
  furtherReading: [
    { title: 'OWASP Authorization Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html', kind: 'official' },
    { title: 'OWASP API1:2023 Broken Object Level Authorization', url: 'https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/', kind: 'official' },
    { title: 'Zanzibar: Google\'s Consistent, Global Authorization System', url: 'https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/', kind: 'book', note: 'USENIX ATC 2019 paper.' },
    { title: 'NIST SP 800-162: Guide to Attribute Based Access Control (ABAC)', url: 'https://csrc.nist.gov/pubs/sp/800/162/upd2/final', kind: 'spec' },
    { title: 'Open Policy Agent documentation', url: 'https://www.openpolicyagent.org/docs/latest/', kind: 'official' },
  ],
  glossary: ['sd-rbac', 'sd-abac', 'sd-rebac', 'sd-policy-decision-point', 'sd-least-privilege'],
  thinking: {
    model:
      'Authorization is a function `allowed(subject, action, object, context) -> bool` that must run **at every door, not just the front gate**. RBAC, ABAC and ReBAC are just different ways to compute it; the bug is almost never the model, it is a door where the function was never called.',
    questions: [
      'For this request, what is the exact object being touched, and who owns it?',
      'Where is the check: in the route middleware only, or in the code that loads this specific record?',
      'Is the default deny, and what happens if the policy service or cache is unreachable?',
      'Does the permission depend on a fixed role, on attributes like tenant or time, or on a chain of relationships like folder sharing?',
      'How stale can a cached allow be after someone is removed from a group?',
    ],
    approach: [
      'List the resources and actions, then write the sentence that grants each one ("an editor of the parent folder may edit this doc").',
      'Pick the model the sentences suggest: fixed job functions point to RBAC, conditions to ABAC, sharing and hierarchy to ReBAC.',
      'Enforce in the service that owns the data, scoping the query itself by tenant or owner so a missing check returns nothing.',
      'Keep the decision in one place (a library or policy service) and log every decision with its inputs.',
      'Test the negative cases: another tenant\'s ID, a removed member, a deep or cyclic group chain.',
    ],
    rulesOfThumb: [
      'If an ID comes from the request, the handler must prove the caller may touch that ID; authentication alone proves nothing.',
      'Fail closed: an error or timeout in the decision path is a deny.',
      'Start with RBAC plus tenant scoping; add relationships only when users start sharing things with each other.',
      'Role explosion (one role per customer per project) is the signal that you need attributes or relationships.',
    ],
    misconceptions: [
      {
        myth: 'Hiding a button in the UI is access control.',
        reality: 'The API is the boundary. Anyone can call it directly with any ID, field or method.',
      },
      {
        myth: 'A central policy service removes the need for checks in each service.',
        reality: 'A policy service only decides. Each service still has to ask, pass the right object, and enforce the answer.',
      },
    ],
    models: ['think-like-an-attacker', 'invariants-first', 'boundaries-and-contracts'],
  },
}
