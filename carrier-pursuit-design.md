# Carrier-pursuit system — design

End-to-end model for what happens between event ticks while a player has the ball: tempo budget → next-event roll → target position → geometric pursuit → interception roll → challenge outcome. Replaces the dormant `_carrierActV4` with a deterministic, pre-committed sequence.

---

## 1. Flow

```
ball reception
  ├─ compute team tempo   → timeOnBall (ms budget)
  ├─ build event pool     → roll next event
  ├─ event              → carrier target position
  ├─ find pursuers      → opponents whose sphere overlaps carrier's
  ├─ for each pursuer   → project onto carrier path, time-to-line
  ├─ pre-roll interception (event-class-dependent)
  │     ├─ no intercept → animate carrier → fire event at t = timeOnBall
  │     └─ intercept    → schedule challenge at t = t_pursuer
  └─ done — single decision per reception
```

One reception = one scheduled outcome. No drift-tick polling, no reactive interrupts mid-window.

---

## 2. Influence sphere

Per-player radius, in pitch units (0..100 grid). Driven by quality:

```
pressureRating(p) = avg(pace, anticipation, workRate, positioning)
sphereRadius(p)   = clamp(BASE_R + (pressureRating - 60) * SCALE_R, MIN_R, MAX_R)
```

Constants:

| Constant | Value | Notes |
|---|---|---|
| `BASE_R`  | 6.0  | average-player sphere |
| `SCALE_R` | 0.10 | each rating point ±0.1 unit |
| `MIN_R`   | 3.0  | floor (legs of cement) |
| `MAX_R`   | 12.0 | ceiling (Kanté ceiling) |

**Tactical multipliers** (applied last):

| Tactic | Multiplier |
|---|---|
| Press = `high` | × 1.20 |
| Press = `normal` | × 1.00 |
| Press = `low` (deep block) | × 0.85 |

A Kanté on `high` press → sphere ~10.6. A Hummels on `low` → sphere ~5.5. Pressing sides have overlapping spheres almost everywhere; deep blocks barely overlap.

