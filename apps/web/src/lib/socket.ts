import type { ClientToServerEvents, ServerToClientEvents } from '@chatme/shared';
import { io, type Socket } from 'socket.io-client';
import { getOrCreateDeviceSessionToken } from './api';

export const WS_URL =
  ((import.meta.env.VITE_WS_URL as string | undefined) ||
    (import.meta.env.VITE_API_URL as string | undefined) ||
    'http://localhost:4000').replace(/\/$/, '');

export type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: TypedClientSocket | null = null;

export function connectChatSocket(accessToken: string): TypedClientSocket {
  if (socket) {
    socket.auth = {
      token: accessToken,
      sessionToken: getOrCreateDeviceSessionToken(),
    };
    if (!socket.connected) {
      socket.connect();
    }
    return socket;
  }

  socket = io(WS_URL, {
    transports: ['websocket', 'polling'],
    auth: {
      token: accessToken,
      sessionToken: getOrCreateDeviceSessionToken(),
    },
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  });

  return socket;
}

export function getChatSocket(): TypedClientSocket | null {
  return socket;
}

export function disconnectChatSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
