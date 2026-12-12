# After-sales service: linked diagrams

An overview diagram routes each inquiry to a detail diagram. The underlined nodes link to
the diagram that details them, and the detail diagrams link back and to each other
(`link` lines, see [docs/DSL.md](../../docs/DSL.md#links-between-diagrams)).

GitHub shows SVGs as images, which cannot be clicked, so use the text links below, or open
the SVG files directly in a browser to click through the diagrams.

| Diagram | Links to |
|---------|----------|
| [Overview](overview.svg) ([source](overview.swim)) | Field repair, depot repair, maintenance, billing, [returns and claims](../business/returns-claims.svg) |
| [Field repair](field-repair.svg) ([source](field-repair.swim)) | Overview, depot repair (take back to the center), billing |
| [Depot repair](depot-repair.svg) ([source](depot-repair.swim)) | Overview, billing, [returns and claims](../business/returns-claims.svg) (defective part analysis) |
| [Maintenance contracts](maintenance.svg) ([source](maintenance.swim)) | Overview, field repair (when an inspection finds a fault), billing |
| [Service billing](billing.svg) ([source](billing.swim)) | Overview, [agent sales](../business/agent-sales.svg) (agent commission) |

## Overview

![After-sales service overview](overview.svg)

## Field repair

![Field repair](field-repair.svg)

## Depot repair

![Depot repair](depot-repair.svg)

## Maintenance contracts

![Maintenance contracts](maintenance.svg)

## Service billing

![Service billing](billing.svg)
