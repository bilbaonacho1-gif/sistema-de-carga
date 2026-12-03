"""
Piezas de Sistemas de Carga modeladas en Blender, con el detalle de la chapa real:
dobleces con radio, ranuras troqueladas con las puntas redondeadas, cantos matados y la
tornillería con su arandela, su tuerca y la rosca.

Genera un .glb por columna (T-90, T-110, T-130) en src/web/three/models/, con:
  - «tramo»: 75 mm de columna con una fila de agujeros en el medio (se repite hacia arriba)
  - «liso»: 1 m de columna sin agujeros (se estira a lo que haga falta)
  - «tapa»: el corte de la chapa, para tapar arriba
  - «base»: la base en L (planos «BASES 90 - 110 - 130»)
  - «tornilleria»: los bulones de la unión base-columna y las brocas al piso

Medidas de los planos «PATAS 90 - 110 - 130», «BASES» y «UNION BASE PATA» (las mismas que
src/shared/rack/technicalSpecs.ts). Se corre con Blender como módulo de Python:

    pip install bpy
    python tools/blender/piezas.py

Ejes de Blender: X a lo ancho de la cara, Y hacia atrás (el fondo de la columna), Z arriba.
Al exportar a glTF queda: x igual, y = arriba, z = -Y (la cara frontal en z = 0, el resto hacia -z).
"""
import math
import os
import sys

import bpy  # (primero bpy: bmesh y mathutils vienen con él)
import bmesh
from mathutils import Matrix, Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'web', 'three', 'models')

PROFILES = [
    # id del programa, ancho de cara, fondo, espesor
    ('P80', 90.0, 64.0, 2.0),
    ('P100', 110.0, 64.0, 2.0),
    ('P120', 130.6, 64.0, 2.5),
]

# agujeros (VISUAL.holes)
PITCH = 75.0
SLOT_HALF_W = 6.0
BULGE_R = 8.0
SLOT_HALF_H = 15.0
FRONT_COL_FROM_EDGE = 24.5
SIDE_HOLE_R = 5.0
SIDE_HOLE_FROM_FRONT = 15.2
GROOVE_HALF_BASE = 13.0
GROOVE_HALF_TOP = 5.0
GROOVE_DEPTH = 10.0

BASE_T = 4.0
BASE_DEEP = 95.0
FLANGE_H = 60.0

SEG_ARC = 4   # segmentos por cada 90° de doblez


# ------------------------------------------------------------------ geometría 2D

def v2(x, y):
    return Vector((x, y))


def fillet(points, radius, closed=False):
    """Redondea las esquinas de una polilínea con un radio (el arco tangente a los dos tramos)."""
    pts = [v2(*p) for p in points]
    out = [pts[0]] if not closed else []
    n = len(pts)
    rng = range(n) if closed else range(1, n - 1)
    for i in rng:
        p0, p, p1 = pts[i - 1], pts[i], pts[(i + 1) % n]
        d1 = (p - p0).normalized()
        d2 = (p1 - p).normalized()
        cross = d1.x * d2.y - d1.y * d2.x
        turn = math.atan2(cross, d1.dot(d2))
        if abs(turn) < 1e-4:
            out.append(p)
            continue
        r = radius(i) if callable(radius) else radius
        cut = r * math.tan(abs(turn) / 2)
        cut = min(cut, (p - p0).length * 0.49, (p1 - p).length * 0.49)
        r = cut / math.tan(abs(turn) / 2)
        t1 = p - d1 * cut
        side = 1 if cross > 0 else -1
        nrm = v2(-d1.y, d1.x) * side
        c = t1 + nrm * r
        a0 = math.atan2(t1.y - c.y, t1.x - c.x)
        steps = max(2, math.ceil(abs(turn) / (math.pi / 2) * SEG_ARC))
        for k in range(steps + 1):
            a = a0 + turn * k / steps
            out.append(c + v2(math.cos(a), math.sin(a)) * r)
    if not closed:
        out.append(pts[-1])
    return out


