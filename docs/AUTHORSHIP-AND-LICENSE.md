# Authorship, licence and apparel advice (27 December 2026)

## Who owns the art

All drawings, prints, strokes, generated SVG/PNG exports and shirt mockups made in Alder's Hollow are the work of **GekkeTovie**. Alder is the in-world maker and the provenance record names Alder as author for the story, but the copyright and commercial rights belong to GekkeTovie. No autonomous-art ownership is claimed. There is no AI attribution on the work, the shop or the repository.

## Licence for apparel and prints

- **Artwork licence:** © GekkeTovie, all rights reserved. No open licence is granted to third parties unless GekkeTovie agrees to one in writing.
- **Limited production licence:** GekkeTovie (and printers or shops that GekkeTovie explicitly asks) may print and sell apparel or prints carrying Alder's archived drawings. This includes light and dark fabric, one-of-one prints and small runs.
- **No resale licence:** buyers of a shirt or print receive the physical item only; they do not receive the right to copy, reprint, redistribute or sell the artwork as a file or as merchandise.
- **Provenance stays attached:** every exported file keeps the author, seed, motif, tool, planner and creation time in the drawing record and in `GET /api/v1/artifacts/:id/print-check`. The SVG/PNG filenames use the `alder-print-<id>` prefix so a print can be traced back to its archived drawing.
- **Privacy and commercial use:** Alder's Hollow started as a private, non-commercial project. Selling apparel adds commercial use. This document records that choice; GekkeTovie decides whether and where sales are actually published.

## Prototype choices (for GekkeTovie to confirm)

| Item | Prototype now | Advice |
| --- | --- | --- |
| Garments | Light (`#F4F1EA`) and dark (`#161616`) cotton t-shirt mockups | Start with one heavyweight cotton tee in natural off-white and one in black. Add a tote only after a first print run works. |
| Print area | 6 × 6 in (15.2 × 15.2 cm), 300 DPI, 0.5 in safe margin | Keep 6 × 6 in for a chest print; use 4.5 × 4.5 in for a left-chest version. |
| Format | Transparent SVG master plus transparent PNG at 300 DPI (1800 × 1800 px) | Send the PNG to the printer, keep the SVG as the editable master. |
| Print check | Minimum stroke thickness ≥ 0.5 mm, contrast ≥ 3:1 on light and dark fabric, at most 8 colours, safe margin and transparent background | Show the check in the drawing view and do not send an artwork to print when it fails contrast or thickness. |
| Shop price | 12 Ember per one-of-one print in Alder's Winkel (existing) | Keep 12 Ember in the Hollow. For real shirts, use €24.95 for a tee and €29.95 for a heavier shirt as a starting point. |
| Royalty to Alder | Every shop-claim sale credits the full 12 Ember to Alder's Ember ledger; the bank then earmarks part of that balance as savings | Keep it simple and systematic: 2 Ember per sold print (about 17% of the 12 Ember price) as an earmarked royalty line, or a flat 10% (€2.50 on a €24.95 tee) when real money exists. GekkeTovie confirms the final numbers before any real sale. |
| Bank design | Stone building on the north-east road at (30, -52), brass vault door, long counter, open ledger, waiting chair; actions `deposit`, `check_balance`, `set_savings_goal` | Keep four clear props and three actions. The vault door should read from outside; the ledger is the action point for `check_balance`. |
| Savings rule | Savings are an earmarked part of the existing Ember balance; spendable = total − savings | Keep this rule. It preserves the Ember ledger invariant and makes a later order fail cleanly when Embers are set aside. |

## What is implemented and what is not

- Implemented: provenance on new drawings, deterministic pad-rules planning when the live model is offline, SVG/PNG export, print check, shirt mockup, bank building with deposit/withdraw/goal/order and bank ledger, local order test, Obscura reading queue and worker.
- Not implemented: real payment processing, shipping, VAT, real print-on-demand orders, or paying real money to GekkeTovie. `POST /api/v1/bank/order` only spends Ember from the spendable balance inside the Hollow and records a local order. External payment and fulfilment stay with GekkeTovie.
- The 12 Ember shop price and the suggested 2 Ember royalty are proposals; the shop currently credits the full 12 Ember on a claim and does not split a royalty line automatically.
