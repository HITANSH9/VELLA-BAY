import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { PIER, SUMMIT } from "./layout";
import { makeSignMaterial, type ArtLibrary } from "./textures";
import { terrainHeight } from "./terrain";

/**
 * Landmark set pieces: Pier 21 with its slowly turning wheel, a drifting
 * airship, gulls over the bay, the hillside sign, an observatory and a mast.
 */

export interface AttractionsBuild {
  update(time: number, dt: number): void;
}

const WHEEL_GONDOLA_COLORS = ["#e2603f", "#f1e2c8", "#2c8b8a", "#e0ae4d", "#2c4661", "#d98d8c"];

function beam(a: THREE.Vector3, b: THREE.Vector3, radius: number, material: THREE.Material): THREE.Mesh {
  const delta = b.clone().sub(a);
  const len = delta.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 8), material);
  mesh.position.copy(a).addScaledVector(delta, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  mesh.castShadow = true;
  return mesh;
}

export function buildAttractions(parent: THREE.Object3D, art: ArtLibrary): AttractionsBuild {
  const rnd = (() => {
    let a = 1234567;
    return () => {
      a = (a * 1664525 + 1013904223) >>> 0;
      return a / 4294967296;
    };
  })();

  const cream = new THREE.MeshStandardMaterial({ color: "#f0e6d3", roughness: 0.5, metalness: 0.18, envMapIntensity: 0.9 });
  const steel = new THREE.MeshStandardMaterial({ color: "#2a3136", roughness: 0.42, metalness: 0.7, envMapIntensity: 0.9 });
  const timberDark = new THREE.MeshStandardMaterial({ color: "#6f5239", roughness: 0.9 });
  const accent = new THREE.MeshStandardMaterial({ color: "#d9653c", roughness: 0.5, metalness: 0.25 });
  const redBeacon = new THREE.MeshStandardMaterial({
    color: "#ff5a3d",
    emissive: new THREE.Color("#ff2d15"),
    emissiveIntensity: 2.2,
    roughness: 0.4,
  });
  // These meshes carry no vertex colours of their own.
  const wood = art.city.plank.clone();
  wood.vertexColors = false;

  /* ================================================================ */
  /*  Pier 21                                                         */
  /* ================================================================ */
  const pier = new THREE.Group();
  pier.name = "pier21";
  parent.add(pier);

  const zc = PIER.z;
  const deckLen = PIER.deckX0 - PIER.deckX1; // 136
  const deckMidX = (PIER.deckX0 + PIER.deckX1) / 2;

  // Deck top (planks run across the pier).
  const deckGeo = new THREE.PlaneGeometry(deckLen, PIER.halfW * 2);
  deckGeo.rotateX(-Math.PI / 2);
  {
    const uv = deckGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * ((PIER.halfW * 2) / 4), uv.getX(i) * (deckLen / 4));
    uv.needsUpdate = true;
  }
  const deck = new THREE.Mesh(deckGeo, wood);
  deck.position.set(deckMidX, PIER.deckY + 0.012, zc);
  deck.receiveShadow = true;
  pier.add(deck);

  // Deck underside + fascia.
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 0.36, PIER.halfW * 2), timberDark);
  fascia.position.set(deckMidX, PIER.deckY - 0.17, zc);
  fascia.castShadow = true;
  pier.add(fascia);

  // Ramp from the beach: custom sloped quad.
  {
    const x0 = PIER.rampX0;
    const x1 = PIER.rampX1;
    const y0 = 0.055;
    const y1 = PIER.deckY + 0.012;
    const w = PIER.rampHalfW;
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [x0, y0, zc - w, x1, y1, zc - w, x1, y1, zc + w, x0, y0, zc - w, x1, y1, zc + w, x0, y0, zc + w],
        3,
      ),
    );
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 0, 4.5, 2.3, 4.5, 0, 0, 2.3, 4.5, 2.3, 0], 2));
    g.computeVertexNormals();
    const rampMat = wood.clone();
    rampMat.side = THREE.DoubleSide;
    const ramp = new THREE.Mesh(g, rampMat);
    ramp.receiveShadow = true;
    pier.add(ramp);
  }

  // Support piles reaching into the sea.
  {
    const pileParts: THREE.BufferGeometry[] = [];
    const pilePositions: Array<[number, number]> = [];
    for (let x = PIER.deckX0 - 12; x >= -554; x -= 16) {
      pilePositions.push([x, zc - PIER.halfW + 0.5], [x, zc + PIER.halfW - 0.5]);
    }
    pilePositions.push([PIER.deckX0 - 0.4, zc - PIER.rampHalfW + 0.3], [PIER.deckX0 - 0.4, zc + PIER.rampHalfW - 0.3]);
    for (const [x, z] of pilePositions) {
      const bottom = Math.min(terrainHeight(x, z), PIER.deckY) - 0.4;
      const top = PIER.deckY - 0.05;
      const len = Math.max(1, top - bottom);
      const g = new THREE.CylinderGeometry(0.22, 0.27, len, 7);
      g.translate(x, bottom + len / 2, z);
      g.deleteAttribute("uv");
      pileParts.push(g.toNonIndexed());
    }
    const merged = mergeAll(pileParts);
    const piles = new THREE.Mesh(merged, timberDark);
    piles.castShadow = true;
    pier.add(piles);
  }

  // Railings on both sides.
  {
    const railParts: THREE.BufferGeometry[] = [];
    const addRail = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.translate(x, y, z);
      g.deleteAttribute("uv");
      railParts.push(g.toNonIndexed());
    };
    const xStart = PIER.deckX0 - 0.5;
    const xEnd = PIER.deckX1 + 0.5;
    const railH = 1.05;
    for (const sz of [-1, 1]) {
      const z = zc + sz * (PIER.halfW - 0.14);
      addRail(deckLen + 1.0, 0.08, 0.09, deckMidX, PIER.deckY + railH, z);
      addRail(deckLen + 1.0, 0.06, 0.06, deckMidX, PIER.deckY + railH * 0.55, z);
      for (let x = xStart; x >= xEnd; x -= 6.5) {
        addRail(0.11, railH, 0.11, x, PIER.deckY + railH / 2, z);
      }
    }
    // End rail.
    addRail(0.1, railH, PIER.halfW * 2 - 0.2, PIER.deckX1 + 0.5, PIER.deckY + railH / 2, zc);
    addRail(0.1, 0.08, PIER.halfW * 2 - 0.2, PIER.deckX1 + 0.5, PIER.deckY + railH, zc);
    const rails = new THREE.Mesh(mergeAll(railParts), cream);
    rails.castShadow = true;
    pier.add(rails);

    // A few lamps on the deck.
    for (let x = PIER.deckX0 - 16; x >= -544; x -= 22) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 2.6, 6), steel);
        post.position.set(x, PIER.deckY + 1.3, zc + sz * (PIER.halfW - 0.55));
        pier.add(post);
        const globe = new THREE.Mesh(
          new THREE.SphereGeometry(0.2, 10, 8),
          new THREE.MeshStandardMaterial({ color: "#ffe0ad", emissive: new THREE.Color("#ffb360"), emissiveIntensity: 1.6 }),
        );
        globe.position.set(x, PIER.deckY + 2.72, zc + sz * (PIER.halfW - 0.55));
        pier.add(globe);
      }
    }
  }

  // Entrance arch with sign.
  {
    const archX = PIER.deckX0 - 4;
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.65, 8.2, 0.65, 2, 0.12), cream);
      post.position.set(archX, 4.1, zc + sz * (PIER.halfW - 0.1));
      post.castShadow = true;
      pier.add(post);
    }
    const beamMesh = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.7, 13.6, 2, 0.12), cream);
    beamMesh.position.set(archX, 8.0, zc);
    pier.add(beamMesh);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(11.2, 2.6),
      makeSignMaterial("PIER 21", {
        w: 1024,
        h: 240,
        bg: "#11201d",
        fg: "#f4ead8",
        accent: "#f3a23c",
        sub: "VESPER BEACH",
        border: "#f3a23c",
      }),
    );
    sign.position.set(archX + 0.38, 7.85, zc);
    sign.rotation.y = Math.PI / 2;
    pier.add(sign);
  }

  /* ---------------- Ferris wheel ---------------- */
  const wheelBase = new THREE.Group();
  const wheelX = PIER.wheelX;
  const hubY = PIER.wheelHubY;
  wheelBase.position.set(wheelX, hubY, zc);
  pier.add(wheelBase);

  const R = PIER.wheelRadius;
  const spinner = new THREE.Group();
  wheelBase.add(spinner);

  {
    const parts: THREE.BufferGeometry[] = [];
    const addTorus = (radius: number, tube: number, materialShift = 0) => {
      const g = new THREE.TorusGeometry(radius, tube, 8, 56);
      g.rotateY(Math.PI / 2);
      g.translate(0, materialShift, 0);
      g.deleteAttribute("uv");
      parts.push(g.toNonIndexed());
    };
    addTorus(R, 0.22);
    addTorus(R * 0.74, 0.1);
    addTorus(R * 0.4, 0.08);
    for (let i = 0; i < 12; i++) {
      const g = new THREE.BoxGeometry(0.1, R - 0.2, 0.1);
      g.translate(0, (R - 0.2) / 2, 0);
      g.rotateX((i / 12) * Math.PI * 2);
      g.deleteAttribute("uv");
      parts.push(g.toNonIndexed());
    }
    const wheelMesh = new THREE.Mesh(mergeAll(parts), cream);
    wheelMesh.castShadow = true;
    spinner.add(wheelMesh);

    // Spoke tips (warm bulbs) make the rotation easier to read at distance.
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 8, 6),
        new THREE.MeshStandardMaterial({ color: "#ffe5b8", emissive: new THREE.Color("#ffbd75"), emissiveIntensity: 1.8 }),
      );
      bulb.position.set(0, Math.cos(a) * R, Math.sin(a) * R);
      spinner.add(bulb);
    }
  }

  // Hub + A-frame supports (static).
  {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 7.0, 14), steel);
    axle.rotation.z = Math.PI / 2;
    wheelBase.add(axle);
    const supportTopY = 0.3;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const a = new THREE.Vector3(sx * 2.75, PIER.deckY - hubY, sz * 5.9);
        const b = new THREE.Vector3(sx * 2.75, supportTopY, sz * 0.5);
        wheelBase.add(beam(a, b, 0.19, cream));
      }
    }
    // Cross tie under the hub.
    const tie = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.18, 0.18), steel);
    tie.position.set(0, -3.3, 0);
    wheelBase.add(tie);
  }

  // Gondolas stay upright while the wheel turns behind them.
  const gondolas: THREE.Group[] = [];
  const gondolaGeo = new RoundedBoxGeometry(1.45, 1.2, 1.05, 2, 0.16);
  const hangerGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.95, 6);
  for (let i = 0; i < 12; i++) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: WHEEL_GONDOLA_COLORS[i % WHEEL_GONDOLA_COLORS.length],
      roughness: 0.5,
      metalness: 0.2,
    });
    const cabin = new THREE.Mesh(gondolaGeo, mat);
    cabin.position.y = -1.55;
    cabin.castShadow = true;
    g.add(cabin);
    const hanger = new THREE.Mesh(hangerGeo, steel);
    hanger.position.y = -0.475;
    g.add(hanger);
    wheelBase.add(g);
    gondolas.push(g);
  }

  let wheelAngle = 0.35;

  /* ================================================================ */
  /*  Hillside sign                                                    */
  /* ================================================================ */
  {
    const signX = 60;
    const signZ = -452;
    const h = terrainHeight(signX, signZ);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(116, 30),
      makeSignMaterial("VELA BAY", {
        transparent: true,
        w: 1400,
        h: 360,
        fg: "#f7efe1",
      }),
    );
    sign.position.set(signX, h + 21.5, signZ);
    sign.material.emissiveIntensity = 0.05;
    parent.add(sign);
    // tiny supports tucked behind the letters
    for (let i = -2; i <= 2; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.3, 20, 1.3), cream);
      post.position.set(signX + i * 17, h + 11, signZ - 0.9);
      parent.add(post);
    }
  }

  /* ================================================================ */
  /*  Crestline Observatory + radio mast                               */
  /* ================================================================ */
  {
    const ox = SUMMIT.x - 14;
    const oz = SUMMIT.z - 8;
    const oy = terrainHeight(ox, oz);
    const obs = new THREE.Group();
    obs.position.set(ox, oy, oz);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 9.2, 6, 20), cream);
    base.position.y = 3;
    base.castShadow = true;
    obs.add(base);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(7.6, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: "#ded6c8", roughness: 0.5, metalness: 0.25 }),
    );
    dome.position.y = 6;
    dome.castShadow = true;
    obs.add(dome);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(2.0, 4.6, 9.2), steel);
    slit.position.set(0, 7.3, 1.0);
    slit.rotation.x = -0.35;
    obs.add(slit);
    const entrance = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.0, 0.6), steel);
    entrance.position.set(0, 1.5, 8.55);
    obs.add(entrance);
    parent.add(obs);

    const mx = 330;
    const mz = -505;
    const my = terrainHeight(mx, mz);
    const mast = new THREE.Group();
    mast.position.set(mx, my, mz);
    const poleMat = new THREE.MeshStandardMaterial({ color: "#cfd2d4", roughness: 0.5, metalness: 0.5 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, 56, 8), poleMat);
    pole.position.y = 28;
    mast.add(pole);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(7 - i, 0.22, 0.22), poleMat);
      arm.position.y = 14 + i * 11;
      arm.rotation.y = i * 0.5;
      mast.add(arm);
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.65, 10, 8), redBeacon);
    beacon.position.y = 56.6;
    mast.add(beacon);
    parent.add(mast);
  }

  /* ================================================================ */
  /*  Blimp over the city                                              */
  /* ================================================================ */
  const blimp = new THREE.Group();
  {
    const hullMat = new THREE.MeshStandardMaterial({ color: "#efe5d2", roughness: 0.55, metalness: 0.08 });
    const hullGeo = new THREE.SphereGeometry(1, 28, 18);
    hullGeo.scale(4.7, 4.7, 13.4);
    const hull = new THREE.Mesh(hullGeo, hullMat);
    blimp.add(hull);
    for (const z of [-3.4, 3.4]) {
      const r = 4.7 * Math.sqrt(1 - (z / 13.4) * (z / 13.4));
      const band = new THREE.Mesh(new THREE.TorusGeometry(r + 0.02, 0.34, 8, 36), accent);
      band.position.z = z;
      blimp.add(band);
    }
    for (const sy of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.6, 3.0), accent);
      fin.position.set(0, sy * 4.9, -12.0);
      fin.rotation.y = 0;
      blimp.add(fin);
    }
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 3.0), accent);
      fin.position.set(sx * 4.9, 0, -12.0);
      blimp.add(fin);
    }
    const gondolaMesh = new THREE.Mesh(new RoundedBoxGeometry(2.0, 1.25, 4.6, 2, 0.25), steel);
    gondolaMesh.position.y = -5.35;
    blimp.add(gondolaMesh);
    const signMat = makeSignMaterial("VELA BAY", {
      transparent: true,
      w: 1024,
      h: 256,
      fg: "#c9562f",
    });
    for (const sx of [-1, 1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(12.5, 3.15), signMat);
      sign.position.set(sx * 4.74, 0.35, 0);
      sign.rotation.y = (sx * Math.PI) / 2;
      blimp.add(sign);
    }
    blimp.position.set(-140, 146, 40);
    parent.add(blimp);
  }

  /* ================================================================ */
  /*  Gulls                                                           */
  /* ================================================================ */
  const birds: Array<{ group: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh; phase: number; radius: number; cx: number; cz: number; y: number; speed: number }> = [];
  {
    const wingMat = new THREE.MeshBasicMaterial({ color: 0xf4eee2, side: THREE.DoubleSide, toneMapped: false });
    const wingGeoL = new THREE.PlaneGeometry(0.95, 0.26);
    wingGeoL.rotateX(-Math.PI / 2);
    wingGeoL.translate(0.475, 0, 0);
    const wingGeoR = wingGeoL.clone();
    wingGeoR.translate(-0.95, 0, 0);
    const centers: Array<[number, number, number]> = [
      [-420, 24, 160],
      [-380, 34, 120],
      [-450, 20, 250],
      [-360, 28, 60],
      [-300, 36, 200],
      [-470, 30, 70],
      [-330, 22, -60],
    ];
    centers.forEach(([cx, y, cz], i) => {
      const group = new THREE.Group();
      const wingL = new THREE.Mesh(wingGeoL, wingMat);
      const wingR = new THREE.Mesh(wingGeoR, wingMat);
      group.add(wingL, wingR);
      parent.add(group);
      birds.push({
        group,
        wingL,
        wingR,
        phase: i * 1.37,
        radius: 38 + (i % 3) * 16,
        cx,
        cz,
        y,
        speed: 0.16 + (i % 4) * 0.035,
      });
    });
  }

  return {
    update(time: number, dt: number) {
      // Ferris wheel: one slow revolution roughly every 50 seconds.
      wheelAngle += dt * 0.126;
      spinner.rotation.x = wheelAngle;
      for (let i = 0; i < gondolas.length; i++) {
        const a = wheelAngle + (i * Math.PI * 2) / 12;
        gondolas[i].position.set(0, Math.cos(a) * R, Math.sin(a) * R);
        // keep the cabin's hanger pointing at the wheel centre
        gondolas[i].rotation.x = 0;
      }

      // Blimp.
      const ba = time * 0.015 + 2.1;
      const bx = 110 + Math.cos(ba) * 420;
      const bz = 150 + Math.sin(ba) * 330;
      const by = 142 + Math.sin(time * 0.21) * 2.4;
      blimp.position.set(bx, by, bz);
      blimp.rotation.y = Math.atan2(-Math.sin(ba) * 420, Math.cos(ba) * 330);
      blimp.rotation.z = Math.sin(time * 0.3) * 0.025;

      // Gulls.
      for (const b of birds) {
        const a = time * b.speed + b.phase;
        const x = b.cx + Math.cos(a) * b.radius;
        const z = b.cz + Math.sin(a * 0.83) * b.radius * 0.7;
        const y = b.y + Math.sin(time * 0.7 + b.phase * 2) * 2.6;
        b.group.position.set(x, y, z);
        b.group.rotation.y = Math.atan2(-Math.sin(a) * b.radius, Math.cos(a * 0.83) * b.radius * 0.7 * 0.83) + Math.PI / 2;
        const flap = Math.sin(time * 7 + b.phase * 3) * 0.55;
        b.wingL.rotation.z = flap;
        b.wingR.rotation.z = -flap;
      }
      void rnd;
    },
  };
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += p.attributes.position.count;
  const positions = new Float32Array(total * 3);
  let offset = 0;
  for (const p of parts) {
    const pos = p.attributes.position as THREE.BufferAttribute;
    positions.set(pos.array as Float32Array, offset);
    offset += pos.count * 3;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}
