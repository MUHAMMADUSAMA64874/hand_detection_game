import * as T from "three";
import { clamp } from "./sky-world.js";
import { headSize } from "./sky-paint.js";

const PI = Math.PI;
const cameraPitch = -Math.atan2(6.1, 22);

// Bake each rigid body into one vertex-coloured draw call. Static scenery needs
// no per-frame matrix walk through the thousands of little grass/stone pieces.
function makeBaker() {
  const forms = {
    block: new T.BoxGeometry(1, 1, 1),
    pebble: new T.DodecahedronGeometry(0.5),
    ball: new T.IcosahedronGeometry(0.5, 1),
    tube: new T.CylinderGeometry(0.5, 0.5, 1, 10),
    disk: new T.CylinderGeometry(0.5, 0.5, 1, 18),
    spire: new T.ConeGeometry(0.5, 1, 6),
    crag: new T.CylinderGeometry(0.5, 0.28, 1, 7),
    column: new T.CylinderGeometry(0.5, 0.17, 1, 7),
  };
  // Palm fronds taper to a tip and are folded along the central vein.
  const leaf = new T.BufferGeometry();
  const spine = [
    [0, 0, 0],
    [0.36, 0.22, 0.12],
    [0.7, 0.18, 0.11],
    [1, -0.13, 0],
  ];
  const leafVerts = [],
    leafFace = [];
  for (const [x, y, z] of spine) leafVerts.push(x, y, 0, x, y - z * 0.9, z, x, y - z * 0.9, -z);
  for (let i = 0; i < 9; i += 3)
    leafFace.push(i, i + 1, i + 3, i + 1, i + 4, i + 3, i, i + 3, i + 2, i + 2, i + 3, i + 5);
  leaf.setAttribute("position", new T.Float32BufferAttribute(leafVerts, 3));
  leaf.setIndex(leafFace);
  forms.leaf = leaf;
  for (const [name, geom] of Object.entries(forms))
    if (geom.index) {
      forms[name] = geom.toNonIndexed();
      geom.dispose();
    }
  const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  function bake(build) {
    const pos = [],
      colors = [];
    const mat = new T.Matrix4(),
      q = new T.Quaternion(),
      tint = new T.Color();
    const v = new T.Vector3(),
      euler = new T.Euler(),
      scale = new T.Vector3();
    function add(shape, color, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
      const p = forms[shape].attributes.position;
      mat.compose(v.set(x, y, z), q.setFromEuler(euler.set(rx, ry, rz, "YXZ")), scale.set(w, h, d));
      tint.setHex(color);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(mat);
        pos.push(v.x, v.y, v.z);
        colors.push(tint.r, tint.g, tint.b);
      }
    }
    build(add, (...args) => add("block", ...args));
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    return new T.Mesh(geometry, material);
  }
  function release() {
    for (const g of Object.values(forms)) g.dispose();
  }
  return { bake, release };
}

function palm(add, x, y, z, size, flip = 1) {
  let tx = x,
    ty = y;
  for (let i = 0; i < 9; i++) {
    const tilt = 0.23 * flip * Math.cos(i * 0.27);
    add(
      "crag",
      i % 2 ? 0xb75932 : 0xcd7130,
      tx,
      ty,
      z,
      size * (0.26 - i * 0.011),
      size * 0.33,
      size * (0.26 - i * 0.011),
      0,
      0,
      tilt,
    );
    tx -= Math.sin(tilt) * 0.275 * size;
    ty += Math.cos(tilt) * 0.26 * size;
  }
  for (let i = 0; i < 11; i++) {
    const w = i % 2 ? 1.95 : 1.5;
    add(
      "leaf",
      [0x22ac61, 0x68c240, 0x80d83b, 0x07916a][i % 4],
      tx,
      ty,
      z,
      w * size,
      w * size,
      w * size * 1.4,
      0,
      i * 2.4,
      i % 2 ? -0.35 : 0.16,
    );
  }
  for (let i = 0; i < 3; i++)
    add(
      "pebble",
      0xaa582a,
      tx + (i - 1) * 0.13 * size,
      ty - (i % 2 ? 0.15 : 0.23) * size,
      z + 0.09,
      0.22 * size,
      0.26 * size,
      0.22 * size,
    );
}

