"""Draws the chip that every material in the library is photographed on: a rounded plate with a dome and a hole.

    uv run --with cadquery samples/chip.py samples/chip.step
"""

import sys

import cadquery as cq

plate = cq.Workplane("XZ").rect(44, 44).extrude(5).edges("|Y").fillet(10)
plate = plate.cut(cq.Workplane("XZ", origin=(-14.5, 1, 14.5)).circle(2.6).extrude(8))
plate = plate.faces("<Y or >Y").edges().fillet(1.6)
# A ball that sticks out of the plate shows how the material reflects from every side
ball = cq.Workplane("XZ", origin=(0, 0, 0)).sphere(16).intersect(cq.Workplane("XZ").rect(60, 60).extrude(30))
ball = ball.translate((2.5, 4.5, -2.5))
chip = plate.union(ball)
chip = chip.edges(cq.selectors.BoxSelector((-18, -5.2, -22), (22, -4.8, 18))).fillet(1.2)
assert chip.val().isValid()
a = cq.Assembly(name="Sample")
a.add(chip, name="Chip")
a.export(sys.argv[1])
b = chip.val().BoundingBox()
print(f"{b.xlen:.1f} x {b.ylen:.1f} x {b.zlen:.1f} mm")