def offset(poly, dist):
    """Corre una polilínea abierta hacia su izquierda (dist > 0) o derecha, con esquinas a inglete."""
    out = []
    n = len(poly)
    for i in range(n):
        if i == 0:
            d = (poly[1] - poly[0]).normalized()
            nrm = v2(-d.y, d.x)
        elif i == n - 1:
            d = (poly[-1] - poly[-2]).normalized()
            nrm = v2(-d.y, d.x)
        else:
            da = (poly[i] - poly[i - 1]).normalized()
            db = (poly[i + 1] - poly[i]).normalized()
            na, nb = v2(-da.y, da.x), v2(-db.y, db.x)
            nrm = (na + nb)
            nrm = nrm / max(0.2, nrm.dot(na))
        out.append(poly[i] + nrm * dist)
    return out


def sheet_outline(chain, t, inner_r):
    """El contorno cerrado de una chapa doblada: `chain` es una cara de la chapa y el espesor va a su izquierda."""
    mid = offset([v2(*p) for p in chain], t / 2)
    mid = fillet(mid, inner_r + t / 2)
    a = offset(mid, t / 2)
    b = offset(mid, -t / 2)
    return a + list(reversed(b))


# ------------------------------------------------------------------ mallas

def new_object(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def prism(name, outline, z0, z1, frame=None):
    """Prisma de un contorno 2D. frame: función (u, v, w) -> (x, y, z) para orientarlo; por defecto (u, v) = (x, y) y w = z."""
    bm = bmesh.new()
    f = frame or (lambda u, v, w: (u, v, w))
    bot = [bm.verts.new(f(p.x, p.y, z0)) for p in outline]
    top = [bm.verts.new(f(p.x, p.y, z1)) for p in outline]
    bm.faces.new(list(reversed(bot)))
    bm.faces.new(top)
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([bot[i], bot[j], top[j], top[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object(name, bm)


def lathe(name, profile, segs=24, axis='Z', at=(0, 0, 0), hexagon=False):
    """Pieza de revolución: profile = [(radio, altura)] cerrado. Gira sobre el eje dado."""
    bm = bmesh.new()
    rings = []
    for (r, h) in profile:
        ring = []
        for k in range(segs):
            a = 2 * math.pi * k / segs
            ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), h)))
        rings.append(ring)
    n = len(rings)
    # un perfil que arranca y termina en el eje no se cierra sobre sí mismo
    closed = profile[0][0] > 0 or profile[-1][0] > 0
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(segs):
            k2 = (k + 1) % segs
            bm.faces.new([a[k], a[k2], b[k2], b[k]])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = new_object(name, bm)
    orient(ob, axis, at)
    return ob


def orient(ob, axis, at):
    if axis == 'X':
        ob.data.transform(Matrix.Rotation(math.pi / 2, 4, 'Y'))
    elif axis == 'Y':
        ob.data.transform(Matrix.Rotation(-math.pi / 2, 4, 'X'))
    ob.data.transform(Matrix.Translation(Vector(at)))


def hex_nut(name, af, height, axis='Z', at=(0, 0, 0), hole=None):
    """Tuerca o cabeza hexagonal con los chaflanes de 30° arriba y abajo (la «arandela» redonda que dejan)."""
    rc = af / 2 / math.cos(math.pi / 6)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=rc, radius2=rc, depth=height)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 6, 3, 'Z'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, height / 2))
    ob = new_object(name, bm)
    ch = min(height * 0.18, (rc - af / 2) * 1.6)
    cut = lathe(name + '_ch', [(0, -1), (af / 2 * 0.97, -1), (af / 2 * 0.97, 0), (rc + 0.4, ch + 0.6), (rc + 0.4, height - ch - 0.6),
                               (af / 2 * 0.97, height), (af / 2 * 0.97, height + 1), (0, height + 1)], segs=36)
    boolean(ob, cut, 'INTERSECT')
    if hole:
        h = lathe(name + '_h', [(0, -1), (hole, -1), (hole, height + 1), (0, height + 1)], segs=20)
        boolean(ob, h, 'DIFFERENCE')
    orient(ob, axis, at)
    return ob


