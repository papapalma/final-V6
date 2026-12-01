import { describe, it, expect } from 'vitest';
import {
  buildSessionCvVerdict,
  computeDescriptorDistance,
  computeEyeAspectRatio,
  computeHeadYawRatio,
  euclideanDistanceToSimilarity,
  evaluateLivenessObservations,
  type LiveFrameObservation,
} from './faceVerification';

describe('faceVerification pure CV & liveness helpers', () => {
  it('computes Eye Aspect Ratio (EAR) distinguishing open vs closed eye', () => {
    // Open eye: width 30, vertical opening ~10 => EAR ~0.333
    const openEye = [
      { x: 0, y: 10 },
      { x: 10, y: 5 },
      { x: 20, y: 5 },
      { x: 30, y: 10 },
      { x: 20, y: 15 },
      { x: 10, y: 15 },
    ];
    // Blinking eye: width 30, vertical opening ~3 => EAR ~0.10
    const closedEye = [
      { x: 0, y: 10 },
      { x: 10, y: 8.5 },
      { x: 20, y: 8.5 },
      { x: 30, y: 10 },
      { x: 20, y: 11.5 },
      { x: 10, y: 11.5 },
    ];

    expect(computeEyeAspectRatio(openEye)).toBeCloseTo(0.3333, 3);
    expect(computeEyeAspectRatio(closedEye)).toBeCloseTo(0.1, 3);
  });

  it('computes head yaw ratio near 0 when centered and shifted when turned', () => {
    const leftEye = { x: 100, y: 100 };
    const rightEye = { x: 200, y: 100 };
    expect(computeHeadYawRatio({ x: 150, y: 130 }, leftEye, rightEye)).toBeCloseTo(0, 3);
    expect(computeHeadYawRatio({ x: 170, y: 130 }, leftEye, rightEye)).toBeCloseTo(0.2, 3);
  });

  it('maps 128-D ResNet Euclidean distances to calibrated [0, 1] similarity scores', () => {
    expect(euclideanDistanceToSimilarity(0)).toBe(1);
    expect(euclideanDistanceToSimilarity(0.48)).toBe(0.6);
    expect(euclideanDistanceToSimilarity(0.66)).toBe(0.45);
    expect(euclideanDistanceToSimilarity(1.5)).toBe(0);
    expect(computeDescriptorDistance([1, 2, 3], [1, 2, 3])).toBe(0);
    expect(computeDescriptorDistance([0, 0], [3, 4])).toBe(5);
  });

  it('detects blink liveness, head-turn liveness, static photo unverified, and no-face failure', () => {
    const blinkSeq: LiveFrameObservation[] = [
      { faceCount: 1, ear: 0.31, yawRatio: 0.01, timestampMs: 100 },
      { faceCount: 1, ear: 0.16, yawRatio: 0.02, timestampMs: 380 },
      { faceCount: 1, ear: 0.30, yawRatio: 0.01, timestampMs: 660 },
    ];
    expect(evaluateLivenessObservations(blinkSeq)).toMatchObject({
      status: 'passed',
      cue: 'blink',
    });

    const yawSeq: LiveFrameObservation[] = [
      { faceCount: 1, ear: 0.30, yawRatio: -0.05, timestampMs: 100 },
      { faceCount: 1, ear: 0.29, yawRatio: 0.14, timestampMs: 400 },
    ];
    expect(evaluateLivenessObservations(yawSeq)).toMatchObject({
      status: 'passed',
      cue: 'head_turn',
    });

    const staticPhotoSeq: LiveFrameObservation[] = [
      { faceCount: 1, ear: 0.30, yawRatio: 0.01, timestampMs: 100 },
      { faceCount: 1, ear: 0.30, yawRatio: 0.02, timestampMs: 400 },
    ];
    expect(evaluateLivenessObservations(staticPhotoSeq)).toMatchObject({
      status: 'unverified',
      cue: 'none',
    });

    const wallSeq: LiveFrameObservation[] = [
      { faceCount: 0, ear: null, yawRatio: null, timestampMs: 100 },
      { faceCount: 0, ear: null, yawRatio: null, timestampMs: 400 },
    ];
    expect(evaluateLivenessObservations(wallSeq)).toMatchObject({
      status: 'failed',
      cue: 'none',
    });
  });

  it('derives accurate advisory verdicts across verified, review, flagged, and missing-reference cases', () => {
    const verified = buildSessionCvVerdict({
      faceCount: 1,
      similarityScore: 0.82,
      livenessStatus: 'passed',
      livenessCue: 'blink',
      referencePhotoAvailable: true,
      referenceFaceDetected: true,
      inferenceMs: 240,
    });
    expect(verified.status).toBe('verified');
    expect(verified.reasons).toHaveLength(0);

    const impostor = buildSessionCvVerdict({
      faceCount: 1,
      similarityScore: 0.31,
      livenessStatus: 'passed',
      livenessCue: 'blink',
      referencePhotoAvailable: true,
      referenceFaceDetected: true,
      inferenceMs: 260,
    });
    expect(impostor.status).toBe('flagged');
    expect(impostor.reasons[0]).toMatch(/Low face similarity/i);

    const noFace = buildSessionCvVerdict({
      faceCount: 0,
      similarityScore: null,
      livenessStatus: 'failed',
      livenessCue: 'none',
      referencePhotoAvailable: true,
      referenceFaceDetected: false,
      inferenceMs: 140,
    });
    expect(noFace.status).toBe('flagged');
    expect(noFace.face_detected).toBe(false);

    const noRefPhoto = buildSessionCvVerdict({
      faceCount: 1,
      similarityScore: null,
      livenessStatus: 'passed',
      livenessCue: 'blink',
      referencePhotoAvailable: false,
      referenceFaceDetected: false,
      inferenceMs: 190,
    });
    expect(noRefPhoto.status).toBe('needs_review');
    expect(noRefPhoto.reasons[0]).toMatch(/No reference profile photo/i);
  });
});
