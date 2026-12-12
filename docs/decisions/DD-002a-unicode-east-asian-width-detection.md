# DD-002a: Unicode East Asian Width Detection

**Decision**: Use Unicode code point ranges to detect full-width characters, not `charCodeAt() > 255`.

**Alternatives considered**:
- `charCodeAt(0) > 255` → Incorrect: misses many full-width chars, false positives on extended Latin
- Full UAX #11 East Asian Width lookup table → Overkill, adds complexity
- npm package (east-asian-width) → Violates zero-dependency policy

**Rationale**: A curated set of Unicode block ranges covers CJK, Hangul, and fullwidth ASCII variants accurately. Using `codePointAt()` (not `charCodeAt()`) ensures correct handling of characters outside BMP (e.g., CJK Extension B ideographs encoded as surrogate pairs).
