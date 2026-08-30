# Rail Cubes

Discovers closed loops that can actually be built from a box of Rail Cubes track
pieces, and shows them in an interactive 3D viewer.

The toy is sold under several names — **Rail Cubes**, **Creative Rail Cubes**,
**DIY Cube Track** — but it is the same set: cube-shaped track pieces with a
rack rail on one face, which clip together in any orientation so a loop can climb,
drop and turn through three dimensions.

**▶ Try it: [rail-cubes.netlify.app](https://rail-cubes.netlify.app/)**

[![The generator screen, showing a 46-piece loop with the train on it](screenshot.jpg)](https://rail-cubes.netlify.app/)

*A 46-piece loop, 12x14x9, found in 260ms. Set the inventory on the left, pick a
size and character, and Generate until you like one.*

```bash
npm install
npm run dev      # app on http://localhost:5175
npm run verify   # geometry self-test + generate & validate 20 tracks
npm run cli      # generate one track headlessly (--seed N, --all, --adventure 0..1)
```

Note that searches are several times slower under `npm run dev` than in a built
app — the worker runs as unbundled modules there. Judge speed from
`npm run build && npm run preview`, where a generate is typically 1–2s.

## Using it

Two screens, switched from the header.

**Generate** searches for a loop and shows it.

| control | what it does |
|---|---|
| Inventory | How many of each piece you own. Defaults to what is in the box; "reset to what is in the box" puts it back. |
| Use every piece | Demand a loop that consumes the whole inventory. Off by default, since it is a much harder search. |
| Minimum pieces | Floor on the loop length when *Use every piece* is off. |
| Character | Small and simple at one end, big and twisty at the other. It drives both the target length and which pieces the search reaches for first. |
| Seed | Shown for every result. Type one back in and press **Rebuild seed** to get the same track again. |

**Library** keeps the tracks you saved, with an isometric thumbnail each. Open
one for a bigger view and a numbered **build order** — the list to follow with
the real pieces in front of you. Titles are editable. Tracks are stored in the
browser, so they stay on the machine you saved them on.

### Viewer controls

- **Drag** to rotate the model.
- **Scroll**, the **+ / −** buttons, or trackpad pinch to zoom; **⤢** re-frames the track.
- **Track pieces** toggles the plastic, leaving just the rail line.
- **Train clearance cubes** shows the space the train body sweeps — useful for
  seeing why two runs cannot be packed closer.
- **Run the train** and **Speed** drive the loco round the loop.

### Reading a result

The chips under the viewer give piece count, cube count, bounding box, turns and
height, and flag whether the loop uses a crossing. Below them is the sequence,
e.g. `D → B → C → F1a → … → F1b → A`. A crossing appears **twice**, since the
track passes through it twice: `F1a` is the first pass through crossing 1 and
`F1b` the second.

## Project layout

| file | what lives there |
|---|---|
| `src/core/pieces.ts` | The six pieces. **The one file to edit if a measurement is wrong.** |
| `src/core/math.ts` | Lattice maths and the 24 orientations |
| `src/core/tables.ts` | Precomputed placements as integer cell-key offsets |
| `src/core/search.ts` | The loop search |
| `src/core/track.ts` | Placement, collision, and the independent `validate()` |
| `src/ui/pieceGeometry.ts` | Real swept piece shapes for the viewer |
| `src/ui/trainGeometry.ts` | The loco |
| `scripts/cli.ts` | Headless generator and the geometry self-test |

## Deploying

Live at **<https://rail-cubes.netlify.app/>**.

Configured for Netlify in `netlify.toml`, so there is nothing to fill in in the
dashboard — connect the repository and it picks up the build command, the publish
directory, the Node version and the headers.

```bash
# or, without wiring up the repo:
npm run build
npx netlify deploy --prod --dir=dist
```

It is a fully static site. The search runs in a Web Worker in the browser, so
there is no backend, nothing to scale, and it works on the free tier. Two things
follow from that:

- **Saved tracks live in the browser's local storage**, not on a server. They do
  not sync between devices, and clearing site data loses them. Export/import
  would need adding if that matters.
- **`npm run build` type-checks first**, so a type error fails the deploy rather
  than shipping.

The bundle is split so that shipping a change to the app does not invalidate
three.js for anyone who has already visited:

| chunk | gzipped |
|---|---|
| app | 9 kB |
| react | 45 kB |
| three | 124 kB |
| search worker | 11 kB raw |

## The model

**World frame.** Right-handed, **+Z is up**. Cells are unit cubes centred on
integer coordinates.

**Train state.** Between pieces the train is a *cursor*: a cell, a heading, and
an "up" (the rail surface normal). Heading and up together are one of the 24
lattice orientations. Because the connectors are keyed and gendered, attaching a
given piece to a given cursor has exactly **one** solution — so the search never
branches on how to orient a piece, only on which piece comes next. Branching
factor is at most 6.

**Closure.** A loop is valid when the cursor returns to the exact starting cell
*and* heading *and* up. All three, or the ends do not physically join.

## The pieces

Each piece is authored in one local frame: its own **first plastic cube** at
`(0,0,0)`, train entering along **+X** with up **+Z**. `next` is where the
following piece's first cube goes. See `src/core/pieces.ts`.

| | plastic cubes | train sweep | next cube | then heading | rail on |
|---|---|---|---|---|---|
| **D** straight | (0,0,0) | (0,0,1) | (1,0,0) | +X | +Z |
| **A** left | (0,0,0) (1,0,0) (1,1,0) | above each | (1,2,0) | +Y | +Z |
| **B** right | (0,0,0) (1,0,0) (1,-1,0) | above each | (1,-2,0) | -Y | +Z |
| **C** climb | (0,0,0) (1,0,0) (1,0,1) | (0,0,1) | (1,0,2) | +Z | -X |
| **E** drop | (0,0,0) | (0,0,1) (1,0,1) (1,0,0) | (0,0,-1) | -Z | +X |
| **F** crossing | (0,0,0) | (0,0,1) | (1,0,0), lane 2 (0,1,0) | +X / +Y | +Z |

Arc radii: A and B are **1.5**, centred on the outer corner of the empty cell of
their 2×2. C and E are both **1** — C has its plastic *outside* the curve and the
train rides the inner corner, E has its plastic *inside* and the train swings
round the outside. That is the only real difference between them.

Two consequences worth remembering:

- A and B leave their fourth corner **genuinely free** — another piece can run
  through it. C's empty corner is **not free**: that is where the train rides.
- Four C's close into a vertical circle on their own; four A's close into a flat
  one. Both are checked by `npm run verify`.

### Collision rules

| | |
|---|---|
| plastic ∩ plastic | forbidden |
| plastic ∩ sweep | forbidden |
| sweep ∩ sweep | **allowed** — one train, same air used at different times |

## The search

Randomised backtracking, restarted many times, each attempt committed to an
exact loop length. Committing to a length turns three admissible bounds into
hard tests at every node:

1. **Distance** — the L1 distance back to the start must be within the reach the
   remaining steps can still deliver.
2. **Rotation** — the remaining turn pieces must be able to compose back to the
   identity orientation, or the loop can never join up. Precomputed by BFS over
   the 24-element rotation group.
3. **Parity** — when the turn budget is fixed, a leftover of the wrong parity can
   never reach the identity (see below).

Two regimes need two strategies, and neither works in the other's place:

- **Short loops** pick freely from the whole box. There is plenty of choice and
  the length bound alone keeps the search tight.
- **Long loops** draw a *sub-inventory of exactly the target size* and solve
  "use all of these". A fixed multiset depletes as the search descends, which
  keeps the bounds biting the whole way down; picking freely from 66 pieces for
  a 45-piece loop is effectively unsearchable. The sub-inventory is drawn by
  shape — turn fraction, yaw/pitch split, left/right balance — because a
  piece-by-piece random draw produces lopsided multisets that never close.

A first cheap pass always runs at the shortest lengths, so Generate returns
*something* even when the ambitious pass comes up empty.

Placement itself is table-driven (`src/core/tables.ts`): every piece in every
orientation is precomputed as integer cell-key offsets, so the inner loop is
adds and set lookups with no allocation.

Results are validated independently by `validate()` in `src/core/track.ts`,
which replays a finished track with plain vector maths and re-checks every
attachment, every collision, and the closure.

## Piece shapes in the viewer

The viewer draws the real shapes, not boxes. They all come from one rule, in
`src/ui/pieceGeometry.ts`: **the plastic is a 1x1 cross-section hanging one cube
below the rail surface** — on the opposite side from the train. Sweep that
cross-section along each piece's rail centreline and every part falls out:

| piece | rail | swept result |
|---|---|---|
| D | straight | a cube with a groove |
| A / B | radius 1.5, flat | a crescent spanning radius 1.0 to 2.0 |
| C | radius 1, up points inward | plastic outward, radius 1 to 2 — the wedge |
| E | radius 1, up points outward | plastic inward, radius 0 to 1 — the quarter-round |

The crescent is self-confirming: at radius 1.0–2.0 its two ends land exactly on
the midpoints of its 2×2 box's edges, which is precisely where the measured ports
are. If a real part is slimmer than one cube, change its entry in `THICKNESS` and
nothing else.

**The shapes are for looking at, not for collision.** The search still works in
whole cubes, which is wrong in both directions: an A crescent does not really
fill all three of its cubes (over-claiming, costs tracks), and it does clip a
sliver of its supposedly-empty corner (under-claiming, could let two parts foul).
Measured over 12 generated tracks, that corner is occupied by another piece in
2 cases out of 127 — 1.6%. Exact collision would mean rasterising each piece and
the train's swept volume into a 4×4×4 sub-grid per cube and running the search on
bitsets: roughly 5–10x slower for that 1.6%. Not worth it yet.

## Train motion

The train is driven by **arc length**, not by rail-sample index. `railPath`
samples every piece the same number of times, but the pieces are not the same
length:

| piece | rail arc length |
|---|---|
| D straight, F crossing | 1.00 |
| C climb, E drop | 1.57 |
| A / B curve | 2.36 |

Stepping sample-by-sample therefore gives each piece the same time budget, so the
train sprints through the big curves at 2.36x the speed of a straight. The viewer
builds a cumulative-length table over the loop and advances a *distance* each
frame, interpolating within whichever segment that distance lands in. The motion
is smooth rather than snapping between samples, and the speed slider means the
same thing (cubes per second) whatever size the track is.

There is a second, subtler correction on top of that: those distances are
measured along the path the train's **body** travels, not the rail. The body sits
0.35 cubes above the rail, so on a pitch curve it sweeps a different radius:

| piece | rail arc | body arc | apparent speed if paced off the rail |
|---|---|---|---|
| D straight | 1.00 | 1.00 | 1.00x |
| A / B curve | 2.36 | 2.36 | 1.00x |
| C climb (body inside the arc) | 1.57 | 1.02 | 0.65x |
| E drop (body outside the arc) | 1.57 | 2.12 | **1.35x** |

Yaw curves are unaffected because their rotation axis is vertical, so the body
stays at the rail's own radius. Pacing off the body path instead levels all five
to the same measured speed.

## The train

`src/ui/trainGeometry.ts` builds the loco as one parametric loft: a rounded
cross-section swept tail to nose, shrinking to a point at each end — towards a
nose point set *below* mid height, so the front droops like the real cab. Shaping
roof and underside independently is the obvious approach and it is wrong: it
folds the surface back on itself around the nose.

The livery — wraparound windscreen, three side windows a side, red over blue
flank stripes — is **painted into the body with per-face colours**, not floated
over it as offset decals. Offset decals fight the bodywork and vanish wherever
the surface normal misbehaves (the superellipse flips its tangent below the
waistline, which quietly buried the blue stripe inside the body). Painting the
same grid the body is built from cannot fail that way, and every boundary lands
exactly on a grid line, so the edges come out clean.

One quirk worth remembering if you retune the stripes: **t is not linear in
height**. The section barely drops near the waistline, so the lower band needs
roughly twice the angular span of the upper one to look the same width.

## Correcting the geometry

If a piece turns out to be measured wrong, change its row in
`src/core/pieces.ts` and nothing else — the tables, the search, the renderer and
the validator all derive from it. `npm run verify` will tell you immediately if
the circles stop closing.

## Known results for the box

The box is 9 A, 8 B, 10 C, 34 D, 3 E, 2 F — 66 pieces.

**All 66 pieces close into a single loop, both crossings included** — found in
about 1.5s, 10 seeds out of 10. Sizes come out around `11x9x13`.

### The parity rule

A quarter-turn is an odd element of the cube's rotation group, so **a closed loop
always uses an even number of turn pieces**. Any inventory with an odd count of
A+B+C+E can never close, and the app says so instantly instead of searching. The
same fact is a prune inside the search: whenever the turn budget is fixed, a
remaining count of the wrong parity is cut immediately, which halves the tree at
every node.

### Why crossings needed special handling

A crossing is the only piece the track passes through twice, so the loop has to
come back through that one cube in exactly the right cell, heading and roll. The
first version of the search *placed* an F and then carried on walking, picking up
its second lane only if it happened to wander back onto it. One crossing was
occasionally found by luck; two were never found at all, at any budget.

Three changes fixed it, in order of how much they mattered:

1. **Deadlines.** When a crossing goes down, the search commits to returning for
   its second lane within a set number of steps, and that commitment is a hard
   prune. This is what actually cracked it — without a deadline the walk has no
   reason ever to go back.
2. **A route bound.** The remaining-distance test now covers the whole remaining
   route — visit every unused crossing lane *and* get home — instead of just the
   distance back to the start.
3. **Steering.** When slack runs low or a deadline is near, candidates are
   ordered by how much closer they leave the train to the rest of the route,
   rather than shuffled. Random ordering will not thread a train back onto a
   specific lane; that needs aiming.
