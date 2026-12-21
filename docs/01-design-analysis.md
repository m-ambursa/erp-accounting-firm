# Design analysis

The four supplied images are the visual specification. What was taken from each:

| Reference | Role | What we reproduce |
|---|---|---|
| Brand board ("Classix") | Colour, type, logo treatment | Midnight Steel `#0c1923`, Navy Garage Blue `#142638`, Classic Silver `#dcdcdc`, Soft White `#f8f8ff`; the two diagonal gradients (navy → steel, white → silver); Poppins for text; an extended square-sans wordmark (Michroma) under a mark drawn from vertical bars; the stepped-bar strip |
| Jobgio dashboard | Primary light layout | Rounded app frame floating on a silver ground; white sidebar with circular icon chips; dark gradient active pill; tall KPI cards with a circular icon, one of them emphasised in dark with an arrow button; paired thin rounded bars; approvals list with pill statuses; tables whose rows are separate tinted strips |
| FinPilot dashboard | Information layout | Top bar with search, bell and profile; KPI deltas against the previous period; range selectors on each card; donut breakdown with a value list; activity feed grouped by day; budget meter |
| Finance (dark) dashboard | Dark theme | Hairline-outlined cards on a near-black ground, outlined pill controls beside circular arrow buttons, light-weight large figures, diagonal-hatched bars. The charcoal is shifted to Midnight Steel so dark mode stays on brand |

## Resulting system

- **Colour.** The interface is navy, silver and white. Green, amber and red appear only as status, always with a text label.
- **Type.** Poppins 400/500/600. Michroma only in the wordmark. Figures use tabular numerals in tables.
- **Shape.** Frame 32px, cards 24px, inputs 12px, buttons and statuses fully rounded.
- **Depth.** Light mode: soft, wide shadows on the frame and icon chips. Dark mode: hairline borders, no shadow.
- **Charts.** Two series at most per chart: navy (solid) against silver (hatched), so identity never rests on hue alone. One axis, a legend for two series, tooltips, and the figures available as a table.
- **Responsive.** Sidebar becomes a sheet below 1024px; the floating frame goes edge to edge below 768px; tables scroll inside their card.

## Deliberate departures

- The Classix logo is a registered mark of another business. The product uses an original vertical-bar mark in the same treatment, and the firm uploads its own logo in Settings.
- The references use very small grey text. Body text here is at least 12px and muted text meets WCAG AA contrast.
- Decorative controls in the references with no meaning for an accounting firm (promo card, course banner) are omitted.
