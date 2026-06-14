# Pitch subzones (14 × 9) — "what a player does where"

Replaces position **magic numbers** scattered through the decision code (`dGoal < 35`,
`|y-50| > 16 && distLine < 32`, `ballAdv > 64`, the box-spot arrays…) with ONE
team-relative grid and a table of per-cell **action tendencies**. The pitch is
carved into 14 columns (own goal-line = col 0 → opponent's = col 13) × 9 rows
(touchline 0 … spine 4 … touchline 8). Lives in `continuous-engine.js`:
`ZONE_TABLE`, `_zoneCell()`, `_subzone(x, y, team)`.

## How it's used
Each cell holds a **multiplier on the live EV** (centred on 1) for each on-ball
action. In `_carrierIntent`, after the candidates are scored by the physics/EV
model, every option is nudged by its cell's tendency:

```js
const zt = this._subzone(p.x, p.y, team);          // the carrier's cell
for (const c of cands) if (c.ev > 0) c.ev *= zt[c.event];   // shot/pass/through/cross/carry/clear
```

It's a **gentle prior (~±25–50%), not a hard gate** — the live read (open men,
lanes, pressure, xG) still decides; the zone just colours it the way a real
player's instinct does: shoot from the D, cross from the flank, keep it in your
own half, only hack it clear when deep. The table is computed once from three
interpretable axes (advancement × width × half-space), so the position logic is a
handful of curves in one place, not constants everywhere.

## The table (rendered from the actual curves)
`. ≈ 0.4   = ≈ 1.0   @ ≈ 1.5` — multiplier on the live EV.
Columns: own goal ◄ 0…13 ► opponent goal. Rows: touchline…spine…touchline.

```
SHOOT — only near the opponent goal, best down the spine
  + + + + + + + + + + + + + +
  + + + + + + + + + + + * * *
  + + + + + + + + + + * * # #
  + + + + + + + + + + * # % %
  + + + + + + + + + + * # @ @     ← central penalty area
  + + + + + + + + + + * # % %
  + + + + + + + + + + * * # #
  + + + + + + + + + + + * * *
  + + + + + + + + + + + + + +

CROSS — wide AND high
  + + + + + + + * # @ @ @ @ @     ← wide channel, advanced
  + + + + + + + + * # % @ @ @
  + + + + + + + + + + + + + +
  + + + + + + + + + + + + + +     (spine: ~1.0, no cross bias)
  + + + + + + + + + + + + + +
  + + + + + + + + + + + + + +
  + + + + + + + + + + + + + +
  + + + + + + + + * # % @ @ @
  + + + + + + + * # @ @ @ @ @

THROUGH — slipped in from advanced central / the half-spaces
  + + + + + + + + * * # # # #
  + + + + + + + * # # % % % %
  + + + + + + + * # % @ @ @ @     ← half-space
  + + + + + + + * * # # % % %
  + + + + + + + + * * # # # #     (spine)
  + + + + + + + * * # # % % %
  + + + + + + + * # % @ @ @ @     ← half-space
  + + + + + + + * # # % % % %
  + + + + + + + + * * # # # #

CARRY — drive at them mid-to-final third, rarely off your own line
  - - - = = + + * * # # # # #
  (uniform across width; ramps with advancement)

PASS — circulate most in your own half / midfield, less as you climb
  * * * * + + + + + + + + = =
  (uniform across width; highest at the back)

CLEAR — a safety hack ONLY deep in your own third
  % % % + +                       (zero from the middle third up)
```

## Why this is better
- **One source of truth** for position-driven action priors; tuning a behaviour
  means editing a curve, not hunting constants across the file.
- **Inspectable** — the table can be printed/heat-mapped (above) to see exactly
  what the engine thinks is typical anywhere on the pitch.
- **Composable** — biases ride on top of the EV, so they shape tendencies without
  overriding the live situation.

## Migration done — position GATES now speak zones
A sweep of `continuous-engine.js` replaced the scattered position thresholds with
grid lookups (`_cell(x, y, team) → {col, row, wide}`) and named bands
(`Z_OWN_END = 4`, `Z_MID_END = 8`, `WIDE_OFFSPINE = 2`, `WIDE_CHANNEL = 3`):

| Was (magic number) | Now (zone check) | Where |
|---|---|---|
| `ballWide>12 && ballAdv>38` | `bc.wide ≥ WIDE_OFFSPINE && bc.col > Z_OWN_END` | FB overlap/underlap |
| `ballAdv>45` | `bc.col ≥ 6` | winger holdWidth |
| `ballAdv>64` | `bc.col > Z_MID_END` (final third) | CM/CAM late run |
| `adv(tp)>78 && |y-50|<20` | `tc.col ≥ 11 && tc.wide ≤ 1` | box-load count |
| `ballAdv<45` / `45–70 & wide>16` | `bc.col<6` / `6–9 & wide≥2` | striker drop / channel |
| `ballWide>16 && ballAdv>56` | `bc.wide ≥ WIDE_OFFSPINE && bc.col ≥ 8` | wideHigh (cross brewing) |
| `ballWide>16` | `bc.wide ≥ WIDE_OFFSPINE` | FB tuck-in |
| `|y-50|>16 && distLine<32` | `cz.wide ≥ WIDE_OFFSPINE && cz.col ≥ 9` | carrier CROSS trigger |
| `|y-50|<22 && |goalX-x|<25` | `rc.col ≥ 10 && rc.wide ≤ 2` | cross-runner count |
| `ownAdv>28 && dGoal<62` | `pc.col ≥ 5` | one-two trigger |
| `|spot.y-50|<18` | `cell.wide ≤ 1` | free-kick shot-vs-cross |
| `chase.x<18 && |y-50|<26` | `sc.col ≤ 2 && sc.wide ≤ 2` | GK sweep (own box) |

Smoke stayed in band throughout (turnovers ~80–91, shots ~11–17, crosses ~3–5,
shape spread unchanged, no deadlock) — behaviour-preserving, the numbers just read
in zone vocabulary now.

### Left as-is on purpose (not zone-region gates)
- **Radial distance to goal** — `distGoal < shootRange`, round-the-keeper
  `distGoal < 26`, header `distGoal > 17`. These are *radius* (x **and** y), which a
  column (x-only) can't represent; a man on the byline is far from goal but high-col.
- **Relational** comparisons — `ballAdv > myAdv − 6`, `myAdv > ballAdv + 4` (where the
  ball is *relative to me*), not an absolute region.
- Physics radii / boundary clamps (control range, pass speeds, `clamp(…,4,96)`).

### Next (optional)
A per-cell **off-ball run table** (role × cell → run tendencies) would turn
`_roleMoveFor`'s remaining if-ladder into data — the off-ball analogue of the
on-ball action table (see `offball-movement-design.md`). All headless-engine-only.
