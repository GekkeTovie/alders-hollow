import * as THREE from "three";
import type { LocationBuilder, WorldCtx } from "./WorldProps";
import { addBox, addCone, addCyl, addDisc, addIco, addShadow, buildInteriorExterior } from "./WorldProps";

/**
 * Placeholder-low-poly voor de zes nieuwe locaties plus de vijverbank.
 * De TRELLIS-sessie levert later GLB's; zolang die ontbreken (of als het
 * manifest ontbreekt) tonen deze builders de wereld in de bestaande stijl.
 */

const buildNightMarket: LocationBuilder = (ctx: WorldCtx) => {
  const g = new THREE.Group();
  const wood = ctx.lam("#4A3528");
  const woodDark = ctx.lam("#2E211A");
  const woodLight = ctx.lam("#6B4C33");
  const cloth = ctx.lam("#3A3048");
  const clothStripe = ctx.lam("#7A4E36");
  const brass = ctx.lam("#C8934A");
  const warm = ctx.basic("#FFD489");
  const crate = ctx.lam("#55402E");

  addShadow(g, ctx, 0, 0.4, 3.4, 2.6, 0.34);
  // Stalende muren/balie.
  addBox(g, 4.0, 1.15, 1.2, wood, 0, 0.62, 0.55);
  addBox(g, 4.24, 0.14, 1.42, woodLight, 0, 1.26, 0.55);
  addBox(g, 3.5, 0.72, 0.1, woodDark, 0, 0.6, 1.18);
  for (let i = 0; i < 3; i += 1) {
    addBox(g, 0.85, 0.35, 0.06, ctx.lam("#5A4230"), -1.15 + i * 1.15, 0.62, 1.24);
  }
  // Vier palen met zeil.
  for (const px of [-1.95, 1.95]) {
    for (const pz of [-0.55, 1.1]) {
      addBox(g, 0.16, 3.0, 0.16, woodDark, px, 1.5, pz);
    }
  }
  // Schuin gestreept zeil in twee instanced banen, zodat de wind het doek laat wapperen.
  const canopyEven = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), cloth, 4);
  const canopyOdd = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), clothStripe, 4);
  canopyEven.name = "market-canopy-even";
  canopyOdd.name = "market-canopy-odd";
  const canopyDummy = new THREE.Object3D();
  let evenIndex = 0;
  let oddIndex = 0;
  for (let i = 0; i < 8; i += 1) {
    const mesh = i % 2 === 0 ? canopyEven : canopyOdd;
    const index = i % 2 === 0 ? evenIndex++ : oddIndex++;
    canopyDummy.position.set(-2.05 + i * 0.585, 3.16, 0.38);
    canopyDummy.rotation.set(0.2, 0, 0);
    canopyDummy.scale.set(0.585, 0.09, 2.35);
    canopyDummy.updateMatrix();
    mesh.setMatrixAt(index, canopyDummy.matrix);
  }
  for (const mesh of [canopyEven, canopyOdd]) {
    mesh.instanceMatrix.needsUpdate = true;
    g.add(mesh);
    ctx.windEntries.push({
      mesh,
      base: Float32Array.from(mesh.instanceMatrix.array as Float32Array),
      sway: 0.038,
    });
  }
  addBox(g, 4.3, 0.16, 0.16, woodDark, 0, 3.34, -0.68);
  addBox(g, 4.3, 0.1, 0.1, wood, 0, 2.86, 1.36);
  // Hanglantaarns aan het zeil.
  for (const lx of [-1.3, 0, 1.3]) {
    addCyl(g, 0.018, 0.018, 0.34, 4, woodDark, lx, 2.66, 1.32);
    addBox(g, 0.24, 0.28, 0.24, warm, lx, 2.4, 1.32);
    addCone(g, 0.2, 0.14, 4, woodDark, lx, 2.63, 1.32, { ry: Math.PI / 4 });
    ctx.addGlow(g, ctx.palette.lantern_glow, 2.3, lx, 2.42, 1.42, 0.46, 1);
  }
  // Waar: kratten, potten, flessen.
  addBox(g, 0.8, 0.62, 0.72, crate, -1.35, 0.31, 1.7, { ry: 0.14 });
  addBox(g, 0.86, 0.09, 0.78, woodDark, -1.35, 0.65, 1.7, { ry: 0.14 });
  addBox(g, 0.72, 0.52, 0.66, crate, 1.32, 0.26, 1.76, { ry: -0.2 });
  addBox(g, 0.78, 0.08, 0.72, woodDark, 1.32, 0.55, 1.76, { ry: -0.2 });
  for (let i = 0; i < 4; i += 1) {
    addCyl(g, 0.09, 0.11, 0.26, 7, ctx.lam(["#8A4B3F", "#4E7A78", "#D49B54", "#6E5B8A"][i]!), -1.45 + i * 0.98, 1.46, 0.52);
  }
  for (let i = 0; i < 3; i += 1) {
    addCyl(g, 0.06, 0.075, 0.34, 6, ctx.lam(["#5E8B84", "#B0703E", "#7A5E96"][i]!), 0.95 + i * 0.22, 1.52, 0.34);
    addCyl(g, 0.03, 0.04, 0.12, 5, brass, 0.95 + i * 0.22, 1.74, 0.34);
  }
  // Uithangbord zonder tekst.
  addBox(g, 0.1, 1.7, 0.1, woodDark, -2.32, 0.86, 1.35);
  addBox(g, 0.9, 0.42, 0.08, woodLight, -2.32, 1.82, 1.35);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 5, 12), brass);
  ring.position.set(-2.32, 1.82, 1.4);
  g.add(ring);
  // Krukje.
  addCyl(g, 0.3, 0.34, 0.12, 8, wood, 2.5, 0.55, 0.9);
  addCyl(g, 0.26, 0.3, 0.5, 8, woodDark, 2.5, 0.26, 0.9);
  return g;
};

