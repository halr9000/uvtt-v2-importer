import { MOD } from './identity.mjs';
import { flattenBezier, simplifyCollinearPath } from './reference/uvtt2-reference.mjs';

const list = (value) => (Array.isArray(value) ? value : []);
const validPoint = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);

// Universal visibility flags (visible | gm_only | hidden) are read from the top
// level for entities and portals/lights, and from `properties` for zones.
const VISIBILITIES = ['visible', 'gm_only', 'hidden', 'always', 'layer_unlocked'];
export function visibilityOf(source) {
  const value = source?.visibility ?? source?.properties?.visibility;
  return VISIBILITIES.includes(value) ? value : 'visible';
}
// Foundry CONST.REGION_VISIBILITY: LAYER 0, GAMEMASTER 1, ALWAYS 2, OBSERVER 3, LAYER_UNLOCKED 4.
export function regionVisibility(source) {
  const value = visibilityOf(source);
  if (value === 'gm_only') return 1;
  if (value === 'always') return 2;
  if (value === 'hidden') return 0;
  return 4;
}
// A hidden Region is inactive: its behaviors never fire for anyone.
export const regionHidden = (source) => visibilityOf(source) === 'hidden';

function endpoint(command) {
  if (command?.type === 'bezier') {
    if (validPoint(command.cp1) && validPoint(command.cp2) && validPoint(command.to)) return command.to;
  } else if (validPoint(command) && [undefined, 'move', 'line'].includes(command.type)) return command;
  return null;
}

// UVTT v2.0.0 portals carry `line` {p1, p2}; 2.0.0-rc2 portals and all walls carry `path`.
function portalPath(source) {
  const path = list(source?.path);
  if (path.length) return path;
  const line = source?.line;
  if (validPoint(line?.p1) && validPoint(line?.p2))
    return [{ type: 'move', ...line.p1 }, { type: 'line', ...line.p2 }];
  return path;
}

function documentData(ctx, source, extra = {}) {
  const data = { sourceId: source.id, ...extra };
  if (typeof source.type === 'string') data.type = source.type;
  if (typeof source.sub_type === 'string') data.sub_type = source.sub_type;
  if (typeof source.state === 'string') data.state = source.state;
  if (typeof source.sync_id === 'string') data.syncId = source.sync_id;
  const visibility = visibilityOf(source);
  if (visibility !== 'visible') data.visibility = visibility;
  if (source.height) data.height = { bottom: source.height.bottom, top: source.height.top };
  return { _id: ctx.id(), levels: [ctx.level], flags: { [MOD]: data } };
}

const SENSES = ['light', 'move', 'sight', 'sound'];
const NORMAL = 20;
const LIMITED = 10;
// Foundry v14 wall presets (canvas.walls): solid, terrain, invisible, ethereal.
const WALL_PRESETS = {
  solid: { light: NORMAL, move: NORMAL, sight: NORMAL, sound: NORMAL },
  terrain: { light: LIMITED, move: NORMAL, sight: LIMITED, sound: LIMITED },
  invisible: { light: 0, move: NORMAL, sight: 0, sound: 0 },
  ethereal: { light: NORMAL, move: 0, sight: 0, sound: NORMAL },
};
const PORTAL_DEFAULTS = {
  window: ['movement'],
  door: ['light', 'movement', 'sight', 'sound'],
  secret: ['light', 'movement', 'sight', 'sound'],
};

// Walls and portals without explicit `blocks` take the Foundry preset of their type.
function wallPreset(source, portal) {
  if (portal) return PORTAL_DEFAULTS[source.type] ?? PORTAL_DEFAULTS.door;
  if (source.type === 'terrain' || source.type === 'invisible') return WALL_PRESETS[source.type];
  return WALL_PRESETS.solid;
}

