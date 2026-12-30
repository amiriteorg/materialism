# Materialism

A studio for product pictures, in the browser: [materialism.app](https://materialism.app). Open a CAD or 3D file, put real
materials on its parts, place the light and save a ray-traced picture or film. There is nothing to install, and your files
never leave your computer.

![The program with its sample, a small radio in oak and aluminium](docs/studio.jpg)

It is free and open source, and it is made to be an alternative to KeyShot. It is an
[openclone](https://openclone.sh) project by [Amirite](https://amirite.org), written with AI.

**This is the first version.** Every job below passes our own test. Nobody outside the project has used it for real work yet.

## What it does

| Job | How |
| --- | --- |
| Open a file with its parts and names | STEP, IGES, BREP, GLB, glTF, OBJ, STL, PLY, 3MF, FBX, USDZ, DAE |
| Start with something good | The names and colours of the parts give each a first material that is likely, such as rubber for feet and satin steel for screws. English, German and Danish names work best. One click goes back to the file's own colours. The first light is a clean studio |
| Find your way in large files | Many copies of a part share one row, so that a balcony of 216 parts is a list of 17 |
| Update it when the CAD file changes | Parts keep their materials, labels and movements, also when some have new names |
| Put a material on a part | Drag one of 200 onto it. Parts that share a material change together. A flat piece of the surface shows how large its grain is |
| Let the grain follow the part | Wood and brushed metal run along the longest side of each part, also along a slanted one such as the leg of a chair. Projects from before keep their look, and a switch changes that |
| Use photographed materials | 29 of them come from photographs of real veneer, leather, cloth and stone, in their real size. Coarse cloth and leather have real depth, which you see along the edges |
| Make it look used | Fingerprints, fine scratches and worn edges, as much or as little as you like |
| Change what it is made of | 21 patterns are calculated right through the part, so they have no seams and never repeat: marble, terrazzo, solid wood, forged carbon, turned metal, rust. On top of it comes one of 22 surfaces, from brushed to quilted |
| See the result right away | The picture is calculated ray by ray on your graphics card and gets cleaner while you leave it alone |
| Light it | Choose one of thirteen lights from small pictures of your own product, then click the place where a highlight should be, or drag the lamps on a map. Lamps hang in the room, over a sheet of paper, or far away. HDR and EXR pictures work too |
| Let the program light it | "Light it for me" tries about 19 lamps on your own product and works out six lights from them: clean, white, with a strong shape, dark, warm and on a colour. The lamps stay yours to move |
| Use a real lens | 12 to 300 mm, with blur in front of and behind the part you click. Upright lines for houses and tall products, parallel lines for drawings and icons. Ten cameras, such as 35 mm film, macro and an old lens, bend, darken and blur as theirs do |
| Find the view | Small pictures of the product from every side. Click one to go there |
| Measure it | Click two points of the product and read the distance |
| Save a picture | PNG, JPEG or WebP, up to 8,192 points wide. PNG and JPEG files know their print size, PNG and WebP can have a see-through background |
| Put a logo on it | PNG, JPEG, WebP or SVG, as print, foil or lacquer |
| Set the colours | Eight styles, or your own contrast, shadows, highlights, warmth, vignette and glow |
| Keep looks and cameras | Every look from every camera, saved at once |
| Make a whole set | For a web shop, a website, social media or a catalogue: you say which sides, lights and sizes, and get all pictures in one file. The lamps go around the product with the camera |
| Make a film | A turntable, parts that slide or spin, a product that comes apart. MP4 or single pictures |
| Show it on a website | One HTML file with the product, which visitors turn with a finger or the mouse. It needs no other files and no graphics card |
| Go on later | The browser keeps the project of every tab. Save it as one file to take it somewhere else |

Models with pictures of their own, such as the ones that AI makes, keep them.

![The same radio in three looks, from the front and from close by, made with the program](docs/looks.jpg)

## What it can't do

- It doesn't open the native files of SolidWorks, Creo, Fusion, Inventor or Rhino. Export a STEP file there.
- It doesn't open KeyShot's scenes or materials.
- A material has one pattern and one surface. There are no layers and no node graph.
- It renders on one computer. There is no farm and no queue.
- The page for a website shows finished pictures. Visitors can't come closer or see the product in their own room (AR), and there is no VR.
- Glass and silicone need a thickness. On a part that is a single sheet they look wrong, on one side white.
- Cloth with real depth opens a little along sharp edges of a part. Rounded edges stay closed.
- Colours are for screens (sRGB). There is no CMYK, Pantone or RAL library.
- Large pictures need a graphics card with much memory. On 29 December 2026, in Chrome 159 on a Mac, the program asked for up to
  1.4 GB for 2400 by 1600 points, 5.5 GB for A3 (4961 by 3508) and 13.4 GB for 8192 by 5461, or 14.9 GB with a glow. Afterwards it was 0.4 to 0.5 GB again.
- Without WebGPU it uses WebGL 2. A draft of 2400 by 1600 points took 12 times as long there, 195 seconds instead of 17, and it had some
  grain. A pattern is one plain colour there, the backdrop doesn't get darker towards its edges, and the ten
  cameras don't bend lines or show grain.

## How fast it is

Measured from 27 to 29 December 2026 on a MacBook Pro with an M3 Pro, in Chrome 159.

| | |
| --- | --- |
| Pictures a second while you turn the product | 60 in a window of 1440 by 900 points, 30 at twice the resolution, as on a Retina screen. While the computer was busy with other work, 32 to 58 and 30 |
| First sharp picture after that | 0.6 s |
| 100 samples | 2.7 s |
| A5 at 300 points an inch, "Good" | 50 s |
| STEP file, 211 parts, 1.4 million triangles | opened in 17 s |
| GLB file, 5 million triangles | opened in 0.7 s, 60 samples 5.6 s later |

## Where it was tried

| | |
| --- | --- |
| Chrome 159 on macOS 27 | Every job above, with a test that looks at the pictures |
| Safari's engine on macOS 27 | The sample opens and renders, with WebGPU. Without it, it also saves a small picture |
| Firefox 162 on macOS 27, a test build | The sample opens and renders with WebGL 2, and saves a small picture |
| Edge 159 on Windows 11, a laptop with a GeForce RTX 5070 Ti | Every job above, with the same test. Two took too long when all ran one after the other, and passed alone. The first calculated picture takes 17 to 29 s |
| The same laptop on its other graphics chip, a Radeon 890M | It works, but slowly: a draft of the sample radio took 13 minutes on 29 December 2026. Windows gives the browser this chip, not the faster one. To change that: Settings, System, Display, Graphics, add your browser there and choose “High performance” |
| Windows without WebGPU | No picture after 25 minutes |
| iPhone without WebGPU, so before iOS 26 | In the iPhone 18 Pro simulator with iOS 27, which has no WebGPU: the sample and a STEP file with 26 parts open and render, you can turn them and change materials, and it saves the project and a small picture in about a minute. With many tabs of it open, one picture failed and the next was fine. Not tried on a real iPhone of that age |
| A real iPhone with WebGPU, in Chrome | The sample opens, renders and can be turned. Opening files and saving were not tried there |
| Linux, tablets and Android | Not tried yet |

## Others who are building this

At least four other open projects have the same aim, all of them young: [Kaamos](https://github.com/AtomiLabSlop/kaamos),
[FormShot](https://github.com/nodemode-dev/formshot), [Rendre](https://github.com/philrenato/rendre-mac) for the Mac and
[Pathtråcer](https://github.com/gummianden/pathtraacer). If one of them fits you better, use it.

## Run it yourself

You need [Node.js](https://nodejs.org) 22.18 or later.

```sh
npm ci
npm run dev      # the program, at http://localhost:5173
npm run build    # the finished files, in dist/
```

`dist/` is a folder of plain files. Any web server can serve it, and it asks no other address for anything.

## Test it

```sh
npm run check        # types and 164 tests, without a browser
npm run test:window  # does the jobs above with mouse and keyboard in your Chrome. It needs a graphics card
npm run test:build   # tries the finished files with their real security policy
```

## Report something

Tell us in an [issue](https://github.com/amiriteorg/materialism/issues) what you did, what you expected and what you saw. A file
that shows it helps, if you may share it. Report a security hole
[in private](https://github.com/amiriteorg/materialism/security/advisories/new).

## Licence

[MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), whichever you like. It stands on
[MuTracer](https://github.com/pissang/mutracer) (MIT) for the light, [Open CASCADE](https://dev.opencascade.org) through
[occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL 2.1) for CAD files, [three.js](https://threejs.org) (MIT) for
3D files, [Preact](https://preactjs.com) (MIT), Intel's Open Image Denoise weights (Apache 2.0) and the typeface Instrument Sans
(OFL 1.1). The colours of metals and glass come from [Physically Based](https://physicallybased.info) (CC0), and the
photographs of materials from [Poly Haven](https://polyhaven.com) and [ambientCG](https://ambientcg.com) (CC0). The colour of
cumaru is our own, on a photograph of sapele. Every build has a
`licences.txt` with all of them.

KeyShot is a trademark of its owner, who has nothing to do with this project. Nothing here comes from KeyShot's program.
