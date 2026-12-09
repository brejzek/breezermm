import { useEffect } from 'react';
import { beginRemoteToolPrivacy } from './remoteToolPrivacy';
export function useRemoteToolPrivacy(): void { useEffect(beginRemoteToolPrivacy, []); }
