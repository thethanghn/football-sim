# Off-ball movement — the action table & the judgement dice

How a team-mate **without the ball** decides where to move when his side has
possession. The goal: each player's options vary by his **role** and the team's
**tactics**, he picks one, and the pick is a *weighted dice roll* gated by his
own quality (`decisions` reads it, `positioning` times it).

This formalises and extends what `continuous-engine.js` already does in
`_offBallIntent()` (the formation anchor + value nudge) and `_roleMoveFor()`
(the situational runs). Base weights quoted below are the ones already in
`_roleMoveFor`; rows marked **(new)** are proposed additions.

---

## 1. The factor model:  `x = A × B × C × D`

The action table is **four-dimensional**. A player's live menu is a single cell
lookup; the number of *eligible* options in that cell is what he rolls on.

| Factor | Axis | Values | What it does |
|---|---|---|---|
| **A** | **Situation** (phase × ball location) | `BUILD · PROGRESS · CREATE · WIDE-HIGH · TRANS-ATK` (in poss.) ; `PRESS · BLOCK · TRANS-DEF` (out) | **Selects the menu.** Which scene we're in. |
| **B** | **Role** | `GK · CB · FB/WB · CDM · CM · CAM · WIDE · ST/CF` | **Filters the menu** to this position's actions. |
| **C** | **Tactics + instructions** | mentality, width, tempo/passing, pressing, counter; per-player `forwardRuns / mentality / freeRole / getForward / stayBack` | **Re-weights** options and toggles a few on/off. A *multiplier*, not new geometry. |
| **D** | **Spatial trigger** | ball-side==my-side, `ballWide`, `ballAdv` vs `myAdv`, winger in/out, box-load count, space-ahead (`nearestOppDist`), offside-line proximity | **Gates eligibility** and sets each option's *fit*. |

So the realised option count for a player **right now** is:

```
N(player) = Σ  [ D-eligible(action) ]        over actions in  cell(A, B)
```

and every eligible action carries a weight:

```
w(action) = baseW(B, action)              // the role's appetite for it
          × tacticMult(C)                 // mentality / width / tempo / instructions
          × spatialFit(D)                 // how well the live geometry invites it
```

### The judgement dice (selection)

Given the eligible, weighted menu, the player rolls:

1. **`decisions`** → which option. The sharp reader takes the top-weighted run;
   a poor one picks a lesser one some of the time —
   `P(wrong) = (100 − decisions) / 220` (already in `_roleMoveFor:1463`).
   *Upgrade:* roll a **softmax over `w`** instead of "top vs random lesser", with
   temperature `τ = (100 − decisions)/40` — low `decisions` ⇒ flatter dice.
2. **`positioning`** → *when*. Start delay `late ∝ (100 − positioning)` (line 1466).
3. **`anticipation` / `vision`** → reading the trigger early (e.g. seeing the
   cross coming for a WIDE-HIGH run before the ball is wide).
4. **pace / stamina** → the legs. `condition < 35` ⇒ no run at all (line 1394);
   runs fire on *impulse* not a metronome (`0.12 + forwardRuns·0.3`, line 1396).
5. **`_strayOffset`** → residual noise on the final spot — the always-on micro-die.

> "His judgement's dice" = a weighted random over the role×situation menu,
> **biased by `decisions`**, **timed by `positioning`**, **legged by pace/stamina**.

---

## 2. Situations (A) — the phase trigger

Team-relative advancement `adv(x)`: 0 = own goal line, 100 = opponent's.
`ballAdv = adv(ball.x)`, `ballWide = |ball.y − 50|`.

| Situation | Trigger | Feel |
|---|---|---|
| **BUILD** | in poss. & `ballAdv < 35` | play out from the back; give angles |
| **PROGRESS** | in poss. & `35 ≤ ballAdv < 62` | carry through midfield; break lines |
| **CREATE** | in poss. & `ballAdv ≥ 62` & not wide-high | unlock a set defence centrally |
| **WIDE-HIGH** | in poss. & `ballWide > 16` & `ballAdv > 56` | a cross is loading — attack the box |
| **TRANS-ATK** *(new)* | won ball < ~0.5 s ago & space ahead | break NOW before they set |
| **PRESS** | out of poss. & pressing trigger | hunt the carrier / passing lanes |
| **BLOCK** | out of poss., settled | hold compact shape, narrow |
| **TRANS-DEF** *(new)* | lost ball < ~0.5 s ago | screen / recover goal-side |

