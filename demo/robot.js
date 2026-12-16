import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { unwrap } from './atlases.js';

// Survey unit 07. Painted panels share the three baked atlases. Joints, metal,
// seals and lenses are deliberately untextured (but still occlude the panels).
export function robot(uv) {
  const root = new T.Group();
  const material = (color, roughness = .48, metalness = .07) =>
    new T.MeshStandardMaterial({ color, roughness, metalness });
  const paint = material(0xffffff, .4), white = material(0xf3f1e6, .35);
  const black = material(0x24282b), rubber = material(0x181c21, .75);
  const steel = material(0x92989b, .34, .69), orange = material(0xff5514, .36);
  const screen = new T.MeshBasicMaterial();
  const light = new T.MeshBasicMaterial({ color: 0x9bfffb });
  const half = Math.PI / 2;

  function group(parent, x, y, z) {
    const g = new T.Group();
    g.position.set(x, y, z); parent.add(g);
    return g;
  }
  function part(parent, geometry, mat, x, y, z, region, charts) {
    const m = new T.Mesh(geometry, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = !mat.isMeshBasicMaterial;
    parent.add(m);
    if (charts) {
      unwrap(geometry, charts);
      m.name = charts[0];
      uv.add(m, region);
    }
    return m;
  }
  const panel = (front, side = front, top = side, back = side) => [side, side, top, top, front, back];
  function box(parent, mat, x, y, z, w, h, d, r, region, charts) {
    const geo = new RoundedBoxGeometry(w, h, d, r > .15 ? 6 : 3, r);
    return part(parent, geo, mat, x, y, z, region, charts);
  }
  function disk(parent, mat, x, y, z, r, h, axis = 'y', region, charts) {
    let geo = new T.CylinderGeometry(r, r, h, r > .15 ? 56 : 24);
    if (charts) geo = geo.toNonIndexed();
    const m = part(parent, geo, mat, x, y, z, region, charts);
    if (axis === 'x') m.rotation.z = -half;
    if (axis === 'z') m.rotation.x = half;
    return m;
  }
  function bolt(parent, x, y, z, radius) {
    disk(parent, black, x, y, z, radius, .026, 'z');
    disk(parent, steel, x, y, z + .012, radius*.7, .02, 'z');
    box(parent, black, x, y, z + .023, radius*.92, .009, .005, .002).rotation.z = .62;
  }

  const head = group(root, 0, 4.11, .035);
  head.rotation.y = -.095;
  head.rotation.z = .048;
  box(head, paint, 0, 0, 0, 2.34, 1.66, 1.73, .56, 'Head', panel('brow','shell','dome','helmet'));
  box(head, rubber, 0, 0, -.46, 2.188, 1.533, .924, .438);
  // Shallow extrusions with generous radii round the corners of the visor.
  function face(mat, z, w, h, depth, radius, charts) {
    const m = box(head, mat, 0, .014, z, w, h, 2 * radius, radius, 'Head', charts);
    m.scale.z = depth / (2 * radius);
  }
  face(rubber, .768, 2.246, 1.276, .388, .39);
  face(black, .842, 2.174, 1.198, .31, .376);
  face(screen, .932, 2.078, 1.085, .23, .335, panel('display', 'trim'));
  box(head, black, 0, -.706, .815, .51, .069, .055, .027);
  for (const s of [-1, 1]) {
    disk(head, rubber, s*1.15, -.04, .03, .507, .18, 'x');
    disk(head, steel, s*1.24, -.04, .03, .442, .076, 'x');
    disk(head, orange, s*1.31, -.04, .03, .422, .144, 'x');
    disk(head, paint, s*1.391, -.04, .03, .412, .021, 'x', 'Head', ['ear','ear','ear']);
    box(head, steel, s*1.179, -.02, .57, .033, .283, .034, .015);
    for (let i = 0; i < 3; i++) box(head, white, s*(.071 + i*.064), -.706, .844, .023, .037, .008, .003);
  }
  const aerial = group(head, .94, .496, -.19);
  aerial.rotation.z = -.23;
  disk(aerial, rubber, 0, .142, 0, .119, .199);
  disk(aerial, steel, 0, .247, 0, .087, .045);
  disk(aerial, black, 0, .498, 0, .035, .489);
  box(aerial, orange, 0, .818, 0, .13, .249, .13, .064);
  disk(aerial, white, 0, .789, 0, .0655, .043);

  const body = group(root, 0, 2.447, 0);
  disk(body, black, 0, .796, 0, .484, .269);
  disk(body, steel, 0, .787, 0, .515, .063);
  box(body, orange, 0, .04, -.692, 1.92, 1.58, .698, .157);
  box(body, paint, 0, .02, -.878, 1.76, 1.457, .421, .132, 'Body', panel('pack'));
  box(body, black, 0, 0, -.18, 1.83, 1.29, .722, .242);
  box(body, paint, 0, .005, .074, 1.752, 1.452, 1.186, .289, 'Body', panel('chest','side','trim'));
  for (const s of [-1, 1]) {
    box(body, rubber, s*.77, .119, -.315, .063, 1.319, .105, .025);
    box(body, steel, s*.456, .571, .646, .15, .12, .039, .016);
    bolt(body, s*.456, .571, .668, .041);
    box(body, black, s*.89, .04, -.956, .135, .531, .148, .043);
  }
  box(body, rubber, 0, -.765, 0, 1.355, .305, .889, .108);
  box(body, steel, 0, -.796, 0, .579, .214, .945, .059);
  box(body, black, 0, -.796, .472, .487, .139, .053, .03);
  box(body, light, 0, -.797, .499, .258, .028, .005, .001);

  for (const s of [-1, 1]) {
    const arm = group(root, s*1.093, 2.767, 0);
    arm.rotation.z = s*.209;
    arm.rotation.x = -.104;
    disk(arm, black, 0, -.087, 0, .353, .427, 'x');
    box(arm, paint, s*.053, 0, 0, .574, .688, .866, .188, 'Body', panel('shoulder'));
    disk(arm, rubber, 0, -.49, 0, .221, .427);
    for (let i=0; i<3; i++) disk(arm, i === 1 ? steel : black, 0, -.377-i*.095, 0, .245, .049);
    const hand = group(arm, 0, -.582, .004);
    hand.rotation.x = s > 0 ? -.33 : -.151;
    hand.rotation.z = -s*.171;
    hand.rotation.y = .156;
    box(hand, paint, 0, -.254, 0, .595, .532, .712, .12, 'Hands', panel('cuff','arm','wrist'));
    disk(hand, black, 0, -.569, 0, .238, .173);
    box(hand, paint, 0, -.883, .032, .613, .62, .688, .134, 'Hands', panel('glove','cuff','wrist','palm'));
    for (let i=-1; i<=1; i++) {
      const x = i*.187;
      box(hand, rubber, x, -1.247, .047, .173, .292, .536, .081);
      box(hand, steel, x, -1.245, .289, .117, .115, .063, .03);
    }
    box(hand, rubber, -s*.306, -.988, .217, .218, .341, .313, .106).rotation.z = s*.588;
    bolt(hand, -s*.316, -.969, .368, .067);
    const leg = group(root, s*.463, 1.54, -.017);
    leg.rotation.y = s*.114;
    disk(leg, rubber, 0, -.433, 0, .317, .904);
    box(leg, paint, 0, -.176, 0, .69, .491, .836, .141, 'Body', panel('thigh','trim'));
    disk(leg, steel, 0, -.445, 0, .351, .072);
    box(leg, paint, 0, -.704, 0, .761, .499, .861, .154, 'Body', panel('shin','thigh'));
    box(leg, paint, 0, -.537, .393, .533, .296, .198, .091, 'Body', panel('knee'));
    box(leg, rubber, 0, -1.167, .151, .861, .674, 1.184, .189);
    box(leg, paint, 0, -1.149, .156, .91, .505, 1.326, .175, 'Body', panel('boot','boot','shin'));
    box(leg, paint, 0, -1.422, .148, .927, .221, 1.327, .08, 'Body', panel('sole'));
    for (const x of [-.294, 0, .294]) box(leg, black, x, -1.483, .798, .184, .115, .068, .031);
    bolt(leg, s*.309, -1.14, .806, .043);
  }
  return root;
}
