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

// ---------------------------------------------------------------- gap regression tests
import { MOD } from '../module/identity.mjs';
const mod = (doc) => doc.flags[MOD];

function stackPack(floors, extra = {}) {
  const assets = extra.assets ?? ['map'];
  return {
    name: 'stack.uvtt2z',
    manifest: { campaign_name: 'stack', ...(extra.manifest ?? {}) },
    warnings: [],
    assets: new Map(assets.map((k) => [k, {}])),
    maps: floors.map((f, i) => ({
      entry: { id: f.slug, slug: f.slug, name: f.name ?? f.slug, z_index: f.z ?? -i },
      image: 'map',
      width: 640,
      height: 640,
      geo: {
        resolution: { grid_size: { x: 64, y: 64 }, units_per_grid: 5, ...(f.resolution ?? {}) },
        geometry: f.geometry ?? {},
      },
      entities: {
        landing_zones: [{ id: `${f.slug}_lz`, is_default: i === 0, coordinates: [1.5, 1.5] }],
        ...(f.entities ?? {}),
      },
    })),
  };
}
const circle = (x, y, radius = 0.5) => ({ shape: 'circle', center: { x, y }, radius });
const travelEvent = (extra = {}) => ({
  id: 'ev',
  type: 'teleport',
  trigger_bounds: circle(3, 2),
  destination: { uri: 'internal://hall#hall_lz' },
  ...extra,
});
const build = (floors, extra = {}) =>
  translate([stackPack(floors, extra)], { id, asset: (_, k) => k, ...(extra.options ?? {}) });
const eventRegion = (scene, evId) => scene.regions.find((r) => mod(r).sourceId === evId);

test('disables travel routes that cannot honestly fire', () => {
  const cases = [
    [{ conditions: { is_active: false } }, /inactive/],
    [{ visibility: 'hidden' }, /hidden region/],
    [{ conditions: { key_item_required: 'vault' } }, /vault/],
    [{ conditions: { allowed_modes: ['flying'] } }, /flying/],
  ];
  for (const [extra, reason] of cases) {
    const p = stackPack([{ slug: 'hall', entities: { events: [travelEvent(extra)] } }]);
    const { scenes, warnings } = translate([p], { id, asset: (_, k) => k });
    const region = eventRegion(scenes[0], 'ev');
    const travel = region.behaviors.find((b) => b.type === 'teleportToken');
    assert.equal(travel.disabled, true, JSON.stringify(extra));
    assert.equal(mod(travel).staticDisabled, true);
    assert.match(mod(travel).staticReason, reason);
    assert.match(warnings.join(' '), /Travel route is disabled/);
  }
  // gm_only stays visible to the GM and still travels; walking stays enabled with a warning.
  const gm = build([{ slug: 'hall', entities: { events: [travelEvent({ visibility: 'gm_only' })] } }]);
  assert.equal(eventRegion(gm.scenes[0], 'ev').visibility, 1);
  assert.equal(eventRegion(gm.scenes[0], 'ev').behaviors[0].disabled, false);
  const modes = build([
    { slug: 'hall', entities: { events: [travelEvent({ conditions: { allowed_modes: ['walking', 'flying'] } })] } },
  ]);
  assert.equal(eventRegion(modes.scenes[0], 'ev').behaviors[0].disabled, false);
  assert.match(modes.warnings.join(' '), /Movement-mode filter was not applied/);
});

test('shows a lock message only while the door gate is closed', () => {
  const portal = (state) => ({
    id: 'hatch',
    type: 'door',
    state,
    path: [
      { type: 'move', x: 1, y: 2 },
      { type: 'line', x: 2, y: 2 },
    ],
  });
  const p = (state) =>
    stackPack([
      {
        slug: 'hall',
        geometry: { portals: [portal(state)] },
        entities: {
          events: [
            travelEvent({
              portal_dependency: {
                portal_id: 'hatch',
                allowed_states: ['open'],
                lock_feedback_message: 'The hatch is shut.',
              },
            }),
          ],
        },
      },
    ]);
  const closed = translate([p('closed')], { id, asset: (_, k) => k }).scenes[0];
  const [travel, message] = eventRegion(closed, 'ev').behaviors;
  assert.equal(travel.type, 'teleportToken');
  assert.equal(travel.disabled, true);
  assert.equal(message.type, 'displayScrollingText');
  assert.equal(message.disabled, false);
  assert.deepEqual(message.system, {
    events: ['tokenAnimateIn'],
    text: 'The hatch is shut.',
    color: '#ffffff',
    visibility: 1,
    once: false,
  });
  assert.equal(mod(message).lockMessage, true);
  assert.equal(mod(message).gate.allowed[0], 'open');
  const open = translate([p('open')], { id, asset: (_, k) => k }).scenes[0];
  const [travelOpen, messageOpen] = eventRegion(open, 'ev').behaviors;
  assert.equal(travelOpen.disabled, false);
  assert.equal(messageOpen.disabled, true);
});

