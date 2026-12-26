import * as THREE from "three";
import { HIGHWAY, SKYLINE, RoadPath, XS, ZS } from "./layout";
import { groundY } from "./terrain";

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

/** The coast highway from Ocean Drive, then the hairpins up Skyline Road to the observatory. */
function summitRun(): RoadPath {
  const pts: Array<[number, number]> = [];
  const sJ = HIGHWAY.near(-180, -352)?.s ?? 0;
  for (let s = 0; s < sJ; s += 24) {
    const p = HIGHWAY.at(s);
    pts.push([p.x, p.z]);
  }
  pts.push([-180, -352]);
  for (let s = 12; s < SKYLINE.length; s += 12) {
    const p = SKYLINE.at(s);
    pts.push([p.x, p.z]);
  }
  const end = SKYLINE.at(SKYLINE.length);
  pts.push([end.x, end.z]);
  return new RoadPath(pts, 5);
}

export const RACES: RaceDef[] = [
  race("boardwalk", "Boardwalk Blitz", 400, 1, 27, lap(0, 1, 2, 5)),
  race("downtown", "Downtown Dash", 750, 2, 29, lap(3, 1, 5, 5)),
  race("canal", "Canal Circuit", 1300, 3, 30, lap(4, 2, 8, 6)),
  race("coast", "Coast Loop", 3000, 3, 31, HIGHWAY),
  race("southside", "Southside Circuit", 1800, 3, 30, lap(0, 6, 3, 8)),
  race("summit", "Summit Run", 1600, 2, 25, summitRun()),
];

/** Checkered strips painted across the road at every race's start line (and the highway finish). */
export function buildRaceMarks(): THREE.Group {
  const g = new THREE.Group();
  g.name = "race-marks";
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 48;
  const ctx = cv.getContext("2d");
  if (!ctx) return g;
  const sq = 16;
  for (let y = 0; y < cv.height / sq; y++) {
    for (let x = 0; x < cv.width / sq; x++) {
      ctx.fillStyle = (x + y) % 2 ? "#14161a" : "#e8e6df";
      ctx.fillRect(x * sq, y * sq, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 });
  const geo = new THREE.PlaneGeometry(13, 2.4);
  geo.rotateX(-Math.PI / 2);
  const mark = (path: RoadPath, s: number): void => {
    const at = path.at(s);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(at.x, groundY(at.x, at.z) + 0.04, at.z);
    m.rotation.y = Math.atan2(at.dz, at.dx);
    m.receiveShadow = true;
    g.add(m);
  };
  for (const def of RACES) mark(def.path, 0);
  mark(HIGHWAY, HIGHWAY.length);
  return g;
}
