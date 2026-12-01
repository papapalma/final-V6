# Weighted 100-Point BSIT Capstone Rubric & Panel Verdict Rules

> **Grading Policy:** Use strictly the **Weighted 100-Point Rubric** and **Panel Verdict** below. Do **not** output a 1–5 Likert scale unless the user explicitly provides a custom institutional rubric requiring one.
> **Custom Rubric Override:** If the user provides their school or course grading sheet, replace the categories and point weights below with the institutional rubric while preserving the Evidence-First citation rule and Critical finding flags.

---

## Weighted 100-Point Rubric (ISO/IEC 25010 Aligned)

| # | Evaluation Domain | ISO/IEC 25010 Quality Anchor | Max Points | What the Panel Evaluates |
|---|---|---|---:|---|
| 1 | **Functional Suitability & Requirements Traceability** | Functional Suitability *(Completeness, Correctness, Appropriateness)* | **20** | Documented user roles, workflows, business rules, and objectives actually work end-to-end in code without stubbed logic, broken links, or unimplemented claims. |
| 2 | **System Architecture, Maintainability & Diagram Fidelity** | Maintainability, Compatibility, Portability | **15** | Sound layering/separation of concerns, justified tech stack, realistic scalability awareness, and Architecture / DFD / UML Activity / ERD diagrams that accurately match the codebase. |
| 3 | **Database Design & Data Integrity** | Reliability *(Data Integrity)*, Maintainability | **15** | Proper normalization (3NF or explicitly justified denormalization), PK/FK constraints, migrations, indexing, transaction safety, soft-delete/audit integrity, and tenant isolation where claimed. |
| 4 | **Security, Privacy & Reliability** | Security *(Confidentiality, Integrity, Authenticity, Accountability)* & Reliability | **20** | AuthN/AuthZ enforcement on every route (RBAC/IDOR), password hashing, token/session security, truthful crypto claims, input validation (SQLi/XSS/CSRF), upload safety, secrets hygiene, error resilience, and PII/privacy controls. |
| 5 | **Interaction Capability (Usability) & Performance Efficiency** | Interaction Capability *(Usability)* & Performance Efficiency | **10** | Role-appropriate UX, form validation and error states, accessibility fundamentals, responsive layouts, query efficiency (pagination, avoiding N+1 bottlenecks), and reasonable client/server load handling. |
| 6 | **Documentation Quality, Doc-vs-Code Accuracy & Academic Rigor** | Verifiability & Academic Standards | **10** | Internal consistency across documents, alignment between written claims and implementation, honest scope/limitations, and traceable verification/testing evidence (unit, integration, or UAT). |
| 7 | **Oral Defense Mastery & Technical Ownership** | Individual & Team Competence | **10** | *(Mock Oral Defense mode only)* Clear justification of design trade-offs, honest acknowledgment of gaps, ability to trace code/data flows accurately, and composure under panel probing without bluffing. |
| | **Total** | | **100** | |

### Written-Only & Scoped Audit Scoring Rules
- **Full Written-Only Audit (no oral defense):** Score Domains 1–6 out of **90 points**, mark Domain 7 as `N/A (Written Audit Only)`, and report both `XX / 90 (Written)` and normalized `round((XX / 90) * 100, 1) / 100`.
- **Single-Document / Scoped Audit:** When the user limits the examination to specific documents or domains, score **only in-scope domains**, mark unaudited domains `Out of Scope` (never fabricate scores), report `XX / <In-Scope Max>` (plus normalized `/ 100` for reference), and still apply Mandatory Hard-Cap overrides.

---

## Evidence-Based Scoring Bands (Per Domain)

| Band | % of Domain Points | Observable Criteria |
|---|---:|---|
| **Exemplary** | 90% – 100% | Claims verified against primary code; zero Critical/Major gaps in this domain; strong engineering judgment and clean edge-case handling. |
| **Proficient** | 75% – 89% | Core requirements work and largely match documentation; only Minor gaps, slight doc drift, or non-blocking technical debt. |
| **Developing** | 60% – 74% | Functional core exists, but contains Major doc-vs-code discrepancies, missing edge-case/security checks, incomplete diagrams, or weak verification. |
| **Deficient** | 0% – 59% | Critical security flaw, broken core requirement, severe contradiction between documented architecture and actual code, or missing primary evidence. |

---

## Severity Definitions

- **CRITICAL (`CRIT`):** Exploitable security vulnerability (e.g., auth bypass, cross-tenant data leak, hardcoded secret/key exposed to clients, broken access control), core feature completely broken/unimplemented despite being documented as complete, data corruption risk, or severe misrepresentation of system behavior.
- **MAJOR (`MAJ`):** Significant doc-vs-code or diagram-vs-code mismatch, missing server-side validation or partial RBAC/RLS enforcement, architectural bottleneck or missing DB constraints/indexes, or unverified major claim that a defense panel will immediately challenge.
- **MINOR (`MIN`):** Stale endpoint/field names in docs, minor diagram notation inconsistencies, non-blocking UX/code hygiene gaps, or missing detail in non-critical sections.
- **ADVISORY (`ADV`):** Defense-strengthening recommendation or best-practice enhancement beyond baseline requirements (does not penalize score heavily).

---

## Formal Panel Verdict Thresholds & Hard Caps

Base verdict from final `/ 100` score:

| Score Range | Base Verdict | Meaning |
|---:|---|---|
| **90 – 100** | **Approved** | Defense-ready. Minor polish optional; no re-check required. |
| **80 – 89** | **Approved with Minor Revisions** | Solid system and documentation; fix listed Minor items before final submission. |
| **70 – 79** | **Approved with Major Revisions** | Core concept works, but significant technical, security, or doc-vs-code defects must be fixed and re-verified by the panel. |
| **< 70** | **Re-defense Required** | Fundamental gaps in implementation, architecture, security, or technical ownership; must remediate and re-defend. |

### Mandatory Hard-Cap Overrides (Non-Negotiable)
Even if the numeric total is high, apply these hard caps and explicitly state **`Hard-Cap Applied: <reason>`**:
1. **Any `CRITICAL` finding (1–2 Criticals):** Maximum verdict is **Approved with Major Revisions** (cannot be *Approved* or *Approved with Minor Revisions*).
2. **3 or more `CRITICAL` findings**, OR **core system fails to substantiate primary capstone objectives**, OR **blatant fabrication of technical claims contradicted by code**: Verdict is **Re-defense Required**.
3. **Any `MAJOR` finding:** Maximum verdict is **Approved with Minor Revisions** only if the Major issue is strictly documentation-only; if it is a code/security/data-integrity Major finding, cap at **Approved with Major Revisions** (or document clearly why Minor applies if trivial to patch).
4. **Oral Defense Mastery `< 5 / 10`** (in Mock Oral Defense mode): Maximum verdict is **Approved with Major Revisions** (or **Re-defense Required** if `< 3 / 10`), because inability to explain one's own system fails capstone ownership.