/** Lokale hoogte van het brugdek boven de holder, na de 2,5x schaal. */
export const OLD_BRIDGE_DECK_TOP_LOCAL = 0.44 * 2.5;

const buildOldBridge: LocationBuilder = (ctx: WorldCtx) => {
  const g = new THREE.Group();
  const stone = ctx.lam("#585C63");
  const stoneDark = ctx.lam("#3A3E46");
  const stoneLight = ctx.lam("#74746F");
  const moss = ctx.lam("#3D5A48");
  const brass = ctx.lam("#C8934A");

  // Dek loopt lokaal langs de Z-as (van zuid naar noord), lengte 6.4, breedte 2.9.
  const deckLen = 6.4;
  const deckW = 2.9;
  addBox(g, deckW, 0.28, deckLen, stone, 0, 0.2, 0);
  addBox(g, deckW + 0.24, 0.12, deckLen + 0.1, stoneLight, 0, 0.38, 0);
  for (let i = 0; i < 7; i += 1) {
    addBox(g, deckW - 0.3, 0.045, 0.08, stoneDark, 0, 0.45, -deckLen / 2 + 0.5 + i * 0.9);
  }
  // Lage balustrades met pijlers.
  for (const side of [-1, 1]) {
    addBox(g, 0.34, 0.82, deckLen, stoneDark, side * (deckW / 2 - 0.1), 0.82, 0);
    addBox(g, 0.46, 0.16, deckLen + 0.1, stoneLight, side * (deckW / 2 - 0.1), 1.28, 0);
    for (const pz of [-2.6, -0.9, 0.9, 2.6]) {
      addBox(g, 0.58, 1.5, 0.58, stone, side * (deckW / 2 - 0.08), 0.86, pz);
      addBox(g, 0.7, 0.16, 0.7, stoneLight, side * (deckW / 2 - 0.08), 1.68, pz);
      addBox(g, 0.22, 0.3, 0.04, moss, side * (deckW / 2 - 0.08) - side * 0.24, 0.75, pz + 0.12);
    }
  }
  // Bogen onder het dek (donkere schaduwvormen).
  for (const pz of [-1.9, 1.9]) {
    addBox(g, deckW - 0.7, 0.7, 0.9, stoneDark, 0, -0.28, pz);
  }
  addBox(g, 1.5, 0.9, 1.2, stoneDark, 0, -0.35, 0);
  // Koperen plaatje op de middenpijler.
  addBox(g, 0.38, 0.26, 0.05, brass, deckW / 2 - 0.08, 1.05, 0);
  // Lantaarnpalen op de hoeken (alleen glow, geen extra pointlight).
  for (const [lx, lz] of [
    [-deckW / 2 + 0.08, -2.9],
    [deckW / 2 - 0.08, 2.9],
  ] as const) {
    addCyl(g, 0.06, 0.08, 1.9, 6, stoneDark, lx, 2.4, lz);
    addBox(g, 0.24, 0.28, 0.24, ctx.basic("#FFD489"), lx, 3.48, lz);
    addCone(g, 0.22, 0.16, 4, stoneDark, lx, 3.72, lz, { ry: Math.PI / 4 });
    ctx.addGlow(g, ctx.palette.lantern_glow, 2.4, lx, 3.48, lz, 0.5, 1);
  }
  g.scale.setScalar(2.5);
  return g;
};

