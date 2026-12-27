"""Draws the sample product, a small table radio, and writes it as a STEP file with named parts.

It is our own design, made for Materialism. Run it with CadQuery 2.5 or later:

    uv run --with cadquery samples/radio.py public/samples/radio.step

All sizes are in millimetres. X is the width, Y the depth (the front is at -Y), Z points up.
"""

import math
import sys

import cadquery as cq

W, D, H = 204.0, 62.0, 118.0  # the case
CORNER = 22.0
FRONT = -D / 2
FOOT = 5.0  # how far the feet lift the case
MID = FOOT + H / 2

SPEAKER_X, DIAL_X = -42.0, 58.0


def at_front(y=0.0):
    """A workplane on the front of the case, y mm inside it. Its X is to the right, its Y up, its normal to the viewer."""
    return cq.Workplane("XZ", origin=(0, FRONT + y, MID))


def case_block(width, height, depth, corner, y):
    return at_front(y).rect(width, height).extrude(-depth).edges("|Y").fillet(corner)


def case():
    outer = case_block(W, H, D, CORNER, 0).faces("<Y or >Y").edges().fillet(3.2)
    inner = case_block(W - 6, H - 6, D - 6, CORNER - 3, 3)
    shell = outer.cut(inner)
    # A joint runs around the case, 0.8 mm wide and 1 mm deep
    groove = case_block(W + 2, H + 2, 0.8, CORNER + 1, 38).cut(case_block(W - 2, H - 2, 0.8, CORNER - 1, 38))
    shell = shell.cut(groove)
    # Openings for the front plate and the socket at the back
    shell = shell.cut(case_block(W - 14, H - 14, 6, CORNER - 7, -1))
    shell = shell.cut(cq.Workplane("XZ", origin=(60, D / 2 + 1, FOOT + 24)).slot2D(11, 4.6).extrude(6))
    return shell


def front_plate():
    plate = case_block(W - 14.6, H - 14.6, 2.0, CORNER - 7.3, 1.2)
    plate = plate.cut(at_front(-1).center(SPEAKER_X, 0).circle(37.6).extrude(-8))
    plate = plate.cut(at_front(-1).center(DIAL_X, 17).circle(24.1).extrude(-8))
    for x in (-19, 0, 19):
        plate = plate.cut(at_front(-1).center(DIAL_X + x, -30).circle(5.7).extrude(-8))
    return plate.faces("<Y").edges().chamfer(0.35)


def grille():
    # Holes in rings, closer than a grid would allow, and with no seam
    points = [(0.0, 0.0)]
    pitch = 3.5
    for ring in range(1, 10):
        count = ring * 6
        points += [
            (ring * pitch * math.cos(2 * math.pi * i / count + ring * 0.3), ring * pitch * math.sin(2 * math.pi * i / count + ring * 0.3))
            for i in range(count)
        ]
    disc = at_front(1.9).center(SPEAKER_X, 0).circle(37.3).extrude(-1.0)
    return disc.cut(at_front(1).center(SPEAKER_X, 0).pushPoints(points).circle(1.15).extrude(-4))


def grille_ring():
    ring = at_front(0.2).center(SPEAKER_X, 0).circle(40.2).circle(37.3).extrude(-3.0)
    return ring.faces("<Y").edges().fillet(0.7)


def speaker():
    cone = cq.Workplane("XZ", origin=(SPEAKER_X, FRONT + 4.5, MID)).circle(36).workplane(offset=-14).circle(12).loft()
    return cone.union(cq.Workplane("XZ", origin=(SPEAKER_X, FRONT + 9, MID)).sphere(11))


def dial_plate():
    return at_front(2.4).center(DIAL_X, 17).circle(23.8).extrude(-0.8)


def dial_marks():
    marks = None
    for i in range(25):
        a = math.radians(225 - i * 270 / 24)
        long = i % 6 == 0
        r0, r1 = (16.0 if long else 18.2), 21.0
        mark = (
            at_front(2.4)
            .center(DIAL_X + math.cos(a) * (r0 + r1) / 2, 17 + math.sin(a) * (r0 + r1) / 2)
            .transformed(rotate=(0, 0, math.degrees(a)))
            .rect(r1 - r0, 0.9 if long else 0.5)
            .extrude(0.12)
        )
        marks = mark if marks is None else marks.union(mark)
    return marks


def dial_pointer():
    a = math.radians(118)
    x, y = DIAL_X + math.cos(a) * 14.5, 17 + math.sin(a) * 14.5
    return at_front(2.2).center(x, y).transformed(rotate=(0, 0, 118)).slot2D(9, 1.3).extrude(0.7)


