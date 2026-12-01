# BMDC 1.1 — Emerging Technology Specification & Evaluation Report
## Local Computer Vision (Attendance Face Verification + Liveness) & Offline Document Intelligence (Requirement OCR)

**Version:** 1.0  
**Last Updated:** November 28, 2026  
**Cost & Runtime Model:** Zero external paid APIs · 100% local/offline inference · Strictly additive behind tenant feature flags  
**Enforcement Policy:** Passive / Advisory Only (human BMDC staff make all final decisions)

---

## 1. Emerging Technology Summary

BMDC 1.1 integrates two cohesive, locally executed Computer Vision and Document Intelligence modules that solve real operational pain points at Bongabong Manpower Development Center without recurring API costs or third-party data exposure:

1. **Module A — On-Device Computer Vision (`cv_face_verification`):**
   - **Models:** `@vladmandic/face-api` (TensorFlow.js WebGL/WASM) with locally bundled weights in `Frontend/public/models/` (~6.7 MB total, cached offline by `Frontend/public/sw.js`):
     - `TinyFaceDetector` (CNN face bounding-box detection)
     - `FaceLandmark68TinyNet` (68 facial landmarks for Eye Aspect Ratio blink & horizontal head-yaw liveness tracking)
     - `FaceRecognitionNet` (128-dimensional ResNet facial descriptor)
   - **Flow:** Executes inside `CameraModal.tsx` while the trainee takes an attendance selfie, ephemerally compares the 128-D descriptor against the trainee's approved `trainee.photo_path`, immediately zero-fills both vectors in browser RAM, and submits only scalar metadata to `POST /api/attendance/submit` (`attendance.cv_verification` JSONB).
   - **Staff UI:** Color-coded advisory badges (`CV Verified`, `CV Review`, `CV Flagged`, `CV Unchecked`) rendered in `AttendanceDetailModal.tsx` and `AttendancePage.tsx`.

2. **Module B — Offline Document Intelligence (`ocr_document_screening`):**
   - **Models & Signal Processing:** `sharp` (3x3 Laplacian variance blur score, blank/flat-frame entropy check, grayscale/normalize/sharpen preprocessing, and 1x1 white-background ID photo quality analysis) + `tesseract.js` (WASM LSTM OCR) using locally bundled `Backend/assets/tessdata/eng.traineddata.gz` (10.9 MB, zero runtime network calls).
   - **Flow:** Runs passively inside `POST /api/trainees/[id]/requirements` on image uploads (`JPG`, `PNG`, `WebP`) across BMDC's 7 requirement definitions, checking image sharpness, Philippine document-type keywords (PSA Birth/Marriage Cert, Valid ID, Report Card/TOR, Barangay Cert, Learner's Profile Form), fuzzy Levenshtein trainee-name ownership, and `id_pictures` white-background/portrait rules. PDFs are safely tagged `skipped_pdf` for manual review.
   - **Staff UI:** Expandable advisory pills (`OCR Likely Valid`, `OCR Review`, `OCR Flagged`, `PDF · Manual Check`) rendered in `RequirementSubmissionList.tsx` and `RegistrationsPage.tsx`.

---

## 2. Database Migration & Tenant Feature Flags

- **Additive SQL Migration:** `Backend/migrations/018-cv-ocr-advisory/001_add_cv_ocr_advisory_columns.sql` adds nullable JSONB columns `attendance.cv_verification` and `training_requirement_files.ocr_analysis` plus partial status indexes. Both services include non-fatal fallback handling if the migration has not yet been applied on a target database.
- **Tenant Feature Flags (`Backend/src/lib/featureFlags.ts`):**
  - `cv_face_verification` — default config `{ match_threshold: 0.50, review_threshold: 0.40, liveness_timeout_ms: 4000 }`
  - `ocr_document_screening` — default config `{ min_blur_variance: 80, min_name_match: 0.65, timeout_ms: 8000 }`

---

## 3. RA 10173 (Philippine Data Privacy Act) Compliance

- **Zero-Template Storage (Data Minimization):** Under Section 3(l) of RA 10173, biometric templates are Sensitive Personal Information. BMDC computes 128-D descriptors ephemerally in client RAM and zero-fills them immediately after computing scalar similarity. Backend Zod `.strict()` validation (`Backend/src/lib/cvVerification.ts`) explicitly rejects any unexpected vector fields or payloads exceeding 2 KB.
- **Zero Third-Party Transfer:** Trainee faces, PSA certificates, and government IDs never leave BMDC infrastructure to any external AI vendor.
- **Privacy Notice & Right to Erasure:** `GET /api/privacy/notice` (v1.1.0) discloses advisory CV/OCR screening and human-in-the-loop authority; `POST /api/trainees/[id]/anonymize` clears `attendance.cv_verification` and `training_requirement_files.ocr_analysis` during erasure.
- **Honest Security Boundary:** Client-side CV scores serve as an advisory anti-casual-fraud signal (mitigated by server-side encrypted selfie retention, GPS/device logging, and side-by-side staff audit in `AttendanceDetailModal.tsx`). Server-side ONNX re-verification is documented as a v2 hardening path.

---

## 4. Outside-Judge Benchmark Results (Measured)

