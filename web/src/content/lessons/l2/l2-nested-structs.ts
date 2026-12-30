import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md.ts'

const traceCode = `package main

import "fmt"

type Item struct {
	SKU string
	Qty int
}

type Order struct {
	ID    int
	Items []Item
}

func main() {
	o := Order{ID: 1, Items: []Item{{"pen", 1}, {"ink", 2}}}
	for _, it := range o.Items {
		it.Qty *= 10
	}
	for i := range o.Items {
		o.Items[i].Qty++
	}
	fmt.Println(o)
}`

const items = (a: string, b: string, ch: number[] = []) => ({
  id: 'items',
  label: '[2]Item (backing array)',
  fields: [
    { name: '0', type: 'Item', value: `{pen ${a}}`, changed: ch.includes(0) || undefined },
    { name: '1', type: 'Item', value: `{ink ${b}}`, changed: ch.includes(1) || undefined },
  ],
})
const ov = (a: string, b: string, changed = false) => ({ name: 'o', type: 'Order', value: `{1 [{pen ${a}} {ink ${b}}]}`, pointsTo: 'items', changed: changed || undefined })

export const lesson: Lesson = {
  id: 'l2-nested-structs',
  moduleId: 'l2-m08-nested-structs',
  title: 'Nesting structs and composite fields',
  minutes: 12,
  glossary: ['struct', 'composite-literal', 'selector', 'pointer', 'comparable'],
  objectives: [
    'Model a domain with structs containing structs, slices of structs, maps and pointer fields',
    'Write nested composite literals, using type elision where Go allows it',
    'Update nested data in place: through indexes for slices, copy-modify-store for maps',
    'Use pointer fields for optional parts and guard them against nil',
  ],
  skills: ['data-structures', 'fundamentals'],
  intro: md(
    "Real data is hierarchical: an order has a customer, the customer has addresses, the order has line items. Go models this by putting structs, slices, maps and pointers **inside** structs. There is no special syntax; a field's type can be any type.",
    "What matters is how each kind of field behaves. A struct field is stored **inline**: an `Order` physically contains its `Customer` value. A slice or map field is a small reference to data stored elsewhere. A pointer field is an address that may be `nil`, which is how Go expresses an optional part.",
    "This lesson builds and updates nested data. The next one looks at what happens when you copy it.",
  ),
  analogy: md(
    "A nested struct is a set of Russian dolls: the inner doll lives inside the outer one, and moving the outer moves everything. A slice field is a claim ticket for a coat rack in another room: the ticket is in your pocket, the coats are elsewhere. A pointer field is a sticky note with an address, or a blank note (nil) when there is nothing to point to.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Updating structs inside a slice field',
        code: traceCode,
        steps: [
          { line: 16, note: '`o` holds `ID` inline and a slice header for `Items`; the two `Item` structs live in a backing array.', frames: [{ func: 'main', vars: [ov('1', '2', true)] }], heap: [items('1', '2')] },
          { line: 17, note: 'First iteration: `it` is a **copy** of `o.Items[0]`.', frames: [{ func: 'main', vars: [ov('1', '2'), { name: 'it', type: 'Item', value: '{pen 1}', changed: true }] }], heap: [items('1', '2')] },
          { line: 18, note: 'Multiplying changes the copy only.', frames: [{ func: 'main', vars: [ov('1', '2'), { name: 'it', type: 'Item', value: '{pen 10}', changed: true }] }], heap: [items('1', '2')] },
          { line: 18, note: 'Second iteration: a fresh copy of `o.Items[1]`, also modified and then discarded.', frames: [{ func: 'main', vars: [ov('1', '2'), { name: 'it', type: 'Item', value: '{ink 20}', changed: true }] }], heap: [items('1', '2')] },
          { line: 21, note: 'Index loop: `o.Items[0].Qty++` addresses the element **in the backing array**.', frames: [{ func: 'main', vars: [ov('2', '2', true), { name: 'i', type: 'int', value: '0', changed: true }] }], heap: [items('2', '2', [0])] },
          { line: 21, note: 'Same for `o.Items[1]`.', frames: [{ func: 'main', vars: [ov('2', '3', true), { name: 'i', type: 'int', value: '1', changed: true }] }], heap: [items('2', '3', [1])] },
          { line: 23, note: 'Only the index loop had an effect.', frames: [{ func: 'main', vars: [ov('2', '3')] }], heap: [items('2', '3')], output: '{1 [{pen 2} {ink 3}]}\n' },
        ],
      },
    },
    caption: md(
      "The `range` value variable is a copy of each struct, so writing to it is lost. Writing through `o.Items[i]` reaches the element itself. The `Order` value holds only a slice header; the items live in a separate backing array (drawn on the heap as a model).",
    ),
  },
  internals: md(
    "### Spec guarantees",
    "- A struct field of struct type is part of the outer struct's value; its fields are reached with chained selectors `o.Customer.Shipping.City`.\n- Selectors automatically dereference pointers: if `Billing` is `*Address`, `c.Billing.City` means `(*c.Billing).City`, and panics if `Billing` is nil.\n- In a composite literal of a slice, array or map type, elements that are themselves composite literals may **omit their type** (`[]Item{{\"pen\", 1}}`), and `&T{...}` may be written `{...}` when the element type is `*T`. This elision does **not** apply to struct fields: `Customer{Shipping: Address{...}}` must name the type.\n- Slice elements are addressable (`o.Items[i].Qty++` works); map elements are not.\n- A struct is comparable only if all its fields are, recursively.",
    "### gc implementation detail",
    "Nested struct fields are laid out contiguously inside the outer struct (with alignment padding), so `Order` with an inline `Customer` is one block of memory and accessing `o.Customer.Name` is a fixed offset. Slice, map and pointer fields add one indirection each. `unsafe.Sizeof` shows the inline size: a struct with a `[]Item` field grows by 24 bytes (the header) no matter how many items there are.",
  ),
  deepDive: md(
    "### Anonymous struct fields",
    "A field's type can be an unnamed struct type, which is handy for one-off groupings and JSON shapes, but every literal must repeat the whole type:",
    fence(`type Config struct {
	DB struct {
		Host string
		Port int
	}
}

var c Config
c.DB.Host = "localhost" // fine
// Config{DB: struct{ Host string; Port int }{"localhost", 5432}} // verbose`),
    "Prefer a named type as soon as you construct the value in more than one place.",
    "### Value field or pointer field?",
    "- **Value** (`Shipping Address`): always present, copied with the parent, no nil checks.\n- **Pointer** (`Billing *Address`): optional (nil = absent), shared when the parent is copied, needs nil checks.\n- **Slice of values** (`[]Item`) is usually better than `[]*Item`: one allocation, cache-friendly, and you update through the index.",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Address struct {
	Street, City string
}

type Customer struct {
	Name     string
	Shipping Address
	Billing  *Address
}

type Item struct {
	SKU   string
	Qty   int
	Price int
}

type Order struct {
	ID       int
	Customer Customer
	Items    []Item
	Meta     map[string]string
}

func total(o Order) int {
	sum := 0
	for _, it := range o.Items {
		sum += it.Qty * it.Price
	}
	return sum
}

func billingCity(c Customer) string {
	if c.Billing == nil {
		return c.Shipping.City
	}
	return c.Billing.City
}

func main() {
	o := Order{
		ID: 42,
		Customer: Customer{
			Name:     "Ann",
			Shipping: Address{Street: "1 Main St", City: "Oslo"},
		},
		Items: []Item{
			{SKU: "pen", Qty: 2, Price: 150},
			{SKU: "ink", Qty: 1, Price: 900},
		},
		Meta: map[string]string{"source": "web"},
	}
	fmt.Println(o.Customer.Shipping.City, total(o))
	fmt.Println(billingCity(o.Customer))

	o.Customer.Billing = &Address{City: "Bergen"}
	fmt.Println(billingCity(o.Customer))

	o.Items[0].Qty = 3
	o.Items = append(o.Items, Item{SKU: "pad", Qty: 1, Price: 400})
	fmt.Println(len(o.Items), total(o))

	byCity := map[string][]Order{}
	city := o.Customer.Shipping.City
	byCity[city] = append(byCity[city], o)
	fmt.Println(len(byCity["Oslo"]), byCity["Oslo"][0].ID)

	fmt.Printf("%+v\\n", o.Customer.Shipping)
}`,
    expectedOutput: `Oslo 1200
Oslo
Bergen
3 1750
1 42
{Street:1 Main St City:Oslo}`,
  },
  walkthrough: [
    { lines: [5, 26], text: "The model: `Customer` contains an `Address` value and an optional `*Address`; `Order` contains a `Customer` value, a slice of `Item` values and a map." },
    { lines: [44, 55], text: "A nested literal. Struct-typed fields need their type named (`Customer{...}`, `Address{...}`), but elements of `[]Item` can drop it: `{SKU: \"pen\", ...}`. Keyed fields keep deep literals readable." },
    { lines: [56, 57], text: "Chained selectors reach deep fields. `Billing` is nil, so `billingCity` falls back to the shipping city." },
    { lines: [36, 41], text: "The nil check is what makes a pointer field safe as an \"optional\" marker." },
    { lines: [59, 60], text: "Setting the pointer field makes billing present." },
    { lines: [62, 64], text: "`o.Items[0].Qty = 3` updates the element in place; `append` must be assigned back to the field. Total: 3×150 + 900 + 400 = 1750." },
    { lines: [66, 69], text: "A map of slices of structs groups orders by city, using the append-to-missing-key idiom." },
    { lines: [71, 71], text: "`%+v` prints field names, which helps when debugging nested values." },
  ],
  mistakes: [
    {
      title: 'Following a nil pointer field',
      wrong: `fmt.Println(o.Customer.Billing.City) // Billing is nil`,
      right: `if b := o.Customer.Billing; b != nil {
	fmt.Println(b.City)
}`,
      explanation: md(
        "The selector dereferences the nil pointer:",
        fence(`panic: runtime error: invalid memory address or nil pointer dereference`, 'text'),
        "Every optional pointer field needs a nil check, or a helper like `billingCity` that encodes the fallback once.",
      ),
    },
    {
      title: 'Omitting the type of a struct-typed field',
      wrong: `c := Customer{Name: "a", Shipping: {City: "Oslo"}}`,
      right: `c := Customer{Name: "a", Shipping: Address{City: "Oslo"}}`,
      explanation: md(
        "Type elision works for elements of slices, arrays and maps, not for struct fields:",
        fence(`./main.go:16:37: missing type in composite literal`, 'text'),
      ),
    },
    {
      title: 'Comparing structs that contain slices',
      wrong: `a, b := Order{}, Order{}
fmt.Println(a == b)`,
      right: `// compare the parts you care about, or use reflect.DeepEqual in tests
fmt.Println(a.ID == b.ID && slices.Equal(a.Items, b.Items))`,
      explanation: md(
        "Comparability is recursive; one slice or map field anywhere makes the whole struct non-comparable:",
        fence(`./main.go:18:17: invalid operation: a == b (struct containing []Item cannot be compared)`, 'text'),
        "Such structs also can't be map keys.",
      ),
    },
    {
      title: 'Updating a range copy of a nested struct',
      wrong: `for _, it := range o.Items {
	it.Qty = 0 // lost
}`,
      right: `for i := range o.Items {
	o.Items[i].Qty = 0
}`,
      explanation: "The value variable is a copy of each element (see the visual). Use the index to write back.",
    },
  ],
  bestPractices: [
    "Use named types for nested parts you construct in more than one place.",
    "Use value fields for parts that always exist, pointer fields only for genuinely optional or shared parts.",
    "Prefer `[]T` over `[]*T` for collections of small records; update with `s[i].Field`.",
    "Write deep literals with keyed fields and one field per line; gofmt aligns them.",
    "Centralize nil checks for optional fields in small helper functions.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import "fmt"

type Point struct{ X, Y int }

type Shape struct {
	Name   string
	Center Point
	Pts    []Point
}

func main() {
	s := Shape{Name: "tri", Center: Point{1, 1}, Pts: []Point{{0, 0}, {2, 0}, {1, 2}}}
	s.Center.X = 5
	for _, p := range s.Pts {
		p.Y = 9
	}
	s.Pts[2].Y = 7
	fmt.Println(s.Center, s.Pts)
}`,
      answer: '{5 1} [{0 0} {2 0} {1 7}]',
      explanation: "`s.Center.X = 5` updates the inline field. The range loop modifies copies, so it has no effect. `s.Pts[2].Y = 7` writes the element through the index.",
    },
    {
      kind: 'mcq',
      prompt: 'Which literal compiles, given `type Item struct{ SKU string }` and `type Cart struct{ Items []Item; Gift Item }`?',
      options: [
        '`Cart{Items: {{"a"}}, Gift: Item{"g"}}`',
        '`Cart{Items: []Item{{"a"}}, Gift: {"g"}}`',
        '`Cart{Items: []Item{{"a"}}, Gift: Item{"g"}}`',
        '`Cart{[]Item{{"a"}}, {"g"}}`',
      ],
      answer: 2,
      explanation: "Struct fields always need an explicit type in the literal (`[]Item{...}`, `Item{...}`); only the elements inside `[]Item{...}` may drop theirs.",
    },
    {
      kind: 'findbug',
      prompt: 'This sometimes crashes with a nil pointer dereference. Click the line that crashes.',
      code: `type Profile struct {
	Name    string
	Manager *Profile
}

func managerName(p Profile) string {
	name := p.Manager.Name
	if name == "" {
		return "(none)"
	}
	return name
}`,
      bugLines: [7],
      explanation: "For someone without a manager, `p.Manager` is nil and `p.Manager.Name` panics. Check `if p.Manager == nil { return \"(none)\" }` first.",
    },
  ],
  exercises: [
    {
      id: 'l2-nested-structs-ex1',
      title: 'Company payroll',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Given the nested model below, implement:",
        "- `Payroll(c Company) int`: the sum of every employee's `Salary` across all departments\n- `RaiseAll(c *Company, pct int)`: increase every salary by `pct` percent (integer arithmetic: `s + s*pct/100`), **in place**",
        "Watch out for range copies: the test checks the company itself was updated.",
      ),
      starter: `package main

import "fmt"

type Employee struct {
	Name   string
	Salary int
}

type Department struct {
	Name      string
	Employees []Employee
}

type Company struct {
	Name  string
	Depts []Department
}

func Payroll(c Company) int {
	// TODO
	return 0
}

func RaiseAll(c *Company, pct int) {
	// TODO: use indexes, not range value copies
}

func main() {
	c := Company{Name: "acme", Depts: []Department{
		{Name: "eng", Employees: []Employee{{"ann", 1000}, {"bob", 2000}}},
		{Name: "ops", Employees: []Employee{{"cid", 500}}},
	}}
	RaiseAll(&c, 10)
	fmt.Println(Payroll(c))
}`,
      solution: `package main

import "fmt"

type Employee struct {
	Name   string
	Salary int
}

type Department struct {
	Name      string
	Employees []Employee
}

type Company struct {
	Name  string
	Depts []Department
}

func Payroll(c Company) int {
	total := 0
	for _, d := range c.Depts {
		for _, e := range d.Employees {
			total += e.Salary
		}
	}
	return total
}

func RaiseAll(c *Company, pct int) {
	for i := range c.Depts {
		emps := c.Depts[i].Employees
		for j := range emps {
			emps[j].Salary += emps[j].Salary * pct / 100
		}
	}
}

func main() {
	c := Company{Name: "acme", Depts: []Department{
		{Name: "eng", Employees: []Employee{{"ann", 1000}, {"bob", 2000}}},
		{Name: "ops", Employees: []Employee{{"cid", 500}}},
	}}
	RaiseAll(&c, 10)
	fmt.Println(Payroll(c))
}`,
      hints: [
        "`Payroll` only reads, so nested `range` loops with value variables are fine.",
        "`RaiseAll` writes, so loop with indexes: `for i := range c.Depts { for j := range c.Depts[i].Employees { ... } }`.",
        "`c.Depts[i].Employees[j].Salary += c.Depts[i].Employees[j].Salary * pct / 100` (a local `emps := c.Depts[i].Employees` shortens it; it shares the same backing array).",
      ],
      check: {
        type: 'test',
        testCode: `package main

import "testing"

func sample() Company {
	return Company{Name: "acme", Depts: []Department{
		{Name: "eng", Employees: []Employee{{"ann", 1000}, {"bob", 2000}}},
		{Name: "ops", Employees: []Employee{{"cid", 500}}},
		{Name: "empty"},
	}}
}

func TestPayroll(t *testing.T) {
	if got := Payroll(sample()); got != 3500 {
		t.Fatalf("Payroll = %d, want 3500", got)
	}
	if got := Payroll(Company{}); got != 0 {
		t.Fatalf("Payroll(empty) = %d, want 0", got)
	}
}

func TestRaiseAll(t *testing.T) {
	c := sample()
	RaiseAll(&c, 10)
	if got := c.Depts[0].Employees[1].Salary; got != 2200 {
		t.Fatalf("bob = %d, want 2200", got)
	}
	if got := c.Depts[1].Employees[0].Salary; got != 550 {
		t.Fatalf("cid = %d, want 550", got)
	}
	if got := Payroll(c); got != 3850 {
		t.Fatalf("Payroll after raise = %d, want 3850", got)
	}
}`,
      },
      expectedOutputDescription: '`TestPayroll` and `TestRaiseAll` pass.',
    },
  ],
  summary: [
    'Struct fields can be structs (stored inline), slices and maps (references), or pointers (optional or shared parts).',
    'Nested literals name struct field types; elements of slices, arrays and maps may elide theirs.',
    'Update slice elements through the index; range value variables are copies.',
    'Pointer fields need nil checks; one non-comparable field makes the whole struct non-comparable.',
  ],
  furtherReading: [
    { title: 'Language spec: Struct types', url: 'https://go.dev/ref/spec#Struct_types', kind: 'spec' },
    { title: 'Language spec: Composite literals', url: 'https://go.dev/ref/spec#Composite_literals', kind: 'spec' },
    { title: 'Language spec: Selectors', url: 'https://go.dev/ref/spec#Selectors', kind: 'spec' },
    { title: 'Go by Example: Structs', url: 'https://gobyexample.com/structs', kind: 'tutorial' },
  ],
  thinking: {
    model:
      'Picture a struct as a box with three kinds of contents: things physically inside (nested structs, arrays, numbers, strings), tickets to things stored elsewhere (slices, maps), and notes that may be blank (pointers). How a field behaves when you update, compare or nil-check it follows from which kind it is.',
    questions: [
      'Is this part always present (inline struct) or optional (pointer)?',
      'Is this a list or lookup that lives elsewhere (slice or map field)?',
      'When I update a nested value, am I writing to the real element or to a copy?',
      'Can this pointer field be nil on any path into this code?',
      'Does anything compare these structs with `==` or use them as map keys?',
    ],
    approach: [
      'Sketch the shape: for each field, mark inline, reference (slice or map) or optional (pointer).',
      'Write the literal top-down, naming struct field types and eliding element types inside slices and maps.',
      'To update, follow the path to the element: index slices (`o.Items[i].Qty++`), copy-modify-store map values.',
      'Guard every pointer dereference on a path that can be nil, or make the field non-pointer if it is never optional.',
      'Check comparability: one slice, map or func field makes the whole struct unusable with `==` or as a map key.',
    ],
    rulesOfThumb: [
      'Use a pointer field only when "absent" is a real state, or when the part is shared or large; otherwise nest by value.',
      'In `for _, v := range s`, `v` is a copy; write through `s[i]` when you mean to change the element.',
      'A struct that must be a map key should contain only comparable fields.',
      'Deep nesting in literals is hard to read; build the inner parts as variables or small constructors.',
    ],
    misconceptions: [
      {
        myth: 'A nested struct field is a reference to another struct, like an object field in Java.',
        reality: 'It is stored inline, inside the outer struct. Only pointer, slice and map fields refer to memory elsewhere.',
      },
    ],
    models: ['run-it-in-your-head', 'zero-value-useful'],
  },
}
