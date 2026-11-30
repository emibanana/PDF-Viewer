/**
 * Seam for the desktop build's user data file: loads saved settings into
 * localStorage before the app starts. The studio build shadows this file
 * (`studio/services/userData.ts`); elsewhere there is nothing to load.
 */
export async function hydrateUserData(): Promise<void> {}
