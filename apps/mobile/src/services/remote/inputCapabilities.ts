import { type ExtendedInput, parseEpoch } from './inputSequencer';

/**
 * Tracks input capabilities advertised by the connected Breeze agent on `control`.
 * Adapted from apps/viewer/src/lib/inputCapabilities.ts.
 */

export const EXTENDED_INPUT_FLAGS: Record<keyof ExtendedInput, string> = {
  keyCodes: 'keyCodes',
  extraButtons: 'keyCodes',
  horizontalWheel: 'keyCodes',
};

export interface InputCapabilitiesSnapshot {
  typeText: boolean;
  releasesHeldInput: boolean;
  releaseHeldOnRequest: boolean;
  reliableInput: boolean;
  inputEpoch: number | null;
  geoEpoch: number | null;
  extended: ExtendedInput;
}

const EMPTY: InputCapabilitiesSnapshot = {
  typeText: false,
  releasesHeldInput: false,
  releaseHeldOnRequest: false,
  reliableInput: false,
  inputEpoch: null,
  geoEpoch: null,
  extended: { keyCodes: false, extraButtons: false, horizontalWheel: false },
};

function readSnapshot(message: Record<string, unknown>): InputCapabilitiesSnapshot {
  const inputEpoch = parseEpoch(message.inputEpoch);
  const geoEpoch = parseEpoch(message.geoEpoch);
  const flag = (name: string) => message[name] === true;
  return {
    typeText: message.typeText === true,
    releasesHeldInput: message.releasesHeldInput === true,
    releaseHeldOnRequest: message.releaseHeldOnRequest === true,
    reliableInput:
      message.reliableInput === true && inputEpoch !== null && geoEpoch !== null,
    inputEpoch,
    geoEpoch,
    extended: {
      keyCodes: flag(EXTENDED_INPUT_FLAGS.keyCodes),
      extraButtons: flag(EXTENDED_INPUT_FLAGS.extraButtons),
      horizontalWheel: flag(EXTENDED_INPUT_FLAGS.horizontalWheel),
    },
  };
}

export interface InputCapabilitiesGate {
  arm(): void;
  apply(message: Record<string, unknown>): void;
  release(): void;
  supportsTypeText(): boolean;
  snapshot(): InputCapabilitiesSnapshot;
  settled(timeoutMs: number): Promise<void>;
}

export function createInputCapabilitiesGate(): InputCapabilitiesGate {
  let caps: InputCapabilitiesSnapshot = EMPTY;
  let resolve: (() => void) | null = null;
  let ready: Promise<void> = Promise.resolve();

  const settle = () => {
    const pending = resolve;
    resolve = null;
    pending?.();
  };

  return {
    arm() {
      settle();
      caps = EMPTY;
      ready = new Promise<void>((r) => {
        resolve = r;
      });
    },
    apply(message) {
      caps = readSnapshot(message);
      settle();
    },
    release() {
      caps = EMPTY;
      settle();
    },
    supportsTypeText() {
      return caps.typeText;
    },
    snapshot() {
      return caps;
    },
    settled(timeoutMs) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      return Promise.race([
        ready,
        new Promise<void>((r) => {
          timer = setTimeout(r, timeoutMs);
        }),
      ]).finally(() => {
        if (timer !== undefined) clearTimeout(timer);
      });
    },
  };
}
