import { BroadcastChannelTransport, CommandSession, type HostOptions } from '@synergy/net';
import { network } from './hud';
import { launch, localPlayerId } from './localPlay';

/**
 * Rooms two browsers can meet in, for the games that run on commands. Over the internet
 * through PeerJS, or between windows of this browser for testing (`local`, see
 * `localPlay.ts`). PeerJS is loaded when it is needed, so playing alone never downloads it.
 */
export interface RoomOptions {
  /** Connect windows of this browser instead of going through PeerJS. Defaults to `?net=local`. */
  local?: boolean;
  /** Host with this code rather than a made-up one. */
  roomCode?: string;
}

export interface Room<C> {
  session: CommandSession<C>;
  mode: 'windows' | 'p2p';
  code: string;
}

/** `prefix` keeps one game's room codes apart from every other's on PeerJS's shared server. */
export async function hostRoom<C>(prefix: string, host: HostOptions<C>, options: RoomOptions = {}): Promise<Room<C>> {
  const local = options.local ?? launch.net === 'local';
  const transport = local
    ? await BroadcastChannelTransport.host({ prefix, roomCode: options.roomCode })
    : await (await import('@synergy/net/peerjs')).PeerJsTransport.host({ prefix, roomCode: options.roomCode });
  return {
    session: CommandSession.host<C>(transport, host),
    mode: local ? 'windows' : 'p2p',
    code: transport.roomCode,
  };
}

export async function joinRoom<C>(
  prefix: string,
  code: string,
  options: Pick<RoomOptions, 'local'> = {},
): Promise<Room<C>> {
  const local = options.local ?? launch.net === 'local';
  const transport = local
    ? await BroadcastChannelTransport.join(code, { prefix, id: localPlayerId() ?? undefined })
    : await (await import('@synergy/net/peerjs')).PeerJsTransport.join(code, { prefix });
  return {
    session: CommandSession.join<C>(transport, transport.hostId),
    mode: local ? 'windows' : 'p2p',
    code: transport.roomCode,
  };
}

/** Shows that a connection is being made, and what went wrong if it fails. */
export async function connect(run: () => Promise<void>): Promise<void> {
  network.update((value) => ({ ...value, mode: 'connecting', error: null }));
  try {
    await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    network.value = { mode: 'local', roomCode: null, players: 1, isHost: true, error: message };
  }
}
