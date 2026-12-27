import { convertGeometry } from './geometry.mjs';
export const MOD = 'uvtt-native';
const label = (s) =>
  String(s ?? '')
    .replace(/[<>{}\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 140) || 'Unnamed';
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const flags = (data) => ({ [MOD]: data });
const requireValue = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const tint = (s) => (/^#[0-9a-f]{6}$/i.test(s) ? s : null);
function projection(m, manifest, warn) {
  const r = m.geo.resolution,
    topo = r.topology ?? manifest.resolution?.topology ?? {},
    kind = topo.type ?? topo;
  const g = r.grid_size ?? r.pixels_per_grid ?? manifest.resolution?.grid_size;
  const dx = g?.x ?? g,
    dy = g?.y ?? g,
    origin = r.map_origin ?? { x: 0, y: 0 };
  requireValue(
    [dx, dy, m.width, m.height].every((x) => Number.isFinite(x) && x > 0),
    'Invalid grid or image dimensions',
  );
  const size = clamp(Math.round(dx), 20, 1000),
    scale = size / dx;
  const width = Math.round(m.width * scale),
    height = Math.round(m.height * scale);
  requireValue(Math.max(width, height) <= 32768, 'Map too large');
  let type = 1;
  if (kind === 'hex') {
    type = new Map([
      ['odd_row', 2],
      ['even_row', 3],
      ['odd_col', 4],
      ['even_col', 5],
    ]).get(topo.offset);
    requireValue(type, 'Invalid hex offset');
  } else if (kind === 'isometric' || kind === 'gridless') {
    type = 0;
    if (kind === 'isometric')
      warn('Isometric maps import gridless; no perspective transform is applied.');
  } else if (topo.type && kind !== 'square') throw Error('Unknown grid topology');
  if (dx !== dy && type === 1)
    warn('Map has different horizontal and vertical grid spacing; Foundry uses the horizontal spacing.');
  const grid = {
    type,
    size,
    distance: num(r.units_per_grid, 5),
    units: label(r.unit_name || 'ft'),
    alpha: 0.15,
  };
  const color = manifest.extensions?.foundryvtt?.grid_color;
  if (typeof color === 'string' && tint(color.slice(0, 7))) grid.color = color.slice(0, 7);
  function point(p) {
    const x = (p?.x - origin.x) * size,
      y = (p?.y - origin.y) * dy * scale;
    requireValue(
      [x, y].every((n) => Number.isFinite(n) && Math.abs(n) < 100000),
      'Invalid map coordinate',
    );
    return [Math.round(x), Math.round(y)];
  }
  return { grid, width, height, point };
}
function light(l, c) {
  const [x, y] = c.point(l.position),
    anim = l.animation ?? {},
    name = anim.type === 'flicker' ? 'torch' : anim.type;
  const type = [
    'flame',
    'torch',
    'revolving',
    'siren',
    'pulse',
    'chroma',
    'wave',
    'fog',
    'sunburst',
    'ghost',
    'energy',
    'vortex',
    'fairy',
    'starlight',
  ].includes(name)
    ? name
    : null;
  return {
    _id: c.id(),
    name: label(l.name ?? l.id),
    x,
    y,
    elevation: c.base + num(l.position.z),
    levels: [c.level],
    walls: true,
    hidden: l.properties?.visibility === 'gm_only',
    rotation: (num(l.cone?.rotation) + 180) % 360,
    config: {
      angle: clamp(num(l.cone?.arc, 360), 1, 360),
      color: tint(l.color),
      dim: Math.max(0, num(l.dim_radius)),
      bright: Math.max(0, num(l.bright_radius)),
      attenuation: l.decay === 'inverse_square' ? 0.8 : 0.5,
      animation: {
        type,
        speed: clamp(Math.round(3 * num(anim.speed, 1)), 1, 10),
        intensity: clamp(Math.round(20 * num(anim.intensity_variance, 0.25)), 1, 10),
      },
    },
    flags: flags({ sourceId: l.id, decay: l.decay }),
  };
}
function bounds(b, c) {
  if (b?.shape === 'circle') {
    const [x, y] = c.point(b.center);
    requireValue(b.radius > 0 && Number.isFinite(b.radius), 'Invalid circle');
    return { type: 'circle', x, y, radius: b.radius * c.grid.size };
  }
  const points = b?.points ?? b?.path;
  requireValue(Array.isArray(points) && points.length >= 3, 'Invalid polygon');
  return { type: 'polygon', points: points.flatMap(c.point) };
}
function region(c, name, shape, meta) {
  return {
    _id: c.id(),
    name: label(name),
    shapes: [shape],
    levels: [c.level],
    elevation: { bottom: c.base, top: c.top },
    visibility: 4,
    behaviors: [],
    flags: flags(meta),
  };
}
function extras(m, c, scene) {
  const e = m.entities;
  for (const l of e.lights ?? []) scene.lights.push(light(l, c));
  for (const z of e.audio?.zones ?? []) {
    const path = c.asset(z.audio_uri);
    if (!path) {
      c.warn(`Missing audio: ${z.id}`);
      continue;
    }
    const pts = z.points ?? z.bounds?.points;
    const center =
      z.center ??
      (pts?.length
        ? {
            x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
            y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
          }
        : null);
    if (!center) {
      c.warn(`Unsupported audio zone shape: ${z.id}.`);
      continue;
    }
    const [x, y] = c.point(center);
    if (pts) c.warn(`${z.id}: audio zone converted to a circular sound source.`);
    scene.sounds.push({
      _id: c.id(),
      name: label(z.name ?? z.id),
      x,
      y,
      path,
      levels: [c.level],
      elevation: c.base + num(center.z),
      radius: Math.max(1, num(z.fade_radius, num(z.radius, 3)) * c.grid.distance),
      walls: z.muffled_by_geometry !== false,
      volume: clamp(num(z.volume_max, 0.7), 0, 1),
      repeat: true,
      easing: true,
      flags: flags({ sourceId: z.id }),
    });
  }
  for (const w of e.emitters ?? []) {
    if (
      w.is_global &&
      ['rain', 'rainStorm', 'snow', 'leaves', 'blizzard', 'fog'].includes(w.type) &&
      (!scene.weather || scene.weather === w.type)
    )
      scene.weather = w.type;
    else {
      if (w.bounds)
        scene.regions.push(
          region(c, w.name ?? w.id, bounds(w.bounds, c), { sourceId: w.id, emitter: w.type }),
        );
      c.warn(`${w.id}: local or conflicting weather was not imported.`);
    }
  }
}
export function gateClosed(gate, walls) {
  if (!gate) return false;
  const matching = Array.from(walls).filter((w) => gate.ids.includes(w.id ?? w._id));
  return (
    !matching.length || matching.some((w) => !gate.allowed.includes(['closed', 'open', 'locked'][w.ds]))
  );
}
export function translate(
  packs,
  {
    id,
    asset,
    stack = true,
    floorHeight = 10,
    vision = true,
    daylight = true,
    batch = id(),
    interaction = false,
  },
) {
  const scenes = [],
    warnings = packs.flatMap((a) => a.warnings),
    warn = (s) => {
      if (warnings.length < 120) warnings.push(label(s));
    };
  requireValue(floorHeight >= 1 && floorHeight <= 1000, 'Invalid floor spacing');
  const landings = [],
    events = [];
  requireValue(new Set(packs.map((a) => a.name)).size === packs.length, 'Duplicate archive names');
  for (const a of packs) {
    const groups = new Map();
    for (const m of a.maps) {
      const p = projection(m, a.manifest, warn),
        z = num(m.entry.z_index),
        base = z * floorHeight;
      const key = JSON.stringify([p.grid, p.width, p.height]);
      let s = groups.get(key);
      if (!s || !stack || s.levels.some((l) => l.elevation.bottom === base)) {
        s = {
          _id: id(),
          name: label(m.entry.name ?? m.entry.slug),
          grid: p.grid,
          width: p.width,
          height: p.height,
          padding: 0,
          levels: [],
          walls: [],
          lights: [],
          regions: [],
          tiles: [],
          sounds: [],
          navigation: false,
          tokenVision: vision,
          environment: { globalLight: { enabled: daylight } },
          flags: flags({ batch, archive: label(a.name), campaign: label(a.manifest.campaign_name) }),
        };
        groups.set(key, s);
        scenes.push(s);
      }
      const top = base + floorHeight,
        level = id(),
        src = asset(a, m.image);
      requireValue(src, `No image for ${m.entry.slug}`);
      const c = { ...p, base, top, level, id, asset: (k) => asset(a, k), warn };
      s.levels.push({
        _id: level,
        name: label(m.entry.name ?? m.entry.slug),
        elevation: { bottom: base, top },
        background: { src },
        flags: flags({ sourceId: m.entry.id, slug: m.entry.slug }),
      });
      if (s.levels.length === 1 || z === 0) {
        s.initialLevel = level;
        s.name = label(m.entry.name ?? m.entry.slug);
        s.initial = { x: p.width / 2, y: p.height / 2, scale: 1 };
      }
      const geo = convertGeometry(m.geo.geometry, c);
      for (const k of ['walls', 'tiles', 'regions'])
        for (const obj of geo[k]) {
          if (obj.name) obj.name = label(obj.name);
          s[k].push(obj);
        }
      extras(m, c, s);
      let hasDefault = false;
      for (const l of m.entities.landing_zones ?? []) {
        const [x, y] = p.point({ x: l.coordinates[0], y: l.coordinates[1] });
        requireValue(x >= 0 && x < p.width && y >= 0 && y < p.height, `Landing ${l.id} outside map`);
        const r = region(
          c,
          l.name ?? l.id,
          { type: 'circle', x, y, radius: p.grid.size * 0.49 },
          { sourceId: l.id, landing: true, heading: l.heading_degrees },
        );
        // A full-height destination leaves descending tokens hovering above the floor.
        r.elevation = { bottom: base, top: base, topInclusive: true };
        s.regions.push(r);
        landings.push({ a, m, r, s, l });
        if (l.is_default) {
          requireValue(!hasDefault, 'Multiple default landings');
          hasDefault = true;
          if (level === s.initialLevel)
            s.initial = { x, y, scale: clamp(num(l.properties?.camera_zoom_level, 1), 0.25, 3) };
        }
      }
      for (const ev of m.entities.events ?? []) events.push({ a, m, s, c, ev });
    }
  }
  for (const { a, m, s, c, ev } of events) {
    const r = region(c, ev.name ?? ev.id, bounds(ev.trigger_bounds, c), {
      sourceId: ev.id,
      event: true,
    });
    s.regions.push(r);
    if (ev.type !== 'teleport') {
      warn(`${ev.id}: ${ev.type} was kept as an inactive region.`);
      continue;
    }
    const uri = ev.destination?.uri,
      match = /^(internal|relative):\/\/([^#]+)#([^#]+)$/.exec(uri);
    requireValue(match, `Invalid destination: ${uri}`);
    const [, kind, target, land] = match;
    const hits = landings.filter(
      (t) =>
        t.l.id === land &&
        (kind === 'relative'
          ? t.a.name === target
          : t.a === a && [t.m.entry.id, t.m.entry.slug].includes(target)),
    );
    requireValue(
      hits.length === 1,
      `Route target not found or ambiguous: ${uri}. Select all connected archives together.`,
    );
    const dest = hits[0];
    let gate = null;
    if (ev.portal_dependency) {
      const dep = ev.portal_dependency,
        ids = s.walls
          .filter((w) => w.levels.includes(c.level) && w.door && w.flags[MOD].sourceId === dep.portal_id)
          .map((w) => w._id);
      requireValue(ids.length, `Missing door ${dep.portal_id}`);
      gate = {
        ids,
        allowed: (dep.allowed_states ?? ['open']).filter((x) =>
          ['open', 'closed', 'locked'].includes(x),
        ),
      };
      warn(`${ev.id}: Keep Wayfarer enabled to sync this route with its door.`);
    }
    if (ev.conditions?.allowed_modes?.length) warn(`${ev.id}: Movement-mode filter was not applied.`);
    const system = {
      destinations: [`Scene.${dest.s._id}.Region.${dest.r._id}`],
      placement: ev.destination.relative_offset ? 'relative' : 'center',
      snap: true,
      choice: interaction || !!ev.conditions?.requires_interaction,
      revealed: false,
    };
    if (ev.destination.fade_transition) system.transition = { type: 'fade', duration: 800 };
    r.behaviors.push({
      _id: id(),
      name: `Travel to ${label(dest.l.name ?? dest.l.id)}`,
      type: 'teleportToken',
      system,
      disabled: gateClosed(gate, s.walls),
      flags: flags({ gate }),
    });
  }
  return { scenes, warnings, batch };
}
