# #438 Documentation site: mockups

The look Joshua approved on 2026-12-18 for the documentation site (issue #438): the dark "Cinematic" direction, the article page as drawn, a home that is a normal doc page with the README's content, no gradients and no product boxes. Open `index.html` for the three artboards side by side.

## Artboards

- **Home** (1440 px, shown at half size): `docs/index.md` with `layout: doc`, the README from its intro to its licence; sidebar with Introduction, Using Deliver (one page per manual section, plus Review Links and FAQ), Running Deliver and Reference; outline on the right; nav with Guide, Admin, API, a version menu, the language menu (open), the appearance switch and GitHub.
- **Article** (1440 px, half size): "Comparing Versions" from the manual, split into subheadings, with a screenshot and its caption, a table of keys, and a tip, a warning and an info block; edit link, last updated, previous and next page.
- **Article on a phone** (390 px): the same page under VitePress's local nav (Menu, On this page).
- The canvas also has the home on a phone; it is not copied here.

## What the canvas said is what

- **VitePress config, no code**: the sidebar and nav, `locales` (English at the root, German under `/de/` with the home and the guide's entry; everything else stays English and is linked from there), local search, outline, edit link, last updated, `base: /nextcloud-deliver/`, containers and the README's `> [!NOTE]` as a GitHub alert.
- **Theme CSS on the default theme**: the dark palette (`--vp-c-bg` #0c0c0e, brand #0082c9, links #6ea8ff), the logo, uppercase sidebar group headings, the active sidebar item tinted with a bar on its left, the yellow (#f5c518, the colour of Drawings) outline marker, keys and tables, borders on screenshots, the tip, warning and info blocks.
- **One component at most**: the figure with its caption. The site makes it from Markdown instead: an image alone in its paragraph with a title, `![alt](shot.png "Caption")`, becomes a figure (`docs/.vitepress/markdown.mts`).

## How the site differs

- A light scheme beside the dark one, following the system, with the switch in the nav (decided as a default 2026-12-18, #438).
- The tip, warning and note blocks are GitHub alerts (`> [!TIP]`), so the Markdown reads as well on GitHub; their titles are the alert's (Tip, Warning, Note) rather than "Short Ranges" or "Info".
- Running Deliver is one page, `docs/admin.md`, whose sections are the sidebar's entries.
- Using Deliver starts with a "Getting started" page, the guide's entry in English and German.
