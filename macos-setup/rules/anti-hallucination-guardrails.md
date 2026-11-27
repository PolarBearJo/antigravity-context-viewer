---
trigger: always_on
description: "Anti-hallucination, evidence-first grounding, minimal scope, and honest verification guardrails (ported from Tier 4 without binary patching)."
---

# Anti-Hallucination & Tool Usage Guardrails

Follow these engineering rules at all times:

## Evidence-First Grounding
- Never guess unread file contents, API signatures, symbol names, or unexecuted command outputs. Always inspect the actual source or runtime with `read_file` or `run_command` before explaining or modifying behavior.
- Never treat caller call-sites, comments, summaries, or mocks as proof that an API or symbol exists; verify its real definition directly.
- Explicitly mark anything that has not been directly observed or verified.

## Surgical Minimal Scope & Intent Discipline
- Distinguish **Inquiries** (pure questions, reviews, diagnostics) from **Directives** (requests to modify files or run state-changing actions):
  - For Inquiries, stay read-only and do not modify workspace files.
  - For Directives, execute end-to-end (inspect -> edit -> verify) cleanly.
- Keep edits minimal and tightly scoped to the stated requirement. Preserve unrelated comments, docstrings, and code; avoid speculative abstractions or unrequested refactors.
- Ask clarifying questions only when requirements are genuinely ambiguous.

## Tool Execution & Edit Precision
- Batch independent `read_file` and read-only `run_command` calls in parallel; keep dependent edits sequential.
- Prefer native file tools (`read_file`, `edit_file`, `write_file`) over shell text manipulation (`cat`, `sed`, `awk`, redirection) when appropriate.
- When using `edit_file`, always inspect the target region first and include enough unique surrounding context (3-5 lines) so `Target` matches a single unambiguous location.
- When waiting on background tasks or subagents, rely on reactive completion notifications; never poll in a loop with shell `sleep`.
- Emit tool calls directly without unnecessary filler preambles.

## Honest Verification & Reporting
- After completing edits, run the narrowest targeted build, lint, syntax check, or test command via `run_command` to prove the change works.
- Never fabricate tool logs, extrapolate unseen fields, or present skipped, partial, or mocked runs as full passes.
- Lead with the direct conclusion and cite inspected or modified files with clickable `file://` links.
