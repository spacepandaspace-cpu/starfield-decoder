import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix

ROOT_MASTER = "/Users/WeiZhaobo/Desktop/物理游戏/美术设计/V2.0_M1_3D资产母版"
RUNTIME_DIR = "/Users/WeiZhaobo/Desktop/物理游戏/starfield-v2/public/assets/models"
OPTIC_Y = 1.350  # glTF Y-up = Blender Z-up

def make_pbr_mat(name, base_color, metallic, roughness, alpha=1.0, emission=(0,0,0), emission_strength=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else 'HASHED'
    if "Emission Color" in bsdf.inputs and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat

def export_both(blend_path, master_glb, runtime_glb):
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    for p in (master_glb, runtime_glb):
        bpy.ops.export_scene.gltf(
            filepath=p,
            export_format='GLB',
            export_yup=True,
            export_apply=False,
            export_texcoords=True,
            export_normals=True,
            export_materials='EXPORT',
            export_image_format='WEBP',
            export_image_quality=85,
        )
        print(f"  Exported {os.path.basename(p)} -> {p} ({os.path.getsize(p)/1024/1024:.3f} MB)")

def create_mesh_obj(name, bm, parent, loc=(0,0,0), mat=None):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = Vector(loc)
    if mat:
        obj.data.materials.append(mat)
    return obj

def create_empty(name, parent, loc=(0,0,0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = Vector(loc)
    return obj

def ground_root_and_scale(root_obj, scale_factor=1.0):
    if abs(scale_factor - 1.0) > 1e-4:
        for obj in bpy.data.objects:
            if obj.type == 'MESH' and obj.parent == root_obj:
                obj.data.transform(Matrix.Scale(scale_factor, 4))
                obj.location *= scale_factor
    # Compute global min Z across all meshes under root
    bpy.context.view_layer.update()
    min_z = 1e9
    for obj in bpy.data.objects:
        if obj.type == 'MESH':
            for v in obj.bound_box:
                wz = (obj.matrix_world @ Vector(v)).z
                if wz < min_z:
                    min_z = wz
    if abs(min_z) > 1e-4 and min_z < 1e8:
        for obj in bpy.data.objects:
            if obj.parent == root_obj:
                obj.location.z -= min_z

# ==============================================================================
# 1. L3_hunyuan_pinhole_rig.glb (OPT-02)
#    Nodes: RAIL_BASE, LIGHT_TARGET_L, APERTURE_WHEEL, IMAGING_SCREEN
# ==============================================================================
print("=== [1/6] Refining L3_hunyuan_pinhole_rig.glb ===")
bp = os.path.join(ROOT_MASTER, "batch2_refined/blend/L3_hunyuan_pinhole_rig.blend")
bpy.ops.wm.open_mainfile(filepath=bp)
root = bpy.data.objects["L3_hunyuan_pinhole_rig"]
base = bpy.data.objects.get("BASE_RAIL") or bpy.data.objects.get("RAIL_BASE")
wheel = bpy.data.objects["APERTURE_WHEEL"]
base.name = "RAIL_BASE"

# Scale so APERTURE_WHEEL optical center sits cleanly at Z = 1.350m
cur_z = wheel.location.z
s = OPTIC_Y / cur_z if cur_z > 0.2 else 1.23
for obj in (base, wheel):
    obj.data.transform(Matrix.Scale(s, 4))
    obj.location *= s
ground_root_and_scale(root, 1.0)
wheel.location.z = OPTIC_Y
wheel.location.y = 0.0

mat_metal = make_pbr_mat("M2_DARK_GUNMETAL", (0.14, 0.16, 0.19), 0.72, 0.42)
mat_amber = make_pbr_mat("M2_TARGET_AMBER", (0.95, 0.72, 0.28), 0.15, 0.25, emission=(0.95, 0.65, 0.20), emission_strength=1.2)
mat_screen = make_pbr_mat("M2_IMAGING_SCREEN", (0.18, 0.22, 0.28), 0.10, 0.65)

# Clean up if re-running
for old_n in ("LIGHT_TARGET_L", "IMAGING_SCREEN"):
    if old_n in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[old_n], do_unlink=True)

# LIGHT_TARGET_L at X = -1.30, Y = 0, Z = 1.350 (rotatable around X)
bm_l = bmesh.new()
bmesh.ops.create_cube(bm_l, size=1.0, matrix=Matrix.Translation((0, 0, 0)) @ Matrix.Diagonal((0.06, 0.08, 0.46, 1)))
bmesh.ops.create_cube(bm_l, size=1.0, matrix=Matrix.Translation((0, 0.14, -0.19)) @ Matrix.Diagonal((0.06, 0.28, 0.08, 1)))
create_mesh_obj("LIGHT_TARGET_L", bm_l, root, loc=(-1.30, 0.0, OPTIC_Y), mat=mat_amber)

# IMAGING_SCREEN at X = +1.30, Y = 0, Z = 1.350 (perpendicular to X optical axis)
bm_s = bmesh.new()
bmesh.ops.create_cube(bm_s, size=1.0, matrix=Matrix.Translation((0, 0, 0)) @ Matrix.Diagonal((0.04, 0.72, 0.72, 1)))
bmesh.ops.create_cube(bm_s, size=1.0, matrix=Matrix.Translation((0, 0, -0.58)) @ Matrix.Diagonal((0.12, 0.16, 0.48, 1)))
create_mesh_obj("IMAGING_SCREEN", bm_s, root, loc=(1.30, 0.0, OPTIC_Y), mat=mat_screen)

export_both(
    bp,
    os.path.join(ROOT_MASTER, "batch2_refined/export/L3_hunyuan_pinhole_rig.glb"),
    os.path.join(RUNTIME_DIR, "L3_hunyuan_pinhole_rig.glb"),
)

# ==============================================================================
# 2. L3_hunyuan_mirror_wall_04.glb (OPT-04)
#    Nodes: WALL_FRAME, OPTIC_MIRROR_PLANE (local z=0, normal +z, center y=1.350)
# ==============================================================================
print("=== [2/6] Refining L3_hunyuan_mirror_wall_04.glb ===")
bp = os.path.join(ROOT_MASTER, "batch2_refined/blend/L3_hunyuan_mirror_wall_04.blend")
bpy.ops.wm.open_mainfile(filepath=bp)
root = bpy.data.objects["L3_hunyuan_mirror_wall_04"]
for old_n in ("OPTIC_SURFACE", "OPTIC_MIRROR_PLANE"):
    if old_n in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[old_n], do_unlink=True)
ground_root_and_scale(root, 1.0)

mat_mir = make_pbr_mat("OPTIC_MIRROR_PLANE", (0.86, 0.92, 0.98), 0.95, 0.05, emission=(0.10, 0.14, 0.18), emission_strength=0.25)
mat_back = make_pbr_mat("WALL_ARMOR_BACK", (0.04, 0.05, 0.06), 0.20, 0.88)

# Flat vertical mirror plane strictly on Blender Y=0 (glTF Z=0), normal -Y (glTF +Z), centered at Z=1.350
# Width = 4.10m, Height = 2.00m
bm_m = bmesh.new()
hw, hh = 2.05, 1.00
v0 = bm_m.verts.new((-hw, 0.0, -hh))
v1 = bm_m.verts.new(( hw, 0.0, -hh))
v2 = bm_m.verts.new(( hw, 0.0,  hh))
v3 = bm_m.verts.new((-hw, 0.0,  hh))
f = bm_m.faces.new((v0, v1, v2, v3))
if f.normal.y > 0:
    f.normal_flip()
create_mesh_obj("OPTIC_MIRROR_PLANE", bm_m, root, loc=(0.0, 0.0, OPTIC_Y), mat=mat_mir)

# Add opaque dark radiation-shielded back plate into WALL_FRAME at Y = +0.06 (glTF Z = -0.06)
wf = bpy.data.objects["WALL_FRAME"]
bm_wf = bmesh.new()
bm_wf.from_mesh(wf.data)
wf.data.materials.append(mat_back)
back_idx = len(wf.data.materials) - 1
ret = bmesh.ops.create_cube(bm_wf, size=1.0, matrix=Matrix.Translation((0.0, 0.08, OPTIC_Y)) @ Matrix.Diagonal((4.16, 0.08, 2.06, 1.0)))
for v in ret["verts"]:
    for fc in v.link_faces:
        fc.material_index = back_idx
bm_wf.to_mesh(wf.data)
bm_wf.free()

export_both(
    bp,
    os.path.join(ROOT_MASTER, "batch2_refined/export/L3_hunyuan_mirror_wall_04.glb"),
    os.path.join(RUNTIME_DIR, "L3_hunyuan_mirror_wall_04.glb"),
)

# ==============================================================================
# 3. L3_hunyuan_splitter_50.glb (OPT-05)
#    Nodes: BASE_VERNIER, SPLITTER_PIVOT([0,1.35,0]) -> OPTIC_SPLITTER_GLASS (z=0, +z), WAVEGUIDE_RING
# ==============================================================================
print("=== [3/6] Refining L3_hunyuan_splitter_50.glb ===")
bp = os.path.join(ROOT_MASTER, "batch2_refined/blend/L3_hunyuan_splitter_50.blend")
bpy.ops.wm.open_mainfile(filepath=bp)
root = bpy.data.objects["L3_hunyuan_splitter_50"]
base = bpy.data.objects["BASE_VERNIER"]
piv = bpy.data.objects["SPLITTER_PIVOT"]
# Scale base slightly so pedestal reaches ~0.95m cleanly under Y=1.35m pivot
ground_root_and_scale(root, 1.18)
piv.location = Vector((0.0, 0.0, OPTIC_Y))
piv.rotation_euler = (0.0, 0.0, 0.0)

for old_n in ("OPTIC_SURFACE", "OPTIC_SPLITTER_GLASS", "WAVEGUIDE_RING"):
    if old_n in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[old_n], do_unlink=True)

