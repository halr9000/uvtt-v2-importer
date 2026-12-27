import test from 'node:test';
import assert from 'node:assert/strict';
import { convertGeometry } from '../module/geometry.mjs';

function convert(geometry, options = {}) {
  let i = 0;
  const warnings = [];
  const ctx = {
    id: () => String(++i).padStart(16, '0'),
    level: 'floor00000000001',
    base: 20,
    top: 40,
    point: ({ x, y }) => [Math.round(x * 100 + 10), Math.round(y * 100 + 50)],
    asset: (uri) => `maps/${uri}`,
    warn: (msg) => warnings.push(msg),
    ...options,
  };
  return { ...convertGeometry(geometry, ctx), warnings };
}
test('reject dense snap clusters before quadratic work', () => {
  assert.throws(
    () =>
      convert({
        walls: [{ id: 'many', path: Array.from({ length: 600 }, (_, i) => ({ x: i / 100000, y: 1 })) }],
      }),
    /dense/,
  );
});
const p = (x, y) => ({ x, y });
const move = (x, y) => ({ type: 'move', x, y });
const line = (x, y) => ({ type: 'line', x, y });
const path = [move(1, 1), line(3, 1)];
const flags = (doc) => doc.flags['uvtt-v2-importer'];
const restrictions = (w) => [w.dir, w.light, w.move, w.sight, w.sound];

test('converts wall subpaths independently, retaining level, height and source', () => {
  const height = { bottom: 1, top: 4.5 };
  const { walls, regions, tiles } = convert({
    walls: [{ id: 'stone', height, path: [...path, move(-2, 2), line(1, 3)] }],
  });
  assert.deepEqual(
    walls.map((w) => w.c),
    [
      [110, 150, 310, 150],
      [-190, 250, 110, 350],
    ],
  );
  assert.notEqual(walls[0]._id, walls[1]._id);
  for (const wall of walls) {
    assert.equal(wall._id.length, 16);
    assert.deepEqual(wall.levels, ['floor00000000001']);
    assert.equal(flags(wall).sourceId, 'stone');
    assert.deepEqual(flags(wall).height, height);
    assert.deepEqual(restrictions(wall), [0, 20, 20, 20, 20]);
    assert.deepEqual([wall.door, wall.ds], [0, 0]);
  }
  assert.deepEqual(regions, []);
  assert.deepEqual(tiles, []);
});

test('handles secret doors, operable windows and independent blocks without erasing closed restrictions', () => {
  const { walls } = convert({
    portals: [
      {
        id: 'secret',
        type: 'door',
        sub_type: 'secret',
        state: 'locked',
        path,
        blocks: ['light', 'sight', 'movement'],
      },
      { id: 'glass', type: 'window', state: 'open', path },
      { id: 'gate', type: 'door', state: 'closed', path, blocks: ['sound'] },
      { id: 'empty', type: 'door', path, blocks: [] },
    ],
  });
  assert.deepEqual(
    walls.map((w) => [flags(w).sourceId, w.door, w.ds]),
    [
      ['secret', 2, 2],
      ['glass', 1, 1],
      ['gate', 1, 0],
      ['empty', 1, 0],
    ],
  );
  assert.deepEqual(walls.map(restrictions), [
    [0, 20, 20, 20, 0],
    [0, 0, 20, 0, 0],
    [0, 0, 0, 0, 20],
    [0, 0, 0, 0, 0],
  ]);
});

test('reads v2.0.0 line portals as doors', () => {
  const blocks = ['light', 'sight', 'movement'];
  const { walls, warnings } = convert({
    walls: [{ id: 'frame', path }],
    portals: [
      { id: 'door_v2', type: 'door', sub_type: 'standard', state: 'closed', line: { p1: p(1, 1), p2: p(3, 1) }, blocks },
      { id: 'secret_v2', type: 'door', sub_type: 'secret', state: 'closed', line: { p1: p(1, 1), p2: p(3, 1) }, blocks },
      { id: 'broken', type: 'door', line: { p1: p(1, 1) } },
    ],
  });
  assert.deepEqual(
    walls.map((w) => [flags(w).sourceId, w.door, w.c]),
    [
      ['frame', 0, [110, 150, 310, 150]],
      ['door_v2', 1, [110, 150, 310, 150]],
      ['secret_v2', 2, [110, 150, 310, 150]],
    ],
  );
  assert.match(warnings.join(' '), /broken: Vector path is missing/);
});

