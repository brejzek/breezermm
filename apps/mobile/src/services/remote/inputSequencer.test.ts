import { describe, expect, it, vi } from 'vitest';
import { HeldInputTracker } from './heldInputTracker';
import { createInputCapabilitiesGate } from './inputCapabilities';
import { InputSequencer, MAX_INPUT_COORDINATE_ABS, MAX_INPUT_SCROLL_DELTA } from './inputSequencer';
import {
  type InputChannelLike,
  MAX_RELIABLE_BUFFERED_BYTES,
  ReliableInputRouter,
} from './reliableInput';

class FakeChannel implements InputChannelLike {
  readyState = 'open';
  bufferedAmount = 0;
  sent: string[] = [];
  closed = false;
  private listeners = new Map<string, Set<() => void>>();

  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
    this.readyState = 'closed';
  }
  addEventListener(type: 'open' | 'close' | 'error', cb: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(cb);
  }
  removeEventListener(type: 'open' | 'close' | 'error', cb: () => void) {
    this.listeners.get(type)?.delete(cb);
  }
  emit(type: 'open' | 'close' | 'error') {
    for (const cb of this.listeners.get(type) ?? []) cb();
  }
}

describe('inputSequencer + ReliableInputRouter + HeldInputTracker', () => {
  it('routes legacy events without seq until reliable mode is entered', () => {
    const seq = new InputSequencer();
    expect(seq.isReliable()).toBe(false);
    expect(seq.route({ type: 'mouse_click', x: 10, y: 20, button: 'left' })).toEqual({
      channel: 'input',
      payload: { type: 'mouse_click', x: 10, y: 20, button: 'left' },
    });
  });

  it('clamps coordinates/scrolls, sequences discrete events on input-r, and mouse_move on input with after', () => {
    const seq = new InputSequencer();
    const reset = seq.enter(2, 5, 1000);
    expect(reset).toEqual({
      channel: 'input-r',
      payload: { type: 'input_reset', seq: 1, epoch: 2 },
    });

    const click = seq.route({
      type: 'mouse_click',
      x: MAX_INPUT_COORDINATE_ABS + 500,
      y: -MAX_INPUT_COORDINATE_ABS - 50,
      button: 'left',
    });
    expect(click).toEqual({
      channel: 'input-r',
      payload: {
        type: 'mouse_click',
        x: MAX_INPUT_COORDINATE_ABS,
        y: -MAX_INPUT_COORDINATE_ABS,
        button: 'left',
        seq: 2,
        epoch: 2,
        geoEpoch: 5,
      },
    });

    const move = seq.route({ type: 'mouse_move', x: 100, y: 200 });
    expect(move).toEqual({
      channel: 'input',
      payload: {
        type: 'mouse_move',
        x: 100,
        y: 200,
        seq: 3,
        epoch: 2,
        geoEpoch: 5,
        after: 2,
      },
    });

    const scroll = seq.route({ type: 'mouse_scroll', x: 10, y: 10, delta: 999, deltaX: 50 });
    expect(scroll?.payload.delta).toBe(MAX_INPUT_SCROLL_DELTA);
    expect(scroll?.payload.deltaX).toBeUndefined(); // extended.horizontalWheel is false
  });

  it('drops presses under backpressure while still delivering key_up/mouse_up releases', () => {
    const lossy = new FakeChannel();
    const reliable = new FakeChannel();
    const seq = new InputSequencer();
    const onNotice = vi.fn();
    const reconcileHeld = vi.fn();

    const router = new ReliableInputRouter(seq, {
      lossyChannel: () => lossy,
      openReliableChannel: () => reliable,
      reconcileHeld,
      onNotice,
    });

    const gate = createInputCapabilitiesGate();
    gate.apply({
      reliableInput: true,
      inputEpoch: 1,
      geoEpoch: 1,
      typeText: true,
      keyCodes: true,
    });
    router.onCapabilities(gate.snapshot());
    expect(router.isReliable()).toBe(true);
    expect(reconcileHeld).toHaveBeenCalledWith('handshake');

    reliable.bufferedAmount = MAX_RELIABLE_BUFFERED_BYTES + 1;
    expect(router.send({ type: 'key_down', key: 'a', modifiers: [], capsLock: false })).toBe(
      'dropped',
    );
    expect(onNotice).toHaveBeenCalledTimes(1);

    // Releases bypass backpressure cap so keys/buttons never stick
    expect(router.send({ type: 'key_up', key: 'a', modifiers: [], capsLock: false })).toBe(
      'sent',
    );
  });

  it('releases all held buttons and keys plus sends input_reset & release_held_input', () => {
    const lossy = new FakeChannel();
    const reliable = new FakeChannel();
    const seq = new InputSequencer();
    const router = new ReliableInputRouter(seq, {
      lossyChannel: () => lossy,
      openReliableChannel: () => reliable,
      reconcileHeld: vi.fn(),
      onNotice: vi.fn(),
    });
    seq.enter(1, 1, 100);
    (router as unknown as { channel: FakeChannel }).channel = reliable;

    const tracker = new HeldInputTracker();
    tracker.noteMouseDown('left', 320, 240);
    tracker.noteKeyDown('ctrl');
    expect(tracker.hasHeldInput()).toBe(true);

    const sendControl = vi.fn();
    tracker.releaseAll(router, sendControl, true);

    expect(tracker.hasHeldInput()).toBe(false);
    const sentPayloads = reliable.sent.map((s) => JSON.parse(s));
    expect(sentPayloads.some((p) => p.type === 'mouse_up' && p.button === 'left')).toBe(true);
    expect(sentPayloads.some((p) => p.type === 'key_up' && p.key === 'ctrl')).toBe(true);
    expect(sentPayloads.some((p) => p.type === 'input_reset')).toBe(true);
    expect(sendControl).toHaveBeenCalledWith({ type: 'release_held_input' });
  });
});
