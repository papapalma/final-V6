import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { OcrAdvisoryBadge } from './OcrAdvisoryBadge';
import type { RequirementOcrAnalysis } from '../../types/advisory';

const sampleAnalysis: RequirementOcrAnalysis = {
  status: 'needs_review',
  blur_score: 3062,
  is_blurry: false,
  is_blank: false,
  ocr_confidence: null,
  doc_type_match_score: 0,
  matched_keywords: [],
  trainee_name_match_score: null,
  detected_name_tokens: [],
  id_photo_checks: {
    white_bg_ratio: 0,
    aspect_ratio: 1.78,
    min_resolution_ok: true,
    portrait_center_contrast_ok: true,
  },
  warnings: [
    'Background may not be plain white (0% white border)',
    'Aspect ratio (1.78) does not look like a 1x1 portrait',
  ],
  engine_version: 'tesseract-wasm-7-sharp-v1',
  processing_ms: 111,
  analyzed_at: '2026-11-28T07:26:00.000Z',
};

describe('OcrAdvisoryBadge full-width disclosure & headerAction', () => {
  it('starts collapsed by default and expands full-width warnings on click without colliding with headerAction', () => {
    render(
      <OcrAdvisoryBadge
        analysis={sampleAnalysis}
        fullWidth
        headerAction={<button type="button">Mark Reviewed</button>}
      />
    );

    const toggleBtn = screen.getByRole('button', { name: /OCR Review/i });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/Background may not be plain white/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Mark Reviewed' })).toBeTruthy();

    fireEvent.click(toggleBtn);

    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/Background may not be plain white/i)).toBeTruthy();
    expect(screen.getByText(/Aspect ratio \(1\.78\)/i)).toBeTruthy();
    expect(screen.getByText('3062')).toBeTruthy();
    expect(screen.getByText('0%')).toBeTruthy();

    // Ensure headerAction lives outside the expanded diagnostic panel
    const warningEl = screen.getByText(/Background may not be plain white/i);
    const markBtn = screen.getByRole('button', { name: 'Mark Reviewed' });
    expect(warningEl.closest('div')?.contains(markBtn)).toBe(false);
  });
});
