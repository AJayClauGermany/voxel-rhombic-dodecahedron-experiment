import { makeRoomCode } from '@synergy/net';
import { openPlayerWindow } from '../../localPlay';
import { connect, hostRoom, joinRoom, type RoomOptions } from '../../rooms';
import type { MatchCommand } from '../rules/match';
import { BattleController } from './BattleController';

/** Two players, each on their own machine: the host has Blue, whoever joins has Red. */
const PREFIX = 'synergy-rhombic-battle';

function controller(): BattleController {
  if (!BattleController.instance) throw new Error('The battle is not loaded yet.');
  return BattleController.instance;
}

export function hostBattle(options: RoomOptions = {}): Promise<void> {
  return connect(async () => {
    const room = await hostRoom<MatchCommand>(
      PREFIX,
      { validate: (candidate) => controller().validate(candidate), maxPlayers: 2 },
      options,
    );
    controller().useSession(room.session, room.mode, room.code);
  });
}

export function joinBattle(code: string): Promise<void> {
  return connect(async () => {
    const room = await joinRoom<MatchCommand>(PREFIX, code.trim().toUpperCase());
    controller().useSession(room.session, room.mode, room.code);
  });
}

/** Development: hosts between windows of this browser and opens the second player's. Call it from a click. */
export function testBattleInWindows(): Promise<void> {
  const roomCode = makeRoomCode();
  openPlayerWindow(roomCode, true);
  return hostBattle({ local: true, roomCode });
}