def threaded_rod(name, r, length, pitch=1.5, axis='Z', at=(0, 0, 0), segs=16):
    """Varilla roscada: la rosca como anillos (a esta escala no hace falta la hélice), con la punta achaflanada."""
    prof = [(0, 0)]
    z = 0.0
    depth = pitch * 0.32
    while z + pitch <= length - pitch * 0.6:
        prof += [(r, z + pitch * 0.15), (r, z + pitch * 0.35), (r - depth, z + pitch * 0.65), (r - depth, z + pitch * 0.85)]
        z += pitch
    prof += [(r, z + pitch * 0.15), (r - pitch * 0.5, length), (0, length)]
    return lathe(name, prof, segs=segs, axis=axis, at=at)


def boolean(ob, cutter, op='DIFFERENCE'):
    mod = ob.modifiers.new('b', 'BOOLEAN')
    mod.operation = op
    mod.solver = 'EXACT'
    mod.object = cutter
    apply_modifiers(ob)
    bpy.data.objects.remove(cutter, do_unlink=True)


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    bpy.data.meshes.remove(old)


def join(name, obs):
    bm = bmesh.new()
    for o in obs:
        o.data.transform(o.matrix_world)
        bm.from_mesh(o.data)
        bpy.data.objects.remove(o, do_unlink=True)
    return new_object(name, bm)


def bevel(ob, width, angle=50, segments=1):
    mod = ob.modifiers.new('bv', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(angle)
    mod.harden_normals = False
    apply_modifiers(ob)


def finish(ob, angle=32):
    """Escala a metros, limpia y deja las caras suaves salvo los cantos vivos."""
    me = ob.data
    me.transform(Matrix.Scale(0.001, 4))
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(angle))
    return ob


def slot_outline(cx, cy):
    """La ranura troquelada (12 de ancho, abultamiento de Ø16, 30 de alto) con las cuatro puntas redondeadas."""
    a, R, top = SLOT_HALF_W, BULGE_R, SLOT_HALF_H
    yb = math.sqrt(R * R - a * a)
    th = math.atan2(yb, a)
    n = 12
    pts = [(-a, top), (a, top), (a, yb)]
    pts += [(R * math.cos(th - 2 * th * k / n), R * math.sin(th - 2 * th * k / n)) for k in range(1, n)]
    pts += [(a, -yb), (a, -top), (-a, -top), (-a, -yb)]
    pts += [(R * math.cos(math.pi + th - 2 * th * k / n), R * math.sin(math.pi + th - 2 * th * k / n)) for k in range(1, n)]
    pts += [(-a, yb)]
    # las cuatro puntas de la matriz son redondeadas (r 2); el resto queda como está
    corners = {0, 1, n + 3, n + 4}
    out = []
    for i, p in enumerate(pts):
        if i in corners:
            out += fillet([pts[i - 1], p, pts[(i + 1) % len(pts)]], 2.0)[1:-1]
        else:
            out.append(v2(*p))
    return [v2(cx + p.x, cy + p.y) for p in out]