---

## 3. The master table — position (B) × situation (A) → actions

Each cell lists `action {D-trigger}  baseW`. `±lean` = `forwardRuns` instruction
adds to weight. **Always-on** baseline (every role, every in-poss. cell): `hold`
(stay on the formation-anchor spot) and `supportAngle` (a few units off the
anchor toward the best open zone cell — the *value nudge*, `_offBallIntent:1340`).

### GK
| A | Actions |
|---|---|
| BUILD | `dropDeepWide {split as outlet}` 0.5 · `hold` |
| else | `hold` (sweeper line tracks ball depth) |

### CB
| A | Actions |
|---|---|
| BUILD | `splitWide {short tactic}` 0.6·*(new)* · `stepInCarry {space ahead}` 0.4·*(new)* · `hold` |
| PROGRESS / CREATE | `hold` (cover behind the line) · `pushLineUp {high mentality}` *(new)* |
| WIDE-HIGH | `stayHome` (one CB always holds) |
| PRESS / BLOCK | anchor compaction (`_offBallIntent`), `mark {man instr.}` |
| TRANS-DEF | `dropGoalside` |

### FB / WB
| A | Actions |
|---|---|
| BUILD | `showWideLow {short}` 0.5·*(new)* · `hold` |
| PROGRESS | `overlap {ballSide==mine, winger inside, space}` 0.9 · `underlap {winger holds width}` 0.7 |
| CREATE | `overlap` 0.9 · `underlap` 0.7 · `holdWidth {weak side}` 0.6 |
| WIDE-HIGH | `pullbackSpot {far FB joins}` 0.6·*(new)* · `holdWidth {weak side}` 0.6 |
| TRANS-ATK *(new)* | `breakWide` 0.8·+lean |
| PRESS | `jumpPress {ball in my channel}` *(new)* |
| BLOCK | `tuckIn {ball far side & wide}` 0.9 · anchor |
| TRANS-DEF | `recoverWide` |

### CDM
| A | Actions |
|---|---|
| BUILD | `dropBetweenCBs {short}` 0.7·*(new)* · `supportAngle` |
| PROGRESS / CREATE | `screenAhead {sit in front of line}` 0.6·*(new)* · `lateBox {box underloaded & high}` 0.4·*(new)* |
| WIDE-HIGH | `holdEdge` (rest-defence at the D) 0.7 |
| out of poss. | `screen {always}` 0.8 |

### CM
| A | Actions |
|---|---|
| BUILD | `dropToReceive` 0.6·*(new)* · `supportAngle` |
| PROGRESS | `breakLine {space between lines}` 0.6·*(new)* · `supportAngle` |
| CREATE | `thirdMan {ballAdv>64 & box underloaded}` 0.65 |
| WIDE-HIGH | `pullbackSpot {edge of box}` 0.7 |
| TRANS-ATK *(new)* | `surgeCentral` 0.7·+lean |
| out of poss. | `pressCM {trigger}` / anchor |

### CAM
| A | Actions |
|---|---|
| PROGRESS | `findPocket {between lines}` 0.65·*(new)* |
| CREATE | `thirdMan` 0.65 · `slipBehind {through-ball runner}` 0.6·*(new)* |
| WIDE-HIGH | `pullbackSpot` 0.7 |
| TRANS-ATK *(new)* | `runBeyond` 0.75·+lean |

### WIDE (LM/RM/LW/RW)
| A | Actions |
|---|---|
| BUILD | `stayHighWide {outlet}` 0.5·*(new)* |
| PROGRESS | `holdWidth {weak side}` 0.6 · `comeShort {ball side}` 0.5·*(new)* |
| CREATE | `cutInside {ball side, ahead, creativity>55}` 0.55+ · `holdWidth` 0.6 · `runInBehind {space outside FB}` 0.6·*(new)* |
| WIDE-HIGH | `backPost {weak-side, back stick}` 0.78 · `beatMan {ball side, take on FB}` *(new)* |
| TRANS-ATK *(new)* | `sprintChannel` 0.8·+lean |
| out of poss. | `trackBack {ball far & deep}` / anchor |

