"""Build both Wayfarer demo archives from local UVTT v1 maps. Requires Pillow."""
import argparse
import base64
import hashlib
import io
import json
import math
import random
from pathlib import Path
from zipfile import ZipFile, ZipInfo

from PIL import Image, ImageChops, ImageDraw, ImageFilter

INPUT = Path.home() / '.hermes/attachments'
OUTPUT = Path.home() / 'workspace/one-offs/uvtt-native'
SOURCE = {'tavern': INPUT / 'web-1f86f2a3125b93e9-willowcross-tavern.uvtt',
          'ravine': INPUT / 'web-10feada3d7628423-basalt-ravine.uvtt'}
NAMES = {'tavern': 'Willowcross Tavern', 'cellar': 'Willowcross Cellar', 'ravine': 'Basalt Ravine'}
# Each threshold pairs its painted trigger with the safe square on this side.
THRESHOLDS = {
    'tavern': [('tavern_stairs', (9.5, 8.5), (8.5, 8.5), 'internal://cellar#cellar_stairs')],
    'cellar': [('cellar_stairs', (9.5, 8.5), (9.5, 7.5), 'internal://tavern#tavern_stairs'),
               ('cellar_gate', (18.5, 5.5), (17.5, 5.5), 'relative://ravine.uvtt2z#ravine_gate')],
    'ravine': [('ravine_gate', (2.5, 5.5), (3.5, 5.5), 'relative://willowcross.uvtt2z#cellar_gate')],
}


def xy(x, y):
    return dict(x=x, y=y)


def routes(slug):
    landings, events = [], []
    for i, (key, trigger, arrival, uri) in enumerate(THRESHOLDS[slug]):
        landings.append(dict(id=key, name=key.replace('_', ' ').title(), is_default=i == 0,
                             coordinates=list(arrival)))
        events.append(dict(id='travel_' + key, type='teleport',
                           trigger_bounds=dict(shape='circle', center=xy(*trigger), radius=.48),
                           conditions=dict(requires_interaction=False),
                           destination=dict(type='intra_map' if uri.startswith('internal:') else 'inter_map',
                                            uri=uri)))
    return dict(landing_zones=landings, events=events)


HEIGHT = dict(bottom=0, top=10)
SIZE = (1344, 768)


def wall(key, points):
    return dict(id=key, type='standard', height=HEIGHT,
                path=[dict(type='line' if i else 'move', **p) for i, p in enumerate(points)])


def portal(key, points, door):
    return dict(wall(key, points), type='door' if door else 'window', state='closed',
                blocks=['movement', 'light', 'sight'] if door else ['movement'])


def light(key, x, y, color, radius, intensity=1):
    return dict(id=key, type='point', position=dict(x=x,y=y,z=5), color=color,
                dim_radius=radius, bright_radius=radius*.45, decay='inverse_square',
                animation=dict(type='flicker', speed=1.5, intensity_variance=.2*intensity))


def zone(key, points, traits):
    return dict(id=key, path=points, properties=dict(visibility='gm_only'), traits=traits)


def convert(slug, path):
    data = json.loads(path.read_bytes())
    image = Image.open(io.BytesIO(base64.b64decode(data['image'].split(',')[-1]))).convert('RGB')
    if image.size != SIZE or data['resolution']['pixels_per_grid'] != 64:
        raise ValueError('These routes require the original 21x12 maps at 64 px/grid')
    lines = data['line_of_sight'] + data['objects_line_of_sight']
    walls = [wall(f'{slug}_wall_{i}', p) for i,p in enumerate(lines)]
    # The supplied tavern encodes glazed openings as open v1 portals.
    doors = [portal(f'{slug}_portal_{i}', p['bounds'], p['closed']) for i,p in enumerate(data['portals'])]
    lamps = [light(f'{slug}_lamp_{i}', **p['position'], color='#'+p['color'][-6:],
                   radius=p['range']*5, intensity=p['intensity']) for i,p in enumerate(data['lights'])]
    zones = []
    if slug == 'ravine':
        for i, bank in enumerate(lines[-2:]):
            zones.append(zone(f'lava_{i}', bank[:-1], ['hazardous','fire']))
            walls[-2+i]['directional_blocks'] = dict(left_to_right=['movement'],right_to_left=['movement'])
            lamps.append(light(f'lava_glow_{i}',10.5,4.7+i*2.5,'#ff652a',15))
    return image, dict(walls=walls, portals=doors, zones=zones, overhead=[]), lamps