mat_glass = make_pbr_mat("OPTICAL_GLASS", (0.76, 0.93, 1.0), 0.08, 0.05, alpha=0.48)
mat_ring = make_pbr_mat("SPLITTER_WAVEGUIDE", (0.64, 0.50, 0.28), 0.78, 0.34, emission=(0.15, 0.55, 0.72), emission_strength=0.35)

# OPTIC_SPLITTER_GLASS: strictly vertical plate on Y=0 (glTF Z=0), normal -Y (glTF +Z), halfWidth = 0.36m, height = 0.72m
bm_sg = bmesh.new()
hw, hh = 0.36, 0.36
v0 = bm_sg.verts.new((-hw, 0.0, -hh))
v1 = bm_sg.verts.new(( hw, 0.0, -hh))
v2 = bm_sg.verts.new(( hw, 0.0,  hh))
v3 = bm_sg.verts.new((-hw, 0.0,  hh))
f = bm_sg.faces.new((v0, v1, v2, v3))
if f.normal.y > 0:
    f.normal_flip()
create_mesh_obj("OPTIC_SPLITTER_GLASS", bm_sg, piv, loc=(0, 0, 0), mat=mat_glass)

# WAVEGUIDE_RING: rectangular metallic frame around glass
bm_wr = bmesh.new()
for (sx, sy, sz, cx, cy, cz) in [
    (0.80, 0.06, 0.05, 0, 0,  0.385),
    (0.80, 0.06, 0.05, 0, 0, -0.385),
    (0.05, 0.06, 0.72, -0.385, 0, 0),
    (0.05, 0.06, 0.72,  0.385, 0, 0),
]:
    bmesh.ops.create_cube(bm_wr, size=1.0, matrix=Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1)))
