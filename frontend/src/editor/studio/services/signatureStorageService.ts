import type { SavedSignature } from "@editor/types/signature";

export type StorageType = "backend" | "localStorage";

const STORAGE_KEY = "stirling:saved-signatures:v1";

/**
 * Local-only signature storage. Shadows the core service, which probes
 * `/api/v1/proprietary/signatures` and treats any 200 as a backend: the Tauri
 * webview answers unknown paths with index.html, so the probe "succeeds" and
 * every save then goes to an API that does not exist. There is no server here,
 * so signatures live in localStorage under the key core already used.
 *
 * Keep the method surface in step with core/services/signatureStorageService.ts.
 */
class SignatureStorageService {
  async getStorageType(): Promise<StorageType> {
    return "localStorage";
  }

  async loadSignatures(): Promise<SavedSignature[]> {
    return this.read();
  }

  async saveSignature(signature: SavedSignature): Promise<void> {
    const signatures = this.read();
    const stored = { ...signature, scope: "localStorage" as const };
    const index = signatures.findIndex((s) => s.id === signature.id);
    if (index >= 0) {
      signatures[index] = stored;
    } else {
      signatures.unshift(stored);
    }
    this.write(signatures);
  }

  async deleteSignature(id: string): Promise<void> {
    this.write(this.read().filter((s) => s.id !== id));
  }

  async updateSignatureLabel(id: string, label: string): Promise<void> {
    const signatures = this.read();
    const signature = signatures.find((s) => s.id === id);
    if (!signature) return;
    signature.label = label;
    signature.updatedAt = Date.now();
    this.write(signatures);
  }

  async migrateToBackend(): Promise<{ migrated: number; failed: number }> {
    return { migrated: 0, failed: 0 };
  }

  private read(): SavedSignature[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return (parsed as SavedSignature[]).map((sig) => ({
        ...sig,
        scope: "localStorage" as const,
      }));
    } catch {
      return [];
    }
  }

  /** Throws when the browser refuses the write (quota), so callers report the failed save. */
  private write(signatures: SavedSignature[]): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(signatures));
  }
}

export const signatureStorageService = new SignatureStorageService();