test('maps trap and switch actions onto Foundry region behaviors', () => {
  const p = stackPack([
    {
      slug: 'hall',
      entities: {
        events: [
          travelEvent({ id: 'route' }),
          {
            id: 'plate',
            type: 'trap',
            trigger_bounds: circle(2, 2),
            sync_id: 'pair-1',
            actions: [
              { target_id: 'route', action_type: 'set_property', property: 'is_active', value: false },
              { target_id: 'wall_a', action_type: 'set_property', property: 'visibility', value: 'visible' },
            ],
          },
          {
            id: 'lever',
            type: 'trigger',
            trigger_bounds: circle(4, 4),
            actions: [
              { target_id: 'route', action_type: 'trigger_event', property: 'active', value: true },
              { target_id: 'plate', action_type: 'trigger_event', property: 'active', value: false },
            ],
          },
        ],
      },
    },
  ]);
  const { scenes, warnings } = translate([p], { id, asset: (_, k) => k });
  const s = scenes[0];
  const travel = eventRegion(s, 'route').behaviors[0];
  const plate = eventRegion(s, 'plate');
  const lever = eventRegion(s, 'lever');
  assert.equal(plate.behaviors[0].type, 'pauseGame');
  assert.equal(plate.behaviors[0].disabled, false);
  const [plateToggle] = plate.behaviors.slice(1);
  assert.equal(plateToggle.type, 'toggleBehavior');
  assert.deepEqual(plateToggle.system, {
    events: ['tokenEnter'],
    enable: [],
    disable: [`Scene.${s._id}.Region.${eventRegion(s, 'route')._id}.RegionBehavior.${travel._id}`],
  });
  const [leverToggle] = lever.behaviors;
  assert.equal(leverToggle.type, 'toggleBehavior');
  assert.deepEqual(leverToggle.system.enable, [
    `Scene.${s._id}.Region.${eventRegion(s, 'route')._id}.RegionBehavior.${travel._id}`,
  ]);
  assert.deepEqual(leverToggle.system.disable, [
    `Scene.${s._id}.Region.${plate._id}.RegionBehavior.${plate.behaviors[0]._id}`,
  ]);
  assert.deepEqual(mod(plate).actions, [
    { action: 'set_property', target: 'wall_a', property: 'visibility', value: 'visible' },
  ]);
  assert.equal(mod(plate).syncId, 'pair-1');
  assert.match(warnings.join(' '), /plate: 1 action\(s\) cannot run in Foundry/);
  assert.match(warnings.join(' '), /plate: Sync group pair-1/);
});

test('applies visibility to lights, sounds and event regions', () => {
  const light = (visibility, properties) => ({
    position: { x: 2, y: 2, z: 1 },
    color: '#ffffff',
    bright_radius: 1,
    dim_radius: 2,
    visibility,
    ...(properties ?? {}),
  });
  const { scenes, warnings } = build([
    {
      slug: 'hall',
      entities: {
        lights: [light('gm_only'), light('hidden'), light(undefined, { properties: { visibility: 'gm_only' } })],
        audio: {
          zones: [
            {
              id: 'quiet',
              shape: 'circle',
              center: { x: 2, y: 2 },
              radius: 2,
              fade_radius: 0,
              volume_max: 0.5,
              audio_uri: 'a.ogg',
              visibility: 'hidden',
            },
          ],
        },
        events: [travelEvent({ visibility: 'hidden' })],
      },
    },
  ]);
  const s = scenes[0];
  assert.deepEqual(
    s.lights.map((l) => l.hidden),
    [true, true, true],
  );
  assert.equal(s.sounds[0].hidden, true);
  const region = eventRegion(s, 'ev');
  assert.equal(region.hidden, true);
  assert.equal(region.visibility, 0);
  assert.match(warnings.join(' '), /Foundry has no GM-only light/);
});