### ST / CF
| A | Actions |
|---|---|
| BUILD | `dropToFeet {ball low & I'm 18+ ahead}` 0.5−lean (`suppressPin`) |
| PROGRESS | `dropToFeet` 0.5−lean · `pinLastMan {hold the line}` 0.5·*(new)* |
| CREATE | `channel {ball wide-mid}` 0.6 · `pinLastMan` 0.5 · `peelOffShoulder {blind side of CB}` 0.6·*(new)* |
| WIDE-HIGH | `attackBox near/far post {flank match}` 0.9 |
| TRANS-ATK *(new)* | `stretchInBehind` 0.9·+lean |
| out of poss. | `pressFromFront {pressing≥std}` *(new)* / `holdUpOutlet` |

---

## 4. Tactics (C) — the weight multipliers

Applied to every eligible option's `w`. `>1` encourages, `<1` discourages.

| Lever | Forward/penetrative runs | Safe/support angles |
|---|---|---|
| **mentality** ultra-def → gung-ho | `0.5 · 0.7 · 1.0 · 1.3 · 1.6` | inverse |
| **width** narrow / wide | overlap·holdWidth·backPost ↑ when wide; underlap·cutInside·thirdMan ↑ when narrow | — |
| **tempo / passing** direct / short | `channel·attackBox·runInBehind` ↑ (direct) | `dropToFeet·comeShort·supportAngle` ↑ (short) |
| **counterAttack** yes | all **TRANS-ATK** rows ↑ (and the window is longer) | — |
| **pressing** always / own-half | PRESS-row range ↑ / ↓ | — |

**Per-player instructions** (`_ins`, already read as `PLAYER_MENT` + `FWD_RUNS`):

| Instruction | Effect on the menu |
|---|---|
| `forwardRuns: often / rarely` | `+0.3 / −` on every forward run's `w`; also raises run-trigger rate |
| `mentality: attacking / defensive` | shifts the personal forward/safe balance (`PLAYER_MENT`) |
| `getForward` (FB) | unlocks `overlap/breakWide` even when winger holds width |
| `stayBack` (FB) | drops `overlap`, keeps `tuckIn/showWideLow` |
| `freeRole` | **widens the menu** — eligible for an adjacent role's actions too, and bigger `_strayOffset` |

---

## 5. Worked example — the option count

**A FB, ball on his flank, attacking third (CREATE), `attacking` mentality, `wide`
width, winger has cut inside, space outside is open:**

- `cell(CREATE, FB)` menu = `{ overlap, underlap, holdWidth, hold, supportAngle }`
- **D gating:** winger inside ⇒ `overlap` eligible, `underlap` *off*; weak-side test
  fails (ball is my side) ⇒ `holdWidth` *off*. Eligible = `{ overlap, hold, supportAngle }`
  → **N = 3**.
- **C weights:** `overlap` 0.9 × (wide 1.25) × (attacking 1.3) × (forwardRuns often +0.3)
  ≈ **1.76**; `supportAngle` ≈ 0.5; `hold` ≈ 0.3.
- **Dice:** softmax(τ from `decisions`) over `{1.76, 0.5, 0.3}`. A 75-`decisions`
  full-back overlaps ~80 % of the time; a 45-`decisions` one bombs on only ~55 %
  (sometimes holds when the overlap was on). `positioning` sets how late he goes.

The same FB in **BLOCK** out of possession: `cell(BLOCK, FB) = { tuckIn, anchor }`,
D-gated to `tuckIn` when the ball is far-side and wide → he tucks into a back three.

---

## 6. Build order (if implemented)

1. **Name the situations (A)** — add `_situation(team)` returning one of the 8
   tags from `ballAdv / ballWide / possession / wonAt`. Replaces the scattered
   `inPoss` + `wideHigh` checks.
2. **Promote `_roleMoveFor` to a table** — `MOVE_TABLE[role][situation] = [actions]`,
   each `{ name, trigger(D), baseW, lean }`. The current 12 runs become table rows;
   add the **(new)** rows above.
3. **Softmax dice** — replace top-vs-lesser pick (line 1463) with a
   `decisions`-tempered softmax over the eligible weights.
4. **Tactics multipliers (C)** — one `tacticMult(action, tac, ins)` helper feeding
   every weight, so mentality/width/tempo are data, not branches.
5. Keep `positioning` timing, stamina gate, cooldown, and `_strayOffset` as-is.

All headless (`continuous-engine.js`), consistent with Saves 39–42.
