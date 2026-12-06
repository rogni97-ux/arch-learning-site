"""
make_placeholder_models.py — builds very simple placeholder models
(plain boxes, no materials) so the model menus have something to show
until the real models arrive:

  City      model/city-block.glb        ground, streets, building volumes, park
  Building  model/building-tower.glb    tower: core, slabs, columns, curtain wall, roof plant
            model/building-small.glb    private house: walls, slabs, pitched roof, windows, garden
            model/building-public.glb   public building: colonnade, hall, glazing, roof, ramp
  Floor     model/floor-typical.glb     one floor: slab, walls, partitions, core, windows, furniture
  Detail    model/detail-facade.glb     wall section: concrete, insulation, stone, anchors, window
            model/detail-stair.glb      stair: slabs, steps, landing, handrail
            model/detail-furniture.glb  kitchen: base and wall cabinets, worktop, table, chairs
            model/detail-landscape.glb  street edge: paving, kerb, drain, planter, tree, bench

(The medium residential building, model/building.glb, is a real model.)

Run from the repository folder:   python3 tools/make_placeholder_models.py

Each model is a tree of named groups, the same way the real building is
exported:  01_MODEL > <Group> > <Layer> > boxes.  "Group/Layer" is the key
used in content/models.json.
"""
import json, math, random, struct
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "model"


def unit_cube():
    """A 1 x 1 x 1 box centred on the origin: positions, normals, indices."""
    faces = [  # normal, then the two axes spanning the face
        ((1, 0, 0), (0, 1, 0), (0, 0, 1)), ((-1, 0, 0), (0, 0, 1), (0, 1, 0)),
        ((0, 1, 0), (0, 0, 1), (1, 0, 0)), ((0, -1, 0), (1, 0, 0), (0, 0, 1)),
        ((0, 0, 1), (1, 0, 0), (0, 1, 0)), ((0, 0, -1), (0, 1, 0), (1, 0, 0)),
    ]
    pos, nor, idx = [], [], []
    for n, u, v in faces:
        base = len(pos)
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            pos.append(tuple(0.5 * n[k] + 0.5 * a * u[k] + 0.5 * b * v[k] for k in range(3)))
            nor.append(n)
        idx += [base, base + 1, base + 2, base, base + 2, base + 3]
    return pos, nor, idx


class Model:
    def __init__(self):
        self.nodes = [{"name": "01_MODEL", "children": []}]
        self.groups = {}

    def layer(self, group, layer):
        """Return the node index of Group/Layer, creating it if needed."""
        if group not in self.groups:
            self.nodes.append({"name": group, "children": []})
            self.groups[group] = {"node": len(self.nodes) - 1, "layers": {}}
            self.nodes[0]["children"].append(len(self.nodes) - 1)
        g = self.groups[group]
        if layer not in g["layers"]:
            self.nodes.append({"name": layer, "children": []})
            g["layers"][layer] = len(self.nodes) - 1
            self.nodes[g["node"]]["children"].append(len(self.nodes) - 1)
        return g["layers"][layer]

    def box(self, group, layer, center, size, tilt=0.0):
        """Add a box. tilt = rotation in radians around the X axis."""
        parent = self.layer(group, layer)
        node = {"name": f"{layer}_{len(self.nodes)}", "mesh": 0,
                "translation": [round(c, 4) for c in center],
                "scale": [round(s, 4) for s in size]}
        if tilt:
            node["rotation"] = [math.sin(tilt / 2), 0, 0, math.cos(tilt / 2)]
        self.nodes.append(node)
        self.nodes[parent]["children"].append(len(self.nodes) - 1)

    def save(self, path):
        pos, nor, idx = unit_cube()
        bin_ = b"".join(struct.pack("<3f", *p) for p in pos)
        bin_ += b"".join(struct.pack("<3f", *n) for n in nor)
        bin_ += b"".join(struct.pack("<H", i) for i in idx)
        bin_ += b"\0" * (-len(bin_) % 4)
        nv = len(pos)
        gltf = {
            "asset": {"version": "2.0", "generator": "make_placeholder_models.py"},
            "scene": 0, "scenes": [{"nodes": [0]}], "nodes": self.nodes,
            "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2}]}],
            "accessors": [
                {"bufferView": 0, "componentType": 5126, "count": nv, "type": "VEC3",
                 "min": [-0.5] * 3, "max": [0.5] * 3},
                {"bufferView": 1, "componentType": 5126, "count": nv, "type": "VEC3"},
                {"bufferView": 2, "componentType": 5123, "count": len(idx), "type": "SCALAR"},
            ],
            "bufferViews": [
                {"buffer": 0, "byteOffset": 0, "byteLength": nv * 12},
                {"buffer": 0, "byteOffset": nv * 12, "byteLength": nv * 12},
                {"buffer": 0, "byteOffset": nv * 24, "byteLength": len(idx) * 2},
            ],
            "buffers": [{"byteLength": len(bin_)}],
        }
        js = json.dumps(gltf, separators=(",", ":")).encode()
        js += b" " * (-len(js) % 4)
        total = 12 + 8 + len(js) + 8 + len(bin_)
        with open(path, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, total))
            f.write(struct.pack("<I4s", len(js), b"JSON") + js)
            f.write(struct.pack("<I4s", len(bin_), b"BIN\0") + bin_)
        print(f"wrote {path} ({total / 1024:.1f} KB, {len(self.nodes)} nodes)")


