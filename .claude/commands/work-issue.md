---
description: Work on an issue following the project rules. Usage: /work-issue 12
---

Work on issue #$ARGUMENTS:

1. Read it: `gh api repos/pitiboy/iszf-kor-konyv/issues/$ARGUMENTS`. If it has the `decision` label, don't decide: collect the options, post a recommendation as a comment, and stop.
2. Plan the change briefly and decide which repo it affects (code or content). In the content repo its own `CLAUDE.md` applies.
3. Do it in small commits; reference `#$ARGUMENTS` in each and use `Closes #$ARGUMENTS` in the last one when done.
4. Run `/check`.
5. Comment on the issue: what was done, what is left, what needs a manual step.
