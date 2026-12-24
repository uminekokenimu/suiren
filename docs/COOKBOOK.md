# Cookbook

Patterns that come up again and again, each as a few lines to copy and change. The
pictures are drawn from the blocks above them by `suiren markdown docs/COOKBOOK.md`.
The language is described in [DSL.md](DSL.md), the options in the [guide](GUIDE.md).

Three habits make every diagram easier to read:

- **Write the usual way first.** The first path written runs straight down; what is
  written later branches off it.
- **Name a step the same way every time.** The lane and the name are the step: written
  again, they are the same box, which is how branches merge and loops close.
- **Mark where it starts and ends**: `(Start)` and `((End))`. `suiren check` then tells
  you which steps lead nowhere by mistake.

## Approval with rework

The reviewer sends it back until it is right. The arrow back to an earlier step is drawn
dashed, so the loop is seen at a glance.

```swimlane cookbook-approval
# Approval with rework
A = Applicant
M = Manager

A: (Request) --> M: <Approve?> --yes--> A: ((Approved))
M: <Approve?> --no--> A: Revise --> M: <Approve?>
```

<!-- suiren:begin cookbook-approval -->
![Approval with rework](diagrams/cookbook-approval.svg)
<!-- suiren:end -->

- `M: <Approve?>` is written three times and is one diamond.
- Put the answer on the arrow (`--no-->`), not into a step.

## Approval through several ranks

Each rank approves in turn, and any of them can send the request back to the start.

```swimlane cookbook-ranks
# Approval through several ranks: anyone can send it back
A = Applicant
M = Manager
D = Director

A: (Draft) --> A: Submit --> M: <Manager approves?> --yes--> D: <Director approves?> --yes--> A: ((Approved))
M: <Manager approves?> --send back--> A: Revise
D: <Director approves?> --send back--> A: Revise
A: Revise --> A: Submit
```

<!-- suiren:begin cookbook-ranks -->
![Approval through several ranks: anyone can send it back](diagrams/cookbook-ranks.svg)
<!-- suiren:end -->

- The way through all ranks is one line of text; the ways back follow it.
- Both ways back end at the same step, `A: Revise`, so their arrows merge.

## Parallel work

