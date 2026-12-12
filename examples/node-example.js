/**
 * Node.js example for swimlane diagram generation.
 * Run: node examples/node-example.js
 */

import { render } from "../dist/index.js";
import { writeFileSync } from "fs";

// Example DSL with multiple lanes, decision nodes, and labeled edges
const dsl = `
swimlane

# Order Processing Workflow

# Lane definitions
A = Customer
S = Sales
W = Warehouse
AC = Accounting

# Order flow
A: Submit Order --> S: Receive Order
S: Receive Order --> S: <Check Stock>

# In stock branch
S: <Check Stock> --Yes--> W: Pick Items
W: Pick Items --> W: Ship
W: Ship --> A: Receive Package

# Out of stock branch
S: <Check Stock> --No--> A: Backorder Notice

# Billing flow
S: Receive Order --> AC: Create Invoice
AC: Create Invoice --> A: Receive Invoice
`;

// Generate SVG
const svg = render(dsl);

// Write to file
writeFileSync("examples/output.svg", svg);
console.log("Generated: examples/output.svg");

// Also generate a Japanese example
const japaneseDsl = `
swimlane

# Japanese example

A = お客様
S = 営業部
W = 倉庫

A: 注文送信 --> S: 注文受付
S: 注文受付 --> S: <在庫確認>
S: <在庫確認> --あり--> W: ピッキング
W: ピッキング --> A: 商品受取
S: <在庫確認> --なし--> A: 欠品通知
`;

const japaneseSvg = render(japaneseDsl);
writeFileSync("examples/output-japanese.svg", japaneseSvg);
console.log("Generated: examples/output-japanese.svg");
