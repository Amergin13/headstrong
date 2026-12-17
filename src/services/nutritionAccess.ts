import { isIosApp } from './healthConnectBridge';

/**
 * Who sees Nutrition while it's being tried out: only a phone that opened its private link. The link carries a
 * random code after the "#", so it never reaches a server; the app compares the code's hash with the one here.
 * The first account signed in on that phone is remembered, and from then on Nutrition shows only for it.
 * Everything about Nutrition (tab, coach answer, backup wording) asks `canSeeNutrition`. This hides the feature;
 * it isn't a lock on data, which stays on the phone either way. The iPhone app never shows it: the App Store allows no
 * hidden features (2.3.1), so it comes there once it is for everyone.
 */
const LINK_CODE_SHA256 = 'e7035f6bb873c6088f612b20f2180f896956f8f8bd4792119f45069462cfd987';
/** This phone only: never exported, backed up or mirrored. */
export const NUTRITION_PHONE_KEY = 'treise_nutrition_phone_v1';

export interface NutritionUnlock {
  unlocked: true;
  accountId?: string;
}

export function loadNutritionUnlock(): NutritionUnlock | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(NUTRITION_PHONE_KEY) ?? 'null');
    if (raw?.unlocked !== true) return undefined;
    return { unlocked: true, ...(typeof raw.accountId === 'string' && raw.accountId ? { accountId: raw.accountId } : {}) };
  } catch {
    return undefined;
  }
}

export function saveNutritionUnlock(unlock: NutritionUnlock): void {
  try {
    localStorage.setItem(NUTRITION_PHONE_KEY, JSON.stringify(unlock));
  } catch {
    // Storage is blocked: Nutrition shows until the app closes.
  }
}

export function canSeeNutrition(unlock: NutritionUnlock | undefined, signedInId: string | undefined): boolean {
  return Boolean(unlock && !isIosApp() && (!unlock.accountId || unlock.accountId === signedInId));
}

export interface NutritionLink {
  code: string;
  /** A meal plan as text, to check and save in one go. */
  plan?: string;
}

/** Reads "#nutrition=CODE&plan=TEXT"; undefined for any other link. */
export function readNutritionLink(hash: string): NutritionLink | undefined {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const code = params.get('nutrition');
  return code ? { code, ...(params.get('plan') ? { plan: params.get('plan') as string } : {}) } : undefined;
}

export async function isNutritionCode(code: string, expectedSha256: string = LINK_CODE_SHA256): Promise<boolean> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return false;
  const digest = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(code)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('') === expectedSha256;
}