create_mesh_obj("WAVEGUIDE_RING", bm_wr, piv, loc=(0, 0, 0), mat=mat_ring)

export_both(
    bp,
    os.path.join(ROOT_MASTER, "batch2_refined/export/L3_hunyuan_splitter_50.glb"),
    os.path.join(RUNTIME_DIR, "L3_hunyuan_splitter_50.glb"),
)

# ==============================================================================
# 4. L3_hunyuan_refract_tank.glb (OPT-06)
#    Nodes: TANK_FRAME, LIQUID_VOLUME (center Y=1.350, vertical faces), QUARTZ_BRIDGE_CORE
# ==============================================================================
print("=== [4/6] Refining L3_hunyuan_refract_tank.glb ===")
bp = os.path.join(ROOT_MASTER, "batch2_refined/blend/L3_hunyuan_refract_tank.blend")
bpy.ops.wm.open_mainfile(filepath=bp)
root = bpy.data.objects["L3_hunyuan_refract_tank"]
frame = bpy.data.objects["TANK_FRAME"]
quartz = bpy.data.objects.get("QUARTZ_TIR_GUIDE") or bpy.data.objects.get("QUARTZ_BRIDGE_CORE")
quartz.name = "QUARTZ_BRIDGE_CORE"
for old_n in ("OPTIC_LIQUID", "LIQUID_VOLUME"):
    if old_n in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[old_n], do_unlink=True)

# Scale tank assembly up cleanly so optical liquid center sits at Z = 1.350m
ground_root_and_scale(root, 1.32)

