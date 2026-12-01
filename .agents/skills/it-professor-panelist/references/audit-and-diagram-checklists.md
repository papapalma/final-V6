# IT Panelist Audit & Diagram-vs-Code Checklists

Use these checklists during **Step 3 (Read-Only Codebase & Diagram Audit)** to verify claims from primary source files. Never take a README, slide deck, or architecture doc at face value.

---

## 1. Claim Verification Status Legend

Tag every audited claim with exactly one status:

| Tag | Meaning | Required Citation |
|---|---|---|
| `[VERIFIED]` | Code/schema/config implements the claim accurately as documented. | Doc line + Code/schema line |
| `[PARTIAL]` | Implemented only in part, weaker than claimed, or missing key guards/edge cases. | Doc line + Code line explaining what is missing |
| `[CONTRADICTED]` | Actual implementation differs fundamentally from or violates the document claim. | Doc line + Code line proving the contradiction |
| `[UNVERIFIABLE]` | Cannot be proven from workspace files (e.g., cloud console setting, live DB policy, external survey). | Doc line + exact artifact/access needed |

---

## 2. Core IT Domain Audit Checklists

### A. Security, Authentication & Privacy
Check every security claim against actual middleware, auth services, frontend storage, and DB policies:
- **Authentication & Session/Token Storage:**
  - Where are tokens actually stored (`httpOnly` cookie vs `sessionStorage` vs `localStorage`)?
  - If the doc claims *"AES-256 encrypted tokens in browser storage"*, inspect where the encryption key lives! A client-side static/env key (`VITE_*` / `NEXT_PUBLIC_*`) provides **obfuscation, not cryptographic confidentiality** against XSS—flag this immediately as a classic capstone panel trap.
  - Check JWT secret strength, algorithm pinning, token expiration (`exp`), refresh token rotation/revocation, and logout invalidation (stateless vs server-side revocation).
- **Password & Credential Hygiene:**
  - Verify actual hashing algorithm and cost factor (e.g., `bcrypt` rounds, `argon2`) in code vs documented claim.
  - Check for hardcoded default credentials, weak seed passwords in production paths, or secrets committed in `.env` / source files.
- **Authorization (RBAC / Multi-Tenant Isolation / IDOR):**
  - Does **every** sensitive API route enforce authentication AND role checks server-side (not just hiding UI buttons)?
  - Check object-level authorization (IDOR): can a user of Role A or Tenant A read/modify a record belonging to User B or Tenant B by changing an `:id` parameter?
  - **Supabase / Postgres RLS Trap:** If the doc claims *"Database-level Row-Level Security (RLS) enforces tenant isolation"*, check BOTH: (1) do `CREATE POLICY` / `ENABLE ROW LEVEL SECURITY` statements exist in migrations for all tenant tables, AND (2) does the backend query with a `service_role` / admin client that **bypasses RLS completely**, shifting isolation responsibility to application `WHERE tenant_id = ...` filters?
- **Input Validation, Injection & Web Defenses:**
  - Verify schema validation (Zod/Joi/class-validator) on request bodies, query params, and file uploads (MIME type + magic bytes + size limits + path traversal).
  - Check raw SQL concatenation, unsafe HTML rendering (`dangerouslySetInnerHTML`), CORS wildcard (`*`) with credentials, rate limiting on auth/public endpoints, CSRF protection (if cookies are used), and security headers (CSP, HSTS, X-Frame-Options).
- **Audit Logging & Privacy:**
  - Are claimed audit logs actually written for create/update/delete/auth events, and do they avoid logging plaintext passwords/tokens/sensitive PII?

### B. Database Design & Data Integrity
- **Schema vs. Documentation:** Compare claimed table count, table names, columns, and relationships against actual SQL schema/migrations or ORM schema files.
- **Normalization & Constraints:**
  - Does the schema actually satisfy claimed normalization (1NF/2NF/3NF), or are there comma-separated lists, redundant transitive columns, or untyped JSON blobs hiding relational data?
  - Verify `PRIMARY KEY`, `FOREIGN KEY` (`ON DELETE` behavior), `UNIQUE`, `NOT NULL`, and `CHECK` constraints.