def city_block():
    """About 140 x 140 m: a 3 x 3 grid of blocks with a park in the middle."""
    m = Model()
    rnd = random.Random(7)
    m.box("Site", "Ground", (0, -0.1, 0), (140, 0.2, 140))
    # Streets 10 m wide at x = ±23 and z = ±23. East-west streets run the full
    # length; north-south streets are cut into pieces so they never overlap.
    for z in (-23, 23):
        m.box("Infrastructure", "Streets", (0, 0.03, z), (140, 0.06, 10))
    for x in (-23, 23):
        for z0, z1 in ((-70, -28), (-18, 18), (28, 70)):
            m.box("Infrastructure", "Streets", (x, 0.03, (z0 + z1) / 2), (10, 0.06, z1 - z0))
    spans = [(-70, -28), (-18, 18), (28, 70)]
    for i, (x0, x1) in enumerate(spans):
        for j, (z0, z1) in enumerate(spans):
            cx, cz, w, d = (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0
            if i == 1 and j == 1:  # the middle block is a park with trees
                m.box("Landscape", "Park", (cx, 0.15, cz), (w - 4, 0.3, d - 4))
                for _ in range(14):
                    tx, tz = cx + rnd.uniform(-w / 2 + 5, w / 2 - 5), cz + rnd.uniform(-d / 2 + 5, d / 2 - 5)
                    m.box("Landscape", "Trees", (tx, 3.3, tz), (3, 6, 3))
                continue
            if i == 2 and j == 0:  # one public building: low and wide
                m.box("Buildings", "Public", (cx, 7, cz), (w - 8, 14, d - 10))
                continue
            # Two residential slabs per block, set back from the street.
            for k in (-1, 1):
                h = rnd.choice([12, 15, 18, 24, 30])
                m.box("Buildings", "Residential", (cx + k * w / 4, h / 2, cz), (w / 2 - 6, h, d - 10))
    m.save(OUT / "city-block.glb")


def detail_stair():
    """One flight of 9 risers (17 cm) and goings of 28 cm, landing, slabs, handrail."""
    m = Model()
    R, G, W, n = 0.17, 0.28, 1.2, 8       # riser, going, width, steps below the landing
    pitch = math.atan(R / G)
    m.box("Structure", "Slabs", (0, -0.1, -0.9), (W + 0.8, 0.2, 1.8))                  # lower floor
    m.box("Structure", "Slabs", (0, (n + 1) * R - 0.1, n * G + 1.2 + 0.9), (W + 0.8, 0.2, 1.8))  # upper floor
    for i in range(1, n + 1):
        m.box("Stair", "Steps", (0, i * R - R / 2, (i - 0.5) * G), (W, R, G))
    length = math.hypot(n * G, n * R)
    m.box("Stair", "Steps", (0, n * R / 2 - 0.16, n * G / 2), (W, 0.15, length), tilt=-pitch)  # the waist
    m.box("Stair", "Landing", (0, (n + 1) * R - 0.1, n * G + 0.6), (W, 0.2, 1.2))
    x = W / 2 - 0.03
    for i in (1, 4, 7):
        m.box("Stair", "Handrail", (x, i * R + 0.45, (i - 0.5) * G), (0.04, 0.9, 0.04))
    z1, z8 = 0.5 * G, 7.5 * G
    y1, y8 = 1 * R + 0.9, 8 * R + 0.9
    m.box("Stair", "Handrail", (x, (y1 + y8) / 2, (z1 + z8) / 2), (0.05, 0.05, math.hypot(z8 - z1, y8 - y1)), tilt=-pitch)
    m.save(OUT / "detail-stair.glb")


def walls_ring(m, group, layer, x0, x1, z0, z1, y0, h, t):
    """Four walls around a rectangle (outer faces on the rectangle)."""
    w, d = x1 - x0, z1 - z0
    cy = y0 + h / 2
    m.box(group, layer, ((x0 + x1) / 2, cy, z0 + t / 2), (w, h, t))
    m.box(group, layer, ((x0 + x1) / 2, cy, z1 - t / 2), (w, h, t))
    m.box(group, layer, (x0 + t / 2, cy, (z0 + z1) / 2), (t, h, d - 2 * t))
    m.box(group, layer, (x1 - t / 2, cy, (z0 + z1) / 2), (t, h, d - 2 * t))


def building_tower():
    """24 floors, 26 x 26 m, a concrete core and a glass curtain wall."""
    m = Model()
    H, n, S = 3.4, 24, 26
    for i in range(n + 1):
        m.box("Structure", "Slabs", (0, i * H, 0), (S, 0.3, S))
    m.box("Structure", "Core", (0, n * H / 2, 0), (9, n * H + 1.5, 9))
    for x in (-1, 0, 1):
        for z in (-1, 0, 1):
            if x or z:
                m.box("Structure", "Columns", (x * 11.5, n * H / 2, z * 11.5), (0.8, n * H, 0.8))
    for i in range(n):
        y = i * H + H / 2 + 0.15
        for (cx, cz, sx, sz) in ((0, S / 2 - 0.4, S - 1, 0.06), (0, -S / 2 + 0.4, S - 1, 0.06),
                                 (S / 2 - 0.4, 0, 0.06, S - 1), (-S / 2 + 0.4, 0, 0.06, S - 1)):
            m.box("Envelope", "Curtain-wall", (cx, y, cz), (sx, H - 0.4, sz))
    m.box("Technical", "Roof-plant", (5, n * H + 1.4, -5), (8, 2.5, 6))
    m.box("Technical", "Roof-plant", (-6, n * H + 1, 6), (5, 1.7, 4))
    m.save(OUT / "building-tower.glb")


def building_small():
    """A two-storey private house, 11 x 8 m, with a pitched roof and garden."""
    m = Model()
    H = 3.0
    m.box("Site", "Garden", (0, -0.1, 2), (22, 0.2, 20))
    walls_ring(m, "Structure", "Walls", -5.5, 5.5, -4, 4, 0, 2 * H, 0.25)
    for i in (0, 1):
        m.box("Structure", "Slabs", (0, i * H + 0.1, 0), (10.9, 0.2, 7.9))
    m.box("Structure", "Slabs", (0, 2 * H, 0), (11.4, 0.2, 8.4))
    pitch = math.radians(30)
    half = 4.6
    run = half * math.cos(pitch)
    for sgn in (-1, 1):
        m.box("Envelope", "Roof", (0, 2 * H + half * math.sin(pitch) / 2 + 0.1, sgn * run / 2),
              (12, 0.2, half), tilt=sgn * pitch)
    for i in (0, 1):
        for x in (-3, 0.5, 3.5):
            m.box("Envelope", "Windows", (x, i * H + 1.5, 4.02), (1.4, 1.4, 0.05))
            m.box("Envelope", "Windows", (x, i * H + 1.5, -4.02), (1.4, 1.4, 0.05))
    m.box("Site", "Fence", (0, 0.6, 11.9), (22, 1.2, 0.15))
    m.save(OUT / "building-small.glb")


def building_public():
    """A low public building (library / community centre): a glazed hall
    under a deep roof on a colonnade, an auditorium box and a ramp."""
    m = Model()
    W, D, H = 60, 30, 4.5
    m.box("Site", "Plaza", (0, -0.1, 4), (80, 0.2, 48))
    for i in (0, 1):
        m.box("Structure", "Slabs", (0, i * H + 0.15, 0), (W - 8, 0.3, D - 8))
    m.box("Envelope", "Roof", (0, 2 * H + 0.4, 0), (W + 4, 0.8, D + 4))
    for x in range(-28, 29, 8):
        for z in (-15, 15):
            m.box("Structure", "Columns", (x, H + 0.1, z), (0.6, 2 * H, 0.6))
    for z in (-11, 11):
        m.box("Envelope", "Glazing", (0, H, z), (W - 8, 2 * H - 0.4, 0.06))
    for x in (-26, 26):
        m.box("Envelope", "Glazing", (x, H, 0), (0.06, 2 * H - 0.4, D - 8))
    m.box("Interior", "Hall", (12, H, 0), (16, 2 * H - 0.3, 14))
    pitch = math.atan(1 / 12)
    length = H / math.sin(pitch)
    m.box("Circulation", "Ramp", (-14, H / 2, 17 + length * math.cos(pitch) / 2 - 1), (2.5, 0.3, length), tilt=pitch)
    m.save(OUT / "building-public.glb")


def floor_typical():
    """One typical floor of a residential building: two flats around a core."""
    m = Model()
    W, D, H = 24, 16, 2.9
    x0, x1, z0, z1 = -W / 2, W / 2, -D / 2, D / 2
    m.box("Structure", "Slab", (0, -0.15, 0), (W + 0.4, 0.3, D + 0.4))
    # Outer walls with window openings: wall pieces between windows.
    t = 0.3
    for z, sgn in ((z0, 1), (z1, -1)):
        xs = [x0, -9, -7, -3, -1, 3, 5, 9, 11, x1]
        for i in range(0, len(xs) - 1, 2):
            m.box("Structure", "Walls", ((xs[i] + xs[i + 1]) / 2, H / 2, z + sgn * t / 2), (xs[i + 1] - xs[i], H, t))
        for i in range(1, len(xs) - 1, 2):
            m.box("Structure", "Walls", ((xs[i] + xs[i + 1]) / 2, 0.45, z + sgn * t / 2), (xs[i + 1] - xs[i], 0.9, t))
            m.box("Structure", "Walls", ((xs[i] + xs[i + 1]) / 2, H - 0.2, z + sgn * t / 2), (xs[i + 1] - xs[i], 0.4, t))
            m.box("Envelope", "Windows", ((xs[i] + xs[i + 1]) / 2, 1.7, z + sgn * t / 2), (xs[i + 1] - xs[i], 1.6, 0.05))
    for x in (x0, x1):
        m.box("Structure", "Walls", (x + (t / 2 if x < 0 else -t / 2), H / 2, 0), (t, H, D - 2 * t))
    # Core: stair + lift between the flats.
    walls_ring(m, "Circulation", "Core", -2.5, 2.5, -2, 4.5, 0, H, 0.25)
    for i in range(8):
        m.box("Circulation", "Core", (-1.3, 0.09 + i * 0.17, 3.6 - i * 0.28 - 0.14), (1.2, 0.17, 0.28))
    # Partitions: thin walls between rooms.
    for x in (-7, 7):
        m.box("Interior", "Partitions", (x, H / 2, -3.5), (0.1, H, 8.4))
    for x in (-9.5, 9.5):
        m.box("Interior", "Partitions", (x, H / 2, 1), (4.2, H, 0.1))
    # Furniture: beds, sofas, tables.
    for sgn in (-1, 1):
        m.box("Interior", "Furniture", (sgn * 9.5, 0.25, -5.5), (1.6, 0.5, 2.0))
        m.box("Interior", "Furniture", (sgn * 4.5, 0.4, 5.5), (2.2, 0.8, 0.9))
        m.box("Interior", "Furniture", (sgn * 4.5, 0.37, 2.8), (1.6, 0.06, 0.9))
        m.box("Interior", "Furniture", (sgn * 10.5, 0.45, 5.8), (2.5, 0.9, 0.6))
    m.save(OUT / "floor-typical.glb")


def detail_facade():
    """A 2.4 m wide piece of an outer wall, cut open to show its layers."""
    m = Model()
    W, H = 2.4, 3.2
    m.box("Structure", "Slab-edge", (0, -0.1, -1.0), (W, 0.2, 2.2))
    m.box("Structure", "Slab-edge", (0, H + 0.1, -1.0), (W, 0.2, 2.2))
    # Concrete wall with a window opening.
    m.box("Structure", "Concrete-wall", (-0.85, H / 2, 0.1), (0.7, H, 0.2))
    m.box("Structure", "Concrete-wall", (0.85, H / 2, 0.1), (0.7, H, 0.2))
    m.box("Structure", "Concrete-wall", (0, 0.45, 0.1), (1.0, 0.9, 0.2))
    m.box("Structure", "Concrete-wall", (0, H - 0.3, 0.1), (1.0, 0.6, 0.2))
    # Insulation boards, stopping short so the layers can be read.
    m.box("Envelope", "Insulation", (-0.85, H / 2 - 0.2, 0.25), (0.7, H - 0.4, 0.05))
    m.box("Envelope", "Insulation", (0.85, H / 2 - 0.2, 0.25), (0.7, H - 0.4, 0.05))
    # Stone panels (60 x 40 cm, 3 cm thick) with joints, only on the lower part.
    for row in range(6):
        for col, x in enumerate((-1.05, -0.65, 0.65, 1.05)):
            m.box("Envelope", "Stone", (x, 0.2 + row * 0.42, 0.34), (0.38, 0.4, 0.03))
        if row < 2:
            for x in (-0.2, 0.2):
                m.box("Envelope", "Stone", (x, 0.2 + row * 0.42, 0.34), (0.38, 0.4, 0.03))
    # Steel anchors holding the stone, behind the joints.
    for row in range(6):
        for x in (-0.85, 0.85):
            m.box("Envelope", "Anchors", (x, 0.41 + row * 0.42, 0.3), (0.04, 0.04, 0.1))
    # Window: frame + glass.
    m.box("Envelope", "Window", (0, 0.92, 0.12), (1.0, 0.05, 0.16))
    m.box("Envelope", "Window", (0, H - 0.62, 0.12), (1.0, 0.05, 0.16))
    m.box("Envelope", "Window", (-0.48, H / 2 + 0.15, 0.12), (0.05, H - 1.55, 0.16))
    m.box("Envelope", "Window", (0.48, H / 2 + 0.15, 0.12), (0.05, H - 1.55, 0.16))
    m.box("Envelope", "Glass", (0, H / 2 + 0.15, 0.12), (0.92, H - 1.6, 0.02))
    m.save(OUT / "detail-facade.glb")


def detail_furniture():
    """A small kitchen: base and wall cabinets, worktop, table with chairs."""
    m = Model()
    m.box("Room", "Shell", (0, -0.05, 0.6), (4.2, 0.1, 3.6))
    m.box("Room", "Shell", (0, 1.3, -1.25), (4.2, 2.6, 0.1))
    for i in range(5):
        m.box("Interior", "Base-cabinets", (-1.6 + i * 0.6, 0.45, -0.9), (0.58, 0.8, 0.58))
        if i != 2:
            m.box("Interior", "Wall-cabinets", (-1.6 + i * 0.6, 1.85, -1.03), (0.58, 0.7, 0.33))
    m.box("Interior", "Worktop", (-0.4, 0.88, -0.88), (3.04, 0.04, 0.64))
    m.box("Technical", "Sink-and-hood", (-0.4, 0.86, -0.9), (0.5, 0.05, 0.4))
    m.box("Technical", "Sink-and-hood", (-0.4, 1.7, -1.0), (0.6, 0.15, 0.45))
    m.box("Interior", "Table", (0.6, 0.73, 1.2), (1.4, 0.04, 0.8))
    for x in (0.0, 1.2):
        for z in (0.85, 1.55):
            m.box("Interior", "Table", (x, 0.36, z), (0.05, 0.71, 0.05))
    for x, z in ((0.25, 0.5), (0.95, 0.5), (0.25, 1.9), (0.95, 1.9)):
        m.box("Interior", "Chairs", (x, 0.45, z), (0.42, 0.04, 0.42))
        back = 0.31 if z < 1 else -0.21
        m.box("Interior", "Chairs", (x, 0.23, z), (0.36, 0.44, 0.36))
        m.box("Interior", "Chairs", (x, 0.7, z - back + (0.1 if z < 1 else -0.1)), (0.42, 0.5, 0.04))
    m.save(OUT / "detail-furniture.glb")


def detail_landscape():
    """A piece of street edge: paving, kerb, drainage channel, tree pit, bench."""
    m = Model()
    m.box("Site", "Soil", (0, -0.4, 0), (8, 0.6, 5))
    for i in range(16):
        for j in range(6):
            if 5.5 <= i <= 9.5 and 1 <= j <= 3:
                continue  # tree pit
            m.box("Landscape", "Paving", (-3.75 + i * 0.5, -0.05, -1.25 + j * 0.5), (0.48, 0.08, 0.48))
    m.box("Infrastructure", "Kerb", (0, 0.0, 1.75), (8, 0.25, 0.15))
    m.box("Infrastructure", "Drainage", (0, -0.12, 2.1), (8, 0.06, 0.5))
    m.box("Infrastructure", "Drainage", (0, -0.25, 2.1), (8, 0.15, 0.3))
    walls_ring(m, "Landscape", "Planter", -0.85, 1.35, -0.85, 0.85, -0.3, 0.6, 0.1)
    m.box("Landscape", "Tree", (0.25, 1.6, 0), (0.25, 3.2, 0.25))
    m.box("Landscape", "Tree", (0.25, 4.0, 0), (2.6, 2.0, 2.6))
    m.box("Landscape", "Bench", (-2.6, 0.45, -1.3), (1.8, 0.06, 0.45))
    for x in (-3.3, -1.9):
        m.box("Landscape", "Bench", (x, 0.21, -1.3), (0.08, 0.42, 0.4))
    m.save(OUT / "detail-landscape.glb")


if __name__ == "__main__":
    city_block()
    building_tower()
    building_small()
    building_public()
    floor_typical()
    detail_facade()
    detail_stair()
    detail_furniture()
    detail_landscape()
