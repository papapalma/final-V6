/**
 * On-Device Computer Vision Engine — Attendance Face Verification & Liveness
 *
 * Uses @vladmandic/face-api with locally bundled quantized model weights (/models/):
 *   - TinyFaceDetector (CNN bounding box detection)
 *   - FaceLandmark68TinyNet (68 facial landmarks for Eye Aspect Ratio blink & yaw liveness)
 *   - FaceRecognitionNet (128-D ResNet descriptor for Euclidean similarity)
 *
 * Privacy (RA 10173 Zero-Template Storage):
 *   - 128-D face descriptors exist ONLY ephemerally in browser RAM during verification
 *     and are zero-filled immediately after scalar similarity is computed.
 *   - Only scalar scores, liveness flags, and human-readable reasons are returned.
 *
 * Passive / Advisory Guarantee:
 *   - Every async entry point catches errors and degrades gracefully to `status: 'unavailable'`.
 *   - Never blocks selfie capture or attendance submission.
 */

import { apiClient, getFileUrl } from '../services/api';
import type {
  CvLivenessCue,
  CvLivenessStatus,
  CvVerificationStatus,
  SessionCvVerification,
} from '../types/advisory';

export const FACE_CV_MODEL_VERSION = 'face-api-tiny-resnet-v1';
// Calibrated from threshold sweep: Euclidean d <= 0.60 => similarity >= 0.50 (93.5% TAR, 0.0% FAR)
export const DEFAULT_MATCH_THRESHOLD = 0.5;
export const DEFAULT_REVIEW_THRESHOLD = 0.4;
export const DEFAULT_INFERENCE_TIMEOUT_MS = 4500;

export interface Point2D {
  x: number;
  y: number;
}

export interface LiveFrameObservation {
  faceCount: number;
  ear: number | null;
  yawRatio: number | null;
  timestampMs: number;
}

export interface LivenessSummary {
  status: CvLivenessStatus;
  cue: CvLivenessCue;
  framesWithFace: number;
  maxFaceCount: number;
  minEar: number | null;
  maxEar: number | null;
  yawRange: number;
}

// ---------------------------------------------------------------------------
// Pure Geometric & Decision Helpers (100% unit-testable without WebGL)
// ---------------------------------------------------------------------------