test('maps each side independently, using one wall for matching restrictions', () => {
  const { walls } = convert({
    walls: [
      { id: 'ledge', path, directional_blocks: { left_to_right: ['movement'], right_to_left: [] } },
      {
        id: 'mixed',
        path,
        directional_blocks: {
          left_to_right: ['sight', 'movement'],
          right_to_left: ['movement', 'light'],
        },
      },
      {
        id: 'same',
        path,
        directional_blocks: { left_to_right: ['sight', 'light'], right_to_left: ['light', 'sight'] },
      },
    ],
  });
  assert.deepEqual(walls.map(restrictions), [
    [1, 0, 20, 0, 0],
    [1, 0, 20, 20, 0],
    [2, 20, 20, 0, 0],
    [0, 20, 0, 20, 0],
  ]);
});

test('preserves disbelief for GM use; ethereal bypasses movement and sight only', () => {
  const states = { ethereal: false, disbelieved_by: ['player-token-02'] };
  const { walls, warnings } = convert({
    walls: [
      { id: 'illusion', type: 'illusory', path, states },
      { id: 'ghost', type: 'standard', path, states: { ethereal: true } },
      { id: 'phased', path, ethereal: true, directional_blocks: { left_to_right: ['movement'] } },
    ],
  });
  assert.deepEqual(walls.map(restrictions), [
    [0, 20, 20, 20, 20],
    [0, 20, 0, 0, 20],
    [0, 0, 0, 0, 0],
  ]);
  assert.equal(flags(walls[0]).type, 'illusory');
  assert.deepEqual(flags(walls[0]).states, states);
  assert.equal(flags(walls[2]).states.ethereal, true);
  assert.match(warnings.join(' '), /illusion/);
});

test('adaptively subdivides cubic portals, retaining continuity and source on every segment', () => {
  const cubic = (cp1, cp2) => ({ type: 'bezier', cp1, cp2, to: p(4, 0) });
  const doors = (c) =>
    convert({ portals: [{ id: 'curve', type: 'door', path: [move(0, 0), c] }] }).walls;
  assert.equal(doors(cubic(p(1, 0), p(2, 0))).length, 1);
  const arch = doors(cubic(p(0, 4), p(4, 4)));
  assert.ok(arch.length > 4);
  assert.deepEqual(arch[0].c.slice(0, 2), [10, 50]);
  assert.deepEqual(arch.at(-1).c.slice(2), [410, 50]);
  assert.ok(arch.some((w) => w.c[2] === 210 && w.c[3] === 350));
  for (const [i, w] of arch.entries()) {
    if (i) assert.deepEqual(w.c.slice(0, 2), arch[i - 1].c.slice(2));
    assert.equal(flags(w).sourceId, 'curve');
    assert.equal(w.door, 1);
  }
  assert.ok(doors(cubic(p(8, 0), p(-3, 0))).length > 1, 'collinear reversal');
});

const triangle = [p(1, 1), p(4, 2), p(3, 3)];

test('zones become scoped native polygon regions with explicit visibility and inert flavor tags', () => {
  const { regions } = convert({
    zones: ['gm_only', 'layer_unlocked', 'always'].map((visibility) => ({
      id: visibility,
      path: [...triangle, triangle[0]],
      properties: { visibility },
      traits: ['water', 'magic'],
      behaviors: [{ type: 'executeScript', system: { source: 'untrusted' } }],
    })),
  });
  assert.deepEqual(
    regions.map((r) => r.visibility),
    [1, 4, 2],
  );
  for (const r of regions) {
    assert.deepEqual(r.levels, ['floor00000000001']);
    assert.equal(r._id.length, 16);
    assert.equal(r.shapes[0].type, 'polygon');
    assert.deepEqual(r.shapes[0].points, [110, 150, 410, 250, 310, 350]);
    assert.deepEqual(r.elevation, { bottom: 20, top: 40 });
    assert.deepEqual(flags(r).traits, ['water', 'magic']);
    assert.deepEqual(r.behaviors, []);
  }
});

