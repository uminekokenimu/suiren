# DD-046: Wide Font Metrics

**Decision**:
- **A third set of text widths for wide humanist fonts**: `textMetrics: "wide"` measures
  printable ASCII with its own per-character widths, regular and bold: for each character
  the wider of Verdana and DejaVu Sans (whose ASCII is Bitstream Vera Sans), read from the
  fonts, plus a 5% margin. Bold uses the measured bold widths instead of the 10% bold
  factor. Other half-width characters count 0.75 em; full-width characters stay 1 em.
- **Chosen by the font name**: the default becomes "wide" when `fontFamily` starts with
  Verdana, DejaVu Sans, Bitstream Vera Sans, or Geneva. Only the first family counts,
  since the browser draws in it when it is installed; a monospace name anywhere still
  chooses "monospace" (DD-029).
- **`textWidthScale`** (CLI `--text-width-scale`) multiplies the width of half-width
  characters for fonts wider or narrower still, such as Arial Black; CJK stays 1 em.
- **CLI `--font-family`**, so the command line can draw (and measure) other fonts.
- **Checked in Chromium**: `npm run test:visual` also draws five samples in DejaVu Sans
  (installed in CI) and in Verdana (when installed), including the new stress sample
  `examples/stress/narrow-letters.swim`; it proves it can fail by drawing that sample with
  Helvetica metrics in each font, which must overflow.

**Alternatives considered**:
- One factor on the Helvetica widths → Wide fonts widen narrow letters far more than wide
  ones ("i" 0.28 em instead of 0.22, "W" about the same), so a factor large enough for
  "illicit" gives "WWW" a quarter more room than it needs
- DejaVu Sans widths only → Verdana is wider in punctuation, spaces, and the serifed "I"
  and "J" (0.42 em instead of 0.30), and bold "/" is twice as wide
- `textMetrics: "monospace"` as the workaround (the earlier advice) → 0.6 em is too
  narrow for "m", "w", "M", and "W" in these fonts (0.82 to 0.99 em), so text with them
  still overflows, while narrow-letter text gets up to 68% more room than it needs

**Rationale**: With Helvetica widths, text in DejaVu Sans ran up to 12% wider than the
estimate (21% in bold), so narrow-letter labels overflowed their boxes and lane titles.
With the wide widths the worst label in the samples is 95% of the estimate in DejaVu
Sans and Verdana, regular and bold. Typical labels get 7% more room than with Helvetica
widths, narrow-letter labels up to 25%; Liberation Sans (Arial) is unchanged.
