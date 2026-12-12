// How large everything is on this device. Everything in the app is sized in rem, so changing the size of the root text scales the whole
// screen, like the browser's own zoom but remembered by the app and also working when it is installed as an app. Kept on the device, so
// each computer or tablet has its own setting.
const KEY = "argento-ui-scale";
export const SCALE_MIN = 60;
export const SCALE_MAX = 200;
export const SCALE_STEP = 10;

const clamp = (n: number) => Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(n / SCALE_STEP) * SCALE_STEP));

export function getScale(): number {
  try {
    const n = Number(window.localStorage.getItem(KEY));
    return Number.isFinite(n) && n > 0 ? clamp(n) : 100;
  } catch {
    return 100;
  }
}

export function applyScale(percent: number): void {
  document.documentElement.style.fontSize = percent === 100 ? "" : (16 * percent) / 100 + "px";
}

export function setScale(percent: number): number {
  const p = clamp(percent);
  try {
    if (p === 100) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, String(p));
  } catch {
    /* storage can be blocked: the size then lasts until the page is reloaded */
  }
  applyScale(p);
  return p;
}