test('selects one walking difficulty, suppresses weather and pauses once on a hazardous zone', () => {
  const {
    regions: [lava, snow],
    warnings,
  } = convert({
    zones: [
      { id: 'lava', path: triangle, traits: ['difficult_terrain', 'fire', 'hazardous'] },
      {
        id: 'snow',
        path: triangle,
        traits: ['greater_difficult_terrain', 'difficult_terrain', 'suppress_weather'],
      },
    ],
  });
  const walking = (r) =>
    r.behaviors.filter((b) => b.type === 'modifyMovementCost').map((b) => b.system.difficulties.walk);
  assert.deepEqual(walking(lava), [2]);
  assert.deepEqual(walking(snow), [3]);
  const pause = lava.behaviors.find((b) => b.type === 'pauseGame');
  assert.equal(pause.disabled, false);
  assert.equal(pause.system.once, true);
  assert.equal(snow.behaviors.find((b) => b.type === 'suppressWeather').disabled, false);
  for (const r of [lava, snow])
    for (const b of r.behaviors) {
      assert.equal(b._id.length, 16);
      assert.equal(flags(b).sourceId, flags(r).sourceId);
    }
  assert.match(warnings.join(' '), /Hazardous zone pauses once/);
});

test('maps wall types to Foundry presets when blocks are absent', () => {
  const { walls, warnings } = convert({
    walls: [
      { id: 'plain', type: 'standard', path },
      { id: 'terrain', type: 'terrain', path },
      { id: 'invisible', type: 'invisible', path },
      { id: 'illusory', type: 'illusory', path },
      { id: 'ghost', type: 'standard', states: { ethereal: true }, path },
      { id: 'hidden', type: 'standard', visibility: 'hidden', path },
      { id: 'gm', type: 'standard', visibility: 'gm_only', path },
    ],
  });
  // [dir, light, move, sight, sound]
  assert.deepEqual(walls.map(restrictions), [
    [0, 20, 20, 20, 20],
    [0, 10, 20, 10, 10],
    [0, 0, 20, 0, 0],
    [0, 20, 20, 20, 20],
    [0, 20, 0, 0, 20],
    [0, 0, 0, 0, 0],
    [0, 20, 20, 20, 20],
  ]);
  assert.equal(flags(walls[1]).type, 'terrain');
  assert.equal(flags(walls[4]).states.ethereal, true);
  assert.equal(flags(walls[5]).visibility, 'hidden');
  assert.match(warnings.join(' '), /hidden: Hidden wall imported without blocking/);
  assert.match(warnings.join(' '), /gm: Foundry has no GM-only wall/);
});

test('keeps a type: secret portal secret and imports a broken door open', () => {
  const { walls, warnings } = convert({
    portals: [
      { id: 'typed', type: 'secret', state: 'closed', path },
      { id: 'broken', type: 'door', state: 'broken', path },
      { id: 'slide', type: 'door', sub_type: 'sliding', state: 'closed', path },
      {
        id: 'art',
        type: 'door',
        state: 'closed',
        path,
        visuals: { uri_open: 'open.webp', uri_closed: 'closed.webp' },
      },
    ],
  });
  assert.deepEqual(
    walls.map((w) => [flags(w).sourceId, w.door, w.ds]),
    [
      ['typed', 2, 0],
      ['broken', 1, 1],
      ['slide', 1, 0],
      ['art', 1, 0],
    ],
  );
  assert.deepEqual(walls[2].animation, { type: 'slide' });
  assert.equal(flags(walls[1]).state, 'broken');
  assert.match(warnings.join(' '), /broken: Broken door imported as an open door/);
  assert.match(warnings.join(' '), /art: Door state artwork is not applied/);
});

test('carries region visibility, obscuring and narrative boundaries', () => {
  const { regions, warnings } = convert({
    zones: [
      { id: 'hidden', path: triangle, visibility: 'hidden', traits: ['obscured'] },
      { id: 'gm', path: triangle, properties: { visibility: 'gm_only' }, traits: ['narrative_boundary'] },
    ],
  });
  assert.deepEqual(regions.map((r) => r.visibility), [0, 1]);
  assert.equal(regions[0].hidden, true);
  assert.deepEqual(regions[0].restriction, { enabled: true, type: 'sight', priority: 0 });
  assert.equal(regions[1].hidden, undefined);
  assert.equal(flags(regions[1]).narrativeBoundary, true);
  assert.match(warnings.join(' '), /hidden: Obscured zone blocks sight across its edge/);
  assert.match(warnings.join(' '), /gm: Narrative boundary kept as a region marker/);
});

test('hides a roof tile whose polygon is not its bounding box and warns', () => {
  const { tiles, warnings } = convert({
    overhead: [
      {
        id: 'spire',
        type: 'roof',
        polygon: [p(1, 1), p(4, 1), p(4, 4), p(1, 3)],
        image: { uri: 'roof.webp' },
        visibility: 'gm_only',
      },
    ],
  });
  assert.equal(tiles[0].hidden, true);
  assert.match(warnings.join(' '), /spire: Roof image covers its bounding rectangle/);
});