const buildKitchenGarden: LocationBuilder = (ctx: WorldCtx) => {
  const g = new THREE.Group();
  const wood = ctx.lam("#5A4130");
  const woodDark = ctx.lam("#3A2A20");
  const soil = ctx.lam("#2C231C");
  const green = ctx.lam("#3E6552");
  const greenLight = ctx.lam("#5C8762");
  const carrot = ctx.lam("#C97A3C");
  const cabbage = ctx.lam("#7FA86E");
  const pumpkin = ctx.lam("#C68A44");
  const basketMat = ctx.lam("#A9854F");

  addShadow(g, ctx, 0, 0.4, 4.2, 3.2, 0.3);
  // Drie verhoogde moestuinbedden.
  const beds: [number, number, number][] = [
    [-1.35, -0.95, 0], [1.25, -0.95, 0.05], [-0.15, 1.05, -0.04],
  ];
  beds.forEach(([bx, bz, rot], bedIndex) => {
    const bed = new THREE.Group();
    bed.position.set(bx, 0, bz);
    bed.rotation.y = rot;
    g.add(bed);
    addBox(bed, 2.35, 0.42, 1.3, wood, 0, 0.21, 0);
    addBox(bed, 2.15, 0.12, 1.1, soil, 0, 0.46, 0);
    addBox(bed, 2.45, 0.08, 1.4, woodDark, 0, 0.44, 0);
    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        const px = -0.78 + col * 0.52;
        const pz = -0.26 + row * 0.52;
        if (bedIndex === 0) {
          // Wortels met loof.
          addCone(bed, 0.1, 0.26, 5, carrot, px, 0.56, pz);
          addCone(bed, 0.06, 0.24, 4, greenLight, px, 0.76, pz);
          addCone(bed, 0.055, 0.2, 4, green, px + 0.07, 0.74, pz - 0.05);
        } else if (bedIndex === 1) {
          // Kolen.
          addIco(bed, 0.17, 1, cabbage, px, 0.63, pz, 1.05, 0.9, 1.05);
          addIco(bed, 0.1, 0, green, px - 0.13, 0.62, pz + 0.05, 1.2, 0.7, 1);
        } else {
          // Pompoenen en kruiden.
          if (col % 2 === 0) {
            addIco(bed, 0.2, 1, pumpkin, px, 0.64, pz, 1.15, 0.82, 1.1);
          } else {
            for (let k = 0; k < 3; k += 1) {
              addCone(bed, 0.045, 0.3, 4, greenLight, px - 0.08 + k * 0.08, 0.66, pz + (k % 2) * 0.05);
            }
          }
        }
      }
    }
  });
  // Broodmand en wateremmer bij de rand.
  addCyl(g, 0.42, 0.34, 0.34, 8, basketMat, 2.75, 0.17, 1.15);
  addCyl(g, 0.36, 0.36, 0.06, 8, woodDark, 2.75, 0.36, 1.15);
  for (let i = 0; i < 3; i += 1) {
    addIco(g, 0.16, 1, ctx.lam("#C9975A"), 2.62 + i * 0.14, 0.44, 1.12 + (i % 2) * 0.1, 1.3, 0.75, 1);
  }
  addCyl(g, 0.26, 0.3, 0.48, 8, ctx.lam("#5C6B75"), 2.55, 0.24, 0.2);
  addCyl(g, 0.31, 0.31, 0.05, 8, ctx.lam("#303C44"), 2.55, 0.48, 0.2);
  // Laag hekje aan de voorzijde.
  for (let i = 0; i < 5; i += 1) {
    addBox(g, 0.12, 0.95, 0.12, woodDark, -2.6 + i * 1.05, 0.48, 2.35);
  }
  addBox(g, 4.4, 0.1, 0.08, wood, -0.5, 0.78, 2.35);
  addBox(g, 4.4, 0.09, 0.08, wood, -0.5, 0.44, 2.35);
  return g;
};

