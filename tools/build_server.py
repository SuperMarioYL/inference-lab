"""Blender 5.2 · author and export a cutaway training server.

Run with blender --background --factory-startup --python tools/build_server.py
The live browser reads only the exported binary. All coordinates in the
construction routines are front-facing (x right, y up, z toward the viewer).
The glTF exporter converts back from Blender's Z-up coordinate system.
"""

from functools import cache
from math import cos, pi, sin, sqrt
from pathlib import Path

import bmesh
import bpy
import numpy as np

OUT = Path(__file__).resolve().parents[1] / "assets"
OUT.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
rng = np.random.default_rng(134)
tau = 2 * pi


def point(x, y, z):
    return (x, -z, y)


def srgb(value):
    return tuple((int(value[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)) + (1.0,)


def texture(name, pixels):
    h, w, _ = pixels.shape
    image = bpy.data.images.new(name, width=w, height=h, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(pixels.astype("f").ravel())
    image.pack()
    return image


# Fine brushed tooling with sub-pixel surface normals. Keep metal reflection
# independent of studio illumination so it follows the observer.
grain = rng.normal(0, 1, (128, 256))
grain = sum(np.roll(grain, i, axis=1) for i in range(14)) / sqrt(14)
grain = grain + rng.normal(0, 0.28, grain.shape)
ones = np.ones_like(grain)
brushed = texture(
    "Satin · tangent space",
    np.stack((0.5 + 0.012 * grain, 0.5 + 0.035 * grain, ones * 0.997, ones), axis=-1),
)


def finish(name, metal, rough, normal=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    wire = mat.node_tree.links.new
    bsdf = nodes.get("Principled BSDF")
    tint = nodes.new("ShaderNodeVertexColor")
    tint.layer_name = "Pigment"
    tint.location = (-410, 250)
    wire(tint.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    if normal:
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = brushed
        tex.location = (-790, -180)
        convert = nodes.new("ShaderNodeNormalMap")
        convert.location = (-420, -80)
        convert.inputs["Strength"].default_value = 0.58
        wire(tex.outputs["Color"], convert.inputs["Color"])
        wire(convert.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


alloy = finish("Anodised aluminium", 0.87, 0.33, True)
satin = finish("Machined nickel", 0.74, 0.258)
matte = finish("Ceramic and PCB", 0.14, 0.62)
glass = finish("Passivated silicon", 0.45, 0.19)
gold = finish("Contacts", 0.77, 0.255)
silver, bright, steel, titanium = "abb5c1", "dae2ed", "738296", "435467"
graphite, slate, black, pcb = "212e39", "354352", "0c1219", "10292e"
copper, brass, azure = "c47b4b", "edb565", "1b80a5"


@cache
def cube(w, h, d, r):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=list(bm.verts))
    if r > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=min(r, min(w, d, h) * 0.46),
            segments=3 if r >= 0.045 else (2 if r >= 0.02 else 1),
            profile=0.5,
            affect="EDGES",
        )
    bm.normal_update()
    bm.verts.index_update()
    verts = [(v.co.x, v.co.z, -v.co.y) for v in bm.verts]
    faces = [tuple(v.index for v in face.verts) for face in bm.faces]
    bm.free()
    return verts, faces


@cache
def cylinder(radius, h, n):
    v = [
        (radius * cos(i * tau / n), y, radius * sin(i * tau / n))
        for y in (-h / 2, h / 2)
        for i in range(n)
    ]
    faces = [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    faces.extend([tuple(range(n)), tuple(reversed(range(n, n * 2)))])
    return v, faces


def node(name, x=0, y=0, z=0, parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.empty_display_size = 0.075
    obj.parent = parent
    obj.location = point(x, y, z)
    return obj


class Part:
    """Batch static microstructure per moving assembly, not per screw."""

    def __init__(self, name, parent=None):
        self.name, self.parent = name, parent
        self.v, self.f, self.tags = [], [], []

    def add(self, shape, xyz, tint, mat, yaw=0, pitch=0):
        x, y, z = xyz
        a, b = cos(yaw), sin(yaw)
        c, e = cos(pitch), sin(pitch)
        start = len(self.v)
        verts, faces = shape
        for u, v, w in verts:
            p, q = (a * u - b * w), (b * u + a * w)
            self.v.append(point(x + p, y + c * v - e * q, z + c * q + e * v))
        self.f.extend(tuple(n + start for n in face) for face in faces)
        self.tags.extend([(mat, tint)] * len(faces))

    def box(self, x, y, z, w, h, d, col, m=matte, r=0, yaw=0, pitch=0):
        self.add(cube(w, h, d, r), (x, y, z), col, m, yaw, pitch)

    def pin(self, x, y, z, rad, height, col, m=satin, n=12, pitch=0):
        self.add(cylinder(rad, height, n), (x, y, z), col, m, 0, pitch)

    def screw(self, x, y, z, r=0.054):
        self.pin(x, y, z, r * 1.3, 0.014, graphite, n=12)
        self.pin(x, y + 0.012, z, r, 0.022, bright, n=12)
        self.pin(x, y + 0.025, z, r * 0.56, 0.005, slate, n=6)

    def build(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v, [], self.f)
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        obj.parent = self.parent
        bpy.context.collection.objects.link(obj)
        mats = list(dict.fromkeys(m for m, c in self.tags))
        for m in mats:
            mesh.materials.append(m)
        pigment = mesh.color_attributes.new(
            name="Pigment", type="BYTE_COLOR", domain="POINT"
        )
        colors = np.empty((len(self.v), 4), dtype="f")
        uv = mesh.uv_layers.new(name="Machining").data if alloy in mats else None
        for face, (mat, tint) in zip(mesh.polygons, self.tags):
            face.material_index = mats.index(mat)
            rgb = srgb(tint)
            for i in face.vertices:
                colors[i] = rgb
            if uv is not None:
                for loop in face.loop_indices:
                    x, y, z = self.v[mesh.loops[loop].vertex_index]
                    uv[loop].uv = (x * 0.28 + y * 0.092, y * 0.52 + z * 0.84)
        pigment.data.foreach_set("color", colors.ravel())
        return obj


server = node("Server")
node("AcceleratorBay", 0.87, 0.075, -0.14, server)
node("CPU", -3.6, 0.48, -0.1, server)
node("Host", -4.98, 0.96, -0.06, server)
node("SSD", 5.08, 0.51, 0.15, server)
node("NIC", 5.29, 0.56, -1.53, server)
node("IO", -1.64, 0.24, 1.08, server)
tray = Part("Enclosure", server)
tray.box(0, -0.375, 0, 13.66, 0.45, 5.64, steel, alloy, 0.093)
tray.box(0, -0.165, 0, 13.56, 0.11, 5.56, black, matte, 0.035)
tray.box(0, -0.071, -0.12, 13.26, 0.104, 5.04, pcb, matte, 0.022)
for side in (-1, 1):
    x = side * 6.75
    tray.box(x, -0.01, 0, 0.15, 0.94, 5.57, silver, alloy, 0.04)
    tray.box(x, 0.45, 0, 0.154, 0.06, 5.56, bright, satin, 0.021)
    tray.box(x + side * 0.092, -0.066, 0, 0.04, 0.37, 5.28, titanium, alloy, 0.012)
    for z in (-2.6, -1.41, 1.41, 2.61):
        tray.screw(x, 0.49, z, 0.043)
    for n in range(34):
        tray.box(
            x + 0.079 * side, -0.02, (n - 16.5) * 0.073, 0.004, 0.104, 0.036, graphite
        )
    # Captive drawer handles and the rack flange.
    tray.box(x + 0.12 * side, -0.086, 2.71, 0.42, 0.93, 0.12, silver, alloy, 0.042)
    for y in (0.259, -0.395):
        tray.box(x + 0.06 * side, y, 2.93, 0.128, 0.113, 0.376, silver, satin, 0.043)
        tray.pin(x + 0.196 * side, y, 2.775, 0.045, 0.013, black, matte, 12, pi / 2)
    tray.box(x + 0.06 * side, -0.068, 3.075, 0.134, 0.735, 0.135, bright, alloy, 0.05)
tray.box(0, -0.06, 2.6, 13.45, 0.98, 0.41, graphite, alloy, 0.06)
for y in (0.406, -0.545):
    tray.box(0, y, 2.786, 13.48, 0.052, 0.107, bright, satin, 0.018)
# Recessed perforated intake, NVMe caddies and latches.
for bay in range(8):
    x = (bay - 3.5) * 1.635
    tray.box(
        x,
        -0.055,
        2.815,
        1.591,
        0.834,
        0.08,
        titanium if bay in [0, 7] else steel,
        alloy,
        0.021,
    )
    tray.box(x - 0.06, -0.044, 2.869, 1.3, 0.677, 0.048, graphite, matte, 0.013)
    for col in range(16):
        tray.box(x - 0.624 + col * 0.075, -0.044, 2.897, 0.031, 0.585, 0.015, black)
    tray.box(x - 0.06, -0.05, 2.923, 1.28, 0.063, 0.03, steel, satin, 0.011)
    tray.box(x + 0.669, -0.05, 2.876, 0.116, 0.671, 0.046, black, matte, 0.013)
    tray.box(x + 0.669, -0.18, 2.905, 0.091, 0.32, 0.055, silver, alloy, 0.012)
    tray.box(
        x + 0.669,
        0.201,
        2.903,
        0.05,
        0.074,
        0.012,
        "36c8ab" if bay % 3 else "72adff",
        glass,
    )
tray.build()

main = Part("LogicBoard", server)
# Surface mounted controllers, voltage regulators, routing and slot guards.
for x in (-6.17, -1.68, 3.86, 6.22):
    for i in range(13):
        z = (i - 6) * 0.249 - 0.085
        main.box(x, 0.008, z, 0.36, 0.054, 0.196, graphite, matte, 0.007)
        main.box(x, 0.041, z, 0.21, 0.014, 0.156, steel, alloy)
        for side in (-1, 1):
            main.box(
                x + 0.221 * side, 0.03, z, 0.068, 0.102, 0.131, slate, satin, 0.009
            )
for x in (-6.18, -4, -1.5, 2.7, 6.2):
    for z in (2.15, -2.38):
        main.screw(x, 0.025, z, 0.081)
for x in (-5.8, -4.34, -2.3, -0.36, 1.6, 3.85, 5.6):
    for i in range(18):
        u = x + (i - 9) * 0.038
        main.box(u, -0.015, 1.13, 0.013, 0.007, 1.48, ("407071" if i % 4 else "8c7749"))
        main.box(u + 0.076, -0.015, 1.945, 0.012, 0.007, 0.217, "476765", yaw=-pi / 4)
    for i in range(9):
        main.box(
            x + (i - 4) * 0.093,
            0.017,
            2.186,
            0.061,
            0.072,
            0.154,
            brass if i % 5 else silver,
            gold,
        )
for x in (-5.12, -4.14, -2.53, 0.91, 2.14, 4.49, 5.39):
    main.box(x, 0.04, 1.818, 0.712, 0.14, 0.287, graphite, matte, 0.016)
    for i in range(8):
        main.box(x + (i - 3.5) * 0.078, 0.114, 1.819, 0.032, 0.02, 0.23, bright, satin)
# CPU lever, package, retention bracket and passive sink
for side, col in enumerate((steel, graphite, brass, slate, bright)):
    main.box(
        -3.6,
        0.042 + 0.064 * side,
        -0.11,
        1.81 - 0.114 * side,
        0.083,
        2.03 - 0.118 * side,
        col,
        alloy,
        0.028,
    )
for dx in (-0.784, 0.784):
    main.box(-3.6 + dx, 0.285, -0.107, 0.077, 0.088, 2.174, silver, satin, 0.018)
    for z in (-1.15, 0.943):
        main.screw(-3.6 + dx, 0.337, z, 0.064)
for n in range(29):
    main.box(
        -3.6 + (n - 14) * 0.041,
        0.516,
        -0.11,
        0.024,
        0.36,
        1.39,
        silver if n % 6 else bright,
        alloy,
        0.006,
    )
for z in (-0.543, 0.32):
    main.box(-3.6, 0.679, z, 1.29, 0.036, 0.048, steel, satin, 0.01)
main.build()

ram = Part("DIMM", server)
for i, x in enumerate([-5.665, -5.427, -5.19, -4.953, -2.419, -2.174]):
    ram.box(x, 0.097, -0.055, 0.189, 0.211, 3.04, slate, matte, 0.019)
    ram.box(x, 0.212, -0.055, 0.066, 0.132, 2.753, brass, gold)
    ram.box(x, 0.571, -0.055, 0.047, 0.682, 2.9, "155056", matte, 0.008)
    for n in range(9):
        z = -1.315 + n * 0.315
        ram.box(x, 0.583, z, 0.119, 0.431, 0.276, graphite, matte, 0.016)
        ram.box(x, 0.839, z, 0.056, 0.023, 0.112, silver, satin)
        ram.box(x, 0.306, z, 0.055, 0.031, 0.203, copper, gold)
    ram.box(x, 0.909, -0.055, 0.073, 0.022, 2.883, steel, alloy)
    for z in (-1.591, 1.48):
        ram.box(x, 0.239, z, 0.17, 0.38, 0.171, bright, matte, 0.023)
        ram.box(x, 0.439, z, 0.16, 0.057, 0.23, silver, satin, 0.013)
ram.build()

storage = Part("Flash", server)
for i, x in enumerate((4.42, 5.10, 5.78)):
    storage.box(x, 0.083, 0.186, 0.6, 0.142, 2.446, steel, alloy, 0.036)
    storage.box(x, 0.153, 0.186, 0.482, 0.06, 2.34, pcb)
    for z in (-0.51, 0.02, 0.56, 1.09):
        storage.box(x, 0.199, z, 0.447, 0.113, 0.437, graphite, matte, 0.017)
    for j in range(7):
        storage.box(
            x + (j - 3) * 0.073, 0.31, 0.22, 0.05, 0.16, 2.13, slate, alloy, 0.012
        )
    storage.box(x, 0.4, -0.125, 0.54, 0.044, 0.42, silver, satin, 0.013)
    for n in range(10):
        storage.box(
            x + (n - 4.5) * 0.043,
            0.424,
            -0.125,
            0.014 if n % 2 else 0.023,
            0.007,
            0.273,
            graphite,
        )
    storage.screw(x, 0.202, -0.936)
storage.build()

rear = Part("Interconnect", server)
rear.box(0, 0.135, -2.594, 13.29, 0.605, 0.233, steel, alloy, 0.041)
for i in range(10):
    x = -5.885 + i * 1.075
    rear.box(x, 0.163, -2.086, 1.034, 0.533, 0.83, graphite, matte, 0.036)
    rear.box(x, 0.43, -2.086, 1, 0.045, 0.773, titanium, alloy, 0.018)
    rear.pin(x, 0.452, -2.086, 0.353, 0.048, black, matte, 24)
    for k in range(11):
        a = k * tau / 11
        rear.box(
            x + 0.212 * cos(a),
            0.48,
            -2.086 + 0.212 * sin(a),
            0.235,
            0.026,
            0.059,
            slate,
            alloy,
            yaw=a + 0.43,
        )
    rear.pin(x, 0.505, -2.086, 0.124, 0.068, steel, alloy, 16)
    for dx in (-0.39, 0.39):
        rear.screw(x + dx, 0.46, -2.304, 0.043)
for x in (4.33, 5.11, 5.89):
    rear.box(x, 0.223, -1.91, 0.694, 0.446, 1.083, bright, alloy, 0.023)
    rear.box(x, 0.217, -1.36, 0.554, 0.279, 0.028, black)
    rear.box(x, 0.232, -1.336, 0.373, 0.055, 0.029, brass, gold)
    for n in range(6):
        rear.box(x + (n - 2.5) * 0.092, 0.47, -1.906, 0.027, 0.073, 0.802, steel, satin)
rear.build()

card = node("Card", -0.52, 0.075, -0.14)
base = Part("Carrier", card)
base.box(0, 0.018, 0, 2.631, 0.107, 2.98, titanium, alloy, 0.043)
base.box(0, 0.076, 0, 2.559, 0.046, 2.914, pcb, matte, 0.016)
for sign in (-1, 1):
    base.box(0, 0.189, sign * 1.323, 2.48, 0.172, 0.191, graphite, matte, 0.034)
    base.box(0, 0.284, sign * 1.328, 2.43, 0.025, 0.112, steel, alloy, 0.005)
    for n in range(30):
        x = (n - 14.5) * 0.078
        base.box(x, 0.154, sign * 1.094, 0.048, 0.114, 0.171, slate, matte, 0.008)
        base.box(x, 0.22, sign * 1.11, 0.043, 0.018, 0.091, silver, satin)
        base.box(x, 0.296, sign * 1.326, 0.034, 0.026, 0.112, copper, gold)
    for dz in (-1.347, 1.347):
        base.screw(sign * 1.18, 0.314, dz, 0.083)
    for n in range(16):
        z = (n - 7.5) * 0.125
        base.box(sign * 1.19, 0.154, z, 0.138, 0.096, 0.096, steel, satin, 0.008)
        base.box(sign * 1.019, 0.118, z, 0.119, 0.036, 0.062, brass, gold)
base.build()

frame = Part("Retention", card)
for sign in (-1, 1):
    frame.box(sign * 1.04, 0.265, 0, 0.076, 0.288, 1.941, bright, alloy, 0.025)
    frame.box(0, 0.265, sign * 0.94, 2.09, 0.249, 0.081, silver, alloy, 0.019)
    for z in (-0.857, 0.857):
        frame.screw(sign * 1.04, 0.417, z, 0.05)
frame.box(0, 0.155, 0, 1.986, 0.127, 1.794, "295452", matte, 0.033)
frame.box(0, 0.214, 0, 1.86, 0.068, 1.638, titanium, satin, 0.02)
for i in range(26):
    for sign in (-1, 1):
        frame.box(
            (i - 12.5) * 0.069, 0.227, sign * 0.866, 0.034, 0.021, 0.048, brass, gold
        )
frame.build()
silicon = Part("Compute", card)
silicon.box(0, 0.276, 0, 0.935, 0.063, 1.301, brass, gold, 0.02)
silicon.box(0, 0.326, 0, 0.896, 0.096, 1.267, "17354a", glass, 0.016)
for u in range(8):
    for v in range(12):
        x, z = (u - 3.5) * 0.107, (v - 5.5) * 0.1
        shade = ["32668c", "2e597c", "397597", "28536d", "436f96"][
            (u // 2 + (v // 3) * 2) % 5
        ]
        silicon.box(x, 0.378, z, 0.099, 0.011, 0.091, shade, glass)
        silicon.box(x - 0.017, 0.385, z, 0.012, 0.005, 0.087, "84b7cb", satin)
for sign in (-1, 1):
    silicon.box(0, 0.289, sign * 0.738, 0.924, 0.064, 0.092, graphite, glass, 0.013)
    for n in range(15):
        silicon.box(
            (n - 7) * 0.057, 0.332, sign * 0.74, 0.034, 0.034, 0.071, steel, alloy
        )
silicon.build()
memory = Part("HBM", card)
for side in (-1, 1):
    for n in range(4):
        x, z = side * 0.694, (n - 1.5) * 0.38
        memory.box(x, 0.277, z, 0.365, 0.052, 0.345, brass, gold, 0.012)
        for k in range(7):
            memory.box(
                x,
                0.31 + k * 0.015,
                z,
                0.34 - 0.005 * (k % 2),
                0.014,
                0.314,
                graphite if k % 2 == 0 else steel,
                satin,
            )
        memory.box(x, 0.419, z, 0.336, 0.045, 0.309, titanium, glass, 0.01)
        for k in range(3):
            memory.box(
                x + 0.053,
                0.444,
                z + 0.066 - 0.029 * k,
                0.13,
                0.003,
                0.009,
                silver,
                matte,
            )
memory.build()
node("HBMAnchor", -0.694, 0.461, 0.193, card)
node("DieAnchor", 0, 0.402, 0, card)

# Select only the canonical card for glTF. The linked second instance is a
# composition aid in the .blend master. Browser placements derive from TP/PP.
bpy.ops.object.select_all(action="DESELECT")
for obj in bpy.context.scene.objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active = server
target = OUT / "server.glb"
bpy.ops.export_scene.gltf(
    filepath=str(target),
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_vertex_color="ACTIVE",
    export_animations=False,
    export_cameras=False,
    export_lights=False,
)
second = node("Card · second socket", 2.26, 0.075, -0.14)
for obj in card.children:
    copy = obj.copy()
    bpy.context.collection.objects.link(copy)
    copy.parent = second
for loc, energy, span in (((-3, -4, 9), 1300, 8), ((5, 4, 6), 860, 5)):
    bpy.ops.object.light_add(type="AREA", location=loc)
    lamp = bpy.context.object
    lamp.rotation_euler = (-lamp.location).to_track_quat("-Z", "Y").to_euler()
    lamp.data.energy, lamp.data.size = energy, span
bpy.ops.object.camera_add(location=(7.2, -16, 9.1))
cam = bpy.context.object
cam.rotation_euler = (-cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.lens = 47
bpy.context.scene.camera = cam
bpy.ops.object.select_all(action="DESELECT")
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "server.blend"), compress=True)
print(f"{target.name} · {target.stat().st_size:,} bytes")