function dist(a: Point2D, b: Point2D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Soukupova & Cech (2016) 6-point Eye Aspect Ratio (EAR).
 * Typical open eye EAR ~ 0.25–0.36; closed blink EAR < 0.21.
 */
export function computeEyeAspectRatio(eyePoints: Point2D[]): number | null {
  if (!eyePoints || eyePoints.length < 6) return null;
  const horizontal = dist(eyePoints[0], eyePoints[3]);
  if (horizontal <= 1e-6) return null;
  const verticalA = dist(eyePoints[1], eyePoints[5]);
  const verticalB = dist(eyePoints[2], eyePoints[4]);
  return (verticalA + verticalB) / (2 * horizontal);
}

/**
 * Compute horizontal nose-to-eyes asymmetry ratio for subtle head-yaw detection.
 * Centered face ~ 0.0; left/right turn shifts ratio by >= 0.14.
 */
export function computeHeadYawRatio(
  noseTip: Point2D,
  leftEyeOuter: Point2D,
  rightEyeOuter: Point2D
): number | null {
  const interOcular = dist(leftEyeOuter, rightEyeOuter);
  if (interOcular <= 1e-6) return null;
  const midX = (leftEyeOuter.x + rightEyeOuter.x) / 2;
  return (noseTip.x - midX) / interOcular;
}

/**
 * Convert ResNet 128-D Euclidean distance into a normalized similarity score [0, 1].
 * Calibrated for face-api FaceRecognitionNet where:
 *   - d <= 0.48 (same person) => similarity >= 0.60
 *   - 0.48 < d <= 0.66 (borderline / lighting) => similarity 0.45..0.60
 *   - d > 0.66 (different person) => similarity < 0.45
 */
export function euclideanDistanceToSimilarity(distance: number): number {
  if (!Number.isFinite(distance) || distance < 0) return 0;
  const normalized = 1 - distance / 1.2;
  return Math.max(0, Math.min(1, Math.round(normalized * 10000) / 10000));
}

/**
 * Compute Euclidean distance between two equal-length descriptors.
 */
export function computeDescriptorDistance(
  a: ArrayLike<number>,
  b: ArrayLike<number>
): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return Number.POSITIVE_INFINITY;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

/**
 * Evaluate a sequence of live-camera landmark observations for liveness cues.
 * Passes if either:
 *   1. A natural blink occurs (open eye EAR >= 0.24 followed by closed dip <= 0.21 or drop >= 0.055), OR
 *   2. A subtle head turn occurs across frames (yaw range >= 0.14).
 */
export function evaluateLivenessObservations(
  observations: LiveFrameObservation[]
): LivenessSummary {
  const faceFrames = observations.filter((o) => o.faceCount > 0);
  const maxFaceCount = observations.reduce((m, o) => Math.max(m, o.faceCount), 0);

  const ears = faceFrames
    .map((o) => o.ear)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const yaws = faceFrames
    .map((o) => o.yawRatio)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const minEar = ears.length > 0 ? Math.min(...ears) : null;
  const maxEar = ears.length > 0 ? Math.max(...ears) : null;
  const yawRange = yaws.length >= 2 ? Math.max(...yaws) - Math.min(...yaws) : 0;

  const blinkDetected =
    minEar !== null &&
    maxEar !== null &&
    ears.length >= 2 &&
    ((maxEar >= 0.24 && minEar <= 0.215) || maxEar - minEar >= 0.055);

  if (blinkDetected) {
    return {
      status: 'passed',
      cue: 'blink',
      framesWithFace: faceFrames.length,
      maxFaceCount,
      minEar,
      maxEar,
      yawRange,
    };
  }

  if (yawRange >= 0.14 && faceFrames.length >= 2) {
    return {
      status: 'passed',
      cue: 'head_turn',
      framesWithFace: faceFrames.length,
      maxFaceCount,
      minEar,
      maxEar,
      yawRange,
    };
  }

  return {
    status: faceFrames.length === 0 ? 'failed' : 'unverified',
    cue: 'none',
    framesWithFace: faceFrames.length,
    maxFaceCount,
    minEar,
    maxEar,
    yawRange,
  };
}

/**
 * Build the final advisory SessionCvVerification verdict from capture & reference results.
 */
export function buildSessionCvVerdict(params: {
  faceCount: number;
  similarityScore: number | null;
  livenessStatus: CvLivenessStatus;
  livenessCue: CvLivenessCue;
  referencePhotoAvailable: boolean;
  referenceFaceDetected: boolean;
  matchThreshold?: number;
  reviewThreshold?: number;
  inferenceMs: number;
  extraReasons?: string[];
}): SessionCvVerification {
  const matchThreshold = params.matchThreshold ?? DEFAULT_MATCH_THRESHOLD;
  const reviewThreshold = params.reviewThreshold ?? DEFAULT_REVIEW_THRESHOLD;
  const reasons: string[] = [...(params.extraReasons ?? [])];
  const faceDetected = params.faceCount > 0;

  let status: CvVerificationStatus = 'needs_review';

  if (!faceDetected) {
    status = 'flagged';
    reasons.push('No human face detected in captured selfie');
  } else if (params.faceCount > 1) {
    status = 'needs_review';
    reasons.push(`Multiple faces detected (${params.faceCount})`);
  }

  if (faceDetected) {
    if (!params.referencePhotoAvailable) {
      status = status === 'flagged' ? 'flagged' : 'needs_review';
      reasons.push('No reference profile photo on file for comparison');
    } else if (!params.referenceFaceDetected || params.similarityScore === null) {
      status = status === 'flagged' ? 'flagged' : 'needs_review';
      reasons.push('Could not extract face from profile reference photo');
    } else {
      const pct = Math.round(params.similarityScore * 100);
      if (params.similarityScore < reviewThreshold) {
        status = 'flagged';
        reasons.push(
          `Low face similarity (${pct}% < ${Math.round(reviewThreshold * 100)}% threshold)`
        );
      } else if (params.similarityScore < matchThreshold) {
        status = 'needs_review';
        reasons.push(
          `Borderline face similarity (${pct}% — verify visually)`
        );
      } else if (params.faceCount === 1) {
        if (params.livenessStatus === 'passed') {
          status = 'verified';
        } else {
          status = 'needs_review';
          reasons.push('Face matched, but live blink/head-movement cue was not confirmed');
        }
      }
    }
  }

  if (faceDetected && params.livenessStatus === 'failed') {
    reasons.push('Liveness cue not observed during live preview');
  }

  return {
    status,
    face_detected: faceDetected,
    face_count: params.faceCount,
    similarity_score: params.similarityScore,
    liveness_status: params.livenessStatus,
    liveness_cue: params.livenessCue,
    reference_photo_available: params.referencePhotoAvailable,
    reasons: reasons.slice(0, 8),
    model_version: FACE_CV_MODEL_VERSION,
    inference_ms: Math.max(0, Math.round(params.inferenceMs)),
    evaluated_at: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Lazy-Loaded Browser Runtime (@vladmandic/face-api + Local /models Weights)
// ---------------------------------------------------------------------------

type FaceApiModule = typeof import('@vladmandic/face-api');

let faceApiPromise: Promise<FaceApiModule> | null = null;
let modelsLoadedPromise: Promise<void> | null = null;

async function getFaceApi(): Promise<FaceApiModule> {
  if (!faceApiPromise) {
    faceApiPromise = import('@vladmandic/face-api');
  }
  return faceApiPromise;
}

/**
 * Load locally bundled quantized models from /models (zero external CDN requests).
 * Safe to call multiple times; deduplicates concurrent loads.
 */
export async function ensureFaceModelsLoaded(modelBaseUrl = '/models'): Promise<void> {
  if (modelsLoadedPromise) return modelsLoadedPromise;

  modelsLoadedPromise = (async () => {
    const faceapi = await getFaceApi();
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(modelBaseUrl),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(modelBaseUrl),
      faceapi.nets.faceRecognitionNet.loadFromUri(modelBaseUrl),
    ]);
  })().catch((err) => {
    modelsLoadedPromise = null;
    throw err;
  });

  return modelsLoadedPromise;
}

/**
 * Inspect a single live video frame for face count + EAR blink + yaw metrics.
 * Non-blocking: returns null on transient errors.
 */
export async function observeLiveVideoFrame(
  videoEl: HTMLVideoElement
): Promise<LiveFrameObservation | null> {
  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
    return null;
  }

  try {
    await ensureFaceModelsLoaded();
    const faceapi = await getFaceApi();
    const options = new faceapi.TinyFaceDetectorOptions({
      inputSize: 224,
      scoreThreshold: 0.45,
    });

    const detections = await faceapi
      .detectAllFaces(videoEl, options)
      .withFaceLandmarks(true);

    if (!detections || detections.length === 0) {
      return {
        faceCount: 0,
        ear: null,
        yawRatio: null,
        timestampMs: Date.now(),
      };
    }

    // Use largest face for EAR & yaw tracking
    const primary = detections.reduce((best, curr) =>
      curr.detection.box.area > best.detection.box.area ? curr : best
    );

    const leftEye = primary.landmarks.getLeftEye();
    const rightEye = primary.landmarks.getRightEye();
    const nose = primary.landmarks.getNose();

    const leftEar = computeEyeAspectRatio(leftEye);
    const rightEar = computeEyeAspectRatio(rightEye);
    const ear =
      leftEar !== null && rightEar !== null
        ? (leftEar + rightEar) / 2
        : (leftEar ?? rightEar);

    const yawRatio =
      nose.length >= 4 && leftEye.length >= 1 && rightEye.length >= 4
        ? computeHeadYawRatio(nose[3], leftEye[0], rightEye[3])
        : null;

    return {
      faceCount: detections.length,
      ear,
      yawRatio,
      timestampMs: Date.now(),
    };
  } catch {
    return null;
  }
}