function wallProperties(source, portal, ethereal, visibility, ctx) {
  const blocks = source.blocks === undefined ? null : list(source.blocks);
  const restrict = (names) => ({
    light: names.includes('light') ? NORMAL : 0,
    move: !ethereal && names.includes('movement') ? NORMAL : 0,
    sight: !ethereal && names.includes('sight') ? NORMAL : 0,
    sound: names.includes('sound') ? NORMAL : 0,
  });
  const preset = wallPreset(source, portal);
  const senses = blocks ? restrict(blocks) : Array.isArray(preset) ? restrict(preset) : { ...preset };
  // Ethereal walls bypass movement and sight but keep blocking light and sound.
  if (!blocks && ethereal) {
    senses.move = 0;
    senses.sight = 0;
  }
  const secret = source.sub_type === 'secret' || source.type === 'secret';
  const door = !portal ? 0 : secret ? 2 : 1;
  // Foundry core has open, closed and locked only. A broken door is imported open:
  // it no longer blocks passage or sight, and cannot be treated as a barrier.
  const broken = source.state === 'broken';
  const ds = !door ? 0 : broken || source.state === 'open' ? 1 : source.state === 'locked' ? 2 : 0;
  if (broken) ctx.warn(`${source.id}: Broken door imported as an open door.`);
  const extra = {};
  if (portal && (source.sub_type === 'sliding' || source.type === 'sliding')) extra.animation = { type: 'slide' };
  if (
    portal &&
    source.visuals &&
    ['uri_open', 'uri_closed', 'uri_broken'].some((k) => typeof source.visuals?.[k] === 'string')
  )
    ctx.warn(`${source.id}: Door state artwork is not applied; Foundry animates one opening texture.`);
  if (visibility === 'hidden') for (const sense of SENSES) senses[sense] = 0;
  if (source.directional_blocks) {
    const sides = source.directional_blocks;
    const left = restrict(list(sides.left_to_right));
    const right = restrict(list(sides.right_to_left));
    if (visibility === 'hidden')
      for (const sense of SENSES) {
        left[sense] = 0;
        right[sense] = 0;
      }
    if (SENSES.every((sense) => left[sense] === right[sense]))
      return [{ door, ds, dir: 0, ...left, ...extra }];
    // Foundry has one direction per Wall, not per sense.
    const result = [];
    if (SENSES.some((sense) => left[sense])) result.push({ door, ds, dir: 1, ...left, ...extra });
    if (SENSES.some((sense) => right[sense])) result.push({ door, ds, dir: 2, ...right, ...extra });
    if (!result.length) result.push({ door, ds, dir: 0, ...left, ...extra });
    return result;
  }
  return [{ door, ds, dir: 0, ...senses, ...extra }];
}

// Union endpoints across all vector types before projecting to pixels. A zone
// vertex can bridge two otherwise disjoint endpoints; prefer the first vertex
// in input order as representative so later paths never displace earlier ones.
function snapVertices(geometry) {
  const cells = new Map(),
    nodes = new Map();
  const key = (p) => `${p.x},${p.y}`;
  const tolerance = 0.05 + 1e-12; // allow subtraction roundoff at the boundary
  function root(node) {
    while (node.parent !== node) {
      node.parent = node.parent.parent;
      node = node.parent;
    }
    return node;
  }
  for (const kind of ['walls', 'portals', 'zones'])
    for (const source of list(geometry[kind])) {
      const path = kind === 'portals' ? portalPath(source) : list(source?.path);
      if (kind === 'zones' && !path.every(validPoint)) continue;
      for (const command of path) {
        const p = kind === 'zones' ? command : endpoint(command);
        if (!p || nodes.has(key(p))) continue;
        const node = { point: p, order: nodes.size };
        node.parent = node;
        nodes.set(key(p), node);
        const x = Math.floor(p.x / tolerance),
          y = Math.floor(p.y / tolerance);
        for (const dx of [-1, 0, 1])
          for (const dy of [-1, 0, 1]) {
            for (const other of cells.get(`${x + dx},${y + dy}`) ?? []) {
              if (Math.hypot(p.x - other.point.x, p.y - other.point.y) > tolerance) continue;
              const a = root(node),
                b = root(other);
              if (a.order < b.order) b.parent = a;
              else a.parent = b;
            }
          }
        const cell = `${x},${y}`;
        if (!cells.has(cell)) cells.set(cell, []);
        if (cells.get(cell).length >= 256) throw Error('Vertex cluster too dense');
        cells.get(cell).push(node);
      }
    }
  return (p) => root(nodes.get(key(p))).point;
}

const same = (a, b) => a[0] === b[0] && a[1] === b[1];