def pixels(p):
    return tuple(round(v*64) for v in p)


def box(x,y,r):
    return x-r,y-r,x+r,y+r


def marker(image, key, pos):
    # Enamel waystones: brass stair / turquoise mountain pass.
    stamp = Image.new('RGBA',(256,256))
    d = ImageDraw.Draw(stamp)
    stair = key.endswith('stairs')
    ink = '#ffda85' if stair else '#8affef'
    for r,c in [(109,'#160f0b'),(101,ink),(94,'#382217' if stair else '#103638')]:
        d.ellipse(box(128,128,r),c)
    d.ellipse(box(128,128,82),outline=ink,width=3)
    for x,y in [(128,29),(29,128),(227,128),(128,227)]:
        d.polygon([(x-11,y),(x,y-16),(x+11,y),(x,y+16)],ink)
    if stair:
        d.line([(76,174),(106,174),(106,144),(136,144),(136,114),(166,114),(166,84)],ink,12)
        a = 1 if key.startswith('tavern') else -1
        d.line([(106,101-a*22),(106,101+a*19)],ink,10)
        d.line([(86,101),(106,101+a*20),(126,101)],ink,10)
    else:
        d.line([(69,159),(114,92),(157,159),(69,159)],ink,10)
        d.line([(134,122),(151,102),(190,159),(155,159)],ink,10)
        d.ellipse(box(142,79,8),ink)
    x,y = pixels(pos)
    stamp = stamp.resize((64,64),Image.Resampling.LANCZOS)
    image.paste(stamp,(x-32,y-32),stamp)


# Wine vault to the west, a sunken spring in the north, and an eastward breach.
RIM = [(1,2),(2,1),(13,1),(14,2),(14,4),(19.5,4),(19.5,7),(14,7),
       (14,10),(13,11),(2,11),(1,10),(1,2)]
MASONRY = [RIM, [(6,1),(6,5)], [(6,6.5),(6,11)], [(8.65,7.9),(8.65,10.5),
            (10.35,10.5),(10.35,7.9)]]
LAMPS = [(1.45,5.6),(6.45,4.5),(6.45,8.7),(9.2,1.45),(13.55,7.55),(16,4.45)]


def cellar():
    walls = [wall(f'stone_{i}', [xy(*p) for p in line]) for i,line in enumerate(MASONRY)]
    spring = wall('spring', [xy(13.25,3)])
    for i in range(4):
        def arc(t,k):
            c,s = math.cos(t),math.sin(t)
            return xy(round(12+1.25*c-k*s,5),round(3+1.25*s+k*c,5))
        a,b = i*math.pi/2,(i+1)*math.pi/2
        spring['path'].append(dict(type='bezier',cp1=arc(a,.69036),cp2=arc(b,-.69036),to=arc(b,0)))
    spring['directional_blocks'] = dict(left_to_right=['movement'],right_to_left=['movement'])
    screen = wall('wine_screen',[xy(2,7.5),xy(4.5,7.5)])
    screen['directional_blocks'] = dict(left_to_right=['sight','light','movement'],right_to_left=['movement'])
    vault = portal('wine_door',[xy(6,5),xy(6,6.5)],True)
    zone1 = zone('spilt_wine',[xy(2,8),xy(5,8),xy(5,10),xy(2,10)],['difficult_terrain','wine'])
    lights = [light(f'sconce_{i}',x,y,'#ffae52',21) for i,(x,y) in enumerate(LAMPS)]
    lights += [light('spring_glow',12,3,'#54dedc',15),light('breach',18.5,5.5,'#65ffe6',12)]
    return paint(), dict(walls=walls+[spring,screen], portals=[vault], zones=[zone1], overhead=[]), lights


