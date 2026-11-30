export {};

declare global {
  namespace App {
    interface PageState { nuzDepth?: number; nuzPath?: string; }
  }
  interface Window {
    desktop: {
      chooseRepositories(): Promise<string[]>;
      onCaptureRequested?(callback: () => void): () => void;
      captureWindow(): Promise<string>;
      saveImage(bytes: Uint8Array): Promise<{saved: boolean}>;
    };
  }
}
