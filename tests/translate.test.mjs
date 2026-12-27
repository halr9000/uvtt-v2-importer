import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../module/translate.mjs';
let n = 0;
const id = () => String(++n).padStart(16, 'a');
function pack(name, ...floors) {
  return {
    name: name + '.uvtt2z',
    manifest: { campaign_name: name },
    warnings: [],
    maps: floors.map((slug, z) => ({
      entry: { id: slug, slug, name: slug, z_index: -z },
      image: slug,
      width: 1024,
      height: 768,
      geo: { resolution: { grid_size: { x: 64, y: 64 }, units_per_grid: 5 }, geometry: {} },
      entities: { landing_zones: [{ id: slug, is_default: true, coordinates: [1.5, 1.5] }] },
    })),
  };
}
const route = (uri) => ({
  id: 'stairs',
  type: 'teleport',
  trigger_bounds: { shape: 'circle', center: { x: 3, y: 2 }, radius: 0.5 },
  destination: { uri },
});
test('compound stack and peer UUIDs resolve before any writes', () => {
  const a = pack('inn', 'hall', 'cellar'),
    b = pack('hill', 'ridge');
  a.maps[0].entities.events = [route('internal://cellar#cellar')];
  a.maps[1].entities.events = [route('relative://hill.uvtt2z#ridge')];
  const { scenes } = translate([a, b], { id, asset: (_, k) => k });
  assert.equal(scenes.length, 2);
  assert.equal(scenes[0].levels.length, 2);
  const [x, y] = scenes[0].regions.flatMap((r) => r.behaviors).filter((b) => b.type === 'teleportToken');
  assert.equal(
    x.system.destinations[0],
    `Scene.${scenes[0]._id}.Region.${scenes[0].regions.find((r) => r.levels[0] === scenes[0].levels[1]._id && !r.behaviors.length)._id}`,
  );
  assert.equal(y.system.destinations[0], `Scene.${scenes[1]._id}.Region.${scenes[1].regions[0]._id}`);
  assert.deepEqual(scenes[0].regions.find((r) => r.name === 'cellar').elevation, {
    bottom: -10,
    top: -10,
    topInclusive: true,
  });
  assert.ok(scenes.every((s) => s.regions.every((r) => r.visibility === 4)));
  assert.equal(scenes[0].initial.x, 96);
  assert.equal(scenes[0].levels[1].elevation.bottom, -10);
});
test('never silently create a dangling link', () => {
  const a = pack('inn', 'hall');
  a.maps[0].entities.events = [route('relative://missing.gvtt#z')];
  assert.throws(() => translate([a], { id, asset: (_, k) => k }), /missing.gvtt/);
});
test('per-level lighting, spatial sound, weather and inactive door gate', () => {
  const a = pack('inn', 'hall'),
    m = a.maps[0];
  Object.assign(m.entities, {
    lights: [
      {
        position: { x: 2, y: 3, z: 4 },
        bright_radius: 5,
        dim_radius: 15,
        cone: { arc: 90, rotation: 45 },
      },
    ],
    audio: { zones: [{ center: { x: 2, y: 2 }, radius: 5, audio_uri: 'water.ogg' }] },
    emitters: [{ is_global: true, type: 'snow' }],
    events: [
      {
        ...route('internal://hall#hall'),
        portal_dependency: { portal_id: 'hatch', allowed_states: ['open'] },
      },
    ],
  });
  m.geo.geometry.portals = [
    {
      id: 'hatch',
      type: 'door',
      state: 'locked',
      path: [
        { x: 1, y: 2 },
        { x: 2, y: 2 },
      ],
    },
  ];
  const s = translate([a], { id, asset: (_, k) => k }).scenes[0];
  assert.equal(s.lights[0].config.angle, 90);
  assert.equal(s.lights[0].elevation, 4);
  assert.equal(s.sounds[0].path, 'water.ogg');
  assert.equal(s.weather, 'snow');
  assert.equal(s.regions.at(-1).behaviors[0].disabled, true);
});
