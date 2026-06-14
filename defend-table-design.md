# Defending — the action ladder & the positional substrate

How a player **without the ball, defending** decides what to do. The on-ball
carrier has a per-subzone EV table (`ZONE_TABLE`, `pitch-subzones-design.md`) and
the off-ball attacker has a role×situation run table (`MOVE_TABLE`,
`offball-movement-design.md`). Defending is the third leg: a small **action ladder**
(`DEFEND_TABLE`) for the man engaging the ball, sitting on top of a **positional
substrate** (shape, marking, trap) that isn't a discrete "action" but a geometry.

This documents what's built (Saves 48–58) and what's left to table.

---

## 1. Who engages — the dispatch (in `_deliberate`)

Each beat, the defending side's men are sorted by distance to the **chase point**
(where the ball will *stop*, not where it is) and the nearest `closingDown` of them
become **pressers** (`always 3 · standard 2 · stand-off 1`). Everyone else marks or
holds shape. So "what a defender does" is first **which bucket** he's in:

| Bucket | Trigger | Drives |
|---|---|---|
| **GK** | slot 0 | line / split-angle / sweep / 1v1 come-out |
| **press (engage)** | among the nearest `closingDown` to the ball | **`DEFEND_TABLE`** (below) |
| **chase loose** | a presser, but the ball is loose / in flight | race the anticipation-blended drop (`readPoint`) |
| **mark** | `_assignMarks` gave him a man | goal-side & ball-side standoff (substrate §3) |
| **hold** | none of the above | formation anchor, compacted (substrate §3) |

---

## 2. `DEFEND_TABLE` — the ball-pressure ladder

An **ordered** list; the first row whose `when(ctx)` is true wins. Defending the
ball is a *right-response* decision, not a creative dice, so it's a ladder, not a
softmax. `ctx`: `dp` (defender), `cp` (carrier), `gx/gy` (our goal), `distGoal`
(carrier→our goal, **radial** — a man on the byline is far from goal, not
dangerous), `dist` (defender→carrier), `nearest` (engager vs cover man).

| # | Action | `when` (D-gate) | `at` (where he goes) |
|---|---|---|---|
| 1 | **cover** | not the nearest presser | drop goal-side **7u** off, shaded to the centre — the safety / screen behind the engager |
| 2 | **blockShot** | `distGoal < shootRange+3` (≈29u — a dangerous subzone) | close **right** down, **1.2u** on his line to goal, into tackling range — block the shot |
| 3 | **challenge** | `_canWinChallenge` (§2a) | step **onto the ball** |
| 4 | **contain** | otherwise | **jockey 2.6u** off, goal-side — show him wide/back, don't dive in |

The `at` spot is always **goal-side** of the carrier (on his line to our goal) at
`gap` units — the jockey geometry. mode is `press` (close at pace). The actual
tackle then happens on contact in `_resolve` (commit vs jockey, foul, win/lose).

### 2a. `_canWinChallenge` — "is it on?" (attributes + zone)

A threshold (no per-tick dice, so he doesn't flicker), `p > 0.62`:

```
p  = (3.6 − dist)/3.6 × 0.35           // closer = likelier
   + (tackling+strength − dribbling−strength)/130   // the duel EDGE
   + 0.45  if carrier has his BACK TO GOAL          // an easy nick
   + 0.35  if the ball is UNSETTLED (just received)
   + 0.30  if the carrier is PINNED to the touchline
   + 0.40  if the carrier is in our box (col ≥ 12)  // can't usher a shot
```

So a strong tackler against an unsettled man with his back to goal commits; a
weak one against a set, facing-up dribbler in midfield contains.

---

## 3. The positional substrate (geometry, not table rows)

These aren't discrete actions — they're where a non-engaging defender *stands*.
They feed the table (a marker who's nearest the ball becomes the engager) and are
gated by the same subzones.

- **Anchor + compaction** (`_offBallIntent`): the block translates toward the
  ball and, out of possession, **narrows and drops** (mids/attackers track more
  than the back line) so there's no gap to shoot through.
- **Marking** (`_assignMarks` → `_offBallIntent`): worst threat first (danger ×
  role-fit; wide men→FB, central→CB/DM). The marker stands **goal-side AND
  ball-side** (toward a blend of our goal and the ball), a **few steps off** —
  looser when the ball's far, tighter as the man climbs into our third — and
  steps across to **intercept only when the pass is actually coming** (ball loose
  / dropping near his man). He keeps the man *in front*, never caught behind.
- **Offside-trap step-up** (`_updateOffsideTrap`): a high-line side (`offsideTrap`
  / `defensiveLine:high` / attacking mentality) steps the back line up in unison
  to spring a runner; each man breaks on his **anticipation**, a slow one lags and
  plays him on. Also raises the line when the opponent keeper distributes.
- **Recovery sprint**: a ball in behind → sprint goal-side of the drop.
- **Aerial gather + duel** (`_aerialDropDuel`): contest a dropping long ball.

### Role-defend off-ball moves (in `MOVE_TABLE.out`)
- **FB → tuckIn** (ball far flank → back three) · **CDM → screen** (sit in front
  of the line). These already live in the off-ball table.

---

## 4. The full option set, by situation

| Situation (out of poss.) | Trigger | Options a defender has |
|---|---|---|
| **CONTAIN** | I'm the engager, carrier in midfield | `challenge` if it's on, else `contain` (jockey) |
| **BLOCK SHOT** | I'm the engager, carrier in shooting range | `blockShot` (close down) |
| **COVER** | I'm a 2nd presser | `cover` (drop behind) |
| **CHASE** | presser, ball loose/flighted | race the drop (`readPoint`) |
| **MARK** | assigned a man | goal-side & ball-side standoff; `intercept` when the pass comes |
| **TRAP** | high line, runner pinning | `stepUpTrap` (back line up in unison) |
| **RECOVER** | ball in behind | sprint goal-side |
| **HOLD** | settled block | anchor, compacted; FB `tuckIn`, CDM `screen` |

---

## 5. Next (optional) — more rows

The ladder + substrate cover the core. Rows still imperative (could move into a
per-role/situation `DEFEND_TABLE` section): `jumpPress` (FB steps out when the ball
enters his channel), `pressFromFront` (ST presses the keeper/CBs), `trackBack`
(winger recovers when the ball's far & deep), `dropGoalside` (CB on a transition),
`doubleUp` (cover converts to a second challenge when the engager is beaten).
Each would be `{ name, when(ctx), at(ctx) }`, gated by subzone + ball-state —
the defensive completion of the three-table model. All headless-engine-only.