Several people work at the same time, and the flow goes on when all are done: a fork
bar, one arrow to each branch, and one arrow from each branch into a join bar. Each
branch is work of its own; one piece of work that several lanes do together is one
step across their lanes ([Work done together](#work-done-together)).

```swimlane cookbook-parallel
# Parallel work: a fork, the branches, a join
HR = HR
IT = IT
GA = Facilities

HR: (Offer accepted) --> HR: [= Prepare =]
HR: [= Prepare =] --> IT: Issue laptop
HR: [= Prepare =] --> GA: Arrange desk
IT: Issue laptop --> HR: [= Ready =]
GA: Arrange desk --> HR: [= Ready =]
HR: [= Ready =] --> HR: ((First day))
```

<!-- suiren:begin cookbook-parallel -->
![Parallel work: a fork, the branches, a join](diagrams/cookbook-parallel.svg)
<!-- suiren:end -->

- A bar's name only identifies it; it is not drawn.
- A decision chooses one way; a bar takes all of them. Use a bar only when the branches
  really run side by side.

## Escalation after a deadline

Something has to happen within a time, and somebody else steps in when it does not. The
clock shape marks the wait.

```swimlane cookbook-escalation
# Escalation: nobody answered in time
C = Customer
S = Support
M = Manager

C: (Ticket) --> S: [@ Answer within 4 h @] --answered--> S: Solve --> C: ((Closed))
S: [@ Answer within 4 h @] --4 h passed--> M: Assign someone --> S: Solve
```

<!-- suiren:begin cookbook-escalation -->
![Escalation: nobody answered in time](diagrams/cookbook-escalation.svg)
<!-- suiren:end -->

- The usual way (answered in time) is written first and runs straight on.
- The manager's step leads back into the usual way instead of ending on its own.

## What is written down

A form that travels with the flow is a step of its own; a ledger or a database that a
step only writes to stands beside that step.

```swimlane cookbook-records
# A document on the way, a record beside the step
S = Sales
A = Accounting

S: (Order) --> S: [/Order form/] --> A: Issue invoice --> A: ((Invoiced))
A: Issue invoice --- A: [(Ledger)]
```

<!-- suiren:begin cookbook-records -->
![A document on the way, a record beside the step](diagrams/cookbook-records.svg)
<!-- suiren:end -->

- `---` is a line without a head: a record, not a next step.
- A data store that only one step of its lane touches is drawn on that step's row,
  beside it; the step stays in line with the steps above and below it.

## The usual way first, the exceptions after it

A reader should find the normal case without following a single branch.

```swimlane cookbook-exceptions
# The usual way first, the exceptions after it
C = Customer
S = Shop

C: (Order) --> S: Take payment --> S: Pack --> S: Ship --> C: ((Delivered))
S: Take payment --declined--> C: Choose another card --> S: Take payment
S: Pack --out of stock--> S: Refund --> C: ((Refunded))
```

<!-- suiren:begin cookbook-exceptions -->
![The usual way first, the exceptions after it](diagrams/cookbook-exceptions.svg)
<!-- suiren:end -->

- The first line is the whole normal case.
- An exception leaves the step where it happens, with a label that says why.

## A flow in stages

A process that people speak of in stages says so in the drawing: a `phase` line begins
a band across all lanes, for the steps written below it.

```swimlane cookbook-phases
# An expense claim in three phases
E = Employee
M = Manager
F = Finance

phase Claim
E: (Trip ends) --> E: File the claim

phase Approval
E: File the claim --> M: <Approve?>
M: <Approve?> --no--> E: File the claim
M: <Approve?> --yes--> F: <Receipts complete?>
F: <Receipts complete?> --no--> E: File the claim

phase Payment
F: <Receipts complete?> --yes--> F: Pay --> E: ((Reimbursed))
```

<!-- suiren:begin cookbook-phases -->
![An expense claim in three phases](diagrams/cookbook-phases.svg)
<!-- suiren:end -->

- A step belongs to the phase under which it is first written, so the arrow that
  enters a phase stands under that phase.
- The two arrows back to `File the claim` lead to an earlier phase and are drawn as
  returns.
- A step that several phases lead to (an end such as `((Declined))`) is put where it
  belongs by writing it alone on a line under that phase.

## Lanes that belong together

The departments of one company, the services of one system, the suppliers: a `group`
line gives lanes that stand next to each other a common name above theirs.

```swimlane cookbook-groups
# An order between a customer, a company, and its carrier
C = Customer
S = Sales
W = Warehouse
A = Accounting
T = Carrier
group S, W, A = Our company

C: (Order) --> S: Confirm the order --> W: Pick and pack --> T: Deliver --> C: Receive the goods
W: Pick and pack --> A: Send the invoice --> C: Pay --> A: ((Book the payment))
C: Receive the goods --> C: Pay
```

<!-- suiren:begin cookbook-groups -->
![An order between a customer, a company, and its carrier](diagrams/cookbook-groups.svg)
<!-- suiren:end -->

- The line names the lanes by their aliases, after their definitions. The lanes of a
  group stand next to each other, so define the lanes in the order in which they are
  drawn.
- The line between two lanes is solid where a group begins or ends: the border between
  the company and the others is seen all the way down.
- A lane without a group stands beside the groups as it is, and one lane alone can be
  a group (`group T = Logistics partner`).

## What to bring, and what decides

A note says what a reader needs at a step and what does not belong in its name: what
to bring to a counter, a deadline, the form used, the amount that decides who signs.

```swimlane cookbook-notes
# A certificate at the town hall
C = Citizen
R = Counter
C: (Apply) --> R: Receive the application --> R: <Complete?>
R: <Complete?> --no--> C: Bring what is missing --> R: Receive the application
R: <Complete?> --yes--> R: Issue the certificate --> C: ((Received))
note R: Receive the application = Residence card or passport
note R: Receive the application = Fee: 300 yen
note R: Issue the certificate = Within 20 minutes
```

<!-- suiren:begin cookbook-notes -->
![A certificate at the town hall](diagrams/cookbook-notes.svg)
<!-- suiren:end -->

- `note LANE: Step = Text`, a line of its own: each `note` line for a step is a
  paragraph of its note. The text begins at the first ` = `, so a name may hold `=`
  inside a word.
- Keep the name what is done ("Receive the application") and the note what is needed
  for it; the name stays short and the step is found by it.

## A procedure cited by number

A written procedure is cited by its steps' numbers ("see step 3"): `numbered` on the
first line numbers them.

```swimlane cookbook-numbered
# Restoring a service after an outage
swimlane numbered
O = On call
T = Team lead
O: (Alert) --> O: Confirm the outage --> O: <Known cause?>
O: <Known cause?> --yes--> O: Apply the runbook fix --> O: Check the service
O: <Known cause?> --no--> T: [[ Escalate ]] --> O: Check the service
O: Check the service --> O: ((Restored))
```

<!-- suiren:begin cookbook-numbered -->
![Restoring a service after an outage](diagrams/cookbook-numbered.svg)
<!-- suiren:end -->

- The numbers count the steps of the work in the order they are first written: write
  the usual way first, and the numbers follow it. Starts and ends get none.
- They are the same in every mode, orientation, and width, and they are no part of the
  names: to renumber, move lines.

## The steps that changed

The steps that changed in this revision, the bottleneck, the step under discussion:
`mark` draws a step with a thick outline and a bold name, without color.

```swimlane cookbook-marks
# Purchasing, with the steps that changed this quarter
R = Requester
P = Purchasing
R: (Request) --> P: <Over 1M yen?>
P: <Over 1M yen?> --yes--> P: Request 3 quotes --> P: Select the vendor
P: <Over 1M yen?> --no--> P: Select the vendor
P: Select the vendor --> P: ((Order placed))
mark P: Request 3 quotes
note P: Request 3 quotes = New since April
```

<!-- suiren:begin cookbook-marks -->
![Purchasing, with the steps that changed this quarter](diagrams/cookbook-marks.svg)
<!-- suiren:end -->

- One `mark` line per step: adding and removing emphasis changes whole lines and leaves
  the flow lines alone.
- Say what the emphasis means, in a note or in the text around the picture.

## A picture that says what it shows

A PNG in a slide, a PDF, an image on GitHub: once the picture leaves its page, the
title has to be in it. A `title` line draws it at the top left, above the lane names.

```swimlane cookbook-title
title 受注から出荷まで（在庫がない場合を含む）
C = 顧客
S = 営業
W = 倉庫
C: (注文) --> S: <在庫あり?>
S: <在庫あり?> --はい--> W: 出荷 --> C: ((受け取り))
S: <在庫あり?> --いいえ--> C: ((入荷待ちの連絡))
```

<!-- suiren:begin cookbook-title -->
![受注から出荷まで（在庫がない場合を含む）](diagrams/cookbook-title.svg)
<!-- suiren:end -->

- One `title` line per diagram, anywhere outside a list; it wraps to the width of the
  drawing and moves nothing else.
- It is also the diagram's accessible name and the image's alternative text, in place
  of the file name or the first comment line.

## An overview that points to its details

A large process is easier as one overview and a diagram per part. A subprocess box
stands for a part, and a `link` line makes it lead to that part's diagram.

```swimlane cookbook-overview
# An overview that points to its details
C = Customer
S = Service

C: (Request) --> S: [[ Approve the quote ]] --> S: [[ Repair ]] --> C: ((Returned))
link S: [[ Approve the quote ]] = cookbook-approval.svg
```

<!-- suiren:begin cookbook-overview -->
![An overview that points to its details](diagrams/cookbook-overview.svg)
<!-- suiren:end -->

- A link works where the SVG itself is shown (a page, a browser, VS Code); where it is
  an image, as on GitHub, write a text link next to it.
- The detail diagram can link back from its start step.

## Many parts of one kind

Steps that have the same step before them and the same step after them are written once
each, between braces, and are drawn as a grid.

```swimlane cookbook-list
# Many parts, one kit
W = Warehouse
L = Line

W: (Pick list) --> {
  Housing
  Shaft
  Bearing ×2
  Seal
  Bolts M6 ×8
} --> L: [= Kit complete =] --> L: Assemble --> L: ((Done))
```

<!-- suiren:begin cookbook-list -->
![Many parts, one kit](diagrams/cookbook-list.svg)
<!-- suiren:end -->

- One member per line, so a column copied from a parts list becomes the list.
- A member without a lane is in the lane of the one above it; the first one, in the lane
  of the step before the list.

## Work done together

A meeting of several departments, a review that sales, legal, and finance hold at one
table: one step whose box lies across the lanes of all who take part, instead of a copy
in each lane and arrows between the copies. It says who does the step, and it stays one
step. Work done in turn is two steps and an arrow; different work that goes on at the
same time, each lane its own, is a fork bar and a join bar
([Parallel work](#parallel-work)).

```swimlane cookbook-joint
# A large contract: sales, legal and finance review it together
C = Customer
S = Sales
L = Legal
F = Finance
group S, L, F = Our company

C: (Request a quote) --> S: Draft the proposal --> S+L+F: Joint review of terms, price and risk
S+L+F: Joint review of terms, price and risk --> S: <Acceptable?>
S: <Acceptable?> --no--> S: Revise the proposal --> S+L+F: Joint review of terms, price and risk
S: <Acceptable?> --yes--> C: Sign the contract
C: Sign the contract --> L+F: Register the contract and the billing plan
L+F: Register the contract and the billing plan --> L: File the signed copy --> L: ((Done))
L+F: Register the contract and the billing plan --> F: Send the first invoice --> C: Pay --> F: ((Paid))
```

<!-- suiren:begin cookbook-joint -->
![A large contract: sales, legal and finance review it together](diagrams/cookbook-joint.svg)
<!-- suiren:end -->

- `S+L+F: Name` is one step over the lanes `S`, `L` and `F`; it lives in the lane written first. It is written with all its lanes every
  time (`S+L+F: Name`, or `L+F: Name` for the step over two); each department's own work
  goes on from it in its own lane. `L: Name` alone would be an error.
- An arrow from a step of one of its lanes meets the box over that lane; an arrow from
  elsewhere meets it at the end that faces it.
- The lanes need not stand next to each other: `S+F: Name` with `L` between them is drawn
  as a box over `S` and one over `F`, tied by two thin lines over `L`; the arrows of `L`
  cross the tie.
- The sample is [examples/business/contract-review.swim](../examples/business/contract-review.swim).

## Systems that talk to each other

Requests, replies, and events are not steps of one flow. Dotted arrows keep them apart
from the flow, and a legend says what each kind of line means.

```swimlane cookbook-messages
# Systems talking: the flow, and the messages beside it
U = User
A = App
P = Payment service

U: (Pay) --> A: Create payment --> A: <Authorized?> --yes--> U: ((Receipt))
A: <Authorized?> --no--> U: ((Try again))
A: Create payment <..request, reply..> P: Authorize
P: Authorize ..> A: [> PaymentSettled >]
legend --> = Flow
legend ..> = Message
```

<!-- suiren:begin cookbook-messages -->
![Systems talking: the flow, and the messages beside it](diagrams/cookbook-messages.svg)
<!-- suiren:end -->

- `<..>` has heads at both ends: a request and its reply.
- The envelope shape is a message that arrives on its own.

## A plan that an agent draws for a person to approve

An AI agent about to change a system can write its plan as a swimlane before it starts
work: a person sees at a glance who does what and where the approvals are, and the rules
of the team are checked on the plan instead of being taken on trust. The agent learns the
language from `suiren guide` (the text of [llms.txt](llms.txt)). The way of working is
itself such a plan, the sample
[ai-assisted-development.swim](../examples/ai/ai-assisted-development.swim):

```swimlane cookbook-plan
# AI-assisted change: the plan as a diagram, checks before people review
PO = Product owner
AI = AI coding agent
CI = CI
RV = Reviewer
RM = Release manager

PO: (Issue written) --> AI: Draft the plan as a swimlane --> AI: Check the diagram --> PO: <Plan approved?>
PO: <Plan approved?> --no--> AI: Draft the plan as a swimlane
PO: <Plan approved?> --yes--> AI: Implement with tests --> AI: Run checks locally --> CI: Build and test --> CI: <Green?>
CI: <Green?> --no--> AI: Fix from the CI log --> CI: Build and test
CI: <Green?> --yes--> RV: Review the diff and the diagrams --> RV: <Changes requested?>
RV: <Changes requested?> --yes--> AI: Address the review --> CI: Build and test
RV: <Changes requested?> --no--> RM: <Approve the release?>
RM: <Approve the release?> --no--> PO: ((Held for the next release))
RM: <Approve the release?> --yes--> CI: Deploy --> PO: ((Released))
AI: Implement with tests ..> CI: [(Agent log)]
AI: Fix from the CI log ..> CI: [(Agent log)]
legend ..> = Records
```

<!-- suiren:begin cookbook-plan -->
![AI-assisted change: the plan as a diagram, checks before people review](diagrams/cookbook-plan.svg)
<!-- suiren:end -->

The agent checks its plan before anyone sees it; `[]` means that nothing was found, and
each finding would come with its fixes, which the agent applies before it checks again:

```console
$ suiren check --json examples/ai/ai-assisted-development.swim
[]
```

The rules stand beside the diagram in a JSON file
([ai-assisted-development.policy.json](../examples/ai/ai-assisted-development.policy.json))
and are checked on every version of the plan:

```console
$ suiren policy examples/ai/ai-assisted-development.policy.json examples/ai/ai-assisted-development.swim
examples/ai/ai-assisted-development.swim: all 2 rules hold
  holds: Every way to the deployment passes the release approval's yes
  holds: Nothing is implemented before the plan is approved
```

A plan that takes a shortcut to the deployment fails (exit 1) and shows the way that
skips the approval:

```console
$ (cat examples/ai/ai-assisted-development.swim; echo 'CI: <Green?> --hotfix--> CI: Deploy') | suiren policy examples/ai/ai-assisted-development.policy.json -
<stdin>: 1 violated of 2 rules
  violated: Every way to the deployment passes the release approval's yes
    a way that does not pass:
      Product owner: Issue written
      AI coding agent: Draft the plan as a swimlane
      AI coding agent: Check the diagram
      Product owner: Plan approved? → yes
      AI coding agent: Implement with tests
      AI coding agent: Run checks locally
      CI: Build and test
      CI: Green? → hotfix
      CI: Deploy
  holds: Nothing is implemented before the plan is approved
```

- A person approves the picture, not a page of prose; `suiren diff approved.swim
  plan.swim` draws a revised plan over the approved one.
- Holding the run to the approved plan is not suiren's part: that belongs to the tool
  that runs the agent ([DD-096](decisions/DD-096-what-suiren-covers-and-what-it-leaves.md)).