function shrub(add, x, y, z, r) {
  for (let i = 0; i < 6; i++)
    add(
      "leaf",
      i % 3 === 0 ? 0x059568 : i % 3 === 1 ? 0xadf42a : 0x54ca32,
      x,
      y,
      z,
      r,
      r,
      r * 1.45,
      0,
      i * 2.4,
      0.25 + (i % 3) * 0.29,
    );
}
function blossom(add, x, y, z, c) {
  add("block", 0x30873c, x, y + 0.16, z, 0.04, 0.38, 0.04);
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * PI) / 5;
    add("pebble", c, x + 0.1 * Math.cos(a), y + 0.36 + 0.1 * Math.sin(a), z, 0.17, 0.17, 0.09);
  }
  add("pebble", 0xffeb40, x, y + 0.36, z + 0.06, 0.14, 0.14, 0.1);
}

function island(bake, p, i) {
  const mesh = bake((add, box) => {
    const w = p.width;
    // Gold stone rim, soil, and hanging basalt prisms.
    const n = Math.ceil(w / 0.94),
      cell = w / n;
    for (let j = 0; j < n; j++) {
      const x = (j + 0.5) * cell - w / 2;
      const h = (1.25 - (Math.abs(x) / w) * 1.6) * (1.85 + 0.55 * Math.cos(j * 3.47 + i));
      add(
        "column",
        [0x593e61, 0x774660, 0x9e5052][(j + i) % 3],
        x,
        -1.21 - h / 2,
        0,
        cell * 1.49,
        h + 0.36,
        2.87,
        0,
        (j % 2) * 0.2,
      );
      box(
        [0xbc5d40, 0xd07440, 0x9f4d45][j % 3],
        x,
        -0.91,
        0.035,
        cell - 0.018,
        0.66,
        2.97,
        0,
        0,
        Math.sin(i + j) * 0.04,
      );
      box(j % 2 ? 0xff9b44 : 0xe9823d, x, -0.59, 0.02, cell - 0.015, 0.31, 3.03);
      if (j % 3 === 0) {
        box(0xffb454, x - 0.08, -0.89, 1.53, 0.38, 0.145, 0.11, 0, 0, -0.2);
        box(0xf68b42, x + 0.23, -1.08, 1.53, 0.16, 0.12, 0.1, 0, 0, 0.08);
      }
      if ((i + j) % 3 === 1) {
        box(0x1c794c, x, -0.76, 1.62, 0.045, 1.12, 0.04);
        for (let h = 0; h < 6; h++)
          add(
            "pebble",
            h % 2 ? 0x48bb39 : 0x259842,
            x + 0.07 * (h % 2 ? 1 : -1),
            -0.45 - h * 0.2,
            1.65,
            0.21,
            0.31,
            0.13,
            0,
            0,
            h % 2 ? -0.53 : 0.53,
          );
      }
    }
    box(0x117842, 0, -0.32, 0, w, 0.32, 3.15);
    box(0x59b22e, 0, -0.18, 0, w, 0.21, 3.25);
    box(0x9be739, 0, -0.062, 0, w, 0.125, 3.25);
    for (let j = 0; j < n * 2; j++) {
      const x = ((j + 0.5) * cell) / 2 - w / 2,
        dh = 0.08 * (1 + Math.sin(i * 2 + j * 3));
      box(j % 3 ? 0x80d526 : 0x73c82e, x, -0.19 - dh / 2, 1.62, cell * 0.51, 0.14 + dh, 0.08);
      box(0xcefc45, x, -0.062, 1.645, cell * 0.51, 0.125, 0.065);
      if (j % 2 === 0) box(0xabea47, x, 0.009, 0.75 * Math.sin(i + j), 0.48, 0.01, 0.13);
      if ((j + i) % 4 === 0 || j === 1) shrub(add, x, 0.025, -1.26, 0.61 + 0.25 * (j % 3));
      if (j !== 0 && j < 2 * n - 3 && (j + i) % 5 === 1)
        blossom(add, x, 0.015, 1.29, [0xff4886, 0xfffffe, 0xff7f21][j % 3]);
    }
    for (let j = 0; j < 3; j++) {
      const x = (j * 0.37 + 0.09) * w - w / 2;
      add("pebble", 0x499938, x, 0.12, -1.39, 0.85, 0.67, 0.61);
    }
    if (i % 3 !== 1) palm(add, -w * 0.31, 0, -1.43, i % 2 ? 1.31 : 1.51, i % 2 ? -1 : 1);
    // Two little ivory chevrons in the grass mark the launch edge.
    if (p.kind !== "finish")
      for (let j = 0; j < 2; j++)
        for (let k of [-1, 1])
          box(0xf6ffb1, w / 2 - 0.52 - j * 0.32, 0.019, 0.95 + k * 0.142, 0.1, 0.02, 0.39, 0, -k * 0.55, 0);
    if (p.kind === "flag" || p.kind === "finish") {
      add("tube", 0x22516f, 0, 1.34, -0.72, 0.096, 2.68, 0.096);
      add("ball", 0xffbd19, 0, 2.73, -0.72, 0.23, 0.23, 0.23);
      if (p.kind === "finish") {
        for (let j = 0; j < 6; j++)
          for (let k = 0; k < 4; k++)
            box((j + k) % 2 ? 0xfffaf0 : 0x142b4c, 0.14 + 0.26 * j, 1.71 + k * 0.26, -0.72, 0.26, 0.26, 0.04);
        for (let k = 0; k < 3; k++)
          box(0xffb420, 0, 0.09 + 0.16 * k, -0.74, 1.8 - 0.36 * k, 0.16, 1.25 - 0.25 * k);
        palm(add, w * 0.39, 0, -1, 1.25, -1);
      }
    }
  });
  mesh.position.set(p.mid, p.y, 0);
  return mesh;
}