**Single sphere per player.** Same radius is used both for "this player can press a carrier" (their sphere overlapping the carrier's position) and for "the carrier feels their presence" (carrier's sphere overlapping the opponent's position). Two checks, one definition.

---

## 3. Tempo and time-on-ball

```
teamTempoMs   = BASE_TEMPO * tempoMul[team.tactics.tempo] * (1 + (avgPassing - 60) * 0.005)
timeOnBall(p) = clamp(teamTempoMs * (1 + (60 - p.composure) * 0.008), MIN_T, MAX_T)
```

Constants:

| Constant | Value |
|---|---|
| `BASE_TEMPO` | 1200 ms |
| `tempoMul.high` | 0.60 |
| `tempoMul.normal` | 1.00 |
| `tempoMul.low` | 1.40 |
| `MIN_T` | 400 ms |
| `MAX_T` | 2800 ms |

A high-tempo team (`0.6` mul) with an avg passing of 70 → ~730 ms team tempo. A composed FWD (composure 80) on that team → ~610 ms on the ball. A panicky CB (composure 50) → ~780 ms.

The `_ms()` speed-multiplier scaling happens on top at animation time — these are raw durations, same convention as the rest of the engine.

---

## 4. Event candidate pool

At reception, derive **zone** from the carrier's position (own / mid / attacking third), build a candidate pool with **base zone weights**, then apply **player-specific weights**, then normalise and sample.

### Zone base weights

| Event | own | mid | att |
|---|---|---|---|
| Hold / scan | 0.15 | 0.10 | 0.05 |
| Short pass | 0.55 | 0.40 | 0.20 |
| Long pass | 0.15 | 0.20 | 0.05 |
| Through-ball | 0.05 | 0.08 | 0.10 |
| Dribble | 0.05 | 0.10 | 0.15 |
| Carry | 0.05 | 0.10 | 0.15 |
| Cross | 0.00 | 0.02 | 0.20 |
| Shot | 0.00 | 0.00 | 0.10 |

Sum per zone = 1.00.

### Player attribute weights (multipliers)

| Event | Weight formula |
|---|---|
| Hold | 1.0 (everyone holds equally) |
| Short pass | `1 + (passing - 60) / 100` |
| Long pass | `1 + (passing + vision - 120) / 80` |
| Through-ball | `1 + (vision + creativity - 120) / 80` |
| Dribble | `1 + (dribbling - 60) / 60` |
| Carry | `1 + (pace + dribbling - 120) / 100` |
| Cross | `1 + (crossing - 60) / 60` (× 0 if not on a flank lane) |
| Shot | `1 + (finishing + composure - 120) / 80` (× 0 if outside 30 units of goal) |

### Tactical multipliers

| Tactic | Affects |
|---|---|
| `passingStyle: short` | × 1.3 on Short pass, × 0.7 on Long pass |
| `passingStyle: direct` | × 0.7 on Short pass, × 1.5 on Long pass + Through-ball |
| `width: wide` | × 1.3 on Cross |
| `longShots: often` | × 1.5 on Shot from `mid_third` |

### Sampling

```
raw[e]   = zoneWeight[zone][e] * playerWeight[e] * tacticMul[e]
total    = Σ raw[e]
p[e]     = raw[e] / total
event    = sample(p)
```

---

## 5. Target position per event

Carrier's target position by the time `timeOnBall` elapses. This is what the pursuit math will project onto.

| Event | Target position rule |
|---|---|
| Hold | current position (no move) |
| Short pass | drift 1-3 units toward open space; face the receiver |
| Long pass | drift 1-3 units, square shoulders to passing lane |
| Through-ball | 2-4 units toward the gap between two defenders |
| Dribble | 6-10 units past nearest defender (perpendicular to their cover line) |
| Carry | 8-15 units forward in attacking direction |
| Cross | nearest byline (`x ≈ 95/5`, current `y` clamped to wide channel) |
| Shot | edge of box (`x ≈ 82/18`), on line to goal centre |

For pass events, the target is where the **carrier** ends up, not where the **ball** ends up. The receiver position only matters when the event finally fires (resolved at that point against the receiver's then-current pos).

---

## 6. Pursuer geometry

Once `targetPos` is fixed, build the **carrier path**: line segment from `ballPos` (= current carrier pos) to `targetPos`.

### Identify pursuers

For each opposing outfield player `q`:

```
overlap = dist(carrier, q) < (sphereRadius(carrier) + sphereRadius(q))
```

If `overlap` → `q` is a *candidate pursuer*.

### Project onto path

For each candidate pursuer:

```
foot      = clamp_to_segment(perpendicular_foot(q, path))
pursuitD  = dist(q, foot)
carrierD  = dist(ballPos, foot)
t_pursuer = pursuitD / pursuerSpeed(q)
t_carrier = carrierD / carrierSpeed(carrier)
```

`speed()` = pitch units per second:

```
speed(p) = (pace + acceleration) / 2 * SPEED_SCALE      // SPEED_SCALE ≈ 0.2
```

So a 75-rated speeder = ~15 pu/sec, slow CB ~10 pu/sec.

### Commitment threshold

`q` is a **committed pursuer** iff:

```
t_pursuer < t_carrier + tolerance(q)
tolerance(q) = (anticipation(q) + tackling(q) - 120) / 80     // can be negative
```

A great reader of the game gets a generous tolerance (can be late and still arrive in time); a poor one needs to be physically closer.

If `t_carrier == 0` (Hold event, carrier doesn't move) then `t_pursuer` = time for pursuer to reach the carrier's standing position.

---

## 7. Interception roll

Each committed pursuer rolls **independently**. Per-event base probability + modifiers:

| Event | Base | Modifier |
|---|---|---|
| Hold | 0.08 | + 0.02 per other pursuer (stacking pressure) |
| Short pass | 0.10 | × (1 − timeOnBall / 2000)  (rushed = riskier) |
| Long pass | 0.20 | + 0.05 if pursuer's foot is < 4 units from carrier path |
| Through-ball | 0.25 | + 0.10 if a third defender is between carrier and target |
| Dribble | 0.30 | × (1 − dribbling(carrier) / 100) |
| Carry | 0.18 | × (1 − dribbling(carrier) / 100) |
| Cross | 0.15 | × (1 − crossing(carrier) / 100) |
| Shot | 0 | (blocks/saves handled by `goalEvent`/`saveEvent`) |

Each pursuer's effective `p` is then scaled by `(tackling + anticipation) / 140`. A 70+70 defender = 1.0 of base, a 50+50 defender = ~0.71 of base.

If any pursuer wins their roll → **interception scheduled** at that pursuer's `(foot, t_pursuer)`. First committed pursuer to roll a hit wins; later pursuers' rolls don't matter.

If no pursuer wins → the originally chosen event fires at `t = timeOnBall`.

---

## 8. Challenge outcome

When an intercept fires (at `t_pursuer`), the carrier and pursuer meet at `foot`. Resolve as a duel:

```
defenderRating = (tackling + anticipation) / 2 + bonusForApproachAngle
carrierRating  = (dribbling + composure + strength) / 3 + ball_protection_bonus(carrier_tactic)
p(defender_wins) = defenderRating / (defenderRating + carrierRating)
```

Outcomes on defender win:

| Sub-roll | Outcome |
|---|---|
| 60% | Clean win — ball turnover, defender becomes new carrier, run `_onBallReceived(defender)` |
| 25% | Ball loose — knocked into a third player; nearest outfield player from either side becomes new carrier |
| 15% | Foul — defender stat += `fouls`, restart as free kick (existing `freeKickEvent` flow) |

Outcomes on carrier win:
- Carrier shrugs off the challenge; the pre-committed event still fires, but `timeOnBall` is extended by `+200 ms` to absorb the contact animation.
- Pursuer is briefly stunned (200 ms freeze on their drift target).

---

## 9. Stats & event log

The carrier window itself is **not** logged as an event (the user's original constraint). Only the *outcome* lands in `addEvent`:

- Normal event fires → existing emitter (pass/dribble/shot/cross/etc.) writes its line.
- Interception fires → new `addEvent`: `🛡️ <pursuer> reads the play and intercepts <carrier>'s <event>`.
- Foul fires → existing foul handler.

Per-player stats updated:

| Outcome | Stat hits |
|---|---|
| Successful event | (existing) — passes/passesCompleted/shots/etc. |
| Intercepted | `interceptions++` on pursuer, `dispossessed++` on carrier |
| Tackled (clean / loose) | `tackles++` and (if loose) `duelsWon++` on pursuer; `dispossessed++` on carrier |
| Foul | `fouls++` on pursuer, `foulsSuffered++` on carrier |

---

## 10. Engine integration

### New entry point — `_onBallReceived(carrierId)`

Called from:
- After every event that hands the ball to a player (`_evPass`, `_ballTo` completion, post-tackle, post-throwin, etc.).
- After kickoff once the receiver lands the ball.

Skipped for:
- Dead-ball states (`_kickoffMode`, free-kick / corner setup beats).
- NonLive engine (`this._nonLive`) — runs the resolution synchronously without the animation budget.

### Implementation surfaces

| Area | File | Approx. work |
|---|---|---|
| Sphere radius helper | game-flow.js | small — pure function |
| Carrier pursuit module | new `carrier-pursuit.js` | one cohesive ~250-line file: event pool, target pos, geometry, roll, schedule |
| Event hook | football-sim.js | wire `_onBallReceived` into existing pass / tackle / throwin completion paths |
| Animation | game-flow.js | re-use `_move` for carrier-to-target walk; new `_evChallenge({ x, y, carrier, pursuer })` for the duel scene |
| Stats | football-sim.js | three new counters: `interceptions`, `dispossessed`, and `dispossessions` |

### NonLive path

`_onBallReceived` collapses to a single function call: roll event, roll pursuers, roll interception, apply outcome — no animation, no setTimeout. Identical math, instant resolution. Keeps the 100k-match speed target safe.

---

## 11. Tuning knobs (single object)

All magic numbers live in one constant block so balance is one-edit:

```js
const PURSUIT_TUNING = {
  sphere:   { base: 6.0, scale: 0.10, min: 3.0, max: 12.0,
              pressMul: { high: 1.20, normal: 1.00, low: 0.85 } },
  tempo:    { base: 1200, tempoMul: { high: 0.60, normal: 1.00, low: 1.40 },
              passingScale: 0.005, composureScale: 0.008, min: 400, max: 2800 },
  speed:    { scale: 0.20 },
  intercept: {
    hold: 0.08, shortPass: 0.10, longPass: 0.20, throughBall: 0.25,
    dribble: 0.30, carry: 0.18, cross: 0.15, shot: 0,
    laneBonus: 0.05, stackBonus: 0.02,
  },
  challenge: { foulRate: 0.15, looseRate: 0.25, cleanRate: 0.60,
               carrierStunMs: 200 },
};
```

One file, one block, easy A/B sweep with the test-ab harness.

---

## 12. Order of work

1. **Constants block** + sphere helper — pure functions, no behavioural change.
2. **Event pool sampler** — replace the current `Math.random()` event selection at the top of `processNextEvent` with the new pool.
3. **Target position table** — `_carrierTargetFor(event, carrier)` helper.
4. **Pursuit geometry** — projection helpers (`_segmentFoot`, `_distance`).
5. **Interception roll** + scheduler — schedules a challenge event in the existing tick loop.
6. **Challenge event handler** — new `_evChallenge` (visual) + simulator resolution.
7. **NonLive parity** — collapse the same pipeline into a synchronous function.
8. **Tuning pass** — run test-ab.html for 1000 trials, look for engine A vs B agreement on stat winners (the metric we just built).

Stop after step 7 to verify match feel before tuning.