mat_liq = make_pbr_mat("OPTICAL_GLASS", (0.62, 0.90, 0.98), 0.04, 0.04, alpha=0.42)
# LIQUID_VOLUME: exact width_x_m = 0.800, depth_z_m = 0.560 (Blender Y), height_y_m = 0.640 (Blender Z), centered at (0, 0, 1.350)
bm_lv = bmesh.new()
bmesh.ops.create_cube(bm_lv, size=1.0, matrix=Matrix.Diagonal((0.800, 0.560, 0.640, 1.0)))
create_mesh_obj("LIQUID_VOLUME", bm_lv, root, loc=(0.0, 0.0, OPTIC_Y), mat=mat_liq)

export_both(
    bp,
    os.path.join(ROOT_MASTER, "batch2_refined/export/L3_hunyuan_refract_tank.glb"),
    os.path.join(RUNTIME_DIR, "L3_hunyuan_refract_tank.glb"),
)

# ==============================================================================
# 5. L3_hunyuan_lens_assembly.glb (OPT-08)
#    Nodes: OPTICAL_RAIL_BASE, LENS_CARRIAGE_CONVEX -> OPTIC_LENS_CONVEX (Y=1.350),
#           LENS_CARRIAGE_CONCAVE -> OPTIC_LENS_CONCAVE (Y=1.350), PULSE_LEVER_HANDLE
# ==============================================================================
print("=== [5/6] Refining L3_hunyuan_lens_assembly.glb ===")
bp = os.path.join(ROOT_MASTER, "batch2_refined/blend/L3_hunyuan_lens_assembly.blend")
bpy.ops.wm.open_mainfile(filepath=bp)
root = bpy.data.objects["L3_hunyuan_lens_assembly"]
rail = bpy.data.objects.get("BASE_SLIDER") or bpy.data.objects.get("OPTICAL_RAIL_BASE")
rail.name = "OPTICAL_RAIL_BASE"
lever = bpy.data.objects.get("PULSE_LEVER") or bpy.data.objects.get("PULSE_LEVER_HANDLE")
lever.name = "PULSE_LEVER_HANDLE"
for old_n in ("LENS_FRAME", "OPTIC_SURFACE", "LENS_CARRIAGE_CONVEX", "OPTIC_LENS_CONVEX", "LENS_CARRIAGE_CONCAVE", "OPTIC_LENS_CONCAVE"):
    if old_n in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[old_n], do_unlink=True)

ground_root_and_scale(root, 1.12)

mat_carr = make_pbr_mat("LENS_CARRIAGE_BRASS", (0.58, 0.45, 0.25), 0.78, 0.36)
mat_lens = make_pbr_mat("OPTICAL_GLASS", (0.80, 0.94, 1.0), 0.06, 0.04, alpha=0.52)

def build_lens_carriage(carr_name, lens_name, y_pos_blender, is_convex=True):
    carr = create_empty(carr_name, root, loc=(0.0, y_pos_blender, OPTIC_Y))
    # Carriage ring + support stem
    bm_c = bmesh.new()
    segs = 32
    r_in, r_out, hy = 0.30, 0.35, 0.05
    for i in range(segs):
        a0, a1 = 2*math.pi*i/segs, 2*math.pi*(i+1)/segs
        p0 = bm_c.verts.new((r_out*math.cos(a0), -hy, r_out*math.sin(a0)))
        p1 = bm_c.verts.new((r_out*math.cos(a1), -hy, r_out*math.sin(a1)))
        p2 = bm_c.verts.new((r_out*math.cos(a1),  hy, r_out*math.sin(a1)))
        p3 = bm_c.verts.new((r_out*math.cos(a0),  hy, r_out*math.sin(a0)))
        bm_c.faces.new((p0, p1, p2, p3))
    bmesh.ops.create_cube(bm_c, size=1.0, matrix=Matrix.Translation((0, 0, -0.62)) @ Matrix.Diagonal((0.14, 0.14, 0.56, 1)))
    mesh_c = bpy.data.meshes.new(carr_name + "_Mesh")
    bm_c.to_mesh(mesh_c); bm_c.free()
    carr_mesh = bpy.data.objects.new(carr_name + "_Frame", mesh_c)
    bpy.context.scene.collection.objects.link(carr_mesh)
    carr_mesh.parent = carr
    carr_mesh.data.materials.append(mat_carr)

    # Lens optic disc/biconvex/biconcave centered at (0,0,0) in carriage local (= world Y=1.350)
    bm_l = bmesh.new()
    if is_convex:
        bmesh.ops.create_uvsphere(bm_l, u_segments=24, v_segments=12, radius=0.30, matrix=Matrix.Diagonal((1.0, 0.26, 1.0, 1.0)))
    else:
        bmesh.ops.create_cone(bm_l, cap_ends=True, cap_tris=False, segments=24, radius1=0.30, radius2=0.30, depth=0.06, matrix=Matrix.Rotation(math.pi/2, 4, 'X'))
    create_mesh_obj(lens_name, bm_l, carr, loc=(0, 0, 0), mat=mat_lens)

