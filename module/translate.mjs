import { convertGeometry, regionHidden, regionVisibility, visibilityOf } from './geometry.mjs';
import { MOD } from './identity.mjs';

const list = (value) => (Array.isArray(value) ? value : []);
const validPoint = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const label = (s) =>
  String(s ?? '')
    .replace(/[<>{}\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 140) || 'Unnamed';
const text = (s) =>
  String(s ?? '')
    .replace(/[<>{}\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 200);
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const flags = (data) => ({ [MOD]: data });
const requireValue = (ok, msg) => {
  if (!ok) throw new Error(msg);
};
const tint = (s) => (/^#[0-9a-f]{6}$/i.test(s) ? s : null);

// Foundry scene weather presets. UVTT embers and magic have no equivalent.
const WEATHER_PRESETS = new Map([
  ['rain', 'rain'],
  ['rainStorm', 'rainStorm'],
  ['snow', 'snow'],
  ['leaves', 'leaves'],
  ['blizzard', 'blizzard'],
  ['fog', 'fog'],
]);
// A hex grid's offset parity decides its orientation: row offsets belong to
// pointy-top hexes, column offsets to flat-top hexes.
const HEX_ROWS = ['odd_row', 'even_row'];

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
    const orientation = topo.orientation;
    if (orientation === 'pointy_top' || orientation === 'flat_top')
      if ((orientation === 'pointy_top') !== HEX_ROWS.includes(topo.offset))
        warn(`Hex orientation ${orientation} does not match the ${topo.offset} offset; the offset was used.`);
  } else if (kind === 'isometric' || kind === 'gridless') {
    type = 0;
    if (kind === 'isometric') warn('Isometric maps import without a grid or perspective correction.');
  } else if (topo.type && kind !== 'square') throw Error('Unknown grid topology');
  if (dx !== dy && type === 1) warn('Unequal grid spacing. Foundry uses the horizontal spacing.');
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
  const visibility = visibilityOf(l);
  // Foundry lights have one hidden flag: a GM-only light is hidden from everyone.
  const hidden = visibility === 'gm_only' || visibility === 'hidden';
  if (visibility === 'gm_only')
    c.warn(`${l.id}: Foundry has no GM-only light; the light is hidden from every user.`);
  if (typeof l.sync_id === 'string') c.sync(l.sync_id, l.id);
  const meta = { sourceId: l.id, decay: l.decay };
  if (typeof l.sync_id === 'string') meta.syncId = l.sync_id;
  return {
    _id: c.id(),
    name: label(l.name ?? l.id),
    x,
    y,
    elevation: c.base + num(l.position.z),
    levels: [c.level],
    walls: true,
    hidden,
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
    flags: flags(meta),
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

function region(c, name, shape, meta, source) {
  const doc = {
    _id: c.id(),
    name: label(name),
    shapes: [shape],
    levels: [c.level],
    elevation: { bottom: c.base, top: c.top },
    visibility: source ? regionVisibility(source) : 4,
    behaviors: [],
    flags: flags(meta),
  };
  if (source && regionHidden(source)) doc.hidden = true;
  return doc;
}

const shapeBox = (shape) =>
  shape.type === 'circle'
    ? [shape.x - shape.radius, shape.y - shape.radius, shape.x + shape.radius, shape.y + shape.radius]
    : shape.points.reduce(
        (box, v, i) =>
          i % 2
            ? [box[0], Math.min(box[1], v), box[2], Math.max(box[3], v)]
            : [Math.min(box[0], v), box[1], Math.max(box[2], v), box[3]],
        [Infinity, Infinity, -Infinity, -Infinity],
      );

function mapRect(c) {
  return { type: 'polygon', points: [0, 0, c.width, 0, c.width, c.height, 0, c.height], hole: false };
}

// Foundry AmbientSound.radius is in grid distance units and Foundry scales it to
// scene pixels by grid.size / grid.distance. Its easing is a cosine falloff from
// the centre to the full radius, so the fade radius is added to the boundary.
function soundZone(c, z) {
  const path = c.asset(z.audio_uri);
  if (!path) {
    c.warn(`Missing audio: ${z.id}`);
    return null;
  }
  const pts = list(z.points ?? z.bounds?.points);
  let center = validPoint(z.center) ? z.center : null;
  let boundary = num(z.radius, 0);
  if (z.shape === 'polygon' || (!center && pts.length)) {
    if (pts.length < 3 || !pts.every(validPoint)) {
      c.warn(`Unsupported audio zone shape: ${z.id}.`);
      return null;
    }
    center = {
      x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
      y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
    };
    boundary = Math.max(...pts.map((p) => Math.hypot(p.x - center.x, p.y - center.y)));
    c.warn(`${z.id}: Converted the audio zone polygon to a circle.`);
  }
  if (!center || !Number.isFinite(boundary)) {
    c.warn(`Unsupported audio zone shape: ${z.id}.`);
    return null;
  }
  const [x, y] = c.point(center);
  const fade = Math.max(0, num(z.fade_radius, 0));
  const radius = (boundary + fade) * c.grid.distance;
  const visibility = visibilityOf(z);
  if (visibility === 'gm_only')
    c.warn(`${z.id}: Foundry has no GM-only sound; the sound is hidden from every user.`);
  if (Number.isFinite(z.muffling_factor))
    c.warn(`${z.id}: Muffling factor is not applied; Foundry muffles through walls at a fixed rate.`);
  if (typeof z.sync_id === 'string') c.sync(z.sync_id, z.id);
  const meta = { sourceId: z.id, boundary, fade };
  if (typeof z.sync_id === 'string') meta.syncId = z.sync_id;
  return {
    _id: c.id(),
    name: label(z.name ?? z.id),
    x,
    y,
    path,
    levels: [c.level],
    elevation: c.base + num(center.z),
    radius,
    walls: z.muffled_by_geometry !== false,
    hidden: visibility === 'gm_only' || visibility === 'hidden',
    volume: clamp(num(z.volume_max, 0.7), 0, 1),
    repeat: true,
    easing: fade > 0,
    flags: flags(meta),
  };
}

// Global music and ambience become one simultaneous Playlist per scene.
function collectTracks(source, c, tracks) {
  for (const [kind, channel] of [
    ['music', 'music'],
    ['ambience', 'environment'],
  ]) {
    const item = source?.[kind];
    if (!item || typeof item.uri !== 'string' || !item.uri) continue;
    if (tracks.some((t) => t.uri === item.uri)) continue;
    const path = c.asset(item.uri);
    if (!path) {
      c.warn(`Missing audio: ${item.uri}`);
      continue;
    }
    tracks.push({
      kind,
      channel,
      uri: item.uri,
      path,
      volume: clamp(num(item.volume, 0.5), 0, 1),
      fade: Math.max(0, num(item.crossfade_duration, 0)) * 1000,
      name: item.name ?? `${kind} ${item.uri.split('/').pop()}`,
    });
  }
}

function weatherRecord(c, w) {
  const preset = WEATHER_PRESETS.get(w.type);
  if (!preset) {
    c.warn(`${w.id}: ${w.type} weather has no Foundry preset.`);
    return null;
  }
  if (w.properties && typeof w.properties === 'object' && Object.keys(w.properties).length)
    c.warn(`${w.id}: Emitter intensity, speed, angle, colour, wind and collision settings are not applied.`);
  const record = {
    id: w.id,
    preset,
    level: c.level,
    elevation: { bottom: c.base, top: c.top },
    height:
      Number.isFinite(w.height?.bottom) || Number.isFinite(w.height?.top)
        ? { bottom: num(w.height?.bottom, -Infinity), top: num(w.height?.top, Infinity) }
        : null,
    shape: null,
  };
  if (w.is_global !== true && w.bounds) {
    try {
      const shape = bounds(w.bounds, c);
      const [x0, y0, x1, y1] = shapeBox(shape);
      // A local emitter that covers the whole map behaves as a global one.
      if (x0 > 0 || y0 > 0 || x1 < c.width || y1 < c.height) record.shape = shape;
    } catch {
      c.warn(`${w.id}: Invalid emitter bounds; weather was applied to the whole map.`);
    }
  }
  c.weather.push(record);
  return record;
}

function suppressWeather(c, name, shapes, level, meta) {
  return {
    _id: c.id(),
    name: label(name),
    shapes,
    levels: [level],
    visibility: 4,
    behaviors: [
      {
        _id: c.id(),
        type: 'suppressWeather',
        name: 'Weather shelter',
        system: {},
        disabled: false,
        flags: flags({ sourceId: meta.sourceId }),
      },
    ],
    flags: flags(meta),
  };
}

// Foundry weather is one preset per scene. Emitter heights decide which levels
// receive it, and local emitters carve a hole out of the rest of the map.
function resolveWeather(scene, mapByLevel, warn) {
  const records = scene._weather;
  if (!records.length) return;
  const levels = scene.levels.map((l) => [l._id, l.elevation]);
  const covers = (h, elevation) =>
    !h || (h.bottom < elevation.top && h.top > elevation.bottom);
  const eligible = records.filter((r) => covers(r.height, r.elevation));
  for (const r of records)
    if (!eligible.includes(r))
      warn(`${r.id}: Weather height does not reach this level; not applied.`);
  if (!eligible.length) {
    warn(`${records[0].id}: Weather height does not reach any level; no weather was applied.`);
    return;
  }
  const global = eligible.filter((r) => !r.shape);
  const primary = global[0] ?? eligible.find((r) => r.shape);
  scene.weather = primary.preset;
  for (const r of eligible)
    if (r.preset !== primary.preset)
      warn(`${r.id}: ${r.preset} weather conflicts with the scene-wide ${primary.preset}; not applied.`);
  const applied = eligible.filter((r) => r.preset === primary.preset);
  const covered = new Set();
  for (const r of applied) {
    if (r.shape) continue;
    for (const [lid, elevation] of levels) if (covers(r.height, elevation)) covered.add(lid);
  }
  for (const r of applied) if (r.shape) covered.add(r.level);
  for (const [lid, elevation] of levels) {
    if (covered.has(lid)) continue;
    const c = mapByLevel.get(lid);
    scene.regions.push(
      suppressWeather(c, `${primary.id} shelter`, [mapRect(c)], lid, {
        sourceId: primary.id,
        weatherExcluded: true,
      }),
    );
  }
  for (const r of applied) {
    if (!r.shape) continue;
    const c = mapByLevel.get(r.level);
    scene.regions.push(
      suppressWeather(
        c,
        `${r.id} local weather`,
        [mapRect(c), { ...r.shape, hole: true }],
        r.level,
        { sourceId: r.id, emitter: r.preset, localWeather: true },
      ),
    );
  }
}

function extras(a, m, c, scene, tracks) {
  const e = m.entities;
  for (const l of e.lights ?? []) scene.lights.push(light(l, c));
  for (const z of e.audio?.zones ?? []) {
    const sound = soundZone(c, z);
    if (sound) scene.sounds.push(sound);
  }
  collectTracks(e.audio, c, tracks);
  collectTracks(a.manifest.audio, c, tracks);
  for (const w of e.emitters ?? []) weatherRecord(c, w);
}

export function gateClosed(gate, walls) {
  if (!gate) return false;
  const matching = Array.from(walls).filter((w) => gate.ids.includes(w.id ?? w._id));
  return (
    !matching.length || matching.some((w) => !gate.allowed.includes(['closed', 'open', 'locked'][w.ds]))
  );
}

const TOGGLED_PROPERTIES = ['is_active', 'active', 'enabled'];

function actionValue(a) {
  if (a.action_type === 'trigger_event') return a.value !== false;
  return !(a.value === false || a.value === 'false' || a.value === 0 || a.value === 'off');
}

// Traps and switches act on other events. Foundry can toggle behaviors from a
// region event, so event -> property actions become toggleBehavior references.
function applyActions(rec, records, warn) {
  const enable = new Map();
  const kept = [];
  for (const a of list(rec.ev.actions)) {
    if (!a || typeof a !== 'object') continue;
    const target = records.find((t) => t.ev.id === a.target_id && t.s === rec.s);
    const toggles =
      a.action_type === 'trigger_event' ||
      (a.action_type === 'set_property' && TOGGLED_PROPERTIES.includes(a.property));
    if (toggles && target?.toggleable) {
      const uuid = `Scene.${rec.s._id}.Region.${target.r._id}.RegionBehavior.${target.toggleable._id}`;
      enable.set(uuid, actionValue(a));
      continue;
    }
    const item = { action: a.action_type, target: a.target_id, property: a.property };
    if (['string', 'number', 'boolean'].includes(typeof a.value)) item.value = a.value;
    kept.push(item);
  }
  const on = [...enable].filter(([, v]) => v).map(([u]) => u);
  const off = [...enable].filter(([, v]) => !v).map(([u]) => u);
  let toggler = null;
  if (on.length || off.length) {
    toggler = {
      _id: rec.c.id(),
      name: 'Trigger',
      type: 'toggleBehavior',
      system: { events: ['tokenEnter'], enable: on, disable: off },
      disabled: false,
      flags: flags({ sourceId: rec.ev.id }),
    };
    rec.r.behaviors.push(toggler);
  }
  if (kept.length) {
    rec.r.flags[MOD].actions = kept;
    warn(`${rec.ev.id}: ${kept.length} action(s) cannot run in Foundry and are recorded on the region.`);
  }
  if (!rec.toggleable) rec.toggleable = toggler;
  return toggler;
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
    playlists = [],
    warnings = packs.flatMap((a) => a.warnings),
    warn = (s) => {
      if (warnings.length < 120) warnings.push(label(s));
    };
  requireValue(floorHeight >= 1 && floorHeight <= 1000, 'Invalid floor spacing');
  const landings = [],
    events = [],
    records = [],
    synced = new Set();
  const sync = (syncId, sourceId) => {
    if (synced.has(syncId)) return;
    synced.add(syncId);
    warn(`${sourceId}: Sync group ${syncId} is recorded on each document but not enforced.`);
  };
  const tracks = new Map(),
    mapByLevel = new Map();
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
          _weather: [],
        };
        groups.set(key, s);
        scenes.push(s);
        tracks.set(s, []);
      }
      const top = base + floorHeight,
        level = id(),
        src = asset(a, m.image);
      requireValue(src, `No image for ${m.entry.slug}`);
      const c = {
        ...p,
        base,
        top,
        level,
        id,
        asset: (k) => asset(a, k),
        warn,
        sync,
        weather: s._weather,
      };
      mapByLevel.set(level, c);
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
      extras(a, m, c, s, tracks.get(s));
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
        if (typeof l.sync_id === 'string') {
          r.flags[MOD].syncId = l.sync_id;
          sync(l.sync_id, l.id);
        }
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
    const visibility = visibilityOf(ev);
    const r = region(c, ev.name ?? ev.id, bounds(ev.trigger_bounds, c), { sourceId: ev.id, event: true }, ev);
    if (ev.type !== undefined) r.flags[MOD].type = ev.type;
    if (typeof ev.sync_id === 'string') {
      r.flags[MOD].syncId = ev.sync_id;
      sync(ev.sync_id, ev.id);
    }
    s.regions.push(r);
    const rec = { a, m, s, c, ev, r, toggleable: null };
    records.push(rec);
    if (ev.type !== 'teleport') {
      if (ev.type === 'trap') {
        const pause = {
          _id: c.id(),
          name: 'Trap',
          type: 'pauseGame',
          system: { once: true },
          disabled: false,
          flags: flags({ sourceId: ev.id }),
        };
        r.behaviors.push(pause);
        rec.toggleable = pause;
        warn(`${ev.id}: Trap pauses once on entry; its effects are game-system specific.`);
      }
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
          ['open', 'closed', 'locked', 'broken'].includes(x),
        ),
      };
      warn(`${ev.id}: Keep UVTT v2 Importer enabled to sync this route with its door.`);
    }
    // Foundry has no key check or movement-mode filter, so a route that cannot
    // honestly fire for a walking player is imported disabled and flagged.
    const condition = ev.conditions ?? {};
    const blocked = [];
    if (condition.is_active === false) blocked.push('inactive');
    if (visibility === 'hidden') blocked.push('hidden region');
    if (typeof condition.key_item_required === 'string' && condition.key_item_required)
      blocked.push(`requires item ${label(condition.key_item_required)}`);
    const modes = list(condition.allowed_modes).filter((x) => typeof x === 'string');
    if (modes.length && !modes.includes('walking')) blocked.push(`modes ${modes.join('/')}`);
    if (modes.length && modes.includes('walking') && modes.length > 1)
      warn(`${ev.id}: Movement-mode filter was not applied; the route fires for every mode.`);
    if (blocked.length) warn(`${ev.id}: Travel route is disabled (${blocked.join(', ')}).`);
    const system = {
      destinations: [`Scene.${dest.s._id}.Region.${dest.r._id}`],
      placement: ev.destination.relative_offset ? 'relative' : 'center',
      snap: true,
      choice: interaction || !!condition.requires_interaction,
      revealed: false,
    };
    if (ev.destination.fade_transition) system.transition = { type: 'fade', duration: 800 };
    const travel = {
      _id: c.id(),
      name: `Travel to ${label(dest.l.name ?? dest.l.id)}`,
      type: 'teleportToken',
      system,
      disabled: blocked.length > 0 || gateClosed(gate, s.walls),
      flags: flags({ gate, staticDisabled: blocked.length > 0 }),
    };
    if (blocked.length) travel.flags[MOD].staticReason = blocked.join('; ');
    r.behaviors.push(travel);
    rec.toggleable = travel;
    const message = gate ? text(ev.portal_dependency.lock_feedback_message) : '';
    if (message)
      r.behaviors.push({
        _id: c.id(),
        name: 'Locked door message',
        type: 'displayScrollingText',
        system: { events: ['tokenAnimateIn'], text: message, color: '#ffffff', visibility: 1, once: false },
        disabled: !gateClosed(gate, s.walls),
        flags: flags({ gate, lockMessage: true }),
      });
  }
  for (const rec of records) applyActions(rec, records, warn);
  for (const s of scenes) {
    resolveWeather(s, mapByLevel, warn);
    const queue = tracks.get(s);
    if (queue.length) {
      const playlist = {
        _id: id(),
        name: label(`${s.name} audio`),
        channel: 'music',
        mode: 2,
        playing: true,
        sounds: queue.map((t) => ({
          _id: id(),
          name: label(t.name),
          path: t.path,
          channel: t.channel,
          playing: true,
          repeat: true,
          volume: t.volume,
          fade: Math.round(t.fade),
        })),
        flags: flags({ batch, archive: s.flags[MOD].archive }),
      };
      const fade = Math.max(0, ...queue.map((t) => t.fade));
      if (fade > 0) playlist.fade = Math.round(fade);
      playlists.push(playlist);
      s.playlist = playlist._id;
    }
    delete s._weather;
  }
  return { scenes, warnings, batch, playlists };
}