function addPilot(bake, avatar) {
  const rig = new T.Group(),
    limbs = [],
    scarf = [];
  const dark = 0x132744,
    blue = 0x1d57e9,
    ice = 0x55f7ff,
    shell = 0xfff6cf;
  const body = bake((add, box) => {
    box(0xff771e, 0, 0.62, 0, 0.58, 0.59, 0.42);
    box(0xffa632, 0, 0.68, 0.22, 0.35, 0.32, 0.036);
    box(dark, 0, 0.43, 0, 0.62, 0.13, 0.46);
    box(0xffc425, 0, 0.43, 0.245, 0.18, 0.12, 0.04);
    for (let i = 0; i < 3; i++) box(shell, 0, 0.74 - i * 0.1, 0.249, 0.075, 0.057, 0.027);
    box(0xf33532, 0, 0.88, 0.015, 0.77, 0.2, 0.57);
    box(0xff6951, 0, 0.94, 0.015, 0.77, 0.06, 0.59);
    if (avatar) return;
    const skin = 0xffc184,
      hair = 0x652b25;
    box(skin, 0, 1.4, -0.014, 1.055, 0.97, 0.941);
    box(0x442032, 0, 1.68, -0.17, 1.176, 0.716, 0.82);
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.395;
      add(
        "spire",
        i % 2 ? hair : 0x813629,
        0.49 * Math.sin(a),
        1.78 + 0.22 * Math.cos(a),
        -0.14,
        0.463,
        0.72,
        0.82,
        -0.54,
        0,
        -a,
      );
    }
    for (const sign of [-1, 1]) {
      box(skin, sign * 0.551, 1.259, 0.01, 0.156, 0.26, 0.21);
      box(hair, sign * 0.501, 1.668, 0.2, 0.176, 0.558, 0.516, 0, 0, sign * -0.08);
      box(0x301932, sign * 0.603, 1.808, -0.04, 0.086, 0.18, 0.718);
      box(0xc8baaf, sign * 0.65, 1.806, 0.01, 0.038, 0.22, 0.235);
      box(0xffffff, sign * 0.222, 1.382, 0.467, 0.255, 0.306, 0.049);
      box(0x442435, sign * 0.216, 1.364, 0.499, 0.153, 0.26, 0.021);
      box(0xfffdfa, sign * 0.224 - 0.032, 1.408, 0.514, 0.064, 0.065, 0.018);
      box(0xff8848, sign * 0.322, 1.17, 0.472, 0.109, 0.049, 0.022);
      box(0x5e2c26, sign * 0.241, 1.588, 0.494, 0.287, 0.069, 0.074, 0, 0, sign * 0.19);
    }
    box(0x4e2134, 0, 1.113, 0.47, 0.294, 0.124, 0.06);
    box(shell, 0, 1.161, 0.509, 0.246, 0.035, 0.02);
    box(0xe64859, 0, 1.074, 0.506, 0.156, 0.041, 0.02);
    box(0xfc9858, 0, 1.261, 0.49, 0.102, 0.08, 0.079);
    box(0x432138, 0, 1.902, 0.22, 1.18, 0.192, 0.47);
    for (const dir of [-1, 1]) {
      box(0x102966, dir * 0.313, 1.933, 0.359, 0.574, 0.424, 0.35, 0, 0, dir * -0.103);
      box(blue, dir * 0.313, 1.948, 0.53, 0.527, 0.386, 0.066, 0, 0, dir * -0.103);
      box(0x2dc9ff, dir * 0.313, 1.948, 0.574, 0.402, 0.264, 0.058, 0, 0, dir * -0.103);
      box(ice, dir * 0.313 - 0.057, 1.958, 0.612, 0.097, 0.282, 0.016, 0, 0, -0.4);
    }
  });
  rig.add(body);
  // A separate joint keeps the head upright as the suit turns and squashes.
  const mount = new T.Group();
  mount.add(rig);
  let head;
  if (avatar) {
    // Wrap the illustration around the brow and cheeks. A rounded volume
    // behind it turns with the pilot instead of a rectangular photo frame.
    const map = new T.CanvasTexture(avatar);
    map.colorSpace = T.SRGBColorSpace;
    const dome = new T.PlaneGeometry(headSize, headSize, 16, 16);
    const pos = dome.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i);
      pos.setZ(i, 0.105 - 0.48 * x * x - 0.32 * y * y);
    }
    dome.computeVertexNormals();
    head = new T.Mesh(dome, new T.MeshBasicMaterial({ map, alphaTest: 0.4, alphaToCoverage: true }));
    head.add(bake((add) => add("ball", 0x251f38, 0, 0.015, -0.25, 0.88, 0.93, 0.55)));
    mount.add(head);
  }
  for (const dir of [-1, 1]) {
    const arm = bake((add, box) => {
      box(0xff9228, 0, -0.134, 0, 0.228, 0.39, 0.287);
      box(shell, 0, -0.34, 0, 0.24, 0.12, 0.28);
      box(0xffb973, 0, -0.445, 0, 0.242, 0.19, 0.302);
    });
    arm.position.set(dir * 0.376, 0.791, 0);
    rig.add(arm);
    const leg = bake((add, box) => {
      box(0xf6751d, 0, -0.11, 0, 0.213, 0.27, 0.31);
      box(dark, 0, -0.27, 0.045, 0.276, 0.21, 0.39);
      box(0x854531, 0, -0.33, 0.06, 0.289, 0.072, 0.393);
    });
    leg.position.set(dir * 0.167, 0.376, 0);
    rig.add(leg);
    limbs.push({ dir, arm, leg });
  }
  for (let i = 0; i < 4; i++) {
    const band = bake((add, box) => box(i % 2 ? 0xf73835 : 0xe6272c, 0, 0, 0, 0.29, 0.164, 0.096));
    rig.add(band);
    scarf.push(band);
  }
  return {
    rig: mount,
    animate(h, t) {
      const v = Math.min(1, Math.abs(h.vx) / 6),
        wave = h.ground ? Math.sin(h.gait) * v : 0.85;
      const bob = h.ground ? 0.072 * Math.abs(wave) + Math.sin(t * 4) * 0.019 : 0;
      mount.position.set(h.x, h.y + bob, 0);
      rig.visible = !h.flash || Math.sin(t * 37) > -0.29;
      rig.rotation.y = h.face * (0.23 + v * 0.23);
      rig.rotation.z = h.face * (-v * 0.065 + clamp(h.vy * 0.009, -0.09, 0.08));
      rig.scale.set(1 + h.squash * 0.56, 1 - h.squash, 1);
      if (head) {
        // Aim toward the inclined camera. Turn a little with the direction
        // of travel, without ever flipping or stretching the player's face.
        const lean = rig.rotation.z;
        head.position.set(-lean * 1.55 + h.face * 0.045, 1.55 - h.squash * 0.9, 0.37);
        head.rotation.set(cameraPitch, h.face * (0.12 + v * 0.16), lean * 0.56);
        head.material.color.setHex(rig.visible ? 0xffffff : 0xffc5b3);
        rig.visible = true;
      }
      for (const { dir, arm, leg } of limbs) {
        leg.rotation.z = dir * wave * 0.92;
        leg.rotation.x = -dir * wave * 0.75;
        arm.rotation.z = h.ground ? dir * 0.18 - wave * 0.7 * dir : dir * 1.95;
        arm.rotation.x = dir * wave * 0.68;
      }
      for (let i = 0; i < 4; i++) {
        scarf[i].position.set(
          -h.face * (0.45 + i * 0.23),
          0.86 + Math.sin(t * 12 - i * 0.95) * 0.065 - i * 0.08 * (1 - v),
          -0.29,
        );
        scarf[i].rotation.z = h.face * (Math.cos(t * 12 - i * 0.95) * 0.25 + 0.35 * (1 - v));
      }
    },
  };
}