# Convex at glTF Z = +0.52 (Blender Y = -0.52), Concave at glTF Z = -0.32 (Blender Y = +0.32)
build_lens_carriage("LENS_CARRIAGE_CONVEX", "OPTIC_LENS_CONVEX", -0.52, is_convex=True)
build_lens_carriage("LENS_CARRIAGE_CONCAVE", "OPTIC_LENS_CONCAVE", +0.32, is_convex=False)

export_both(
    bp,
    os.path.join(ROOT_MASTER, "batch2_refined/export/L3_hunyuan_lens_assembly.glb"),
    os.path.join(RUNTIME_DIR, "L3_hunyuan_lens_assembly.glb"),
)

# ==============================================================================
# 6. L3_hunyuan_prism_60.glb (OPT-03 / OPT-07)
#    Nodes: BASE_VERNIER, PRISM_PIVOT([0,1.35,0]) -> OPTIC_PRISM_GLASS (60° equilateral, sideLen=0.68m), WAVEGUIDE_RING
# ==============================================================================
print("=== [6/6] Refining L3_hunyuan_prism_60.glb ===")
bp = os.path.join(ROOT_MASTER, "batch1_refined/blend/L3_hunyuan_prism_60.blend")
bpy.ops.wm.open_mainfile(filepath=bp)
root = bpy.data.objects["L3_hunyuan_prism_60"]
base = bpy.data.objects["BASE_VERNIER"]
piv = bpy.data.objects["PRISM_PIVOT"]
ground_root_and_scale(root, 1.0)
piv.location = Vector((0.0, 0.0, OPTIC_Y))
piv.rotation_euler = (0.0, 0.0, 0.0)

for old_n in ("OPTIC_SURFACE", "OPTIC_PRISM_GLASS", "WAVEGUIDE_RING"):
    if old_n in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[old_n], do_unlink=True)

mat_prism = make_pbr_mat("OPTICAL_GLASS", (0.85, 0.96, 1.0), 0.05, 0.03, alpha=0.55)
mat_pring = make_pbr_mat("PRISM_WAVEGUIDE", (0.64, 0.50, 0.28), 0.78, 0.34, emission=(0.18, 0.62, 0.80), emission_strength=0.35)

# Strict equilateral 60° prism: sideLen = 0.680m, circumradius R = sideLen / sqrt(3) = 0.3926m, height = 0.680m
# Apex pointing to glTF +Z (Blender -Y), base parallel to X axis
side_len = 0.680
R = side_len / math.sqrt(3.0)
hh = 0.340
bm_p = bmesh.new()
angles = [-math.pi/2, -math.pi/2 + 2*math.pi/3, -math.pi/2 + 4*math.pi/3]
bot = [bm_p.verts.new((R*math.cos(a), R*math.sin(a), -hh)) for a in angles]
top = [bm_p.verts.new((R*math.cos(a), R*math.sin(a),  hh)) for a in angles]
bm_p.faces.new((bot[0], bot[2], bot[1]))
bm_p.faces.new((top[0], top[1], top[2]))
for i in range(3):
    ni = (i + 1) % 3
    bm_p.faces.new((bot[i], bot[ni], top[ni], top[i]))
bmesh.ops.recalc_face_normals(bm_p, faces=bm_p.faces)
create_mesh_obj("OPTIC_PRISM_GLASS", bm_p, piv, loc=(0, 0, 0), mat=mat_prism)

# WAVEGUIDE_RING collar at bottom of prism (Z = -0.36 in pivot local)
bm_pw = bmesh.new()
bmesh.ops.create_cone(bm_pw, cap_ends=True, cap_tris=False, segments=32, radius1=0.44, radius2=0.42, depth=0.06, matrix=Matrix.Translation((0, 0, -0.37)))
create_mesh_obj("WAVEGUIDE_RING", bm_pw, piv, loc=(0, 0, 0), mat=mat_pring)

export_both(
    bp,
    os.path.join(ROOT_MASTER, "batch1_refined/export/L3_hunyuan_prism_60.glb"),
    os.path.join(RUNTIME_DIR, "L3_hunyuan_prism_60.glb"),
)

print("M2_1_ALL_6_DONE")
