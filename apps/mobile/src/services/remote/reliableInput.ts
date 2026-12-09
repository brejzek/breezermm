import type { InputCapabilitiesSnapshot } from './inputCapabilities';
import { InputSequencer, type RoutedInput } from './inputSequencer';

/**
 * Channel lifecycle & backpressure guard for the reliable `input-r` DataChannel.
 * Adapted from apps/viewer/src/lib/reliableInput.ts.
 */

export interface InputChannelLike {
  readonly readyState: string;
  readonly bufferedAmount?: number;
  send(data: string): void;
  close(): void;
  addEventListener?: (type: 'open' | 'close' | 'error', cb: () => void) => void;
  removeEventListener?: (type: 'open' | 'close' | 'error', cb: () => void) => void;
}

export const MAX_RELIABLE_BUFFERED_BYTES = 256 * 1024;

export type HeldReconcileReason = 'handshake' | 'epoch' | 'fallback';

export interface ReliableInputDeps {
  lossyChannel(): InputChannelLike | null;
  openReliableChannel(): InputChannelLike | null;
  reconcileHeld(reason: HeldReconcileReason): void;
  onNotice(message: string): void;
  now?: () => number;
}

const RELEASES = new Set(['key_up', 'mouse_up']);

export type SendResult = 'sent' | 'dropped' | 'unavailable';

export class ReliableInputRouter {
  private channel: InputChannelLike | null = null;
  private unbind: (() => void) | null = null;
  private readonly now: () => number;

  constructor(
    private readonly sequencer: InputSequencer,
    private readonly deps: ReliableInputDeps,
  ) {
    this.now = deps.now ?? (() => Date.now());
  }

  isReliable(): boolean {
    return this.sequencer.isReliable();
  }

  extended() {
    return this.sequencer.extended();
  }

  onCapabilities(caps: InputCapabilitiesSnapshot): void {
    this.sequencer.setExtendedInput(caps.extended);
    if (!caps.reliableInput) return;
    this.sequencer.noteEpochs(caps.inputEpoch, caps.geoEpoch);
    if (this.channel) return;
    const ch = this.deps.openReliableChannel();
    if (!ch) return;
    this.channel = ch;

    const onOpen = () => {
      if (this.channel !== ch) return;
      const { inputEpoch, geoEpoch } = this.sequencer.latestEpochs();
      const reset = this.sequencer.enter(inputEpoch, geoEpoch, this.now());
      if (!reset) {
        this.detach();
        return;
      }
      this.deps.reconcileHeld('handshake');
      this.sendOn(ch, reset);
    };

    const onGone = () => {
      if (this.channel !== ch) return;
      this.fallback();
    };

    ch.addEventListener?.('open', onOpen);
    ch.addEventListener?.('close', onGone);
    ch.addEventListener?.('error', onGone);
    this.unbind = () => {
      ch.removeEventListener?.('open', onOpen);
      ch.removeEventListener?.('close', onGone);
      ch.removeEventListener?.('error', onGone);
    };

    if (ch.readyState === 'open') onOpen();
  }

  onControlMessage(msg: Record<string, unknown>): void {
    if (msg.type === 'input_epoch') {
      this.applyEpoch(
        msg.epoch,
        typeof msg.reason === 'string' ? msg.reason : undefined,
      );
    } else if (msg.type === 'monitor_switched') {
      this.sequencer.setGeoEpoch(msg.geoEpoch);
      if (!this.sequencer.isReliable()) {
        this.sequencer.noteEpochs(msg.inputEpoch, undefined);
      } else if (this.sequencer.isNewEpoch(msg.inputEpoch)) {
        this.applyEpoch(msg.inputEpoch, 'monitor_switched');
      }
    }
  }

  send(event: Record<string, unknown>): SendResult {
    const lossy = this.deps.lossyChannel();
    if (!lossy || lossy.readyState !== 'open') return 'unavailable';

    if (this.sequencer.isReliable() && event.type !== 'mouse_move') {
      const ch = this.channel;
      if (!ch || ch.readyState !== 'open') {
        this.fallback();
        return this.send(event);
      }
      const buffered = ch.bufferedAmount ?? 0;
      if (buffered > MAX_RELIABLE_BUFFERED_BYTES && !RELEASES.has(event.type as string)) {
        this.deps.onNotice(
          'Input not delivered — the connection to the remote is backed up.',
        );
        return 'dropped';
      }
    }

    const wasReliable = this.sequencer.isReliable();
    const routed = this.sequencer.route(event);
    if (wasReliable && !this.sequencer.isReliable()) {
      this.fallback(true);
    }
    if (!routed) {
      return 'dropped';
    }
    if (routed.channel === 'input') {
      lossy.send(JSON.stringify(routed.payload));
      return 'sent';
    }
    const ch = this.channel!;
    ch.send(JSON.stringify(routed.payload));
    return 'sent';
  }

  resetHeld(): void {
    const ch = this.channel;
    if (!ch || ch.readyState !== 'open' || !this.sequencer.isReliable()) return;
    const reset = this.sequencer.resetCurrent(this.now());
    if (reset) this.sendOn(ch, reset);
  }

  detach(): void {
    const ch = this.channel;
    this.unbind?.();
    this.unbind = null;
    this.channel = null;
    this.sequencer.leave();
    if (ch && ch.readyState !== 'closed' && ch.readyState !== 'closing') {
      try {
        ch.close();
      } catch {
        // ignore
      }
    }
  }

  private applyEpoch(epoch: unknown, reason: string | undefined): void {
    const ch = this.channel;
    if (!ch || !this.sequencer.isReliable()) {
      this.sequencer.noteEpochs(epoch, undefined);
      return;
    }
    const reset = this.sequencer.onInputEpoch(epoch, this.now(), reason);
    if (!reset) return;
    this.deps.reconcileHeld('epoch');
    this.sendOn(ch, reset);
  }

  private fallback(wasReliable = this.sequencer.isReliable()): void {
    this.detach();
    if (!wasReliable) return;
    this.deps.reconcileHeld('fallback');
    this.deps.onNotice(
      'Reliable input channel closed — using the standard input channel.',
    );
  }

  private sendOn(ch: InputChannelLike, routed: RoutedInput): void {
    if (ch.readyState !== 'open') {
      this.fallback();
      return;
    }
    ch.send(JSON.stringify(routed.payload));
  }
}
