# Design system

Reference: the owner's SiteFlow concept image. Tokens are in `app/globals.css`, primitives in `components/ui.tsx`.

**Composition.** Light grey canvas, one large rounded ivory workspace, white cards without borders or shadows, horizontal
navigation with a black pill, round icon buttons at the top right. Project name and progress on the left, the building on
the right. Uneven card grid.

| Token | Value | Use |
| --- | --- | --- |
| canvas, workspace, card | #E9E8E5, #F7F6F3, #FFFFFF | The three levels |
| ink, ink-hover | #111111, #292929 | Main buttons, active navigation, charts |
| sand, sand-soft | #DDB98E, #F0E0CE | The one accent |
| text, muted | #1C1C1C, #676663 | Muted is darker than the brief's #797875, which fails contrast on ivory |
| line, fill | #E5E4DF, #EFEEEA | Dividers, quiet surfaces |
| approved, pending, overdue | #DCECCF, #F3DFC5, #F3D5D1 | Status only, always with words |

**Type.** Geist. Page title 26 to 42 px, card title 15, figures 34, body 14, tables 13 to 14. Numbers are tabular.
**Shape.** Workspace radius 28, cards 20, fields 12, buttons fully round.
**Motion.** Cards rise once when a page opens, progress bars grow, the building moves slightly while scrolling, the
account switch shows the new person. Tables, forms and the drawing viewer do not move. Everything stops with "reduce
motion".
**Small screens.** Navigation moves to the bottom edge, tables become lists, dialogs become sheets. Fields are 16 px so
phones do not zoom. Wide tables scroll inside their card.
**Words.** Construction language, short sentences, a button says what happens. Every list has an empty state that says
what to do. Errors say what went wrong and what to do next.
**Images.** The building and sheet thumbnails are original vector drawings in `components/art.tsx`. No stock photographs.

Not used: dark mode, gradients as decoration, glass effects, heavy shadows, a side navigation.
