// Parchment sheet for Alder's Hollow — thin, slightly curled, aged edges, ink runes.
// Units: metres, +Y up, front +Z, origin at bottom centre. Max side 0.20 m.
export default async function build({ THREE, addon }) {
  const { mergeGeometries } = await addon("utils/BufferGeometryUtils.js");

  const W = 0.20;
  const D = 0.15;
  const SEG_X = 20;
  const SEG_Z = 16;

  const smooth = (t) => {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  };

  // Height of the sheet at normalized coordinates u, v in [-1, 1].
  const heightAt = (u, v) => {
    const base = 0.005 * u * u + 0.0035 * v * v;
    const corner = 0.018 * smooth((u + v - 0.55) / 0.9);
    const wave = 0.0018 * Math.sin(u * 3.1) * Math.sin(v * 2.4);
    return base + corner + wave;
  };

  // Sample the sheet first so the lowest point sits on y = 0.
  let minY = Infinity;
  for (let iz = 0; iz <= SEG_Z; iz += 1) {
    for (let ix = 0; ix <= SEG_X; ix += 1) {
      const u = (ix / SEG_X) * 2 - 1;
      const v = (iz / SEG_Z) * 2 - 1;
      minY = Math.min(minY, heightAt(u, v));
    }
  }

  const positions = [];
  const colors = [];
  const indices = [];
  const base = new THREE.Color("#dcc79a");
  const edge = new THREE.Color("#9a7444");
  const stain = new THREE.Color("#bfa06a");
  const tmp = new THREE.Color();

  for (let iz = 0; iz <= SEG_Z; iz += 1) {
    for (let ix = 0; ix <= SEG_X; ix += 1) {
      const u = (ix / SEG_X) * 2 - 1;
      const v = (iz / SEG_Z) * 2 - 1;
      positions.push((u * W) / 2, heightAt(u, v) - minY, (v * D) / 2);

      const edgeFactor = Math.pow(Math.max(Math.abs(u), Math.abs(v)), 3.2);
      const mottle =
        0.5 + 0.5 * Math.sin(u * 5.3 + 1.2) * Math.cos(v * 4.1 - 0.7);
      tmp.copy(base).lerp(stain, mottle * 0.24).lerp(edge, Math.min(1, edgeFactor));
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let iz = 0; iz < SEG_Z; iz += 1) {
    for (let ix = 0; ix < SEG_X; ix += 1) {
      const a = iz * (SEG_X + 1) + ix;
      const b = a + 1;
      const c = a + (SEG_X + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const sheetGeo = new THREE.BufferGeometry();
  sheetGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  sheetGeo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  sheetGeo.setIndex(indices);
  sheetGeo.computeVertexNormals();

  const parchmentMat = new THREE.MeshStandardMaterial({
    name: "Parchment",
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const sheet = new THREE.Mesh(sheetGeo, parchmentMat);
  sheet.name = "ParchmentSheet";

  // Ink strokes: simple angular runes and a few writing lines, slightly above the sheet.
  const inkMat = new THREE.MeshStandardMaterial({
    name: "Ink",
    color: 0x3b2a1a,
    roughness: 0.9,
    metalness: 0,
  });

  const surfaceY = (x, z) => heightAt((x / W) * 2, (z / D) * 2) - minY;
  const strokes = [];
  const addStroke = (x1, z1, x2, z2, width = 0.0032) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) return;
    const geo = new THREE.BoxGeometry(len, 0.0007, width);
    const mx = (x1 + x2) / 2;
    const mz = (z1 + z2) / 2;
    const my = surfaceY(mx, mz) + 0.0011;
    const angle = -Math.atan2(dz, dx);
    const matrix = new THREE.Matrix4()
      .makeRotationY(angle)
      .setPosition(mx, my, mz);
    geo.applyMatrix4(matrix);
    strokes.push(geo);
  };

  // Five runes across the upper half.
  const runeZ = -0.032;
  const runeXs = [-0.068, -0.034, 0, 0.034, 0.068];
  const h = 0.016;
  // Rune 1: vertical with a branch.
  addStroke(runeXs[0], runeZ - h / 2, runeXs[0], runeZ + h / 2);
  addStroke(runeXs[0], runeZ - h / 2, runeXs[0] + 0.008, runeZ - h / 4);
  // Rune 2: X.
  addStroke(runeXs[1] - 0.006, runeZ - h / 2, runeXs[1] + 0.006, runeZ + h / 2);
  addStroke(runeXs[1] + 0.006, runeZ - h / 2, runeXs[1] - 0.006, runeZ + h / 2);
  // Rune 3: diamond.
  addStroke(runeXs[2], runeZ - h / 2, runeXs[2] + 0.007, runeZ);
  addStroke(runeXs[2] + 0.007, runeZ, runeXs[2], runeZ + h / 2);
  addStroke(runeXs[2], runeZ + h / 2, runeXs[2] - 0.007, runeZ);
  addStroke(runeXs[2] - 0.007, runeZ, runeXs[2], runeZ - h / 2);
  // Rune 4: vertical with two arms.
  addStroke(runeXs[3], runeZ - h / 2, runeXs[3], runeZ + h / 2);
  addStroke(runeXs[3], runeZ - h / 4, runeXs[3] + 0.007, runeZ - h / 2);
  addStroke(runeXs[3], runeZ + h / 4, runeXs[3] + 0.007, runeZ + h / 2);
  // Rune 5: zigzag.
  addStroke(runeXs[4] - 0.006, runeZ - h / 2, runeXs[4] + 0.006, runeZ - h / 6);
  addStroke(runeXs[4] + 0.006, runeZ - h / 6, runeXs[4] - 0.006, runeZ + h / 6);
  addStroke(runeXs[4] - 0.006, runeZ + h / 6, runeXs[4] + 0.006, runeZ + h / 2);

  // Three writing lines below the runes.
  const lineRows = [
    { z: 0.006, x1: -0.07, x2: 0.066 },
    { z: 0.022, x1: -0.07, x2: 0.052 },
    { z: 0.038, x1: -0.07, x2: 0.03 },
  ];
  for (const row of lineRows) {
    addStroke(row.x1, row.z, row.x2, row.z, 0.0024);
  }

  const inkGeo = mergeGeometries(strokes, false);
  const ink = new THREE.Mesh(inkGeo, inkMat);
  ink.name = "InkRunes";

  const group = new THREE.Group();
  group.name = "ParchmentPaper";
  group.add(sheet, ink);
  return group;
}