test('snaps shared corners at grid radius 0.05 before the pixel transform, including transitive links', () => {
  const geometry = {
    walls: [{ id: 'w', path: [move(-1, 1), line(1, 1), line(1.01, 1)] }],
    portals: [{ id: 'p', path: [move(1.09, 1), line(2, 1)] }],
    zones: [{ id: 'z', path: [p(1.05, 1), p(2.04, 1.04), p(2, 4)] }],
  };
  const original = structuredClone(geometry);
  const { walls, regions } = convert(geometry);
  assert.equal(walls.length, 2, 'collapsed segment is discarded');
  assert.deepEqual(walls[1].c, [110, 150, 210, 150]);
  assert.deepEqual(regions[0].shapes[0].points, [110, 150, 214, 154, 210, 450]);
  assert.deepEqual(geometry, original);
});

test('places the overhead image at its transformed bounds and shelters the exact roof footprint', () => {
  const roof = {
    id: 'spire',
    type: 'roof',
    height: { bottom: 12, top: 35 },
    polygon: triangle,
    image: { uri: 'assets/roof.webp' },
  };
  const {
    tiles: [tile],
    regions: [region],
  } = convert({ overhead: [roof] });
  assert.ok(tile && region);
  for (const doc of [tile, region]) {
    assert.equal(flags(doc).sourceId, 'spire');
    assert.deepEqual(flags(doc).height, roof.height);
    assert.deepEqual(doc.levels, ['floor00000000001']);
    assert.equal(doc._id.length, 16);
  }
  assert.deepEqual([tile.x, tile.y, tile.width, tile.height, tile.elevation], [110, 150, 300, 200, 32]);
  assert.equal(tile.texture.src, 'maps/assets/roof.webp');
  assert.deepEqual([tile.texture.anchorX, tile.texture.anchorY], [0, 0]);
  assert.ok(tile.occlusion.modes.includes(4));
  assert.equal(tile.restrictions.weather, true);
  assert.deepEqual(region.shapes[0].points, [110, 150, 410, 250, 310, 350]);
  assert.deepEqual(region.elevation, { bottom: 20, top: 32 });
  assert.equal(region.behaviors[0].type, 'suppressWeather');
});

test('warns and skips malformed or collapsed geometry without bridging broken paths', () => {
  const { walls, regions, tiles, warnings } = convert({
    walls: [
      null,
      {
        id: 'broken',
        path: [
          ...path,
          { type: 'bezier', to: p(5, 8) },
          line(6, 3),
          { type: 'other', x: 2, y: 5 },
          line(7, 5),
          move(3, 6),
          line(4, 6),
        ],
      },
    ],
    zones: [
      { id: 'bad', path: [p(1, 2), null, p(3, 4)] },
      { id: 'flat', path: [p(1, 1), p(2, 2), p(3, 3)] },
    ],
    overhead: [
      { id: 'tiny', polygon: [p(2, 2)] },
      { id: 'shelter', type: 'roof', polygon: triangle },
    ],
  });
  assert.deepEqual(
    walls.map((w) => w.c),
    [
      [110, 150, 310, 150],
      [310, 650, 410, 650],
    ],
  );
  assert.deepEqual(
    regions.map((r) => flags(r).sourceId),
    ['shelter'],
  );
  assert.deepEqual(tiles, []);
  for (const label of ['broken', 'bad', 'flat', 'tiny', 'shelter']) {
    assert.ok(
      warnings.some((w) => w.includes(label)),
      label,
    );
  }
});

test('rounds once in pixel space for v14 integer fields and handles missing uploads', () => {
  const { walls, regions, tiles, warnings } = convert(
    {
      walls: [{ id: 'w', path }],
      zones: [{ id: 'z', path: triangle }],
      overhead: [{ id: 'roof', polygon: triangle, image: { uri: 'missing.webp' } }],
    },
    { point: ({ x, y }) => [x * 7.4, y * 8.5], asset: () => undefined },
  );
  assert.deepEqual(walls[0].c, [7, 9, 22, 9]);
  assert.deepEqual(regions[0].shapes[0].points, [7, 9, 30, 17, 22, 26]);
  assert.deepEqual(tiles, []);
  assert.match(warnings.join(' '), /roof/);
});
