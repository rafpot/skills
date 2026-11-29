# Changelog

Every release bumps `version` in `.claude-plugin/plugin.json`; plugin installs update only when it changes. Breaking changes (a skill renamed or removed, a deck or settings format changed) bump the major version.

## Unreleased

## 1.0.0 (2026-11-29)

First public release.

- **outside-review**: brief one or more outside models on the work just built, have each review it independently, then fix the material findings. Reviewers are chosen on first run and saved in `~/.config/rafpot-skills/settings.json`.
- **build-tickets**: build a ticket graph with up to 5 parallel builders; each builds test-first, self-reviews with `code-review`, and gets an outside review.
- **pick-design**: a local click-through page for choosing between design options drawn in Paper, with an optional native macOS window.
- **progress-report**: the work in a conversation as one progress bar.