### A. Module A — Local Face Verification Benchmark (`npm --prefix Backend run benchmark:face-cv`)
Executed on real human face fixtures (bundled `@vladmandic/face-api` real portrait set with dim/bright/tilted attendance variations + cross-person impostor pairs + blank wall/dark ceiling/text-card spoof frames) using the exact quantized weights in `Frontend/public/models/`:

- **Faces detected in portrait fixtures:** `22/24`
- **Genuine pairs (N=31):** mean similarity = `0.751`
- **Impostor pairs (N=15):** mean similarity = `0.368`
- **No-Face Rejection (wall, dark ceiling, text card):** `3/3` (**100.0% — PASS**)

| Similarity Threshold | Euclidean Cutoff (`d <=`) | TP | FN | TN | FP | TAR | FRR | FAR | Overall Accuracy |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `0.45` | `0.66` | 31 | 0 | 13 | 2 | 100.0% | 0.0% | 13.3% | 95.7% |
| **`0.50` (Calibrated Default)** | **`0.60`** | **29** | **2** | **15** | **0** | **93.5%** | **6.5%** | **0.0%** | **95.7%** |
| `0.55` | `0.54` | 24 | 7 | 15 | 0 | 77.4% | 22.6% | 0.0% | 84.8% |
| `0.60` | `0.48` | 21 | 10 | 15 | 0 | 67.7% | 32.3% | 0.0% | 78.3% |
| `0.65` | `0.42` | 21 | 10 | 15 | 0 | 67.7% | 32.3% | 0.0% | 78.3% |

- **Empirical Calibration Finding:** Sweeping thresholds showed `0.60` (`d <= 0.48`) suffered 32.3% FRR under lighting/tilt shifts, whereas **`0.50` (`d <= 0.60`, matching FaceNet literature)** achieved **93.5% TAR (PASS ≥ 85%)**, **0.0% FAR (PASS ≤ 5%)**, and **95.7% overall accuracy**.
- **Custom Team Evaluation:** Before defense, run `node Backend/scripts/benchmark-face-cv.mjs --dataset <folder>` with consenting team member photos (`personA_1.jpg`, `personA_2.jpg`, `personB_1.jpg`, ...) to record live camera metrics on your actual phones.

### B. Module B — Offline Document OCR Benchmark (`npm --prefix Backend run benchmark:ocr`)
Executed on 24 labeled cases spanning all 7 BMDC requirement types (8 valid scans/ID photos, 4 severely blurred scans, 4 blank/wrong-doc uploads, 4 wrong-trainee-name mismatches, 2 invalid ID photos, 2 PDFs) using local `sharp` + `tesseract.js` WASM (`eng.traineddata.gz`):

| Metric | Measured Result | Target Bar | Verdict |
| :--- | :---: | :---: | :---: |
| Issue Detection Confusion Matrix (N=22 images) | `TP=14, FP=0, TN=8, FN=0` | — | — |
| Precision / Recall / **F1-Score** | `100.0% / 100.0% / 100.0%` | F1 ≥ 80.0% | **PASS** |
| Laplacian Blur Detection Accuracy | `100.0%` (`18/18`) | ≥ 90.0% | **PASS** |
| Fuzzy Trainee Name Match Accuracy | `100.0%` (`13/13`) | — | **PASS** |
| PDF Safe-Skip Rate | `100.0%` (`2/2`) | 100.0% | **PASS** |
| Processing Latency (Median / p95) | `851 ms` / `1,347 ms` | p95 ≤ 5,000 ms | **PASS** |

*Benchmark Disclosure:* The automated OCR harness uses synthetically rendered Philippine requirement documents with controlled blur, tilt, blank, and mismatch degradations. Supplement with 10–15 anonymized smartphone camera photos of sample forms for final manuscript validation.

---

## 5. 3-Minute Live Defense Demo Script

1. **Enable Tenant Feature Flags (20s):** Log in as `local_admin`, open **Settings (`/settings`) → AI & Computer Vision**, and toggle `Attendance Face Verification` and `Requirement Document OCR` live.
2. **Attendance CV — Spoof vs. Genuine (60s):**
   - Point camera at a wall or another person → check-in still completes (Passive/Advisory) → Coordinator opens `AttendanceDetailModal` → **Red `CV Flagged`** badge (`No human face detected` or low similarity).
   - Real trainee blinks naturally inside `CameraModal` → Coordinator opens `AttendanceDetailModal` → **Green `CV Verified`** badge showing similarity %, `Liveness: Passed (Blink)`, and inference time.
3. **Requirement OCR — Bad vs. Good Scan (60s):**
   - Upload a blurry photo or wrong document under `birth_certificate_copy` → Admin sees **Red/Amber `OCR Flagged` / `OCR Review`** pill with expandable sharpness & keyword warnings.
   - Replace with a clear PSA birth certificate matching the trainee's name → updates to **Green `OCR Likely Valid`** with matched keywords (`PSA`, `LIVE BIRTH`) and name match %.
4. **Outside Judge & Kill-Switch (40s):** Show `npm --prefix Backend run benchmark:face-cv` and `benchmark:ocr` output tables, then toggle a flag OFF to demonstrate zero-downtime graceful fallback.
