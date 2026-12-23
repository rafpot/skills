# Architecture checks for every reviewer

Use these questions within the same review. Focus on changes that can cause demonstrable harm.

- Does another entry point already implement this rule, interaction or wording? Check existing owners, sibling work and consumers. Challenge unnecessary duplication even when the builder describes it as a settled choice. Respect explicit user and spec constraints.
- Does the change add unrelated responsibilities or another mode to a shared component? Inspect the whole file and its callers. Check whether a simpler composition would help. Size and similar appearances alone prove nothing.
- Do helpers still exercise the actual default path? Trace setup through to the screen or API reached. Check displaced coverage, shared registries and guards. Require a test of changed defaults without overrides.
- For UI changes, check token meaning, accessibility, themes, relevant sizes and rendered evidence. Flag any evidence gaps.
- Would a future builder find the contract where it is used? Suggest a short local pointer for hidden constraints.

Cite the conflicting paths, affected behaviour or maintenance cost and the smallest worthwhile correction. For example, two approval screens may calculate the same outcome differently. Share that rule and test both entry points while keeping genuinely different layouts separate.
