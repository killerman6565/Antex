// The BMA logo lives in the app's public folder as bma-logo.png.
// BASE_URL keeps the path correct wherever the app is served from.
export const LOGO_URL: string = ((import.meta as any).env?.BASE_URL || "/") + "bma-logo.png";
// The name shown in headings, help and on printed forms. This file differs between the apps (name and logo); the code that uses it does not.
export const BRAND_NAME = "Antex";