- **Multi-Tenancy, Concurrency & Migrations:**
  - Are composite indexes present for tenant-scoped queries (`(tenant_id, ...)`), lookups, and foreign keys?
  - Are multi-table writes wrapped in transactions/RPCs, or can partial failures leave orphan records?
  - Are soft deletes (`deleted_at` / `is_archived`) consistently filtered out across queries and unique constraints?

### C. System Architecture & API Fidelity
- **Endpoint Audit:** Sample or enumerate routes in the API Reference vs actual route definitions. Flag ghost endpoints (documented but missing), undocumented sensitive endpoints, mismatched HTTP methods/paths, and undocumented auth requirements.
- **Separation of Concerns:** Are routes thin with business logic in services/domain layers, or are DB queries, auth checks, and formatting tangled in single monolithic handlers?
- **Error Handling & Observability:** Do API handlers return clean, consistent HTTP status codes without leaking stack traces or raw SQL errors to clients?

### D. Frontend, Interaction Capability (Usability) & Performance
- **Role & Feature Parity:** Cross-check role user manuals against actual frontend routes, navigation guards, and components.
- **State & Edge Cases:** Check loading states, empty states, form validation messages, token expiry handling, and optimistic vs confirmed updates.
- **Performance Traps:** Check for unbounded `SELECT *` queries without pagination, N+1 loops in API handlers, heavy client bundles, or unoptimized media uploads.

### E. Testing & Deployment Readiness
- **Test Reality Check:** Do tests exist for critical paths (auth, RBAC, tenant isolation, core workflows)? Distinguish real behavioral tests from trivial smoke tests or outdated test summary docs.
- **Operational Readiness:** Compare `.env.example`, startup scripts, and deployment docs against actual environment variables read in code (`process.env.*` / `import.meta.env.*`).

---

## 3. Diagram-vs-Code Audit Protocol

Whenever the provided documents include technical diagrams (Mermaid, PlantUML, ASCII, images, or PDF diagrams), verify structural fidelity against the real codebase:

### A. System Architecture Diagram
- Every depicted tier, framework, database, object store, email/SMS provider, cache, queue, or external API must exist in `package.json`, config, and source code.
- Flag **Phantom Components** (drawn in diagram, absent in code — e.g., Redis cache or message broker that does not exist).
- Flag **Missing Critical Components** (exists in code/infra, omitted from diagram — e.g., third-party storage, webhook handler, cron/background job, or auth proxy).
- Verify depicted protocols and trust boundaries (HTTPS, JWT Bearer vs Cookie, RLS vs Service Role).

### B. Data Flow Diagram (DFD — Yourdon / Gane & Sarson)
- **External Entities:** Match actual user roles and third-party actors in code.
- **Processes:** Map to real backend services, API modules, or scheduled jobs (must transform data, not act as pass-through labels).
- **Data Stores:** Map to real database tables, storage buckets, or browser storage mechanisms.
- **Balancing & Rules:** Verify Level 0 (Context) flows balance with Level 1 flows; flag illegal DFD connections (External Entity → Data Store directly without a Process, or Data Store → Data Store directly).

### C. UML Activity Diagrams
- **Swimlanes:** Match actual system roles and subsystems.
- **Decision Nodes & Alternate Flows:** Compare guard conditions against real `if`/`switch`/middleware checks in code. Verify rejection, validation failure, unauthorized access, duplicate submission, and error-recovery paths exist in both the diagram and the code.
- **Dead / Impossible Paths:** Flag documented transitions that no route or UI control actually triggers.

### D. ERD / Database Schema Diagrams
- Compare table names, PK/FK keys, cardinalities (`1:1`, `1:N`, `M:N` junction tables), and nullable/required attributes against actual migrations/schema files.

---

## 4. Academic & Capstone Rigor Checks

1. **Doc-to-Doc Consistency:** Compare root `README.md`, role manuals, API docs, security docs, and diagrams against each other for conflicting claims (e.g., one doc says "JWT in sessionStorage", another says "httpOnly cookies"; or conflicting endpoint paths/role names).
2. **Unsupported Superlatives:** Flag unsubstantiated claims like *"enterprise-grade"*, *"100% secure"*, *"real-time"*, *"scalable to thousands of users"*, or *"AI-powered"* when no benchmark, load test, or mechanism backs them up.
3. **Scope vs. Limitations Honesty:** Check whether known technical limitations (e.g., single-instance rate limiter in memory, local filesystem uploads, client-side encryption caveats) are honestly disclosed or silently hidden.