function buildObjects(s, bake, hasPortrait) {
  const marker = bake((add, box) => {
    add("disk", 0xde6413, 0, 0, 0, 0.71, 0.17, 0.71, PI / 2);
    add("disk", 0xffd32d, 0, 0, 0, 0.674, 0.191, 0.674, PI / 2);
    add("disk", 0xffa20a, 0, 0, 0, 0.51, 0.204, 0.51, PI / 2);
    for (const side of [-1, 1]) box(0xfff888, 0, 0, 0.11 * side, 0.209, 0.209, 0.026, 0, 0, PI * 0.25);
    box(0xffffbc, -0.142, 0.256, 0.105, 0.134, 0.049, 0.025, 0, 0, 0.535);
  });
  const bug = bake((add, box) => {
    for (const sign of [-1, 1]) {
      add("pebble", 0x5a3064, sign * 0.27, 0.095, 0, 0.37, 0.22, 0.48);
      add("spire", 0xffc43b, sign * 0.285, 0.828, -0.01, 0.231, 0.404, 0.273, 0, 0, sign * -0.37);
    }
    add("ball", 0xff3659, 0, 0.47, 0, 1.16, 0.814, 0.9);
    for (const sign of [-1, 1]) {
      add("ball", 0xffffff, sign * 0.18, 0.522, 0.375, 0.329, 0.381, 0.237);
      add("ball", 0x2a163f, sign * 0.18 - 0.045, 0.518, 0.471, 0.151, 0.186, 0.112);
      box(0x561939, sign * 0.19, 0.708, 0.434, 0.336, 0.084, 0.147, 0, 0, sign * 0.28);
      add("spire", 0xfae7ab, sign * 0.08, 0.285, 0.43, 0.125, 0.195, 0.146, PI);
    }
  });
  const islands = s.islands.map((p, i) => island(bake, p, i));
  const flags = s.islands.flatMap((p) => {
    if (p.kind !== "flag") return [];
    const flag = bake((a, b) => {
      b(0xffffff, 0, 0, 0, 1.1, 0.75, 0.06);
      b(0xffbb00, 0, 0, 0.042, 0.39, 0.39, 0.04, 0, 0, PI / 4);
    });
    flag.position.set(p.mid + 0.6, p.y + 2.19, -0.71);
    flag.material = new T.MeshLambertMaterial({ vertexColors: true });
    return [{ mesh: flag, p }];
  });
  const bugs = s.bugs.map((b, i) => (i ? bug.clone() : bug));
  const coins = s.coins.map((c, i) => (i ? marker.clone() : marker));
  const shadow = new T.Mesh(
    new T.CircleGeometry(0.535, 16),
    new T.MeshBasicMaterial({
      color: 0x265633,
      opacity: 0.35,
      transparent: true,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -PI / 2;
  const debris = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial(), 96);
  debris.frustumCulled = false;
  const matrix = new T.Object3D(),
    shade = new T.Color();
  return {
    islands,
    bugs,
    coins,
    shadow,
    debris,
    flags,
    animate(v) {
      const h = s.hero,
        t = s.elapsed;
      const ground = s.islands.find((p) => p.left < h.x && p.right > h.x && p.y <= h.y + 0.01);
      shadow.visible = !!ground;
      if (ground) {
        const size = clamp(1 - (h.y - ground.y) * 0.22, 0.32, 1);
        shadow.position.set(h.x, ground.y + 0.034, 0);
        shadow.scale.set(size, size * 0.68, 1);
      }
      for (const { mesh, p } of flags) {
        mesh.material.color.setHex(p.mid <= s.islands[s.atFlag].mid ? 0x1ceade : 0xff435f);
        mesh.rotation.y = Math.cos(t * 3 + p.mid) * 0.15;
      }
      for (const [i, mesh] of islands.entries()) {
        const a = s.islands[i];
        mesh.visible = Math.abs(a.mid - v.cx) < (v.width + a.width) * 0.5 + 3.5;
      }
      for (const [i, mesh] of coins.entries()) {
        const c = s.coins[i];
        mesh.visible = !c.got && Math.abs(c.x - v.cx) < v.width * 0.5 + 1;
        if (!mesh.visible) continue;
        mesh.position.set(c.x, c.y + Math.sin(t * 4 + c.x) * 0.09, 0.05);
        mesh.rotation.y = t * 2.9 + c.x * 0.4;
      }
      for (const [i, mesh] of bugs.entries()) {
        const b = s.bugs[i];
        mesh.visible = !b.gone && Math.abs(b.x - v.cx) < v.width * 0.5 + 1;
        if (!mesh.visible) continue;
        mesh.position.set(b.x, b.y, 0);
        mesh.scale.y = 1 + Math.sin(t * 8 + b.x) * 0.096;
        mesh.rotation.y = clamp((h.x - b.x) * 0.09, -0.5, 0.5);
      }
      debris.count = s.particles.length;
      for (let i = 0; i < s.particles.length; i++) {
        const q = s.particles[i];
        matrix.position.set(q.x, q.y, q.z - (hasPortrait ? 1.15 : 0));
        matrix.scale.setScalar(Math.min(0.11, q.life * 0.55));
        matrix.rotation.set(q.vy, t * 7, q.vx);
        matrix.updateMatrix();
        debris.setMatrixAt(i, matrix.matrix);
        debris.setColorAt(i, shade.setHex(q.color));
      }
      if (debris.count) {
        debris.instanceMatrix.needsUpdate = true;
        debris.instanceColor.needsUpdate = true;
      }
    },
  };
}

export function worldView(canvas, sky, avatar, s, gl, options) {
  const renderer = new T.WebGLRenderer({ canvas, context: gl, ...options });
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-8, 8, 5, -5, 0.1, 100);
  const baker = makeBaker(),
    pilot = addPilot(baker.bake, avatar);
  const objects = buildObjects(s, baker.bake, !!avatar);
  camera.rotation.x = cameraPitch;
  baker.release();
  const background = new T.CanvasTexture(sky);
  background.colorSpace = T.SRGBColorSpace;
  background.wrapS = T.RepeatWrapping;
  scene.background = background;
  const key = new T.DirectionalLight(0xfff5e2, 2.44);
  key.position.set(5, 8, 6);
  const rim = new T.DirectionalLight(0x9aeaff, 1.16);
  rim.position.set(-4, 3, -4);
  scene.add(key, rim, new T.HemisphereLight(0xffffff, 0xc6b5ff, 2.05));
  scene.add(
    pilot.rig,
    ...objects.islands,
    ...objects.coins,
    ...objects.bugs,
    objects.shadow,
    objects.debris,
    ...objects.flags.map((x) => x.mesh),
  );
  return {
    render(s, v) {
      if (canvas.width !== v.w || canvas.height !== v.h) renderer.setSize(v.w, v.h, false);
      if (camera.right !== v.width / 2 || camera.top !== v.height / 2) {
        camera.left = -v.width / 2;
        camera.right = v.width / 2;
        camera.top = v.height / 2;
        camera.bottom = -v.height / 2;
        camera.updateProjectionMatrix();
        background.repeat.set(((v.width / v.height) * sky.height) / sky.width, 1);
      }
      const cy = v.cy;
      camera.position.set(v.cx, cy + 6.1, 22);
      background.offset.x = 0.13 + s.cx * 0.009;
      objects.animate(v);
      pilot.animate(s.hero, s.elapsed);
      renderer.render(scene, camera);
    },
    dispose() {
      const resources = new Set([background]);
      scene.traverse((o) => {
        if (o.isInstancedMesh) resources.add(o);
        if (o.geometry) resources.add(o.geometry);
        if (o.material) resources.add(o.material);
        if (o.material?.map) resources.add(o.material.map);
      });
      for (const r of resources) r.dispose();
      renderer.dispose();
    },
  };
}
