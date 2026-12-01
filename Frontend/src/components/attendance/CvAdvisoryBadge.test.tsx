import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CvAdvisoryBadge, CvVerificationCard, extractCvVerification } from './CvAdvisoryBadge';
import { OcrAdvisoryBadge } from '../requirements/OcrAdvisoryBadge';
import type { AttendanceCvVerification, RequirementOcrAnalysis } from '../../types/advisory';

describe('Advisory CV & OCR UI Badges', () => {
  it('renders CvVerificationCard with morning & afternoon advisory details and fallback extraction', () => {
    const cv: AttendanceCvVerification = {
      morning: {
        status: 'verified',
        face_detected: true,
        face_count: 1,
        similarity_score: 0.84,
        liveness_status: 'passed',
        liveness_cue: 'blink',
        reference_photo_available: true,
        reasons: [],
        model_version: 'face-api-tiny-resnet-v1',
        inference_ms: 290,
        evaluated_at: '2026-11-28T08:00:00.000Z',
      },
      afternoon: {
        status: 'flagged',
        face_detected: false,
        face_count: 0,
        similarity_score: null,
        liveness_status: 'failed',
        liveness_cue: 'none',
        reference_photo_available: true,
        reasons: ['No human face detected in captured selfie'],
        model_version: 'face-api-tiny-resnet-v1',
        inference_ms: 145,
        evaluated_at: '2026-11-28T13:00:00.000Z',
      },
      overall_status: 'flagged',
      updated_at: '2026-11-28T13:00:00.000Z',
    };

    expect(extractCvVerification({ device_info: { _cv_advisory: cv } })).toEqual(cv);

    render(<CvVerificationCard verification={cv} />);
    expect(screen.getByText(/Advisory Face Verification/i)).toBeInTheDocument();
    expect(screen.getByText(/CV Verified \(84%\)/i)).toBeInTheDocument();
    expect(screen.getByText(/No human face detected in captured selfie/i)).toBeInTheDocument();
    expect(screen.getByText(/RA 10173 zero-template storage/i)).toBeInTheDocument();
  });

  it('renders compact CvAdvisoryBadge cleanly', () => {
    render(<CvAdvisoryBadge status="needs_review" similarityScore={0.52} compact />);
    expect(screen.getByText('CV Review · 52%')).toBeInTheDocument();
  });

  it('renders expandable OcrAdvisoryBadge with matched keywords and warnings', () => {
    const ocr: RequirementOcrAnalysis = {
      status: 'likely_valid',
      blur_score: 412,
      is_blurry: false,
      is_blank: false,
      ocr_confidence: 91,
      doc_type_match_score: 1,
      matched_keywords: ['PSA', 'LIVE BIRTH'],
      trainee_name_match_score: 0.94,
      detected_name_tokens: ['MARIA', 'SANTOS'],
      warnings: [],
      engine_version: 'tesseract-wasm-7-sharp-v1',
      processing_ms: 1180,
      analyzed_at: '2026-11-28T09:00:00.000Z',
    };

    render(<OcrAdvisoryBadge analysis={ocr} />);
    const toggle = screen.getByRole('button', { name: /OCR Likely Valid/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('PSA')).toBeInTheDocument();
    expect(screen.getByText('LIVE BIRTH')).toBeInTheDocument();
    expect(screen.getByText(/Advisory offline OCR/i)).toBeInTheDocument();
  });
});