// Reference flattening (fixed 10 subdivisions) followed by reference collinear
// simplification, so a straight cubic door stays one wall. The simplification's area
// test cannot tell a straight run from a curve that doubles back on itself, so keep
// the flattened points whenever the walk is longer than the straight chord.
function bezierPoints(start, cp1, cp2, end) {
  const points = flattenBezier(start, cp1, cp2, end);
  let walk = 0;
  for (let i = 1; i < points.length; i++)
    walk += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  const chord = Math.hypot(end.x - start.x, end.y - start.y);
  return walk > chord + 1e-9 ? points : simplifyCollinearPath(points);
}

function* segments(source, snap, pixel, ctx) {
  let start;
  for (const command of source.path) {
    const target = endpoint(command);
    if (!target) {
      ctx.warn(`${source.id}: Skipped invalid path segment.`);
      start = undefined;
      continue;
    }
    const end = snap(target);
    if (start && command.type !== 'move') {
      const points =
        command.type === 'bezier' ? bezierPoints(start, command.cp1, command.cp2, end).slice(1) : [end];
      let a = pixel(start);
      for (const point of points) {
        const b = pixel(point);
        if (!same(a, b)) yield [...a, ...b];
        a = b;
      }
    }
    start = end;
  }
}

function polygon(path, point) {
  const points = [];
  if (!Array.isArray(path) || !path.every(validPoint)) return null;
  for (const vertex of path) {
    const p = point(vertex);
    if (!points.length || !same(points.at(-1), p)) points.push(p);
  }
  if (points.length && same(points[0], points.at(-1))) points.pop();
  if (points.length < 3) return null;
  const area = points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return sum + x * ny - y * nx;
  }, 0);
  return Number.isFinite(area) && area !== 0 ? points : null;
}

// RegionBehavior is embedded under a Region and inherits its levels. Never
// copy executable behavior data from an archive, only project known traits.
function behavior(ctx, source, type, name, system = {}, disabled = false) {
  return {
    _id: ctx.id(),
    type,
    name,
    system,
    disabled,
    flags: { [MOD]: { sourceId: source.id } },
  };
}

function regionData(ctx, source, points, traits) {
  const region = {
    ...documentData(ctx, source, { traits }),
    name: source.name || source.id,
    shapes: [{ type: 'polygon', points: points.flat(), hole: false }],
    elevation: { bottom: ctx.base, top: ctx.top },
    visibility: regionVisibility(source),
    behaviors: [],
  };
  if (regionHidden(source)) region.hidden = true;
  return region;
}

function overheadTile(ctx, source, points, elevation, src) {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const [px, py] of points) {
    x = Math.min(x, px);
    y = Math.min(y, py);
    right = Math.max(right, px);
    bottom = Math.max(bottom, py);
  }
  const visibility = visibilityOf(source);
  const tile = {
    ...documentData(ctx, source),
    name: source.name || source.id,
    x,
    y,
    width: right - x,
    height: bottom - y,
    elevation,
    texture: { src, anchorX: 0, anchorY: 0 },
    occlusion: { modes: [4], alpha: 0.2 },
    restrictions: { light: source.type === 'roof', weather: true },
  };
  // Foundry tiles have one hidden flag: no per-role visibility exists.
  if (visibility === 'gm_only' || visibility === 'hidden') tile.hidden = true;
  return tile;
}

// Foundry tiles are rectangles. Warn when the roof polygon is not its own bounding box.
function fillsBoundingBox(points) {
  if (points.length !== 4) return false;
  const xs = points.map((p) => p[0]).sort((a, b) => a - b);
  const ys = points.map((p) => p[1]).sort((a, b) => a - b);
  const corners = [
    [xs[0], ys[0]],
    [xs[3], ys[0]],
    [xs[3], ys[3]],
    [xs[0], ys[3]],
  ];
  return corners.every(([x, y]) => points.some(([px, py]) => px === x && py === y));
}