const buildArchive: LocationBuilder = (ctx) =>
  buildInteriorExterior(ctx, {
    buildingId: "archive",
    wall: "#3A2B23",
    trim: "#5C4333",
    roof: "#2C2E43",
    glow: "#FFC66B",
    roofStyle: "gable",
    woodFrame: true,
  });

const buildWatchtower: LocationBuilder = (ctx) =>
  buildInteriorExterior(ctx, {
    buildingId: "watchtower",
    wall: "#5A4130",
    trim: "#73553A",
    roof: "#2C2E43",
    glow: "#FFD489",
    roofStyle: "hip",
    woodFrame: true,
  });

const buildDarkGroveGate: LocationBuilder = (ctx: WorldCtx) => {
  const g = new THREE.Group();
  const stone = ctx.lam("#3E4249");
  const stoneDark = ctx.lam("#2B2E34");
  const wood = ctx.lam("#3B2C24");
  const vine = ctx.lam("#38513F");
  const leafDark = ctx.lam("#1F2E2A");
  const leafMid = ctx.lam("#2B3F37");
  const glow = ctx.basic("#7FD6C0");
  const rng = (() => {
    let s = 0xd47c;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();

  addShadow(g, ctx, 0, 0.3, 3.6, 2.8, 0.42);
  // Twee ruwe stenen palen en een houten latei.
  for (const side of [-1, 1]) {
    addBox(g, 0.9, 2.9, 0.9, stone, side * 1.35, 1.45, -0.3, { ry: side * 0.08 });
    addBox(g, 1.08, 0.32, 1.08, stoneDark, side * 1.35, 0.16, -0.3);
    addBox(g, 1.02, 0.26, 1.02, stoneDark, side * 1.35, 2.98, -0.3);
    addBox(g, 0.26, 0.7, 0.06, vine, side * 1.35 - side * 0.3, 1.7, 0.16, { rz: side * 0.1 });
  }
  addBox(g, 3.6, 0.4, 0.7, wood, 0, 3.28, -0.3);
  addBox(g, 3.9, 0.14, 0.86, stoneDark, 0, 3.52, -0.3);
  // Hangende slinger van klimop.
  for (let i = 0; i < 7; i += 1) {
    const vx = -1.35 + i * 0.45;
    addBox(g, 0.14, 0.5 + (i % 3) * 0.28, 0.08, vine, vx, 3.05 - (i % 2) * 0.16, 0.1);
  }
  // Donkere bomen en struiken achter de poort.
  for (let i = 0; i < 7; i += 1) {
    const tx = -2.6 + rng() * 5.2;
    const tz = -1.4 - rng() * 1.6;
    const th = 2.4 + rng() * 1.6;
    addCyl(g, 0.16, 0.26, th * 0.55, 5, ctx.lam("#2A211C"), tx, th * 0.275, tz);
    addCone(g, 1.0 + rng() * 0.35, th * 0.6, 6, leafDark, tx, th * 0.72, tz);
    addCone(g, 0.7 + rng() * 0.25, th * 0.5, 6, leafMid, tx, th * 0.98, tz);
    addCone(g, 1.25, 0.6, 6, leafDark, tx + 0.1, th * 0.46, tz + 0.1);
  }
  // Gloeiende paddenstoelen en twee paar ogen in het donker.
  for (const [sx, sz] of [[-1.9, 0.4], [1.7, 0.5], [0.5, -0.9]] as const) {
    addCyl(g, 0.035, 0.05, 0.2, 5, ctx.lam("#D8CFB8"), sx, 0.1, sz);
    addCone(g, 0.15, 0.16, 6, glow, sx, 0.27, sz);
    ctx.addGlow(g, "#7FD6C0", 1.1, sx, 0.28, sz, 0.35, 1);
  }
  for (const [ex, ez] of [[-0.8, -1.5], [0.7, -1.7]] as const) {
    addIco(g, 0.055, 0, glow, ex - 0.12, 1.3, ez);
    addIco(g, 0.055, 0, glow, ex + 0.12, 1.3, ez);
  }
  return g;
};

/** Vijverbank: riet, stenen en lelies rond de waterzone (het water zelf tekent TownWorld). */
const buildPondBank: LocationBuilder = (ctx: WorldCtx) => {
  const g = new THREE.Group();
  const reedMat = ctx.lam("#3F5B48");
  const cattailMat = ctx.lam("#5A3E2B");
  const lilyMat = ctx.lam("#3E6552");
  const rockMat = ctx.lam("#343A44");
  const rng = (() => {
    let s = 0x51f0a1;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();

  const reedGeometry = new THREE.CylinderGeometry(0.02, 0.032, 1.15, 4);
  const reeds = new THREE.InstancedMesh(reedGeometry, reedMat, 38);
  const cattails = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.055, 0.26, 5), cattailMat, 16);
  const dummy = new THREE.Object3D();
  let ci = 0;
  for (let i = 0; i < 38; i += 1) {
    const angle = (i / 38) * Math.PI * 2;
    const rx = 3.52 + (rng() - 0.5) * 0.34;
    const rz = 1.86 + (rng() - 0.5) * 0.28;
    const x = Math.cos(angle) * rx;
    const z = Math.sin(angle) * rz;
    const h = 0.7 + rng() * 0.65;
    dummy.position.set(x, 0.1 + h * 0.55, z);
    dummy.rotation.set((rng() - 0.5) * 0.25, rng() * Math.PI, (rng() - 0.5) * 0.22);
    dummy.scale.set(0.8 + rng() * 0.5, h, 0.8 + rng() * 0.5);
    dummy.updateMatrix();
    reeds.setMatrixAt(i, dummy.matrix);
    if (i % 2 === 0 && ci < 16) {
      dummy.position.set(x, 0.1 + h * 1.02, z);
      dummy.rotation.set(0, 0, (rng() - 0.5) * 0.25);
      dummy.scale.setScalar(0.85 + rng() * 0.4);
      dummy.updateMatrix();
      cattails.setMatrixAt(ci, dummy.matrix);
      ci += 1;
    }
  }
  reeds.instanceMatrix.needsUpdate = true;
  cattails.count = ci;
  cattails.instanceMatrix.needsUpdate = true;
  g.add(reeds, cattails);
  ctx.windEntries.push(
    { mesh: reeds, base: Float32Array.from(reeds.instanceMatrix.array as Float32Array), sway: 0.045 },
    { mesh: cattails, base: Float32Array.from(cattails.instanceMatrix.array as Float32Array), sway: 0.06 },
  );

  for (const [rx, rz, rs] of [
    [-3.7, 0.5, 0.62], [3.6, 0.35, 0.72], [-2.5, -1.95, 0.48], [2.6, -1.8, 0.55], [3.25, -1.25, 0.36],
  ] as const) {
    addIco(g, rs, 0, rockMat, rx, 0.16 + rs * 0.25, rz, 1.15, 0.72, 1.0);
  }
  // Leliebladen op het wateroppervlak.
  for (const [lx, lz, ls] of [
    [-1.4, 0.5, 0.5], [1.0, -0.55, 0.44], [1.7, 0.7, 0.35], [-0.55, -0.8, 0.38],
  ] as const) {
    addDisc(g, ls, 10, lilyMat, lx, 0.115, lz, 1, 0.82);
    if (ls > 0.42) addIco(g, 0.075, 0, ctx.lam("#E7D8BF"), lx + 0.1, 0.18, lz, 1.1, 0.6, 1.1);
  }
  g.scale.setScalar(2.5);
  return g;
};

const buildMuseumNewsstand: LocationBuilder = (ctx: WorldCtx) => {
  const g = new THREE.Group();
  const stone = ctx.lam("#4B4A50");
  const stoneDark = ctx.lam("#303138");
  const wood = ctx.lam("#4A3528");
  const woodDark = ctx.lam("#2E211A");
  const woodLight = ctx.lam("#6B4C33");
  const brass = ctx.lam("#C8934A");
  const warm = ctx.basic("#FFD489");
  const paper = ctx.lam("#D9CEB6");

  addShadow(g, ctx, 0, 0.4, 4.0, 3.0, 0.34);
  // Klein stenen museumgebouw met lichte vitrine.
  addBox(g, 2.5, 2.0, 1.3, stone, -0.85, 1.0, -0.45);
  addBox(g, 2.7, 0.16, 1.5, stoneDark, -0.85, 2.08, -0.45);
  addBox(g, 1.2, 0.95, 0.08, warm, -0.85, 1.25, 0.22);
  addBox(g, 1.36, 0.1, 0.14, woodDark, -0.85, 0.76, 0.22);
  addBox(g, 0.06, 1.0, 0.12, woodLight, -0.85, 1.25, 0.24);
  addBox(g, 0.7, 0.16, 0.06, brass, -0.85, 1.86, 0.24);
  // Krantenkraam met luifel aan de rechterkant.
  addBox(g, 1.7, 1.1, 0.9, wood, 1.35, 0.55, 0.35);
  addBox(g, 1.86, 0.12, 1.04, woodLight, 1.35, 1.16, 0.35);
  for (const px of [0.55, 2.15]) {
    addBox(g, 0.12, 2.2, 0.12, woodDark, px, 1.1, 0.3);
    addBox(g, 0.12, 2.2, 0.12, woodDark, px, 1.1, -0.35);
  }
  for (let i = 0; i < 5; i += 1) {
    addBox(g, 0.34, 0.07, 1.15, i % 2 === 0 ? ctx.lam("#3A3048") : ctx.lam("#7A4E36"), 0.72 + i * 0.32, 2.24, -0.02, { rx: 0.16 });
  }
  for (let i = 0; i < 4; i += 1) {
    addBox(g, 0.28, 0.04, 0.42, paper, 0.78 + i * 0.3, 1.24, 0.45, { ry: 0.12 * (i - 1.5) });
  }
  // Prikbord met papieren.
  addBox(g, 1.35, 1.0, 0.1, woodDark, -1.05, 1.45, 1.28);
  addBox(g, 1.18, 0.84, 0.04, ctx.lam("#8C7A5C"), -1.05, 1.45, 1.34);
  for (const [px, py] of [[-1.35, 1.62], [-0.95, 1.55], [-1.2, 1.22], [-0.72, 1.28]] as const) {
    addBox(g, 0.3, 0.26, 0.02, paper, px, py, 1.37, { ry: 0.06 });
  }
  for (const px of [-1.55, -0.55]) addBox(g, 0.1, 1.95, 0.1, woodDark, px, 0.98, 1.28);
  // Kleine radio in de kraam.
  addBox(g, 0.34, 0.26, 0.22, brass, 1.7, 1.36, 0.55);
  addCyl(g, 0.02, 0.02, 0.42, 4, woodDark, 1.58, 1.66, 0.55);
  ctx.addGlow(g, ctx.palette.lantern_glow, 2.1, -0.85, 1.35, 0.3, 0.42, 1);
  return g;
};

const buildSmithy: LocationBuilder = (ctx) => {
  const g = new THREE.Group();
  const stone = ctx.lam("#4A4440");
  const stoneDark = ctx.lam("#2F2B2A");
  const wood = ctx.lam("#5A4030");
  const metal = ctx.lam("#6E6258");
  addBox(g, 4.4, 2.6, 3.4, stone, 0, 1.3, -0.6);
  addBox(g, 4.6, 0.25, 3.6, stoneDark, 0, 2.72, -0.6);
  addBox(g, 1.1, 2.8, 1.1, stoneDark, 1.25, 4.0, -1.2);
  addBox(g, 1.4, 0.22, 1.4, stone, 1.25, 5.45, -1.2);
  addBox(g, 1.5, 2.0, 0.18, ctx.lam("#141218"), 0, 1.0, 1.14);
  addBox(g, 1.9, 0.24, 0.34, wood, 0, 2.2, 1.16);
  addBox(g, 0.7, 0.35, 0.42, metal, -2.7, 0.55, 1.6);
  addBox(g, 0.95, 0.18, 0.55, metal, -2.7, 0.82, 1.6);
  addBox(g, 0.5, 0.45, 0.5, wood, -2.7, 0.22, 1.6);
  addBox(g, 0.26, 0.9, 0.26, wood, 2.7, 0.45, 1.65);
  addBox(g, 0.6, 0.14, 0.24, metal, 2.7, 0.96, 1.65);
  ctx.addGlow(g, ctx.palette.lantern_glow, 2.3, 1.25, 1.35, 0.55, 0.6, 1.2);
  ctx.addGlow(g, "#FF7A2E", 2.0, -0.2, 1.3, 0.4, 2.2, 1.1);
  return g;
};

export const EXTRA_BUILDERS: Record<string, LocationBuilder> = {
  micro_museum_and_newsstand: buildMuseumNewsstand,
  night_market_stall_with_canopy: buildNightMarket,
  old_stone_pond_bridge: buildOldBridge,
  vegetable_garden_beds_basket: buildKitchenGarden,
  archive_bookshelf_cabinet: buildArchive,
  wooden_watchtower: buildWatchtower,
  dark_grove_gate: buildDarkGroveGate,
  reflective_dark_pond_with_reeds: buildPondBank,
  stone_forge_with_warm_chimney: buildSmithy,
};