def circle(cx, cy, r, n=20):
    return [v2(cx + r * math.cos(2 * math.pi * k / n), cy + r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def stadium(cx, y0, y1, r, n=8):
    pts = [v2(cx + r * math.cos(math.pi + math.pi * k / n), y0 + r * math.sin(math.pi + math.pi * k / n)) for k in range(n + 1)]
    pts += [v2(cx + r * math.cos(math.pi * k / n), y1 + r * math.sin(math.pi * k / n)) for k in range(n + 1)]
    return pts


# ------------------------------------------------------------------ columna

def column_chain(W, D):
    """Una cara de la chapa de la columna, de punta a punta (x, y Blender: y hacia atrás). El espesor va a la izquierda."""
    w = W / 2
    g = min(GROOVE_HALF_BASE, w - FRONT_COL_FROM_EDGE - BULGE_R - 0.5)
    gt = min(GROOVE_HALF_TOP, g - 4)
    gd = GROOVE_DEPTH
    neck, lip_out, hook = w - 15, w - 5, 4.7
    step, step_end = 20.4, 20.4 + 11
    # en el programa el fondo es -z; en Blender, +y. La cadena se recorre igual que en upright.ts
    half = [(lip_out, -D + hook), (lip_out, -D), (neck, -D), (neck, -step_end), (w, -step), (w, 0), (g, 0), (gt, -gd), (0, -gd)]
    full = half + [(-x, z) for (x, z) in reversed(half[:-1])]
    # (x, z programa) -> (x, y Blender) = (x, -z): espeja, así que la izquierda pasa a ser la derecha
    return [(x, -z) for (x, z) in full]


def column_parts(pid, W, D, t):
    chain = column_chain(W, D)
    # al pasar a Blender se espejó: el espesor (que en el programa va a la izquierda) queda a la derecha
    outline = sheet_outline(list(reversed(chain)), t, t)
    half = PITCH / 2
    w = W / 2
    col = w - FRONT_COL_FROM_EDGE

    tramo = prism('tramo', outline, -half, half)
    cut = []
    for sx in (-1, 1):
        # ranuras del frente: en el plano x–z, atraviesan la cara (y de -1,5 a t + 1,5)
        cut.append(prism('c', slot_outline(sx * col, 0), -1.5, t + 1.5, frame=lambda u, v, ww: (u, ww, v)))
        # agujeros de los costados: a lo largo de x
        cut.append(prism('c', circle(SIDE_HOLE_FROM_FRONT, 0, SIDE_HOLE_R), sx * (w + 1.5), sx * (w - t - 1.5), frame=lambda u, v, ww: (ww, u, v)))
    boolean(tramo, join('cut', cut))
    # sin tapas: los tramos se apilan
    bm = bmesh.new()
    bm.from_mesh(tramo.data)
    caps = [f for f in bm.faces if abs(f.normal.z) > 0.99 and all(abs(abs(v.co.z) - half) < 1e-3 for v in f.verts)]
    bmesh.ops.delete(bm, geom=caps, context='FACES_ONLY')
    bm.to_mesh(tramo.data)
    bm.free()
    # el canto de los agujeros, apenas matado (después de sacar las tapas, para que no se note la unión entre tramos)
    bevel(tramo, 0.25, angle=60)
    finish(tramo)

    liso = prism('liso', outline, 0, 1000)
    bm = bmesh.new()
    bm.from_mesh(liso.data)
    caps = [f for f in bm.faces if abs(f.normal.z) > 0.99]
    bmesh.ops.delete(bm, geom=caps, context='FACES_ONLY')
    bm.to_mesh(liso.data)
    bm.free()
    finish(liso)

    bm = bmesh.new()
    vs = [bm.verts.new((p.x, p.y, 0)) for p in outline]
    bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bm.faces[0].normal.z < 0:
        bm.faces[0].normal_flip()
    tapa = finish(new_object('tapa', bm))
    return [tramo, liso, tapa]


# ------------------------------------------------------------------ base

def base_parts(W, t_col):
    Wb = W + 60
    t = BASE_T
    deep = BASE_DEEP
    # chapa en L vista de costado (y Blender = hacia atrás, z = arriba): el piso va de atrás hacia
    # adelante y dobla hacia arriba en la pestaña; la cara de afuera es la de abajo / la de adelante
    chain = [(-t, FLANGE_H), (-t, 0), (deep - t, 0)]
    outline = sheet_outline(chain, t, t)
    side = lambda u, v, ww: (ww, u, v)
    base = prism('base', outline, -Wb / 2, Wb / 2, frame=side)

    cut = []
    # la pestaña es un trapecio: abajo el ancho de la placa, arriba el de la columna
    for sx in (-1, 1):
        y_lo = 2 * t + 1
        xa = Wb / 2 - (y_lo / FLANGE_H) * 30
        tri = [v2(sx * xa, y_lo), v2(sx * (Wb / 2 - 30 * (FLANGE_H + 1) / FLANGE_H), FLANGE_H + 1), v2(sx * (Wb / 2 + 5), FLANGE_H + 1), v2(sx * (Wb / 2 + 5), y_lo)]
        tri = tri if sx > 0 else list(reversed(tri))
        cut.append(prism('c', tri, -t - 2, 1.5, frame=lambda u, v, ww: (u, ww, v)))
    # ranuras de 10 × 20 de los bulones
    for sx in (-1, 1):
        cut.append(prism('c', stadium(sx * (W - 49) / 2, FLANGE_H - 30 + 5, FLANGE_H - 10 - 5, 5), -t - 2, 1.5, frame=lambda u, v, ww: (u, ww, v)))
    # agujeros de Ø18 de las brocas
    anchor_y = deep - t - 41
    for sx in (-1, 1):
        cut.append(prism('c', circle(sx * (Wb / 2 - 20), anchor_y, 9, 24), -1, t + 1))
    # puntas de atrás de la placa, redondeadas (r 8)
    for sx in (-1, 1):
        cx, cy, r = sx * (Wb / 2 - 8), deep - t - 8, 8
        q = [v2(cx + r * math.cos(a), cy + r * math.sin(a)) for a in [(math.pi / 2) * k / 6 * (1 if sx > 0 else -1) + (0 if sx > 0 else math.pi) for k in range(7)]]
        poly = q + [v2(sx * (Wb / 2 + 3), deep - t + 3)]
        poly = poly if sx > 0 else list(reversed(poly))
        cut.append(prism('c', poly, -1, t + 1))
    boolean(base, join('cut', cut))
    bevel(base, 0.6, angle=50)
    finish(base)

    # tornillería (en mm; Blender: y hacia atrás, z arriba)
    parts = []
    bz = FLANGE_H - 20     # altura de los bulones, en el medio de la ranura
    for sx in (-1, 1):
        x = sx * (W - 49) / 2
        # adelante: arandela plana de 3/8" y la cabeza del bulón (y negativo = hacia el pasillo)
        parts.append(lathe('ar', [(5.2, 0), (11, 0), (11, 1.6), (5.2, 1.6)], segs=28, axis='Y', at=(x, -t - 1.6, bz)))
        parts.append(hex_nut('cab', 14.3, 6.0, axis='Y', at=(x, -t - 1.6 - 6.0, bz)))
        # adentro de la columna: arandela cuadrada, tuerca y la punta roscada
        y_in = t_col
        sq = prism('sq', [v2(x - 9, bz - 9), v2(x + 9, bz - 9), v2(x + 9, bz + 9), v2(x - 9, bz + 9)], y_in, y_in + 1.6, frame=lambda u, v, ww: (u, ww, v))
        bevel(sq, 0.4, angle=50)
        parts.append(sq)
        parts.append(hex_nut('tu', 14.3, 8.0, axis='Y', at=(x, y_in + 1.6, bz)))
        parts.append(threaded_rod('ro', 4.75, 14.0, pitch=1.4, axis='Y', at=(x, y_in + 3.6, bz)))
    # las brocas al piso: arandela, tuerca y la punta del espárrago
    ay = deep - t - 41
    for sx in (-1, 1):
        x = sx * (Wb / 2 - 20)
        parts.append(lathe('ar', [(6.5, 0), (12, 0), (12, 2.5), (6.5, 2.5)], segs=28, at=(x, ay, t)))
        parts.append(hex_nut('tu', 19.0, 10.0, at=(x, ay, t + 2.5)))
        parts.append(threaded_rod('ro', 6.0, 16.0, pitch=1.75, at=(x, ay, t + 6.5)))
    tor = join('tornilleria', parts)
    finish(tor, angle=40)
    return [base, tor]


# ------------------------------------------------------------------ main

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export(path, obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True,
                              export_normals=True, export_texcoords=False, export_materials='NONE',
                              export_apply=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[1:] or [p[0] for p in PROFILES]
    for pid, W, D, t in PROFILES:
        if pid not in only:
            continue
        reset()
        obs = column_parts(pid, W, D, t) + base_parts(W, t)
        path = os.path.abspath(os.path.join(OUT, f'columna-{pid}.glb'))
        export(path, obs)
        tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in obs)
        print(f'{pid}: {path} ({os.path.getsize(path) // 1024} kB, {tris} triángulos)')


if __name__ == '__main__':
    main()
