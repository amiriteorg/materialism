# Materialism

A studio for product pictures in the browser, made to be an open alternative to KeyShot. Read `README.md` first: it says what
the program does and what it can't do.

## Rules a change must not break

- **Clean room.** Never read, unpack or copy KeyShot's program, files, pictures or wording. Its public manual may tell you what
  a job is, not how a screen looks. Its name only appears in `README.md` and in `clone.toml`, the plan with the ten jobs.
- **Files stay on the computer.** The program asks no other address for anything. `vite.config.ts` writes that into every
  page as a security policy, and `npm run test:build` fails when something breaks it.
- **The project file stays readable.** `src/core/types.ts` is its format, `src/io/file.ts` reads it. An older file has to open, and a
  damaged or hostile one mustn't do harm: `src/core/clean.ts` checks every value. A value that is new gets a line and a normal value there.
- **Every step can be undone,** and nothing that a person made goes away without a question or an Undo.
- No new library without a measured need. We have six, with the typeface.
- Changes in MuTracer go through `build-patches.ts`: small, exact, with the reason. Offer them to MuTracer as well.
- **Directions are proven with pictures.** The renderer once lit everything from the wrong side while all the sums were right. A change
  to light, labels, maps or the camera needs a window test that looks at the rendered points.
- **Lengths are mm for the user, whatever a file counts in.** `position` in a pattern and the size of a surface are in the part's own
  space, which is metres in a GLB file. `unitOf` in `src/view/stage.ts` and `Spot` in `src/core/pattern.ts` carry the difference.
- **The renderer only gets something ready while it draws.** Waiting for a shader without drawing never ends: see `patterns` in
  `src/view/stage.ts`.
- **Only a change of the picture begins the picture again.** Moving the mouse, choosing a part or a new name don't.
- **Automatic light adds up pictures.** Light is additive, so `src/core/autolight.ts` takes one picture for each lamp and mixes them as sums.
  What a mood wants is written in `MOODS`. Look at the pictures of a few very different products before you change a number there.
- Photographed materials only come from sources under CC0, and `src/core/scans.ts` names each one. We changed the colours of one: `scripts/cumaru.ts`.
- `README.md` says what is measured, when and on what. Measure again before you change a number.

## Where things are

- `src/core/`: plain data and functions, without a browser: the project, materials, light, camera, film, matching of parts, the first materials (`guess.ts`).
  Lengths are mm, angles degrees, colours sRGB as `#rrggbb`, and Y points up.
- `src/io/`: reading and writing files. CAD files are read in a worker.
- `src/view/`: from the project to MuTracer's scene.
- `src/app/`: the state of the window (`store.ts`) and everything that takes time, such as trying lamps (`autolight.ts`) and making a
  whole set (`flow.ts`, planned in `src/core/flow.ts`).
- `src/ui/`: what one sees, in Preact.
- `samples/`: the radio as a CAD file, with the program that makes it (CadQuery).
- `public/`: finished files that go out as they are. `scripts/chips.ts`, `scripts/sample.ts` and
  `scripts/pictures.ts` make the ones in `chips/`, `samples/` and `about/`.
- `lab.html` and `src/lab.ts`: a page for scripts. It isn't in the build.

## Checks

- `npm run check` for types and logic, a few seconds.
- `npm run test:window -- folder [job ...]` does the jobs in the Chrome on this computer and puts pictures into the folder. Look at them.
- `npm run test:build` tries the finished files. `node tests/build.ts folder webgl` does the same without WebGPU,
  and `phone` also without what the graphics chip of an older iPhone can't do.
  All three run before every release. Without WebGPU the graphics card must get its work in small pieces, with a wait after each: minutes of work in
  one go once stopped the whole screen of a Mac and closed every program on it. So never try a version that doesn't wait.
- `node scripts/look.ts folder steps.js 1280 720` opens the program, runs your steps and takes pictures.
- `clone.toml` says how each of the ten jobs is proved, and `proof.json` when that last worked, for which version. openclone's
  tool does the jobs again: `python3 openclone.py prove` (<https://openclone.sh/clone/>). It takes about five minutes.

A change to the look needs a picture at 1440, 1024 and 390 points wide.

## Publishing

Merging to `main` publishes. Cloudflare builds `main` with `npm run build` and puts it on materialism.app and www.materialism.app,
in about a minute. So both big tests come before the merge, and a look at the live page after it: the page then loads another
`assets/index-….js`. A pull request is only built, not published. `wrangler.jsonc` has the addresses.
