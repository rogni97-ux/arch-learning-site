"""
make_placeholder_models.py — builds two very simple placeholder models
(plain boxes, no materials) so the model switcher has something to show
until the real models arrive:

  model/city-block.glb    a city block: ground, streets, building volumes, park
  model/detail-stair.glb  a stair detail: slabs, steps, landing, handrail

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


if __name__ == "__main__":
    city_block()
    detail_stair()