def paint():
    rng = random.Random(7001)
    ri = rng.randint
    im = Image.new('RGB',SIZE,'#27232a')
    d = ImageDraw.Draw(im,'RGBA')
    floor = Image.new('L',SIZE)
    ImageDraw.Draw(floor).polygon([pixels(p) for p in RIM],255)
    for y in range(0,768,32):
        x = -ri(10,65)
        while x < 1344:
            w = ri(34,74)
            n = ri(80,112)
            d.rounded_rectangle((x,y,x+w-1,y+30),5,(61,55,55))
            d.rounded_rectangle((x+1,y,x+w-2,y+27),4,(n+5,n,n-5))
            d.line((x+5,y+1,x+w-6,y+1),(255,232,185,68),2)
            if ri(0,4)==0:
                d.line([(x+8,y),(x+14,y+10),(x+13,y+15),(x+21,y+20)],(21,13,12,105))
            x += w
    # Cool slate bedrock and rubble beyond the masonry.
    rock = Image.new('RGB',SIZE,'#16151c')
    rd = ImageDraw.Draw(rock)
    for _ in range(4400):
        x,y,r = ri(0,1344),ri(0,768),ri(3,24)
        n = ri(26,48)
        points = [(x+ri(r//2,r)*math.cos(a),y+ri(r//2,r)*math.sin(a)) for a in range(7)]
        rd.polygon(points,(n,n,n+6),'#111117')
        rd.line(points[3:6],(n+12,n+11,n+14),2)
    im.paste(rock,mask=ImageChops.invert(floor))
    for _ in range(2300):
        x,y = ri(65,1245),ri(65,700)
        if floor.getpixel((x,y)):
            r = rng.choice([1,1,2,3])
            d.ellipse(box(x,y,r),(31,18,12,110))
            d.line((x-r,y-r,x+r,y-r),(207,177,122,110))
    for _ in range(95):
        x,y = int(rng.gauss(216,29)),int(rng.gauss(573,18))
        d.ellipse(box(x,y,ri(1,14)),(85,11,27,95))
    # Stair treads, iron-strapped oak door and a shuttered tasting screen.
    for i in range(11):
        y = 500+i*15
        n = 82+i*7
        d.rectangle((550,y,665,y+14),(n,n-30,n-54),'#1d1411',2)
        d.line((555,y+3,661,y+3),'#e1aa71',2)
        for x in (571,644):
            d.ellipse(box(x,y+8,2),'#2b1913')
    for x,y,w,h in [(375,315,18,106),(128,468,160,23)]:
        d.rectangle((x,y,x+w,y+h),'#78452c','#231716',3)
        for i in range(5):
            t = (i+.5)/5
            if w>h:
                d.line((x+w*t,y,x+w*t,y+h),'#281e1c',6)
            else:
                d.line((x,y+h*t,x+w,y+h*t),'#281e1c',5)
    # Contact shadows, then individually bevelled voussoirs.
    shade = Image.new('L',SIZE)
    for line in MASONRY:
        ImageDraw.Draw(shade).line([pixels(p) for p in line],224,58,joint='curve')
    im.paste((8,6,10),(0,0,*SIZE),shade.filter(ImageFilter.GaussianBlur(15)))
    def block(a,b,depth):
        x,y = a
        u,v = b
        length = math.dist(a,b)
        co,si = (u-x)/length,(v-y)/length
        def pt(s,t):
            return x+s*co-t*si,y+s*si+t*co
        n = ri(77,117)
        for inset,c in [(0,'#151319'),(2,(n-33,n-33,n-29)),(5,(n,n-1,n+2))]:
            k = depth-inset
            pts = [pt(inset,-k),pt(length-inset,-k),pt(length-inset,k),pt(inset,k)]
            d.polygon(pts,c)
        d.line(pts[:2],(n+42,n+38,n+26),2)
        d.line([pts[0],pts[-1]],(n+24,n+21,n+16),2)
    for line in MASONRY:
        for start,end in zip(line,line[1:]):
            a,b = pixels(start),pixels(end)
            count = round(math.dist(a,b)/39)
            pts = [(a[0]+(b[0]-a[0])*i/count,a[1]+(b[1]-a[1])*i/count) for i in range(count+1)]
            for p,q in zip(pts,pts[1:]):
                block(p,q,ri(15,18))
    # Cap the mitres with square dressed stone so diagonal walls have sealed joints.
    for p in RIM[:-1] + [(6,1),(6,11),(8.65,10.5),(10.35,10.5)]:
        x,y = pixels(p)
        for r,c in [(21,'#141217'),(18,'#47454a'),(15,'#96908b'),(12,'#746e69')]:
            d.rounded_rectangle(box(x,y,r),radius=4,fill=c)
        d.line((x-11,y-11,x+11,y-11),'#b2aba3',2)
    # Cistern and rippling water.
    x,y = pixels((12,3))
    d.ellipse(box(x,y,93),'#1b1818')
    d.ellipse(box(x,y,73),'#103944')
    for i in range(30):
        r,a = ri(8,68),ri(0,360)
        d.arc(box(x,y,r),a,a+ri(32,123),'#2f8283',ri(1,3))
    ring = [(x+80*math.cos(i*math.pi/8),y+80*math.sin(i*math.pi/8)) for i in range(17)]
    for p,q in zip(ring,ring[1:]):
        block(p,q,12)
    # Coopered heads, hoops, and bungs; vary grain angle on each lid.
    def cask(x,y,r):
        d.ellipse(box(x+4,y+6,r+4),(14,9,5,149))
        for k,c in [(0,'#180f0b'),(2,'#85755e'),(4,'#302620'),(6,'#ba7d48'),(8,'#85512f')]:
            d.ellipse(box(x,y,r-k),c)
        a = rng.random()*math.pi
        for offset in range(8-r,r-8,3):
            half = math.sqrt((r-8)**2-offset**2)
            d.line([(x+t*math.cos(a)-offset*math.sin(a),y+t*math.sin(a)+offset*math.cos(a))
                    for t in [-half,half]],'#482718' if offset%2 else '#aa7042',1)
        d.arc(box(x,y,r-3),175,302,'#d6c8a0',2)
        d.ellipse(box(x+6,y-6,4),'#ca9055','#311b11',2)
    for x0,y0,n,m in [(128,128,4,3),(464,128,2,2),(123,422,3,1),(764,550,2,2),(122,642,3,1)]:
        for row in range(m):
            for col in range(n):
                cask(x0+col*61+ri(-4,4),y0+row*58+ri(-4,4),ri(22,28))
    for x,y in [(470,289),(469,350),(1030,403),(1090,403),(304,643)]:
        d.rectangle(box(x+4,y+4,29),(14,9,6,142))
        d.rectangle(box(x,y,28),'#62391e','#201813',3)
        for i in range(-21,26,9):
            d.line((x+i,y-25,x+i,y+25),'#8f5c32',7)
        for j in (-1,1):
            d.line((x-24,y-24*j,x+24,y+24*j),'#402510',10)
            d.line((x-24,y-24*j,x+24,y+24*j),'#b48150',6)
            for k in (-1,1):
                d.ellipse(box(x+23*k,y+23*k*j,2),'#231813')
    # A faded compass rose inlaid at the crossing.
    x,y = pixels((9.5,5.5))
    for r in (83,78,60,24):
        d.ellipse(box(x,y,r),outline=(219,174,103,155),width=2)
    for i in range(8):
        a = i*math.pi/4
        tip = 80 if i%2==0 else 56
        for sign,c in [(-1,(194,146,78,170)),(1,(67,46,27,165))]:
            d.polygon([(x,y),(x+tip*math.cos(a),y+tip*math.sin(a)),
                       (x+20*math.cos(a+.41*sign),y+20*math.sin(a+.41*sign))],c)
    d.ellipse(box(x,y,13),'#375654','#d4ad69',3)
    # A cool base with additive amber pools and sharp golden flames.
    im = ImageChops.multiply(im,Image.new('RGB',SIZE,(161,161,184)))
    glow = Image.new('RGB',SIZE)
    def halo(pos,r,color):
        x,y = pixels(pos)
        mask = Image.radial_gradient('L').resize((2*r,2*r)).point(lambda v: int(255*max(0,1-v/180)**2))
        glow.paste(color,(x-r,y-r,x+r,y+r),mask)
    for pos in LAMPS:
        x,y = pixels(pos)
        d = ImageDraw.Draw(im)
        for r,c in [(14,'#231713'),(11,'#b97936'),(9,'#5d2d14'),(7,'#ff9210'),(4,'#ffffb1')]:
            d.ellipse(box(x,y,r),c)
        halo(pos,217,(157,87,27))
    halo((12,3),158,(0,101,115))
    halo((18.5,5.5),155,(0,114,124))
    im = ImageChops.add(im,glow)
    for scale,amount in [(9,11),(2,8),(1,7)]:
        size = (1344//scale,768//scale)
        noise = Image.frombytes('L',size,rng.randbytes(math.prod(size))).resize(SIZE,Image.Resampling.BILINEAR)
        grain = noise.point(lambda n:128+round((n-128)*amount/128))
        im = ImageChops.add(im,grain.convert('RGB'),offset=-128)
    return im


def encode(**fields):
    return json.dumps(dict(format_version='2.0.0',**fields), indent=2).encode()


def build(output, source):
    output.mkdir(parents=True, exist_ok=True)
    resolution = dict(map_origin=xy(0,0),grid_size=xy(64,64),units_per_grid=5,
                      unit_name='ft',topology=dict(type='square'))
    for name,slugs in [('willowcross', ['tavern','cellar']),('ravine',['ravine'])]:
        files, catalog = {}, []
        for slug in slugs:
            image,geometry,lights = cellar() if slug == 'cellar' else convert(slug,source[slug])
            for key,trigger,_,_ in THRESHOLDS[slug]:
                marker(image,key,trigger)
            folder = f'maps/{slug}/'
            asset = f'assets/{slug}.webp'
            catalog.append(dict(id=slug,slug=slug,name=NAMES[slug],path=folder,
                                z_index=-1 if slug=='cellar' else 0,image=dict(uri=asset)))
            stream = io.BytesIO()
            image.save(stream, format='WEBP', lossless=True, method=3)
            files[asset] = stream.getvalue()
            files[folder+'geometry.json'] = encode(resolution=resolution,geometry=geometry)
            files[folder+'entities.json'] = encode(lights=lights,**routes(slug))
        files['manifest.json'] = encode(uvtt_version='2.0.0', campaign_name=NAMES[slugs[0]],map_catalog=catalog)
        files['manifest.hash'] = ''.join(f'{hashlib.sha256(data).hexdigest()}  {path}\n'
                                        for path,data in sorted(files.items())).encode()
        with ZipFile(output / (name+'.uvtt2z'), 'w') as archive:
            for path,data in files.items():
                archive.writestr(ZipInfo(path), data, compress_type=8 if path.endswith('.json') else 0)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for slug,path in SOURCE.items():
        parser.add_argument('--'+slug, type=Path, default=path)
    parser.add_argument('--output', type=Path, default=OUTPUT)
    args = parser.parse_args()
    build(args.output, {'tavern':args.tavern,'ravine':args.ravine})
    for slug in THRESHOLDS:
        print(slug, routes(slug))
