import { useObservable } from '@synergy/ui';
import { FrontierHud } from '../frontier/FrontierHud';
import { flow, frontierManager, openScreen, quitToMenu, type Screen } from '../flow';
import { BattleHud } from '../voxel/battle/BattleHud';
import { DriftHud } from '../voxel/drift/DriftHud';
import { WorkshopHud } from '../voxel/workshop/WorkshopHud';
import { FieldworkHud } from '../voxel/fieldwork/FieldworkHud';
import { HoneycombHud } from '../voxel/honeycomb/HoneycombHud';
import { Hud } from './Hud';

/**
 * The one HUD root, mounted once at boot. It draws the HUD of the screen in `flow`, and a
 * loading overlay while a scene loads. Switching screens never mounts a second HUD.
 */
export function App() {
  const state = useObservable(flow);
  return (
    <>
      {state.screen === 'Menu' && <MenuScreen />}
      {state.screen === 'Honeycomb' && <HoneycombHud />}
      {state.screen === 'Fieldwork' && <FieldworkHud />}
      {state.screen === 'Battle' && <BattleHud />}
      {state.screen === 'Drift' && <DriftHud />}
      {state.screen === 'Workshop' && <WorkshopHud />}
      {state.screen === 'Skirmish' && <Hud />}
      {state.screen === 'Frontier' && <FrontierHud manager={frontierManager()} />}
      {state.screen !== null && state.screen !== 'Menu' && (
        <button type="button" className="menu-button" onClick={() => void quitToMenu()}>
          Menu
        </button>
      )}
      {state.loading && (
        <div className="loading" data-interactive>
          Loading {state.loading}…
        </div>
      )}
    </>
  );
}

interface Entry {
  screen: Screen;
  title: string;
  about: string;
}

const EXPERIMENTS: Entry[] = [
  {
    screen: 'Honeycomb',
    title: '1. Honeycomb',
    about: 'Cubes against rhombic dodecahedra: neighbours, hills, walls, and how to draw them.',
  },
  {
    screen: 'Fieldwork',
    title: '2. Fieldwork',
    about: 'Walk, climb, look, take cover and blow holes in a battlefield, on each lattice.',
  },
  {
    screen: 'Battle',
    title: '3. Firefight',
    about: 'A squad battle against the computer: overwatch, grenades, climbing, falling masonry. Or storm a keep.',
  },
  {
    screen: 'Drift',
    title: '5. Drift',
    about: 'A puzzle without gravity: launch from rock to rock, along twelve directions instead of six.',
  },
  {
    screen: 'Workshop',
    title: '6. Workshop',
    about: 'Dig and build with cubes on a grid of dodecahedra, walk on it, and fight on it.',
  },
];

const SAMPLES: Entry[] = [
  { screen: 'Skirmish', title: 'Skirmish', about: 'Turn-based tactics on a hex board. Commands, hot-seat or online.' },
  {
    screen: 'Frontier',
    title: 'Frontier',
    about: 'Real-time skirmish with fog of war. Netcode, host and join, test windows.',
  },
  { screen: 'Showcase', title: 'Showcase', about: '3D models, sprites and canvas UI in one scene.' },
];

function MenuScreen() {
  return (
    <div className="menu" data-interactive>
      <h1>Rhombic Voxels</h1>
      <p className="muted">
        What if a tactics game's voxels were not cubes underneath? Each entry is one experiment, playable on its own.
      </p>
      <Entries of={EXPERIMENTS} />
      <h2>Template samples</h2>
      <Entries of={SAMPLES} />
    </div>
  );
}

function Entries({ of }: { of: readonly Entry[] }) {
  return (
    <>
      {of.map((entry) => (
        <button key={entry.screen} type="button" onClick={() => void openScreen(entry.screen)}>
          <strong>{entry.title}</strong>
          <span>{entry.about}</span>
        </button>
      ))}
    </>
  );
}