def dial_glass():
    glass = at_front(0.4).center(DIAL_X, 17).circle(23.9).extrude(-1.2)
    return glass.faces("<Y").edges().chamfer(0.4)


def knob():
    r, depth = 9.4, 11.0
    body = at_front(0.2).center(DIAL_X, 17).circle(r).extrude(depth)
    teeth = 48
    cuts = [((r + 0.12) * math.cos(2 * math.pi * i / teeth), (r + 0.12) * math.sin(2 * math.pi * i / teeth)) for i in range(teeth)]
    body = body.faces("<Y").edges().fillet(1.0)
    body = body.cut(at_front(-1.0).center(DIAL_X, 17).pushPoints(cuts).circle(0.42).extrude(depth - 3.2))
    return body.cut(at_front(-depth - 0.2 + 0.7).center(DIAL_X, 17 + 6.4).circle(0.9).extrude(2))


def button(x):
    b = at_front(2.6).center(DIAL_X + x, -30).circle(5.4).extrude(4.4)
    return b.faces("<Y").edges().fillet(0.9)


def lamp():
    return at_front(1.25).center(DIAL_X, -15.6).circle(1.1).extrude(0.4)


def handle_mount(x):
    mount = cq.Workplane("XY", origin=(x, 0, FOOT + H - 1.2)).circle(7.2).extrude(5.2).faces(">Z").edges().fillet(1.4)
    return mount


def handle():
    top = FOOT + H
    path = (
        cq.Workplane("XZ", origin=(0, 0, 0))
        .moveTo(-66, top + 2.0)
        .spline([(-58, top + 13), (-34, top + 22.5), (0, top + 25), (34, top + 22.5), (58, top + 13), (66, top + 2.0)], includeCurrent=True)
    )
    strap = cq.Workplane("XY", origin=(-66, 0, top + 2.0)).rect(3.0, 17.0).sweep(path, transition="round")
    return strap


def foot(x, y):
    return cq.Workplane("XY", origin=(x, y, 0)).circle(7.0).extrude(FOOT + 0.6).faces("<Z").edges().fillet(1.2)


def screw(x, z):
    s = cq.Workplane("XZ", origin=(x, D / 2 + 0.4, z)).circle(2.6).extrude(1.8).faces(">Y").edges().fillet(0.5)
    return s.cut(cq.Workplane("XZ", origin=(x, D / 2 + 0.5, z)).polygon(6, 2.4).extrude(1.2))


def socket():
    return cq.Workplane("XZ", origin=(60, D / 2 - 0.6, FOOT + 24)).slot2D(10.8, 4.4).slot2D(9.0, 2.7).extrude(5)


def build():
    a = cq.Assembly(name="Table radio")
    grey, dark = cq.Color(0.75, 0.75, 0.76), cq.Color(0.08, 0.08, 0.09)

    def add(shape, name, color=grey):
        solids = shape.val() if len(shape.vals()) == 1 else cq.Compound.makeCompound(shape.vals())
        assert solids.isValid(), name
        a.add(solids, name=name, color=color)

    add(case(), "Case")
    add(front_plate(), "Front plate")
    add(grille(), "Grille")
    add(grille_ring(), "Grille ring")
    add(speaker(), "Speaker cone", dark)
    add(dial_plate(), "Dial plate", dark)
    add(dial_marks(), "Dial marks")
    add(dial_pointer(), "Dial pointer", cq.Color(0.9, 0.25, 0.1))
    add(dial_glass(), "Dial glass", cq.Color(0.9, 0.95, 1.0, 0.3))
    add(knob(), "Knob")
    for name, x in (("Button left", -19), ("Button middle", 0), ("Button right", 19)):
        add(button(x), name)
    add(lamp(), "Lamp", cq.Color(0.9, 0.25, 0.1))
    add(handle(), "Strap", cq.Color(0.45, 0.27, 0.15))
    add(handle_mount(-66), "Strap mount left")
    add(handle_mount(66), "Strap mount right")
    for i, (x, y) in enumerate(((-78, -18), (78, -18), (-78, 18), (78, 18))):
        add(foot(x, y), f"Foot {i + 1}", dark)
    for i, (x, z) in enumerate(((-88, FOOT + 14), (88, FOOT + 14), (-88, FOOT + H - 14), (88, FOOT + H - 14))):
        add(screw(x, z), f"Screw {i + 1}")
    add(socket(), "Socket", dark)
    return a


if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "radio.step"
    model = build()
    box = model.toCompound().BoundingBox()
    print(f"{len(model.children)} parts, {box.xlen:.1f} x {box.ylen:.1f} x {box.zlen:.1f} mm")
    model.export(out)
