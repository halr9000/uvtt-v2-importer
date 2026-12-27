"""Run from repository root: python -B -m unittest discover -s tests -p demo_test.py"""
import base64
import hashlib
import io
import json
import math
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

from PIL import Image, ImageChops
from tools import demo


class DemoTest(unittest.TestCase):
    def test_routes(self):
        routes = {slug: demo.routes(slug) for slug in ('tavern', 'cellar', 'ravine')}
        landings = {}
        for slug, data in routes.items():
            self.assertEqual(sum(p['is_default'] for p in data['landing_zones']), 1)
            for p in data['landing_zones']:
                self.assertNotIn(p['id'], landings)
                landings[p['id']] = slug
                distances = []
                for e in data['events']:
                    self.assertNotIn('portal_dependency', e)
                    t = e['trigger_bounds']
                    self.assertEqual((t['shape'], t['radius']), ('circle', .48))
                    xy = [t['center'][k] for k in 'xy']
                    self.assertTrue(all(x % 1 == .5 for x in xy + p['coordinates']))
                    distances.append(math.dist(xy, p['coordinates']))
                self.assertEqual(min(distances), 1)
        edges = []
        for slug, data in routes.items():
            for e in data['events']:
                self.assertEqual(e['type'], 'teleport')
                uri, key = e['destination']['uri'].split('#')
                target = landings[key]
                edges.append((slug, target))
                if 'ravine' in (slug, target):
                    self.assertEqual(uri, 'relative://' + ('ravine' if target == 'ravine' else 'willowcross') + '.uvtt2z')
                else:
                    self.assertEqual(uri, 'internal://' + target)
        self.assertCountEqual(edges, [('tavern','cellar'), ('cellar','tavern'),
                                      ('cellar','ravine'), ('ravine','cellar')])

    @unittest.skipUnless(all(p.is_file() for p in demo.SOURCE.values()), 'Optional private map fixtures absent from data/')
    def test_archives(self):
        with tempfile.TemporaryDirectory() as tmp:
            demo.build(Path(tmp), demo.SOURCE)
            for name, ids in [('willowcross', ['tavern', 'cellar']), ('ravine', ['ravine'])]:
                with ZipFile(Path(tmp) / (name + '.uvtt2z')) as z:
                    self.assertIsNone(z.testzip())
                    expected = {k: hashlib.sha256(z.read(k)).hexdigest() for k in z.namelist()
                                if k != 'manifest.hash'}
                    self.assertEqual(expected, {s[66:]: s[:64] for s in z.read('manifest.hash').decode().splitlines()})
                    catalog = json.loads(z.read('manifest.json'))['map_catalog']
                    self.assertEqual([m['id'] for m in catalog], ids)
                    for m in catalog:
                        slug = m['id']
                        self.assertEqual(m['z_index'], -1 if slug == 'cellar' else 0)
                        geo = json.loads(z.read(m['path'] + 'geometry.json'))
                        self.assertEqual(geo['resolution']['grid_size'], dict(x=64, y=64))
                        g = geo['geometry']
                        e = json.loads(z.read(m['path'] + 'entities.json'))
                        self.assertEqual(e['events'], demo.routes(slug)['events'])
                        art = Image.open(io.BytesIO(z.read(m['image']['uri'])))
                        self.assertEqual(art.size, (1344,768))
                        if slug == 'cellar':
                            self.assertTrue(g['zones'] and e['lights'])
                            self.assertTrue(any('directional_blocks' in w for w in g['walls']))
                            self.assertTrue(any(p['type']=='bezier' for w in g['walls'] for p in w['path']))
                            continue
                        v1 = json.loads(demo.SOURCE[slug].read_bytes())
                        original = Image.open(io.BytesIO(base64.b64decode(v1['image'].split(',')[-1])))
                        box = ImageChops.difference(art, original).getbbox()
                        if box is None:
                            self.fail("Missing route marker")
                        self.assertLessEqual(box[2]-box[0], 64)
                        self.assertLessEqual(box[3]-box[1], 64)
                        def paths(items):
                            return [[dict(x=p['x'], y=p['y']) for p in w['path']] for w in items]
                        self.assertEqual(paths(g['walls']), v1['line_of_sight'])
                        self.assertEqual(paths(g['portals']), [p['bounds'] for p in v1['portals']])
                        if slug == 'tavern':
                            self.assertEqual(sum(p['type']=='window' for p in g['portals']), 8)
                            self.assertEqual([l['dim_radius'] for l in e['lights']], [l['range']*5 for l in v1['lights']])
