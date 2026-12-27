import { readArchive } from './archive.mjs';
import { translate, gateClosed } from './translate.mjs';
import { MOD, importFlags } from './identity.mjs';

const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const id = () => foundry.utils.randomID();
const gm = () => {
  if (!game.user?.isGM) throw Error('Only a GM can import UVTT archives.');
};
const SceneDoc = () => CONFIG.Scene.documentClass;
const PlaylistDoc = () => CONFIG.Playlist.documentClass;
const check = (ok, msg) => {
  if (!ok) throw Error(msg);
};
let busy = false;
async function inspect(files, options = {}) {
  gm();
  const packs = [],
    paths = new Map(),
    uploads = [],
    batch = id();
  check(
    files.length && files.length <= 16 && [...files].reduce((n, f) => n + f.size, 0) <= 256 * 1024 ** 2,
    'Choose up to 16 archives (256 MiB total).',
  );
  const dir = `worlds/${game.world.id}/${MOD}-${batch.toLowerCase()}`;
  let bytes = 0;
  for (const file of files) {
    const a = await readArchive(file);
    packs.push(a);
    paths.set(a, new Map());
    for (const b of a.assets.values()) bytes += b.size;
    check(bytes <= 320 * 1024 ** 2, 'Media exceeds 320 MiB. Select fewer archives.');
    for (const m of a.maps) {
      const b = a.assets.get(m.image);
      check(b?.type.startsWith('image/'), `No background image found for ${m.entry.slug}.`);
      const bmp = await createImageBitmap(b);
      m.width = bmp.width;
      m.height = bmp.height;
      bmp.close();
      check(m.width * m.height <= 64000000, 'Background exceeds 64 megapixels.');
    }
  }
  function asset(a, key) {
    const blob = a.assets.get(key);
    if (!blob) return null;
    const table = paths.get(a);
    if (!table.has(key)) {
      const suffix = key.split('.').pop().toLowerCase();
      check(/^(webp|png|jpe?g|ogg|wav|webm|mp3|m4a|flac)$/.test(suffix), 'Unsupported media extension');
      const name = `map-${uploads.length + 1}.${suffix}`;
      uploads.push(new File([blob], name, { type: blob.type }));
      table.set(key, `${dir}/${name}`);
    }
    return table.get(key);
  }
  const plan = translate(packs, { ...options, batch, id, asset });
  for (const data of plan.scenes) {
    const doc = new (SceneDoc())(data, { strict: true });
    doc.validate({ strict: true });
    for (const k of ['walls', 'tiles', 'regions', 'lights', 'sounds', 'levels'])
      check(doc[k].size === data[k].length, `Invalid ${k} in ${data.name}`);
  }
  const archives = new Set(plan.scenes.map((s) => s.flags[MOD].archive));
  for (const archive of archives) {
    if (game.scenes.some((s) => importFlags(s)?.archive === archive))
      plan.warnings.push(`A previous import used the filename ${archive}. This import creates new scenes.`);
  }
  return { ...plan, dir, uploads };
}
async function install(plan, progress = () => {}) {
  gm();
  check(!busy, 'An import is already running.');
  busy = true;
  const { scenes, playlists = [], batch, uploads, dir, warnings } = plan;
  let created = [],
    playlistIds = [];
  try {
    check(!game.scenes.some((s) => s.flags[MOD]?.batch === batch), 'This batch was already imported.');
    const picker = foundry.applications.apps.FilePicker.implementation;
    await picker.createDirectory('data', dir, { notify: false });
    for (const file of uploads) {
      progress(`Uploading ${file.name}`);
      const result = await picker.upload('data', dir, file, {}, { notify: false });
      check(result?.path === `${dir}/${file.name}`, `Could not upload ${file.name}`);
    }
    progress('Creating scenes and travel links…');
    const P = PlaylistDoc();
    if (playlists.length) {
      const made = await P.createDocuments(playlists, {
        keepId: true,
        keepEmbeddedIds: true,
        renderSheet: false,
      });
      check(made.length === playlists.length, 'Not all audio playlists were created.');
      for (const pl of made) {
        const input = playlists.find((x) => x._id === pl.id);
        check(input, 'Playlist ID changed');
        check(pl.sounds.size === input.sounds.length, `Could not save ${pl.name}`);
        playlistIds.push(pl.id);
      }
    }
    const C = SceneDoc();
    created = await C.createDocuments(scenes, {
      keepId: true,
      keepEmbeddedIds: true,
      renderSheet: false,
    });
    check(created.length === scenes.length, 'Not all scenes were created.');
    for (const s of created) {
      const input = scenes.find((x) => x._id === s.id);
      check(input, 'Scene ID changed');
      for (const k of ['levels', 'walls', 'lights', 'sounds', 'tiles', 'regions'])
        check(s[k].size === input[k].length, `Could not save ${k}`);
      for (const r of s.regions) {
        check(
          r.behaviors.size === input.regions.find((x) => x._id === r.id)?.behaviors.length,
          `Could not save ${r.name}`,
        );
        for (const b of r.behaviors)
          if (b.type === 'teleportToken')
            for (const uuid of b.system.destinations)
              check(
                fromUuidSync(uuid, { relative: b })?.documentName === 'Region',
                `Broken route: ${r.name}`,
              );
      }
      try {
        const { thumb } = await s.createThumbnail();
        if (thumb) await s.update({ thumb });
      } catch {
        warnings.push(`Thumbnail unavailable for ${s.name}; regenerate it from Scenes.`);
      }
    }
    return created;
  } catch (e) {
    const ours = game.scenes.filter(
      (s) => s.flags[MOD]?.batch === batch && scenes.some((x) => x._id === s.id),
    );
    if (ours.length && !plan.committed) await SceneDoc().deleteDocuments(ours.map((s) => s.id));
    const madePlaylists = game.playlists.filter((p) => playlistIds.includes(p.id));
    if (madePlaylists.length && !plan.committed)
      await PlaylistDoc().deleteDocuments(madePlaylists.map((p) => p.id));
    const reason = e.message.replace(/[.!?]+$/, '');
    throw Error(`${reason}. Some uploaded files may remain in ${dir}.`);
  } finally {
    busy = false;
  }
}
async function importFiles(files, options) {
  const plan = await inspect(files, options);
  const docs = await install(plan);
  plan.committed = true;
  return { ids: docs.map((s) => s.id), warnings: plan.warnings };
}
function open() {
  gm();
  const old = document.querySelector('#uvtt-v2-importer');
  if (old) return old.focus();
  const d = document.createElement('dialog');
  d.id = 'uvtt-v2-importer';
  d.setAttribute('aria-labelledby', 'uvtt-v2-importer-title');
  d.innerHTML = `<h2 id="uvtt-v2-importer-title">Import UVTT v2</h2>
 <input aria-label="UVTT v2 archives" type="file" multiple accept=".uvtt2z,.gvtt">
 <section><label><input type="checkbox" name="stack" checked>Stack matching floors</label><label>Floor spacing <input type="number" name="floorHeight" min="1" max="1000" value="10"></label>
 <label><input type="checkbox" name="vision" checked>Token vision</label><label><input type="checkbox" name="daylight" checked>Global light</label>
 <label><input type="checkbox" name="interaction">Confirm travel</label></section>
 <p class="hint">Put matching floors into one scene as Levels — uncheck for one scene per floor.</p>
 <div></div><output aria-live="polite"></output>
 <footer><button type="button">Cancel</button><button type="button" disabled>Import</button></footer>`;
  document.body.append(d);
  const [cancel, run] = d.querySelectorAll('button'),
    file = d.querySelector('input'),
    out = d.querySelector('output'),
    list = d.querySelector('div');
  let plan = null,
    loading = false,
    urls = [];
  function clear() {
    list.replaceChildren();
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
  }
  const lock = (v) => {
    loading = v;
    for (const e of d.querySelectorAll('input,button')) e.disabled = v;
    run.disabled = v || !plan;
  };
  d.oncancel = (e) => {
    if (loading) e.preventDefault();
  };
  cancel.onclick = () => d.close();
  d.onclose = () => {
    clear();
    d.remove();
  };
  d.onchange = async () => {
    plan = null;
    clear();
    lock(true);
    out.className = '';
    run.textContent = 'Import';
    if (!file.files.length) {
      out.textContent = '';
      lock(false);
      return;
    }
    out.textContent = 'Checking maps…';
    try {
      const opts = Object.fromEntries(
        [...d.querySelectorAll('input[name]')].map((i) => [
          i.name,
          i.type === 'checkbox' ? i.checked : i.valueAsNumber,
        ]),
      );
      plan = await inspect(file.files, opts);
      for (const s of plan.scenes) {
        const row = document.createElement('article'),
          img = document.createElement('img'),
          span = document.createElement('span');
        const bg = s.levels.find((l) => l._id === s.initialLevel).background.src;
        img.src = URL.createObjectURL(plan.uploads.find((f) => bg.endsWith('/' + f.name)));
        urls.push(img.src);
        img.alt = '';
        span.textContent = `${s.name}\n${count(1, 'scene')} with ${count(s.levels.length, 'level')} · ${count(s.walls.length, 'wall')} · ${count(s.lights.length, 'light')} · ${count(s.sounds.length, 'sound')} · ${count(s.regions.length, 'region')}`;
        row.append(img, span);
        list.append(row);
      }
      const routes = plan.scenes
        .flatMap((s) => s.regions)
        .filter((r) => r.behaviors.some((b) => b.type === 'teleportToken')).length;
      out.textContent = [count(routes, 'travel link'), ...new Set(plan.warnings)].join('\n');
      run.textContent = `Import ${count(plan.scenes.length, 'scene')}`;
    } catch (e) {
      plan = null;
      out.className = 'bad';
      out.textContent = e.message;
    } finally {
      lock(false);
    }
  };
  run.onclick = async () => {
    if (!plan || loading) return;
    lock(true);
    try {
      const docs = await install(plan, (m) => (out.textContent = m));
      plan.committed = true;
      ui.notifications.info(`Imported ${count(docs.length, 'scene')}.`);
      d.close();
    } catch (e) {
      console.error(e);
      out.className = 'bad';
      out.textContent = e.message;
      plan = null;
      lock(false);
    }
  };
  d.showModal();
}
function button(el) {
  if (!game.user?.isGM || !el || el.querySelector('[data-uvtt-v2-importer]')) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('data-uvtt-v2-importer', '');
  b.textContent = 'Import UVTT v2';
  b.onclick = open;
  el.querySelector('.directory-header .header-actions')?.after(b);
}
Hooks.on('renderSceneDirectory', (_, el) => button(el));
async function sync(s) {
  if (!game.users.activeGM?.isSelf) return;
  for (const r of s.regions)
    for (const b of r.behaviors) {
      const meta = importFlags(b);
      if (!meta?.gate) continue;
      const closed = gateClosed(meta.gate, s.walls);
      // A statically disabled route stays disabled; a lock message shows only
      // while the door is in a state the route does not accept.
      const disabled = meta.lockMessage ? !closed : meta.staticDisabled === true || closed;
      if (b.disabled !== disabled) await b.update({ disabled });
    }
}
Hooks.on('updateWall', (wall, change) => {
  if ('ds' in change) void sync(wall.parent);
});
Hooks.on('deleteWall', (wall) => void sync(wall.parent));
Hooks.once('ready', () => {
  if (!game.user.isGM) return;
  game.modules.get(MOD).api = { inspect, importFiles, open };
  button(document.querySelector('#scenes'));
  for (const s of game.scenes) if (importFlags(s)) void sync(s);
});
