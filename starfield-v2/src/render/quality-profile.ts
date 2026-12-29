import type { QualityTier } from '../core/types/save-contract';

export interface QualityProfileConfig {
  tier: QualityTier;
  maxDpr: number;
  reflectorSize: number;
  particleCount: number;
  particleSizeScale: number;
  particleScatterGain: number;
  bloomLevels: number;
  bloomStrength: number;
  shadowMapSize: number;
  maxImpactLights: number;
}

const QUALITY_PROFILES: Record<QualityTier, Readonly<QualityProfileConfig>> = {
  desktop_high: Object.freeze({
    tier: 'desktop_high',
    maxDpr: 1.5,
    reflectorSize: 1024,
    particleCount: 3600,
    particleSizeScale: 1.0,
    particleScatterGain: 1.0,
    bloomLevels: 5,
    bloomStrength: 0.34,
    shadowMapSize: 2048,
    maxImpactLights: 4,
  }),
  tablet_balanced: Object.freeze({
    tier: 'tablet_balanced',
    maxDpr: 1.0,
    reflectorSize: 512,
    particleCount: 1400,
    particleSizeScale: 1.35,
    particleScatterGain: 1.35,
    bloomLevels: 3,
    bloomStrength: 0.30,
    shadowMapSize: 1024,
    maxImpactLights: 2,
  }),
};

/**
 * Returns a fresh copy of the quality profile configuration for the given tier.
 * NOTE: Quality scaling only affects rendering budgets; it never alters physics tolerances.
 */
export function getQualityProfile(tier: QualityTier): QualityProfileConfig {
  return { ...QUALITY_PROFILES[tier] };
}

/**
 * Automatically detects the recommended default quality tier for the current device/browser
 * (macOS Chrome / Windows Edge -> desktop_high; iPad Safari / Android Tablet -> tablet_balanced).
 */
export function detectDefaultQualityTier(): QualityTier {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'desktop_high';
  }

  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

  // iPadOS 13+ reports Macintosh in UA/platform with multi-touch points > 1
  const isIpadDesktopUA = /Macintosh/i.test(ua) && maxTouchPoints > 1;
  const isMobileOrTabletUA = /iPad|iPhone|iPod|Android|Tablet|Mobile|HarmonyOS/i.test(ua);
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const isMacPlatformTouch = /MacIntel/i.test(platform) && maxTouchPoints > 1;

  if (isIpadDesktopUA || isMacPlatformTouch || isMobileOrTabletUA || isCoarsePointer) {
    return 'tablet_balanced';
  }

  return 'desktop_high';
}

/**
 * Computes the clamped device pixel ratio for the active quality tier.
 */
export function getEffectiveDpr(profile: QualityProfileConfig): number {
  const nativeDpr = typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
  return Math.min(nativeDpr, profile.maxDpr);
}
