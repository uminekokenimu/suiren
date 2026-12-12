# DD-000: TypeScript Over JavaScript

**Decision**: Use TypeScript with strict mode for development; ship compiled JavaScript with type declarations.

**Alternatives considered**:
- Pure JavaScript with JSDoc types → Less rigorous, verbose, inconsistent IDE support
- Pure JavaScript without types → No compile-time safety for complex data structures

**Rationale**:
1. **Data structure complexity** — Parser output, layout output, and renderer input are non-trivial objects with specific shapes. TypeScript catches mismatches at compile time.
2. **Module contracts** — The strict separation (parser → layout → renderer) benefits from typed interfaces as explicit contracts.
3. **No runtime cost** — TypeScript compiles to clean JavaScript; "zero runtime dependencies" policy is preserved.
4. **Better DX** — IDE autocomplete, refactoring support, and inline documentation improve development speed.
5. **Industry standard** — Most modern JavaScript libraries use TypeScript.

**Configuration**:
- Target: ES2022 (Node.js 20+ compatible)
- Module: NodeNext (ES modules with Node.js resolution)
- Strict mode: enabled
- Output: `dist/` with `.js` and `.d.ts` files
