import { HIGHWAY, RoadPath, XS, ZS } from "./layout";

/**
 * Street races. Each is a course along the city's own streets (or round the
 * coast highway): rivals are ordinary traffic cars put on the course, and
 * the purse goes to whoever reaches the end first.
 */
export interface RaceDef {
  id: string;
  name: string;
  purse: number;
  rivals: number;
  /** Top speed the rivals aim for, m/s, before the director bands it to the chase. */
  rivalSpeed: number;
  path: RoadPath;
  startX: number;
  startZ: number;
}

/** A rectangular lap around city blocks, corners rounded like the junction mouths. */
function lap(ix0: number, iz0: number, ix1: number, iz1: number): RoadPath {
  const x0 = XS[ix0], x1 = XS[ix1], z0 = ZS[iz0], z1 = ZS[iz1];
  return new RoadPath([[x0, z0], [x1, z0, 15], [x1, z1, 15], [x0, z1, 15], [x0, z0]], 8);
}

function race(id: string, name: string, purse: number, rivals: number, rivalSpeed: number, path: RoadPath): RaceDef {
  const at0 = path.at(0);
  return { id, name, purse, rivals, rivalSpeed, path, startX: at0.x, startZ: at0.z };
}

export const RACES: RaceDef[] = [
  race("boardwalk", "Boardwalk Blitz", 400, 1, 27, lap(0, 1, 2, 5)),
  race("downtown", "Downtown Dash", 750, 2, 29, lap(3, 1, 5, 5)),
  race("canal", "Canal Circuit", 1300, 3, 30, lap(4, 2, 8, 6)),
  race("coast", "Coast Loop", 3000, 3, 31, HIGHWAY),
];
