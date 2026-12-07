import type { ReliableInputRouter } from './reliableInput';

/**
 * Tracks locally held mouse buttons and keyboard keys/modifiers so they can be
 * cleanly released on blur, backgrounding, geometry transitions, disconnect, or
 * authorization loss.
 */
export class HeldInputTracker {
  private heldButtons = new Set<string>();
  private heldKeys = new Set<string>();
  private lastPointerX = 0;
  private lastPointerY = 0;

  notePointerPosition(x: number, y: number): void {
    this.lastPointerX = Math.round(x);
    this.lastPointerY = Math.round(y);
  }

  noteMouseDown(button: string, x: number, y: number): void {
    this.notePointerPosition(x, y);
    if (button) this.heldButtons.add(button);
  }

  noteMouseUp(button: string, x: number, y: number): void {
    this.notePointerPosition(x, y);
    this.heldButtons.delete(button);
  }

  noteKeyDown(key: string): void {
    if (key) this.heldKeys.add(key);
  }

  noteKeyUp(key: string): void {
    this.heldKeys.delete(key);
  }

  hasHeldInput(): boolean {
    return this.heldButtons.size > 0 || this.heldKeys.size > 0;
  }

  heldButtonList(): string[] {
    return Array.from(this.heldButtons);
  }

  heldKeyList(): string[] {
    return Array.from(this.heldKeys);
  }

  /** Clear local held state without sending wire releases (e.g. agent epoch reset). */
  clearLocal(): void {
    this.heldButtons.clear();
    this.heldKeys.clear();
  }

  /**
   * Release all held buttons and keys over `router`, issue `input_reset` if in
   * reliable mode, and optionally send `{ type: 'release_held_input' }` on
   * `control`.
   */
  releaseAll(
    router: ReliableInputRouter,
    sendControl: ((payload: Record<string, unknown>) => void) | null,
    releaseHeldOnRequest: boolean,
  ): void {
    try {
      for (const button of Array.from(this.heldButtons)) {
        const res = router.send({
          type: 'mouse_up',
          x: this.lastPointerX,
          y: this.lastPointerY,
          button,
        });
        if (res === 'unavailable') break;
      }
      for (const key of Array.from(this.heldKeys)) {
        const res = router.send({
          type: 'key_up',
          key,
          capsLock: false,
        });
        if (res === 'unavailable') break;
      }
      router.resetHeld();
      if (releaseHeldOnRequest && sendControl) {
        sendControl({ type: 'release_held_input' });
      }
    } finally {
      this.clearLocal();
    }
  }
}
