# Evaluation Report & Revision Tracker Templates

Use these templates to keep chat summaries crisp and saved Markdown artifacts complete, auditable, and consistent across defense rounds.

---

## 1. Chat Delivery Format (Compact Executive Output)

In chat, keep output scannable rather than dumping boilerplate:
1. **Panel Verdict Banner** (Verdict, Score `/ 100` [and `/ 90` written if applicable], Critical/Major/Minor counts, Hard-Cap notice if triggered).
2. **Weighted 100-Point Scorecard Table** (1 line per domain).
3. **Claims Verification Summary** (counts of `[VERIFIED]`, `[PARTIAL]`, `[CONTRADICTED]`, `[UNVERIFIABLE]` + high-impact rows).
4. **Top Findings (`CRITICAL` & `MAJOR`)** with exact `doc:line` vs `code:line` citations and clear action (`Fix Code` / `Fix Doc` / `Fix Both`).
5. **Diagram-vs-Code Highlights** (if diagrams were in scope).
6. **Top 5 Panel Questions You Will Be Asked** based on the audited gaps.
7. **Save Offer:** Ask whether to save the full Evaluation Report and Revision Tracker to `panel-reviews/` (or a custom path).

---

## 2. Full Written Panel Evaluation Report Template

Suggested filename: `panel-reviews/<YYYY-MM-DD>-evaluation-report.md`

```markdown
# IT Capstone Panel Evaluation Report

- **Project:** <Project Name>
- **Examination Mode:** Written Panel Evaluation Report | Mock Oral Defense Debrief
- **Date:** <YYYY-MM-DD>
- **Documents Examined:**
  - `<path/to/doc-1>`
  - `<path/to/doc-2>`
- **Codebase Scope Verified:** <Backend / Frontend / Schema / Tests>
- **Rubric Used:** Default Weighted 100-Point BSIT Rubric (ISO/IEC 25010 Aligned) | Custom (<name>)

---

## Executive Verdict

- **Panel Verdict:** `<Approved | Approved with Minor Revisions | Approved with Major Revisions | Re-defense Required>`
- **Final Score:** `<XX.X> / 100` *(Written-only note if applicable: `YY / 90` normalized to `XX.X / 100`)*
- **Findings Summary:** `<N> Critical` | `<N> Major` | `<N> Minor` | `<N> Advisory`
- **Hard-Cap Rule Applied:** `<None | Yes — explain trigger>`

> **Panelist Summary:** <2–4 direct sentences summarizing core strengths, blocking weaknesses, and what must happen before defense approval.>

---

## Weighted 100-Point Scorecard

| # | Domain | ISO/IEC 25010 Anchor | Max | Earned | Key Evidence / Justification |
|---|---|---|---:|---:|---|
| 1 | Functional Suitability & Requirements Traceability | Functional Suitability | 20 | | |
| 2 | System Architecture, Maintainability & Diagram Fidelity | Maintainability / Compatibility | 15 | | |
| 3 | Database Design & Data Integrity | Reliability / Maintainability | 15 | | |
| 4 | Security, Privacy & Reliability | Security & Reliability | 20 | | |
| 5 | Interaction Capability (Usability) & Performance Efficiency | Usability & Performance | 10 | | |
| 6 | Documentation Quality, Doc-vs-Code Accuracy & Academic Rigor | Verifiability | 10 | | |
| 7 | Oral Defense Mastery & Technical Ownership | Technical Ownership | 10 | | *(N/A in written-only mode)* |
| | **Total** | | **100** | | |

---

## Doc-vs-Code Claims Verification Matrix

| Claim ID | Document Reference | Documented Claim | Code / Artifact Reference | Status | Verification Notes |
|---|---|---|---|---|---|
| CLM-01 | `doc.md:L12` | ... | `src/file.ts:L45` | `[VERIFIED]` | ... |
| CLM-02 | `doc.md:L88` | ... | `src/auth.ts:L19` | `[CONTRADICTED]` | ... |

---

## Diagram-vs-Code Fidelity Audit

*(Include when DFD, UML Activity, Architecture, Sequence, or ERD diagrams are in scope; otherwise state `No diagrams in examination scope.`)*

| Diagram | Element / Flow Claimed | Codebase Reality | Status | Required Action |
|---|---|---|---|---|
| `10-SYSTEM-ARCHITECTURE-DIAGRAM.md` | ... | ... | `[PARTIAL]` | ... |

---

## Detailed Panel Findings

### CRITICAL Findings

#### `[PAN-001]` <Concise Finding Title>
- **Severity:** `CRITICAL` | **Domain:** `<Security / Database / Architecture / Functional / Docs>`
- **Action Type:** `Fix Code` | `Fix Documentation` | `Fix Both`
- **Document Evidence:** `<doc-path>:<line-range>` — "<exact or paraphrased claim>"
- **Code Evidence:** `<code-path>:<line-range>` — <exact verified behavior>
- **Panel Impact:** <Why this fails defense scrutiny or introduces real risk>
- **Required Revision:** <Specific, testable remediation criteria>

### MAJOR Findings
*(Same structure: `PAN-002`, ...)*

### MINOR Findings
*(Same structure or concise table)*

### ADVISORY Recommendations
*(Non-blocking improvements)*

---

## Anticipated Defense Panel Questions

1. **Q1 (<Domain>):** "<Targeted question grounded in finding PAN-001>"
   - *Why the panel asks this:* <Underlying risk or contradiction>
   - *How to prepare:* <What must be fixed or honestly explained>
```

---

## 3. Panel Revision Tracker Template

Suggested filename: `panel-reviews/revision-tracker.md`

```markdown
# Capstone Panel Revision Tracker

- **Project:** <Project Name>
- **Latest Evaluation Report:** `<YYYY-MM-DD>-evaluation-report.md`
- **Current Panel Verdict:** `<Verdict>`
- **Last Updated:** `<YYYY-MM-DD>`

## Status Summary
- **Open:** `<N>`
- **In Progress:** `<N>`
- **Fixed (Pending Panel Verification):** `<N>`
- **Verified by Panel:** `<N>`
- **Accepted Risk / Deferred:** `<N>`

## Revision Matrix

| Finding ID | Severity | Domain | Target (`Doc` / `Code` / `Both`) | Source Citation | Required Revision | Status | Fix Evidence (File / Commit / Test) | Verified Date |
|---|---|---|---|---|---|---|---|---|
| PAN-001 | CRITICAL | Security | Both | `doc.md:L45` / `auth.ts:L22` | ... | `Open` | — | — |

## Re-Verification Log

| Round | Date | Findings Checked | Newly Verified | Remaining Critical/Major | Updated Verdict |
|---|---|---|---:|---:|---|
| Round 1 | `<YYYY-MM-DD>` | Initial Audit | 0 | `<N> / <M>` | `<Verdict>` |
```
