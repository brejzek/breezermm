import {
  RTCIceCandidate,
  RTCPeerConnection,
  RTCSessionDescription,
} from 'react-native-webrtc';
import type { PeerConnectionLike, WebRTCAdapter } from './webrtcSession';

/**
 * Runtime WebRTC adapter backed by `react-native-webrtc`.
 * Kept separate from `webrtcSession.ts` so unit tests run in Node without
 * loading native iOS/Android modules.
 */
export const reactNativeWebRTCAdapter: WebRTCAdapter = {
  createPeerConnection(config) {
    return new RTCPeerConnection(
      config as ConstructorParameters<typeof RTCPeerConnection>[0],
    ) as unknown as PeerConnectionLike;
  },
  createSessionDescription(init) {
    return new RTCSessionDescription(init) as unknown as { type: string; sdp: string };
  },
  createIceCandidate(init) {
    return new RTCIceCandidate(
      init as ConstructorParameters<typeof RTCIceCandidate>[0],
    ) as unknown as {
      candidate: string;
      sdpMid?: string | null;
      sdpMLineIndex?: number | null;
      usernameFragment?: string | null;
    };
  },
};