test('converts sound radii to grid distance units and imports global audio as a simultaneous playlist', () => {
  const { scenes, playlists, warnings } = build(
    [
      {
        slug: 'hall',
        entities: {
          audio: {
            music: { uri: 'theme.ogg', volume: 0.75, crossfade_duration: 3 },
            ambience: { uri: 'storm.ogg', volume: 0.4 },
            zones: [
              {
                id: 'birds',
                shape: 'circle',
                center: { x: 4, y: 4 },
                radius: 1.5,
                fade_radius: 5,
                volume_max: 0.8,
                audio_uri: 'birds.ogg',
              },
              {
                id: 'wind',
                shape: 'circle',
                center: { x: 8, y: 8 },
                radius: 3,
                fade_radius: 0,
                volume_max: 0.5,
                audio_uri: 'wind.ogg',
              },
            ],
          },
        },
      },
    ],
    { assets: ['map', 'theme.ogg', 'storm.ogg', 'birds.ogg', 'wind.ogg'] },
  );
  const s = scenes[0];
  assert.deepEqual(
    s.sounds.map((x) => [x.radius, x.easing]),
    [
      [(1.5 + 5) * 5, true],
      [3 * 5, false],
    ],
  );
  assert.equal(playlists.length, 1);
  const [playlist] = playlists;
  assert.equal(s.playlist, playlist._id);
  assert.equal(playlist.mode, 2);
  assert.equal(playlist.playing, true);
  assert.equal(playlist.fade, 3000);
  assert.deepEqual(
    playlist.sounds.map((x) => [x.path, x.channel, x.volume, x.fade]),
    [
      ['theme.ogg', 'music', 0.75, 3000],
      ['storm.ogg', 'environment', 0.4, 0],
    ],
  );
  assert.deepEqual(warnings, []);
});

test('keeps scene weather off levels its emitter height does not reach', () => {
  const emitter = (extra) => ({
    id: 'storm',
    type: 'rain',
    is_global: true,
    height: { bottom: 0, top: 10 },
    ...extra,
  });
  const { scenes, warnings } = build([
    { slug: 'hall', z: 0, entities: { emitters: [emitter()] } },
    { slug: 'cellar', z: 1, entities: {} },
  ]);
  const s = scenes[0];
  assert.equal(s.levels.length, 2);
  assert.equal(s.weather, 'rain');
  const shelters = s.regions.filter((r) => r.behaviors.some((b) => b.type === 'suppressWeather'));
  assert.equal(shelters.length, 1, 'only the cellar level is sheltered');
  assert.deepEqual(shelters[0].levels, [s.levels[1]._id]);
  assert.equal(mod(shelters[0]).weatherExcluded, true);

  // A local emitter that covers the map is global; a smaller one carves a hole.
  const local = build([
    {
      slug: 'hall',
      entities: {
        emitters: [
          emitter({
            id: 'snow_yard',
            type: 'snow',
            is_global: false,
            bounds: {
              shape: 'polygon',
              points: [
                { x: 2, y: 2 },
                { x: 4, y: 2 },
                { x: 4, y: 4 },
                { x: 2, y: 4 },
              ],
            },
          }),
        ],
      },
    },
  ]);
  assert.equal(local.scenes[0].weather, 'snow');
  const hole = local.scenes[0].regions.find((r) => mod(r).localWeather);
  assert.deepEqual(
    hole.shapes.map((x) => x.hole),
    [false, true],
  );
  assert.deepEqual(warnings, []);
  const conflict = build([
    {
      slug: 'hall',
      entities: { emitters: [emitter(), emitter({ id: 'fogbank', type: 'fog' })] },
    },
  ]);
  assert.match(conflict.warnings.join(' '), /fogbank: fog weather conflicts with the scene-wide rain/);
  const embers = build([{ slug: 'hall', entities: { emitters: [emitter({ id: 'brazier', type: 'embers' })] } }]);
  assert.match(embers.warnings.join(' '), /brazier: embers weather has no Foundry preset/);
});

test('cross-checks hex orientation against the offset', () => {
  const gridOf = (topology) =>
    build([{ slug: 'hall', resolution: { topology } }]).scenes[0].grid;
  const topo = (orientation, offset) => ({ type: 'hex', orientation, offset });
  assert.equal(gridOf(topo('pointy_top', 'odd_row')).type, 2);
  const mismatch = build([{ slug: 'hall', resolution: { topology: topo('pointy_top', 'even_col') } }]);
  assert.equal(mismatch.scenes[0].grid.type, 5);
  assert.match(mismatch.warnings.join(' '), /Hex orientation pointy_top does not match the even_col/);
  const flat = build([{ slug: 'hall', resolution: { topology: topo('flat_top', 'odd_col') } }]);
  assert.equal(flat.scenes[0].grid.type, 4);
  assert.deepEqual(flat.warnings, []);
});