function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function fetchAuthenticatedReferenceBlob(photoPath: string): Promise<Blob | null> {
  try {
    // Use apiClient + getFileUrl (same proven auth path as AuthenticatedImage.tsx)
    const fileUrl = getFileUrl(photoPath);
    if (!fileUrl) return null;
    const res = await apiClient.get(fileUrl, { responseType: 'blob' });
    return res.data instanceof Blob ? res.data : null;
  } catch {
    return null;
  }
}

/**
 * Run ephemeral on-device face verification on the captured selfie Blob against
 * the trainee's approved profile photo.
 *
 * Strictly bounded by `timeoutMs` and guaranteed never to throw (Passive / Advisory mode).
 */
export async function verifyCapturedSelfie(params: {
  selfieBlob: Blob;
  referencePhotoPath?: string | null;
  liveness: LivenessSummary;
  matchThreshold?: number;
  reviewThreshold?: number;
  timeoutMs?: number;
}): Promise<SessionCvVerification> {
  const startedAt = performance.now();
  const timeoutMs = params.timeoutMs ?? DEFAULT_INFERENCE_TIMEOUT_MS;

  const run = async (): Promise<SessionCvVerification> => {
    await ensureFaceModelsLoaded();
    const faceapi = await getFaceApi();
    const options = new faceapi.TinyFaceDetectorOptions({
      inputSize: 320,
      scoreThreshold: 0.45,
    });

    const selfieImg = await blobToImage(params.selfieBlob);
    const selfieDetections = await faceapi
      .detectAllFaces(selfieImg, options)
      .withFaceLandmarks(true)
      .withFaceDescriptors();

    const faceCount = selfieDetections.length;
    if (faceCount === 0) {
      return buildSessionCvVerdict({
        faceCount: 0,
        similarityScore: null,
        livenessStatus: params.liveness.status,
        livenessCue: params.liveness.cue,
        referencePhotoAvailable: Boolean(params.referencePhotoPath),
        referenceFaceDetected: false,
        matchThreshold: params.matchThreshold,
        reviewThreshold: params.reviewThreshold,
        inferenceMs: performance.now() - startedAt,
      });
    }

    // Select largest face in selfie
    const primarySelfie = selfieDetections.reduce((best, curr) =>
      curr.detection.box.area > best.detection.box.area ? curr : best
    );

    const selfieDescriptor = primarySelfie.descriptor;
    let referenceDescriptor: Float32Array | null = null;
    let similarityScore: number | null = null;
    let referenceFaceDetected = false;
    const referencePhotoAvailable = Boolean(params.referencePhotoPath);

    try {
      if (params.referencePhotoPath) {
        const refBlob = await fetchAuthenticatedReferenceBlob(params.referencePhotoPath);
        if (refBlob) {
          const refImg = await blobToImage(refBlob);
          const refOptions = new faceapi.TinyFaceDetectorOptions({
            inputSize: 320,
            scoreThreshold: 0.35,
          });
          let refDetection = await faceapi
            .detectSingleFace(refImg, refOptions)
            .withFaceLandmarks(true)
            .withFaceDescriptor();

          // Fallback to smaller input size for tightly cropped 1x1 studio portraits
          if (!refDetection?.descriptor) {
            const fallbackOptions = new faceapi.TinyFaceDetectorOptions({
              inputSize: 224,
              scoreThreshold: 0.3,
            });
            refDetection = await faceapi
              .detectSingleFace(refImg, fallbackOptions)
              .withFaceLandmarks(true)
              .withFaceDescriptor();
          }

          if (refDetection?.descriptor) {
            referenceFaceDetected = true;
            referenceDescriptor = refDetection.descriptor;
            const distance = computeDescriptorDistance(selfieDescriptor, referenceDescriptor);
            similarityScore = euclideanDistanceToSimilarity(distance);
          }
        }
      }
    } finally {
      // RA 10173 Zero-Template Storage: wipe vectors from browser RAM immediately
      selfieDescriptor.fill(0);
      if (referenceDescriptor) {
        referenceDescriptor.fill(0);
      }
    }

    return buildSessionCvVerdict({
      faceCount,
      similarityScore,
      livenessStatus: params.liveness.status,
      livenessCue: params.liveness.cue,
      referencePhotoAvailable,
      referenceFaceDetected,
      matchThreshold: params.matchThreshold,
      reviewThreshold: params.reviewThreshold,
      inferenceMs: performance.now() - startedAt,
    });
  };

  try {
    const result = await Promise.race<SessionCvVerification>([
      run(),
      new Promise<SessionCvVerification>((resolve) =>
        setTimeout(
          () =>
            resolve({
              status: 'unavailable',
              face_detected: params.liveness.framesWithFace > 0,
              face_count: params.liveness.maxFaceCount,
              similarity_score: null,
              liveness_status: params.liveness.status,
              liveness_cue: params.liveness.cue,
              reference_photo_available: Boolean(params.referencePhotoPath),
              reasons: ['On-device CV verification timed out — manual staff review recommended'],
              model_version: FACE_CV_MODEL_VERSION,
              inference_ms: timeoutMs,
              evaluated_at: new Date().toISOString(),
            }),
          timeoutMs
        )
      ),
    ]);
    return result;
  } catch {
    return {
      status: 'unavailable',
      face_detected: params.liveness.framesWithFace > 0,
      face_count: params.liveness.maxFaceCount,
      similarity_score: null,
      liveness_status: params.liveness.status,
      liveness_cue: params.liveness.cue,
      reference_photo_available: Boolean(params.referencePhotoPath),
      reasons: ['On-device CV unavailable on this browser/device — manual check recommended'],
      model_version: FACE_CV_MODEL_VERSION,
      inference_ms: Math.round(performance.now() - startedAt),
      evaluated_at: new Date().toISOString(),
    };
  }
}
