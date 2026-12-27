import { MOD } from './identity.mjs';
import { flattenBezier, simplifyCollinearPath } from './reference/uvtt2-reference.mjs';

const list = (value) => (Array.isArray(value) ? value : []);
const validPoint = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);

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
  if (source.height) data.height = { bottom: source.height.bottom, top: source.height.top };
  return { _id: ctx.id(), levels: [ctx.level], flags: { [MOD]: data } };
}

function wallProperties(source, portal, ethereal) {
  const defaults = source.type === 'window' ? ['movement'] : ['light', 'movement', 'sight', 'sound'];
  const sides = source.directional_blocks;
  const door = !portal ? 0 : source.sub_type === 'secret' ? 2 : 1;
  const ds = !door ? 0 : source.state === 'locked' ? 2 : source.state === 'open' ? 1 : 0;
  const restrict = (blocks) => ({
    light: blocks.includes('light') ? 20 : 0,
    move: !ethereal && blocks.includes('movement') ? 20 : 0,
    sight: !ethereal && blocks.includes('sight') ? 20 : 0,
    sound: blocks.includes('sound') ? 20 : 0,
  });
  if (!sides) return [{ door, ds, dir: 0, ...restrict(list(source.blocks ?? defaults)) }];
  const left = restrict(list(sides.left_to_right));
  const right = restrict(list(sides.right_to_left));
  if (Object.keys(left).every((k) => left[k] === right[k])) return [{ door, ds, dir: 0, ...left }];
  // Foundry has one direction per Wall, not per sense.
  const result = [];
  if (Object.values(left).some(Boolean)) result.push({ door, ds, dir: 1, ...left });
  if (Object.values(right).some(Boolean)) result.push({ door, ds, dir: 2, ...right });
  return result;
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
  const visibility = source.properties?.visibility;
  return {
    ...documentData(ctx, source, { traits }),
    name: source.name || source.id,
    shapes: [{ type: 'polygon', points: points.flat(), hole: false }],
    elevation: { bottom: ctx.base, top: ctx.top },
    visibility: visibility === 'gm_only' ? 1 : visibility === 'always' ? 2 : 4,
    behaviors: [],
  };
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
  // v14 positions tiles at their texture anchor (center by default).
  return {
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
      const properties = wallProperties(source, kind === 'portals', states.ethereal);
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
      region.behaviors.push(behavior(ctx, zone, 'pauseGame', 'Hazard', { once: true }, true));
    }
    if (traits.includes('suppress_weather') || zone.properties?.suppress_weather === true) {
      region.behaviors.push(behavior(ctx, zone, 'suppressWeather', 'Shelter'));
    }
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
    const uri = source.image?.uri;
    const src = typeof uri === 'string' && uri && ctx.asset(uri);
    if (!src) {
      ctx.warn(`${source.id}: Imported the shelter region without its overhead image.`);
      continue;
    }
    tiles.push(overheadTile(ctx, source, points, elevation, src));
  }
  return { walls, regions, tiles };
}
