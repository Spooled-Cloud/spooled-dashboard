/** Where everything of the live drawing sits, in CSS pixels, for a given width. */

export interface Lane {
  y: number;
  /** Start of the thread, and where the first waiting job rests. */
  x0: number;
  x1: number;
  /** From the resting place through the eye and round the spool. */
  toSpool: string;
  /** The whole thread as it is drawn, up to the spool. */
  thread: string;
}

export interface Geometry {
  isNarrow: boolean;
  height: number;
  lanes: Lane[];
  spool: { x: number; y: number; r: number; winding: string };
  done: { path: string; x: number; y: number };
  dead: { path: string; x: number; y: number };
}

export const LANE_HEIGHT = 36;
export const BEAD_GAP = 11;
const TURNS = 4.25;

const n = (value: number) => value.toFixed(1);

/** From the top of the spool inwards, against the clock, as the thread of the logo runs. */
function winding(x: number, y: number, r: number): string {
  const steps = Math.round(TURNS * 48);
  const points: string[] = [];
  for (let i = 1; i <= steps; i++) {
    const angle = -Math.PI / 2 - (i / steps) * TURNS * 2 * Math.PI;
    const radius = r * (0.1 + 0.9 * (1 - i / steps));
    points.push(`${n(x + radius * Math.cos(angle))} ${n(y + radius * Math.sin(angle))}`);
  }
  return `L${points.join(' L')}`;
}

export function liveLineGeometry(width: number, laneCount: number): Geometry {
  const isNarrow = width < 640;
  const count = Math.max(1, laneCount);
  const lanesHeight = count * LANE_HEIGHT;

  const r = isNarrow ? 46 : Math.min(84, Math.max(64, lanesHeight / 2));
  const height = isNarrow ? lanesHeight + 176 : Math.max(lanesHeight, r * 2) + 88;
  const x = isNarrow ? width / 2 : Math.round(width * 0.63);
  const y = isNarrow ? lanesHeight + 96 : Math.round(height / 2) - 6;
  const top = y - r;

  const x0 = isNarrow ? 20 : 236;
  const x1 = isNarrow ? width - 58 : x - r - 128;
  const firstLane = isNarrow ? 34 : (height - lanesHeight) / 2 + LANE_HEIGHT / 2 - 6;
  const lanes = Array.from({ length: count }, (_, i): Lane => {
    const laneY = firstLane + i * LANE_HEIGHT;
    const bend = isNarrow
      ? // Down the right side, then back to the middle.
        `C${n(width - 22)} ${n(laneY)} ${n(width - 18)} ${n(top - 14)} ${n(width - 60)} ${n(top - 4)} S${n(x + 30)} ${n(top)} ${n(x)} ${n(top)}`
      : `C${n(x - r - 64)} ${n(laneY)} ${n(x - r - 52)} ${n(top)} ${n(x)} ${n(top)}`;
    return {
      y: laneY,
      x0,
      x1,
      toSpool: `M${n(x1)} ${n(laneY)} ${bend} ${winding(x, y, r)}`,
      thread: `M${n(x0)} ${n(laneY)} L${n(x1)} ${n(laneY)} ${bend}`,
    };
  });

  const done = isNarrow ? { x: width - 20, y } : { x: width - 24, y: y - 34 };
  const dead = isNarrow ? { x: 20, y } : { x: width - 24, y: y + 50 };
  const right = x + r;
  return {
    isNarrow,
    height,
    lanes,
    spool: { x, y, r, winding: `M${n(x)} ${n(top)} ${winding(x, y, r)}` },
    done: {
      ...done,
      path: isNarrow
        ? `M${n(right)} ${n(y)} L${n(done.x)} ${n(y)}`
        : `M${n(right - 4)} ${n(y - 20)} C${n(right + 50)} ${n(y - 34)} ${n(right + 60)} ${n(done.y)} ${n(right + 100)} ${n(done.y)} L${n(done.x)} ${n(done.y)}`,
    },
    dead: {
      ...dead,
      path: isNarrow
        ? `M${n(x - r)} ${n(y)} L${n(dead.x)} ${n(y)}`
        : `M${n(right - 6)} ${n(y + 24)} C${n(right + 40)} ${n(y + 44)} ${n(right + 60)} ${n(dead.y)} ${n(right + 100)} ${n(dead.y)} L${n(dead.x)} ${n(dead.y)}`,
    },
  };
}

/** A point on the winding, `share` of the way in; for the jobs that rest on the spool. */
export function onSpool({ x, y, r }: Geometry['spool'], share: number): { x: number; y: number } {
  const angle = -Math.PI / 2 - share * TURNS * 2 * Math.PI;
  const radius = r * (0.1 + 0.9 * (1 - share));
  return { x: x + radius * Math.cos(angle), y: y + radius * Math.sin(angle) };
}