/** Convert one map's geometry in grid coordinates into Foundry v14 embedded data. */
export function convertGeometry(geometry, ctx) {
  const walls = [],
    regions = [],
    tiles = [];
  const snap = snapVertices(geometry);
  const pixel = ({ x, y }) => ctx.point({ x, y }).map(Math.round);
  for (const kind of ['walls', 'portals'])
    for (let source of list(geometry[kind])) {
      const path = kind === 'portals' ? portalPath(source) : list(source?.path);
      if (!path.length) {
        ctx.warn(`${source?.id ?? kind}: Vector path is missing.`);
        continue;
      }
      if (source.path !== path) source = { ...source, path };
      const states = {
        ethereal: (source.states?.ethereal ?? source.ethereal) === true,
        disbelieved_by: list(source.states?.disbelieved_by).filter((id) => typeof id === 'string'),
      };
      if (states.disbelieved_by.length)
        ctx.warn(`${source.id}: Foundry stores per-player wall disbelief but does not enforce it.`);
      const visibility = visibilityOf(source);
      if (kind === 'walls' && visibility === 'gm_only')
        ctx.warn(`${source.id}: Foundry has no GM-only wall; the wall is still a barrier.`);
      if (visibility === 'hidden')
        ctx.warn(`${source.id}: Hidden ${kind === 'portals' ? 'portal' : 'wall'} imported without blocking.`);
      const properties = wallProperties(source, kind === 'portals', states.ethereal, visibility, ctx);
      for (const c of segments(source, snap, pixel, ctx)) {
        if (walls.length >= 25000) throw Error('Too many wall segments on one floor');
        for (const props of properties)
          walls.push({ ...documentData(ctx, source, { states }), c, ...props });
      }
    }
  for (const zone of list(geometry.zones)) {
    const points = polygon(zone?.path, (p) => pixel(snap(p)));
    if (!points) {
      ctx.warn(`${zone?.id ?? 'Zone'}: Polygon is invalid or collapsed after map scaling.`);
      continue;
    }
    const traits = list(zone.traits).filter((tag) => typeof tag === 'string');
    const region = regionData(ctx, zone, points, traits);
    const walk = traits.includes('greater_difficult_terrain')
      ? 3
      : traits.includes('difficult_terrain')
        ? 2
        : 1;
    if (walk > 1) {
      region.behaviors.push(
        behavior(ctx, zone, 'modifyMovementCost', 'Difficult terrain', { difficulties: { walk } }),
      );
    }
    if (traits.includes('hazardous')) {
      // Foundry has no hazard penalty or damage: pause once so the table resolves it.
      region.behaviors.push(behavior(ctx, zone, 'pauseGame', 'Hazard', { once: true }));
      ctx.warn(`${zone.id}: Hazardous zone pauses once; its penalty and damage are game-system specific.`);
    }
    if (traits.includes('obscured')) {
      // Foundry regions restrict senses only across their boundary.
      region.restriction = { enabled: true, type: 'sight', priority: 0 };
      ctx.warn(`${zone.id}: Obscured zone blocks sight across its edge; tokens inside are not concealed.`);
    }
    if (traits.includes('narrative_boundary')) {
      region.flags[MOD].narrativeBoundary = true;
      ctx.warn(`${zone.id}: Narrative boundary kept as a region marker; Foundry has no narrative zones.`);
    }
    if (traits.includes('suppress_weather') || zone.properties?.suppress_weather === true) {
      region.behaviors.push(behavior(ctx, zone, 'suppressWeather', 'Shelter'));
    }
    if (typeof zone.sync_id === 'string') ctx.sync?.(zone.sync_id, zone.id);
    regions.push(region);
  }
  for (const source of list(geometry.overhead)) {
    const points = polygon(source?.polygon, pixel);
    if (!points) {
      ctx.warn(`${source?.id ?? 'Overhead'}: Polygon is invalid or collapsed after map scaling.`);
      continue;
    }
    const elevation = Number.isFinite(source.height?.bottom) ? ctx.base + source.height.bottom : ctx.top;
    const region = regionData(ctx, source, points, []);
    region.elevation.top = elevation;
    region.behaviors.push(behavior(ctx, source, 'suppressWeather', 'Shelter'));
    regions.push(region);
    if (typeof source.sync_id === 'string') ctx.sync?.(source.sync_id, source.id);
    const uri = source.image?.uri;
    const src = typeof uri === 'string' && uri && ctx.asset(uri);
    if (!src) {
      ctx.warn(`${source.id}: Imported the shelter region without its overhead image.`);
      continue;
    }
    if (!fillsBoundingBox(points))
      ctx.warn(`${source.id}: Roof image covers its bounding rectangle; the weather shelter follows the polygon.`);
    tiles.push(overheadTile(ctx, source, points, elevation, src));
  }
  return { walls, regions, tiles };
}
