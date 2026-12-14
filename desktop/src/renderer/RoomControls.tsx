import { useEffect, useState } from 'react';
import { useWorld } from './WorldView';

/** Where the companion goes and what it does in the room. Only actions it has real animations for. */
export function RoomControls() {
  const world = useWorld(), [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 300); return () => clearInterval(t); }, []);
  if (!world?.actor) return null;
  const a = world.actor;
  return <div className="roomcontrols" role="toolbar" aria-label="Companion">
    {world.spots.map((s) => <button key={s.id} className="chip" data-spot={s.id} aria-pressed={a.position === s.id && a.activity !== 'walk'} onClick={() => void a.walkTo(s.id)}>{s.label}</button>)}
    <span className="sep" />
    <button className="chip" data-act="wave" onClick={() => void a.gesture('wave')}>Wave</button>
    <button className="chip" data-act="dance" onClick={() => void a.gesture(Math.random() < 0.4 ? 'hipHop' : 'dance')}>Dance</button>
    <button className="chip" data-act="stop" onClick={() => a.stop()}>Idle</button>
    <button className="chip" onClick={() => world.resetCamera()}>Reset view</button>
  </div>;
}
