// Pure-SVG pitch renderer. Replaces the previous Phaser-backed
// implementation. Public API surface (createPitchSVG / renderPlayer /
// updatePlayerPosition / renderBall / updateStamina / updateRating /
// updateCardIcon / updateInjuryIcon / destroyPlayer / getPixelCoords /
// getPitchCoords / calculatePositions) is preserved, as is the shape
// of `playerVisuals[id]` and `ballElement`. AnimationEngine and
// MatchFlow's _animBall already speak SVG (cx/cy via get/setAttribute),
// so this is the renderer they originally targeted before the Phaser
// detour — no shim needed.
class PitchRenderer {
  constructor() {
    // SVG canvas. Width × Height chosen so the playable area
    // (after the 20-px touchline margin) lands at 760 × 492,
    // matching the FIFA standard pitch ratio of 105 : 68
    // (≈ 1.544). With margins, that's 800 × 532. Result: 1 px
    // represents ~0.138 m on BOTH axes, so geometric features
    // (penalty area, centre circle, etc.) drawn from real
    // metres come out to the same proportions on both length
    // and width — no anisotropic distortion.
    this.width = 800;
    this.height = 532;
    this.pitchWidth = 100;
    this.pitchHeight = 100;
    this.playerVisuals = {};
    this.ballElement = null;
    this.svg = null;
  }

  // Tiny helper — create a namespaced SVG element with attributes.
  _ns(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (attrs) for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }

  createPitchSVG(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return null;
    container.innerHTML = "";

    // Reset state on re-init (new match without page reload).
    this.playerVisuals = {};
    this.ballElement = null;

    const svg = this._ns("svg", {
      viewBox: `0 0 ${this.width} ${this.height}`,
      preserveAspectRatio: "xMidYMid meet",
      width: "100%",
      height: "100%",
      style: "background-color:#1a7a1a; display:block;",
    });
    this.svg = svg;
    container.appendChild(svg);

    this._drawPitchLines();
    return svg;
  }

  // Draw the full pitch markings from FIFA standard measurements.
  // Source: IFAB Laws of the Game — UEFA Champions League pitch
  // spec (105 m × 68 m). Every feature below is computed from a
  // real metric value and the constant px/m scale, so adjusting
  // the canvas size in the constructor automatically rescales
  // all lines without re-tuning each one.
  _drawPitchLines() {
    const M = 20; // touchline margin
    const PITCH_W = this.width - 2 * M; // 760 px ≈ 105 m
    const PITCH_H = this.height - 2 * M; // 492 px ≈  68 m
    const PX_PER_M = PITCH_W / 105; // ≈ 7.24 px / m
    // (PITCH_H / 68 matches)

    // Convert metres → px. Use Math.round so SVG lines crisply
    // align to pixel boundaries.
    const m2px = (m) => Math.round(m * PX_PER_M);

    const PEN_DEPTH = m2px(16.5); // 16.5 m  → 119 px
    const PEN_WIDTH = m2px(40.32); // 40.32 m → 292 px
    const GOAL_AREA_DEPTH = m2px(5.5); //  5.5 m  →  40 px
    const GOAL_AREA_WIDTH = m2px(18.32); // 18.32 m → 133 px
    const GOAL_MOUTH_W = m2px(7.32); //  7.32 m →  53 px
    const GOAL_DEPTH = m2px(2.0); //  2.0 m  →  14 px
    const PEN_SPOT_FROM_GOAL = m2px(11); // 11 m    →  80 px
    const CIRCLE_R = m2px(9.15); //  9.15 m →  66 px
    const CORNER_R = m2px(1); //  1 m    →   7 px

    const x1 = M;
    const x2 = this.width - M;
    const y1 = M;
    const y2 = this.height - M;
    const xMid = (x1 + x2) / 2;
    const yMid = (y1 + y2) / 2;
    const stroke = "#ffffff";
    const sw = 1.5;
    const add = (tag, attrs) => this.svg.appendChild(this._ns(tag, attrs));

    // Touchline outline.
    add("rect", {
      x: M,
      y: M,
      width: PITCH_W,
      height: PITCH_H,
      fill: "none",
      stroke,
      "stroke-width": 2,
    });

    // Halfway line + centre circle + centre spot.
    add("line", { x1: xMid, y1, x2: xMid, y2, stroke, "stroke-width": sw });
    add("circle", {
      cx: xMid,
      cy: yMid,
      r: CIRCLE_R,
      fill: "none",
      stroke,
      "stroke-width": sw,
    });
    add("circle", { cx: xMid, cy: yMid, r: 2, fill: stroke });

    // Penalty areas (both halves) — 16.5 m × 40.32 m.
    const penY = yMid - PEN_WIDTH / 2;
    add("rect", {
      x: x1,
      y: penY,
      width: PEN_DEPTH,
      height: PEN_WIDTH,
      fill: "none",
      stroke,
      "stroke-width": sw,
    });
    add("rect", {
      x: x2 - PEN_DEPTH,
      y: penY,
      width: PEN_DEPTH,
      height: PEN_WIDTH,
      fill: "none",
      stroke,
      "stroke-width": sw,
    });

    // Goal areas / 6-yard boxes — 5.5 m × 18.32 m.
    const gaY = yMid - GOAL_AREA_WIDTH / 2;
    add("rect", {
      x: x1,
      y: gaY,
      width: GOAL_AREA_DEPTH,
      height: GOAL_AREA_WIDTH,
      fill: "none",
      stroke,
      "stroke-width": sw,
    });
    add("rect", {
      x: x2 - GOAL_AREA_DEPTH,
      y: gaY,
      width: GOAL_AREA_DEPTH,
      height: GOAL_AREA_WIDTH,
      fill: "none",
      stroke,
      "stroke-width": sw,
    });

    // Goal mouths — 7.32 m × 2 m, sitting in the touchline
    // margin so they read as the actual goal behind the line.
    const gmY = yMid - GOAL_MOUTH_W / 2;
    add("rect", {
      x: x1 - GOAL_DEPTH,
      y: gmY,
      width: GOAL_DEPTH,
      height: GOAL_MOUTH_W,
      fill: "rgba(255,255,255,0.18)",
      stroke: "#ffffff",
      "stroke-width": 1.2,
    });
    add("rect", {
      x: x2,
      y: gmY,
      width: GOAL_DEPTH,
      height: GOAL_MOUTH_W,
      fill: "rgba(255,255,255,0.18)",
      stroke: "#ffffff",
      "stroke-width": 1.2,
    });

    // Penalty spots — 11 m in from each goal line.
    add("circle", {
      cx: x1 + PEN_SPOT_FROM_GOAL,
      cy: yMid,
      r: 2,
      fill: stroke,
    });
    add("circle", {
      cx: x2 - PEN_SPOT_FROM_GOAL,
      cy: yMid,
      r: 2,
      fill: stroke,
    });

    // Penalty arcs ("D") — visible portion of a 9.15 m-radius
    // circle centred on each penalty spot, the part outside the
    // penalty area. Compute the arc endpoints by intersecting
    // the circle with the edge of the box.
    const arcDx = PEN_DEPTH - PEN_SPOT_FROM_GOAL; // ≈ 39 px
    const arcDy = Math.sqrt(CIRCLE_R * CIRCLE_R - arcDx * arcDx); // ≈ 53 px
    // Left D: sweep clockwise from top intersection to bottom,
    // through the right side of the circle (away from goal).
    add("path", {
      d:
        `M ${x1 + PEN_DEPTH},${yMid - arcDy}` +
        ` A ${CIRCLE_R},${CIRCLE_R} 0 0 1 ${x1 + PEN_DEPTH},${yMid + arcDy}`,
      fill: "none",
      stroke,
      "stroke-width": sw,
    });
    // Right D — mirror.
    add("path", {
      d:
        `M ${x2 - PEN_DEPTH},${yMid + arcDy}` +
        ` A ${CIRCLE_R},${CIRCLE_R} 0 0 1 ${x2 - PEN_DEPTH},${yMid - arcDy}`,
      fill: "none",
      stroke,
      "stroke-width": sw,
    });

    // Corner arcs (90° quadrants) — 1 m radius.
    const arc = (cx, cy, startDeg, endDeg) => {
      const a1 = (startDeg * Math.PI) / 180;
      const a2 = (endDeg * Math.PI) / 180;
      const sx = cx + CORNER_R * Math.cos(a1),
        sy = cy + CORNER_R * Math.sin(a1);
      const ex = cx + CORNER_R * Math.cos(a2),
        ey = cy + CORNER_R * Math.sin(a2);
      add("path", {
        d: `M ${sx} ${sy} A ${CORNER_R} ${CORNER_R} 0 0 1 ${ex} ${ey}`,
        fill: "none",
        stroke,
        "stroke-width": sw,
      });
    };
    arc(x1, y1, 0, 90); // top-left
    arc(x2, y1, 90, 180); // top-right
    arc(x2, y2, 180, 270); // bottom-right
    arc(x1, y2, 270, 360); // bottom-left
  }

  getPixelCoords(pitchX, pitchY) {
    const margin = 20;
    const x = margin + (pitchX / this.pitchWidth) * (this.width - 2 * margin);
    const y = margin + (pitchY / this.pitchHeight) * (this.height - 2 * margin);
    return { x, y };
  }

  getPitchCoords(pixelX, pixelY) {
    const margin = 20;
    const pitchX =
      ((pixelX - margin) / (this.width - 2 * margin)) * this.pitchWidth;
    const pitchY =
      ((pixelY - margin) / (this.height - 2 * margin)) * this.pitchHeight;
    return { pitchX, pitchY };
  }

  calculatePositions(formation, teamId) {
    const positions = [];
    const team1 = teamId === 1;
    const [gk, def, mid, fwd] = formation;

    // Team 1 (left side, defending X=0-20)
    // Team 2 (right side, defending X=80-100)

    // GK position - at goal line
    positions.push({ pos: "GK", x: team1 ? 8 : 92, y: 50 });

    // Defenders - vertical line near goal
    const defX = team1 ? 20 : 80;
    const defY = this.getLinePositions(def, 10, 90);
    defY.forEach((y, i) => positions.push({ pos: `DEF${i}`, x: defX, y }));

    // Midfielders - vertical line in midfield
    const midX = team1 ? 45 : 55;
    const midY = this.getLinePositions(mid, 10, 90);
    midY.forEach((y, i) => positions.push({ pos: `MID${i}`, x: midX, y }));

    // Forwards - vertical line near opponent goal
    const fwdX = team1 ? 75 : 25;
    const fwdY = this.getLinePositions(fwd, 25, 75);
    fwdY.forEach((y, i) => positions.push({ pos: `FWD${i}`, x: fwdX, y }));

    return positions;
  }

  getLinePositions(count, minX, maxX) {
    if (count === 1) return [(minX + maxX) / 2];
    const spacing = (maxX - minX) / (count - 1);
    return Array.from({ length: count }, (_, i) => minX + i * spacing);
  }

  renderPlayer(playerId, x, y, playerNumber, color, playerName) {
    const coords = this.getPixelCoords(x, y);
    const radius = 8;
    const teamColor = color || (playerId < 100 ? "#FF0000" : "#0000FF");

    const g = this._ns("g", {
      transform: `translate(${coords.x}, ${coords.y})`,
      class: "player-visual",
    });

    // Body circle + jersey number
    g.appendChild(
      this._ns("circle", {
        r: radius,
        fill: teamColor,
        stroke: "#ffffff",
        "stroke-width": 1,
      }),
    );
    const numText = this._ns("text", {
      "text-anchor": "middle",
      "dominant-baseline": "central",
      "font-family": "Arial",
      "font-weight": "bold",
      "font-size": 9,
      fill: "#ffffff",
      x: 0,
      y: 0,
    });
    numText.textContent = String(playerNumber);
    g.appendChild(numText);

    // Stamina bar — ~6 px above the circle.
    const stamW = 16,
      stamH = 2.5,
      stamY = -radius - 6 - stamH / 2;
    g.appendChild(
      this._ns("rect", {
        x: -stamW / 2,
        y: stamY,
        width: stamW,
        height: stamH,
        fill: "#000000",
        "fill-opacity": 0.65,
        stroke: "#ffffff",
        "stroke-opacity": 0.4,
        "stroke-width": 0.3,
      }),
    );
    const stamFill = this._ns("rect", {
      x: -stamW / 2,
      y: stamY,
      width: stamW,
      height: stamH,
      fill: "#22C55E",
    });
    g.appendChild(stamFill);

    // Optional name pill — anchored below the body circle.
    if (playerName) {
      const approxW = playerName.length * 7.6 + 8;
      g.appendChild(
        this._ns("rect", {
          x: -approxW / 2,
          y: radius + 4,
          width: approxW,
          height: 20,
          rx: 2,
          ry: 2,
          fill: "#000000",
          "fill-opacity": 0.7,
          stroke: "#ffffff",
          "stroke-opacity": 0.2,
          "stroke-width": 0.4,
        }),
      );
      const nameText = this._ns("text", {
        x: 0,
        y: radius + 14,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-family": "Arial",
        "font-weight": "bold",
        "font-size": 14,
        fill: "#ffffff",
      });
      nameText.textContent = playerName;
      g.appendChild(nameText);
    }

    // Rating bubble (top-right) — colour-coded tier badge. Hidden until updateRating.
    const ratingBg = this._ns("rect", {
      x: 2,
      y: -radius - 11.5,
      width: 22,
      height: 13,
      fill: "#FACC15",
      stroke: "#000000",
      "stroke-width": 0.8,
      opacity: 0,
    });
    g.appendChild(ratingBg);
    const ratingText = this._ns("text", {
      x: 13,
      y: -radius - 5,
      "text-anchor": "middle",
      "dominant-baseline": "central",
      "font-family": "Arial",
      "font-weight": "bold",
      "font-size": 11,
      fill: "#111111",
      opacity: 0,
    });
    g.appendChild(ratingText);

    // Card icon (top-left) — yellow rect, swaps to red on send-off.
    const cardIcon = this._ns("rect", {
      x: -16.5,
      y: -radius - 10,
      width: 7,
      height: 10,
      fill: "#FACC15",
      stroke: "#000000",
      "stroke-width": 0.8,
      opacity: 0,
    });
    g.appendChild(cardIcon);

    // Injury cross (bottom-right) — two crossed rects, hidden initially.
    const injuryV = this._ns("rect", {
      x: 10.75,
      y: radius - 4.5,
      width: 2.5,
      height: 9,
      fill: "#EF4444",
      stroke: "#ffffff",
      "stroke-width": 0.4,
      opacity: 0,
    });
    const injuryH = this._ns("rect", {
      x: 7.5,
      y: radius - 1.25,
      width: 9,
      height: 2.5,
      fill: "#EF4444",
      stroke: "#ffffff",
      "stroke-width": 0.4,
      opacity: 0,
    });
    g.appendChild(injuryV);
    g.appendChild(injuryH);

    if (this.svg) this.svg.appendChild(g);

    this.playerVisuals[playerId] = {
      element: g,
      x: coords.x,
      y: coords.y,
      pitchX: x,
      pitchY: y,
      staminaFill: stamFill,
      staminaWidth: stamW,
      ratingBg,
      ratingText,
      cardIcon,
      injuryIcon: { v: injuryV, h: injuryH },
    };
    return g;
  }

  // Remove a player's visual completely. Used when subs / formation
  // changes shuffle who occupies a slot — the old <g> is unmounted
  // and the caller (re-)calls renderPlayer to draw the new occupant.
  destroyPlayer(playerId) {
    const v = this.playerVisuals[playerId];
    if (!v) return;
    if (v.element && v.element.parentNode)
      v.element.parentNode.removeChild(v.element);
    delete this.playerVisuals[playerId];
  }

  // Live-update a player's rating badge. Pass rating <= 0 to hide.
  updateRating(playerId, rating) {
    const v = this.playerVisuals[playerId];
    if (!v?.ratingBg || !v?.ratingText) return;
    if (!rating || rating <= 0) {
      v.ratingBg.setAttribute("opacity", 0);
      v.ratingText.setAttribute("opacity", 0);
      return;
    }
    const c =
      rating < 5.5
        ? "#EF4444"
        : rating < 6.5
          ? "#FB923C"
          : rating < 7.5
            ? "#FACC15"
            : rating < 8.5
              ? "#22C55E"
              : "#16A34A";
    v.ratingBg.setAttribute("fill", c);
    v.ratingBg.setAttribute("opacity", 1);
    v.ratingText.textContent = rating.toFixed(1);
    v.ratingText.setAttribute("fill", rating < 6.5 ? "#ffffff" : "#111111");
    v.ratingText.setAttribute("opacity", 1);
  }

  // Show / hide the card icon. kind = 'yellow' | 'red' | null.
  updateCardIcon(playerId, kind) {
    const v = this.playerVisuals[playerId];
    if (!v?.cardIcon) return;
    if (!kind) {
      v.cardIcon.setAttribute("opacity", 0);
      return;
    }
    v.cardIcon.setAttribute("fill", kind === "red" ? "#EF4444" : "#FACC15");
    v.cardIcon.setAttribute("opacity", 1);
  }

  // Show / hide the injury cross.
  updateInjuryIcon(playerId, on) {
    const v = this.playerVisuals[playerId];
    if (!v?.injuryIcon) return;
    const a = on ? 1 : 0;
    v.injuryIcon.v.setAttribute("opacity", a);
    v.injuryIcon.h.setAttribute("opacity", a);
  }

  updateStamina(playerId, stamina) {
    const v = this.playerVisuals[playerId];
    if (!v || !v.staminaFill) return;
    const pct = Math.max(0, Math.min(100, stamina));
    v.staminaFill.setAttribute("width", (v.staminaWidth * pct) / 100);
    v.staminaFill.setAttribute(
      "fill",
      pct < 30 ? "#EF4444" : pct < 60 ? "#FACC15" : "#22C55E",
    );
  }

  renderBall(x, y) {
    const coords = this.getPixelCoords(x, y);
    const ball = this._ns("circle", {
      cx: coords.x,
      cy: coords.y,
      r: 5,
      fill: "#ffffff",
      stroke: "#000000",
      "stroke-width": 0.5,
    });
    if (this.svg) this.svg.appendChild(ball);
    // Native SVGCircleElement — MatchFlow's get/setAttribute('cx'/'cy')
    // animation code works against this directly, no shim needed.
    this.ballElement = ball;
  }

  updatePlayerPosition(playerId, x, y) {
    const visual = this.playerVisuals[playerId];
    if (!visual) return;
    const coords = this.getPixelCoords(x, y);
    if (visual.element) {
      visual.element.setAttribute(
        "transform",
        `translate(${coords.x}, ${coords.y})`,
      );
    }
    visual.x = coords.x;
    visual.y = coords.y;
    visual.pitchX = x;
    visual.pitchY = y;
  }
}

class AnimationEngine {
  constructor(pitchRenderer) {
    this.pitch = pitchRenderer;
    this._cancels = new Map();
  }

  // Animate a player from (fromX, fromY) to (toX, toY) over `duration` ms.
  //
  // Motion is LINEAR — at t=50% of the duration the player is at
  // 50% of the distance. That reads as "running at constant speed
  // over the course" instead of the previous easeInOutCubic which
  // produced an S-curve (slow start → fast middle → slow end =
  // "drifting" rather than "running").
  //
  // Pace governs how long the duration is (set by the caller via
  // _moveAtPaceV4), so a faster player covers ground in less
  // wall-clock time even though both move at constant speed
  // within their own animation.
  //
  // The first frame snaps to the linear start point (no instant
  // jump) and the last frame settles exactly on (toX, toY) so
  // there's no drift past the target.
  animateMove(playerId, fromX, fromY, toX, toY, duration = 400) {
    const prev = this._cancels.get(playerId);
    if (prev) prev();
    return new Promise((resolve) => {
      let dead = false;
      let rafId = null;
      this._cancels.set(playerId, () => {
        dead = true;
        if (rafId) cancelAnimationFrame(rafId);
        this._cancels.delete(playerId);
        resolve();
      });
      const start = performance.now();
      const tick = (now) => {
        if (dead) return;
        const t = Math.min((now - start) / duration, 1);
        // Linear interpolation — proportional timing window.
        this.pitch.updatePlayerPosition(
          playerId,
          fromX + (toX - fromX) * t,
          fromY + (toY - fromY) * t,
        );
        if (t < 1) {
          rafId = requestAnimationFrame(tick);
        } else {
          this._cancels.delete(playerId);
          resolve();
        }
      };
      rafId = requestAnimationFrame(tick);
    });
  }

  // Kept for any callers that want the older S-curve (cinematic
  // glide). Currently unused by animateMove itself.
  easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
}

class AvatarGenerator {
  // Seeded RNG now lives in random.js — kept as a shim for backwards compatibility.
  static seededRandom(seed) {
    return Random.seeded(seed);
  }

  static shade(hex, pct) {
    const n = parseInt(hex.replace("#", ""), 16),
      a = Math.round(2.55 * pct);
    const c = (v) => Math.min(255, Math.max(0, v + a));
    return (
      "#" +
      ((1 << 24) + (c(n >> 16) << 16) + (c((n >> 8) & 0xff) << 8) + c(n & 0xff))
        .toString(16)
        .slice(1)
    );
  }
  static lightenColor(color, factor) {
    return this.shade(color, factor);
  }

  // ── Appearance demographics ──────────────────────────────────────
  // Broad regional tendencies for skin / hair / eye colour. These are
  // *weights*, never hard rules: every colour keeps a non-zero weight in
  // every region, so any look stays possible for any nationality — only
  // the odds shift. Index order matches the skinTones / hairColors /
  // eyeColors arrays in generateAvatar.
  static _REGION_PROFILES = {
    north_european: {
      skin: [5, 5, 2, 0.7, 0.3, 0.15, 0.1],
      hair: [2, 2.5, 3.5, 4, 3.5, 3.5, 1.3, 0.05, 0.05],
      eyes: [2, 3.5, 2.8, 2, 1.2, 2.5],
    },
    south_european: {
      skin: [2.5, 5, 4, 1.4, 0.5, 0.25, 0.12],
      hair: [4, 4, 4, 3, 1.4, 0.8, 0.5, 0.05, 0.05],
      eyes: [4, 1.4, 1.2, 2.2, 1.6, 3.2],
    },
    latin_american: {
      skin: [1.5, 3.5, 4, 3.5, 2.2, 1.2, 0.6],
      hair: [5, 3.5, 2.5, 1.4, 0.5, 0.3, 0.25, 0.04, 0.04],
      eyes: [4.5, 0.7, 0.6, 1.6, 3.5, 3.2],
    },
    sub_saharan: {
      skin: [0.05, 0.2, 0.7, 1.8, 3.5, 5, 4],
      hair: [7, 3, 0.8, 0.25, 0.08, 0.05, 0.05, 0.03, 0.03],
      eyes: [4.5, 0.15, 0.15, 1.2, 4.5, 3],
    },
    north_africa_mideast: {
      skin: [0.8, 3, 4.5, 3, 1.4, 0.6, 0.25],
      hair: [6, 3.2, 1.6, 0.6, 0.2, 0.12, 0.18, 0.03, 0.03],
      eyes: [4.5, 0.5, 0.4, 1.8, 4, 3],
    },
    east_asian: {
      skin: [3, 5, 3, 1, 0.3, 0.12, 0.06],
      hair: [8, 2, 0.5, 0.12, 0.05, 0.03, 0.04, 0.02, 0.02],
      eyes: [4, 0.1, 0.1, 1, 5, 2.5],
    },
    southeast_asian: {
      skin: [0.8, 3, 4.5, 3.2, 1.3, 0.5, 0.2],
      hair: [7.5, 2.4, 0.6, 0.15, 0.06, 0.03, 0.04, 0.02, 0.02],
      eyes: [4.5, 0.1, 0.1, 1, 4.8, 2.6],
    },
    oceanian: {
      skin: [3, 4, 3, 1.6, 1, 0.7, 0.5],
      hair: [3.5, 3, 3, 3, 2.2, 2, 1, 0.06, 0.06],
      eyes: [3, 2.4, 1.8, 2, 1.6, 3],
    },
    default: {
      skin: [1.5, 3, 3.5, 3, 2.5, 1.6, 1],
      hair: [4, 3, 2.5, 2, 1.4, 1, 0.7, 0.1, 0.1],
      eyes: [4, 1.2, 1, 1.8, 3, 3],
    },
  };

  // Nation → region. Covers the Tier-1 pool plus the SEA nations; any
  // unlisted nation falls back to its confederation, then to 'default'.
  static _NATION_REGION = {
    Brazil: "latin_american", Argentina: "latin_american",
    Uruguay: "latin_american", Chile: "latin_american",
    Colombia: "latin_american", Mexico: "latin_american",
    Spain: "south_european", Italy: "south_european",
    Portugal: "south_european", France: "south_european",
    Croatia: "south_european",
    Germany: "north_european", England: "north_european",
    Netherlands: "north_european", Belgium: "north_european",
    Austria: "north_european", Czechia: "north_european",
    Poland: "north_european",
    Egypt: "north_africa_mideast", Morocco: "north_africa_mideast",
    Iran: "north_africa_mideast", "Saudi Arabia": "north_africa_mideast",
    Japan: "east_asian", "South Korea": "east_asian",
    Senegal: "sub_saharan", Nigeria: "sub_saharan",
    Australia: "oceanian", "New Zealand": "oceanian",
    USA: "oceanian", Canada: "oceanian",
    Vietnam: "southeast_asian", Thailand: "southeast_asian",
    Indonesia: "southeast_asian", Malaysia: "southeast_asian",
    Philippines: "southeast_asian", Singapore: "southeast_asian",
    Myanmar: "southeast_asian", Cambodia: "southeast_asian",
    Laos: "southeast_asian", Brunei: "southeast_asian",
  };

  // Resolve a nation (object or name string) to a region key.
  static _regionForNation(nation) {
    if (!nation) return "default";
    const name = typeof nation === "string" ? nation : nation.name;
    const direct = this._NATION_REGION[name];
    if (direct) return direct;
    const conf = nation && nation.confederation;
    if (conf) {
      return (
        { UEFA: "south_european", CONMEBOL: "latin_american", CAF: "sub_saharan" }[
          conf
        ] || "default"
      );
    }
    return "default";
  }

  // Weighted pick — consumes exactly one rng() draw, like the plain
  // pick(), so swapping it in doesn't shift the rest of the sequence.
  static _weightedPick(rng, arr, weights) {
    let total = 0;
    for (let i = 0; i < arr.length; i++) total += (weights && weights[i]) || 0;
    const roll = rng();
    if (total <= 0) return arr[Math.floor(roll * arr.length)];
    let r = roll * total;
    for (let i = 0; i < arr.length; i++) {
      r -= weights[i] || 0;
      if (r <= 0) return arr[i];
    }
    return arr[arr.length - 1];
  }

  // Linear blend between two #rrggbb colours (t = 0 → a, 1 → b).
  static _mix(a, b, t) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    const pa = parseInt(a.slice(1), 16),
      pb = parseInt(b.slice(1), 16);
    const ch = (sh) => {
      const ca = (pa >> sh) & 0xff,
        cb = (pb >> sh) & 0xff;
      return Math.round(ca + (cb - ca) * t);
    };
    return (
      "#" +
      ((1 << 24) + (ch(16) << 16) + (ch(8) << 8) + ch(0)).toString(16).slice(1)
    );
  }

  // Silver tone hair and beards blend toward as a player greys.
  static _GREY = "#D2D2CE";

  // Age-driven appearance signals, all 0-1, derived purely from the
  // avatar's *current* age and the genes rolled in generateAvatar — so an
  // avatar greys / recedes smoothly as the player ages each season.
  //   grey   — scalp & beard greying    recede — hairline loss
  //   lines  — facial lines on 30s+
  static _ageEffects(avatar) {
    const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const age = (avatar && avatar.age) || 25;
    const gs = avatar && avatar.greyStart != null ? avatar.greyStart : 999;
    const ge = avatar && avatar.greyEnd != null ? avatar.greyEnd : 1000;
    const rs = avatar && avatar.recedeStart != null ? avatar.recedeStart : 999;
    const ba = avatar && avatar.baldAge != null ? avatar.baldAge : 1000;
    return {
      grey: clamp((age - gs) / Math.max(1, ge - gs)),
      recede: clamp((age - rs) / Math.max(1, ba - rs)),
      lines: clamp((age - 33) / 13),
    };
  }

  static generateAvatar(seed, teamJersey = null, opts = {}) {
    const rng = this.seededRandom(seed);
    const pick = (arr) => arr[Math.floor(rng() * arr.length)];
    const skinTones = [
      "#FCEBD5",
      "#F5CBA7",
      "#E8A87C",
      "#C68642",
      "#A0522D",
      "#7B3F1E",
      "#4A2010",
    ];
    const hairColors = [
      "#111111",
      "#3B1F0A",
      "#6B3A2A",
      "#8B4513",
      "#C19A6B",
      "#DAA520",
      "#D4380D",
      "#6A0DAD",
      "#1a3a6a",
    ];
    const hairStyles = [
      "short",
      "curly",
      "spiky",
      "slicked",
      "wavy",
      "mohawk",
      "afro",
      "bald",
      "buzz",
      "fade",
      "manbun",
      "dreads",
    ];
    const eyeColors = [
      "#3D1C02",
      "#1C3A6E",
      "#2D6A2D",
      "#8B6914",
      "#1a1a1a",
      "#4A3728",
    ];
    const jerseyColors = [
      "#CC0000",
      "#1133CC",
      "#EEEEEE",
      "#111111",
      "#DDCC00",
      "#CC6600",
    ];
    // Nationality nudges skin / hair / eye colour toward broad regional
    // tendencies (see _REGION_PROFILES) — every colour stays possible,
    // only the weighting changes. _weightedPick consumes one rng() draw
    // each, exactly like the plain pick(), so the roll order is stable.
    const profile =
      this._REGION_PROFILES[this._regionForNation(opts.nation)] ||
      this._REGION_PROFILES.default;
    const wpick = (arr, w) => this._weightedPick(rng, arr, w);
    const age = opts.age != null ? opts.age : 25;

    // Roll each trait in a fixed order so a given seed always yields the
    // same avatar. The beard colour is derived from the hair colour — with
    // a small ± shade so it isn't a perfectly flat match — instead of
    // being picked independently; it still consumes exactly one rng() draw.
    const skin = wpick(skinTones, profile.skin);
    const hair = wpick(hairColors, profile.hair);
    const hairStyle = pick(hairStyles);
    const eyes = wpick(eyeColors, profile.eyes);
    const jersey = teamJersey || pick(jerseyColors);
    const build = pick(["slim", "athletic", "stocky"]);
    const hasBeard = rng() > 0.52;
    const beardColor = this.shade(hair, Math.round((rng() - 0.5) * 24));
    const expr = Math.floor(rng() * 3);

    // Age genes — rolled once here, then _ageEffects derives the *current*
    // grey / recede amount from these plus the avatar's live age, so the
    // face ages smoothly over a career. Appended at the end of the rng
    // sequence so they never disturb the traits rolled above.
    const greyStart = Math.round(27 + rng() * 17); // greying begins 27-44
    const greyEnd = greyStart + Math.round(16 + rng() * 22); // span to full grey
    // ~32% of players are balding-prone; the rest never recede.
    let recedeStart = 999,
      baldAge = 1000;
    if (rng() < 0.32) {
      baldAge = Math.round(29 + rng() * 23); // goes bald 29-52
      recedeStart = baldAge - Math.round(5 + rng() * 7); // recedes 5-12 yrs before
    }

    return {
      skin, hair, hairStyle, eyes, jersey, build, hasBeard, beardColor, expr,
      age, greyStart, greyEnd, recedeStart, baldAge,
    };
  }

  // Composes the standard 100×100 avatar card: rounded background + full human
  // figure. Thin wrapper over drawBackground + drawFigure so callers that want
  // just the figure on a transparent ground can use createFigureSVG / drawFigure
  // directly (e.g. dropping a body onto a pitch scene).
  static createSVG(avatar, size = 100, jerseyOverride = null) {
    const draw = SVG().size(size, size).viewbox(0, 0, 100, 100);
    this.drawBackground(draw);
    this.drawFigure(avatar, draw, jerseyOverride);
    return draw.svg();
  }

  // Same as createSVG but without the card background — returns the human
  // figure (head, hair, face, neck, torso, arms) on a transparent canvas.
  static createFigureSVG(avatar, size = 100, jerseyOverride = null) {
    const draw = SVG().size(size, size).viewbox(0, 0, 100, 100);
    this.drawFigure(avatar, draw, jerseyOverride);
    return draw.svg();
  }

  // Head-and-neck portrait — no jersey, no arms, no card backdrop. The
  // viewbox is cropped tight around the face so the head appears much
  // bigger inside a small frame (used by the Clubhouse squad list).
  // Suitable for circular cropping via CSS (border-radius: 50%).
  static createHeadSVG(avatar, size = 44) {
    // Head ellipse sits at (50, 37) rx=17 ry=21 → spans y 16..58;
    // neck ends at y≈63. A 60×60 viewbox centred horizontally with
    // the face in the upper half gives a clean portrait crop.
    const draw = SVG().size(size, size).viewbox(20, 10, 60, 60);
    this.drawFigure(avatar, draw, null, { headOnly: true });
    return draw.svg();
  }

  // Paints the sky-blue gradient card backdrop (rounded rect, horizon line,
  // shadow ellipse) into the supplied SVG.js draw root. Independent of any
  // avatar data — used only by the standard card composition.
  static drawBackground(draw) {
    const bgGrad = draw
      .gradient("linear", (add) => {
        add.stop(0, "#cce8f8");
        add.stop(0.55, "#9ecae8");
        add.stop(1, "#6ea8d0");
      })
      .from(0, 0)
      .to(0, 1);

    draw.rect(100, 100).fill(bgGrad).radius(8);
    draw
      .line(0, 75, 100, 75)
      .stroke({ color: "rgba(255,255,255,0.12)", width: 0.5 });
    draw.ellipse(80, 24).center(50, 100).fill("rgba(0,0,0,0.12)");
  }

  // Paints the human figure (arms, jersey, neck, ears, head + shading, hair,
  // eyebrows, eyes, nose, mouth, beard) into the supplied SVG.js draw root,
  // positioned in the standard 0–100 viewbox: head at (50, 37), shoulders
  // at y≈63, jersey extends to y=100. Gradients are scoped to `draw`.
  // No background drawn — caller is responsible for the canvas / backdrop.
  //
  // opts.headOnly — skip arms + jersey body (still paints the neck). Used by
  // createHeadSVG for portrait-style avatars in compact lists.
  static drawFigure(avatar, draw, jerseyOverride = null, opts = {}) {
    const sk = avatar.skin;
    const skD = this.shade(sk, -20);
    const skL = this.shade(sk, 18);
    const jer = jerseyOverride || avatar.jersey;
    const jerD = this.shade(jer, -28);
    const jerL = this.shade(jer, 22);

    const bw =
      avatar.build === "slim" ? 36 : avatar.build === "stocky" ? 50 : 43;
    const bx = 50 - bw / 2;
    const hcx = 50,
      hcy = 37,
      hrx = 17,
      hry = 21;
    const topY = hcy - hry;
    // Age-driven signals (greying, face lines) for this render.
    const fx = this._ageEffects(avatar);

    // ── Figure-scoped gradients (auto-added to <defs> by SVG.js) ──
    const hdGrad = draw
      .gradient("linear", (add) => {
        add.stop(0, skL);
        add.stop(1, skD);
      })
      .from(0.25, 0)
      .to(1, 1);

    // Jersey gradients are only needed when we're actually painting
    // jersey + arms — head-only portraits skip the cost.
    let jrGrad = null,
      jrvGrad = null;
    if (!opts.headOnly) {
      jrGrad = draw
        .gradient("linear", (add) => {
          add.stop(0, jerD);
          add.stop(0.25, jer);
          add.stop(0.75, jer);
          add.stop(1, jerD);
        })
        .from(0, 0)
        .to(1, 0);
      jrvGrad = draw
        .gradient("linear", (add) => {
          add.stop(0, jerL, 0.4);
          add.stop(1, jerD, 0.3);
        })
        .from(0, 0)
        .to(0, 1);

      // ── Arms ───────────────────────────────────────────────────
      draw
        .path(`M${bx + 4},65 L${bx - 13},72 L${bx - 14},94 L${bx + 4},90 Z`)
        .fill(jrGrad);
      draw
        .path(
          `M${bx + bw - 4},65 L${bx + bw + 13},72 L${bx + bw + 14},94 L${bx + bw - 4},90 Z`,
        )
        .fill(jrGrad);
      draw
        .ellipse(9, 6)
        .center(bx - 11, 95)
        .fill(sk)
        .opacity(0.9);
      draw
        .ellipse(9, 6)
        .center(bx + bw + 11, 95)
        .fill(sk)
        .opacity(0.9);

      // ── Jersey body ────────────────────────────────────────────
      draw
        .path(
          `M${bx},63 Q50,60 ${bx + bw},63 L${bx + bw + 5},100 L${bx - 5},100 Z`,
        )
        .fill(jrGrad);
      draw
        .path(
          `M${bx},63 Q50,60 ${bx + bw},63 L${bx + bw + 5},100 L${bx - 5},100 Z`,
        )
        .fill(jrvGrad);
      draw
        .path(`M${bx},63 L${bx + 7},63 L${bx + 3},100 L${bx - 5},100 Z`)
        .fill("rgba(0,0,0,0.08)");
      draw
        .path(
          `M${bx + bw},63 L${bx + bw - 7},63 L${bx + bw - 3},100 L${bx + bw + 5},100 Z`,
        )
        .fill("rgba(0,0,0,0.08)");

      draw.polygon(`${50 - 8},63 50,73 ${50 + 8},63`).fill(jerD);
      draw
        .polygon(`${50 - 6},63 50,71 ${50 + 6},63`)
        .fill(sk)
        .opacity(0.15);

      draw
        .path(`M${bx},63 Q${bx + 5},61 ${bx + 14},63`)
        .fill("none")
        .stroke({ color: jerL, width: 1.2, opacity: 0.55 });
      draw
        .path(`M${bx + bw},63 Q${bx + bw - 5},61 ${bx + bw - 14},63`)
        .fill("none")
        .stroke({ color: jerL, width: 1.2, opacity: 0.55 });
    }

    // ── Neck ───────────────────────────────────────────────────
    draw.path(`M45,55 Q50,53 55,55 L55.5,63 Q50,61 44.5,63 Z`).fill(sk);
    draw
      .path(`M45,55 Q47,53 50,54 L50,63 Q47,62 44.5,63 Z`)
      .fill("rgba(0,0,0,0.07)");

    // ── Ears ───────────────────────────────────────────────────
    draw
      .ellipse(8, 10)
      .center(hcx - hrx + 1, hcy + 4)
      .fill(sk);
    draw
      .ellipse(8, 10)
      .center(hcx + hrx - 1, hcy + 4)
      .fill(sk);
    draw
      .ellipse(4.4, 6)
      .center(hcx - hrx + 1, hcy + 4)
      .fill(skD)
      .opacity(0.35);
    draw
      .ellipse(4.4, 6)
      .center(hcx + hrx - 1, hcy + 4)
      .fill(skD)
      .opacity(0.35);

    // ── Head + shading ─────────────────────────────────────────
    draw
      .ellipse(hrx * 2, hry * 2)
      .center(hcx, hcy)
      .fill(hdGrad);
    draw
      .ellipse(24, 12)
      .center(hcx, hcy + 13)
      .fill(skD)
      .opacity(0.18);
    draw
      .ellipse(14, 9)
      .center(hcx - 4, topY + 6)
      .fill(skL)
      .opacity(0.3);
    draw
      .ellipse(10, 7)
      .center(hcx - 10, hcy + 7)
      .fill("rgba(230,100,80,0.15)");
    draw
      .ellipse(10, 7)
      .center(hcx + 10, hcy + 7)
      .fill("rgba(230,100,80,0.15)");

    // ── Hair (delegates to drawHair, passing the draw root) ────
    this.drawHair(avatar, hcx, hcy, hrx, hry, draw);

    // ── Eyebrows ───────────────────────────────────────────────
    // Brow colour follows the (age-greyed) hair, darkened so it stays
    // readable. Light hair gets a deeper push so pale brows don't wash
    // out — driven by computed luminance, not a hard-coded hex list.
    // Brows grey more slowly than scalp hair.
    const browHair = this._mix(avatar.hair, this._GREY, fx.grey * 0.65);
    const _hairLum =
      (parseInt(browHair.slice(1, 3), 16) || 0) * 0.299 +
      (parseInt(browHair.slice(3, 5), 16) || 0) * 0.587 +
      (parseInt(browHair.slice(5, 7), 16) || 0) * 0.114;
    const browC = this.shade(browHair, _hairLum > 140 ? -38 : -10);
    const browY = hcy - 9;
    const brow = (d) =>
      draw
        .path(d)
        .fill("none")
        .stroke({ color: browC, width: 1.5, linecap: "round" });
    if (avatar.expr === 2) {
      brow(`M41,${browY + 1} Q44.5,${browY - 2} 48,${browY + 0.5}`);
      brow(`M52,${browY + 0.5} Q55.5,${browY - 2} 59,${browY + 1}`);
    } else {
      brow(`M41,${browY} Q44.5,${browY - 2.5} 48,${browY}`);
      brow(`M52,${browY} Q55.5,${browY - 2.5} 59,${browY}`);
    }

    // ── Eyes ───────────────────────────────────────────────────
    const ey = hcy - 3;
    const drawEye = (cx) => {
      draw.ellipse(8.4, 6.8).center(cx, ey).fill("white");
      draw.circle(5.4).center(cx, ey).fill(avatar.eyes);
      draw.circle(3.2).center(cx, ey).fill("#0d0d0d");
      draw
        .circle(1.8)
        .center(cx + 1.4, ey - 1.1)
        .fill("white");
      draw
        .path(
          `M${cx - 4.2},${ey - 2.8} Q${cx},${ey - 5} ${cx + 4.2},${ey - 2.8}`,
        )
        .fill("none")
        .stroke({ color: skD, width: 0.8, opacity: 0.6 });
    };
    drawEye(43);
    drawEye(57);

    // ── Nose ───────────────────────────────────────────────────
    const ny = hcy + 7;
    draw
      .path(
        `M50,${ny - 5} C50,${ny - 2} 47.5,${ny + 1} 47,${ny + 2} M50,${ny - 5} C50,${ny - 2} 52.5,${ny + 1} 53,${ny + 2}`,
      )
      .fill("none")
      .stroke({ color: skD, width: 0.85, opacity: 0.5, linecap: "round" });
    draw
      .path(`M47,${ny + 2} Q50,${ny + 3.5} 53,${ny + 2}`)
      .fill("none")
      .stroke({ color: skD, width: 0.75, opacity: 0.45 });

    // ── Mouth ──────────────────────────────────────────────────
    const my = hcy + 14;
    const lipC = this.shade(sk, -38);
    if (avatar.expr === 0) {
      draw
        .path(`M44,${my} Q50,${my + 6} 56,${my}`)
        .fill("none")
        .stroke({ color: lipC, width: 1.2, linecap: "round" });
      draw
        .path(`M44.5,${my + 0.5} Q50,${my + 5.5} 55.5,${my + 0.5}`)
        .fill("rgba(160,40,40,0.3)");
      draw
        .path(`M45.5,${my + 1} Q50,${my + 3.5} 54.5,${my + 1}`)
        .fill("rgba(255,255,255,0.35)");
    } else if (avatar.expr === 1) {
      draw
        .path(`M44,${my + 2} Q50,${my + 4} 56,${my + 2}`)
        .fill("none")
        .stroke({ color: lipC, width: 1.1, linecap: "round" });
      draw
        .path(`M44.5,${my + 2} Q50,${my + 3.5} 55.5,${my + 2}`)
        .fill("rgba(160,40,40,0.2)");
    } else {
      draw
        .path(`M44,${my + 3.5} Q50,${my + 2} 56,${my + 3.5}`)
        .fill("none")
        .stroke({ color: lipC, width: 1.1, linecap: "round" });
    }

    // ── Beard ──────────────────────────────────────────────────
    // Two stacked jaw shapes give the beard depth: a near-opaque base
    // layer plus a denser inner core, then a moustache stroke. The old
    // 0.12–0.2 opacities left the beard almost invisible against skin.
    if (avatar.hasBeard) {
      // Beards grey a touch faster than scalp hair.
      const bc = this._mix(
        avatar.beardColor,
        this._GREY,
        Math.min(1, fx.grey * 1.15),
      );
      draw
        .path(
          `M35,${hcy + 11} Q50,${hcy + 25} 65,${hcy + 11} Q63,${hcy + 20} 50,${hcy + 24} Q37,${hcy + 20} 35,${hcy + 11} Z`,
        )
        .fill(bc)
        .opacity(0.92);
      draw
        .path(
          `M37,${hcy + 9} Q50,${hcy + 22} 63,${hcy + 9} Q61,${hcy + 17} 50,${hcy + 21} Q39,${hcy + 17} 37,${hcy + 9} Z`,
        )
        .fill(bc)
        .opacity(0.6);
      draw
        .path(`M45.5,${my - 1} Q50,${my + 1} 54.5,${my - 1}`)
        .fill("none")
        .stroke({ color: bc, width: 1.3, opacity: 0.9 });
    }

    // ── Face lines (older players) ─────────────────────────────
    // Forehead creases, crow's feet and nasolabial folds fade in
    // through the player's 30s (fx.lines ramps 0→1 across ages 33-46).
    if (fx.lines > 0) {
      const lo = 0.12 + fx.lines * 0.32;
      const ln = (d, o) =>
        draw
          .path(d)
          .fill("none")
          .stroke({ color: skD, width: 0.7, opacity: o, linecap: "round" });
      ln(`M42,${hcy - 13} Q50,${hcy - 14.6} 58,${hcy - 13}`, lo);
      if (fx.lines > 0.5)
        ln(`M43,${hcy - 10} Q50,${hcy - 11.3} 57,${hcy - 10}`, lo * 0.78);
      ln(`M39,${ey - 1.6} Q36.4,${ey - 1.9} 34.6,${ey - 2.7}`, lo * 0.9);
      ln(`M39,${ey + 1} Q36.4,${ey + 1.4} 34.8,${ey + 1.9}`, lo * 0.9);
      ln(`M61,${ey - 1.6} Q63.6,${ey - 1.9} 65.4,${ey - 2.7}`, lo * 0.9);
      ln(`M61,${ey + 1} Q63.6,${ey + 1.4} 65.2,${ey + 1.9}`, lo * 0.9);
      ln(`M46.5,${ny} Q44,${ny + 4} 45,${ny + 8}`, lo);
      ln(`M53.5,${ny} Q56,${ny + 4} 55,${ny + 8}`, lo);
    }
  }

  // Adds hair shapes to the supplied SVG.js draw root. Same geometry as before.
  // (Returns void — the old string-returning shape isn't needed any more.)
  static drawHair(avatar, cx, cy, rx, ry, draw) {
    const fx = this._ageEffects(avatar);
    // Hair greys toward silver as the player ages; every style below
    // draws with this colour, so greying is automatic across all 12.
    const hair = this._mix(avatar.hair, this._GREY, fx.grey);
    const hL = this.shade(hair, 20);
    const topY = cy - ry;

    // A balding-prone veteran past his bald age renders bare-headed.
    const style = fx.recede >= 1 ? "bald" : avatar.hairStyle;
    switch (style) {
      case "short": {
        draw
          .path(
            `M${cx - rx},${cy - 5} Q${cx - rx + 2},${topY - 3} ${cx},${topY - 4} Q${cx + rx - 2},${topY - 3} ${cx + rx},${cy - 5} Q${cx + rx},${cy - 14} ${cx},${topY - 5} Q${cx - rx},${cy - 14} ${cx - rx},${cy - 5} Z`,
          )
          .fill(hair);
        draw
          .ellipse(12, 7)
          .center(cx - 2, topY + 3)
          .fill(hL)
          .opacity(0.3);
        break;
      }
      case "curly": {
        draw
          .ellipse((rx + 4) * 2, 28)
          .center(cx, topY + 7)
          .fill(hair);
        for (let i = 0; i < 13; i++) {
          const a = (i / 13) * Math.PI * 2;
          const r2 = rx + 3 + Math.sin(i * 2.3) * 1.5;
          const px = +(cx + Math.cos(a) * r2).toFixed(1);
          const py = +(cy - 10 + Math.sin(a) * 10).toFixed(1);
          draw.circle(7.6).center(px, py).fill(hair);
        }
        draw
          .ellipse(10, 6)
          .center(cx - 3, topY)
          .fill(hL)
          .opacity(0.22);
        break;
      }
      case "spiky": {
        draw
          .ellipse(rx * 2, 18)
          .center(cx, topY + 7)
          .fill(hair);
        const spikes = [
          [-9, 13],
          [-5, 18],
          [-1, 21],
          [3, 19],
          [7, 15],
          [11, 10],
        ];
        spikes.forEach(([ox, ht]) => {
          const base = topY + 6;
          draw
            .polygon(
              `${cx + ox - 3},${base} ${cx + ox + 1},${base - ht} ${cx + ox + 4},${base}`,
            )
            .fill(hair);
        });
        draw
          .ellipse(8, 5)
          .center(cx + 1, topY + 2)
          .fill(hL)
          .opacity(0.28);
        break;
      }
      case "slicked": {
        draw
          .path(
            `M${cx - rx},${cy - 6} Q${cx - rx + 2},${topY - 2} ${cx - 4},${topY - 3} Q${cx + rx - 4},${topY - 2} ${cx + rx},${cy - 4} L${cx + rx - 1},${cy - 1} Q${cx + rx - 4},${topY + 3} ${cx - 1},${topY + 1} Q${cx - rx + 3},${topY + 3} ${cx - rx},${cy - 4} Z`,
          )
          .fill(hair);
        draw
          .path(
            `M${cx - 3},${cy - 7} Q${cx - 1},${topY - 1} ${cx + 6},${topY + 1}`,
          )
          .fill("none")
          .stroke({ color: hL, width: 1.4, opacity: 0.35, linecap: "round" });
        break;
      }
      case "wavy": {
        draw
          .path(
            `M${cx - rx},${cy - 5} Q${cx - rx + 1},${topY - 1} ${cx - 8},${topY - 5} Q${cx},${topY - 8} ${cx + 8},${topY - 5} Q${cx + rx - 1},${topY - 1} ${cx + rx},${cy - 5} L${cx + rx},${cy - 2} Q${cx + rx - 2},${topY + 2} ${cx + 6},${topY - 2} Q${cx},${topY - 5} ${cx - 6},${topY - 2} Q${cx - rx + 2},${topY + 2} ${cx - rx},${cy - 2} Z`,
          )
          .fill(hair);
        draw
          .path(
            `M${cx - 10},${cy - 8} Q${cx - 5},${topY - 3} ${cx + 2},${topY - 5}`,
          )
          .fill("none")
          .stroke({ color: hL, width: 1.5, opacity: 0.3, linecap: "round" });
        break;
      }
      case "mohawk": {
        draw
          .path(
            `M${cx - 4},${cy - 12} Q${cx - 3},${topY - 8} ${cx},${topY - 12} Q${cx + 3},${topY - 8} ${cx + 4},${cy - 12} L${cx + 3},${cy - 4} Q${cx},${cy - 2} ${cx - 3},${cy - 4} Z`,
          )
          .fill(hair);
        for (let i = 0; i < 5; i++) {
          const py = cy - 12 + i * 2.5;
          draw
            .line(cx - 2.5, py, cx + 2.5, py - 3)
            .stroke({ color: hL, width: 0.7, opacity: 0.4 });
        }
        break;
      }
      case "afro": {
        draw
          .ellipse((rx + 6) * 2, 40)
          .center(cx, topY + 5)
          .fill(hair);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const r2 = rx + 5 + Math.sin(i * 1.9) * 2.5;
          const px = +(cx + Math.cos(a) * r2).toFixed(1);
          const py = +(topY + 5 + Math.sin(a) * 17).toFixed(1);
          draw.circle(8.4).center(px, py).fill(hair);
        }
        draw
          .ellipse(12, 8)
          .center(cx - 5, topY - 4)
          .fill(hL)
          .opacity(0.2);
        break;
      }
      case "buzz": {
        // Buzz cut — an even, close-cropped layer hugging the skull. Drawn
        // slightly translucent so a hint of scalp shows through, finished
        // with a faint hairline so it doesn't read as a bald cap.
        draw
          .path(
            `M${cx - rx},${cy - 4} Q${cx - rx + 1},${topY + 1} ${cx},${topY} Q${cx + rx - 1},${topY + 1} ${cx + rx},${cy - 4} Q${cx + rx},${cy - 12} ${cx},${cy - 14} Q${cx - rx},${cy - 12} ${cx - rx},${cy - 4} Z`,
          )
          .fill(hair)
          .opacity(0.82);
        draw
          .path(
            `M${cx - rx + 2},${cy - 3} Q${cx},${cy - 7} ${cx + rx - 2},${cy - 3}`,
          )
          .fill("none")
          .stroke({
            color: this.shade(hair, -16),
            width: 0.9,
            opacity: 0.4,
            linecap: "round",
          });
        draw
          .ellipse(11, 6)
          .center(cx - 2, topY + 4)
          .fill(hL)
          .opacity(0.3);
        break;
      }
      case "fade": {
        // Fade / undercut — full volume on top, sides cropped down to a
        // faint shadow. The low-opacity side bands read as the shaved fade.
        draw
          .path(
            `M${cx - rx},${cy - 4} Q${cx - rx},${topY + 7} ${cx - rx + 6},${topY + 6} L${cx - rx + 6},${cy - 3} Z`,
          )
          .fill(hair)
          .opacity(0.2);
        draw
          .path(
            `M${cx + rx},${cy - 4} Q${cx + rx},${topY + 7} ${cx + rx - 6},${topY + 6} L${cx + rx - 6},${cy - 3} Z`,
          )
          .fill(hair)
          .opacity(0.2);
        draw
          .path(
            `M${cx - rx + 5},${topY + 7} Q${cx - rx + 3},${topY - 5} ${cx + 1},${topY - 6} Q${cx + rx - 3},${topY - 5} ${cx + rx - 5},${topY + 7} Q${cx},${topY + 3} ${cx - rx + 5},${topY + 7} Z`,
          )
          .fill(hair);
        draw
          .path(
            `M${cx - 4},${topY - 2} Q${cx + 2},${topY - 5} ${cx + 8},${topY - 1}`,
          )
          .fill("none")
          .stroke({ color: hL, width: 1.4, opacity: 0.35, linecap: "round" });
        break;
      }
      case "manbun": {
        // Man bun — hair swept back into a smooth cap, gathered into a knot
        // that sits proud of the crown above a small tie band.
        draw
          .path(
            `M${cx - rx},${cy - 5} Q${cx - rx + 1},${topY + 1} ${cx},${topY} Q${cx + rx - 1},${topY + 1} ${cx + rx},${cy - 5} Q${cx + rx},${cy - 13} ${cx},${cy - 15} Q${cx - rx},${cy - 13} ${cx - rx},${cy - 5} Z`,
          )
          .fill(hair);
        for (let i = 0; i < 4; i++) {
          draw
            .path(
              `M${cx - rx + 3 + i * 2.5},${cy - 6} Q${cx - 4 + i * 2},${topY + 3} ${cx + 2 + i * 1.5},${topY + 1}`,
            )
            .fill("none")
            .stroke({ color: hL, width: 0.8, opacity: 0.35, linecap: "round" });
        }
        draw
          .rect(9, 2.6)
          .center(cx, topY + 2)
          .fill(this.shade(hair, -20))
          .opacity(0.75)
          .radius(1);
        draw.circle(11).center(cx, topY - 3).fill(hair);
        draw
          .circle(11)
          .center(cx, topY - 3)
          .fill("none")
          .stroke({ color: this.shade(hair, -14), width: 1, opacity: 0.5 });
        draw
          .ellipse(5, 3.4)
          .center(cx - 2.5, topY - 5)
          .fill(hL)
          .opacity(0.4);
        break;
      }
      case "dreads": {
        // Dreadlocks — a hair cap with thick, rounded locs framing the face,
        // each loc a round-capped strand plus textured segment circles.
        draw
          .path(
            `M${cx - rx},${cy - 5} Q${cx - rx + 2},${topY - 3} ${cx},${topY - 4} Q${cx + rx - 2},${topY - 3} ${cx + rx},${cy - 5} Q${cx + rx},${cy - 14} ${cx},${topY - 5} Q${cx - rx},${cy - 14} ${cx - rx},${cy - 5} Z`,
          )
          .fill(hair);
        const locs = [
          [cx - rx - 2, cy - 5, cy + ry - 7],
          [cx - rx + 1, cy - 8, cy + ry - 1],
          [cx - rx + 4, cy - 9, cy + ry + 4],
          [cx + rx + 2, cy - 5, cy + ry - 7],
          [cx + rx - 1, cy - 8, cy + ry - 1],
          [cx + rx - 4, cy - 9, cy + ry + 4],
        ];
        locs.forEach(([lx, y0, y1]) => {
          draw
            .line(lx, y0, lx, y1)
            .stroke({ color: hair, width: 3.8, linecap: "round" });
          for (let s = y0 + 2; s <= y1; s += 3.4) {
            draw.circle(4).center(lx, s).fill(hair);
          }
          for (let s = y0 + 3.7; s <= y1; s += 3.4) {
            draw
              .circle(4)
              .center(lx, s)
              .fill("none")
              .stroke({ color: this.shade(hair, -16), width: 0.6, opacity: 0.4 });
          }
        });
        draw
          .ellipse(11, 7)
          .center(cx - 4, topY)
          .fill(hL)
          .opacity(0.22);
        break;
      }
      case "bald":
      default: {
        draw
          .ellipse(rx * 2, 18)
          .center(cx, topY + 7)
          .fill(hair)
          .opacity(0.09);
        break;
      }
    }

    // Receding hairline — skin-toned wedges carve back the temples as a
    // balding-prone player nears his bald age (drawn over the finished
    // hair). Once recede hits 1 the style above already switched to bald.
    if (fx.recede > 0 && fx.recede < 1) {
      const sk = avatar.skin;
      const r = fx.recede;
      const w = 4 + 9 * r; // wedge width along the hairline
      const h = 8 + 11 * r; // wedge depth down the temple
      const ty = topY - 4;
      draw
        .path(
          `M${cx - rx + 1},${ty} L${cx - rx + 1 + w},${ty} Q${cx - rx + 3},${ty + h * 0.55} ${cx - rx + 1},${ty + h} Z`,
        )
        .fill(sk);
      draw
        .path(
          `M${cx + rx - 1},${ty} L${cx + rx - 1 - w},${ty} Q${cx + rx - 3},${ty + h * 0.55} ${cx + rx - 1},${ty + h} Z`,
        )
        .fill(sk);
    }
  }
}

class CrestGenerator {
  // Seeded RNG shared with AvatarGenerator — lives in random.js.
  static _rng(seed) {
    return Random.seeded(seed);
  }

  static _lum(hex) {
    const n = parseInt(hex.replace("#", ""), 16);
    return (
      ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114
    );
  }

  // Pick a heraldic emblem for this crest from a keyword match in the team
  // name; falls back to a seeded random from the full catalogue.
  static _pickEmblem(seed, name) {
    const l = (name || "").toLowerCase();
    const map = [
      ["lion", "lion"], ["tiger", "lion"], ["leopard", "lion"], ["panther", "lion"],
      ["eagle", "eagle"], ["falcon", "eagle"], ["hawk", "eagle"], ["raven", "eagle"],
      ["wolf", "wolf"], ["wolves", "wolf"], ["fox", "wolf"], ["hound", "wolf"],
      ["dragon", "dragon"], ["serpent", "dragon"], ["viper", "dragon"],
      ["fire", "phoenix"], ["thunder", "phoenix"], ["storm", "phoenix"],
      ["flame", "phoenix"], ["phoenix", "phoenix"],
      ["rose", "rose"], ["bloom", "rose"],
      ["knight", "crown"], ["royal", "crown"], ["king", "crown"],
      ["noble", "crown"], ["victoria", "crown"], ["crown", "crown"],
      ["saint", "fleur"], ["city", "fleur"], ["albion", "fleur"],
      ["star", "star"], ["comet", "star"], ["united", "star"],
    ];
    for (const [kw, em] of map) if (l.includes(kw)) return em;
    const all = ["lion", "eagle", "wolf", "dragon", "phoenix", "rose", "fleur", "crown", "star"];
    return all[Math.floor(this._rng(seed + 700)() * all.length)];
  }

  // Emblem artwork — a bold silhouette in `F`, with `D`-coloured cut-outs for
  // small details (eyes, jewels). Each emblem is centred near (50, 24) so it
  // sits cleanly inside the crest's chief band.
  static _emblem(kind, F, D) {
    const f = (n) => n.toFixed(1);
    const E = {
      star: `<polygon points="50,9 53.5,19.2 64.3,19.4 55.7,25.9 58.8,36.1 50,30 41.2,36.1 44.3,25.9 35.7,19.4 46.5,19.2" fill="${F}"/>`,
      crown: `<g fill="${F}"><path d="M37,32 L37,22.5 L43,27 L50,15.5 L57,27 L63,22.5 L63,32 Z"/><rect x="35.5" y="31.5" width="29" height="5.2" rx="1.3"/><circle cx="50" cy="14.6" r="2.3"/><circle cx="37" cy="22" r="1.9"/><circle cx="63" cy="22" r="1.9"/></g><circle cx="43" cy="34.1" r="1.5" fill="${D}"/><circle cx="50" cy="34.1" r="1.5" fill="${D}"/><circle cx="57" cy="34.1" r="1.5" fill="${D}"/>`,
      fleur: `<g fill="${F}"><path d="M50,9 C45.5,16 46.5,26 50,30.5 C53.5,26 54.5,16 50,9 Z"/><path d="M49,24.5 C41.5,21 37.5,28.5 41,34 C45.5,33 48.8,29.5 49,24.5 Z"/><path d="M51,24.5 C58.5,21 62.5,28.5 59,34 C54.5,33 51.2,29.5 51,24.5 Z"/><rect x="41" y="29" width="18" height="3.4" rx="1.6"/><path d="M45.5,32 C46.5,38.5 53.5,38.5 54.5,32 Z"/></g>`,
      wolf: `<polygon points="38,12.5 44.5,22 47.5,21 50,22.4 52.5,21 55.5,22 62,12.5 60,26 54,35 50,38.5 46,35 40,26" fill="${F}"/><circle cx="45.5" cy="24.5" r="1.5" fill="${D}"/><circle cx="54.5" cy="24.5" r="1.5" fill="${D}"/><polygon points="47.5,31 52.5,31 50,34.5" fill="${D}"/>`,
      eagle: `<g fill="${F}"><circle cx="50" cy="11.5" r="2.7"/><polygon points="50,11 53.6,12.8 50,14.6"/><path d="M49,16 L51,30 L46,29 Z M51,16 L49,30 L54,29 Z"/><path d="M49,16.5 C42,11 34,11.5 29.5,18 C32.5,17.2 34.5,18.2 34,21 C36.6,20 38.8,21.2 38.2,24 C41,23 43.5,24 43.5,26.5 C46.5,24.5 48.6,21 49,17.5 Z"/><path d="M51,16.5 C58,11 66,11.5 70.5,18 C67.5,17.2 65.5,18.2 66,21 C63.4,20 61.2,21.2 61.8,24 C59,23 56.5,24 56.5,26.5 C53.5,24.5 51.4,21 51,17.5 Z"/><polygon points="45.5,30 50,42 54.5,30 52,31 50,29 48,31"/></g>`,
      phoenix: `<g fill="${F}"><circle cx="50" cy="13" r="2.4"/><polygon points="50,9 51.6,12 48.4,12"/><path d="M49,17 L51,30 L47,29 Z M51,17 L49,30 L53,29 Z"/><path d="M49,18 C44,12 41,6 37.5,5 C39,10 38,16 41.5,21 C44,19.5 47,19.5 49,19 Z"/><path d="M51,18 C56,12 59,6 62.5,5 C61,10 62,16 58.5,21 C56,19.5 53,19.5 51,19 Z"/><polygon points="44.5,30 43,42 47,33 50,43.5 53,33 57,42 55.5,30"/></g>`,
      dragon: `<g fill="${F}"><path d="M45,15 C40.5,10.5 36,9.5 32.5,11 C36.5,12.5 39.5,15.5 43,19 Z"/><path d="M55,15 C59.5,10.5 64,9.5 67.5,11 C63.5,12.5 60.5,15.5 57,19 Z"/><polygon points="43,17 39.5,24 43,31.5 50,38.5 57,31.5 60.5,24 57,17 50,20.5"/></g><circle cx="45.5" cy="24" r="1.7" fill="${D}"/><circle cx="54.5" cy="24" r="1.7" fill="${D}"/><circle cx="45.5" cy="24" r="0.7" fill="${F}"/><circle cx="54.5" cy="24" r="0.7" fill="${F}"/><circle cx="48" cy="32.5" r="1" fill="${D}"/><circle cx="52" cy="32.5" r="1" fill="${D}"/>`,
    };
    if (E[kind]) return E[kind];
    if (kind === "rose") {
      let s = `<g fill="${F}">`;
      for (let k = 0; k < 5; k++) {
        const a = ((-90 + k * 72) * Math.PI) / 180;
        const dx = Math.cos(a), dy = Math.sin(a), px = -dy, py = dx;
        const tx = 50 + 13.5 * dx, ty = 24 + 13.5 * dy;
        const mx = 50 + 6.5 * dx, my = 24 + 6.5 * dy;
        s += `<path d="M50,24 Q${f(mx + 5.6 * px)},${f(my + 5.6 * py)} ${f(tx)},${f(ty)} Q${f(mx - 5.6 * px)},${f(my - 5.6 * py)} 50,24 Z"/>`;
      }
      return s + `</g><circle cx="50" cy="24" r="4.8" fill="${D}"/><circle cx="50" cy="24" r="2.1" fill="${F}"/>`;
    }
    // lion — fluffy maned head + cat face
    const N = 8, cx = 50, cy = 23.5, tip = [], ctl = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * 2 * Math.PI - Math.PI / 2;
      tip.push([cx + 14 * Math.cos(a), cy + 14 * Math.sin(a)]);
      const a2 = a + Math.PI / N;
      ctl.push([cx + 8.6 * Math.cos(a2), cy + 8.6 * Math.sin(a2)]);
    }
    let mane = "M" + f(tip[0][0]) + "," + f(tip[0][1]);
    for (let i = 0; i < N; i++) {
      const t = tip[(i + 1) % N];
      mane += " Q" + f(ctl[i][0]) + "," + f(ctl[i][1]) + " " + f(t[0]) + "," + f(t[1]);
    }
    mane += " Z";
    return `<g fill="${F}"><circle cx="42" cy="14" r="3.3"/><circle cx="58" cy="14" r="3.3"/><path d="${mane}"/></g><ellipse cx="50" cy="24.5" rx="8.4" ry="9" fill="${D}"/><g fill="${F}"><circle cx="46.2" cy="22" r="1.7"/><circle cx="53.8" cy="22" r="1.7"/><path d="M47,26.4 L53,26.4 L50,29.4 Z"/><path d="M50,29.4 Q47.6,32 45,30.8 M50,29.4 Q52.4,32 55,30.8" fill="none" stroke="${F}" stroke-width="1.1" stroke-linecap="round"/></g>`;
  }

  static generateName(seed) {
    const rng = this._rng(seed);
    const adjs = [
      "Royal",
      "Athletic",
      "Sporting",
      "Golden",
      "Iron",
      "Thunder",
      "Storm",
      "Noble",
      "Swift",
      "Fire",
      "Red",
      "Blue",
      "Black",
      "Brave",
      "United",
    ];
    const nouns = [
      "Lions",
      "Eagles",
      "Tigers",
      "Wolves",
      "Falcons",
      "Dragons",
      "Knights",
      "Rovers",
      "Rangers",
      "Wanderers",
      "Albion",
      "Dynamo",
      "City",
      "Victoria",
      "Strikers",
    ];
    const sfxs = ["FC", "AFC", "SC", "CF", ""];
    const adj = adjs[Math.floor(rng() * adjs.length)];
    const noun = nouns[Math.floor(rng() * nouns.length)];
    const sfx = sfxs[Math.floor(rng() * sfxs.length)];
    return (sfx ? `${adj} ${noun} ${sfx}` : `${adj} ${noun}`).trim();
  }

  static generateSVG(seed, primaryColor, size = 70) {
    const rng = this._rng(seed + 500);
    const h = Math.round(size * 1.2);
    const light = this._lum(primaryColor) > 148;
    const ink = "#15182b";
    const metal = rng() < 0.62 ? "#F2C84B" : "#CBD0DA";
    const sec = light ? ink : "#FFFFFF";
    // The chief contrasts with the shield so it always reads as a band; the
    // emblem in turn contrasts with the chief; the initials carry an
    // opposite-colour halo so they stay legible on any shield colour.
    const chiefColor = light ? ink : metal;
    const emblemColor = light ? metal : ink;
    const initFill = light ? ink : metal;
    const initStroke = light ? metal : ink;
    // Crest silhouettes — a mix of shields and other badge shapes. `sh` is
    // the outline, `ch` the top "chief" band as an explicit path (no clipping
    // needed), `mid` the chief's bottom-edge x-range.
    const shapes = [
      // pointed shield
      { sh: "M50,6 L94,20 L94,74 Q94,107 50,117 Q6,107 6,74 L6,20 Z",
        ch: "M50,6 L94,20 L94,44 L6,44 L6,20 Z", mid: [6, 94] },
      // flat-topped rounded shield
      { sh: "M17,9 Q17,6 23,6 L77,6 Q83,6 83,9 L83,74 Q83,104 50,117 Q17,104 17,74 Z",
        ch: "M17,9 Q17,6 23,6 L77,6 Q83,6 83,9 L83,44 L17,44 Z", mid: [17, 83] },
      // curved-top shield
      { sh: "M9,15 Q50,5 91,15 L91,72 Q91,103 50,118 Q9,103 9,72 Z",
        ch: "M9,15 Q50,5 91,15 L91,44 L9,44 Z", mid: [9, 91] },
      // circular roundel
      { sh: "M50,12 A46,46 0 1 1 50,104 A46,46 0 1 1 50,12 Z",
        ch: "M6.2,44 A46,46 0 0 1 93.8,44 Z", mid: [6.2, 93.8] },
      // rounded-rectangle badge
      { sh: "M24,8 L76,8 Q90,8 90,22 L90,100 Q90,114 76,114 L24,114 Q10,114 10,100 L10,22 Q10,8 24,8 Z",
        ch: "M24,8 L76,8 Q90,8 90,22 L90,44 L10,44 L10,22 Q10,8 24,8 Z", mid: [10, 90] },
      // octagon
      { sh: "M30,10 L70,10 L92,32 L92,92 L70,114 L30,114 L8,92 L8,32 Z",
        ch: "M30,10 L70,10 L92,32 L92,44 L8,44 L8,32 Z", mid: [8, 92] },
    ];
    const shapeIdx = Math.floor(rng() * shapes.length);
    const S = shapes[shapeIdx];
    const designs = [
      "halves", "quarters", "stripes", "chevron", "diagonal", "cross", "plain",
    ];
    const design = designs[Math.floor(rng() * designs.length)];
    const name = this.generateName(seed);
    // Initials from the meaningful words only — drop the FC/AFC/SC/CF suffix.
    const SFX = { FC: 1, AFC: 1, SC: 1, CF: 1 };
    const initials = name
      .split(" ")
      .filter((w) => !SFX[w])
      .map((w) => w[0])
      .join("")
      .slice(0, 3);
    // Deterministic id — the same seed always yields identical markup.
    const uid = `cr${seed}s${shapeIdx}`;
    let s = `<svg width="${size}" height="${h}" viewBox="0 0 100 120" xmlns="http://www.w3.org/2000/svg">`;
    s += `<defs><clipPath id="${uid}"><path d="${S.sh}"/></clipPath></defs>`;
    // Soft shadow — two stepped offset copies.
    s += `<path d="${S.sh}" fill="rgba(0,0,0,0.13)" transform="translate(2.4,3)"/>`;
    s += `<path d="${S.sh}" fill="rgba(0,0,0,0.16)" transform="translate(1.1,1.6)"/>`;
    // Shield body.
    s += `<path d="${S.sh}" fill="${primaryColor}"/>`;
    // Secondary-colour pattern, clipped to the shield outline.
    s += `<g clip-path="url(#${uid})">`;
    if (design === "halves")
      s += `<rect x="50" y="0" width="50" height="120" fill="${sec}" opacity="0.85"/>`;
    else if (design === "quarters")
      s += `<rect x="50" y="0" width="50" height="62" fill="${sec}" opacity="0.85"/><rect x="0" y="62" width="50" height="58" fill="${sec}" opacity="0.85"/>`;
    else if (design === "stripes")
      s += `<rect x="20" y="0" width="20" height="120" fill="${sec}" opacity="0.85"/><rect x="60" y="0" width="20" height="120" fill="${sec}" opacity="0.85"/>`;
    else if (design === "chevron")
      s += `<polygon points="0,58 50,92 100,58 100,78 50,112 0,78" fill="${sec}" opacity="0.85"/>`;
    else if (design === "diagonal")
      s += `<polygon points="0,40 70,40 100,75 100,120 30,120 0,85" fill="${sec}" opacity="0.72"/>`;
    else if (design === "cross")
      s += `<rect x="42" y="44" width="16" height="76" fill="${sec}" opacity="0.8"/><rect x="0" y="70" width="100" height="16" fill="${sec}" opacity="0.8"/>`;
    s += `</g>`;
    // Chief band (explicit path — no clip) + divider line.
    s += `<path d="${S.ch}" fill="${chiefColor}"/>`;
    s += `<line x1="${S.mid[0]}" y1="44" x2="${S.mid[1]}" y2="44" stroke="${emblemColor}" stroke-width="1.6"/>`;
    // Emblem in the chief.
    s += this._emblem(this._pickEmblem(seed, name), emblemColor, chiefColor);
    // Initials on the lower shield.
    const fs = initials.length <= 2 ? 30 : 22;
    s += `<text x="50" y="83" text-anchor="middle" dominant-baseline="middle" font-family="Arial Black,Arial" font-weight="900" font-size="${fs}" fill="${initFill}" stroke="${initStroke}" stroke-width="3" paint-order="stroke" stroke-linejoin="round">${initials}</text>`;
    // Border — a dark keyline under a metal stroke so it reads on any colour.
    s += `<path d="${S.sh}" fill="none" stroke="${ink}" stroke-width="5"/>`;
    s += `<path d="${S.sh}" fill="none" stroke="${metal}" stroke-width="2.6"/>`;
    s += `</svg>`;
    return s;
  }
}

// Pull NATIONS + NATION_CODE_TO_NAME out of the SEED_DATA bundle
// populated by seed-data.js. The bundle is exposed on `window` by
// seed-data.js (wrapped in an IIFE so its internal `const NATIONS` /
// `const NATION_CODE_TO_NAME` don't collide with these locals).
// Fallback to safe defaults when the file isn't loaded — keeps the
// classes parseable in test harnesses that mock SEED_DATA.
const NATIONS =
  (typeof SEED_DATA !== "undefined" && SEED_DATA.NATIONS) || [];
const NATION_CODE_TO_NAME =
  (typeof SEED_DATA !== "undefined" && SEED_DATA.NATION_CODE_TO_NAME) || {};

const _nationsTotal = NATIONS.reduce((s, n) => s + n.weight, 0);
function pickNation() {
  let r = Math.random() * _nationsTotal;
  for (const n of NATIONS) {
    r -= n.weight;
    if (r <= 0) return n;
  }
  return NATIONS[0];
}

function nationForCode(code) {
  if (!code) return null;
  const name = NATION_CODE_TO_NAME[code];
  if (!name) return null;
  return NATIONS.find((n) => n.name === name) || null;
}

// ============================================================================
// GLOBAL_NATIONS HYDRATION
// ============================================================================
// Build GLOBAL_NATIONS array from FIFA rankings + SEED_DATA
// Caches the hydrated result globally so subsequent lookups are fast
let GLOBAL_NATIONS = null;

function hydrateGlobalNations(fifarankings) {
  if (!Array.isArray(fifarankings) || GLOBAL_NATIONS) return GLOBAL_NATIONS;

  GLOBAL_NATIONS = fifarankings.map(rawNation => {
    const code = rawNation.code || '';
    const name = rawNation.country || rawNation.name || '';
    const flag = rawNation.flag || '🏳️';
    const confederation = rawNation.confederation || 'UNKNOWN';

    // Try Tier 1 first
    let tierData = (typeof SEED_DATA !== 'undefined' && SEED_DATA.NATIONS)
      ? SEED_DATA.NATIONS.find(n => n.name === name)
      : null;

    // Generate from regional seeds if Tier 1 doesn't have it
    if (!tierData && typeof SEED_DATA !== 'undefined' && SEED_DATA.generateNationFromSeed) {
      tierData = SEED_DATA.generateNationFromSeed(code, name, confederation);
    }

    // Fallback to generic names if everything else fails
    if (!tierData) {
      tierData = {
        first: ['Player'],
        last: ['Unknown']
      };
    }

    // Generate synthetic cities: Capital + 10 district cities
    const cities = [
      { name: `${name} Capital`, x: 50, y: 10 },
      ...Array.from({ length: 10 }, (_, i) => ({
        name: `${name} City ${i + 1}`,
        x: 20 + (i % 5) * 16,
        y: 20 + Math.floor(i / 5) * 35
      }))
    ];

    return {
      code,
      name,
      flag,
      confederation,
      leagueName: `${name} Professional League`,
      leagueStart: { month: 8, day: 1 }, // Default Aug 1
      first: tierData.first || [],
      last: tierData.last || [],
      middle: tierData.middle || [],
      middleProb: tierData.middleProb || 0.2,
      cities,
      outline: null // No stylized maps for non-SEA nations
    };
  });

  return GLOBAL_NATIONS;
}

function getNationByCode(code) {
  if (!code) return null;

  // First check SEA_NATIONS for backward compat (stores 2-letter codes)
  if (typeof SEA_NATIONS !== 'undefined') {
    const seaNation = SEA_NATIONS.find(n => n.code === code);
    if (seaNation) return seaNation;
  }

  // Then check GLOBAL_NATIONS (stores 3-letter FIFA codes)
  if (GLOBAL_NATIONS) {
    return GLOBAL_NATIONS.find(n => n.code === code);
  }

  // Fallback: try to generate from seed data using FIFA code
  if (typeof SEED_DATA !== 'undefined' && SEED_DATA.NATION_CODE_TO_NAME) {
    const name = SEED_DATA.NATION_CODE_TO_NAME[code];
    if (name && typeof SEED_DATA !== 'undefined' && SEED_DATA.NATIONS) {
      return SEED_DATA.NATIONS.find(n => n.name === name) || null;
    }
  }

  return null;
}

class Team {
  // Import from seed-data.js: Expected position for each starting-XI slot in each formation.
  static SLOT_POSITIONS =
    typeof SEED_DATA !== "undefined" && SEED_DATA.SLOT_POSITIONS
      ? SEED_DATA.SLOT_POSITIONS
      : {
          442: [
            "GK",
            "LB",
            "CB",
            "CB",
            "RB",
            "LM",
            "CM",
            "CM",
            "RM",
            "ST",
            "ST",
          ],
          433: [
            "GK",
            "LB",
            "CB",
            "CB",
            "RB",
            "CDM",
            "CM",
            "CM",
            "LW",
            "ST",
            "RW",
          ],
          451: [
            "GK",
            "LB",
            "CB",
            "CB",
            "RB",
            "LM",
            "CDM",
            "CAM",
            "CM",
            "RM",
            "ST",
          ],
          532: [
            "GK",
            "LWB",
            "CB",
            "CB",
            "CB",
            "RWB",
            "CDM",
            "CAM",
            "CM",
            "ST",
            "ST",
          ],
          541: [
            "GK",
            "LWB",
            "CB",
            "CB",
            "CB",
            "RWB",
            "LM",
            "CM",
            "CM",
            "RM",
            "ST",
          ],
          352: [
            "GK",
            "CB",
            "CB",
            "CB",
            "LWB",
            "CDM",
            "CAM",
            "CM",
            "RWB",
            "ST",
            "ST",
          ],
          343: [
            "GK",
            "CB",
            "CB",
            "CB",
            "LM",
            "CDM",
            "CM",
            "RM",
            "LW",
            "ST",
            "RW",
          ],
        };

  // Import from seed-data.js: Per-position weighted candidate pool for position flexibility.
  static POSITION_SECONDARY_POOL =
    typeof SEED_DATA !== "undefined" && SEED_DATA.POSITION_SECONDARY_POOL
      ? SEED_DATA.POSITION_SECONDARY_POOL
      : {
          GK: [],
          CB: [],
          CDM: [],
          LB: [],
          RB: [],
          LWB: [],
          RWB: [],
          CM: [],
          CAM: [],
          LM: [],
          RM: [],
          LW: [],
          RW: [],
          ST: [],
          CF: [],
        };

  // Pick 0-3 secondary positions using a weighted-without-
  // replacement sample. Distribution shape matches real squads:
  // very few specialists (0 secondaries), most players cover 2
  // adjacent roles, some genuinely versatile players cover 3.
  static randomSecondaries(naturalPos) {
    const pool = Team.POSITION_SECONDARY_POOL[naturalPos] || [];
    if (!pool.length) return [];
    // Roll the secondary count: 0-3 per real-world shape.
    const r = Math.random();
    const count = r < 0.05 ? 0 : r < 0.2 ? 1 : r < 0.75 ? 2 : 3;
    if (!count) return [];

    const remaining = pool.map((c) => ({ ...c }));
    const picks = [];
    for (let i = 0; i < count && remaining.length; i++) {
      const total = remaining.reduce((s, c) => s + c.w, 0);
      if (total <= 0) break;
      let pick = Math.random() * total;
      let idx = remaining.length - 1;
      for (let j = 0; j < remaining.length; j++) {
        pick -= remaining[j].w;
        if (pick <= 0) {
          idx = j;
          break;
        }
      }
      picks.push(remaining[idx].pos);
      remaining.splice(idx, 1);
    }
    return picks;
  }

  // Realistic age distribution — Normal(25, 4), clamped to a professional career range.
  static randomAge() {
    return Random.gaussianInt(25, 4, 17, 38);
  }

  // CM 01/02-style banded age distribution. Same mean as randomAge
  // but with explicit bands so the squad has plausible numbers of
  // teen prospects, prime-age starters, and veterans rather than
  // a flat gaussian smear.
  //   ~10 % 16-18  (academy / first-year pro)
  //   ~22 % 19-22  (developing — broken-in but improving)
  //   ~40 % 23-27  (prime)
  //   ~18 % 28-31  (peak experience)
  //   ~9  % 32-35  (veterans)
  //   ~1  % 36-38  (last-stand)
  static weightedAge() {
    const r = Math.random();
    if (r < 0.1) return Random.gaussianInt(17, 1, 16, 18);
    if (r < 0.32) return Random.gaussianInt(21, 1, 19, 22);
    if (r < 0.72) return Random.gaussianInt(25, 1, 23, 27);
    if (r < 0.9) return Random.gaussianInt(30, 1, 28, 31);
    if (r < 0.99) return Random.gaussianInt(33, 1, 32, 35);
    return Random.gaussianInt(36, 1, 36, 38);
  }

  // Age-driven shift on top of the seed shift. Under-21s play
  // below their attribute ceiling (raw, still learning); 23-27 is
  // peak; 32+ start to decline. Subtracted from qualityShift so a
  // 17-year-old at "elite" comes out around "national" tier and
  // a 33-year-old elite drops a half-tier.
  static ageHandicap(age) {
    if (age <= 17) return -10;
    if (age === 18) return -7;
    if (age <= 20) return -4;
    if (age <= 22) return -2;
    if (age <= 27) return 0;
    if (age <= 29) return -1;
    if (age <= 31) return -3;
    if (age <= 33) return -6;
    return -10;
  }

  // CM-style club reputation tilt (added to the seed shift). Top-rep
  // clubs at the same nation tier produce visibly better squads
  // than relegation-fodder clubs — without this, Man Utd ghosts and
  // Stockport ghosts come out identical.
  //   5 → +8   (top of the world)
  //   4 → +4   (continental contenders)
  //   3 →  0   (league regulars — neutral)
  //   2 → -4   (lower-mid table)
  //   1 → -8   (relegation candidates)
  static repShift(reputation) {
    return { 5: 8, 4: 4, 3: 0, 2: -4, 1: -8 }[reputation] ?? 0;
  }

  // Roster size depends on club reputation × nation FIFA tier.
  // France, Spain, England → rep-5 clubs field full 22-man squads;
  // amateur-nation rep-1 clubs only register 1-3 named players (matching
  // real-life "village clubs in micro-nations").
  // Used by createWorldClubRoster to scale TOTAL_SQUAD and starCount.
  static targetSquadSize(reputation, nationRank) {
    // Base size by club reputation (5 → ~22, 1 → ~7).
    const baseByRep = { 5: 22, 4: 19, 3: 16, 2: 12, 1: 7 };
    const base = baseByRep[reputation] || 14;

    // Nation-rank multiplier — strong national leagues field full
    // squads, weaker leagues are scrappy. Tiered to match the FIFA
    // ranking bands used elsewhere in the engine.
    let mul;
    if (nationRank == null) mul = 0.7;
    else if (nationRank <= 6)   mul = 1.00; // worldclass — France, Brazil, Spain
    else if (nationRank <= 18)  mul = 0.95; // elite
    else if (nationRank <= 40)  mul = 0.85; // national
    else if (nationRank <= 80)  mul = 0.65; // professional
    else if (nationRank <= 130) mul = 0.40; // semipro
    else                        mul = 0.18; // amateur

    return Math.max(1, Math.round(base * mul));
  }

  // Hidden Potential Ability (CM 01/02 PA). A teenager's PA can
  // exceed their current overall by 10-20; a 25-year-old is at or
  // near their ceiling; a 30+ player has no more growth runway.
  // The variance widens for younger players (some "wonderkids"
  // jump straight to world-class, most plateau a level above
  // current ability).
  static computePotential(age, overall) {
    if (age <= 18)
      return Math.min(99, overall + Random.gaussianInt(12, 4, 4, 24));
    if (age <= 21)
      return Math.min(99, overall + Random.gaussianInt(7, 3, 1, 14));
    if (age <= 24)
      return Math.min(99, overall + Random.gaussianInt(3, 2, 0, 8));
    if (age <= 28)
      return Math.min(99, overall + Random.gaussianInt(1, 1, 0, 3));
    return overall; // 29+ : no growth runway
  }

  // ─── Season-end progression (CM 03/04-style growth + decline) ───
  // Year-on-year change to a player's `overall`, driven by the gap
  // between their current and potential ability and their age band.
  //   ≤19 / gap>0 : ~30% of remaining gap (fast teen growth)
  //   ≤22 / gap>0 : ~20%
  //   ≤25 / gap>0 : ~10%
  //   26-29       : flat (peak)
  //   30-32       : −1 to −2 (slow decline)
  //   33-35       : −2 to −4
  //   36+         : −3 to −6 (accelerating drop-off)
  // Growth never overshoots `potential`; decline floors at 1.
  static _seasonGrowthDelta(player) {
    const age = player.age || 25;
    const ovr = Math.round(player.overall || 60);
    const pot = Math.round(player.potential || ovr);
    const gap = pot - ovr;
    const noise = () => Math.round(Math.random() * 2 - 1);
    let delta = 0;
    if (age <= 19 && gap > 0) delta = Math.round(gap * 0.3) + noise();
    else if (age <= 22 && gap > 0) delta = Math.round(gap * 0.2) + noise();
    else if (age <= 25 && gap > 0) delta = Math.round(gap * 0.1);
    else if (age <= 29) delta = 0;
    else if (age <= 32) delta = -1 - Math.floor(Math.random() * 2);
    else if (age <= 35) delta = -2 - Math.floor(Math.random() * 3);
    else delta = -3 - Math.floor(Math.random() * 4);
    if (delta > 0 && ovr + delta > pot) delta = pot - ovr;
    return delta;
  }

  // Apply one season of progression to a player: age +1, attributes
  // shifted by `delta`, overall recomputed from updated attributes
  // for consistency. Returns { delta, oldOverall, newOverall } —
  // delta may differ from _seasonGrowthDelta after computeOverall's
  // weight-averaging, which is exactly what we want surfaced to the
  // UI ("rated +3" reflects the actual visible change, not intent).
  //
  // Decline regime preferentially drains physical attributes (pace,
  // stamina, agility, jumping) since those fall first in real-world
  // footballers. Mental attributes (positioning, anticipation,
  // composure) decline slower — a 36-year-old midfielder loses
  // pace but keeps his reading of the game. Growth is spread evenly
  // across all attributes.
  static applySeasonProgression(player) {
    if (!player) return { delta: 0, oldOverall: 0, newOverall: 0 };
    const oldOverall = Math.round(player.overall || 60);
    let delta = Team._seasonGrowthDelta(player);
    player.age = Math.max(1, (player.age || 25) + 1);
    // Keep the avatar's age in sync so it greys / recedes over the career.
    if (player.avatar) player.avatar.age = player.age;

    // Training intensity scales the delta — only growing players
    // benefit from heavy work, but declining players also age
    // harder under heavy intensity (more wear). Light intensity
    // halves both effects.
    const training = player.training || {
      focus: "general",
      intensity: "standard",
    };
    const intensityMult = { light: 0.7, standard: 1.0, heavy: 1.5 }[
      training.intensity
    ] || 1.0;
    delta = Math.round(delta * intensityMult);

    if (delta === 0) return { delta: 0, oldOverall, newOverall: oldOverall };

    const PHYSICAL = new Set([
      "pace",
      "acceleration",
      "agility",
      "stamina",
      "jumping",
      "balance",
      "strength",
    ]);
    const TECHNICAL = new Set([
      "passing",
      "shooting",
      "finishing",
      "longShots",
      "dribbling",
      "crossing",
      "firstTouch",
      "technique",
      "heading",
      "tackling",
      "marking",
    ]);
    const MENTAL = new Set([
      "positioning",
      "anticipation",
      "composure",
      "decisions",
      "concentration",
      "leadership",
      "vision",
      "teamwork",
      "determination",
      "workRate",
    ]);

    // Focus selects which attribute group catches the bigger share
    // of the growth delta. Non-focus attributes still move but at
    // a reduced rate. Decline regime ignores focus and always hits
    // physical first / mental last (CM-style natural ageing curve).
    const focus = training.focus || "general";
    const focusGroups = {
      general: null,
      physical: PHYSICAL,
      technical: TECHNICAL,
      mental: MENTAL,
    };
    const focusedSet = focusGroups[focus] || null;

    // Per-attribute adjustment.
    for (const k of Object.keys(player)) {
      const v = player[k];
      if (typeof v !== "number") continue;
      if (k === "overall" || k === "potential" || k === "age") continue;
      if (k === "naturalFitness" || k === "number" || k === "id") continue;
      let scale = 0.25;
      if (delta < 0) {
        // Decline regime — physical falls fast, mental holds.
        if (PHYSICAL.has(k)) scale = 0.5;
        else if (MENTAL.has(k)) scale = 0.12;
      } else if (focusedSet) {
        // Growth + focus: focused group gets the lion's share, the
        // rest grows at half the default rate so the manager's
        // schedule actually shows in the attribute spread.
        scale = focusedSet.has(k) ? 0.45 : 0.12;
      }
      const adj = delta * scale + (Math.random() - 0.5);
      const next = Math.max(1, Math.min(99, Math.round(v + adj)));
      player[k] = next;
    }

    // Heavy intensity occasionally bites — a small chance of a
    // pre-season knock that the user discovers when the calendar
    // ticks forward. Skipped if there's already an injury so we
    // don't stack damage.
    if (training.intensity === "heavy" && !player.injury) {
      if (Math.random() < 0.07) {
        player.injury = {
          severity: "minor",
          description: "pre-season strain",
          daysRemaining: 7 + Math.floor(Math.random() * 14),
          startDate: null,
        };
      }
    }

    // Recompute overall from updated attributes. For unknown
    // positions, fall back to `oldOverall + delta` clamped.
    if (player.position && typeof Team.computeOverall === "function") {
      player.overall = Math.round(Team.computeOverall(player.position, player));
    } else {
      player.overall = Math.max(1, Math.min(99, oldOverall + delta));
    }
    return {
      delta: player.overall - oldOverall,
      oldOverall,
      newOverall: player.overall,
    };
  }

  // Foot preference. Real-world distribution is roughly 75% right /
  // 18% left / 7% two-footed. Used by scenes that need to stand the
  // player on one side of the ball (e.g. free-kick positioning).
  static randomFoot() {
    const r = Math.random();
    if (r < 0.75) return "right";
    if (r < 0.93) return "left";
    return "both";
  }

  // ─── Kit colour helpers ─────────────────────────────────────────
  // Hex ⇆ HSL conversion (small, no dependency).
  static _hexToHsl(hex) {
    const m = (hex || "")
      .replace("#", "")
      .padStart(6, "0")
      .match(/(..)(..)(..)/);
    if (!m) return { h: 0, s: 1, l: 0.5 };
    const r = parseInt(m[1], 16) / 255,
      g = parseInt(m[2], 16) / 255,
      b = parseInt(m[3], 16) / 255;
    const mx = Math.max(r, g, b),
      mn = Math.min(r, g, b);
    let h = 0;
    const l = (mx + mn) / 2;
    const d = mx - mn;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (d !== 0) {
      if (mx === r) h = 60 * (((g - b) / d) % 6);
      else if (mx === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    if (h < 0) h += 360;
    return { h, s, l };
  }
  static _hslToHex(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0,
      g = 0,
      b = 0;
    if (h < 60) {
      r = c;
      g = x;
      b = 0;
    } else if (h < 120) {
      r = x;
      g = c;
      b = 0;
    } else if (h < 180) {
      r = 0;
      g = c;
      b = x;
    } else if (h < 240) {
      r = 0;
      g = x;
      b = c;
    } else if (h < 300) {
      r = x;
      g = 0;
      b = c;
    } else {
      r = c;
      g = 0;
      b = x;
    }
    const to = (v) =>
      Math.max(0, Math.min(255, Math.round((v + m) * 255)))
        .toString(16)
        .padStart(2, "0");
    return "#" + to(r) + to(g) + to(b);
  }
  // Derive a high-contrast away kit from the home colour.
  // Approach: rotate hue by 180° (complementary), keep saturation
  // strong, and flip lightness so a dark home → light away (and v.v.).
  // Steer clear of pitch-green hues (90°–150°).
  static computeAwayColor(homeHex) {
    const { h, l } = Team._hexToHsl(homeHex);
    let h2 = (h + 180) % 360;
    if (h2 >= 90 && h2 <= 150) h2 = (h2 + 60) % 360;
    const s2 = 0.85;
    const l2 = l < 0.45 ? 0.85 : l > 0.65 ? 0.18 : 0.22;
    return Team._hslToHex(h2, s2, l2);
  }
  // Two kits clash when they share roughly the same hue AND a similar
  // lightness — referees would force a kit change in real football.
  static colorsClash(hex1, hex2) {
    const a = Team._hexToHsl(hex1);
    const b = Team._hexToHsl(hex2);
    const dh = Math.abs(a.h - b.h);
    const hueDist = Math.min(dh, 360 - dh);
    const lDist = Math.abs(a.l - b.l);
    return hueDist < 35 && lDist < 0.25;
  }

  // Position-aware height (cm) using a Normal distribution per role profile.
  // GKs / CBs / target STs trend tall; wide midfielders / wingers trend shorter.
  static randomHeight(position) {
    const profile = {
      GK: { mean: 188, std: 5 },
      CB: { mean: 186, std: 5 },
      ST: { mean: 184, std: 6 },
      CF: { mean: 182, std: 6 },
      CDM: { mean: 182, std: 5 },
      CM: { mean: 180, std: 5 },
      LB: { mean: 178, std: 4 },
      RB: { mean: 178, std: 4 },
      LWB: { mean: 177, std: 4 },
      RWB: { mean: 177, std: 4 },
      CAM: { mean: 177, std: 5 },
      LM: { mean: 177, std: 5 },
      RM: { mean: 177, std: 5 },
      LW: { mean: 175, std: 5 },
      RW: { mean: 175, std: 5 },
    }[position] || { mean: 180, std: 5 };
    return Random.gaussianInt(profile.mean, profile.std, 160, 205);
  }

  // PES-style match-day morale (5 tiers). Bell-curve distribution biased toward 'normal'.
  // Order best → worst: top / good / normal / poor / terrible.
  static randomMorale() {
    const r = Math.random();
    if (r < 0.1) return "top"; // 10 %
    if (r < 0.32) return "good"; // 22 %
    if (r < 0.68) return "normal"; // 36 %
    if (r < 0.9) return "poor"; // 22 %
    return "terrible"; // 10 %
  }

  // CM 03/04-style individual player instructions, sensible defaults by position.
  // Mentality / Tackling / Passing default to 'default' meaning "follow team setting";
  // setting them to a concrete value overrides the team tactic for that player.
  static defaultInstructions(position) {
    const inst = {
      forwardRuns: "mixed", // often | mixed | rarely
      runWithBall: "mixed", // often | mixed | rarely
      longShots: "mixed", // often | mixed | rarely
      throughBalls: "mixed", // often | mixed | rarely
      crossBall: "mixed", // often | mixed | rarely (wide players)
      holdUpBall: "no", // yes | no (forwards)
      tightMarking: "no", // yes | no (defenders / midfielders)
      freeRole: "no", // yes | no
      arrow: null, // null | 8 compass directions
      // Per-player overrides of team tactics. 'default' = follow team.
      mentality: "default", // default | ultra-def | defensive | normal | attacking | gung-ho
      tackling: "default", // default | hard | normal | easy
      passing: "default", // default | direct | mixed | short
    };
    if (["ST", "CF"].includes(position)) {
      inst.forwardRuns = "often";
      inst.holdUpBall = "yes";
      inst.longShots = "often";
      inst.crossBall = "rarely";
    } else if (["LW", "RW"].includes(position)) {
      inst.forwardRuns = "often";
      inst.runWithBall = "often";
      inst.crossBall = "often";
    } else if (position === "CAM") {
      inst.forwardRuns = "often";
      inst.runWithBall = "often";
      inst.throughBalls = "often";
      inst.crossBall = "rarely";
    } else if (["LM", "RM"].includes(position)) {
      inst.runWithBall = "often";
      inst.crossBall = "often";
    } else if (["LWB", "RWB"].includes(position)) {
      inst.runWithBall = "often";
      inst.crossBall = "often";
      inst.tightMarking = "yes";
    } else if (position === "CM") {
      inst.throughBalls = "often";
    } else if (["LB", "RB"].includes(position)) {
      inst.forwardRuns = "rarely";
      inst.runWithBall = "rarely";
      inst.longShots = "rarely";
      inst.crossBall = "mixed";
      inst.tightMarking = "yes";
    } else if (["CB", "CDM"].includes(position)) {
      inst.forwardRuns = "rarely";
      inst.runWithBall = "rarely";
      inst.longShots = "rarely";
      inst.tightMarking = "yes";
    } else if (position === "GK") {
      inst.forwardRuns = "rarely";
      inst.runWithBall = "rarely";
      inst.longShots = "rarely";
    }
    return inst;
  }

  // Back-fill the new CM 03/04-style fitness fields on legacy player
  // objects loaded from storage:
  //   - `condition`      → defaults to 100 (assume fresh-ish on load)
  //   - `naturalFitness` → derived from `stamina` ±8 if missing
  // Older saves had a single `stamina` field that doubled as both the
  // attribute AND the live drained value, so any value < ~50 likely
  // represents end-of-match fatigue rather than a low attribute.
  // We clamp the imputed rating up to 60 in that case.
  static _migratePlayer(p) {
    if (!p) return p;
    if (typeof p.condition !== "number") p.condition = 100;
    if (typeof p.naturalFitness !== "number") {
      const stam = typeof p.stamina === "number" ? Math.max(60, p.stamina) : 75;
      const jitter = Math.floor((Math.random() - 0.5) * 16); // ±8
      p.naturalFitness = Math.max(40, Math.min(95, stam + jitter));
    }
    // If `stamina` looks like a drained value, push it back up to the
    // imputed rating so the attribute panel doesn't show a fatigued
    // player as having a 20 stamina rating forever.
    if (typeof p.stamina === "number" && p.stamina < 50) {
      p.stamina = Math.max(p.stamina, p.naturalFitness - 5);
    }
    // Personality system: back-fill on legacy saves, rehydrate the
    // class instance from its serialized POJO form on every load.
    if (typeof PlayerPersonality !== "undefined") {
      if (!p.personality) {
        p.personality = new PlayerPersonality(p.id, {});
      } else if (!(p.personality instanceof PlayerPersonality)) {
        p.personality = PlayerPersonality.deserialize(p.personality);
      }
    }
    // Numeric morale source-of-truth. Legacy saves only have the
    // tier string; derive an initial score from it so personality
    // events have something to operate on.
    if (typeof p.moraleScore !== "number") {
      p.moraleScore = Team.moraleScore(p.morale);
    }
    // Name display format — older saves don't have it; look up
    // by nationality, default to 'first_last'.
    if (typeof p.nameFormat !== "string") {
      // Try to find nation by name in both SEA_NATIONS and GLOBAL_NATIONS
      let n = null;
      if (typeof SEA_NATIONS !== "undefined") {
        n = SEA_NATIONS.find((nat) => nat.name === p.nationality);
      }
      if (!n && GLOBAL_NATIONS) {
        n = GLOBAL_NATIONS.find((nat) => nat.name === p.nationality);
      }
      p.nameFormat = n?.format || "first_last";
    }
    // Persistent injury / suspension fields — null on older saves.
    if (p.injury === undefined) p.injury = null;
    if (p.suspension === undefined) p.suspension = null;
    // Tier 3 stat fields — backfill 0 on older `career` objects
    // so summary readers don't need defensive `?? 0` everywhere.
    if (p.career) {
      [
        "tacklesAttempted",
        "foulsSuffered",
        "dribblesPast",
        "dribblesAttempted",
        "saves",
        "crosses",
        "crossesCompleted",
        "interceptions",
        "clearances",
        "aerialDuelsWon",
        "groundDuelsWon",
        "keyPasses",
        "freeKicksTaken",
        "cornersTaken",
        "distanceCovered",
      ].forEach((k) => {
        if (p.career[k] == null) p.career[k] = 0;
      });
    }
    // Back-fill middle name on legacy last_first players whose
    // saved name has only 2 words (older Vietnam data had no
    // `middle` pool — players were generated as "Last First"
    // instead of "Last Middle First").
    if (
      p.nameFormat === "last_first" &&
      typeof p.name === "string"
    ) {
      const parts = p.name.trim().split(/\s+/);
      if (parts.length === 2) {
        // Try to find nation by name in both SEA_NATIONS and GLOBAL_NATIONS
        let nat = null;
        if (typeof SEA_NATIONS !== "undefined") {
          nat = SEA_NATIONS.find((n) => n.name === p.nationality);
        }
        if (!nat && GLOBAL_NATIONS) {
          nat = GLOBAL_NATIONS.find((n) => n.name === p.nationality);
        }
        if (nat?.middle?.length) {
          const m = nat.middle[Math.floor(Math.random() * nat.middle.length)];
          p.name = `${parts[0]} ${m} ${parts[1]}`;
        }
      }
    }
    return p;
  }

  constructor(teamName, excludedColor = null, restored = null, opts = {}) {
    // Restore path — rehydrate from a snapshot produced by serialize().
    // Crest SVG is regenerated from the seed (don't store ~10KB of markup).
    if (restored) {
      this.teamName = restored.teamName;
      this.jerseyColor = restored.jerseyColor;
      this.homeColor = restored.homeColor || restored.jerseyColor;
      this.awayColor =
        restored.awayColor || Team.computeAwayColor(restored.jerseyColor);
      this.clubName = restored.clubName;
      this.crestSeed = restored.crestSeed;
      this.crestSVG = CrestGenerator.generateSVG(
        this.crestSeed,
        this.jerseyColor,
        70,
      );
      this.crestSVGSm = CrestGenerator.generateSVG(
        this.crestSeed,
        this.jerseyColor,
        44,
      );
      this.players = (
        Array.isArray(restored.players) ? restored.players : []
      ).map(Team._migratePlayer);
      this.homeNation = restored.homeNation || null;
      this.budget = restored.budget != null ? restored.budget : null;
      this.youthPlayers = Array.isArray(restored.youthPlayers)
        ? restored.youthPlayers
        : [];
      this.startingXI = [];
      this.bench = [];
      this.onField = [];
      // Stash the saved XI ids so the caller can re-seed the
      // starting lineup via setupSquadWithLineup() instead of
      // letting setupSquad re-pick from scratch. Without this,
      // every page refresh resurrected the greedy auto-XI, wiping
      // the user's hand-picked Tactics & XI selection — the visible
      // symptom was the Tactic view appearing "messed up" because
      // players, customPos drags, and instructions all referenced
      // the lineup the user had set, but the engine was now showing
      // a different greedy-picked 11.
      this._restoredLineup = Array.isArray(restored.lineup)
        ? restored.lineup.slice()
        : null;
      return;
    }

    // Fresh-generation path
    this.teamName = teamName;
    const jerseyColors = [
      "#FF0000",
      "#0000FF",
      "#FFFF00",
      "#FF6600",
      "#FF00FF",
      "#00FFFF",
      "#FF4444",
    ];
    const available = excludedColor
      ? jerseyColors.filter((c) => c !== excludedColor)
      : jerseyColors;
    this.jerseyColor = available[Math.floor(Math.random() * available.length)];
    this.homeColor = this.jerseyColor;
    this.awayColor = Team.computeAwayColor(this.jerseyColor);
    this.crestSeed = Math.floor(Math.random() * 99999);
    this.clubName = CrestGenerator.generateName(this.crestSeed);
    this.crestSVG = CrestGenerator.generateSVG(
      this.crestSeed,
      this.jerseyColor,
      70,
    );
    this.crestSVGSm = CrestGenerator.generateSVG(
      this.crestSeed,
      this.jerseyColor,
      44,
    );
    // Home nation drives the dominant nationality in the squad.
    // Budget drives both how many imports the club can afford and the
    // overall quality of the roster (richer clubs sign better players).
    this.homeNation = opts.homeNation || null;
    this.budget = opts.budget != null ? opts.budget : 60; // sensible mid-tier default
    // If a pre-built roster is provided (e.g. the league's persistent
    // CPU club roster), use it as-is so career stats accumulate on
    // the same player objects across matches. Otherwise generate.
    this.players =
      Array.isArray(opts.players) && opts.players.length
        ? opts.players
        : this.generatePlayers();
    this.startingXI = [];
    this.bench = [];
    this.onField = [];
  }

  // JSON-safe snapshot suitable for GameStorage. Saves only the
  // canonical data — crest SVG is regenerated from the seed on load,
  // and startingXI / bench / onField are rebuilt from `players` via
  // setupSquad() so we don't duplicate player references.
  serialize() {
    return {
      teamName: this.teamName,
      jerseyColor: this.jerseyColor,
      homeColor: this.homeColor || this.jerseyColor,
      awayColor: this.awayColor,
      clubName: this.clubName,
      crestSeed: this.crestSeed,
      homeNation: this.homeNation, // { code, name, flag, first, last, format }
      budget: this.budget,
      players: this.players,
      youthPlayers: this.youthPlayers || [],
      // Saved starting XI by player id, in slot order. setupSquad
      // is greedy by overall and would re-pick the "optimal" XI
      // on every reload — capturing the user's chosen lineup
      // here lets reset() honor their Clubhouse Tactic selection.
      lineup: (this.onField || []).map((p) => p.id),
    };
  }

  // Rebuild the roster in place using the team's current homeNation /
  // budget / jersey colour. Used after onboarding once we know the
  // user's chosen nation: the initial squad was generated with neutral
  // defaults, and we want to swap to a nation-aware roster.
  regenerateRoster() {
    this.players = this.generatePlayers();
    this.startingXI = [];
    this.bench = [];
    this.onField = [];
  }

  // Instance wrapper — the actual roster generation is in the static
  // `Team.createRoster` so callers without a Team instance (e.g. the
  // dramatic-scenes test bench, future replay tools) can produce real
  // game-grade players with one call.
  generatePlayers() {
    return Team.createRoster(this.jerseyColor, {
      isYouTeam: this.teamName === "You",
      homeNation: this.homeNation,
      budget: this.budget,
    });
  }

  // Builds a single player object with name, nationality, position,
  // attributes, avatar, instructions, morale, and per-match stat
  // counters. Pure function — no `this` dependency.
  //
  // opts.position     — defaults to a sensible per-index pick.
  // opts.nation       — force a specific nation entry (overrides the
  //                     weighted global pool). Expected shape:
  //                     { name, flag, first[], last[], format? }.
  // opts.qualityShift — integer applied to every position-attribute
  //                     range (positive = star, negative = lower-tier).
  //                     Drives the wider 50→90 spread per squad.
  // Youth-squad sizing — anchored on club reputation. Each rep tier
  // sustains roughly the right intake/output pipeline given the
  // 4-yr eligibility window (15-18yo). Top clubs run academies.
  static youthSquadSize(reputation) {
    return { 5: 16, 4: 14, 3: 12, 2: 10, 1: 8 }[reputation || 3] || 12;
  }

  // Build one youth player — 15-18yo, low current ability, high
  // potential (relative to age cohort). Same player shape as the
  // senior createPlayer output so promotion can just move the
  // reference. Quality shift drives both starting OVR and the
  // potential gap a high-rep academy graduate is expected to have.
  static createYouthPlayer(idx, jerseyColor, opts = {}) {
    const age = opts.age != null ? opts.age : 15 + Math.floor(Math.random() * 4); // 15-18
    // Youth current ability is below the equivalent senior seed.
    // Potential is handled separately below; this shift should only
    // describe what the player can do now.
    const baseShift = opts.qualityShift != null ? opts.qualityShift : -33;
    const youthPenalty = opts.youthPenalty != null ? opts.youthPenalty : -16;
    const shift = baseShift + youthPenalty + Team.ageHandicap(age);
    const player = Team.createPlayer(idx, jerseyColor, {
      ...opts,
      age,
      qualityShift: shift,
    });
    player.age = age;
    // Override potential — youth always have a meaningful gap to
    // grow into. computePotential's brackets already favour young
    // ages, but we want the ceiling spread to lean higher for
    // academy hopefuls (the user might develop one into a star).
    const ovr = Math.round(player.overall || 50);
    player.potential = Math.min(
      99,
      ovr + Random.gaussianInt(20, 5, 8, 35),
    );
    player.number = null;
    return player;
  }

  // Generate a youth squad for a club. Returns an array sized by
  // club reputation. Outfield mix is similar to senior generation
  // but always includes 2 GKs and a balanced spread.
  static generateYouthSquad(club, opts = {}) {
    const size = opts.size || Team.youthSquadSize(club?.reputation || 3);
    const jerseyColor = club?.jerseyColor || "#888888";
    const homeNation = opts.homeNation || club?.homeNation || null;
    const clubSeeds = Team.seedsForClub(
      homeNation?.code || club?.country || null,
      club?.seeds || null,
    );
    const positions = [
      "GK",
      "GK",
      "CB",
      "CB",
      "LB",
      "RB",
      "CDM",
      "CM",
      "CM",
      "CAM",
      "LM",
      "RM",
      "LW",
      "ST",
      "RW",
      "CF",
    ];
    const pool = [];
    for (let i = 0; i < size; i++) {
      const pos = positions[i % positions.length];
      const seedKey = Team.positionSeedKey(pos);
      const seedLevel = clubSeeds[seedKey] || "professional";
      const sq = Team.SEED_QUALITY[seedLevel] || Team.SEED_QUALITY.professional;
      const p = Team.createYouthPlayer(i, jerseyColor, {
        position: pos,
        nation: homeNation,
        qualityShift: sq.median,
      });
      pool.push(p);
    }
    return pool;
  }

  static createPlayer(idx, jerseyColor, opts = {}) {
    const outfieldPositions = [
      "CB",
      "CB",
      "CB",
      "LB",
      "RB",
      "CM",
      "CM",
      "CM",
      "LM",
      "RM",
      "ST",
      "ST",
      "CAM",
      "CDM",
      "LW",
      "RW",
      "CF",
      "LWB",
      "RWB",
    ];
    const position =
      opts.position ||
      (idx < 2
        ? "GK"
        : outfieldPositions[
            Math.floor(Math.random() * outfieldPositions.length)
          ]);
    const nation = opts.nation || pickNation();
    const first = nation.first[Math.floor(Math.random() * nation.first.length)];
    const last = nation.last[Math.floor(Math.random() * nation.last.length)];
    // Optional middle name (currently used by Vietnam — slots in
    // between last and first per local convention).
    const middle =
      nation.middle && Math.random() < (nation.middleProb || 0)
        ? nation.middle[Math.floor(Math.random() * nation.middle.length)]
        : null;
    const name =
      nation.format === "last_first"
        ? [last, middle, first].filter(Boolean).join(" ")
        : [first, middle, last].filter(Boolean).join(" ");
    // Roll height first so generateAttributes can bias `heading` by
    // it (tall players head better — see Team.generateAttributes).
    const height = Team.randomHeight(position);
    const attributes = Team.generateAttributes(
      position,
      idx,
      opts.qualityShift || 0,
      { height, isGenius: !!opts.isGenius },
    );
    const moraleTier = Team.randomMorale();
    const age = opts.age != null ? opts.age : Team.randomAge();

    const player = {
      id: idx,
      name,
      flag: nation.flag,
      nationality: nation.name,
      position, // current playing position
      naturalPosition: position, // what they were trained at (1.0× efficiency here)
      secondaryPositions: Team.randomSecondaries(position), // 0.88× efficiency
      number: opts.number != null ? opts.number : idx + 1,
      age,
      height, // cm — also influences heading
      foot: Team.randomFoot(), // 'right' | 'left' | 'both'
      appearances: 0,
      goals: 0,
      assists: 0,
      isOnField: false,
      avatar: AvatarGenerator.generateAvatar(idx, jerseyColor, { age, nation }),
      instructions: Team.defaultInstructions(position),
      nameFormat: nation.format || "first_last", // 'last_first' (Vietnamese etc.) → display uses full name
      morale: moraleTier, // tier string ('top' … 'terrible') used by all UI
      moraleScore: Team.moraleScore(moraleTier), // 0-100 numeric, the source of truth that personality.applyEvent mutates
      // Personality drives morale changes from in-game events
      // (goals, benching, criticism, etc.) and seeds the
      // archetype shown in the player detail screen.
      personality:
        typeof PlayerPersonality !== "undefined"
          ? new PlayerPersonality(idx, {})
          : null,
      // CM 03/04-style match-day Condition (0–100, rolling). Drains
      // each tick during a match (scaled by `stamina` rating);
      // recovers each in-game day (scaled by `naturalFitness`).
      // Fresh players start fully fit.
      condition: 100,
      // Persistent injury & suspension state — null when fit /
      // available. Set by match events (injuryEvent / red card),
      // ticked down by _tickPlayerStatuses on each match-day.
      injury: null, // { daysRemaining, startDate, description }
      suspension: null, // { matchesRemaining, reason }
      // Per-match performance counters (live with the player; the spread used by
      // setupSquad / subs keeps the same `stats` reference, so writes from any
      // reference update the same object).
      stats: {
        dribbles: 0,
        passes: 0,
        shots: 0,
        duelsWon: 0,
        minutesPlayed: 0,
        subbedOnMinute: null,
      },
      ...attributes,
    };
    // CM 01/02-style hidden Potential Ability. A teenager's PA
    // sits well above their current overall; a peak-age starter
    // is at or near their ceiling; 29+ players have no growth
    // runway. Future development logic can read this to drive
    // attribute growth on a regen-year cycle.
    player.potential = Team.computePotential(player.age, player.overall);
    return player;
  }

  static randomShirtNumbers(count, min = 1, max = 99) {
    const pool = [];
    for (let n = min; n <= max; n++) pool.push(n);
    const picked = [];
    while (picked.length < count && pool.length) {
      const totalWeight = pool.reduce((sum, n) => sum + (n <= 23 ? 4 : 1), 0);
      let roll = Math.random() * totalWeight;
      let idx = 0;
      for (; idx < pool.length; idx++) {
        roll -= pool[idx] <= 23 ? 4 : 1;
        if (roll <= 0) break;
      }
      picked.push(pool.splice(idx, 1)[0]);
    }
    return picked;
  }

  static assignRandomShirtNumbers(players) {
    if (!Array.isArray(players) || !players.length) return players;
    const gks = players.filter((p) => p?.position === "GK");
    const numberOne = gks.length && Math.random() < 0.75 ? gks[0] : null;
    if (numberOne) numberOne.number = 1;
    const remaining = players.filter((p) => p && p !== numberOne);
    const numbers = Team.randomShirtNumbers(remaining.length, 2, 99);
    remaining.forEach((p, idx) => {
      p.number = numbers[idx] ?? idx + 2;
    });
    return players;
  }
  // Budget (in M) → foreign-player ratio. Richer clubs can afford more
  // imports, but it's a soft curve — even at 180M we cap at ~45 %.
  static _foreignRatioFromBudget(budget) {
    const b = budget != null ? budget : 60;
    const r = (b - 25) / 280; // 25M → 0, 130M → 0.375, 180M → ~0.55
    return Math.max(0.02, Math.min(0.45, r));
  }

  // Budget (in M) → per-team quality shift (applied on top of the per-player
  // rank-based shift). Centre at 60M ≈ no shift.
  static _clubQualityFromBudget(budget) {
    const b = budget != null ? budget : 60;
    const s = Math.round((b - 60) / 4.5); // 25M → −8, 100M → +9, 150M → +20
    return Math.max(-18, Math.min(25, s));
  }

  // ─── Seed-based quality model ────────────────────────────────
  // Six-level competency scale shared with data/clubs.json. Each
  // level maps to a median quality shift (centre of the gaussian
  // sample) and a standard deviation. `elite` sits between
  // national and worldclass — continental contenders, top of
  // mid-tier leagues. Each seed's median sits just BELOW the
  // tier-name's threshold so the seed name represents the squad's
  // top end: the starters reach the seed's tier, the depth sits
  // below it.
  // Quality medians chosen so a typical starter at each tier
  // lands in the user-specified overall band:
  //   amateur     30-45  (centre 38)
  //   semipro     45-55  (centre 50)
  //   professional 55-65 (centre 60)
  //   national    65-75  (centre 70)
  //   elite       75-85  (centre 80)
  //   worldclass  85-95  (centre 90)
  //   genius     95+    (handled separately by generateWorldGeniuses)
  //
  // The position attribute profiles in `generateAttributes` have
  // an average weighted centre of ~83 across positions, so
  // (median = target − 83) produces the target overall. std=3
  // keeps each tier's distribution tight; gross outliers are
  // bounded by the 3σ clamp in createRoster + the 1-99 attribute
  // clamp inside generateAttributes' `r(lo, hi)` helper.
  static SEED_QUALITY = {
    amateur: { median: -45, std: 3 },
    semipro: { median: -33, std: 3 },
    professional: { median: -23, std: 3 },
    national: { median: -13, std: 3 },
    elite: { median: -3, std: 3 },
    worldclass: { median: 7, std: 3 },
  };

  // Boundaries used by UI/analysis code to translate a quality
  // shift back into a named tier. Each threshold sits at the
  // midpoint between adjacent medians, so a player who's halfway
  // between two tiers labels as the higher one.
  static TIER_THRESHOLDS = [
    { tier: "worldclass", min: 2 },
    { tier: "elite", min: -8 },
    { tier: "national", min: -18 },
    { tier: "professional", min: -28 },
    { tier: "semipro", min: -38 },
    { tier: "amateur", min: -99 },
  ];
  static tierFor(shift) {
    for (const t of Team.TIER_THRESHOLDS) if (shift >= t.min) return t.tier;
    return "amateur";
  }

  // FIFA Men's World Ranking → default seed level for a country
  // whose clubs aren't individually tracked in data/clubs.json.
  // The bands intentionally overlap with the typical reputation
  // tiers so the average player from a top-30 nation feels close
  // to "elite" tier, mid-tier nations feel "professional", etc.
  // Top-flight SEA leagues — Thai League 1, V-League, Liga 1
  // (Indonesia), Liga Malaysia, PFL (Philippines) — run on a
  // professional footing despite their host nations sitting low
  // in the FIFA rankings. Override the rank → tier mapping for
  // these specific countries so their clubs seed as
  // 'professional' instead of 'semipro' / 'amateur'.
  //
  // Accepts both 2-letter (SEA_NATIONS) and 3-letter
  // (clubs.json / fifa-rankings.json) country codes.
  static SEA_PRO_COUNTRIES = new Set([
    "VN",
    "TH",
    "ID",
    "MY",
    "PH", // 2-letter
    "VIE",
    "THA",
    "IDN",
    "MAS",
    "PHI", // 3-letter (FIFA)
  ]);

  static fifaRankToSeed(rank, code = null) {
    if (code && Team.SEA_PRO_COUNTRIES.has(code)) return "professional";
    if (rank == null) return "professional";
    if (rank <= 6) return "worldclass"; // FRA, ESP, ARG, ENG, BRA…
    if (rank <= 18) return "elite"; // GER, BEL, NED, POR, MAR…
    if (rank <= 40) return "national"; // USA, JPN, NGA, AUS…
    if (rank <= 80) return "professional"; // SAU, KOR, NOR, EGY…
    if (rank <= 130) return "semipro"; // SG, MM, KH lower SEA…
    return "amateur"; // BRU, TLS, micro-nations
  }

  // SEA nation FIFA-ranking lookup (current rank window). Used so
  // SEA clubs in the game pick up correctly-tiered seeds without
  // touching the data/fifa-rankings.json file at runtime.
  static FIFA_RANKS_SEA = {
    VN: 108,
    TH: 96,
    ID: 122,
    MY: 121,
    PH: 136,
    SG: 148,
    MM: 162,
    KH: 180,
    LA: 188,
    BN: 191,
    TL: 195,
  };

  // Map a position to which seed bucket should drive its quality.
  // GKs are scored with the defence seed (a back-line spine moves
  // together). Wing-backs lean defensive; CAM is on the midfield/
  // attack boundary but treated as midfield.
  static positionSeedKey(position) {
    if (["GK", "CB", "LB", "RB", "CDM", "LWB", "RWB"].includes(position))
      return "defence";
    if (["CM", "CAM", "LM", "RM"].includes(position)) return "midfield";
    return "attack"; // LW, RW, ST, CF
  }

  // Resolve the {defence, midfield, attack} seed map for a club.
  // - explicit `clubSeeds` from clubs.json wins
  // - else derive from FIFA rank of the nation
  static seedsForClub(nationCode, clubSeeds) {
    if (
      clubSeeds &&
      clubSeeds.defence &&
      clubSeeds.midfield &&
      clubSeeds.attack
    ) {
      return clubSeeds;
    }
    const rank = Team.FIFA_RANKS_SEA[nationCode] || null;
    // Pass the nation code so SEA_PRO_COUNTRIES can override
    // the rank-based bucket for the top SEA pro leagues.
    const base = Team.fifaRankToSeed(rank, nationCode);
    return { defence: base, midfield: base, attack: base };
  }

  // Builds a full 20–25-player roster. First 2 are always GKs (so the
  // squad has a starter + backup); the rest are randomised outfield
  // positions. If `opts.isYouTeam` is true, slot 6 is overwritten with
  // the hand-crafted talisman 'Nguyễn Thế Chí Vỹ' (always overall 93).
  //
  // opts.count       — explicit roster size (default 20–25 random).
  // opts.homeNation  — SEA nation object. Most squad members will be
  //                    drawn from this nation; the rest are foreign.
  // opts.budget      — drives foreign quota + overall club quality.
  // Deterministic position spread so every roster can field every
  // formation (442, 433, 451, 532, 541, 352, 343) without leaning
  // on out-of-position fallbacks. First 20 players follow the
  // blueprint; any extras (depth) are sampled from DEPTH_POOL —
  // weighted toward positions where a backup matters most.
  static POSITION_BLUEPRINT = [
    "GK",
    "GK", // 2 keepers
    "CB",
    "CB",
    "CB", // 3 centre-backs (covers 3CB + 4CB formations)
    "LB",
    "RB", // wide back-line
    "LWB",
    "RWB", // wing-backs for 5-back / 3-5-2 / 3-4-3
    "CDM", // anchor mid
    "CM",
    "CM", // central mid pair
    "CAM", // attacking mid
    "LM",
    "RM", // wide midfielders (4-5-1, 4-4-2)
    "LW",
    "RW", // inverted wingers for 433 / 343
    "ST",
    "ST", // strike partnership
    "CF", // second-striker / false-9
  ];
  static POSITION_DEPTH = [
    "CB",
    "CB",
    "CM",
    "CM",
    "ST",
    "LB",
    "RB",
    "CDM",
    "LM",
    "RM",
    "LW",
    "RW",
  ];

  static createRoster(jerseyColor, opts = {}) {
    const count =
      opts.count != null ? opts.count : 20 + Math.floor(Math.random() * 6);
    const home = opts.homeNation || null;
    const homeUsable =
      home && Array.isArray(home.first) && Array.isArray(home.last);
    const foreignRatio = Team._foreignRatioFromBudget(opts.budget);

    // ── Seed-based quality model ────────────────────────────
    // Each position pulls its quality from one of three seeds
    // (defence / midfield / attack). Seeds come from:
    //   1. opts.clubSeeds if the caller supplied them (clubs.json)
    //   2. else fifaRankToSeed(country FIFA rank) → uniform
    // Gaussian sampling around the seed median gives the
    // "further from median = harder chance" curve naturally —
    // ~68% within 1 std, ~95% within 2.
    const clubSeeds = Team.seedsForClub(home?.code, opts.clubSeeds);

    // Per-player rank-based offset: starters (low idx) play above
    // the seed median, reserves play below it. Range +8 → −12 —
    // tighter than the old +12/−16 so a club's roster cohesively
    // sits within the tier, with the 1st-choice clearly above the
    // squad-average and the 25th man at the back of the band.
    const rankShift = (i) => {
      const t = count <= 1 ? 0 : i / (count - 1);
      return Math.round(8 - 20 * t); // +8 → −12
    };

    const players = [];
    const BP = Team.POSITION_BLUEPRINT;
    const DEPTH = Team.POSITION_DEPTH;
    for (let i = 0; i < count; i++) {
      const useHome = homeUsable && Math.random() >= foreignRatio;
      const nation = useHome ? home : null;
      const position = BP[i] || DEPTH[Math.floor(Math.random() * DEPTH.length)];
      const seedKey = Team.positionSeedKey(position);
      const seedLevel = clubSeeds[seedKey] || "professional";
      const sq = Team.SEED_QUALITY[seedLevel] || Team.SEED_QUALITY.professional;
      // Centre = seed median + per-rank offset. Gaussian sample
      // with ±3σ clamp so genuine outliers (the academy gem at
      // a semipro club, or the burnt-out veteran at a worldclass
      // one) remain possible but rare.
      const centre = sq.median + rankShift(i);
      // 3σ Gaussian clamp keeps freak outliers possible but
      // rare. The absolute clamp range was widened to cover
      // the new median span (amateur −45 → worldclass +7,
      // with rank shifts ±8/±12 on top).
      const shift = Random.gaussianInt(
        centre,
        sq.std,
        Math.max(-65, centre - sq.std * 3),
        Math.min(25, centre + sq.std * 3),
      );
      players.push(
        Team.createPlayer(i, jerseyColor, {
          nation,
          qualityShift: shift,
          position,
        }),
      );
    }

    // Slot 17 in POSITION_BLUEPRINT is already an ST — overwriting
    // there preserves the rest of the roster's position coverage
    // (the older code clobbered slot 6, which is now RB).
    // Vyy is the Vietnam-only flagship talisman — only injected
    // when the user picks Vietnam as their home nation. Other
    // home nations get a fully procedural attacker in this slot.
    const vyySlot = 17;
    const homeIsVietnam =
      home &&
      (home.code === "VN" || home.code === "VIE" || home.name === "Vietnam");
    if (opts.isYouTeam && homeIsVietnam && players[vyySlot]) {
      players[vyySlot] = {
        ...players[vyySlot],
        name: "Nguyễn Thế Chí Vỹ",
        flag: "🇻🇳",
        nationality: "Vietnamese",
        position: "ST",
        // CM 03/04-style attributes
        pace: 89,
        stamina: 88,
        naturalFitness: 90,
        condition: 100,
        strength: 87,
        finishing: 92,
        composure: 90,
        offTheBall: 91,
        vision: 78,
        creativity: 75,
        passing: 85,
        dribbling: 82,
        crossing: 60,
        heading: 87,
        tackling: 60,
        marking: 40,
        positioning: 83,
        reflexes: 20,
        handling: 18,
        determination: 95,
        anticipation: 88,
        influence: 95,
        luck: 85,
        overall: 93,
        isGenius: true, // talisman is the game's flagship wonderkid
        morale: "top", // talisman is always up for it
        age: 25,
        height: 178,
        foot: "right",
        naturalPosition: "ST",
        secondaryPositions: ["CF", "CAM"], // can drop into the hole
        stats: {
          dribbles: 0,
          passes: 0,
          shots: 0,
          duelsWon: 0,
          minutesPlayed: 0,
          subbedOnMinute: null,
        },
      };
    }

    return Team.assignRandomShirtNumbers(players);
  }

  // -----------------------------------------------------------------
  // World-club roster generator (CM 03/04-style population).
  // -----------------------------------------------------------------
  // CM 03/04 shipped ~25,000 named players across the world, but the
  // user only ever interacted in detail with players in their leagues
  // of focus — everyone else existed primarily as a name on a squad
  // sheet. We mirror that split with two player types per world club:
  //
  //   • Marquee players (`isMarquee: true`)
  //       Full-fat Team.createPlayer output: attributes, avatar,
  //       morale, personality, the lot. Scouted/transferred normally.
  //       Count scales with club reputation:
  //         rep 5 (Real, Bayern, ...)  → 6-7 stars
  //         rep 4                       → 4-5 stars
  //         rep 3                       → 3 stars
  //         rep 2                       → 2 stars
  //       Quality is sampled from the club's seed bands biased
  //       toward the top of the squad (the star half of the curve).
  //
  //   • Ghost players (`isGhost: true`)
  //       Slim shape with only position / age / overall / number +
  //       optional one-letter name initials. UI code must gate any
  //       interaction (player details, scout reports, transfers) on
  //       this flag. They exist to fill the squad sheet and give
  //       CPU-vs-CPU sim engines something to attribute minor stats
  //       to, but the user cannot poach or inspect them.
  static createWorldClubRoster(clubData, opts = {}) {
    const reputation = clubData.reputation || 3;
    const code = clubData.country || null;
    const homeNation =
      typeof nationForCode === "function" ? nationForCode(code) : null;
    const flag = clubData.flag || homeNation?.flag || "🏳️";
    const jerseyColor =
      clubData.homePrimary || clubData.jerseyColor || "#888888";
    const seeds =
      clubData.seeds && clubData.seeds.defence
        ? clubData.seeds
        : Team.seedsForClub(code, null);

    // Total roster size — scales by club reputation × nation FIFA tier.
    // A worldclass-nation rep-5 club gets the full 22-man squad; an
    // amateur-nation rep-1 club gets just 1-3 players ("village club").
    // Caller can override via opts.playerCount for testing / scenarios.
    const TOTAL_SQUAD = Math.max(
      1,
      opts.playerCount ||
        Team.targetSquadSize(reputation, opts.nationRank),
    );

    // Star-count curve. The +1 jitter prevents identical rosters
    // when two same-reputation clubs are inspected back-to-back.
    // Capped by TOTAL_SQUAD so very thin rosters are all "stars" with
    // no ghost reserves.
    const starBaseByRep = { 5: 6, 4: 4, 3: 3, 2: 2, 1: 1 };
    const starCount = Math.min(
      TOTAL_SQUAD,
      (starBaseByRep[reputation] || 3) + (Math.random() < 0.5 ? 0 : 1),
    );

    // Star positions: 1 GK is always represented, then a spread of
    // defence/midfield/attack so the marquee names cover the spine.
    const starPositionsPool = [
      "GK",
      "CB",
      "CB",
      "CM",
      "CDM",
      "CAM",
      "CM",
      "ST",
      "ST",
      "LW",
      "RW",
    ];
    const starPositions = ["GK"];
    while (starPositions.length < starCount) {
      starPositions.push(
        starPositionsPool[
          1 + Math.floor(Math.random() * (starPositionsPool.length - 1))
        ],
      );
    }

    const players = [];

    // CM 01/02-style club reputation tilt. Stars at a top club
    // skew above their nation tier's seed median; bottom-rep
    // clubs skew below. Applied to BOTH stars and ghosts.
    const repShift = Team.repShift(reputation);

    // --- Stars (marquee) ----------------------------------------
    for (let i = 0; i < starCount; i++) {
      const position = starPositions[i];
      const seedKey = Team.positionSeedKey(position);
      const seedLevel = seeds[seedKey] || "professional";
      const sq = Team.SEED_QUALITY[seedLevel] || Team.SEED_QUALITY.professional;
      // Stars get a banded-age roll skewed toward prime (the
      // marquee names are usually 23-30, not academy kids).
      // Mix: 5% youth phenom, 70% prime, 20% experienced,
      // 5% veteran captain.
      const ar = Math.random();
      const age =
        ar < 0.05
          ? Random.gaussianInt(19, 1, 17, 21)
          : ar < 0.75
            ? Random.gaussianInt(25, 1, 23, 28)
            : ar < 0.95
              ? Random.gaussianInt(30, 1, 29, 32)
              : Random.gaussianInt(34, 1, 33, 36);
      // Stars sit at the top of the curve: seed median + 10,
      // plus club-rep tilt, minus an age handicap so a teen
      // marquee is talented-but-raw and a veteran's a half-
      // tier below their peak.
      const centre = sq.median + 10 + repShift + Team.ageHandicap(age);
      const shift = Random.gaussianInt(
        centre,
        sq.std,
        Math.max(-30, centre - sq.std * 2),
        Math.min(32, centre + sq.std * 2),
      );
      // 70% chance the star is local, 30% foreign — top clubs
      // import, but the spine is usually domestic.
      const useHome = homeNation && Math.random() < 0.7;
      const nation = useHome ? homeNation : null;
      const id = (opts.idBase || 0) + i;
      const star = Team.createPlayer(id, jerseyColor, {
        nation,
        qualityShift: shift,
        position,
        age,
      });
      star.isMarquee = true;
      star.clubCode = clubData.code;
      star.clubName = clubData.name;
      players.push(star);
    }

    // --- Ghosts (slim, non-interactable) ------------------------
    // Distribute remaining squad slots across positions so a typical
    // 22-man squad has 2 GKs, ~7 defenders, ~7 mids, ~5-6 fwds.
    const ghostBlueprint = [
      "GK",
      "CB",
      "CB",
      "LB",
      "RB",
      "CDM",
      "CM",
      "CM",
      "CAM",
      "LM",
      "RM",
      "LW",
      "RW",
      "ST",
      "ST",
      "CF",
      "CB",
      "CM",
      "ST",
      "LB",
      "RB",
      "CB",
    ];
    const stripUntilStars = Math.max(0, starCount);
    const ghostPositions = ghostBlueprint.slice(stripUntilStars, TOTAL_SQUAD);
    for (const position of ghostPositions) {
      const seedKey = Team.positionSeedKey(position);
      const seedLevel = seeds[seedKey] || "professional";
      const sq = Team.SEED_QUALITY[seedLevel] || Team.SEED_QUALITY.professional;
      // Banded age — gives the depth a plausible mix of
      // teenagers (academy graduates), prime-age rotation
      // players, and a few veterans on cheap contracts.
      const age = Team.weightedAge();
      // Ghosts sit at-or-below the seed median (depth, not
      // marquees), with club-rep tilt and age handicap.
      const centre = sq.median - 6 + repShift + Team.ageHandicap(age);
      const shift = Random.gaussianInt(
        centre,
        sq.std,
        centre - sq.std * 2,
        centre + sq.std,
      );
      // Map shift back to a coarse overall (55 + shift + 15)
      // so UI can rank them without storing full attributes.
      const overall = Math.max(35, Math.min(90, 55 + shift + 15));
      const potential = Team.computePotential(age, overall);
      players.push({
        isGhost: true,
        position,
        naturalPosition: position,
        number: null,
        age,
        overall,
        potential,
        flag,
      });
    }

    return Team.assignRandomShirtNumbers(players);
  }

  // Generate a pool of unemployed (free-agent) players. Mostly older
  // journeymen + a sprinkling of young unknowns and a few decent
  // ones — the CM 03/04 free-agent vibe. Each player has no club
  // affiliation; the Search → Players tab lists them and (later)
  // the user will be able to sign them. Mix of nationalities,
  // weighted toward the user's home nation so locals dominate.
  static createFreeAgentsPool(homeNation, count = 60) {
    const positions = [
      "GK",
      "CB",
      "CB",
      "LB",
      "RB",
      "CDM",
      "CM",
      "CM",
      "CAM",
      "LM",
      "RM",
      "LW",
      "RW",
      "ST",
      "ST",
      "CF",
    ];
    const homeUsable =
      homeNation &&
      Array.isArray(homeNation.first) &&
      Array.isArray(homeNation.last);
    const pool = [];
    for (let i = 0; i < count; i++) {
      // 70% local, 30% foreign — free agents are usually domestic
      const useHome = homeUsable && Math.random() < 0.7;
      const nation = useHome ? homeNation : null;
      // Quality: most free agents are below-average, a few decent.
      // Lognormal-ish bias: typical shift −12, occasional +5.
      const r = Math.random();
      const shift =
        r < 0.6
          ? Random.gaussianInt(-14, 4, -22, -4) // 60% journeymen
          : r < 0.9
            ? Random.gaussianInt(-4, 4, -10, 4) // 30% middling
            : Random.gaussianInt(4, 4, -2, 12); // 10% bargains
      const position = positions[Math.floor(Math.random() * positions.length)];
      // Use a unique id offset so free agents don't collide with
      // any club roster's 0..N ids.
      const id = 100000 + i;
      const player = Team.createPlayer(id, "#888888", {
        nation,
        qualityShift: shift,
        position,
      });
      // Skew age: 55% veterans (28-36), 25% journeymen (24-28),
      // 20% unknowns (17-22). Free agents aren't usually peak-age.
      const ageRoll = Math.random();
      player.age =
        ageRoll < 0.55
          ? Random.gaussianInt(31, 2, 28, 36)
          : ageRoll < 0.8
            ? Random.gaussianInt(26, 2, 24, 28)
            : Random.gaussianInt(19, 2, 17, 22);
      if (player.avatar) player.avatar.age = player.age;
      // No club, no shirt number while unsigned.
      player.number = null;
      pool.push(player);
    }
    return pool;
  }

  // CM 03/04-style baseline wage estimate (£/week). Driven by:
  //   - player overall (dominant): power curve so elites cost a lot
  //     more, journeymen barely register
  //   - club budget: richer clubs = richer wages (≈1.0x at 60M)
  //   - age premium: peak (24-30) earns most, very young or old less
  // Personality (greed/ambition/loyalty) layers on top via
  // PlayerPersonality.evaluateWageNegotiation at offer time.
  static estimateWage(player, clubBudget = 60) {
    const ovr = Math.max(40, Math.min(99, Math.round(player.overall || 60)));
    // (ovr/40)^5 * 1000  → 40 → £1k · 70 → £16k · 90 → £58k
    const base = Math.pow(ovr / 40, 5) * 1000;
    const budgetFactor = Math.max(0.5, Math.min(2.0, (clubBudget || 60) / 60));
    // Age curve: 0.7 at 18, 1.0 at 26, peaks at 1.05 at 28, falls to
    // 0.75 at 35. Just a coarse bias — peak years cost more.
    const age = player.age ?? 25;
    const ageFactor =
      age <= 21
        ? 0.7 + (age - 17) * 0.05
        : age <= 28
          ? 0.9 + (age - 21) * 0.025
          : age <= 32
            ? 1.05 - (age - 28) * 0.04
            : 0.85 - (age - 32) * 0.04;
    return Math.max(
      300,
      Math.round((base * budgetFactor * Math.max(0.5, ageFactor)) / 100) * 100,
    );
  }

  // CM 03/04-style injury table. Each entry: name + day range +
  // weight (relative frequency) + kind. `kind: 'minor'` is the
  // novel tier — player is still selectable, just carries a knock
  // icon for a couple of days. Everything else blocks selection.
  static INJURY_TYPES = [
    // ── Minor — does NOT block selection, 1-5 days
    { kind: "minor", name: "Bruise", minDays: 1, maxDays: 3, weight: 14 },
    { kind: "minor", name: "Dead leg", minDays: 1, maxDays: 4, weight: 10 },
    { kind: "minor", name: "Cut", minDays: 1, maxDays: 4, weight: 6 },
    {
      kind: "minor",
      name: "Cramp recovery",
      minDays: 1,
      maxDays: 2,
      weight: 8,
    },
    { kind: "minor", name: "Slight knock", minDays: 2, maxDays: 5, weight: 12 },
    // ── Moderate — blocks selection, ~1-3 weeks
    { kind: "moderate", name: "Knock", minDays: 5, maxDays: 14, weight: 12 },
    {
      kind: "moderate",
      name: "Twisted ankle",
      minDays: 7,
      maxDays: 14,
      weight: 9,
    },
    {
      kind: "moderate",
      name: "Pulled muscle",
      minDays: 10,
      maxDays: 21,
      weight: 8,
    },
    {
      kind: "moderate",
      name: "Hamstring strain",
      minDays: 14,
      maxDays: 28,
      weight: 8,
    },
    {
      kind: "moderate",
      name: "Concussion",
      minDays: 7,
      maxDays: 14,
      weight: 4,
    },
    {
      kind: "moderate",
      name: "Back spasm",
      minDays: 7,
      maxDays: 18,
      weight: 4,
    },
    // ── Severe — blocks selection, 3-10 weeks
    {
      kind: "severe",
      name: "Sprained ankle",
      minDays: 21,
      maxDays: 42,
      weight: 6,
    },
    {
      kind: "severe",
      name: "Groin strain",
      minDays: 21,
      maxDays: 45,
      weight: 5,
    },
    {
      kind: "severe",
      name: "Achilles tendinitis",
      minDays: 28,
      maxDays: 60,
      weight: 4,
    },
    {
      kind: "severe",
      name: "Damaged ligaments",
      minDays: 35,
      maxDays: 75,
      weight: 3,
    },
    {
      kind: "severe",
      name: "Cracked rib",
      minDays: 28,
      maxDays: 50,
      weight: 3,
    },
    {
      kind: "severe",
      name: "Broken foot",
      minDays: 42,
      maxDays: 60,
      weight: 2,
    },
    // ── Critical — season-/career-threatening, 4-12 months
    {
      kind: "critical",
      name: "Cruciate ligament tear",
      minDays: 180,
      maxDays: 270,
      weight: 2,
    },
    {
      kind: "critical",
      name: "Broken leg",
      minDays: 120,
      maxDays: 200,
      weight: 1,
    },
    {
      kind: "critical",
      name: "Career-threatening",
      minDays: 270,
      maxDays: 365,
      weight: 1,
    },
  ];

  // Roll a random injury — biased toward the severity tier passed
  // in (one of 'minor' | 'moderate' | 'severe' | 'critical').
  // Within a tier, picks weighted-random; days uniformly within
  // the type's [minDays, maxDays] range.
  static rollInjury(severityTier) {
    const pool = Team.INJURY_TYPES.filter((t) => t.kind === severityTier);
    if (!pool.length) return Team.INJURY_TYPES[0];
    const total = pool.reduce((s, t) => s + t.weight, 0);
    let r = Math.random() * total;
    let pick = pool[0];
    for (const t of pool) {
      r -= t.weight;
      if (r <= 0) {
        pick = t;
        break;
      }
    }
    const days =
      pick.minDays +
      Math.floor(Math.random() * (pick.maxDays - pick.minDays + 1));
    return { name: pick.name, kind: pick.kind, days };
  }

  // Generate the world's wonderkids — 2-5 per career start, placed
  // at giant clubs by reputation weight, with one slot reserved
  // for a non-elite host so wonderkids can also emerge from a
  // small club (the Salzburg/Monaco effect). Nationality is
  // biased 50/50 between (Argentina, Brazil, Portugal, Spain) and
  // the rest of the world to mirror real-world talent factories.
  static GENIUS_BONUS_NATIONS = ["Argentina", "Brazil", "Portugal", "Spain"];

  static generateWorldGeniuses(league, opts = {}) {
    if (!Array.isArray(league) || !league.length) return [];
    const n =
      opts.count != null
        ? Math.max(1, opts.count)
        : 2 + Math.floor(Math.random() * 4); // 2..5

    // Eligible hosts. Elite pool prefers reputation 4-5 (rep 5
    // weighted 3×, rep 4 weighted 1×). Non-elite pool reserves
    // a single rep 2-3 slot so wonderkids can also pop up at a
    // smaller side.
    const pickFromPool = (pool, weightFn) => {
      if (!pool.length) return null;
      const weights = pool.map(weightFn);
      const total = weights.reduce((s, w) => s + w, 0);
      let r = Math.random() * total;
      for (let i = 0; i < pool.length; i++) {
        r -= weights[i];
        if (r <= 0) return pool[i];
      }
      return pool[pool.length - 1];
    };
    const eliteHosts = league.filter(
      (c) => c.reputation >= 4 && Array.isArray(c.players),
    );
    const nonEliteHosts = league.filter(
      (c) =>
        (c.reputation === 2 || c.reputation === 3) && Array.isArray(c.players),
    );

    // If the league entries lack `reputation` (SEA league at career
    // start is just-generated and doesn't carry data/clubs.json
    // reputation), fall back to "any club that has players".
    const fallback = league.filter(
      (c) => Array.isArray(c.players) && c.players.length,
    );

    const bonusNations =
      typeof NATIONS !== "undefined"
        ? NATIONS.filter((nn) => Team.GENIUS_BONUS_NATIONS.includes(nn.name))
        : [];

    const created = [];
    for (let i = 0; i < n; i++) {
      let pool, weightFn;
      const isLastSlot = i === n - 1 && nonEliteHosts.length;
      if (isLastSlot) {
        pool = nonEliteHosts;
        weightFn = (c) => 1;
      } else if (eliteHosts.length) {
        pool = eliteHosts;
        weightFn = (c) => (c.reputation === 5 ? 3 : 1);
      } else {
        pool = fallback;
        weightFn = (c) => 1;
      }
      if (!pool || !pool.length) continue;
      const host = pickFromPool(pool, weightFn);
      if (!host) continue;

      // Nationality — 50% bonus nations, 50% host club's home
      // nation (or global random as a final fallback).
      let geniusNation = null;
      if (bonusNations.length && Math.random() < 0.5) {
        geniusNation =
          bonusNations[Math.floor(Math.random() * bonusNations.length)];
      } else {
        geniusNation =
          host.homeNation ||
          (typeof pickNation === "function" ? pickNation() : null);
      }

      // Position — bias toward attacking + creative positions
      // (where prodigies most stereotypically emerge).
      const POOL = ["CAM", "ST", "CF", "LW", "RW", "CM", "CAM", "ST"];
      const position = POOL[Math.floor(Math.random() * POOL.length)];

      // Genius shift produces overall 90-97 after computeOverall.
      const shift = Random.gaussianInt(22, 3, 18, 28);
      const id =
        host.players.length > 0
          ? Math.max(...host.players.map((p) => p.id || 0)) + 1
          : 0;
      const genius = Team.createPlayer(id, host.jerseyColor || "#FFD700", {
        nation: geniusNation,
        qualityShift: shift,
        position,
        isGenius: true,
      });
      genius.isGenius = true;
      // Wonderkid age — 16-19. They join the club young and
      // appear high-overall immediately.
      genius.age = Random.gaussianInt(17, 1, 16, 19);
      if (genius.avatar) genius.avatar.age = genius.age;
      host.players.push(genius);
      created.push({
        club: host.clubName,
        player: genius.name,
        overall: genius.overall,
        nationality: genius.nationality,
        age: genius.age,
      });
    }
    if (created.length) {
      try {
        console.log("[geniuses]", created);
      } catch (e) {}
    }
    return created;
  }

  // CPU clubs scout the free-agent pool every match-day cycle.
  // Returns true if `club` is likely to bid for `player` this round:
  //   - quality band fits (rich clubs ignore journeymen; small
  //     clubs can't compete for elites)
  //   - position need (skip if already 4+ at this position)
  //   - probability scales with player OVR + club budget
  static cpuConsidersFreeAgent(player, club) {
    const budget = club.budget || 60;
    const ovr = Math.round(player.overall || 60);
    // Quality band: 30M→48-66, 60M→59-77, 100M→71-89
    const minOvr = Math.max(40, Math.round(35 + budget * 0.4));
    const maxOvr = Math.min(95, minOvr + 18);
    if (ovr < minOvr || ovr > maxOvr) return false;
    // Position need
    const samePos = (club.players || []).filter(
      (p) => p.position === player.position,
    ).length;
    if (samePos >= 4) return false;
    // Per-tick bid probability: base 5% + scaling
    const base = 0.05 + Math.max(0, (ovr - 60) * 0.005);
    const budgetMult = Math.min(2.0, budget / 60);
    return Math.random() < Math.min(0.4, base * budgetMult);
  }

  // Generate a plausible CPU offer for a free agent. Wage tracks
  // the club's estimateWage with ±15% jitter; length skews by age.
  static cpuOfferTermsForFreeAgent(player, club) {
    const budget = club.budget || 60;
    const base = Team.estimateWage(player, budget);
    const jitter = 0.9 + Math.random() * 0.3; // 0.9-1.2
    const wage = Math.max(500, Math.round((base * jitter) / 100) * 100);
    const age = player.age || 25;
    const lengthYears =
      age >= 32
        ? 1 + Math.floor(Math.random() * 2)
        : age >= 28
          ? 2 + Math.floor(Math.random() * 2)
          : 3 + Math.floor(Math.random() * 2);
    const signOnFee = Math.round((wage * 10 * Math.random()) / 500) * 500;
    const yearlyRise = 1 + Math.floor(Math.random() * 6);
    return { wage, lengthYears, signOnFee, yearlyRise };
  }

  // `qualityShift` widens (or narrows) every position-attribute range
  // by the same amount before sampling, then clamps to [1, 99]. A
  // shift of +20 produces a clear top-tier player; a shift of −20
  // produces a journeyman / reserves-grade player. Used by createRoster
  // to spread squads across the CM-style 50→90 spectrum.
  static generateAttributes(position, seed, qualityShift = 0, opts = {}) {
    const rng = AvatarGenerator.seededRandom(seed);
    const r = (lo, hi) => {
      const lo2 = Math.max(1, Math.min(99, lo + qualityShift));
      const hi2 = Math.max(lo2, Math.min(99, hi + qualityShift));
      return lo2 + Math.floor(rng() * (hi2 - lo2 + 1));
    };

    // CM 03/04-style attribute profiles per position
    const P = {
      GK: {
        pace: [40, 58],
        stamina: [70, 84],
        strength: [72, 87],
        finishing: [10, 25],
        composure: [67, 82],
        offTheBall: [10, 22],
        vision: [54, 70],
        creativity: [28, 48],
        passing: [55, 72],
        dribbling: [18, 34],
        crossing: [18, 34],
        heading: [72, 87],
        tackling: [24, 40],
        marking: [34, 52],
        positioning: [77, 92],
        reflexes: [78, 93],
        handling: [78, 93],
        determination: [67, 83],
        anticipation: [72, 88],
      },
      CB: {
        pace: [53, 70],
        stamina: [72, 87],
        strength: [80, 95],
        finishing: [20, 38],
        composure: [63, 79],
        offTheBall: [22, 40],
        vision: [40, 58],
        creativity: [26, 44],
        passing: [57, 74],
        dribbling: [30, 48],
        crossing: [28, 46],
        heading: [80, 95],
        tackling: [78, 93],
        marking: [82, 97],
        positioning: [76, 92],
        reflexes: [22, 38],
        handling: [18, 33],
        determination: [72, 88],
        anticipation: [74, 90],
      },
      LB: {
        pace: [77, 92],
        stamina: [82, 96],
        strength: [64, 80],
        finishing: [33, 54],
        composure: [59, 76],
        offTheBall: [50, 67],
        vision: [52, 69],
        creativity: [46, 63],
        passing: [66, 83],
        dribbling: [57, 74],
        crossing: [70, 86],
        heading: [51, 68],
        tackling: [70, 86],
        marking: [71, 87],
        positioning: [66, 83],
        reflexes: [18, 33],
        handling: [14, 28],
        determination: [73, 89],
        anticipation: [64, 81],
      },
      RB: {
        pace: [77, 92],
        stamina: [82, 96],
        strength: [64, 80],
        finishing: [33, 54],
        composure: [59, 76],
        offTheBall: [50, 67],
        vision: [52, 69],
        creativity: [46, 63],
        passing: [66, 83],
        dribbling: [57, 74],
        crossing: [70, 86],
        heading: [51, 68],
        tackling: [70, 86],
        marking: [71, 87],
        positioning: [66, 83],
        reflexes: [18, 33],
        handling: [14, 28],
        determination: [73, 89],
        anticipation: [64, 81],
      },
      LWB: {
        pace: [81, 96],
        stamina: [84, 97],
        strength: [62, 78],
        finishing: [40, 60],
        composure: [57, 74],
        offTheBall: [60, 76],
        vision: [53, 70],
        creativity: [50, 67],
        passing: [66, 83],
        dribbling: [66, 83],
        crossing: [75, 91],
        heading: [43, 62],
        tackling: [66, 82],
        marking: [63, 80],
        positioning: [61, 78],
        reflexes: [14, 28],
        handling: [10, 24],
        determination: [77, 93],
        anticipation: [63, 80],
      },
      RWB: {
        pace: [81, 96],
        stamina: [84, 97],
        strength: [62, 78],
        finishing: [40, 60],
        composure: [57, 74],
        offTheBall: [60, 76],
        vision: [53, 70],
        creativity: [50, 67],
        passing: [66, 83],
        dribbling: [66, 83],
        crossing: [75, 91],
        heading: [43, 62],
        tackling: [66, 82],
        marking: [63, 80],
        positioning: [61, 78],
        reflexes: [14, 28],
        handling: [10, 24],
        determination: [77, 93],
        anticipation: [63, 80],
      },
      CDM: {
        pace: [59, 76],
        stamina: [85, 97],
        strength: [74, 89],
        finishing: [40, 58],
        composure: [65, 82],
        offTheBall: [46, 63],
        vision: [62, 79],
        creativity: [52, 70],
        passing: [72, 88],
        dribbling: [47, 65],
        crossing: [42, 60],
        heading: [67, 83],
        tackling: [82, 97],
        marking: [75, 91],
        positioning: [71, 88],
        reflexes: [18, 33],
        handling: [14, 28],
        determination: [79, 94],
        anticipation: [74, 90],
      },
      CM: {
        pace: [63, 80],
        stamina: [82, 95],
        strength: [63, 80],
        finishing: [50, 68],
        composure: [67, 84],
        offTheBall: [57, 75],
        vision: [67, 84],
        creativity: [63, 80],
        passing: [75, 91],
        dribbling: [55, 73],
        crossing: [49, 67],
        heading: [54, 71],
        tackling: [64, 82],
        marking: [53, 72],
        positioning: [60, 78],
        reflexes: [14, 28],
        handling: [10, 24],
        determination: [70, 87],
        anticipation: [64, 82],
      },
      CAM: {
        pace: [69, 86],
        stamina: [70, 86],
        strength: [52, 70],
        finishing: [71, 88],
        composure: [73, 90],
        offTheBall: [74, 90],
        vision: [77, 93],
        creativity: [79, 95],
        passing: [72, 89],
        dribbling: [72, 89],
        crossing: [53, 72],
        heading: [44, 63],
        tackling: [33, 52],
        marking: [26, 46],
        positioning: [52, 71],
        reflexes: [10, 24],
        handling: [8, 22],
        determination: [69, 86],
        anticipation: [69, 86],
      },
      LM: {
        pace: [76, 92],
        stamina: [75, 90],
        strength: [56, 73],
        finishing: [56, 73],
        composure: [61, 78],
        offTheBall: [66, 83],
        vision: [62, 79],
        creativity: [64, 81],
        passing: [69, 86],
        dribbling: [69, 86],
        crossing: [69, 86],
        heading: [48, 66],
        tackling: [54, 72],
        marking: [43, 61],
        positioning: [54, 72],
        reflexes: [12, 26],
        handling: [8, 22],
        determination: [66, 83],
        anticipation: [60, 77],
      },
      RM: {
        pace: [76, 92],
        stamina: [75, 90],
        strength: [56, 73],
        finishing: [56, 73],
        composure: [61, 78],
        offTheBall: [66, 83],
        vision: [62, 79],
        creativity: [64, 81],
        passing: [69, 86],
        dribbling: [69, 86],
        crossing: [69, 86],
        heading: [48, 66],
        tackling: [54, 72],
        marking: [43, 61],
        positioning: [54, 72],
        reflexes: [12, 26],
        handling: [8, 22],
        determination: [66, 83],
        anticipation: [60, 77],
      },
      LW: {
        pace: [82, 97],
        stamina: [68, 84],
        strength: [51, 68],
        finishing: [63, 81],
        composure: [60, 77],
        offTheBall: [74, 91],
        vision: [58, 76],
        creativity: [70, 87],
        passing: [60, 78],
        dribbling: [80, 97],
        crossing: [74, 91],
        heading: [38, 57],
        tackling: [29, 50],
        marking: [26, 47],
        positioning: [46, 65],
        reflexes: [8, 22],
        handling: [5, 19],
        determination: [64, 81],
        anticipation: [56, 74],
      },
      RW: {
        pace: [82, 97],
        stamina: [68, 84],
        strength: [51, 68],
        finishing: [63, 81],
        composure: [60, 77],
        offTheBall: [74, 91],
        vision: [58, 76],
        creativity: [70, 87],
        passing: [60, 78],
        dribbling: [80, 97],
        crossing: [74, 91],
        heading: [38, 57],
        tackling: [29, 50],
        marking: [26, 47],
        positioning: [46, 65],
        reflexes: [8, 22],
        handling: [5, 19],
        determination: [64, 81],
        anticipation: [56, 74],
      },
      ST: {
        pace: [76, 92],
        stamina: [68, 84],
        strength: [74, 90],
        finishing: [81, 97],
        composure: [75, 92],
        offTheBall: [76, 92],
        vision: [49, 68],
        creativity: [51, 70],
        passing: [51, 70],
        dribbling: [60, 77],
        crossing: [35, 54],
        heading: [73, 90],
        tackling: [19, 40],
        marking: [16, 37],
        positioning: [66, 83],
        reflexes: [8, 22],
        handling: [5, 19],
        determination: [73, 90],
        anticipation: [68, 85],
      },
      CF: {
        pace: [74, 91],
        stamina: [68, 84],
        strength: [68, 85],
        finishing: [77, 94],
        composure: [75, 92],
        offTheBall: [73, 90],
        vision: [60, 79],
        creativity: [64, 82],
        passing: [60, 79],
        dribbling: [66, 84],
        crossing: [39, 58],
        heading: [64, 81],
        tackling: [21, 42],
        marking: [18, 39],
        positioning: [64, 82],
        reflexes: [8, 22],
        handling: [5, 19],
        determination: [70, 87],
        anticipation: [66, 84],
      },
    };

    // CM 03/04 "Natural Fitness" — drives between-match condition
    // recovery (and lowers injury risk). Mild positional variation:
    // wing-backs / box-to-box mids highest; GKs and pure forwards
    // a tier lower. The static rating is independent of stamina —
    // a player can have high in-match stamina but slow recovery.
    const NF_RANGES = {
      GK: [60, 78],
      CB: [65, 82],
      LB: [78, 92],
      RB: [78, 92],
      LWB: [80, 94],
      RWB: [80, 94],
      CDM: [72, 88],
      CM: [75, 90],
      CAM: [70, 86],
      LM: [76, 90],
      RM: [76, 90],
      LW: [72, 88],
      RW: [72, 88],
      ST: [68, 84],
      CF: [70, 85],
    };

    const profile = P[position] || P.CM;
    const attrs = { naturalFitness: r(...(NF_RANGES[position] || [70, 86])) };
    for (const [key, [lo, hi]] of Object.entries(profile)) {
      attrs[key] = r(lo, hi);
    }

    // Height contributes to heading. Reference is a universal 180 cm
    // (~global outfield average), 0.6 points per cm of deviation.
    //   195 cm → +9 heading · 175 cm → −3 · 165 cm → −9
    // A tall winger heads better than a short winger even though both
    // play in a low-heading role; a tall ST is a real aerial threat.
    if (opts.height != null) {
      const bias = Math.round((opts.height - 180) * 0.6);
      attrs.heading = Math.max(1, Math.min(99, (attrs.heading || 0) + bias));
    }

    // Position-weighted overall rating for squad selection sorting.
    // Run AFTER the height adjustment so the adjusted heading flows
    // into the overall (CB / ST weight heading heavily).
    //
    // No top-end clamp — the seed quality bands + gaussian
    // sampling already shape the distribution. A worldclass
    // top starter naturally lands in the 85-95 range, an
    // outlier reaches 95+, and dedicated geniuses (via
    // generateWorldGeniuses) push past that.
    attrs.overall = Math.round(Team.computeOverall(position, attrs));

    // (Legacy aliases — shooting/speed/offensive/defensive —
    // were dropped now that the overall calculation routes
    // through Team.computeOverall against the CM 03/04
    // attribute set. influence/luck remain as small RNG
    // modifiers used by the goal-chance formula.)
    attrs.influence = r(55, 99);
    attrs.luck = r(0, 99);

    return attrs;
  }

  static computeOverall(position, attrs) {
    const W = {
      GK: {
        reflexes: 3,
        handling: 3,
        positioning: 2.5,
        composure: 1,
        stamina: 0.5,
        determination: 0.5,
      },
      CB: {
        marking: 3,
        tackling: 3,
        heading: 2.5,
        positioning: 2,
        anticipation: 1.5,
        strength: 1,
        stamina: 0.5,
      },
      LB: {
        tackling: 2,
        marking: 2,
        crossing: 2,
        pace: 1.5,
        stamina: 1.5,
        determination: 1,
      },
      RB: {
        tackling: 2,
        marking: 2,
        crossing: 2,
        pace: 1.5,
        stamina: 1.5,
        determination: 1,
      },
      LWB: {
        pace: 2.5,
        crossing: 2.5,
        stamina: 2,
        tackling: 1.5,
        dribbling: 1.5,
        determination: 1,
      },
      RWB: {
        pace: 2.5,
        crossing: 2.5,
        stamina: 2,
        tackling: 1.5,
        dribbling: 1.5,
        determination: 1,
      },
      CDM: {
        tackling: 3,
        stamina: 2.5,
        marking: 2,
        determination: 2,
        passing: 1.5,
        anticipation: 1.5,
      },
      CM: {
        passing: 2.5,
        stamina: 2,
        vision: 2,
        tackling: 1.5,
        creativity: 1.5,
        determination: 1.5,
      },
      CAM: {
        creativity: 3,
        vision: 3,
        finishing: 2,
        composure: 2,
        offTheBall: 2,
      },
      LM: {
        pace: 2,
        passing: 2,
        crossing: 2,
        dribbling: 2,
        stamina: 1.5,
        creativity: 1.5,
      },
      RM: {
        pace: 2,
        passing: 2,
        crossing: 2,
        dribbling: 2,
        stamina: 1.5,
        creativity: 1.5,
      },
      LW: {
        dribbling: 3,
        pace: 2.5,
        finishing: 2,
        offTheBall: 2,
        creativity: 1.5,
        crossing: 1.5,
      },
      RW: {
        dribbling: 3,
        pace: 2.5,
        finishing: 2,
        offTheBall: 2,
        creativity: 1.5,
        crossing: 1.5,
      },
      ST: {
        finishing: 3,
        composure: 2.5,
        offTheBall: 2,
        heading: 2,
        pace: 1.5,
        strength: 1.5,
        anticipation: 1,
      },
      CF: {
        finishing: 3,
        composure: 2.5,
        offTheBall: 2,
        creativity: 1.5,
        pace: 1.5,
        dribbling: 1.5,
      },
    };
    const w = W[position] || W.CM;
    let total = 0,
      wSum = 0;
    for (const [attr, weight] of Object.entries(w)) {
      total += (attrs[attr] || 50) * weight;
      wSum += weight;
    }
    return total / wSum;
  }

  // ─── Squad-level strength (CM 03/04-style aggregate) ─────────────
  // CM 03/04 has no published "team strength" number, but every club is
  // implicitly evaluated by summing the squad's Current Abilities, with
  // the starting XI dominating and the bench / reserves discounted.
  // This mirrors that idea — see README §3 (per-zone ratings already
  // exist for the live XI; this is the *squad-wide* analogue).
  //
  // Returns:
  //   { overall, attack, midfield, defense, breakdown, bestXI, bench }
  //   — every number on a 0–100 scale.

  // Pitch zones for each position label, in the same 0-100 coord
  // system as `customPos` (y=0 at opponent goal, y=100 at own GK).
  // Mirrors the debug-overlay layout in renderFormationPitch — kept
  // as a single source of truth so the auto-XI picker can map a
  // dragged customPos back to "what role is this slot effectively
  // playing now?".
  static POSITION_AREAS = {
    GK: { x: 30, y: 87, w: 40, h: 13 },
    SW: { x: 28, y: 80, w: 44, h: 7 },
    CB: { x: 22, y: 66, w: 56, h: 13 },
    LB: { x: 0, y: 72, w: 22, h: 14 },
    RB: { x: 78, y: 72, w: 22, h: 14 },
    LWB: { x: 0, y: 50, w: 22, h: 22 },
    RWB: { x: 78, y: 50, w: 22, h: 22 },
    CDM: { x: 22, y: 56, w: 56, h: 10 },
    CM: { x: 22, y: 44, w: 56, h: 12 },
    CAM: { x: 22, y: 30, w: 56, h: 14 },
    LM: { x: 0, y: 36, w: 22, h: 22 },
    RM: { x: 78, y: 36, w: 22, h: 22 },
    LW: { x: 0, y: 14, w: 22, h: 22 },
    RW: { x: 78, y: 14, w: 22, h: 22 },
    CF: { x: 22, y: 22, w: 56, h: 8 },
    ST: { x: 22, y: 4, w: 56, h: 18 },
  };

  // Map a (customPos.x, customPos.y) pair back to the position
  // label whose pitch zone is closest. Used by auto-XI so a slot
  // that the user dragged into the CAM pocket gets picked for as
  // a CAM, not for its formation-nominal role (e.g. CM).
  static roleAtPitchPos(x, y) {
    let best = null,
      bestDist = Infinity;
    for (const [pos, a] of Object.entries(Team.POSITION_AREAS)) {
      const cx = a.x + a.w / 2;
      const cy = a.y + a.h / 2;
      const d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d < bestDist) {
        bestDist = d;
        best = pos;
      }
    }
    return best;
  }

  // Position penalty for playing a player out of role:
  //   1.00 natural · 0.88 secondary · 0.72 same family · 0.50 cross-family.
  // Standalone helper (ZoneStrength.positionMult reads player.position;
  // here we need to score arbitrary candidate roles without mutating).
  static _rolePenalty(player, role) {
    if (!player || !role) return 1.0;
    if (player.naturalPosition === role) return 1.0;
    if ((player.secondaryPositions || []).includes(role)) return 0.88;
    const fam =
      typeof ZoneStrength !== "undefined" ? ZoneStrength.POSITION_FAMILY : null;
    if (
      fam &&
      fam[player.naturalPosition] &&
      fam[player.naturalPosition] === fam[role]
    )
      return 0.72;
    return 0.5;
  }

  // Greedy best-XI selection. Walks the formation's SLOT_POSITIONS in
  // order; for each slot, picks the highest-rated unused player at that
  // role. Returns an array of 11 picks (or fewer if the squad is short).
  static _pickBestXI(squad, formation) {
    const slots = Team.SLOT_POSITIONS[formation] || Team.SLOT_POSITIONS["442"];
    const pool = (squad || []).slice();
    const picks = [];
    for (const role of slots) {
      let best = null,
        bestIdx = -1,
        bestRating = -Infinity;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        const r = Team.computeOverall(role, p) * Team._rolePenalty(p, role);
        if (r > bestRating) {
          bestRating = r;
          best = p;
          bestIdx = i;
        }
      }
      if (best) {
        picks.push({ player: best, role, rating: bestRating });
        pool.splice(bestIdx, 1);
      }
    }
    return { picks, remaining: pool };
  }

  // Squad strength. Computes:
  //   1. Best XI for the formation + their per-zone (attack/mid/defense) avg
  //   2. Bench-depth from the next 7 best
  //   3. Position-coverage check (need ≥ 2 of GK / CB / CM / ST)
  //   4. Formation bonus
  //   5. Weighted aggregate → overall
  static computeSquadStrength(squad, formation = "442") {
    const safe = Array.isArray(squad) ? squad : [];
    if (safe.length === 0) {
      return {
        overall: 50,
        attack: 50,
        midfield: 50,
        defense: 50,
        breakdown: { bestXI: 50, benchDepth: 50, coverage: 0, formation: 1 },
        bestXI: [],
        bench: [],
      };
    }

    // 1) Best XI for the requested formation
    const { picks, remaining } = Team._pickBestXI(safe, formation);
    const bestXIAvg = picks.length
      ? picks.reduce((s, x) => s + x.rating, 0) / picks.length
      : 50;

    // 2) Per-zone averages bucketed by the slot's role (not natural position)
    const ATTACK_POS =
      typeof ZoneStrength !== "undefined"
        ? ZoneStrength.ATTACK_POS
        : ["ST", "CF", "LW", "RW", "CAM"];
    const MID_POS =
      typeof ZoneStrength !== "undefined"
        ? ZoneStrength.MID_POS
        : ["CM", "CDM", "LM", "RM"];
    const DEFENSE_POS =
      typeof ZoneStrength !== "undefined"
        ? ZoneStrength.DEFENSE_POS
        : ["CB", "LB", "RB", "LWB", "RWB"];
    const fbonus =
      typeof ZoneStrength !== "undefined"
        ? ZoneStrength.formationBonus(formation)
        : { attack: 1, midfield: 1, defense: 1 };

    let atkSum = 0,
      atkN = 0,
      midSum = 0,
      midN = 0,
      defSum = 0,
      defN = 0;
    picks.forEach((x) => {
      if (ATTACK_POS.includes(x.role)) {
        atkSum += x.rating;
        atkN++;
      } else if (MID_POS.includes(x.role)) {
        midSum += x.rating;
        midN++;
      } else if (DEFENSE_POS.includes(x.role)) {
        defSum += x.rating;
        defN++;
      }
      // GK contributes to defense too (covers the formation's last line)
      if (x.role === "GK") {
        defSum += x.rating;
        defN++;
      }
    });
    const attack = (atkN ? atkSum / atkN : bestXIAvg) * fbonus.attack;
    const midfield = (midN ? midSum / midN : bestXIAvg) * fbonus.midfield;
    const defense = (defN ? defSum / defN : bestXIAvg) * fbonus.defense;

    // 3) Bench depth — next 7 best players by their best-role rating
    const rankedRest = remaining
      .map((p) => {
        let best = 0;
        const allRoles = [
          "GK",
          "CB",
          "CDM",
          "LB",
          "RB",
          "LWB",
          "RWB",
          "CM",
          "CAM",
          "LM",
          "RM",
          "LW",
          "RW",
          "ST",
          "CF",
        ];
        for (const r of allRoles) {
          const v = Team.computeOverall(r, p) * Team._rolePenalty(p, r);
          if (v > best) best = v;
        }
        return { player: p, rating: best };
      })
      .sort((a, b) => b.rating - a.rating);
    const bench = rankedRest.slice(0, 7);
    const benchDepth = bench.length
      ? bench.reduce((s, x) => s + x.rating, 0) / bench.length
      : Math.max(40, bestXIAvg - 20); // shallow squads still get *something*

    // 4) Position coverage — need ≥ 2 players who can play each critical role
    const criticalRoles = ["GK", "CB", "CM", "ST"];
    let coverageScore = 0;
    criticalRoles.forEach((role) => {
      const n = safe.filter(
        (p) =>
          p.naturalPosition === role ||
          (p.secondaryPositions || []).includes(role),
      ).length;
      coverageScore += Math.min(1, n / 2);
    });
    const coverage = coverageScore / criticalRoles.length; // 0..1

    // 5) Formation bonus (averaged across the three zones)
    const formationFactor =
      (fbonus.attack + fbonus.midfield + fbonus.defense) / 3;

    // 6) Aggregate — weighted blend, then apply coverage as a 0.85–1.00 multiplier
    let overall =
      0.6 * bestXIAvg +
      0.2 * benchDepth +
      0.1 * ((attack + midfield + defense) / 3) +
      0.1 * formationFactor * 100; // bonus scaled into 0–100 range
    overall *= 0.85 + 0.15 * coverage;
    overall = Math.max(0, Math.min(100, overall));

    return {
      overall: Math.round(overall),
      attack: Math.round(Math.max(0, Math.min(100, attack))),
      midfield: Math.round(Math.max(0, Math.min(100, midfield))),
      defense: Math.round(Math.max(0, Math.min(100, defense))),
      breakdown: {
        bestXI: Math.round(bestXIAvg),
        benchDepth: Math.round(benchDepth),
        coverage: Math.round(coverage * 100) / 100,
        formation: Math.round(formationFactor * 100) / 100,
      },
      bestXI: picks,
      bench,
    };
  }

  // CM 03/04-style morale tier → numeric score used as the primary
  // sort key in `setupSquad({ metric: 'morale' })`.
  static moraleScore(morale) {
    return (
      { top: 100, good: 80, normal: 60, poor: 40, terrible: 20 }[morale] || 50
    );
  }

  // Reverse mapping: numeric 0-100 → tier string. Personality events
  // mutate `player.moraleScore`; the UI keeps reading `player.morale`
  // as the tier, so every score update is paired with a tier refresh.
  static moraleTier(score) {
    if (score >= 90) return "top";
    if (score >= 70) return "good";
    if (score >= 50) return "normal";
    if (score >= 30) return "poor";
    return "terrible";
  }

  // Match-day availability check. Mirrors the simulator's
  // _isPlayerUnavailable rule so setupSquad can keep suspended /
  // moderately-or-worse injured players out of the auto-picked XI.
  // Minor knocks pass (player is "carrying it" — still available).
  static _isUnavailable(p) {
    if (!p) return false;
    if (p.suspension && (p.suspension.matchesRemaining || 0) > 0) return true;
    if (
      p.injury &&
      (p.injury.daysRemaining || 0) > 0 &&
      p.injury.severity !== "minor"
    )
      return true;
    return false;
  }

  setupSquad(formation, opts = {}) {
    // Walk the formation's SLOT_POSITIONS in order and, for each
    // slot, pick the unused player that maximises
    //     baseScore(p) × Team._rolePenalty(p, slot)
    //
    // `_rolePenalty` is the priority the user wants:
    //   1.00  player's naturalPosition matches the slot
    //   0.88  slot is in the player's secondaryPositions
    //   0.72  same position family (CB↔CDM, LB↔LWB, CM↔CAM, …)
    //   0.50  cross-family fallback
    //
    // So a natural CB at OVR 80 (80 × 1.00 = 80) wins the CB slot
    // over a "better" LB at OVR 85 played as CB (85 × 0.88 = 74.8),
    // and the LB falls through to a wide slot where they belong.
    //
    // `excludeUnavailable: true` skips suspended / moderately-or-
    // worse injured players during the slot-greedy pick, so they
    // land in the bench. The bench is then sorted so unavailable
    // players sink to the end (which puts them in the Reserve
    // half of the bench/Reserve UI split).
    //
    // `opts.slots` overrides the formation's nominal slot labels
    // — used by Auto-XI so a slot that the user dragged into the
    // CAM pocket gets picked for as a CAM rather than the
    // formation's nominal CM.
    const slots =
      opts.slots ||
      Team.SLOT_POSITIONS[formation] ||
      Team.SLOT_POSITIONS["442"];
    const needed = slots.length; // 11

    // Picker score per metric. `morale` uses morale tier as the
    // primary axis with overall as a tiebreaker so a "good" 75
    // ranks above a "normal" 90 (the manager prioritises form),
    // but two equally-moraled players sort by quality.
    const metric = opts.metric || "overall";
    const baseScore = (p) => {
      if (metric === "morale")
        return Team.moraleScore(p.morale) + (p.overall || 0) * 0.05;
      return p.overall || 0;
    };

    const skipUnavailable = !!opts.excludeUnavailable;
    const used = new Set();
    const lineup = [];

    for (const slot of slots) {
      let best = null;
      let bestScore = -Infinity;
      for (const p of this.players) {
        if (used.has(p.id)) continue;
        if (skipUnavailable && Team._isUnavailable(p)) continue;
        const score = baseScore(p) * Team._rolePenalty(p, slot);
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
      if (best) {
        used.add(best.id);
        lineup.push(best);
      }
    }

    // Special player — guaranteed in the user team's XI. If the
    // greedy pass didn't already include them, swap them in for
    // the lowest-scoring forward (or last picked, as fallback).
    if (this.teamName === "You") {
      const special = this.players.find((p) => p.name === "Nguyễn Thế Chí Vỹ");
      if (special && !used.has(special.id)) {
        const fwdSet = new Set(["ST", "CF", "CAM", "LW", "RW"]);
        let weakestIdx = -1,
          weakestScore = Infinity;
        slots.forEach((slot, i) => {
          if (fwdSet.has(slot) && lineup[i]) {
            const s = baseScore(lineup[i]);
            if (s < weakestScore) {
              weakestScore = s;
              weakestIdx = i;
            }
          }
        });
        if (weakestIdx === -1) weakestIdx = lineup.length - 1;
        if (weakestIdx >= 0 && lineup[weakestIdx]) {
          used.delete(lineup[weakestIdx].id);
          lineup[weakestIdx] = special;
          used.add(special.id);
        }
      }
    }

    // Fill any shortfall (squad short of 11) with best remaining.
    if (lineup.length < needed) {
      const rest = this.players
        .filter((p) => !used.has(p.id))
        .sort((a, b) => baseScore(b) - baseScore(a));
      for (const p of rest) {
        if (lineup.length >= needed) break;
        lineup.push(p);
        used.add(p.id);
      }
    }

    this.startingXI = lineup.slice(0, needed);
    this.bench = this.players.filter((p) => !used.has(p.id));

    // When auto-picking with excludeUnavailable, sink suspended /
    // injured players to the end of the bench. The Squad/Tactic
    // UI splits the bench at index MAX_BENCH (9): first 9 are the
    // matchday Bench, the rest are Reserve. Putting unavailables
    // at the tail effectively moves them into Reserve. Within
    // each availability group we sort by baseScore so the bench
    // still leads with the best available substitutes.
    if (skipUnavailable && this.bench.length > 1) {
      this.bench.sort((a, b) => {
        const au = Team._isUnavailable(a) ? 1 : 0;
        const bu = Team._isUnavailable(b) ? 1 : 0;
        if (au !== bu) return au - bu; // available first
        return baseScore(b) - baseScore(a); // then best score
      });
    }

    this.onField = this.startingXI.map((p) => ({ ...p, isOnField: true }));

    // Force each onField slot to play its formation-expected role.
    // Natural positions are preserved so the efficiency penalty
    // (and out-of-position UI warning) still kicks in for mismatches.
    this.assignSlotPositions(formation);
    // Bench players go back to their natural position label.
    this.bench.forEach((p) => {
      p.position = p.naturalPosition || p.position;
    });
  }

  // Strict natural-position picker. Two-pass:
  //   Pass 1: per slot, the highest-overall player whose
  //           naturalPosition exactly matches the slot
  //           (Team._rolePenalty === 1.0).
  //   Pass 2: any slot still empty gets filled by best
  //           overall × _rolePenalty fallback (same penalty
  //           ladder as setupSquad: secondary 0.88, family
  //           0.72, cross 0.5).
  // The result is "best natural fit per slot" with no regard
  // for total team strength — e.g. a top-rated CM is NOT
  // pulled into a CB slot to lift the side's overall rating
  // when there is a weaker natural CB available.
  setupSquadByPositionPurity(formation, opts = {}) {
    // `opts.slots` overrides per-slot role — see setupSquad above.
    const slots =
      opts.slots ||
      Team.SLOT_POSITIONS[formation] ||
      Team.SLOT_POSITIONS["442"];
    const needed = slots.length;
    const skipUnavailable = !!opts.excludeUnavailable;
    const used = new Set();
    const lineup = new Array(needed).fill(null);

    // Pass 1 — exact natural fits per slot
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      let best = null,
        bestOvr = -Infinity;
      for (const p of this.players) {
        if (used.has(p.id)) continue;
        if (skipUnavailable && Team._isUnavailable(p)) continue;
        if (Team._rolePenalty(p, slot) !== 1.0) continue;
        const ovr = p.overall || 0;
        if (ovr > bestOvr) {
          bestOvr = ovr;
          best = p;
        }
      }
      if (best) {
        used.add(best.id);
        lineup[i] = best;
      }
    }

    // Pass 2 — fall back to best fit-weighted score for any
    // slots without a natural option in the squad.
    for (let i = 0; i < needed; i++) {
      if (lineup[i]) continue;
      const slot = slots[i];
      let best = null,
        bestScore = -Infinity;
      for (const p of this.players) {
        if (used.has(p.id)) continue;
        if (skipUnavailable && Team._isUnavailable(p)) continue;
        const score = (p.overall || 0) * Team._rolePenalty(p, slot);
        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
      if (best) {
        used.add(best.id);
        lineup[i] = best;
      }
    }

    this.startingXI = lineup.filter(Boolean).slice(0, needed);
    this.bench = this.players.filter((p) => !used.has(p.id));

    // Bench sorted by overall desc; suspended/injured sink to
    // the tail so they end up in Reserve (UI splits at index 9).
    if (this.bench.length > 1) {
      this.bench.sort((a, b) => {
        const au = Team._isUnavailable(a) ? 1 : 0;
        const bu = Team._isUnavailable(b) ? 1 : 0;
        if (au !== bu) return au - bu;
        return (b.overall || 0) - (a.overall || 0);
      });
    }

    this.onField = this.startingXI.map((p) => ({ ...p, isOnField: true }));
    this.assignSlotPositions(formation);
    this.bench.forEach((p) => {
      p.position = p.naturalPosition || p.position;
    });
  }

  // Same shape as setupSquad but seeded with an explicit ID list
  // (saved Clubhouse Tactic lineup). Honors the order exactly so
  // the user's XI choice survives a reset / reload. Any missing or
  // dead IDs fall through to setupSquad's greedy tail-fill so the
  // pitch never ends up under 11 players.
  setupSquadWithLineup(formation, lineupIds) {
    if (!Array.isArray(lineupIds) || !lineupIds.length) {
      return this.setupSquad(formation);
    }
    const slots = Team.SLOT_POSITIONS[formation] || Team.SLOT_POSITIONS["442"];
    const needed = slots.length;

    const used = new Set();
    const lineup = [];
    for (const id of lineupIds) {
      if (lineup.length >= needed) break;
      const p = this.players.find((pl) => pl.id === id);
      if (p && !used.has(p.id)) {
        used.add(p.id);
        lineup.push(p);
      }
    }

    // Greedy fill for any slots left short (stale IDs, traded
    // players, etc.) — picks by overall × role-fit for the
    // remaining slot label.
    if (lineup.length < needed) {
      const filled = lineup.length;
      for (let i = filled; i < needed; i++) {
        const slot = slots[i];
        let best = null,
          bestScore = -Infinity;
        for (const p of this.players) {
          if (used.has(p.id)) continue;
          const score = (p.overall || 0) * Team._rolePenalty(p, slot);
          if (score > bestScore) {
            bestScore = score;
            best = p;
          }
        }
        if (best) {
          used.add(best.id);
          lineup.push(best);
        }
      }
    }

    this.startingXI = lineup.slice(0, needed);
    this.bench = this.players.filter((p) => !used.has(p.id));
    this.onField = this.startingXI.map((p) => ({ ...p, isOnField: true }));
    this.assignSlotPositions(formation);
    this.bench.forEach((p) => {
      p.position = p.naturalPosition || p.position;
    });
  }

  // Set each onField player's `position` to match the formation slot they occupy.
  // No-op if the squad doesn't have exactly 11 players (e.g. after a red card).
  assignSlotPositions(formation) {
    const slots = Team.SLOT_POSITIONS[formation];
    if (!slots || this.onField.length !== slots.length) return;
    this.onField.forEach((p, idx) => {
      p.position = slots[idx];
    });
  }

  getRandomPlayer(onFieldOnly = false) {
    const pool = onFieldOnly ? this.onField : this.players;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  makeSubstitution() {
    if (this.bench.length === 0) return null;

    const playerOut =
      this.onField[Math.floor(Math.random() * this.onField.length)];
    const playerIn = this.bench[0];

    const outIndex = this.onField.indexOf(playerOut);
    this.onField[outIndex] = playerIn;
    this.bench = this.bench.filter((p) => p.id !== playerIn.id);
    this.bench.push(playerOut);

    return { playerOut, playerIn };
  }
}

// ─────────────────────────────────────────────────────────────────────
// FootballRules — single source of truth for all in-match rule logic.
// Stateful per match: tracks yellow cards, send-offs and sub quotas.
// ─────────────────────────────────────────────────────────────────────
class FootballRules {
  constructor() {
    this.yellowCards = new Map(); // player.id → yellow count
    this.sentOff = new Set(); // player.id
    this.subCount = { player: 0, cpu: 0 };
    this.MAX_SUBS = 5;
  }

  reset() {
    this.yellowCards.clear();
    this.sentOff.clear();
    this.subCount = { player: 0, cpu: 0 };
  }

  isSentOff(player) {
    return this.sentOff.has(player.id);
  }
  yellowCount(player) {
    return this.yellowCards.get(player.id) || 0;
  }
  canSubstitute(teamKey) {
    return this.subCount[teamKey] < this.MAX_SUBS;
  }
  subsRemaining(teamKey) {
    return this.MAX_SUBS - this.subCount[teamKey];
  }
  recordSub(teamKey) {
    this.subCount[teamKey]++;
  }

  // Convert real elapsed seconds (60-second match) to a display match-minute (1–90).
  getMatchMinute(timeRemaining) {
    const elapsed = Math.max(0, 60 - timeRemaining);
    return Math.max(1, Math.min(90, Math.round((elapsed / 60) * 90)));
  }

  // Issue a card to a player.
  // Returns null if the player is already sent off.
  // Returns { cardType: 'yellow' | 'second_yellow' | 'red', sendOff: boolean }
  issueCard(player, requestedType) {
    if (this.isSentOff(player)) return null;

    let cardType = requestedType;
    let sendOff = false;

    if (requestedType === "yellow") {
      const newCount = (this.yellowCards.get(player.id) || 0) + 1;
      this.yellowCards.set(player.id, newCount);
      if (newCount >= 2) {
        cardType = "second_yellow";
        sendOff = true;
      }
    } else {
      sendOff = true; // direct red
    }

    if (sendOff) this.sentOff.add(player.id);
    return { cardType, sendOff };
  }

  // Remove a sent-off player from the team's onField array.
  removeFromField(teamObj, player) {
    const idx = teamObj.onField.findIndex((p) => p.id === player.id);
    if (idx !== -1) teamObj.onField.splice(idx, 1);
  }

  // Handle GK being sent off.
  // Brings backup GK from bench (uses a sub slot) if available,
  // otherwise converts the best outfield defender to emergency GK.
  handleGKSendOff(teamObj, teamKey, addEvent) {
    const benchGK = teamObj.bench.find(
      (p) => p.position === "GK" && !this.isSentOff(p),
    );

    if (benchGK && this.canSubstitute(teamKey)) {
      teamObj.onField.push({ ...benchGK, isOnField: true });
      teamObj.bench = teamObj.bench.filter((p) => p.id !== benchGK.id);
      this.recordSub(teamKey);
      addEvent(
        `🧤 Emergency GK sub — <b class="ev-name">${benchGK.name}</b> comes on in goal!`,
        "save",
        teamKey,
      );
    } else {
      // No GK on bench or no sub slots left — outfield player takes the gloves
      const priority = ["CB", "CDM", "LB", "RB", "CM", "LWB", "RWB"];
      let emergency = null;
      for (const pos of priority) {
        emergency = teamObj.onField.find((p) => p.position === pos);
        if (emergency) break;
      }
      if (!emergency) emergency = teamObj.onField[0];
      if (emergency) {
        const oldPos = emergency.position;
        emergency.position = "GK";
        addEvent(
          `🧤 <b class="ev-name">${emergency.name}</b> (${oldPos}) takes the gloves — emergency goalkeeper!`,
          "save",
          teamKey,
        );
      }
    }
  }
}

class FootballSimulator {
  constructor(opts = {}) {
    console.log("FootballSimulator constructor starting...");

    // NonLive mode runs the same match-event logic as Live but with
    // animation + timing bypassed. Caller is `LeagueGenerator` (or a
    // future bulk simulator) using `simulateNonLive(...)`; it skips
    // the UI/DOM setup since none of it is needed for stat output.
    this._nonLive = !!opts.nonLive;

    // Verify that all required classes exist (skipped under nonLive
    // since neither PitchRenderer nor MatchFlow is used in headless mode).
    if (!this._nonLive) {
      if (typeof PitchRenderer === "undefined") {
        throw new Error("PitchRenderer class not found");
      }
      if (typeof AnimationEngine === "undefined") {
        throw new Error("AnimationEngine class not found");
      }
      if (typeof MatchFlow === "undefined") {
        throw new Error(
          "MatchFlow class not found — ensure game-flow.js is loaded before football-sim.js",
        );
      }
    }

    this.isPreMatch = true;
    this.playerFormation = "442";
    this.cpuFormation = null;
    this.playerTeam = null;
    this.cpuTeam = null;
    this.playerScore = 0;
    this.cpuScore = 0;
    this.timeRemaining = 60;
    this.isRunning = false;
    this.isPaused = false;
    // Set by set-piece events (corner / free kick / penalty /
    // throw-in / goal kick) to push the NEXT event tick out
    // by N extra ms — players need time to walk into their
    // set-piece positions and a beat of tension should build
    // before the kick. runMatch's tickEvent reads + clears
    // this each cycle. Scaled by matchSpeed multiplier like
    // the base tick.
    this._nextTickDelay = 0;
    this.stats = {
      playerShots: 0,
      cpuShots: 0,
      playerShotsOnTarget: 0,
      cpuShotsOnTarget: 0,
      playerTackles: 0,
      cpuTackles: 0,
      playerPasses: 0,
      cpuPasses: 0,
      playerPassesCompleted: 0,
      cpuPassesCompleted: 0,
      playerCorners: 0,
      cpuCorners: 0,
      playerFouls: 0,
      cpuFouls: 0,
      playerOffsides: 0,
      cpuOffsides: 0,
      playerFreeKicks: 0,
      cpuFreeKicks: 0,
      playerPossession: 50,
      cpuPossession: 50,
    };
    this.selectedPlayerOut = null;
    this.selectedPlayerIn = null;
    this.goals = [];
    this.substitutions = [];
    this.cardData = { player: [], cpu: [] };
    this.teamInstruction = "neutral"; // kept for legacy compat
    this.tactics = {
      mentality: "normal",
      closingDown: "standard",
      tackling: "normal",
      passing: "mixed",
      marking: "zonal",
      timeWasting: "mixed",
      counterAttack: "no",
      autoSubs: { onInjury: "on", onStamina: "off", onPerformance: "off" },
    };
    // Restore previously-saved tactics + formation if a career is in progress
    const savedTactics =
      typeof GameStorage !== "undefined" ? GameStorage.loadTactics() : null;
    if (savedTactics) {
      if (savedTactics.tactics)
        this.tactics = { ...this.tactics, ...savedTactics.tactics };
      if (savedTactics.formation) this.playerFormation = savedTactics.formation;
    }
    this.momentum = 50; // 0=CPU dominates, 100=player dominates
    this._attackPhase = null; // null | 'buildup' | 'progression' | 'danger'
    this._attackTeam = null; // 'player' | 'cpu'
    this._phaseTicks = 0;
    // Where on the pitch the current ball action is — 5 bands × 3 lanes (matches debug grid).
    // Updated by every phase tick and every event so the visual layer can place the ball.
    this._attackBand = 2; // 0…4 (left-to-right on screen, 0 = player goal end, 4 = CPU goal end)
    this._attackLane = 1; // 0…2 (top to bottom)
    // Normal is the standard game pace — every animation has room to
    // finish before the next event tick fires, set-piece pauses read
    // naturally, and the speed/visibility scaling for ball + player
    // motion was tuned around this. Fast is for skip-through; Slow for
    // close inspection. A loaded save file's stored speed (line 4445)
    // overrides this default.
    this.matchSpeed = "normal"; // 'slow' | 'normal' | 'fast'
    this._cpuLastFormationChangeMinute = 0; // CPU AI cooldown tracker

    // Carrier-pursuit system — lazily created in _onBallReceived
    // once matchFlow is mounted (Live engine only). Holds the
    // per-reception decision cache.
    this.pursuit = null;
    this._pursuitLog = []; // ring buffer of recent decisions, for debug

    // NonLive shortcut: skip every UI/DOM/audio dependency. Audio,
    // dramatic overlay, pitch renderer, animation engine, saved
    // settings, and the saved-team load are all no-ops in headless
    // mode. The caller (simulateNonLive) wires teams directly.
    if (this._nonLive) {
      this.audio = null;
      this.dramatic = null;
      this.pitchRenderer = null;
      this.animationEngine = null;
      this.matchFlow = null;
      this.rules = new FootballRules();
      this._eventLog = [];
      return;
    }

    this.audio = typeof AudioFx !== "undefined" ? new AudioFx() : null;
    this.dramatic =
      typeof DramaticOverlay !== "undefined" ? new DramaticOverlay(this) : null;
    // Apply saved settings (mute / volume / match speed) before any audio plays
    if (typeof GameStorage !== "undefined") {
      const s = GameStorage.loadSettings();
      if (this.audio) {
        this.audio.setMuted(!!s.muted);
        if (typeof s.volume === "number") this.audio.setVolume(s.volume);
      }
      if (s.speed) this.matchSpeed = s.speed;
    }
    // (Legacy `this.debugMode` removed — DEBUG state lives in
    // localStorage `fsim_debug` and is read via _isDebug().)
    this._timerClickCount = 0;
    this._timerClickTimer = null;
    this.rules = new FootballRules();
    console.log("Creating PitchRenderer...");
    this.pitchRenderer = new PitchRenderer();
    console.log("Creating AnimationEngine...");
    this.animationEngine = new AnimationEngine(this.pitchRenderer);
    this.matchFlow = null;
    console.log("Initializing pre-match team...");
    // Restore the player team from storage if a career snapshot exists;
    // otherwise generate a fresh "You" squad as before.
    const savedTeam =
      typeof GameStorage !== "undefined" ? GameStorage.loadPlayerTeam() : null;
    if (
      savedTeam &&
      Array.isArray(savedTeam.players) &&
      savedTeam.players.length
    ) {
      console.log("Restoring saved player team:", savedTeam.clubName);
      this.playerTeam = new Team("You", null, savedTeam);
      // Sync the league's user-club roster to this.playerTeam
      // so finance / standings / Manager's Office all read the
      // same squad. Legacy saves had them as separate arrays.
      try {
        const lg = GameStorage.loadLeague();
        const uc = lg?.find((c) => c.isUserClub);
        if (uc && uc.players !== this.playerTeam.players) {
          uc.players = this.playerTeam.players;
          GameStorage.saveLeague(lg);
        }
      } catch (e) {}
    } else {
      this.playerTeam = new Team("You");
    }
    // Seed the XI from the saved lineup when available, so the
    // user's chosen Tactics & XI selection survives a page refresh.
    // Falls back to greedy setupSquad if no lineup was stored (legacy
    // saves) or if all the stored IDs went stale.
    const restoredLineup = this.playerTeam._restoredLineup;
    if (restoredLineup && restoredLineup.length) {
      this.playerTeam.setupSquadWithLineup(
        this.playerFormation,
        restoredLineup,
      );
    } else {
      this.playerTeam.setupSquad(this.playerFormation);
    }
    // One-shot field cleanup so the team object doesn't carry
    // restore-only state around forever.
    delete this.playerTeam._restoredLineup;
    // Persist now — AFTER setupSquad has populated onField — so
    // any migration-time mutations (back-filled moraleScore,
    // nameFormat, injected middle names, …) AND the resolved
    // lineup are flushed. Doing the save before setupSquad would
    // write `lineup: []` because onField was still empty, which
    // is exactly the bug that left the Tactic view re-shuffled
    // on every refresh.
    if (savedTeam) {
      try {
        GameStorage.savePlayerTeam(this.playerTeam.serialize());
      } catch (e) {}
    }
    console.log("Setting up event listeners...");
    this.setupEventListeners();
    console.log("FootballSimulator constructor complete");
  }

  setupEventListeners() {
    try {
      console.log("setupEventListeners: Starting");
      // Formation buttons inside .mgmt-panel are wired via the
      // delegated handler in _wireMgmtPanelHandlers(). Only the
      // legacy formationScreen still needs direct listeners.
      document
        .querySelectorAll("#formationScreen .formation-btn")
        .forEach((btn) => {
          btn.addEventListener("click", () => this.selectFormation(btn));
        });

      const startBtn = document.getElementById("startBtn");
      if (startBtn) {
        console.log("setupEventListeners: Setting up Start button");
        startBtn.addEventListener("click", () => {
          console.log("Start button clicked");
          this.startMatch();
        });
      } else {
        console.warn("setupEventListeners: Start button not found");
      }

      const pauseBtn = document.getElementById("pauseBtn");
      if (pauseBtn)
        pauseBtn.addEventListener("click", () => this.togglePause());

      // Mute toggle for synthetic match sounds. Also serves as the first-gesture
      // trigger for AudioContext init on some browsers.
      const muteBtn = document.getElementById("muteBtn");
      if (muteBtn) {
        // Settings (incl. muted) were already applied in the constructor —
        // here we just reflect that state in the button + wire the click.
        const startMuted = !!this.audio?.muted;
        muteBtn.textContent = startMuted ? "🔇" : "🔊";
        muteBtn.classList.toggle("muted", startMuted);
        muteBtn.addEventListener("click", () => {
          if (!this.audio) return;
          this.audio.setMuted(!this.audio.muted);
          muteBtn.textContent = this.audio.muted ? "🔇" : "🔊";
          muteBtn.classList.toggle("muted", this.audio.muted);
          if (typeof GameStorage !== "undefined") {
            GameStorage.saveSettings({ muted: this.audio.muted });
          }
          if (!this.audio.muted) this.audio.click();
        });
      }

      // Triple-click on the match clock toggles debug mode (zone-rating overlay).
      const timerEl = document.getElementById("timer");
      if (timerEl)
        timerEl.addEventListener("click", () => this._registerTimerClick());

      const manageBtn = document.getElementById("manageBtn");
      if (manageBtn)
        manageBtn.addEventListener("click", () => this.openManagement());

      // Resume Match button inside .mgmt-panel is wired via
      // MgmtComponents.setPrimaryAction() in renderManagementPanel.

      const backToClubhouseBtn = document.getElementById("backToClubhouseBtn");
      if (backToClubhouseBtn)
        backToClubhouseBtn.addEventListener("click", () => {
          this._finalizeMatchDay();
        });

      // Tactic buttons inside .mgmt-panel are wired via the
      // delegated handler in _wireMgmtPanelHandlers().
      document.querySelectorAll(".speed-btn").forEach((btn) => {
        btn.addEventListener("click", () =>
          this.setMatchSpeed(btn.dataset.speed),
        );
      });

      // Top floating menu bar + hamburger dropdown
      this.setupTopMenu();
      // Floating bottom nav (back / forward) + nav stack init
      this._initNavStack();
      // Mount the two mgmt-components variants:
      //   .match-mgmt-host → Match Management layout (in-game)
      //   .tactic-host     → Tactic layout (clubhouse planning)
      // Each host owns its own .mgmt-panel scope so per-screen
      // state (open overlays, pending subs) stays isolated.
      if (typeof MgmtComponents !== "undefined") {
        document
          .querySelectorAll(".match-mgmt-host, .tactic-host")
          .forEach((host) => {
            MgmtComponents.mount(host);
          });
        this._wireMgmtPanelHandlers();
      }

      // First-run onboarding: prompt for a manager name if none saved.
      // If a manager + league already exist, skip onboarding and land
      // directly on the Clubhouse.
      this.setupOnboarding();
      if (typeof GameStorage !== "undefined") {
        const mgr = GameStorage.loadManager();
        if (!mgr || !mgr.name) {
          this._showOnboarding();
        } else {
          this._refreshManagerLabel();
          this._refreshDateLabel();
          if (mgr.clubName) {
            // Defer until the management panel render is finished so
            // switchScreen finds the clubhouse partial in the DOM.
            setTimeout(() => this._enterClubhouse(), 0);
          }
        }
      }

      // Render management panel now that team is initialized
      this.renderManagementPanel();
    } catch (error) {
      console.error("Error setting up event listeners:", error);
    }
  }

  // ─── Top floating menu bar (hamburger dropdown) ──────────────────
  setupTopMenu() {
    const hamb = document.getElementById("hamburgerBtn");
    const drop = document.getElementById("topMenuDropdown");
    if (!hamb || !drop) return;

    const setOpen = (open) => {
      drop.style.display = open ? "block" : "none";
      hamb.setAttribute("aria-expanded", String(open));
      if (open) this._refreshTopMenuState();
    };
    const isOpen = () => drop.style.display !== "none";

    hamb.addEventListener("click", (e) => {
      e.stopPropagation();
      setOpen(!isOpen());
    });

    // Click outside → close. Use capture so it runs before item clicks
    // close the menu prematurely.
    document.addEventListener("click", (e) => {
      if (!isOpen()) return;
      if (drop.contains(e.target) || e.target === hamb) return;
      setOpen(false);
    });

    // Esc → close
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen()) setOpen(false);
    });

    // Menu item actions
    drop.querySelectorAll("[data-menu-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const action = btn.dataset.menuAction;
        const oneShot = action === "show-history" || action === "reset-career";
        this._handleMenuAction(action);
        this._refreshTopMenuState();
        if (oneShot) setOpen(false);
      });
    });

    // Initial labels (mute / speed / debug)
    this._refreshTopMenuState();
  }

  // Refreshes the right-aligned "On / Fast / Off" labels in the dropdown
  _refreshTopMenuState() {
    const sound = document.getElementById("tmSoundState");
    if (sound) sound.textContent = this.audio?.muted ? "Off" : "On";
    const speed = document.getElementById("tmSpeedState");
    if (speed && this.matchSpeed) {
      speed.textContent =
        this.matchSpeed.charAt(0).toUpperCase() + this.matchSpeed.slice(1);
    }
    // (Debug-overlay menu item was removed in favour of the
    // unified _isDebug() toggle reached by triple-tapping the
    // city name or the match clock.)

    // Pause — only meaningful while a match is running. Disable
    // (and dim the label) otherwise so it's obvious it's a no-op.
    const pauseBtn = document.getElementById("tmPauseBtn");
    const pauseState = document.getElementById("tmPauseState");
    const inMatch = !!this.isRunning;
    if (pauseBtn) pauseBtn.disabled = !inMatch;
    if (pauseState)
      pauseState.textContent = !inMatch
        ? "—"
        : this.isPaused
          ? "Paused"
          : "Running";
  }

  _handleMenuAction(action) {
    switch (action) {
      case "toggle-sound": {
        if (!this.audio) return;
        this.audio.setMuted(!this.audio.muted);
        if (typeof GameStorage !== "undefined") {
          GameStorage.saveSettings({ muted: this.audio.muted });
        }
        // Keep the existing in-match mute button in sync if it's mounted
        const btn = document.getElementById("muteBtn");
        if (btn) {
          btn.textContent = this.audio.muted ? "🔇" : "🔊";
          btn.classList.toggle("muted", this.audio.muted);
        }
        if (!this.audio.muted) this.audio.click();
        break;
      }
      case "cycle-speed": {
        const order = ["fast", "normal", "slow"];
        const idx = order.indexOf(this.matchSpeed);
        const next = order[(idx + 1) % order.length];
        this.setMatchSpeed(next);
        break;
      }
      case "toggle-pause": {
        // No-op when no match is running (the button is
        // disabled in that state anyway).
        if (!this.isRunning) return;
        this.togglePause();
        break;
      }
      case "show-history": {
        this._showHistoryModal();
        break;
      }
      case "reset-career": {
        const mgr =
          typeof GameStorage !== "undefined" ? GameStorage.loadManager() : null;
        const who = mgr?.name ? ` for ${mgr.name}` : "";
        const ok = window.confirm(
          `Reset career${who}?\n\n` +
            "This will PERMANENTLY ERASE all historical data — your " +
            "manager profile, saved squad, tactics, and match history. " +
            "Settings (sound / speed) are kept.\n\n" +
            "You will be returned to the welcome screen to create a new manager. " +
            "Are you sure you want to proceed?",
        );
        if (ok && typeof this.resetCareer === "function") {
          this.resetCareer();
        }
        break;
      }
    }
  }

  // Match-history modal — two-state. List view (clickable rows) and
  // detail view (full match report). Built ad-hoc on each open so it
  // always reflects the latest persisted data.
  _showHistoryModal() {
    const history =
      typeof GameStorage !== "undefined" ? GameStorage.loadHistory() : [];
    let modal = document.getElementById("historyModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "historyModal";
      modal.className = "modal-overlay";
      document.body.appendChild(modal);
    }
    this._renderHistoryList(modal, history);
    modal.classList.add("active");
    modal.onclick = (e) => {
      if (e.target === modal) modal.classList.remove("active");
    };
  }

  _renderHistoryList(modal, history) {
    const body = history.length
      ? history
          .slice()
          .reverse()
          .map((m, revIdx) => {
            const realIdx = history.length - 1 - revIdx;
            const win =
              m.playerScore > m.cpuScore
                ? "W"
                : m.playerScore < m.cpuScore
                  ? "L"
                  : "D";
            let dateStr = "";
            try {
              dateStr = new Date(m.date).toLocaleString();
            } catch (e) {
              dateStr = m.date || "";
            }
            const scorers = (m.goals || [])
              .map((g) => `${g.scorer || "?"} ${g.minute}'`)
              .join(", ");
            return `<div class="tm-hist-row tm-hist-clickable" data-history-idx="${realIdx}" role="button" tabindex="0">
                            <span class="tm-result ${win}">${win}</span>
                            <span class="tm-score">${m.playerScore}–${m.cpuScore}</span>
                            <span class="tm-opponent">${m.cpuTeam || "Opponent"}</span>
                            <span class="tm-date">${dateStr}</span>
                            ${scorers ? `<div class="tm-scorers">⚽ ${scorers}</div>` : ""}
                        </div>`;
          })
          .join("")
      : `<div class="tm-hist-empty">No matches played yet — finish a match to log it here.</div>`;

    modal.innerHTML = `
                    <div class="modal-card">
                        <div class="modal-head">
                            <span>Match History${history.length ? ` (${history.length})` : ""}</span>
                            <button class="modal-close" aria-label="Close">×</button>
                        </div>
                        <div class="modal-body">${body}</div>
                    </div>`;
    modal
      .querySelector(".modal-close")
      .addEventListener("click", () => modal.classList.remove("active"));
    modal.querySelectorAll(".tm-hist-clickable").forEach((row) => {
      const open = () => {
        const idx = parseInt(row.dataset.historyIdx, 10);
        this._renderHistoryDetail(modal, history, idx);
      };
      row.addEventListener("click", open);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    });
  }

  _renderHistoryDetail(modal, history, idx) {
    const m = history[idx];
    if (!m) return;
    const win =
      m.playerScore > m.cpuScore ? "W" : m.playerScore < m.cpuScore ? "L" : "D";
    const dateStr = (() => {
      try {
        return new Date(m.date).toLocaleString();
      } catch {
        return m.date || "";
      }
    })();
    const ts = m.teamStats || {};

    // Helper: 0-safe percentage
    const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

    // Per-team match stats table
    const statRow = (label, p, c, suffix = "") => `
                    <div class="tm-stat-row">
                        <span class="tm-stat-num">${p ?? 0}${suffix}</span>
                        <span class="tm-stat-label">${label}</span>
                        <span class="tm-stat-num">${c ?? 0}${suffix}</span>
                    </div>`;
    const teamStatsHtml = `
                    <div class="tm-stat-table">
                        <div class="tm-stat-head">
                            <span>${m.playerTeam || "You"}</span>
                            <span>Match stats</span>
                            <span>${m.cpuTeam || "CPU"}</span>
                        </div>
                        ${statRow("Possession", ts.playerPossession ?? 50, ts.cpuPossession ?? 50, "%")}
                        ${statRow("Shots", ts.playerShots, ts.cpuShots)}
                        ${statRow("Shots on target", ts.playerShotsOnTarget, ts.cpuShotsOnTarget)}
                        ${statRow("Passes", ts.playerPasses, ts.cpuPasses)}
                        ${statRow("Pass %", pct(ts.playerPassesCompleted, ts.playerPasses), pct(ts.cpuPassesCompleted, ts.cpuPasses), "%")}
                        ${statRow("Tackles", ts.playerTackles, ts.cpuTackles)}
                        ${statRow("Corners", ts.playerCorners, ts.cpuCorners)}
                        ${statRow("Fouls", ts.playerFouls, ts.cpuFouls)}
                        ${statRow("Offsides", ts.playerOffsides, ts.cpuOffsides)}
                        ${statRow("Free kicks", ts.playerFreeKicks, ts.cpuFreeKicks)}
                    </div>`;

    // Goalscorers timeline
    const goalsHtml = (m.goals || []).length
      ? `<div class="tm-section-head">Goalscorers</div>
                       <div class="tm-goal-list">
                           ${m.goals
                             .map((g) => {
                               const teamLabel =
                                 g.team === "player"
                                   ? m.playerTeam || "You"
                                   : m.cpuTeam || "CPU";
                               const assist = g.assister
                                 ? ` <span class="tm-assister">(assist: ${g.assister})</span>`
                                 : "";
                               return `<div class="tm-goal">
                                   <span class="tm-minute">${g.minute || "?"}'</span>
                                   <span class="tm-team-tag tm-team-${g.team}">${teamLabel}</span>
                                   <span class="tm-scorer">⚽ ${g.scorer || "?"}${assist}</span>
                               </div>`;
                             })
                             .join("")}
                       </div>`
      : "";

    // Cards
    const allCards = [
      ...(m.cards?.player || []).map((c) => ({ ...c, team: "player" })),
      ...(m.cards?.cpu || []).map((c) => ({ ...c, team: "cpu" })),
    ].sort((a, b) => (a.time || 0) - (b.time || 0));
    const cardsHtml = allCards.length
      ? `<div class="tm-section-head">Cards</div>
                       <div class="tm-card-list">
                           ${allCards
                             .map((c) => {
                               const teamLabel =
                                 c.team === "player"
                                   ? m.playerTeam || "You"
                                   : m.cpuTeam || "CPU";
                               const icon = c.type === "red" ? "🟥" : "🟨";
                               return `<div class="tm-card-row">
                                   <span class="tm-minute">${c.time}'</span>
                                   <span class="tm-team-tag tm-team-${c.team}">${teamLabel}</span>
                                   <span>${icon} ${c.player}</span>
                               </div>`;
                             })
                             .join("")}
                       </div>`
      : "";

    // Per-player line-ups (top players by rating)
    const lineupHtml = (label, snap) => {
      if (!snap || !snap.lineup?.length) return "";
      return `<div class="tm-lineup">
                        <div class="tm-lineup-head">${label}</div>
                        <div class="tm-lineup-row tm-lineup-head-row">
                            <span>#</span><span>Player</span><span title="Position">Pos</span>
                            <span title="Minutes">Min</span>
                            <span title="Goals">G</span><span title="Assists">A</span>
                            <span title="Shots (on target)">Sh</span>
                            <span title="Pass %">P%</span>
                            <span title="Tackles">T</span>
                            <span title="Cards">C</span>
                            <span title="Rating 1-10">Rating</span>
                        </div>
                        ${snap.lineup
                          .map((pl) => {
                            const ratingClass =
                              pl.rating >= 8
                                ? "r-great"
                                : pl.rating >= 7
                                  ? "r-good"
                                  : pl.rating >= 6
                                    ? "r-ok"
                                    : "r-poor";
                            const passPct =
                              pl.passes > 0
                                ? Math.round(
                                    (pl.passesCompleted / pl.passes) * 100,
                                  )
                                : 0;
                            const cards =
                              (pl.redCards ? "🟥".repeat(pl.redCards) : "") +
                                (pl.yellowCards
                                  ? "🟨".repeat(pl.yellowCards)
                                  : "") || "·";
                            return `<div class="tm-lineup-row">
                                <span>${pl.number ?? "·"}</span>
                                <span class="tm-pl-name">${pl.name}</span>
                                <span class="tm-pl-pos">${pl.position}</span>
                                <span>${pl.minutes}'</span>
                                <span>${pl.goals || "·"}</span>
                                <span>${pl.assists || "·"}</span>
                                <span>${pl.shots}${pl.shotsOnTarget ? ` (${pl.shotsOnTarget})` : ""}</span>
                                <span>${passPct ? passPct + "%" : "·"}</span>
                                <span>${pl.tackles || "·"}</span>
                                <span class="tm-pl-cards">${cards}</span>
                                <span class="tm-pl-rating ${ratingClass}">${pl.rating ? pl.rating.toFixed(1) : "–"}</span>
                            </div>`;
                          })
                          .join("")}
                    </div>`;
    };

    modal.innerHTML = `
                    <div class="modal-card modal-card-wide">
                        <div class="modal-head">
                            <button class="tm-back-btn" aria-label="Back to list">← Back</button>
                            <span>Match Report</span>
                            <button class="modal-close" aria-label="Close">×</button>
                        </div>
                        <div class="modal-body">
                            <div class="tm-match-head">
                                <div class="tm-match-team">${m.playerTeam || "You"}</div>
                                <div class="tm-match-score">
                                    <span class="tm-result-big ${win}">${win}</span>
                                    <span>${m.playerScore} – ${m.cpuScore}</span>
                                </div>
                                <div class="tm-match-team">${m.cpuTeam || "CPU"}</div>
                            </div>
                            <div class="tm-match-sub">${m.playerFormation || ""} vs ${m.cpuFormation || ""} · ${dateStr}</div>
                            ${goalsHtml}
                            ${teamStatsHtml}
                            ${cardsHtml}
                            ${lineupHtml(m.playerTeam || "You", m.playerLineup)}
                            ${lineupHtml(m.cpuTeam || "CPU", m.cpuLineup)}
                        </div>
                    </div>`;
    modal
      .querySelector(".modal-close")
      .addEventListener("click", () => modal.classList.remove("active"));
    modal
      .querySelector(".tm-back-btn")
      .addEventListener("click", () => this._renderHistoryList(modal, history));
  }

  // ─── First-run onboarding — 4-step wizard ────────────────────────
  // Step 1: manager name · 2: nation · 3: city + map · 4: league.
  // Listeners wired ONCE here so re-showing the overlay (e.g. after
  // a reset) doesn't stack handlers.
  setupOnboarding() {
    const overlay = document.getElementById("onboardingOverlay");
    if (!overlay) return;

    this._onbState = { name: "", nation: null, city: null, league: null };

    // Step 1 — name
    const nameInput = document.getElementById("onboardingNameInput");
    const nameNext = document.getElementById("onboardingNextBtn");
    if (nameInput && nameNext) {
      nameInput.addEventListener("input", () => {
        nameNext.disabled = !nameInput.value.trim();
      });
      nameInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !nameNext.disabled) nameNext.click();
      });
      nameNext.addEventListener("click", () => {
        this._onbState.name = nameInput.value.trim();
        if (!this._onbState.name) return;
        this._renderNationStep();
        this._setOnbStep("nation");
      });
    }

    // Step 2 — nation
    const nationNext = document.getElementById("nationNextBtn");
    if (nationNext) {
      nationNext.addEventListener("click", () => {
        if (!this._onbState.nation) return;
        this._renderCityStep();
        this._setOnbStep("city");
      });
    }

    // Step 3 — city
    const cityNext = document.getElementById("cityNextBtn");
    if (cityNext) {
      cityNext.addEventListener("click", () => {
        if (!this._onbState.nation || !this._onbState.city) return;
        // Generate the league using the nation + chosen city
        this._onbState.league =
          typeof LeagueGenerator !== "undefined"
            ? LeagueGenerator.generateLeague(
                this._onbState.nation,
                this._onbState.city.name,
              )
            : [];
        this._renderLeagueStep();
        this._setOnbStep("league");
      });
    }

    // Step 4 — confirm → transition to the init loading screen
    // (Step 5) and run the async world-init pipeline. The pipeline
    // closes the overlay + enters the clubhouse when finished.
    const leagueConfirm = document.getElementById("leagueConfirmBtn");
    if (leagueConfirm) {
      leagueConfirm.addEventListener("click", () => {
        leagueConfirm.disabled = true;
        this._setOnbStep("init");
        this._runWorldInitialization().catch((err) => {
          console.error("World init failed:", err);
          const subtitle = document.getElementById("initSubtitle");
          if (subtitle) {
            subtitle.textContent = "Initialisation failed — check the console.";
            subtitle.style.color = "#ff6b6b";
          }
        });
      });
    }

    // Back buttons (data-onb-back="<step>")
    overlay.querySelectorAll("[data-onb-back]").forEach((btn) => {
      btn.addEventListener("click", () =>
        this._setOnbStep(btn.dataset.onbBack),
      );
    });
  }

  _setOnbStep(step) {
    const overlay = document.getElementById("onboardingOverlay");
    if (!overlay) return;
    overlay.querySelectorAll(".onboarding-step").forEach((el) => {
      el.classList.toggle("active", el.dataset.step === step);
    });
  }

  _showOnboarding() {
    const overlay = document.getElementById("onboardingOverlay");
    if (!overlay) return;
    // Reset wizard to step 1 with a clean slate
    this._onbState = { name: "", nation: null, city: null, league: null };
    const nameInput = document.getElementById("onboardingNameInput");
    const nameNext = document.getElementById("onboardingNextBtn");
    if (nameInput) {
      nameInput.value = "";
      setTimeout(() => nameInput.focus(), 60);
    }
    if (nameNext) nameNext.disabled = true;
    this._setOnbStep("name");
    overlay.classList.add("active");
    overlay.setAttribute("aria-hidden", "false");
    // Close the hamburger if open
    const drop = document.getElementById("topMenuDropdown");
    const hamb = document.getElementById("hamburgerBtn");
    if (drop) drop.style.display = "none";
    if (hamb) hamb.setAttribute("aria-expanded", "false");
  }

  // Step 2 — render the 11-nation grid
  _renderNationStep() {
    const input = document.getElementById("nationSearchInput");
    const dropdown = document.getElementById("nationDropdown");
    const selected = document.getElementById("nationSelected");
    const clearBtn = document.getElementById("nationClearBtn");
    const next = document.getElementById("nationNextBtn");

    // If new controls don't exist, fall back to old grid
    if (!input || !dropdown) {
      this._renderNationStepFallback();
      return;
    }

    // Make sure GLOBAL_NATIONS is available (will be filled by world data load)
    const allNations = GLOBAL_NATIONS || (typeof SEA_NATIONS !== "undefined" ? SEA_NATIONS : []);

    const renderDropdown = (filter = "") => {
      const filterLower = filter.toLowerCase();
      const matches = allNations
        .filter(
          (n) =>
            n.name.toLowerCase().includes(filterLower) ||
            n.code.toLowerCase().includes(filterLower),
        )
        .slice(0, 20); // Limit to 20 results

      dropdown.innerHTML = matches
        .map(
          (n) =>
            `<button class="nation-option" data-nation-code="${n.code}">
                <span class="nation-flag">${n.flag}</span>
                <span class="nation-info">
                  <span class="nation-name">${n.name}</span>
                  <span class="nation-code">${n.code}</span>
                </span>
              </button>`,
        )
        .join("");

      dropdown.querySelectorAll(".nation-option").forEach((btn) => {
        btn.addEventListener("click", () => {
          const code = btn.dataset.nationCode;
          this._onbState.nation = getNationByCode(code);
          this._onbState.city = null;
          updateDisplay();
          dropdown.style.display = "none";
          input.value = "";
          if (next) next.disabled = false;
        });
      });
    };

    const updateDisplay = () => {
      if (this._onbState.nation) {
        const n = this._onbState.nation;
        selected.innerHTML = `<span class="nation-flag">${n.flag}</span> ${n.name}`;
        selected.style.display = "block";
        if (clearBtn) clearBtn.style.display = "inline-block";
      } else {
        selected.style.display = "none";
        if (clearBtn) clearBtn.style.display = "none";
      }
    };

    input.addEventListener("input", (e) => {
      renderDropdown(e.target.value);
      dropdown.style.display = "block";
    });

    input.addEventListener("focus", () => {
      renderDropdown(input.value);
      dropdown.style.display = "block";
    });

    document.addEventListener("click", (e) => {
      const container = document.getElementById("nationSelector");
      if (container && !container.contains(e.target)) {
        dropdown.style.display = "none";
      }
    });

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        this._onbState.nation = null;
        this._onbState.city = null;
        input.value = "";
        updateDisplay();
        if (next) next.disabled = true;
      });
    }

    // Initial render
    renderDropdown();
    updateDisplay();
    if (next) next.disabled = !this._onbState.nation;

    // Pre-select if stepping back
    if (this._onbState.nation) {
      input.value = this._onbState.nation.name;
    }
  }

  _renderNationStepFallback() {
    // Keep old SEA_NATIONS grid for backward compatibility
    const grid = document.getElementById("nationGrid");
    const next = document.getElementById("nationNextBtn");
    if (!grid || typeof SEA_NATIONS === "undefined") return;
    grid.innerHTML = SEA_NATIONS.map(
      (n) => `
                    <button class="nation-btn" data-nation-code="${n.code}">
                        <span class="nation-flag">${n.flag}</span>
                        <span class="nation-name">${n.name}</span>
                    </button>
                `,
    ).join("");
    grid.querySelectorAll(".nation-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.dataset.nationCode;
        this._onbState.nation = getNationByCode(code);
        this._onbState.city = null;
        grid
          .querySelectorAll(".nation-btn")
          .forEach((b) => b.classList.toggle("selected", b === btn));
        if (next) next.disabled = false;
      });
    });
    if (next) next.disabled = !this._onbState.nation;
    if (this._onbState.nation) {
      const sel = grid.querySelector(
        `[data-nation-code="${this._onbState.nation.code}"]`,
      );
      if (sel) sel.classList.add("selected");
    }
  }

  // Step 3 — city list + interactive map
  _renderCityStep() {
    const nation = this._onbState.nation;
    if (!nation) return;
    const title = document.getElementById("cityStepTitle");
    if (title)
      title.textContent = `Pick your home city — ${nation.flag} ${nation.name}`;

    const list = document.getElementById("cityList");
    const next = document.getElementById("cityNextBtn");
    const map = document.getElementById("countryMap");
    if (!list || !map || !next) return;

    // City list
    list.innerHTML = nation.cities
      .map(
        (c) => `
                    <button class="city-item" data-city-name="${c.name}">${c.name}</button>
                `,
      )
      .join("");

    // Map SVG: country outline + city dots
    if (nation.outline) {
      // SEA nations with stylized maps
      map.innerHTML = `
                      <polygon class="map-outline" points="${nation.outline}"/>
                      ${nation.cities
                        .map(
                          (c) => `
                          <g class="map-city" data-city-name="${c.name}" tabindex="0">
                              <circle class="map-dot" cx="${c.x}" cy="${c.y}" r="1.4"/>
                              <text class="map-label" x="${c.x + 2}" y="${c.y + 1}">${c.name}</text>
                          </g>
                      `,
                        )
                        .join("")}
                  `;
    } else {
      // Non-SEA nations: grid background + city dots
      map.innerHTML = `
                      <rect class="map-grid-bg" x="0" y="0" width="100" height="100" fill="#f0f0f0" stroke="#ccc" stroke-width="0.5"/>
                      ${nation.cities
                        .map(
                          (c, i) => `
                          <g class="map-city" data-city-name="${c.name}" tabindex="0">
                              <circle class="map-dot" cx="${c.x}" cy="${c.y}" r="1.4" fill="#0066cc" opacity="0.7"/>
                              <text class="map-label" x="${c.x + 1}" y="${c.y - 1}" font-size="2" fill="#333">${c.name}</text>
                          </g>
                      `,
                        )
                        .join("")}
                  `;
    }

    const selectCity = (name) => {
      const city = nation.cities.find((c) => c.name === name);
      if (!city) return;
      this._onbState.city = city;
      list
        .querySelectorAll(".city-item")
        .forEach((el) =>
          el.classList.toggle("selected", el.dataset.cityName === name),
        );
      map
        .querySelectorAll(".map-city")
        .forEach((el) =>
          el.classList.toggle("selected", el.dataset.cityName === name),
        );
      map.querySelectorAll(".map-city .map-dot").forEach((el) => {
        const parent = el.parentNode;
        el.setAttribute(
          "r",
          parent.classList.contains("selected") ? "2.2" : "1.4",
        );
      });
      next.disabled = false;
    };
    list.querySelectorAll(".city-item").forEach((el) => {
      el.addEventListener("click", () => selectCity(el.dataset.cityName));
    });
    map.querySelectorAll(".map-city").forEach((el) => {
      el.addEventListener("click", () => selectCity(el.dataset.cityName));
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectCity(el.dataset.cityName);
        }
      });
    });

    next.disabled = !this._onbState.city;
    if (this._onbState.city) selectCity(this._onbState.city.name);
  }

  // Step 4 — preview league table, awaiting confirm
  _renderLeagueStep() {
    const wrap = document.getElementById("leaguePreview");
    const intro = document.getElementById("leagueIntro");
    if (!wrap) return;
    const clubs = this._onbState.league || [];
    if (intro && this._onbState.nation) {
      intro.textContent = `Here are the 10 ${this._onbState.nation.name} clubs you'll be competing with this season. Yours is highlighted.`;
    }
    const ordered =
      typeof LeagueGenerator !== "undefined"
        ? LeagueGenerator.sortTable(clubs)
        : clubs.slice();
    wrap.innerHTML = `
                    <div class="league-row header">
                        <span class="lp-num">#</span>
                        <span></span>
                        <span class="lp-name">Club</span>
                        <span class="lp-num">P</span>
                        <span class="lp-num">W</span>
                        <span class="lp-num">D</span>
                        <span class="lp-num">L</span>
                        <span class="lp-num">GF:GA</span>
                        <span class="lp-num">Pts</span>
                    </div>
                    ${ordered
                      .map(
                        (c, i) => `
                        <div class="league-row ${c.isUserClub ? "user-club" : ""}">
                            <span class="lp-num">${i + 1}</span>
                            <span class="lp-crest" style="background:${c.jerseyColor};"></span>
                            <span class="lp-name">${c.clubName}</span>
                            <span class="lp-num">${c.played}</span>
                            <span class="lp-num">${c.wins}</span>
                            <span class="lp-num">${c.draws}</span>
                            <span class="lp-num">${c.losses}</span>
                            <span class="lp-num">${c.goalsFor}:${c.goalsAgainst}</span>
                            <span class="lp-num">${c.points}</span>
                        </div>
                    `,
                      )
                      .join("")}
                `;
  }

  // -----------------------------------------------------------------
  // World initialisation pipeline (Step 5 of onboarding).
  // -----------------------------------------------------------------
  // Runs as an explicit async sequence of named steps so the user sees
  // each phase tick over on the loading screen. Each step has a
  // minimum visible duration so even instant work is legible.
  //
  // Modelled loosely on how CM 03/04 builds its world at new-game
  // time: load country/league/club data, then for every club generate
  // a base roster keyed off national strength + club reputation, then
  // sprinkle wonderkids, then build the fixture calendar and
  // finances. The user's club is calibrated last so the player has
  // the freshest data when they enter the clubhouse.

  async _runWorldInitialization() {
    const ctx = this._onbState || {};
    if (!ctx.name || !ctx.nation || !ctx.city || !ctx.league) return;
    ctx.userClub = (ctx.league || []).find((c) => c.isUserClub) || null;

    const steps = [
      {
        id: "save-mgr",
        label: "Saving manager profile",
        fn: () => this._initSaveManager(ctx),
      },
      {
        id: "load-data",
        label: "Loading world data",
        fn: () => this._initLoadWorldData(ctx),
      },
      {
        id: "index",
        label: "Indexing nations · clubs · cities",
        fn: () => this._initIndexWorld(ctx),
      },
      {
        id: "rosters",
        label: "Populating club rosters",
        fn: () => this._initPopulateRosters(ctx),
      },
      {
        id: "world-clubs",
        label: "Generating clubs around the world",
        fn: () => this._initGenerateWorldClubs(ctx),
      },
      {
        id: "minor-nations",
        label: "Seeding minor-nation clubs",
        fn: () => this._initSeedMinorNations(ctx),
      },
      {
        id: "youth",
        label: "Stocking youth academies",
        fn: () => this._initStockYouth(ctx),
      },
      {
        id: "wonderkids",
        label: "Placing world wonderkids",
        fn: () => this._initPlaceWorldGeniuses(ctx),
      },
      {
        id: "free-agent",
        label: "Building free-agent market",
        fn: () => this._initFreeAgents(ctx),
      },
      {
        id: "fixtures",
        label: "Generating fixture list",
        fn: () => this._initFixtures(ctx),
      },
      {
        id: "nat-teams",
        label: "Forming national teams",
        fn: () => this._initFormNationalTeams(ctx),
      },
      {
        id: "intl-fix",
        label: "Scheduling international windows",
        fn: () => this._initScheduleIntl(ctx),
      },
      {
        id: "finance",
        label: "Setting club finances",
        fn: () => this._initFinances(ctx),
      },
      {
        id: "squad",
        label: "Calibrating your squad",
        fn: () => this._initCalibrateSquad(ctx),
      },
      {
        id: "final",
        label: "Bracing for kickoff",
        fn: () => this._initFinalize(ctx),
      },
    ];

    this._renderInitSteps(steps);
    for (let i = 0; i < steps.length; i++) {
      this._setInitStepActive(steps[i].id);
      // Run the step but always wait at least ~140-280ms so each
      // row is visible — most steps are too fast to perceive
      // otherwise. Promise.all rejects if the work throws, so
      // errors propagate up to _runWorldInitialization's catch.
      await Promise.all([
        Promise.resolve(steps[i].fn()),
        new Promise((r) =>
          setTimeout(r, 140 + Math.floor(Math.random() * 140)),
        ),
      ]);
      this._setInitStepDone(steps[i].id);
      this._setInitProgress(((i + 1) / steps.length) * 100);
    }

    // Hold the final ✓ briefly so the user reads the "Bracing for
    // kickoff" line before the overlay tears down.
    await new Promise((r) => setTimeout(r, 380));

    const overlay = document.getElementById("onboardingOverlay");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.setAttribute("aria-hidden", "true");
    }
    this._refreshManagerLabel();
    this._refreshDateLabel();
    this._enterClubhouse();
    console.log(
      `Career started: ${ctx.name} · ${ctx.nation.name} · ${ctx.userClub?.clubName || ctx.city.name}`,
    );
  }

  // --- Init-screen UI helpers --------------------------------------

  _renderInitSteps(steps) {
    const list = document.getElementById("initStepList");
    if (!list) return;
    list.innerHTML = steps
      .map(
        (s) => `
                    <li class="init-step-row" data-init-step="${s.id}">
                        <span class="init-step-icon">○</span>
                        <span class="init-step-label">${s.label}</span>
                        <span class="init-step-note" data-init-note></span>
                    </li>
                `,
      )
      .join("");
    this._setInitProgress(0);
  }

  _setInitStepActive(id) {
    const row = document.querySelector(
      `#initStepList [data-init-step="${id}"]`,
    );
    if (!row) return;
    row.classList.remove("done");
    row.classList.add("active");
    const icon = row.querySelector(".init-step-icon");
    if (icon) icon.textContent = "⟳";
    // Auto-scroll the active row into view inside the list.
    row.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  _setInitStepDone(id) {
    const row = document.querySelector(
      `#initStepList [data-init-step="${id}"]`,
    );
    if (!row) return;
    row.classList.remove("active");
    row.classList.add("done");
    const icon = row.querySelector(".init-step-icon");
    if (icon) icon.textContent = "✓";
  }

  _setInitStepNote(id, text) {
    const note = document.querySelector(
      `#initStepList [data-init-step="${id}"] [data-init-note]`,
    );
    if (note) note.textContent = text || "";
  }

  _setInitProgress(pct) {
    const fill = document.getElementById("initProgressFill");
    const lbl = document.getElementById("initProgressPercent");
    if (fill) fill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    if (lbl) lbl.textContent = `${Math.round(pct)}%`;
  }

  // --- Individual init steps ---------------------------------------

  _initSaveManager(ctx) {
    if (typeof GameStorage === "undefined") return;
    GameStorage.saveManager({
      name: ctx.name,
      nation: ctx.nation.code,
      nationName: ctx.nation.name,
      nationFlag: ctx.nation.flag,
      city: ctx.city.name,
      clubName: ctx.userClub?.clubName || `${ctx.city.name} FC`,
      createdAt: new Date().toISOString(),
    });
    this._setInitStepNote("save-mgr", ctx.name);
  }

  async _initLoadWorldData(ctx) {
    // Cache on the app instance — subsequent reset/new-career
    // flows reuse the same data without re-fetching.
    if (!this._worldData) {
      const tryFetch = async (path) => {
        try {
          const res = await fetch(path);
          if (!res.ok) return null;
          return await res.json();
        } catch (e) {
          console.warn(`World data fetch failed for ${path}:`, e);
          return null;
        }
      };
      const [rankings, cities, clubs] = await Promise.all([
        tryFetch("data/fifa-rankings.json"),
        tryFetch("data/cities.json"),
        tryFetch("data/clubs.json"),
      ]);
      this._worldData = { rankings, cities, clubs };

      // Hydrate GLOBAL_NATIONS from FIFA rankings data
      if (rankings && Array.isArray(rankings.countries || rankings.nations || rankings)) {
        const nationsData = rankings.countries || rankings.nations || rankings;
        hydrateGlobalNations(nationsData);
      }
    }
    const d = this._worldData;
    const okCount = ["rankings", "cities", "clubs"].filter((k) => d[k]).length;
    this._setInitStepNote("load-data", `${okCount}/3 files OK`);
  }

  _initIndexWorld(ctx) {
    const d = this._worldData || {};
    const nations =
      d.rankings?.countries || d.rankings?.nations || d.rankings || [];
    const cities = d.cities?.cities || d.cities || [];
    const clubs = d.clubs?.clubs || d.clubs || [];
    const N = Array.isArray(nations) ? nations.length : 0;
    const C = Array.isArray(clubs) ? clubs.length : 0;
    const T = Array.isArray(cities) ? cities.length : 0;

    // Build flat lookups so downstream features (news flavour,
    // foreign-player name pools, scouting reports) can resolve
    // nation/club/city without re-scanning the arrays.
    this._worldIndex = {
      nationsByCode: new Map(
        (Array.isArray(nations) ? nations : []).map((n) => [n.code, n]),
      ),
      clubsByCountry: new Map(),
      cityNames: (Array.isArray(cities) ? cities : []).map((c) => c.name),
    };
    if (Array.isArray(clubs)) {
      clubs.forEach((c) => {
        const arr = this._worldIndex.clubsByCountry.get(c.country) || [];
        arr.push(c);
        this._worldIndex.clubsByCountry.set(c.country, arr);
      });
    }
    this._setInitStepNote("index", `${N} nations · ${C} clubs · ${T} cities`);
  }

  _initPopulateRosters(ctx) {
    if (typeof LeagueGenerator === "undefined" || !ctx.league) return;
    let count = 0;
    ctx.league.forEach((c) => {
      if (!c.isUserClub) {
        LeagueGenerator.ensureRoster(c, ctx.nation);
        count++;
      }
    });
    this._setInitStepNote("rosters", `${count} CPU clubs seeded`);
  }

  // Generates the wider football world from data/clubs.json. Each
  // entry becomes a club with a small set of marquee (full-data,
  // interactable) players + ghost-depth fillers (slim, non-
  // interactable). Skipped entries: any club whose `code` already
  // appears in the user's domestic league (shouldn't happen given
  // city-suffix naming, but defensively dedupes anyway).
  _initGenerateWorldClubs(ctx) {
    const d = this._worldData || {};
    const clubsRaw = d.clubs?.clubs || [];
    if (
      typeof Team === "undefined" ||
      !Team.createWorldClubRoster ||
      !clubsRaw.length
    ) {
      this._setInitStepNote("world-clubs", "skipped — no data");
      return;
    }
    const nationsByCode = this._worldIndex?.nationsByCode || new Map();
    const citiesRaw = d.cities?.cities || [];
    const citiesByCode = new Map(citiesRaw.map((c) => [c.code, c]));
    const existingCodes = new Set(
      (ctx.league || []).map((c) => c.code).filter(Boolean),
    );
    const worldClubs = [];
    let idBase = 200000; // keep IDs disjoint from league rosters + free agents
    let starCount = 0;
    let ghostCount = 0;
    for (const cl of clubsRaw) {
      if (existingCodes.has(cl.code)) continue;
      const nat = nationsByCode.get(cl.country) || null;
      // Pass the nation's FIFA rank so createWorldClubRoster can scale
      // the squad size by club rep × nation tier (Lebanon's top club
      // fields fewer named players than a French Ligue 1 side).
      const players = Team.createWorldClubRoster(cl, {
        idBase,
        nationRank: nat?.currentRank ?? null,
      });
      idBase += players.length;
      players.forEach((p) => {
        if (p.isMarquee) starCount++;
        else if (p.isGhost) ghostCount++;
      });
      const city = citiesByCode.get(cl.cityCode) || null;
      worldClubs.push({
        code: cl.code,
        name: cl.name,
        nickname: cl.nickname || null,
        country: cl.country,
        countryName: nat?.country || cl.country,
        flag: nat?.flag || null,
        cityCode: cl.cityCode || null,
        cityName: city?.name || cl.cityCode || null,
        stadium: cl.stadium || null,
        capacity: cl.capacity || null,
        founded: cl.founded || null,
        reputation: cl.reputation || 3,
        jerseyColor: cl.homePrimary || "#888888",
        homeSecondary: cl.homeSecondary || null,
        awayColor: cl.awayPrimary || null,
        awaySecondary: cl.awaySecondary || null,
        seeds: cl.seeds || null,
        players,
      });
    }
    if (typeof GameStorage !== "undefined") {
      GameStorage.saveWorldClubs(worldClubs);
    }
    this._setInitStepNote(
      "world-clubs",
      `${worldClubs.length} clubs · ${starCount} stars · ${ghostCount} reserves`,
    );
  }

  // Fill in the long tail of FIFA nations that clubs.json doesn't cover.
  // For each missing nation, synthesise 1-2 placeholder clubs with thin
  // rosters scaled by nation rank — Lebanon gets a couple of clubs with
  // 1-3 players each, while Slovenia gets slightly larger ones (still
  // far thinner than a Big-5 league side). This way every one of the
  // 214 FIFA nations has at least some representation in the World tab.
  _initSeedMinorNations(ctx) {
    const d = this._worldData || {};
    const fifa = d.rankings?.countries || [];
    if (!fifa.length || typeof Team === "undefined" || !Team.createWorldClubRoster) {
      this._setInitStepNote("minor-nations", "skipped — no data");
      return;
    }

    // Nations already represented (by code) in either the user's
    // domestic league OR the world-clubs we just generated. We skip
    // those — clubs.json is the authority for established footballing
    // nations.
    const existingWorld = typeof GameStorage !== "undefined"
      ? GameStorage.loadWorldClubs() || []
      : [];
    const covered = new Set();
    (ctx.league || []).forEach((c) => c.code && covered.add(c.country));
    existingWorld.forEach((c) => c.country && covered.add(c.country));

    let idBase = 250000;   // disjoint from league / world / free-agent IDs
    let clubsAdded = 0;
    let playersAdded = 0;
    const synthClubs = [];

    for (const nat of fifa) {
      if (covered.has(nat.code)) continue;

      // How many synthetic clubs? Tier-driven:
      //   amateur (rank > 130)        → 1 club
      //   semipro / professional (≤130) → 2 clubs
      // Cap intentionally low — these are gap fillers, not realistic
      // league simulations.
      const rank = nat.currentRank;
      const clubCount = (rank ?? 200) > 130 ? 1 : 2;

      for (let i = 0; i < clubCount; i++) {
        const rep = i === 0 ? 2 : 1; // first synthetic club is the "top" club
        const synthClubData = {
          code: `MIN-${nat.code}${i + 1}`,
          name: i === 0 ? `${nat.country} FC` : `${nat.country} United`,
          country: nat.code,
          reputation: rep,
          homePrimary: "#888888",
          seeds: null,
        };
        const players = Team.createWorldClubRoster(synthClubData, {
          idBase,
          nationRank: rank,
        });
        idBase += players.length;
        playersAdded += players.length;
        clubsAdded++;

        synthClubs.push({
          code: synthClubData.code,
          name: synthClubData.name,
          nickname: null,
          country: nat.code,
          countryName: nat.country,
          flag: nat.flag,
          cityCode: null,
          cityName: null,
          stadium: null,
          capacity: null,
          founded: null,
          reputation: rep,
          jerseyColor: "#888888",
          homeSecondary: null,
          awayColor: null,
          awaySecondary: null,
          seeds: null,
          players,
          synthetic: true,
        });
      }
    }

    if (typeof GameStorage !== "undefined" && synthClubs.length) {
      // Append rather than overwrite so the clubs.json-backed clubs
      // saved by _initGenerateWorldClubs survive.
      GameStorage.saveWorldClubs(existingWorld.concat(synthClubs));
    }
    this._setInitStepNote(
      "minor-nations",
      `${clubsAdded} clubs · ${playersAdded} players across ${synthClubs.length / 2 | 0}+ minor nations`,
    );
  }

  _initStockYouth(ctx) {
    if (typeof Team === "undefined" || !Team.generateYouthSquad || !ctx.league) {
      this._setInitStepNote("youth", "skipped — no youth generator");
      return;
    }
    const result = this._ensureLeagueYouthSquads(ctx.league, ctx.nation);
    if (typeof GameStorage !== "undefined") GameStorage.saveLeague(ctx.league);
    this._setInitStepNote(
      "youth",
      `${result.clubs} academies · ${result.players} youth players`,
    );
  }

  _initPlaceWorldGeniuses(ctx) {
    if (typeof Team === "undefined" || !Team.generateWorldGeniuses) return;

    // Wonderkids belong in BACKGROUND world clubs — Real Madrid, Bayern,
    // PSG, the big European/global sides — NOT in the user's home SEA
    // league. At career start they're playing for the marquee names; the
    // user can later try to scout / sign them via the transfer system.
    // The pool is the world-clubs list we just saved (clubs.json + the
    // synthetic minor-nation clubs).
    const worldClubs =
      typeof GameStorage !== "undefined"
        ? GameStorage.loadWorldClubs() || []
        : [];
    if (!worldClubs.length) {
      this._setInitStepNote("wonderkids", "skipped — no world clubs available");
      return;
    }

    const before = worldClubs.reduce(
      (n, c) => n + (c.players || []).filter((p) => p.isGenius).length,
      0,
    );
    Team.generateWorldGeniuses(worldClubs);
    const after = worldClubs.reduce(
      (n, c) => n + (c.players || []).filter((p) => p.isGenius).length,
      0,
    );
    const added = Math.max(0, after - before);
    if (typeof GameStorage !== "undefined") {
      GameStorage.saveWorldClubs(worldClubs);
    }
    this._setInitStepNote(
      "wonderkids",
      `${added} wonderkid${added === 1 ? "" : "s"} placed at world clubs`,
    );
  }

  _initFreeAgents(ctx) {
    if (typeof Team === "undefined" || !Team.createFreeAgentsPool) return;
    const pool = Team.createFreeAgentsPool(ctx.nation, 60);
    if (typeof GameStorage !== "undefined") GameStorage.saveFreeAgents(pool);
    this._setInitStepNote("free-agent", `${pool?.length || 0} players`);
  }

  _initFixtures(ctx) {
    if (typeof LeagueGenerator === "undefined" || !ctx.league) return;
    const kickoff = LeagueGenerator.nextKickoffDate(ctx.nation, new Date());
    let fixtures = LeagueGenerator.generateFixtures(ctx.league);
    if (kickoff) fixtures = LeagueGenerator.scheduleFixtures(fixtures, kickoff);
    if (typeof GameStorage !== "undefined") {
      GameStorage.saveFixtures(fixtures);
      if (kickoff) {
        // Drop the in-game clock 8 weeks before round 1 so the
        // user has a pre-season window to scout / set tactics.
        const cur = new Date(kickoff);
        cur.setDate(cur.getDate() - 56);
        GameStorage.saveCurrentDate(cur.toISOString().slice(0, 10));
      }
    }
    this._setInitStepNote("fixtures", `${fixtures?.length || 0} matches`);
  }

  // National-team formation. Pulls the top ~64 nations across
  // confederations from fifa-rankings.json, builds NT records, and
  // persists. Squads are resolved on demand from the world player
  // pool — never stored.
  _initFormNationalTeams(ctx) {
    if (typeof IntlEngine === "undefined") return;
    const rankings = this._worldData?.rankings;
    // Merge with any existing NT records so mid-career upgrades
    // keep their accumulated stats (rating drift, W/D/L,
    // recentResults) when the data file gains new nations.
    const existing =
      typeof GameStorage !== "undefined" ? GameStorage.loadNationalTeams() : [];
    const nts = IntlEngine.ensureAllNations(existing, rankings);
    if (typeof GameStorage !== "undefined") GameStorage.saveNationalTeams(nts);
    this._setInitStepNote("nat-teams", `${nts.length} national teams`);
  }

  // International fixture scheduler. Generates 4 windows for the
  // upcoming year starting from the pre-season "current date".
  // March / September windows are confederation qualifiers;
  // June / November are friendlies.
  _initScheduleIntl(ctx) {
    if (typeof IntlEngine === "undefined" || typeof GameStorage === "undefined")
      return;
    const nts = GameStorage.loadNationalTeams();
    const startISO =
      GameStorage.loadCurrentDate() || new Date().toISOString().slice(0, 10);
    const fixtures = IntlEngine.scheduleSeason(nts, startISO);
    GameStorage.saveIntlFixtures(fixtures);
    const matches = fixtures.reduce((s, w) => s + (w.matches?.length || 0), 0);
    this._setInitStepNote(
      "intl-fix",
      `${fixtures.length} windows · ${matches} matches`,
    );
  }

  _initFinances(ctx) {
    if (!ctx.league || !ctx.userClub) return;
    this._initialiseClubFinance(ctx.league);
    if (typeof GameStorage !== "undefined") GameStorage.saveLeague(ctx.league);
    this._setInitStepNote(
      "finance",
      `£${ctx.userClub.budget || 0}M starting cash`,
    );
  }

  _initCalibrateSquad(ctx) {
    if (!this.playerTeam || !ctx.userClub) return;
    this.playerTeam.clubName = ctx.userClub.clubName;
    this.playerTeam.jerseyColor = ctx.userClub.jerseyColor;
    this.playerTeam.crestSeed = ctx.userClub.crestSeed;
    this.playerTeam.homeNation = ctx.nation;
    this.playerTeam.budget = ctx.userClub.budget;
    if (typeof CrestGenerator !== "undefined") {
      this.playerTeam.crestSVG = CrestGenerator.generateSVG(
        ctx.userClub.crestSeed,
        ctx.userClub.jerseyColor,
        70,
      );
      this.playerTeam.crestSVGSm = CrestGenerator.generateSVG(
        ctx.userClub.crestSeed,
        ctx.userClub.jerseyColor,
        44,
      );
    }
    this.playerTeam.regenerateRoster();
    // regenerateRoster clears startingXI / bench / onField — re-pick
    // the XI so Clubhouse squad view groups players correctly.
    this.playerTeam.setupSquad(this.playerFormation);
    this._setInitStepNote(
      "squad",
      `${(this.playerTeam.players || []).length} players`,
    );
  }

  _initFinalize(ctx) {
    // Sync the league entry's user-club roster to playerTeam so
    // Manager's Office (reads league) + Squad view (reads
    // playerTeam) share the same data, then persist both.
    if (typeof GameStorage !== "undefined" && this.playerTeam) {
      const lg = GameStorage.loadLeague();
      const uc = lg?.find((c) => c.isUserClub);
      if (uc) {
        this.playerTeam.youthPlayers = Array.isArray(uc.youthPlayers)
          ? uc.youthPlayers
          : this.playerTeam.youthPlayers || [];
        uc.players = this.playerTeam.players;
        uc.youthPlayers = this.playerTeam.youthPlayers;
        this._initialiseClubFinance(lg);
        GameStorage.saveLeague(lg);
      }
      GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
    }
    this._setInitStepNote("final", "Ready");
  }

  // Updates the manager slot in the top bar (right of the brand title,
  // left of the hamburger). Hidden when no manager profile exists.
  _refreshManagerLabel() {
    const slot = document.getElementById("topMenuManager");
    if (!slot) return;
    const mgr =
      typeof GameStorage !== "undefined" ? GameStorage.loadManager() : null;
    if (!mgr?.name) {
      slot.innerHTML = "";
      return;
    }
    const club = mgr.clubName
      ? `<span class="tmm-sep">·</span><span class="tmm-club">${mgr.clubName}</span>`
      : "";
    slot.innerHTML = `<span class="tmm-mgr">${mgr.name}</span>${club}`;
    // Easter-egg debug toggle on the top-bar club name — tap 3×
    // to flip localStorage.fsim_debug. Wiring is idempotent (the
    // helper guards with _debugTapWired), so it's safe to call
    // every render. The outer #topMenuManager element survives
    // innerHTML rewrites, so the listener persists.
    this._wireDebugToggleTap("topMenuManager");
  }

  // Renders the in-game date into the top bar. Hidden if no career is
  // running (pre-onboarding boot, just after a wipe, etc.).
  _refreshDateLabel() {
    const slot = document.getElementById("topMenuDate");
    if (!slot) return;
    const iso =
      typeof GameStorage !== "undefined" ? GameStorage.loadCurrentDate() : null;
    slot.textContent = iso ? this._formatDate(iso) : "";
  }

  // YYYY-MM-DD → "Sat, 14 Feb 2027". Used by top-bar date + match
  // preview header. Robust to invalid inputs (returns the raw string).
  _formatDate(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso || "";
    const opts = {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
    };
    return d.toLocaleDateString("en-GB", opts);
  }

  // ─── Clubhouse ───────────────────────────────────────────────────
  // Post-onboarding home base — left menu + stadium illustration.
  // Menu items link to existing screens (management / match) plus the
  // shared modals (history / league table).
  _enterClubhouse() {
    const mgr =
      typeof GameStorage !== "undefined" ? GameStorage.loadManager() : null;
    if (!mgr) return;
    // Block clubhouse access while a match is in progress — the
    // user must finish (or the match must end) before returning.
    if (this._inMatch) {
      console.warn("_enterClubhouse blocked: match in progress");
      return;
    }

    // Clear any leftover visiting state so re-entry lands on the
    // user's own clubhouse (full menu + own data).
    this._visitingClub = null;

    // Header — club crest + name + sub-line
    this._refreshClubhouseHeader();
    this._wireDebugToggleTap("chClubSub");
    this._wireDebugToggleTap("chBannerSub");

    // Stadium illustration (built once per render to reflect kit colour)
    this._renderStadiumSVG(this.playerTeam?.jerseyColor || "#FFD700");
    // Three info cards below the illustration: Kits / City / Stadium.
    this._renderStadiumExtras();
    this._refreshClubhouseMenuVisibility();

    // Wire menu buttons (idempotent — re-attached each render).
    // Picks up both the desktop rail items and the mobile bottom-sheet
    // copies — they share class + data-clubhouse-action. Tapping any
    // item closes the mobile sheet (no-op on desktop).
    document.querySelectorAll(".ch-menu-item").forEach((btn) => {
      const fresh = btn.cloneNode(true);
      btn.parentNode.replaceChild(fresh, btn);
      fresh.addEventListener("click", () => {
        this._closeClubhouseMenu();
        this._handleClubhouseAction(fresh.dataset.clubhouseAction);
      });
    });

    // Wire the mobile app footer (menu toggle + back/fwd nav).
    this._wireClubhouseMobileFooter();

    // Default to the stadium view + highlight the Stadium menu item.
    // Seed the nav stack with this entry so Back goes nowhere yet
    // but Forward will work after the next navigation.
    this._navigateTo("🏟️ Stadium", () => {
      this.switchScreen("clubhouseScreen");
      this._setClubhouseView("stadium");
    });
  }

  _handleClubhouseAction(action) {
    if (this._inMatch) {
      console.warn("Clubhouse action blocked mid-match:", action);
      return;
    }
    switch (action) {
      case "home":
        this._navigateTo("🏟️ Stadium", () => {
          this._setClubhouseView("stadium");
          // Re-render the Stadium-view cards so they reflect
          // whichever club we're currently viewing.
          this._renderStadiumSVG(
            this._currentClubhouseClub()?.jerseyColor || "#FFD700",
          );
          this._renderStadiumExtras();
        });
        break;
      case "squad":
        this._navigateTo("👥 Squad", () => {
          this._setClubhouseView("squad");
          this._renderClubhouseSquad();
        });
        break;
      case "youth":
        this._navigateTo("🧒 Youth Academy", () => {
          this._setClubhouseView("youth");
          this._renderClubhouseYouth();
        });
        break;
      case "training":
        this._navigateTo("🏋️ Training", () => {
          this._setClubhouseView("training");
          this._renderClubhouseTraining();
        });
        break;
      case "tactics":
        this._navigateTo("📋 Tactics & XI", () =>
          this._openTacticsView("tactics"),
        );
        break;
      case "play":
        this._dispatchNextEvent();
        break;
      case "history":
        this._showHistoryModal();
        break;
      case "league":
        this._navigateTo("🏆 League Table", () => {
          this._setClubhouseView("league");
          this._renderClubhouseLeague();
        });
        break;
      case "fixtures":
        this._navigateTo("📅 Fixtures", () => {
          this._setClubhouseView("fixtures");
          this._renderClubhouseFixtures();
        });
        break;
      case "back-home":
        this._returnFromVisitingClubhouse();
        break;
      case "office":
        this._navigateTo("🪑 Manager's Office", () => {
          this._setClubhouseView("office");
          this._renderManagersOffice();
        });
        break;
      case "search":
        this._navigateTo("🔍 Search", () => {
          this._setClubhouseView("search");
          this._renderSearchView();
        });
        break;
    }
  }

  // ─── Visiting another club's clubhouse ──────────────────────────
  // Returns the club whose data the clubhouse views should render —
  // the visiting club if one is set, otherwise the user's own team.
  _currentClubhouseClub() {
    return this._visitingClub || this.playerTeam || null;
  }

  // Refresh the crest / name / sub-line in the clubhouse header.
  // Reads from _currentClubhouseClub() so it works for both own and
  // visiting modes.
  _refreshClubhouseHeader() {
    const mgr =
      typeof GameStorage !== "undefined" ? GameStorage.loadManager() : null;
    const visiting = this._visitingClub;
    const team = visiting || this.playerTeam;
    if (!team) return;

    const setText = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    const crestSlot = document.getElementById("chCrestSlot");
    if (crestSlot) {
      if (team.crestSVG) {
        crestSlot.innerHTML = team.crestSVG;
      } else if (team.crestSeed && typeof CrestGenerator !== "undefined") {
        crestSlot.innerHTML = CrestGenerator.generateSVG(
          team.crestSeed,
          team.jerseyColor || "#FFD700",
          70,
        );
      }
    }
    const clubName =
      team.clubName || (visiting ? "Club" : mgr?.clubName || "Your Club");
    const cityName = team.cityName || (visiting ? "" : mgr?.city || "");
    const nationFlag = visiting ? "" : mgr?.nationFlag || "";
    const nationName = visiting ? "" : mgr?.nationName || "";
    const subLine =
      `${nationFlag} ${cityName}${cityName && nationName ? " · " : ""}${nationName}`.trim();
    setText("chClubName", clubName);
    setText("chClubSub", subLine);
    setText("chBannerName", clubName);
    setText("chBannerSub", subLine);
  }

  // Show only Stadium / Squad / Fixtures + Back-home when visiting;
  // restore the full menu when back in the user's own clubhouse.
  _refreshClubhouseMenuVisibility() {
    const visiting = !!this._visitingClub;
    const allowedWhenVisiting = new Set(["home", "squad", "fixtures"]);
    document.querySelectorAll(".ch-menu-item").forEach((btn) => {
      const action = btn.dataset.clubhouseAction;
      if (action === "back-home") {
        btn.style.display = visiting ? "" : "none";
      } else {
        btn.style.display =
          visiting && !allowedWhenVisiting.has(action) ? "none" : "";
      }
    });
  }

  // Navigate to another club's clubhouse. Refuses while a match is
  // in progress. The user's own team is a no-op (just stay home).
  _enterVisitingClubhouse(club) {
    if (this.isRunning || this._inMatch) return;
    if (!club || club.isUserClub) return;
    // Normalise world-club shape to the league-club fields the
    // clubhouse views expect. World clubs use `name` instead of
    // `clubName` and may carry `countryName` + `cityName`.
    if (!club.clubName && club.name) club.clubName = club.name;
    if (!club.cityName && club.countryName) club.cityName = club.countryName;
    this._visitingClub = club;
    this._navigateTo(`🏟️ ${club.clubName}`, () => {
      this.switchScreen("clubhouseScreen");
      this._setClubhouseView("stadium");
      this._refreshClubhouseHeader();
      this._refreshClubhouseMenuVisibility();
      this._renderStadiumSVG(club.jerseyColor || "#FFD700");
      this._renderStadiumExtras();
    });
  }

  _returnFromVisitingClubhouse() {
    this._visitingClub = null;
    this._navigateTo("🏟️ Stadium", () => {
      this._setClubhouseView("stadium");
      this._refreshClubhouseHeader();
      this._refreshClubhouseMenuVisibility();
      this._renderStadiumSVG(this.playerTeam?.jerseyColor || "#FFD700");
      this._renderStadiumExtras();
    });
  }

  // Walks `scope` (a container element) for `.club-link[data-club-name]`
  // nodes and binds a click handler that opens that club's clubhouse.
  // Clicking the user's own club name while visiting returns home.
  // Idempotent — sets a flag on each element so re-binding is a no-op.
  _wireClubLinks(scope) {
    if (!scope) return;
    scope.querySelectorAll(".club-link[data-club-name]").forEach((el) => {
      if (el._clubLinkWired) return;
      el._clubLinkWired = true;
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.isRunning || this._inMatch) return;
        const club = this._lookupClubByName(el.dataset.clubName);
        if (!club) return;
        if (club.isUserClub) {
          if (this._visitingClub) this._returnFromVisitingClubhouse();
        } else {
          this._enterVisitingClubhouse(club);
        }
      });
      el.style.cursor = "pointer";
    });
  }

  // Find which club currently holds a player. Scans the user's
  // squad first, then league rosters, then world-clubs, then the
  // free-agent pool. Returns { name, kind } or null if the player
  // can't be located.
  //   kind = 'user'   — user's own squad
  //   kind = 'league' — another club in the user's domestic league
  //   kind = 'world'  — a club in the saved world-clubs list
  //   kind = 'free'   — unemployed (no club)
  _resolvePlayerClub(player) {
    if (!player) return null;
    const idStr = String(player.id);
    const has = (arr) =>
      Array.isArray(arr) && arr.some((p) => String(p?.id) === idStr);
    if (this.playerTeam && has(this.playerTeam.players)) {
      return { name: this.playerTeam.clubName, kind: "user" };
    }
    if (typeof GameStorage === "undefined") return null;
    const league = GameStorage.loadLeague() || [];
    for (const c of league) {
      if (has(c.players)) return { name: c.clubName, kind: "league" };
    }
    const worldClubs = GameStorage.loadWorldClubs() || [];
    for (const c of worldClubs) {
      if (has(c.players)) return { name: c.clubName || c.name, kind: "world" };
    }
    if (has(GameStorage.loadFreeAgents())) {
      return { name: null, kind: "free" };
    }
    return null;
  }

  // Resolve a club name (league or world-clubs) to a club object.
  // League clubs win on name-collision so a user-league entry that
  // happens to share a name with a famous world club routes to the
  // user's domestic version.
  _lookupClubByName(name) {
    if (!name || typeof GameStorage === "undefined") return null;
    const league = GameStorage.loadLeague() || [];
    let c = league.find((x) => x.clubName === name);
    if (c) return c;
    const world = GameStorage.loadWorldClubs() || [];
    c = world.find((x) => (x.clubName || x.name) === name);
    return c || null;
  }

  // ─── Player-name click → Player Details (generic) ───────────────
  // Wires any `.player-link[data-player-id]` inside `scope` to
  // open the clubhouse Player Detail view. Skipped in Tactic /
  // Match contexts — those screens own their own showPlayerDetail
  // overlay and bind it themselves.
  //
  // The caller supplies a `lookup` function so each call site can
  // resolve `id → player` from its own data (free agents, NT
  // eligibility pool, world-club roster, etc.). When omitted, the
  // helper falls back to scanning the standard pools.
  //
  // `opts.canOfferContract` — pass through to _renderPlayerDetailView
  //   when this lookup yields free agents.
  //
  // Idempotent: each element is flagged on first bind so re-rendering
  // a view doesn't stack handlers.
  _wirePlayerLinks(scope, lookup, opts = {}) {
    if (!scope) return;
    scope.querySelectorAll(".player-link[data-player-id]").forEach((el) => {
      if (el._playerLinkWired) return;
      el._playerLinkWired = true;
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        // Tactic / Match screens get their own handler — never
        // hijack a player click there. The check is by DOM
        // ancestry so we don't need a context flag.
        if (this.isRunning || this._inMatch) return;
        if (
          el.closest(".player-detail-overlay, #managementScreen, #matchScreen")
        )
          return;
        const id = el.dataset.playerId;
        const player = lookup
          ? lookup(id, el.dataset)
          : this._lookupPlayerById(id);
        if (!player) return;
        const dynamicOpts =
          typeof opts.resolveOptions === "function"
            ? opts.resolveOptions(id, el.dataset, player) || {}
            : {};
        this._openPlayerDetail(player, { ...opts, ...dynamicOpts });
      });
      // Visually mark as clickable.
      el.style.cursor = "pointer";
    });
  }

  // Default lookup — scans the standard pools (user squad, league
  // rosters, free agents, world-clubs). Used when a caller binds
  // _wirePlayerLinks without its own lookup function.
  _lookupPlayerById(id) {
    if (id == null) return null;
    const idNum = parseInt(id, 10);
    const eq = (p) => p?.id === idNum || String(p?.id) === String(id);
    const inPool = (arr) => (arr || []).find(eq);
    let p = inPool(this.playerTeam?.players);
    if (p) return p;
    if (typeof GameStorage !== "undefined") {
      const league = GameStorage.loadLeague() || [];
      for (const c of league) {
        p = inPool(c.players);
        if (p) return p;
      }
      p = inPool(GameStorage.loadFreeAgents());
      if (p) return p;
      const worldClubs = GameStorage.loadWorldClubs() || [];
      for (const c of worldClubs) {
        p = inPool(c.players);
        if (p) return p;
      }
    }
    return null;
  }

  // Open the clubhouse Player Detail view for any player. Used by
  // every non-Tactic/non-Match caller. Reuses the existing
  // `player-detail` clubhouse view so back-navigation works the
  // same way as Search → Players → details.
  _openPlayerDetail(player, opts = {}) {
    if (!player) return;
    if (this.isRunning || this._inMatch) return;
    this._navigateTo(`👤 ${player.name}`, () => {
      this._setClubhouseView("player-detail");
      this._renderPlayerDetailView(player, opts);
    });
  }

  // ─── Nation-name click → Nation Team view (generic) ─────────────
  // Binds any `.nation-link[data-nation-code]` or
  // `.nation-link[data-nation-name]` inside `scope` to open the
  // Search → Nations drill-in for that national team. Bails in
  // Match/Tactic context exactly like _wireClubLinks / _wirePlayerLinks.
  _wireNationLinks(scope) {
    if (!scope) return;
    scope
      .querySelectorAll(
        ".nation-link[data-nation-code], .nation-link[data-nation-name]",
      )
      .forEach((el) => {
        if (el._nationLinkWired) return;
        el._nationLinkWired = true;
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          if (this.isRunning || this._inMatch) return;
          if (
            el.closest(
              ".player-detail-overlay, #managementScreen, #matchScreen",
            )
          )
            return;
          const code =
            el.dataset.nationCode ||
            this._lookupNationCodeByName(el.dataset.nationName);
          if (!code) return;
          this._openNationDetail(code);
        });
        el.style.cursor = "pointer";
      });
  }

  // Resolve a nation by name → its 3-letter NT code. Used when the
  // caller only has the country name (e.g. player.nationality).
  _lookupNationCodeByName(name) {
    if (!name || typeof GameStorage === "undefined") return null;
    const nts = GameStorage.loadNationalTeams() || [];
    const hit = nts.find((n) => n.name === name);
    return hit?.code || null;
  }

  // Navigate to Search → Nations and drill into the given NT.
  // Reuses _searchTab + _searchNation so back-navigation lands on
  // the nation list, then on the previous view.
  _openNationDetail(code) {
    if (!code || this.isRunning || this._inMatch) return;
    const nts =
      typeof GameStorage !== "undefined" ? GameStorage.loadNationalTeams() : [];
    const nt = nts.find((n) => n.code === code);
    const label = nt ? `🌍 ${nt.flag || ""} ${nt.name}` : `🌍 ${code}`;
    this._navigateTo(label, () => {
      this._searchTab = "nations";
      this._searchNation = code;
      this._setClubhouseView("search");
      this._renderSearchView();
    });
  }

  // Mobile-only: wires the bottom app footer.
  //   - Left half (#chMobileMenuBtn) toggles the bottom-sheet menu
  //   - Right half (#mobileNavBackBtn / #mobileNavFwdBtn) drives the
  //     same _navBack/_navForward as the desktop nav pill
  //   - Backdrop tap closes the sheet
  // Listeners are re-attached via clone to stay idempotent across
  // repeated _enterClubhouse() calls.
  _wireClubhouseMobileFooter() {
    const menuBtn = document.getElementById("chMobileMenuBtn");
    const sheet = document.getElementById("chMobileMenuSheet");
    const backdrop = document.getElementById("chMobileMenuBackdrop");
    if (menuBtn && sheet && backdrop) {
      const freshMenu = menuBtn.cloneNode(true);
      menuBtn.parentNode.replaceChild(freshMenu, menuBtn);
      freshMenu.addEventListener("click", () => {
        const open = !sheet.classList.contains("is-open");
        sheet.classList.toggle("is-open", open);
        backdrop.classList.toggle("is-open", open);
        freshMenu.setAttribute("aria-expanded", String(open));
        sheet.setAttribute("aria-hidden", String(!open));
      });
      const freshBackdrop = backdrop.cloneNode(true);
      backdrop.parentNode.replaceChild(freshBackdrop, backdrop);
      freshBackdrop.addEventListener("click", () => this._closeClubhouseMenu());
    }

    // Mobile nav buttons — re-clone to avoid stacking listeners.
    const back = document.getElementById("mobileNavBackBtn");
    const fwd = document.getElementById("mobileNavFwdBtn");
    if (back) {
      const freshBack = back.cloneNode(true);
      back.parentNode.replaceChild(freshBack, back);
      freshBack.addEventListener("click", () => this._navBack());
    }
    if (fwd) {
      const freshFwd = fwd.cloneNode(true);
      fwd.parentNode.replaceChild(freshFwd, fwd);
      freshFwd.addEventListener("click", () => this._navForward());
    }
    // Sync state on (re)wire so disabled flags + label match the stack.
    this._refreshNavButtons();
  }

  _closeClubhouseMenu() {
    const sheet = document.getElementById("chMobileMenuSheet");
    const backdrop = document.getElementById("chMobileMenuBackdrop");
    const menuBtn = document.getElementById("chMobileMenuBtn");
    sheet?.classList.remove("is-open");
    backdrop?.classList.remove("is-open");
    sheet?.setAttribute("aria-hidden", "true");
    menuBtn?.setAttribute("aria-expanded", "false");
  }

  // ─── Auto-substitution policies ─────────────────────────────────
  // Three policies stored under this.tactics.autoSubs:
  //   onInjury:    'on'  | 'off'
  //   onStamina:   'off' | 'low' (<60) | 'critical' (<40)
  //   onPerformance: 'off' | 'low' (<6.0) | 'critical' (<5.0)
  // Evaluation runs each event tick (throttled), picks the best bench
  // replacement, and executes the sub via _executeAutoSub.

  // Auto-pick the starting XI for the current formation by metric.
  // 'score'  → highest overall per slot, weighted by _rolePenalty
  // 'morale' → morale tier first, overall as tiebreaker
  // Pre-match only — mid-match would silently bypass the 5-sub limit.
  autoSelectXI(metric) {
    if (!this.playerTeam) return;
    const isLiveMatch = this.isRunning && !this.isPreMatch;
    if (isLiveMatch) {
      this._flashMgmtNotice?.(
        "Auto-XI is only available before kickoff.",
        "warn",
      );
      return;
    }

    // By Morale is a single-shot pick — clear any in-progress
    // By Score cycle and run the existing greedy-by-morale path.
    if (metric === "morale") {
      this._resetByScoreCycle();
      this._applyAutoXIMode("morale");
      return;
    }

    // By Score cycles through three states on repeated clicks:
    //   1st  → best XI for overall team strength (greedy by
    //          overall × _rolePenalty)
    //   2nd  → best player for each position regardless of
    //          team strength (strict natural fit per slot)
    //   3rd  → revert to the lineup that existed just before
    //          the first click (cycle restart)
    // Any drag, formation change, or By Morale click clears
    // the snapshot so the next By Score click starts fresh.
    const cur = this._byScoreState || 0;
    const next = (cur + 1) % 3;

    if (next === 1) {
      // First click — snapshot the current lineup so we can
      // restore it on the third click.
      this._byScoreSnapshot = this._captureLineupSnapshot();
      this._applyAutoXIMode("teamStrength");
      this._byScoreState = 1;
    } else if (next === 2) {
      this._applyAutoXIMode("perPosition");
      this._byScoreState = 2;
    } else {
      // Third click — revert to the pre-cycle snapshot.
      const restored = this._restoreLineupSnapshot(this._byScoreSnapshot);
      this._byScoreSnapshot = null;
      this._byScoreState = 0;
      if (typeof GameStorage !== "undefined") {
        GameStorage.savePlayerTeam(this.playerTeam.serialize());
      }
      this.renderManagementPanel();
      this._flashMgmtNotice?.(
        restored
          ? "Auto-XI · reverted to your XI"
          : "Auto-XI · nothing to revert",
        "ok",
      );
    }
  }

  // Shared body for one Auto-XI run. `mode` is one of:
  //   'morale'        — greedy by morale tier (existing path)
  //   'teamStrength'  — greedy by overall × _rolePenalty
  //   'perPosition'   — strict natural-fit per slot
  _applyAutoXIMode(mode) {
    const beforeOnField = this.playerTeam.onField || [];
    const before = new Set(beforeOnField.map((p) => p.id));

    // customPos is slot-bound — a drag-to-CAM-pocket belongs to
    // whoever ends up occupying that slot, not to the specific
    // player who used to be there. Snapshot the per-slot positions
    // now, clear every player's customPos so a demoted starter
    // doesn't carry it into a different slot or onto the bench,
    // then re-apply by slot index after the picker runs.
    const slotCustomPos = beforeOnField.map((p) =>
      p.customPos ? { ...p.customPos } : null,
    );
    ["onField", "bench", "players"].forEach((k) => {
      this.playerTeam?.[k]?.forEach((p) => {
        if (p.customPos) delete p.customPos;
      });
    });

    // Translate per-slot customPos into the role the slot is
    // effectively playing. Without this, a slot the user dragged
    // into the CAM pocket would still be picked as the formation's
    // nominal CM — i.e. the auto-pick would not be "strongest for
    // the position the slot is now in". Slots with no customPos
    // keep the formation's nominal label.
    const formationSlots =
      Team.SLOT_POSITIONS[this.playerFormation] ||
      Team.SLOT_POSITIONS["442"];
    const effectiveSlots = formationSlots.map((nominal, i) => {
      const cp = slotCustomPos[i];
      if (!cp) return nominal;
      return Team.roleAtPitchPos(cp.x, cp.y) || nominal;
    });

    // excludeUnavailable: suspended / injured starters are pushed
    // into the bench (and beyond MAX_BENCH = the Reserve section).
    // The eligibility validator would otherwise block kickoff with
    // those players in the XI — Auto-XI now resolves that itself.
    if (mode === "perPosition") {
      this.playerTeam.setupSquadByPositionPurity(this.playerFormation, {
        excludeUnavailable: true,
        slots: effectiveSlots,
      });
    } else {
      this.playerTeam.setupSquad(this.playerFormation, {
        metric: mode === "morale" ? "morale" : "overall",
        excludeUnavailable: true,
        slots: effectiveSlots,
      });
    }

    // Re-apply the captured slot positions to the new occupants,
    // propagating to every team-array (onField / bench / players)
    // because the same player can appear as separate objects across
    // them. Bench-bound demoted players stay without customPos
    // (no slot → nothing to carry).
    const newOnField = this.playerTeam.onField || [];
    const limit = Math.min(newOnField.length, slotCustomPos.length);
    for (let i = 0; i < limit; i++) {
      const cp = slotCustomPos[i];
      if (!cp) continue;
      const np = newOnField[i];
      np.customPos = { ...cp };
      ["bench", "players"].forEach((k) => {
        const ref = this.playerTeam?.[k]?.find((pl) => pl.id === np.id);
        if (ref && ref !== np) ref.customPos = { ...cp };
      });
    }

    const after = new Set(newOnField.map((p) => p.id));
    let swapped = 0;
    after.forEach((id) => {
      if (!before.has(id)) swapped++;
    });

    // Auto-XI no longer resets instructions on demoted players —
    // those are per-player attributes that should travel with the
    // player, not bound to a particular slot. (Custom positions
    // are slot-bound; see the per-slot re-apply above.)

    if (typeof GameStorage !== "undefined") {
      GameStorage.savePlayerTeam(this.playerTeam.serialize());
    }
    this.renderManagementPanel();
    const label =
      mode === "morale"
        ? "morale"
        : mode === "perPosition"
          ? "best per position"
          : "team strength";
    this._flashMgmtNotice?.(
      `Auto-XI · ${label} · ${swapped} change${swapped === 1 ? "" : "s"}`,
      "ok",
    );
  }

  // Snapshot only the fields the By Score cycle needs to restore:
  // formation, on-field player IDs in slot order, bench order, and
  // every player's customPos. Instructions live on the player object
  // and are not shuffled by Auto-XI, so they don't need capturing.
  _captureLineupSnapshot() {
    if (!this.playerTeam) return null;
    const customPos = {};
    (this.playerTeam.players || []).forEach((p) => {
      if (p.customPos) customPos[p.id] = { ...p.customPos };
    });
    return {
      formation: this.playerFormation,
      onFieldIds: (this.playerTeam.onField || []).map((p) => p.id),
      benchIds: (this.playerTeam.bench || []).map((p) => p.id),
      customPos,
    };
  }

  // Inverse of _captureLineupSnapshot. Returns true if anything was
  // restored, false on a null/empty snapshot (caller can decide what
  // to tell the user).
  _restoreLineupSnapshot(snap) {
    if (!snap || !this.playerTeam) return false;
    // Reset every customPos first, then re-apply the snapshot's
    // entries so the pitch lays out exactly as it was.
    (this.playerTeam.players || []).forEach((p) => {
      if (p.customPos) delete p.customPos;
      const sp = snap.customPos?.[p.id];
      if (sp) p.customPos = { ...sp };
    });
    this.playerTeam.setupSquadWithLineup(snap.formation, snap.onFieldIds);
    // Re-order the bench by the saved id sequence. setupSquadWithLineup
    // doesn't restore bench order, so a manual reorder keeps the
    // bench/reserve split visually identical to the snapshot.
    if (Array.isArray(snap.benchIds) && this.playerTeam.bench?.length) {
      const byId = new Map(this.playerTeam.bench.map((p) => [p.id, p]));
      const ordered = [];
      snap.benchIds.forEach((id) => {
        const p = byId.get(id);
        if (p) {
          ordered.push(p);
          byId.delete(id);
        }
      });
      byId.forEach((p) => ordered.push(p)); // any new bench members go to the tail
      this.playerTeam.bench = ordered;
    }
    return true;
  }

  // Clear any in-progress By Score cycle. Called whenever the user
  // takes a manual action that would invalidate the snapshot — a
  // drag, a formation change, a By Morale click, kicking off a match.
  _resetByScoreCycle() {
    this._byScoreState = 0;
    this._byScoreSnapshot = null;
  }

  _setAutoSub(key, value) {
    if (!this.tactics.autoSubs) {
      this.tactics.autoSubs = {
        onInjury: "on",
        onStamina: "off",
        onPerformance: "off",
      };
    }
    this.tactics.autoSubs[key] = value;
    if (typeof GameStorage !== "undefined") {
      GameStorage.saveTactics(this.tactics, this.playerFormation);
    }
    this.renderManagementPanel();
  }

  // Periodic poll — called from runMatch's event tick. Throttled to
  // one evaluation every ~5 in-game minutes to avoid thrashing.
  _evaluateAutoSubs() {
    if (!this.isRunning || this.isPaused) return;
    if (this.matchFlow?._kickoffMode) return;
    if (!this.playerTeam || !this.cpuTeam) return;
    if (!this.rules?.canSubstitute("player")) return;
    if (!this.playerTeam.bench?.length) return;

    const policy = this.tactics?.autoSubs || {};
    const stamThreshold =
      policy.onStamina === "low"
        ? 60
        : policy.onStamina === "critical"
          ? 40
          : null;
    const perfThreshold =
      policy.onPerformance === "low"
        ? 6.0
        : policy.onPerformance === "critical"
          ? 5.0
          : null;
    if (!stamThreshold && !perfThreshold) return;

    const minute = this.rules.getMatchMinute(this.timeRemaining);
    if (this._lastAutoSubCheck != null && minute - this._lastAutoSubCheck < 5)
      return;
    this._lastAutoSubCheck = minute;

    for (const p of this.playerTeam.onField) {
      if (!this.rules.canSubstitute("player")) break;
      if (p.position === "GK") continue; // never auto-sub the keeper
      const liveMins = this._liveMinutesPlayed(p);
      if (liveMins < 20) continue; // give them time first

      let reason = null;
      if (stamThreshold && (p.condition ?? 100) < stamThreshold) {
        reason = `stamina ${Math.round(p.condition ?? 100)}%`;
      }
      if (!reason && perfThreshold && liveMins >= 30) {
        // Bump banked minutes so the rating function (which
        // does its own >= 5 minutes check on stats.minutesPlayed)
        // sees the live count.
        const banked = p.stats.minutesPlayed;
        p.stats.minutesPlayed = liveMins;
        const rating = this._computePlayerRating(p, undefined, this.cpuScore);
        p.stats.minutesPlayed = banked;
        if (rating > 0 && rating < perfThreshold) {
          reason = `rating ${rating.toFixed(1)}`;
        }
      }
      if (!reason) continue;

      const replacement = this._pickAutoSubReplacement(p);
      if (!replacement) continue;

      this._executeAutoSub(p, replacement, reason, minute);
      return; // one sub per evaluation tick
    }
  }

  // Bench-replacement picker: same natural position first, then same
  // position family, then best-overall non-GK fallback. Excludes GKs
  // since we never auto-sub the keeper.
  _pickAutoSubReplacement(playerOut) {
    const bench = this.playerTeam?.bench || [];
    if (!bench.length) return null;
    const FAMILY = {
      CB: "def",
      LB: "def",
      RB: "def",
      LWB: "def",
      RWB: "def",
      CDM: "def",
      CM: "mid",
      CAM: "mid",
      LM: "wide",
      RM: "wide",
      LW: "wide",
      RW: "wide",
      ST: "fwd",
      CF: "fwd",
    };
    const bestBy = (pool) =>
      pool
        .slice()
        .sort(
          (a, b) => this.calculateOverall(b) - this.calculateOverall(a),
        )[0] || null;

    const sameNatural = bench.filter(
      (b) => b.naturalPosition === playerOut.naturalPosition,
    );
    if (sameNatural.length) return bestBy(sameNatural);

    const fam = FAMILY[playerOut.naturalPosition];
    const sameFamily = bench.filter(
      (b) => b.naturalPosition !== "GK" && FAMILY[b.naturalPosition] === fam,
    );
    if (sameFamily.length) return bestBy(sameFamily);

    const others = bench.filter((b) => b.naturalPosition !== "GK");
    return bestBy(others);
  }

  // Mirror of confirmSubstitution but driven by the auto-sub policy.
  // Asymmetry preserved: incoming player goes onField as a spread copy
  // with isOnField:true; outgoing keeps its original reference on the
  // bench so its stats survive intact.
  _executeAutoSub(playerOut, playerIn, reason, minute) {
    const outIndex = this.playerTeam.onField.findIndex(
      (p) => p.id === playerOut.id,
    );
    if (outIndex === -1) return;
    this.playerTeam.onField[outIndex] = { ...playerIn, isOnField: true };
    const inIndex = this.playerTeam.bench.findIndex(
      (p) => p.id === playerIn.id,
    );
    if (inIndex !== -1) this.playerTeam.bench[inIndex] = playerOut;
    playerOut.position = playerOut.naturalPosition || playerOut.position;
    this.playerTeam.assignSlotPositions(this.playerFormation);

    this.rules.recordSub("player");
    this.substitutions.push({
      team: "player",
      playerOut: playerOut.name,
      playerIn: playerIn.name,
      time: `${minute}'`,
    });
    this.addEvent(
      `🤖 Auto-sub (${minute}'): <b class="ev-name">${playerOut.name}</b> off — ${reason}. <b class="ev-name">${playerIn.name}</b> on.`,
      "tackle",
      "player",
      "medium",
    );
    this._statSubOff(playerOut);
    this._statSubOn(playerIn);
    this._refreshMatchFlowPlayerInfo();
    this.renderManagementPanel();
    this._renderSubsStrip?.(); // instant chip update, don't wait a tick
  }

  // Wire delegated click handlers for every mounted .mgmt-panel.
  // Formation + tactic buttons are inside each panel scope, so we
  // bind once at boot per panel root via event delegation. Keeps
  // the two scopes (managementScreen / clubhouse Tactic) isolated.
  _wireMgmtPanelHandlers() {
    document.querySelectorAll(".mgmt-panel").forEach((scope) => {
      scope.addEventListener("click", (e) => {
        const fb = e.target.closest(".formation-btn");
        if (fb) {
          // Existing selectFormation expects a button element.
          // It reads dataset.formation — same shape as before.
          this.selectFormation(fb);
          return;
        }
        const tb = e.target.closest(".tactic-btn");
        if (tb && tb.dataset.tactic) {
          this.setTactic(tb.dataset.tactic, tb.dataset.value);
          return;
        }
        // Auto-sub policy buttons share the .tactic-btn style
        // but carry data-autosub instead of data-tactic.
        if (tb && tb.dataset.autosub) {
          this._setAutoSub(tb.dataset.autosub, tb.dataset.value);
          return;
        }
        const ax = e.target.closest(".auto-xi-btn");
        if (ax && ax.dataset.autoXi) {
          this.autoSelectXI(ax.dataset.autoXi);
          return;
        }
        const closeX = e.target.closest(".player-detail-close-btn");
        if (closeX) {
          const overlay = scope.querySelector(".player-detail-overlay");
          if (overlay) overlay.style.display = "none";
          return;
        }
      });
    });
  }

  // Returns the active .mgmt-panel scope — the one inside whichever
  // host is currently visible. Used by render functions so they
  // operate on the right DOM tree.
  _getActiveMgmtScope() {
    // Match Management screen takes priority while visible.
    const mgmtScreen = document.getElementById("managementScreen");
    if (mgmtScreen?.classList.contains("active")) {
      return mgmtScreen.querySelector(".mgmt-panel");
    }
    // Otherwise: whichever ch-view-tactic is active in clubhouse.
    const tacticView = document.querySelector(".ch-view-tactic.active");
    if (tacticView) return tacticView.querySelector(".mgmt-panel");
    // Fallback: first panel on the page.
    return document.querySelector(".mgmt-panel");
  }

  // Open the management UI. Modes:
  //   'tactics' — embedded in the Clubhouse Tactic view (auto-saves
  //               on Back to Clubhouse via the menu).
  //   'kickoff' — Match Management screen, primary action Kick Off.
  //   'inMatch' — Match Management screen, primary action Resume.
  //               Clubhouse access is blocked while in this mode.
  _openTacticsView(mode = "tactics") {
    this._mgmtMode = mode;
    if (mode === "tactics") {
      // Embedded clubhouse view — no separate screen switch.
      this.switchScreen("clubhouseScreen");
      this._setClubhouseView("tactic");
    } else {
      this.switchScreen("managementScreen");
    }
    this.renderManagementPanel();
  }

  // ─── Match-team isolation (Phase 1 architecture) ────────────────
  // Match-day tweaks — formation change, sub, customPos drag,
  // instruction toggle, mid-match autosave — used to leak into
  // the persisted Clubhouse Tactic state, because the match
  // engine and the Tactic view both wrote to `this.playerTeam`.
  //
  // _enterMatch swaps `this.playerTeam` for a clone with isolated
  // `customPos` + `instructions` per player, and stashes the
  // canonical pointers on the simulator. The match engine writes
  // to the clone for the duration of the match; canonical state
  // stays exactly as the user left it in Clubhouse.
  //
  // _exitMatch copies back the fields that SHOULD persist —
  // injuries picked up, suspensions, condition fatigue, morale —
  // and swaps the canonical pointers back in. Tactical state
  // (formation / customPos / instructions / XI) never copies back,
  // so the Clubhouse Tactic view always reads exactly what the
  // user set.

  _enterMatch() {
    if (!this.playerTeam || this._canonicalTeam) return;
    const canonical = this.playerTeam;

    // Deep-clone each player so the engine's customPos/instructions
    // writes target match-only copies. Stats / career / contract /
    // personality remain referenced (career counters propagate to
    // canonical, which is what we want).
    const matchPlayers = (canonical.players || []).map((p) => ({
      ...p,
      customPos: p.customPos ? { ...p.customPos } : null,
      instructions: p.instructions ? { ...p.instructions } : null,
    }));
    const byId = new Map(matchPlayers.map((p) => [p.id, p]));

    // Construct a Team-shaped clone without going through
    // setupSquad (which would re-pick the XI). We carry over the
    // canonical's on-field IDs verbatim so the user's chosen XI
    // is what kicks off.
    const matchTeam = Object.create(Team.prototype);
    Object.assign(matchTeam, {
      teamName: canonical.teamName,
      jerseyColor: canonical.jerseyColor,
      homeColor: canonical.homeColor,
      awayColor: canonical.awayColor,
      clubName: canonical.clubName,
      crestSeed: canonical.crestSeed,
      crestSVG: canonical.crestSVG,
      crestSVGSm: canonical.crestSVGSm,
      homeNation: canonical.homeNation,
      budget: canonical.budget,
      players: matchPlayers,
      startingXI: [],
      onField: [],
      bench: [],
    });
    const onFieldIds = (canonical.onField || []).map((p) => p.id);
    const benchIds = (canonical.bench || []).map((p) => p.id);
    matchTeam.startingXI = onFieldIds.map((id) => byId.get(id)).filter(Boolean);
    matchTeam.onField = matchTeam.startingXI.map((p) => ({
      ...p,
      isOnField: true,
    }));
    matchTeam.bench = benchIds.map((id) => byId.get(id)).filter(Boolean);
    if (matchTeam.onField.length === 11) {
      matchTeam.assignSlotPositions(this.playerFormation);
    }

    // Stash canonical pointers + a deep copy of tactics. Tactics
    // is its own object so a fresh clone protects it from
    // mid-match `setTactic` writes.
    this._canonicalTeam = canonical;
    this._canonicalFormation = this.playerFormation;
    this._canonicalTactics = JSON.parse(JSON.stringify(this.tactics || {}));

    this.playerTeam = matchTeam;
    this.tactics = JSON.parse(JSON.stringify(this.tactics || {}));
  }

  _exitMatch() {
    if (!this._canonicalTeam) return;
    const matchTeam = this.playerTeam;
    const canonical = this._canonicalTeam;

    // Copy back fields that should survive the match — these are
    // the ones the engine writes via ASSIGNMENT (so they don't
    // propagate through the shared references). Stats and
    // career are already shared by reference and have updated
    // in place on canonical throughout the match.
    (matchTeam.players || []).forEach((sp) => {
      const cp = canonical.players.find((p) => p.id === sp.id);
      if (!cp) return;
      if (typeof sp.condition === "number") cp.condition = sp.condition;
      if (typeof sp.moraleScore === "number") cp.moraleScore = sp.moraleScore;
      if (sp.morale) cp.morale = sp.morale;
      if (sp.injury) cp.injury = sp.injury;
      if (sp.suspension) cp.suspension = sp.suspension;
      // Career/match stats live on shared `stats` objects so
      // canonical already sees the live values; no copy needed.
    });

    this.playerTeam = canonical;
    this.tactics = this._canonicalTactics;
    this.playerFormation = this._canonicalFormation;
    this._canonicalTeam = null;
    this._canonicalFormation = null;
    this._canonicalTactics = null;
  }

  // Toggles which right-pane view is visible and which menu item is
  // highlighted. Used for the inline (in-pane) clubhouse content
  // — Stadium / League / Fixtures / Squad / Tactics.
  _setClubhouseView(viewName) {
    document.querySelectorAll(".ch-view").forEach((el) => {
      el.classList.toggle("active", el.dataset.view === viewName);
    });
    const menuKey = viewName === "stadium" ? "home" : viewName;
    document.querySelectorAll(".ch-menu-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.clubhouseAction === menuKey);
    });
  }

  // Renders the league table inline in the clubhouse right pane.
  // Pulls from GameStorage.loadLeague() so updates after matches
  // are reflected; falls back to a friendly empty state.
  _renderClubhouseLeague() {
    const body = document.getElementById("chLeagueBody");
    if (!body) return;
    const league =
      typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : null;
    if (!league || !league.length) {
      body.innerHTML = `<div class="tm-hist-empty">No league generated yet.</div>`;
      return;
    }
    const ordered =
      typeof LeagueGenerator !== "undefined"
        ? LeagueGenerator.sortTable(league)
        : league.slice();

    const { topScorers, topAssists } = this._aggregateTopScorersAndAssists();
    const userClubName = ordered.find((c) => c.isUserClub)?.clubName;

    const statTable = (title, rows, statLabel) => {
      if (!rows.length) {
        return `<div class="ch-stat-table">
                            <div class="ch-stat-head">${title}</div>
                            <div class="tm-hist-empty" style="padding:12px;">No data yet — play a match first.</div>
                        </div>`;
      }
      return `<div class="ch-stat-table">
                        <div class="ch-stat-head">${title}</div>
                        <div class="ch-stat-row header">
                            <span class="cs-num">#</span>
                            <span class="cs-name">Player</span>
                            <span class="cs-club">Club</span>
                            <span class="cs-num">${statLabel}</span>
                        </div>
                        ${rows
                          .map(
                            (r, i) => `
                            <div class="ch-stat-row ${r.clubName === userClubName ? "user-club" : ""}">
                                <span class="cs-num">${i + 1}</span>
                                <span class="cs-name${r.id != null ? " player-link" : ""}"${r.id != null ? ` data-player-id="${r.id}"` : ""}>${r.name}</span>
                                <span class="cs-club"><span class="club-link" data-club-name="${r.clubName}">${r.clubName}</span></span>
                                <span class="cs-num">${r.value}</span>
                            </div>
                        `,
                          )
                          .join("")}
                    </div>`;
    };

    body.innerHTML = `
                    <div class="league-preview" style="max-height:none;">
                        <div class="league-row header">
                            <span class="lp-num">#</span><span></span><span class="lp-name">Club</span>
                            <span class="lp-num">P</span><span class="lp-num">W</span><span class="lp-num">D</span>
                            <span class="lp-num">L</span><span class="lp-num">GF:GA</span><span class="lp-num">Pts</span>
                        </div>
                        ${ordered
                          .map((c, i) => {
                            const visitable = !c.isUserClub;
                            return `
                            <div class="league-row ${c.isUserClub ? "user-club" : ""}">
                                <span class="lp-num">${i + 1}</span>
                                <span class="lp-crest" style="background:${c.jerseyColor};"></span>
                                <span class="lp-name ${visitable ? "club-link" : ""}"${visitable ? ` data-club-name="${c.clubName}"` : ""}>${c.clubName}</span>
                                <span class="lp-num">${c.played}</span>
                                <span class="lp-num">${c.wins}</span>
                                <span class="lp-num">${c.draws}</span>
                                <span class="lp-num">${c.losses}</span>
                                <span class="lp-num">${c.goalsFor}:${c.goalsAgainst}</span>
                                <span class="lp-num">${c.points}</span>
                            </div>`;
                          })
                          .join("")}
                    </div>

                    ${statTable("🥇 Top Scorers", topScorers, "G")}
                    ${statTable("🎯 Top Assists", topAssists, "A")}
                `;
    this._wireClubLinks(body);
    this._wirePlayerLinks(body);
  }

  // Aggregates per-player career goals + assists across every club
  // in the league. Reads from each club's persistent `players[]`
  // roster (populated by LeagueGenerator.ensureRoster at onboarding
  // or lazily on first need). User's club roster is read from the
  // saved playerTeam instead, since that's where the user's roster
  // edits + match increments land.
  // Returns sorted top-N lists ({ name, clubName, value }).
  _aggregateTopScorersAndAssists({ limit = 10 } = {}) {
    if (typeof GameStorage === "undefined")
      return { topScorers: [], topAssists: [] };
    const league = GameStorage.loadLeague?.() || [];
    const userSaved = GameStorage.loadPlayerTeam?.();
    const userClub = league.find((c) => c.isUserClub);
    const userClubName = userClub?.clubName;

    const goals = new Map();
    const assists = new Map();
    const bump = (map, name, clubName, id, n) => {
      if (!name || !n) return;
      const key = `${clubName}::${name}`;
      const cur = map.get(key) || { name, clubName, id, value: 0 };
      cur.value += n;
      map.set(key, cur);
    };

    league.forEach((club) => {
      // User's club uses the saved playerTeam roster as the source
      // of truth — that's where the live match writes career stats.
      const roster = club.isUserClub
        ? userSaved?.players || []
        : club.players || [];
      roster.forEach((p) => {
        bump(goals, p.name, club.clubName, p.id, p.goals || 0);
        bump(assists, p.name, club.clubName, p.id, p.assists || 0);
      });
    });

    // Fallback for very fresh saves where no league/rosters exist yet
    // — fall back to the previous history-snapshot aggregation so the
    // first match's data shows up too.
    if (goals.size === 0 && assists.size === 0) {
      const history = GameStorage.loadHistory?.() || [];
      history.forEach((m) => {
        [m.playerLineup, m.cpuLineup].forEach((snap) => {
          if (!snap?.lineup) return;
          snap.lineup.forEach((p) => {
            bump(goals, p.name, snap.clubName, p.id, p.goals || 0);
            bump(assists, p.name, snap.clubName, p.id, p.assists || 0);
          });
        });
      });
    }

    const sortDesc = (a, b) =>
      b.value - a.value || a.name.localeCompare(b.name);
    void userClubName; // referenced via map keys; preserved for future filtering
    return {
      topScorers: [...goals.values()].sort(sortDesc).slice(0, limit),
      topAssists: [...assists.values()].sort(sortDesc).slice(0, limit),
    };
  }

  // Renders the round-robin fixture list inline in the clubhouse right pane,
  // grouped by round. When visiting another club, each round shows ONLY
  // that club's match (their fixture list); in own-clubhouse mode the
  // full slate is shown with the user's row highlighted.
  _renderClubhouseFixtures() {
    const body = document.getElementById("chFixturesBody");
    if (!body) return;
    const fixtures =
      typeof GameStorage !== "undefined" ? GameStorage.loadFixtures() : null;
    const league =
      typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : [];
    const currentISO =
      typeof GameStorage !== "undefined" ? GameStorage.loadCurrentDate() : null;
    const userClubName =
      (league || []).find((c) => c.isUserClub)?.clubName || null;
    const focusClubName = this._visitingClub?.clubName || userClubName;
    const visiting = !!this._visitingClub;

    if (!fixtures || !fixtures.length) {
      body.innerHTML = `<div class="tm-hist-empty">No fixtures generated yet.</div>`;
      return;
    }

    // Classify each round: past (all matches played), today (the
    // current in-game date matches this round's date), or upcoming.
    const roundClass = (rd) => {
      const allPlayed = rd.matches.every((m) => m.played);
      if (rd.date && currentISO && rd.date === currentISO) return "today";
      if (allPlayed) return "past";
      return "upcoming";
    };

    // Filter helper: when visiting, only the focus club's match in
    // each round is shown ("their fixture list"). At home, show all.
    const matchesFor = (rd) =>
      visiting
        ? (rd.matches || []).filter(
            (m) => m.home === focusClubName || m.away === focusClubName,
          )
        : rd.matches || [];

    body.innerHTML = fixtures
      .map((rd) => ({ rd, matches: matchesFor(rd) }))
      .filter(({ matches }) => matches.length)
      .map(({ rd, matches }) => {
        const cls = roundClass(rd);
        const tag =
          cls === "today" ? `<span class="ch-fix-tag">TODAY</span>` : "";
        const dateLabel = rd.date
          ? `<span class="ch-fix-date">${this._formatDate(rd.date)}</span>`
          : "";
        return `<div class="ch-fix-round ${cls}">
                            <div class="ch-fix-round-head">Round ${rd.round}${tag}${dateLabel}</div>
                            ${matches
                              .map((m) => {
                                const isFocus =
                                  focusClubName &&
                                  (m.home === focusClubName ||
                                    m.away === focusClubName);
                                const vsLabel = m.played
                                  ? `${m.homeScore ?? 0} – ${m.awayScore ?? 0}`
                                  : "vs";
                                const homeVisit = m.home !== focusClubName;
                                const awayVisit = m.away !== focusClubName;
                                return `<div class="ch-fix-match ${isFocus ? "user-club" : ""} ${m.played ? "played" : ""}">
                                    <span class="ch-fix-home ${homeVisit ? "club-link" : ""}"${homeVisit ? ` data-club-name="${m.home}"` : ""}>${m.home}</span>
                                    <span class="ch-fix-vs">${vsLabel}</span>
                                    <span class="ch-fix-away ${awayVisit ? "club-link" : ""}"${awayVisit ? ` data-club-name="${m.away}"` : ""}>${m.away}</span>
                                </div>`;
                              })
                              .join("")}
                        </div>`;
      })
      .join("");
    this._wireClubLinks(body);
  }

  // ─── Next-match preview ────────────────────────────────────
  // Walks the saved fixture list, picks the first unplayed match
  // involving the user club, and renders the matchup card + Play
  // button. The Play button triggers the fast-forward overlay.
  // ─── Pre-season helpers ─────────────────────────────────────────
  // The career calendar starts 8 weeks before round 1 so the user
  // has a window to scout / set tactics. During that pre-season
  // period the "Skip to next match" shortcut is replaced with
  // "Next week" — small calendar nudges that drain weekly
  // bulletins + tick the world's between-match sims, but never
  // jump straight to the first competitive fixture.

  // Days from `currentDate` to the user's first unplayed fixture.
  // Returns null when no fixture or no current date is set.
  _daysUntilFirstMatch() {
    if (typeof GameStorage === "undefined") return null;
    const next = this._findNextUserFixture();
    const today = GameStorage.loadCurrentDate();
    if (!next?.date || !today) return null;
    const ms = new Date(next.date) - new Date(today);
    return Math.floor(ms / 86400000);
  }

  // Pre-season window = > 7 days from the next fixture. Inside the
  // 1-week window, the user gets the regular "Skip to next match"
  // button back so the season can actually start.
  _isPreSeason() {
    const d = this._daysUntilFirstMatch();
    return d != null && d > 7;
  }

  // Advance the in-game calendar by N days (default 7) without
  // touching the match flow. Persists the new date, runs the
  // between-week background sims (NT fixtures + free-agent
  // market), and recovers player condition for the elapsed days.
  // Used by the pre-season "Next week" button — never lands the
  // user on a match.
  _advanceCalendar(days = 7) {
    if (typeof GameStorage === "undefined") return null;
    const startISO = GameStorage.loadCurrentDate();
    if (!startISO) return null;
    const end = new Date(startISO);
    end.setDate(end.getDate() + days);
    const endISO = end.toISOString().slice(0, 10);
    GameStorage.saveCurrentDate(endISO);
    this._simulateDueIntlFixtures?.(endISO);
    this._simulateFreeAgentMarket?.();
    this._recoverConditionOverDays?.(days);
    // Tick injuries + suspensions so a pre-season "Next Week"
    // jump actually heals players over the elapsed days.
    this._tickPlayerStatuses?.();
    this._refreshDateLabel?.();
    return { startISO, endISO };
  }

  // Pre-season equivalent of _skipToNextMatch. Drains any queued
  // social events with the same flash overlay, advances the
  // calendar by a week (or less if a pending contract offer is
  // due sooner — the manager must address those before more
  // days pass), then re-queues a fresh week's events and either
  // intercepts onto the due offer or dispatches a new bulletin.
  _advanceOneWeek() {
    // Re-entry guard. Double-clicking Next Week used to stack
    // two advance runs whose setTimeout chains finished out of
    // order, leaving the overlay stuck visible.
    if (this._advanceWeekBusy) return;
    this._advanceWeekBusy = true;
    this._ensureEventQueue();
    // Cap the advance at the soonest pending-offer response so
    // the user can't sleepwalk past a deadline. If no offers
    // are pending (or none are within 7 days), full 7-day jump.
    const advanceDays = this._daysToFirstDueOffer(7);

    // Pull both leading socials AND the trailing match marker —
    // the match isn't happening this week.
    const socials = [];
    while (this.eventQueue.length && this.eventQueue[0].type === "social") {
      socials.push(this.eventQueue.shift().event);
    }
    if (this.eventQueue.length && this.eventQueue[0].type === "match") {
      this.eventQueue.shift();
    }

    const overlay = document.getElementById("bsOverlay");
    const iconEl = document.getElementById("bsIcon");
    const catEl = document.getElementById("bsCategory");
    const headEl = document.getElementById("bsHeadline");
    const fillEl = document.getElementById("bsProgressFill");
    const statusEl = document.getElementById("bsStatus");

    // Single cleanup path — hide overlay + clear the busy flag. Called
    // from finish(), from the watchdog below, and from any error path.
    // Idempotent: safe to call twice.
    const cleanup = () => {
      overlay?.classList.remove("active");
      overlay?.setAttribute("aria-hidden", "true");
      this._advanceWeekBusy = false;
    };

    // Watchdog — if anything below throws or hangs (e.g. a malformed
    // bulletin in SocialEvents.pickWeek, a corrupt free-agent record),
    // forcibly release the busy lock after ~6s of wall time per
    // expected bulletin (plus a 4s floor) so the next click works.
    // Without this, a single exception in _advanceCalendar leaves
    // _advanceWeekBusy=true and every future "Next Week" is a no-op.
    const watchdogMs = 4000 + (socials.length || 0) * 1500;
    const watchdog = setTimeout(() => {
      if (this._advanceWeekBusy) {
        console.warn("[NextWeek] watchdog forced cleanup after", watchdogMs, "ms");
        cleanup();
      }
    }, watchdogMs);

    const finish = () => {
      clearTimeout(watchdog);
      // Run the sim work BEFORE hiding the overlay — int'l
      // fixtures + free-agent market + condition recovery can
      // take a beat. Hiding the overlay first leaves the
      // user staring at a frozen prior view.
      try {
        this._advanceCalendar(advanceDays);
        // Fresh queue so _dispatchNextEvent repopulates from
        // SocialEvents.pickWeek with new headlines — but preserve
        // any transfer/poach bulletins that _simulateFreeAgentMarket
        // just appended; without this they were lost every cycle.
        const carry = (this.eventQueue || []).filter(
          (q) =>
            q.type === "social" &&
            (q.event?.id?.startsWith?.("poach_") ||
              q.event?.id?.startsWith?.("xfer_")),
        );
        this.eventQueue = carry;
      } catch (err) {
        // A throw inside calendar tick used to strand the
        // overlay + busy flag — the next click became a no-op
        // and the bulletin appeared to "stop loading". Now we
        // log, clean up, and let the user retry.
        console.error("[NextWeek] advance failed:", err);
      } finally {
        cleanup();
      }
      try {
        // Intercept onto the first pending offer that's now due,
        // so the manager actually sees the response instead of
        // it sitting unread on a player detail page.
        const dueOffer = this._firstDueOffer();
        if (dueOffer) {
          const player = this._lookupPlayerById(dueOffer.playerId);
          if (player && this._openContractOfferView) {
            this._openContractOfferView(player);
            return;
          }
        }
        this._dispatchNextEvent();
      } catch (err) {
        console.error("[NextWeek] dispatch failed:", err);
      }
    };

    // No leading bulletins → still show the overlay briefly so
    // the user gets visual feedback while the sim work runs.
    const advLabel =
      advanceDays === 7
        ? "1 week"
        : `${advanceDays} day${advanceDays === 1 ? "" : "s"}`;
    overlay?.classList.add("active");
    overlay?.setAttribute("aria-hidden", "false");
    if (statusEl)
      statusEl.textContent =
        `Advancing ${advLabel}` +
        (socials.length
          ? ` · ${socials.length} bulletin${socials.length === 1 ? "" : "s"}`
          : "") +
        (advanceDays < 7 ? " · offer response due" : "");
    if (!socials.length) {
      if (iconEl) iconEl.textContent = "⏭️";
      if (catEl) catEl.textContent = "";
      if (headEl) headEl.textContent = `Advancing ${advLabel}…`;
      if (fillEl) fillEl.style.width = "100%";
      // Small fixed wait so the user registers the overlay
      // even when there are no bulletins to flash.
      setTimeout(finish, 350);
      return;
    }

    // Snappier flash (was 550ms) — 300ms still lets the headline
    // register without making 3-4 bulletins feel like a stall.
    const PER_EVENT = 300;
    let idx = 0;
    const showNext = () => {
      if (idx >= socials.length) {
        setTimeout(finish, 200);
        return;
      }
      // Wrap each bulletin render in its own try so one malformed
      // event can't break the chain and leave the overlay stuck.
      // Pre-fix, an exception here meant `setTimeout(showNext)` was
      // never scheduled — so the overlay sat at e.g. 25% forever.
      try {
        const ev = socials[idx];
        this._applyBulletinEffects(ev);
        this._appendBulletinHistory(ev);
        if (iconEl) iconEl.textContent = ev.icon || "📰";
        if (catEl) catEl.textContent = (ev.category || "").toUpperCase();
        if (headEl) headEl.textContent = ev.headline;
        if (fillEl)
          fillEl.style.width = `${((idx + 1) / socials.length) * 100}%`;
      } catch (err) {
        console.error("[NextWeek] bulletin render failed:", err);
      }
      idx++;
      setTimeout(showNext, PER_EVENT);
    };
    showNext();
  }

  // Days from `currentDate` to the soonest pending-offer response.
  // Capped above at `maxDays`. Returns `maxDays` when no offers
  // are pending OR none are within the window. Offers already in
  // the past (somehow missed) return 1 so the next click still
  // advances at least one day before intercepting.
  _daysToFirstDueOffer(maxDays = 7) {
    if (typeof GameStorage === "undefined") return maxDays;
    const pending = GameStorage.loadPendingOffers() || [];
    const today = GameStorage.loadCurrentDate();
    if (!pending.length || !today) return maxDays;
    let min = maxDays;
    let hasPast = false;
    for (const o of pending) {
      if (!o.responseDate) continue;
      const d = Math.ceil(
        (new Date(o.responseDate) - new Date(today)) / 86400000,
      );
      if (d <= 0) {
        hasPast = true;
        continue;
      }
      if (d < min) min = d;
    }
    if (hasPast) return 1;
    return min;
  }

  // First pending offer whose responseDate has already arrived
  // (i.e. is due NOW after the calendar advance). Returns null
  // when there's nothing waiting on the manager.
  _firstDueOffer() {
    if (typeof GameStorage === "undefined") return null;
    const pending = GameStorage.loadPendingOffers() || [];
    const today = GameStorage.loadCurrentDate();
    if (!pending.length || !today) return null;
    return (
      pending.find((o) => o.responseDate && o.responseDate <= today) || null
    );
  }

  _findNextUserFixture() {
    const fixtures =
      typeof GameStorage !== "undefined" ? GameStorage.loadFixtures() : null;
    const league =
      typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : [];
    const userClub = (league || []).find((c) => c.isUserClub) || null;
    if (!fixtures || !userClub) return null;
    for (const rd of fixtures) {
      const m = (rd.matches || []).find(
        (x) =>
          !x.played &&
          (x.home === userClub.clubName || x.away === userClub.clubName),
      );
      if (m)
        return { round: rd.round, date: rd.date, match: m, league, userClub };
    }
    return null;
  }

  _renderNextMatchView() {
    const body = document.getElementById("chNextMatchBody");
    if (!body) return;
    const next = this._findNextUserFixture();
    if (!next) {
      body.innerHTML = `<div class="ch-nm-empty">No more fixtures this season. Reset career to start a new season.</div>`;
      return;
    }
    const { round, date, match, league, userClub } = next;
    const homeClub = league.find((c) => c.clubName === match.home) || null;
    const awayClub = league.find((c) => c.clubName === match.away) || null;
    const userIsHome = match.home === userClub.clubName;
    const venue = `${homeClub?.cityName || match.home} Stadium`;
    const competition = this._currentCompetitionName();
    const crest = (c) =>
      c && typeof CrestGenerator !== "undefined"
        ? CrestGenerator.generateSVG(c.crestSeed, c.jerseyColor, 84)
        : "";

    body.innerHTML = `
                    <div class="ch-nm-round"><b>Round ${round}</b>${date ? " · " + this._formatDate(date) : ""}</div>
                    <div class="ch-nm-matchup">
                        <div class="ch-nm-team home ${userIsHome ? "user" : ""}">
                            ${crest(homeClub)}
                            <div class="ch-nm-name">${match.home}</div>
                            <div class="ch-nm-sub">Home</div>
                        </div>
                        <div class="ch-nm-vs">vs</div>
                        <div class="ch-nm-team away ${!userIsHome ? "user" : ""}">
                            ${crest(awayClub)}
                            <div class="ch-nm-name">${match.away}</div>
                            <div class="ch-nm-sub">Away</div>
                        </div>
                    </div>
                    <div class="ch-nm-meta">
                        <div><span class="lbl">Competition</span>${competition}</div>
                        <div><span class="lbl">Venue</span>${venue}</div>
                        <div><span class="lbl">Round</span>${round} of ${this._totalRounds()}</div>
                        <div><span class="lbl">Kickoff</span>${date ? this._formatDate(date) : "—"}</div>
                    </div>
                    <div class="ch-nm-play-row">
                        <button class="ch-nm-play-btn" id="chNextMatchPlayBtn">▶ Play Match</button>
                        <button class="ch-nm-play-btn" id="chNextMatchWeekBtn" style="display:none;">⏭️ Next Week</button>
                    </div>
                    <div class="ch-nm-pre-hint" id="chNextMatchPreHint" style="display:none;"></div>
                `;
    const btn = document.getElementById("chNextMatchPlayBtn");
    const weekBtn = document.getElementById("chNextMatchWeekBtn");
    const hint = document.getElementById("chNextMatchPreHint");

    // Pre-season gate — Play Match is disabled until 1 week
    // remains. The user advances the calendar via Next Week
    // (same handler as the bulletin Skip button uses).
    const daysOut = this._daysUntilFirstMatch?.();
    if (this._isPreSeason?.() && daysOut != null) {
      if (btn) btn.style.display = "none";
      if (weekBtn) weekBtn.style.display = "";
      if (hint) {
        const wk = Math.ceil(daysOut / 7);
        hint.style.display = "";
        hint.textContent = `Pre-season — ${daysOut} day${daysOut === 1 ? "" : "s"} (~${wk} week${wk === 1 ? "" : "s"}) to kickoff. Advance the calendar a week at a time.`;
      }
      weekBtn?.addEventListener("click", () => this._advanceOneWeek());
      return;
    }

    // Match-eligibility gate. Runs every pre-match rule and
    // disables Play Match if any fail. The hint lists every
    // failure so the user can resolve them in one pass.
    const errors = this._validateMatchEligibility();
    if (errors.length) {
      if (btn) btn.disabled = true;
      if (hint) {
        hint.style.display = "";
        const items = errors.map((e) => `<li>${e.message}</li>`).join("");
        hint.innerHTML = `⚠ Cannot play match — fix the following in <b>Tactics</b>:<ul style="margin:6px 0 0 18px;padding:0;">${items}</ul>`;
      }
      return;
    }

    btn?.addEventListener("click", () => this._fastForwardToMatch(next));
  }

  _currentCompetitionName() {
    const mgr =
      typeof GameStorage !== "undefined" ? GameStorage.loadManager() : null;
    const nation = mgr?.nation ? getNationByCode(mgr.nation) : null;
    return nation?.leagueName || "League";
  }

  _totalRounds() {
    const fixtures =
      typeof GameStorage !== "undefined" ? GameStorage.loadFixtures() : null;
    return Array.isArray(fixtures) ? fixtures.length : 0;
  }

  // ─── Next Event queue + dispatcher ─────────────────────────────
  // The "Next Event" menu button drains a queue of social-event +
  // match-marker items. On empty, the queue is refilled with 2–4
  // SocialEvents.pickWeek items followed by a single match marker —
  // so a typical "week" plays out as a handful of news headlines and
  // then the fixture. The queue is in-memory only (no persistence
  // across reloads); a fresh load just re-seeds the week.
  _ensureEventQueue() {
    if (!this.eventQueue) this.eventQueue = [];
    if (this.eventQueue.length === 0) {
      // If the calendar has already reached (or passed) the
      // next user fixture, the match takes priority — skip
      // the weekly bulletins. Without this guard a reload
      // on match-day would re-queue 2-4 socials and the
      // "Next Event" button would feed bulletins instead of
      // opening the Play Match view.
      const today =
        typeof GameStorage !== "undefined"
          ? GameStorage.loadCurrentDate?.()
          : null;
      const next = this._findNextUserFixture?.();
      if (today && next?.date && next.date <= today) {
        this.eventQueue.push({ type: "match" });
        return;
      }
      const n = 2 + Math.floor(Math.random() * 3); // 2..4
      const events =
        typeof SocialEvents !== "undefined" && this.playerTeam
          ? SocialEvents.pickWeek(this.playerTeam, n)
          : [];
      events.forEach((e) => this.eventQueue.push({ type: "social", event: e }));
      this.eventQueue.push({ type: "match" });
    }
  }

  _dispatchNextEvent() {
    // Required-action intercept: a contract offer whose response
    // date has passed needs the user's accept/sign/walk decision
    // before anything else. Without this, Next Event would shift
    // past the news/match marker and the user might miss the
    // window to sign their target. Same intercept as _advanceOneWeek
    // — re-using _firstDueOffer + _openContractOfferView so both
    // paths converge on the same UI.
    const dueOffer = this._firstDueOffer?.();
    if (dueOffer) {
      const player = this._lookupPlayerById?.(dueOffer.playerId);
      if (player && this._openContractOfferView) {
        this._openContractOfferView(player);
        return;
      }
    }

    this._ensureEventQueue();
    const next = this.eventQueue.shift();
    if (!next) return;
    if (next.type === "social") {
      this._navigateTo("📰 Bulletin · " + next.event.icon, () => {
        this._setClubhouseView("social-event");
        this._renderSocialEventView(next.event);
      });
    } else {
      this._navigateTo("⚽ Next Match", () => {
        this._setClubhouseView("next-match");
        this._renderNextMatchView();
      });
    }
  }

  // Whether the debug overlay should be shown — toggles between the
  // narrative (production) and forensic (debug) view of a social
  // event. Enable with `?debug=1` on the URL, by tapping the
  // header city/sub-line three times, or via
  //   localStorage.fsim_debug = '1'
  // Off → player names are replaced with vague phrases and the
  // morale-impact panel is hidden.
  _isDebug() {
    try {
      if (/[?&]debug=1\b/.test(window.location.search)) return true;
      return window.localStorage?.getItem("fsim_debug") === "1";
    } catch (e) {
      return false;
    }
  }

  // Show / hide the movement-engine badge on the pitch view.
  // Visible only in DEBUG mode. Clicking cycles V1 → V2 → V3 → V4 live —
  // MatchFlow reschedules its drift interval immediately and the
  // choice persists in localStorage (fsim_engine).
  _refreshEngineVersionBadge() {
    const el = document.getElementById("engineVersionBadge");
    if (!el) return;
    const debug = this._isDebug();
    el.style.display = debug ? "block" : "none";
    if (!debug) return;
    const ver = this.matchFlow?.engineVersion || "V2";
    el.textContent = ver;
    el.setAttribute("data-ver", ver);
    if (!el._engineToggleWired) {
      el._engineToggleWired = true;
      el.addEventListener("click", () => {
        // Cycle V1 → V2 → V3 → V4 → V1.
        const cur = this.matchFlow?.engineVersion || "V4";
        const next =
          cur === "V1"
            ? "V2"
            : cur === "V2"
              ? "V3"
              : cur === "V3"
                ? "V4"
                : "V1";
        this.matchFlow?.setEngineVersion?.(next);
        this._refreshEngineVersionBadge();
      });
    }
  }

  // Easter-egg debug toggle: 3 quick taps on the header sub-line
  // (city · nation) flips localStorage.fsim_debug. Idempotent —
  // safe to call every render; the listener only binds once per
  // element via the _debugTapWired marker.
  _wireDebugToggleTap(elementId) {
    const el = document.getElementById(elementId);
    if (!el || el._debugTapWired) return;
    el._debugTapWired = true;
    el.style.cursor = "pointer";
    el.title = "Tap 3× to toggle debug";
    let taps = 0;
    let lastTap = 0;
    el.addEventListener("click", () => {
      const now = Date.now();
      if (now - lastTap > 1500) taps = 0;
      lastTap = now;
      taps++;
      if (taps >= 3) {
        taps = 0;
        const enabled = this._isDebug();
        try {
          if (enabled) window.localStorage.removeItem("fsim_debug");
          else window.localStorage.setItem("fsim_debug", "1");
        } catch (e) {}
        this._showDebugToast(!enabled);
        // Re-render every debug-gated visual (engine-version
        // badge, on-pitch zone-strength grid, timer
        // highlight) so the city-tap and the clock triple-
        // click toggles land on the same UI state.
        this._refreshDebugVisuals?.();
      }
    });
  }

  // Minimal toast confirming the new debug state. Auto-removes after
  // ~2 seconds. No CSS dependency — inlined so it works regardless
  // of which screen is currently active.
  _showDebugToast(isOn) {
    const prev = document.getElementById("_fsimDebugToast");
    if (prev) prev.remove();
    const toast = document.createElement("div");
    toast.id = "_fsimDebugToast";
    toast.textContent = isOn ? "🐛 Debug mode ON" : "Debug mode OFF";
    toast.style.cssText = [
      "position:fixed",
      "top:60px",
      "left:50%",
      "transform:translateX(-50%)",
      `background:${isOn ? "rgba(255,215,0,0.95)" : "rgba(20,20,20,0.95)"}`,
      `color:${isOn ? "#111" : "#EEF3EE"}`,
      "padding:10px 20px",
      "border-radius:6px",
      "font:600 13px -apple-system,sans-serif",
      "letter-spacing:0.5px",
      "box-shadow:0 8px 24px rgba(0,0,0,0.4)",
      "z-index:99999",
      "opacity:0",
      "transition:opacity 0.2s",
    ].join(";");
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.opacity = "1";
    });
    setTimeout(() => {
      toast.style.opacity = "0";
      setTimeout(() => toast.remove(), 250);
    }, 1800);
  }

  // Apply the morale effect of a social event and render the news
  // panel. Player-scoped events affect their named target; team-scoped
  // events fire across the whole squad. In production mode names are
  // anonymised ("a key squad member") and morale deltas hidden — the
  // manager learns by observing form. Debug mode shows everything.
  _renderSocialEventView(socialEvent, opts = {}) {
    if (!socialEvent) return;
    const readOnly = !!opts.readOnly;
    const view = document.querySelector(".ch-view-social-event");
    const header = document.getElementById("chSocialEventTitle");
    const icon = document.getElementById("chSocialEventIcon");
    const chip = document.getElementById("chSocialEventCategoryChip");
    const histBtn = document.getElementById("chBulletinHistoryBtn");
    const body = document.getElementById("chSocialEventBody");
    if (view && socialEvent.category) {
      view.style.backgroundImage = `url('resources/event-bg/${socialEvent.category}.jpg')`;
    }
    if (header)
      header.textContent = readOnly ? "Bulletin · Archived" : "Bulletin";
    if (icon) icon.textContent = socialEvent.icon || "📰";
    if (chip) chip.textContent = socialEvent.category.toUpperCase();
    if (histBtn && !histBtn._wired) {
      histBtn._wired = true;
      histBtn.addEventListener("click", () => this._showBulletinHistory());
    }
    if (!body) return;

    const debug = this._isDebug();

    // Apply morale effects only on the first render of a fresh bulletin —
    // re-opens from history are read-only.
    const affected = readOnly ? [] : this._applyBulletinEffects(socialEvent);
    if (!readOnly) {
      // Append now so we know the bulletin's index for Prev/Next.
      this._appendBulletinHistory(socialEvent);
    }

    // Resolve the bulletin's position in history. For fresh renders,
    // it's the last entry (just appended above). For read-only
    // re-opens, the caller passes the explicit index.
    const hist = this._loadBulletinHistory();
    let bIdx =
      typeof opts.bulletinIdx === "number"
        ? opts.bulletinIdx
        : readOnly
          ? null
          : hist.length - 1;
    const canPrev = bIdx != null && bIdx > 0;
    // Next is always enabled: steps within history, or — when on
    // the latest entry — triggers the queue's Next Event.
    const canNext = true;

    // Headline/body keep the player name as resolved by SocialEvents,
    // but wrap the name in a clickable link to the player detail
    // view. Morale numbers remain debug-only.
    const wrapPlayerLink = (text) => {
      const p = this._resolveBulletinPlayer(socialEvent);
      if (!p || !p.name || p.id == null) return text;
      const re = new RegExp(p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
      return text.replace(
        re,
        `<a class="se-player-link" data-player-id="${p.id}" href="#">${p.name}</a>`,
      );
    };
    const wrapClubLinks = (text) => {
      const clubs = Array.isArray(socialEvent.clubs) ? socialEvent.clubs : [];
      return clubs.reduce((html, club) => {
        const name = club?.name || club?.clubName || "";
        if (!name) return html;
        const re = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
        return html.replace(
          re,
          `<a class="club-link se-club-link" data-club-name="${name}" href="#">${name}</a>`,
        );
      }, text);
    };
    const wrapLinks = (text) => wrapClubLinks(wrapPlayerLink(text || ""));
    const headline = wrapLinks(socialEvent.headline);
    const bodyText = wrapLinks(socialEvent.body);
    const bulletinPlayer = this._resolveBulletinPlayer(socialEvent);
    const bulletinAvatar = this._bulletinPlayerAvatarHTML(bulletinPlayer);
    const avatarLinkAttrs =
      bulletinPlayer?.id != null
        ? ` player-link" data-player-id="${bulletinPlayer.id}`
        : "";
    const bodyHTML = bulletinAvatar
      ? `<div class="se-content se-content-player">
            <div class="se-player-avatar${avatarLinkAttrs}">${bulletinAvatar}</div>
            <div class="se-copy"><p class="se-body">${bodyText}</p></div>
         </div>`
      : `<p class="se-body">${bodyText}</p>`;

    // Debug panel — full delta breakdown so the system is auditable.
    let debugPanel = "";
    if (debug) {
      const shown = affected
        .slice()
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        .slice(0, socialEvent.scope === "team" ? 5 : 1)
        .filter((a) => a.delta !== 0);
      const row = ({ player, delta }) => {
        const sign = delta > 0 ? "+" : "";
        const col =
          delta > 0 ? "#34D399" : delta < 0 ? "#F87171" : "var(--c-text-2)";
        return `<div class="se-affected-row">
                            <div class="se-name player-link" data-player-id="${player.id}">${player.name}</div>
                            <div class="se-arch">${player.personality?.archetype || ""}</div>
                            <div class="se-delta" style="color:${col};">${sign}${Math.round(delta)}</div>
                        </div>`;
      };
      const teamSummary =
        socialEvent.scope === "team" && affected.length
          ? `<div class="se-summary">Squad reaction across ${affected.length} players · ${affected.filter((a) => a.delta > 0).length} positive · ${affected.filter((a) => a.delta < 0).length} negative.</div>`
          : "";
      debugPanel = shown.length
        ? `<div class="se-affected">
                            <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:var(--c-gold);font-weight:800;margin-bottom:6px;">Debug · Squad impact</div>
                            ${shown.map(row).join("")}
                            ${teamSummary}
                          </div>`
        : "";
    }

    const navHTML = `
                    <div class="se-nav">
                        <button class="se-nav-btn" data-step="-1" ${canPrev ? "" : "disabled"}>‹ Previous</button>
                        <button class="se-nav-btn" data-step="+1" ${canNext ? "" : "disabled"}>Next ›</button>
                    </div>`;

    // Skip-to-next-match button — only on live bulletins, not
    // archived re-opens. Hidden once the queue is on the match
    // marker (nothing left to skip past). During pre-season
    // (> 1 week to first fixture) the same button advances the
    // calendar one week instead of jumping straight to the
    // match, so the user has to play through the build-up.
    const preSeason = this._isPreSeason?.();
    const skipLabel = preSeason ? `⏭️ Next week` : `⏭️ Skip to next match`;
    const skipTitle = preSeason
      ? `Pre-season — fast-forwarding past the first match is disabled. Advances the calendar by 7 days.`
      : `Skip remaining bulletins and head to the next match preview.`;
    const skipHTML = !readOnly
      ? `<div class="se-skip-row">
                          <button class="se-skip-btn" id="seSkipBtn" title="${skipTitle}">${skipLabel}</button>
                       </div>`
      : "";

    body.innerHTML = `
                    <article class="social-event-card">
                        <div class="se-kicker">${socialEvent.category}</div>
                        <h2 class="se-headline">${headline}</h2>
                        <div class="se-byline">${this._socialEventByline(socialEvent)}</div>
                        ${bodyHTML}
                        ${debugPanel}
                        ${navHTML}
                    </article>
                    ${skipHTML}`;

    // Wire skip button (only present on live bulletins). Routes
    // to _advanceOneWeek during pre-season, _skipToNextMatch
    // otherwise. The choice is re-evaluated each render so the
    // button updates as the calendar approaches the first
    // fixture.
    const skipBtn = document.getElementById("seSkipBtn");
    if (skipBtn) {
      skipBtn.addEventListener("click", () => {
        if (this._isPreSeason?.()) this._advanceOneWeek();
        else this._skipToNextMatch();
      });
    }

    // Wire the Previous / Next history-step buttons. Previous
    // steps to the older bulletin; Next steps to the newer one
    // OR — if already on the latest — triggers Next Event.
    body.querySelectorAll(".se-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        const step = parseInt(btn.dataset.step, 10);
        if (step < 0) {
          if (bIdx != null && bIdx > 0) this._reopenBulletin(bIdx - 1);
          return;
        }
        // Forward: step in history if a newer entry exists,
        // else drain the live event queue.
        const histNow = this._loadBulletinHistory();
        if (bIdx != null && bIdx < histNow.length - 1) {
          this._reopenBulletin(bIdx + 1);
        } else {
          this._dispatchNextEvent();
        }
      });
    });

    // Wire player-name links to navigate to Squad → player detail.
    body.querySelectorAll(".se-player-link").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        const pid = parseInt(a.dataset.playerId, 10);
        const player = this._lookupPlayerById(pid);
        if (!player) return;
        this._openPlayerDetail(player);
      });
    });

    // Affected-player rows inside the social-event card →
    // open Player Details on click. Lookup falls back to the
    // user squad first (most common), then standard pools.
    this._wirePlayerLinks(body);
    this._wireClubLinks(body);

    // (Bulletin history append happens earlier so the Prev/Next
    // buttons can resolve the new entry's index before render.)
  }

  _resolveBulletinPlayer(event) {
    if (!event) return null;
    const direct = event.player || null;
    if (direct?.avatar) return direct;
    const id = direct?.id ?? event.playerId ?? null;
    if (id != null) {
      const found = this._lookupPlayerById(id);
      if (found) return found;
    }
    const name = direct?.name || event.playerName || null;
    if (!name) return direct;
    const pools = [];
    pools.push(this.playerTeam?.players || []);
    pools.push(this.playerTeam?.youthPlayers || []);
    if (typeof GameStorage !== "undefined") {
      const league = GameStorage.loadLeague?.() || [];
      league.forEach((c) => {
        pools.push(c.players || []);
        pools.push(c.youthPlayers || []);
      });
      (GameStorage.loadWorldClubs?.() || []).forEach((c) =>
        pools.push(c.players || []),
      );
      pools.push(GameStorage.loadFreeAgents?.() || []);
    }
    for (const pool of pools) {
      const found = (pool || []).find((p) => p?.name === name);
      if (found) return found;
    }
    return direct;
  }

  _bulletinPlayerAvatarHTML(player) {
    if (!player?.avatar || typeof AvatarGenerator === "undefined") return "";
    const clubInfo = this._resolvePlayerClub(player);
    const club = clubInfo?.name ? this._lookupClubByName(clubInfo.name) : null;
    const jersey = club?.jerseyColor || this.playerTeam?.jerseyColor || "#888888";
    return AvatarGenerator.createSVG(player.avatar, 76, this._jerseyFor(player, jersey));
  }

  // Apply a bulletin's morale effects to its scoped player(s) and
  // persist the team. Returns the list of { player, delta } so the
  // caller can surface deltas in the debug panel. Used by both the
  // normal render and the Skip-to-Next-Match flash-through.
  _applyBulletinEffects(event) {
    const affected = [];
    if (!event) return affected;
    const record = (p) => {
      if (!p) return;
      const before = p.moraleScore;
      this._applyPersonality(p, event.eventType);
      affected.push({ player: p, delta: (p.moraleScore || 0) - (before || 0) });
    };
    if (event.scope === "player") record(event.player);
    else if (event.scope === "team")
      (this.playerTeam?.players || []).forEach(record);
    if (typeof GameStorage !== "undefined" && this.playerTeam) {
      try {
        GameStorage.savePlayerTeam(this.playerTeam.serialize());
      } catch (e) {}
    }
    return affected;
  }

  // Skip-to-Next-Match: drain the queued social events one by one,
  // flashing each headline briefly on a full-screen overlay, then
  // land on the Next Match preview. Each skipped bulletin still
  // applies its morale effect + logs into history — the user just
  // doesn't read each story in full.
  _skipToNextMatch() {
    this._ensureEventQueue();
    if (!this.eventQueue.length) return;

    // Pull all leading social events; the next match marker (if
    // any) stays in the queue so the user lands on it at the end.
    const socials = [];
    while (this.eventQueue.length && this.eventQueue[0].type === "social") {
      socials.push(this.eventQueue.shift().event);
    }

    const overlay = document.getElementById("bsOverlay");
    const iconEl = document.getElementById("bsIcon");
    const catEl = document.getElementById("bsCategory");
    const headEl = document.getElementById("bsHeadline");
    const fillEl = document.getElementById("bsProgressFill");
    const statusEl = document.getElementById("bsStatus");

    const finish = () => {
      overlay?.classList.remove("active");
      overlay?.setAttribute("aria-hidden", "true");
      // Now consume the match marker (if there is one) and land on the preview.
      const next = this.eventQueue.shift();
      if (next && next.type === "match") {
        this._navigateTo("⚽ Next Match", () => {
          this._setClubhouseView("next-match");
          this._renderNextMatchView();
        });
      }
    };

    if (!socials.length) {
      finish();
      return;
    }

    overlay?.classList.add("active");
    overlay?.setAttribute("aria-hidden", "false");
    if (statusEl)
      statusEl.textContent = `Advancing to next match · ${socials.length} bulletin${socials.length === 1 ? "" : "s"}`;

    const PER_EVENT = 550; // ms each bulletin flashes
    let idx = 0;
    const showNext = () => {
      if (idx >= socials.length) {
        setTimeout(finish, 250);
        return;
      }
      const ev = socials[idx];
      this._applyBulletinEffects(ev);
      this._appendBulletinHistory(ev);

      if (iconEl) iconEl.textContent = ev.icon || "📰";
      if (catEl) catEl.textContent = (ev.category || "").toUpperCase();
      if (headEl) headEl.textContent = ev.headline;
      if (fillEl) fillEl.style.width = `${((idx + 1) / socials.length) * 100}%`;

      idx++;
      setTimeout(showNext, PER_EVENT);
    };
    showNext();
  }

  // ── Bulletin history (persistent, last 50) ─────────────────────
  _loadBulletinHistory() {
    try {
      const raw = window.localStorage?.getItem("fsim:1:bulletins");
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }
  _saveBulletinHistory(arr) {
    try {
      window.localStorage?.setItem(
        "fsim:1:bulletins",
        JSON.stringify(arr.slice(-50)),
      );
    } catch (e) {}
  }
  _appendBulletinHistory(socialEvent) {
    const hist = this._loadBulletinHistory();
    hist.push({
      id: socialEvent.id,
      category: socialEvent.category,
      icon: socialEvent.icon,
      headline: socialEvent.headline,
      body: socialEvent.body,
      scope: socialEvent.scope,
      clubs: Array.isArray(socialEvent.clubs) ? socialEvent.clubs : [],
      playerId: socialEvent.player?.id ?? null,
      playerName: socialEvent.player?.name || null,
      playerAvatar: socialEvent.player?.avatar || null,
      playerPosition: socialEvent.player?.position || null,
      playerNationality: socialEvent.player?.nationality || null,
      playerFlag: socialEvent.player?.flag || null,
      when: Date.now(),
      gameDate:
        typeof GameStorage !== "undefined"
          ? GameStorage.loadCurrentDate?.()
          : null,
    });
    this._saveBulletinHistory(hist);
  }

  // ── Non-social bulletins (contract / medical / discipline) ──
  // Same store as social events so the Bulletin History view
  // surfaces everything in one place. Each helper builds a
  // bulletin-shaped object (icon, headline, body, category,
  // player ref) and routes through _appendBulletinHistory so
  // the UI rendering / search / nav are all identical.

  _logContractResponseBulletin(player, offer) {
    const stripHTML = (s) => (s || "").replace(/<\/?b>/g, "");
    const iconByOutcome = { accepted: "✓", counter: "…", rejected: "✗" };
    this._appendBulletinHistory({
      id: `contract:${player.id}:${offer.responseDate || ""}`,
      category: "transfer",
      icon: iconByOutcome[offer.outcome] || "📜",
      headline: `${offer.response.headline} — ${player.name}`,
      body: stripHTML(offer.response.body),
      scope: "player",
      player: { id: player.id, name: player.name },
    });
  }

  // Walks the user's roster after a match, logging bulletins for
  // any persistent injury picked up this match and for every
  // sent-off player. Idempotent — flags on the injury record and
  // the player guard against re-logging when called twice.
  _logInMatchEventsToHistory() {
    if (!this.playerTeam?.players) return;
    const today =
      typeof GameStorage !== "undefined"
        ? GameStorage.loadCurrentDate?.()
        : null;
    for (const p of this.playerTeam.players) {
      // Injury — only log when the startDate equals today
      // (i.e. picked up this match) and we haven't logged it.
      const inj = p.injury;
      if (
        inj &&
        inj.daysRemaining > 0 &&
        !inj._logged &&
        (today == null || inj.startDate === today)
      ) {
        const sev = inj.severity || "minor";
        const flavor =
          sev === "minor"
            ? `Still available, but carrying a ${inj.description?.toLowerCase() || "knock"}.`
            : `Out for ${inj.daysRemaining} day${inj.daysRemaining === 1 ? "" : "s"}.`;
        this._appendBulletinHistory({
          id: `injury:${p.id}:${inj.startDate || ""}`,
          category: "medical",
          icon: "🤕",
          headline: `${p.name} picked up a ${inj.description || "knock"}`,
          body: flavor,
          scope: "player",
          player: { id: p.id, name: p.name },
        });
        inj._logged = true;
      }
      // Red card — once per match. p.stats is the live match
      // bucket; check before _mergeMatchStatsIntoCareer wipes
      // it. Stamp a per-player guard so a second endMatch run
      // can't double-log.
      const reds = p.stats?.redCards || 0;
      if (reds > 0 && p._lastRedCardLoggedAt !== today) {
        const susLen = p.suspension?.matchesRemaining || 1;
        this._appendBulletinHistory({
          id: `red:${p.id}:${today || Date.now()}`,
          category: "discipline",
          icon: "🟥",
          headline: `${p.name} sent off`,
          body: `Red card — banned for the next ${susLen} match${susLen === 1 ? "" : "es"}.`,
          scope: "player",
          player: { id: p.id, name: p.name },
        });
        p._lastRedCardLoggedAt = today || true;
      }
    }
  }

  // Re-open a saved bulletin in read-only mode. Reconstructs a
  // SocialEvent-shaped object and re-renders the Bulletin view
  // without re-applying morale or duplicating the history entry.
  _reopenBulletin(idx) {
    const hist = this._loadBulletinHistory();
    const b = hist[idx];
    if (!b) return;
    const foundPlayer =
      b.playerId != null
        ? (this.playerTeam?.players || []).find((p) => p.id === b.playerId)
        : b.playerName
          ? (this.playerTeam?.players || []).find(
              (p) => p.name === b.playerName,
            )
          : null;
    const player =
      foundPlayer ||
      (b.playerId != null || b.playerName
        ? {
            id: b.playerId,
            name: b.playerName,
            avatar: b.playerAvatar,
            position: b.playerPosition,
            nationality: b.playerNationality,
            flag: b.playerFlag,
          }
        : null);
    const ev = {
      id: b.id,
      category: b.category,
      icon: b.icon,
      scope: b.scope,
      clubs: b.clubs || [],
      player,
      playerId: b.playerId,
      playerName: b.playerName,
      headline: b.headline,
      body: b.body,
    };
    this._navigateTo("📰 Bulletin · " + (b.icon || ""), () => {
      this._setClubhouseView("social-event");
      this._renderSocialEventView(ev, { readOnly: true, bulletinIdx: idx });
    });
  }

  // ─── Search view (right pane, three tabs) ──────────────────────
  // Three tabs:
  //   - Players: free-agent pool (GameStorage.loadFreeAgents)
  //   - Clubs:   every league club (click → visit clubhouse)
  //   - Nations: SEA_NATIONS reference list
  // Tab state lives on the instance (`_searchTab`) so re-entering
  // the view keeps the last selection.
  _renderSearchView() {
    const body = document.getElementById("chSearchBody");
    const tabs = document.querySelectorAll("#chSearchTabs .ch-squad-tab");
    if (!body || !tabs.length) return;

    const active = this._searchTab || "players";
    tabs.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.searchTab === active);
    });

    // Wire tab buttons (idempotent — re-attached each render).
    tabs.forEach((btn) => {
      const fresh = btn.cloneNode(true);
      btn.parentNode.replaceChild(fresh, btn);
      fresh.addEventListener("click", () => {
        this._searchTab = fresh.dataset.searchTab;
        this._renderSearchView();
      });
    });

    if (active === "players") this._renderSearchPlayers(body);
    else if (active === "clubs") this._renderSearchClubs(body);
    else this._renderSearchNations(body);
  }

  // Transfer-list helpers used by Search → Players and the match-day
  // CPU market. Listed players stay on their current club until a
  // bid completes, so every row carries both player and seller club.
  _collectTransferListedPlayers() {
    if (typeof GameStorage === "undefined") return [];
    const league = GameStorage.loadLeague() || [];
    const pending = new Set(
      (GameStorage.loadPendingOffers?.() || [])
        .filter((o) => o?.bidType === "inter-club")
        .map((o) => `${o.sellingClubName || ""}:${o.playerId}`),
    );
    const out = [];
    const pushClub = (club, scope) => {
      if (!club || club.isUserClub || !Array.isArray(club.players)) return;
      for (const player of club.players) {
        if (!player || player.isGhost) continue;
        if (player.transferListed?.status !== "listed") continue;
        const key = `${club.clubName || ""}:${player.id}`;
        if (pending.has(key)) continue;
        out.push({ player, club, scope });
      }
    };
    league.forEach((club) => pushClub(club, "league"));
    (GameStorage.loadWorldClubs?.() || []).forEach((club) =>
      pushClub(club, "world"),
    );
    return out;
  }

  _seedTransferListedMarket(limit = 12) {
    if (typeof GameStorage === "undefined") return [];
    const league = GameStorage.loadLeague() || [];
    const world = GameStorage.loadWorldClubs?.() || [];
    const candidates = [];
    const pushClub = (club, scope) => {
      if (!club || club.isUserClub || !Array.isArray(club.players)) return;
      const existing = club.players.filter(
        (p) => p?.transferListed?.status === "listed",
      ).length;
      if (existing >= 2 || club.players.length <= 16) return;
      club.players
        .filter((p) => p && !p.isGhost && !p.transferListed)
        .forEach((player) => {
          const age = player.age || 24;
          const ovr = Math.round(player.overall || this.calculateOverall(player) || 60);
          const wage = player.contract?.wage || 0;
          const score =
            (age >= 29 ? 22 : age >= 26 ? 10 : 0) +
            (wage > 25000 ? 14 : wage > 10000 ? 8 : 0) +
            Math.max(0, 70 - ovr) +
            Math.random() * 18;
          candidates.push({ club, scope, player, score });
        });
    };
    league.forEach((club) => pushClub(club, "league"));
    world.slice(0, 80).forEach((club) => pushClub(club, "world"));
    candidates.sort((a, b) => b.score - a.score);
    let changedLeague = false;
    let changedWorld = false;
    for (const rec of candidates.slice(0, limit)) {
      const value = this._estimatePlayerValue(rec.player);
      const askMult = 0.85 + Math.random() * 0.35;
      rec.player.transferListed = {
        status: "listed",
        askingPrice: Math.max(
          100_000,
          Math.round((value * askMult) / 25_000) * 25_000,
        ),
        listedDate:
          GameStorage.loadCurrentDate?.() ||
          new Date().toISOString().slice(0, 10),
        reason: "squad-trim",
      };
      if (rec.scope === "world") changedWorld = true;
      else changedLeague = true;
    }
    if (changedLeague) GameStorage.saveLeague(league);
    if (changedWorld && GameStorage.saveWorldClubs) GameStorage.saveWorldClubs(world);
    return this._collectTransferListedPlayers();
  }

  _ensureTransferListedMarket() {
    const listed = this._collectTransferListedPlayers();
    return listed.length ? listed : this._seedTransferListedMarket(12);
  }

  _processCpuTransferListings(league) {
    if (typeof GameStorage === "undefined") return;
    const world = GameStorage.loadWorldClubs?.() || [];
    const countListed = (clubs) =>
      (clubs || []).reduce(
        (sum, club) =>
          sum +
          (club?.players || []).filter(
            (p) => p?.transferListed?.status === "listed",
          ).length,
        0,
      );
    const existing = countListed(league) + countListed(world);
    if (existing >= 18) return;
    const addCount = Math.max(2, Math.min(6, 18 - existing));
    const candidates = [];
    const pushClub = (club, scope) => {
      if (!club || club.isUserClub || !Array.isArray(club.players)) return;
      const listed = club.players.filter(
        (p) => p?.transferListed?.status === "listed",
      ).length;
      if (listed >= 2 || club.players.length <= 16) return;
      club.players
        .filter((p) => p && !p.isGhost && !p.transferListed)
        .forEach((player) => {
          const age = player.age || 24;
          const ovr = Math.round(player.overall || this.calculateOverall(player) || 60);
          const wage = player.contract?.wage || 0;
          candidates.push({
            club,
            scope,
            player,
            score:
              (age >= 29 ? 22 : age >= 26 ? 10 : 0) +
              (wage > 25000 ? 14 : wage > 10000 ? 8 : 0) +
              Math.max(0, 70 - ovr) +
              Math.random() * 18,
          });
        });
    };
    (league || []).forEach((club) => pushClub(club, "league"));
    world.slice(0, 80).forEach((club) => pushClub(club, "world"));
    candidates.sort((a, b) => b.score - a.score);
    let changedWorld = false;
    for (const rec of candidates.slice(0, addCount)) {
      const value = this._estimatePlayerValue(rec.player);
      const askMult = 0.85 + Math.random() * 0.35;
      rec.player.transferListed = {
        status: "listed",
        askingPrice: Math.max(
          100_000,
          Math.round((value * askMult) / 25_000) * 25_000,
        ),
        listedDate:
          GameStorage.loadCurrentDate?.() ||
          new Date().toISOString().slice(0, 10),
        reason: "squad-trim",
      };
      if (rec.scope === "world") changedWorld = true;
    }
    if (changedWorld && GameStorage.saveWorldClubs) GameStorage.saveWorldClubs(world);
  }

  // Search → Players — full CM-style attribute grid, matching the
  // Squad view's Attributes tab. Supports all/free/listed market
  // modes while carrying seller context for transfer-listed rows.
  _renderSearchPlayers(body) {
    const mode = this._searchPlayersMode || "all";
    let listedRecords = [];
    let freePool =
      mode === "listed"
        ? []
        : typeof GameStorage !== "undefined"
          ? GameStorage.loadFreeAgents()
          : [];
    if (mode === "listed" || mode === "all") {
      listedRecords = this._ensureTransferListedMarket();
    }
    if (
      mode !== "listed" &&
      (!freePool || !freePool.length) &&
      typeof Team !== "undefined" &&
      Team.createFreeAgentsPool
    ) {
      const mgr =
        typeof GameStorage !== "undefined" ? GameStorage.loadManager() : null;
      const nation = mgr?.nation ? getNationByCode(mgr.nation) : null;
      freePool = Team.createFreeAgentsPool(nation, 60);
      if (typeof GameStorage !== "undefined") GameStorage.saveFreeAgents(freePool);
    }
    const listedPool = listedRecords.map((rec) => ({
      ...rec.player,
      _marketType: "listed",
      _sellingClubName: rec.club?.clubName || "",
      _sellingClubScope: rec.scope || "league",
      _askingPrice:
        rec.player.transferListed?.askingPrice ||
        this._estimatePlayerValue(rec.player),
    }));
    const freeDisplayPool = (freePool || []).map((p) => ({
      ...p,
      _marketType: "free",
    }));
    const pool =
      mode === "listed"
        ? listedPool
        : mode === "all"
          ? freeDisplayPool.concat(listedPool)
          : freeDisplayPool;
    if (!pool || !pool.length) {
      body.innerHTML = `
        <div class="ch-search-player-filter ch-squad-tabs">
          <button class="ch-squad-tab ${mode === "all" ? "active" : ""}" data-player-filter="all">All</button>
          <button class="ch-squad-tab ${mode === "free" ? "active" : ""}" data-player-filter="free">Free Agents</button>
          <button class="ch-squad-tab ${mode === "listed" ? "active" : ""}" data-player-filter="listed">Transfer Listed</button>
        </div>
        <div class="tm-hist-empty">${mode === "listed" ? "No transfer-listed players available." : mode === "all" ? "No market players available." : "No free agents available."}</div>`;
      body.querySelectorAll("[data-player-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this._searchPlayersMode = btn.dataset.playerFilter || "free";
          this._renderSearchPlayers(body);
        });
      });
      return;
    }
    // Match the Squad-view Attributes column set so cells align
    // perfectly with the existing .ch-squad-list grid template.
    const COLS = [
      ["num", "#", "id"],
      ["name", "Name", "id"],
      ["pos", "Pos", "id"],
      ["age", "Age", "id"],
      ["ovr", "OVR", "sum"],
      ["pace", "Pac", "phy"],
      ["stamina", "Stm", "phy"],
      ["strength", "Str", "phy"],
      ["finishing", "Fin", "tec"],
      ["passing", "Pas", "tec"],
      ["dribbling", "Drb", "tec"],
      ["crossing", "Crs", "tec"],
      ["heading", "Hed", "tec"],
      ["tackling", "Tck", "def"],
      ["marking", "Mrk", "def"],
      ["positioning", "Pos", "def"],
      ["vision", "Vis", "men"],
      ["creativity", "Cre", "men"],
      ["offTheBall", "OtB", "men"],
      ["composure", "Cmp", "men"],
      ["determination", "Det", "men"],
      ["anticipation", "Ant", "men"],
      ["reflexes", "Ref", "gk"],
      ["handling", "Hnd", "gk"],
      ["condition", "Cnd", "fit"],
      ["naturalFitness", "NF", "fit"],
      ["form", "Form", "form"],
    ];

    const attTone = (v) => {
      if (v == null) return "att-na";
      if (v >= 85) return "att-elite";
      if (v >= 75) return "att-good";
      if (v >= 65) return "att-ok";
      if (v >= 55) return "att-low";
      return "att-poor";
    };
    const ratingTone = (v) => {
      if (v == null) return "att-na";
      if (v >= 7.5) return "att-elite";
      if (v >= 7.0) return "att-good";
      if (v >= 6.5) return "att-ok";
      if (v >= 6.0) return "att-low";
      return "att-poor";
    };

    const cellHtml = (p, [key, _lbl, group]) => {
      if (group === "id") {
        if (key === "num")
          return `<span class="csc-num">${p._marketType === "listed" ? "TL" : (p.number ?? "-")}</span>`;
        if (key === "name") {
          const flag = p.flag ? `<span class="csc-flag">${p.flag}</span>` : "";
          const status = this._playerStatusIcons(p);
          const club = p._marketType === "listed" && p._sellingClubName
            ? `<span class="csc-sub">${p._sellingClubName} · Asking £${this._fmtMoney(p._askingPrice || 0)}</span>`
            : "";
          return `<span class="csc-name player-link" data-player-id="${p.id}" data-market-type="${p._marketType || "free"}" data-club-name="${p._sellingClubName || ""}" data-club-scope="${p._sellingClubScope || ""}">${flag}${p.name}${status}${club}</span>`;
        }
        if (key === "pos")
          return `<span class="csc-pos">${this._positionDisplay(p)}</span>`;
        if (key === "age")
          return `<span class="csc-age">${p.age ?? "-"}</span>`;
      }
      if (key === "ovr") {
        const ovr = Math.round(p.overall || this.calculateOverall(p) || 60);
        return `<span class="csc-att csc-ovr ${attTone(ovr)}">${ovr}</span>`;
      }
      if (group === "form") {
        if (p._marketType === "listed") {
          return `<span class="csc-att csc-form att-good" title="Asking price">£${this._fmtMoney(p._askingPrice || 0)}</span>`;
        }
        // Free agents have no match history; show "-" until
        // (one day) we track scout reports / trial matches.
        const list = Array.isArray(p.formRatings)
          ? p.formRatings.slice(-5)
          : [];
        if (!list.length) {
          return `<span class="csc-att csc-form att-na" title="No match data">-</span>`;
        }
        const display = list.map((r) => Math.round(r)).join("-");
        const latest = list[list.length - 1];
        const avg = this._averageForm(p);
        const tip = `Last ${list.length} ratings — avg ${avg?.toFixed(1) ?? "–"}`;
        return `<span class="csc-att csc-form ${ratingTone(latest)}" title="${tip}">${display}</span>`;
      }
      const v = typeof p[key] === "number" ? Math.round(p[key]) : null;
      const dim = group === "gk" && p.position !== "GK" ? " csc-dim" : "";
      const display = v == null ? "-" : v;
      return `<span class="csc-att ${attTone(v)}${dim}">${display}</span>`;
    };

    // Sort state — persists across re-renders. Default: OVR desc.
    if (!this._searchPlayersSort)
      this._searchPlayersSort = { key: "ovr", dir: "desc" };
    const sortKey = this._searchPlayersSort.key;
    const sortDir = this._searchPlayersSort.dir;
    // Map sort key → comparable value. Strings get string compare;
    // numbers (and form's latest rating) numeric compare.
    const sortVal = (p) => {
      if (sortKey === "name") return (p.name || "").toLowerCase();
      if (sortKey === "pos") return this._positionDisplay(p) || "";
      if (sortKey === "num") return p.number ?? Infinity; // unsigned → bottom
      if (sortKey === "age") return p.age ?? -Infinity;
      if (sortKey === "ovr")
        return Math.round(p.overall || this.calculateOverall(p) || 60);
      if (sortKey === "form") {
        if (p._marketType === "listed") return p._askingPrice || -Infinity;
        const list = Array.isArray(p.formRatings) ? p.formRatings : [];
        return list.length ? list[list.length - 1] : -Infinity;
      }
      const v = p[sortKey];
      return typeof v === "number" ? v : -Infinity;
    };
    const sorted = pool.slice().sort((a, b) => {
      const va = sortVal(a),
        vb = sortVal(b);
      if (va === vb) return 0;
      const cmp =
        typeof va === "string" ? va.localeCompare(vb) : va < vb ? -1 : 1;
      return sortDir === "asc" ? cmp : -cmp;
    });

    const headerHtml =
      `<div class="ch-squad-head">` +
      COLS.map(([key, lbl, group]) => {
        const sortCls = key === sortKey ? `sort-${sortDir}` : "";
        return `<span class="csh-${key} csh-grp-${group} csh-sortable ${sortCls}" data-sort-key="${key}">${lbl}</span>`;
      }).join("") +
      `</div>`;

    const rowHtml = (p) => {
      const stat = this._playerRowStatusClass(p);
      return (
        `<div class="ch-squad-row${stat ? " " + stat : ""}" data-player-id="${p.id}">` +
        COLS.map((col) => cellHtml(p, col)).join("") +
        `</div>`
      );
    };

    body.innerHTML = `
      <div class="ch-search-player-filter ch-squad-tabs">
        <button class="ch-squad-tab ${mode === "all" ? "active" : ""}" data-player-filter="all">All</button>
        <button class="ch-squad-tab ${mode === "free" ? "active" : ""}" data-player-filter="free">Free Agents</button>
        <button class="ch-squad-tab ${mode === "listed" ? "active" : ""}" data-player-filter="listed">Transfer Listed</button>
      </div>
      <div class="ch-squad-list">${headerHtml}${sorted.map(rowHtml).join("")}</div>`;

    body.querySelectorAll("[data-player-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this._searchPlayersMode = btn.dataset.playerFilter || "free";
        this._renderSearchPlayers(body);
      });
    });

    // Wire column-header click → toggle sort. First click on a new
    // column starts ascending; clicking the active column flips.
    body.querySelectorAll(".csh-sortable").forEach((el) => {
      el.addEventListener("click", () => {
        const k = el.dataset.sortKey;
        if (this._searchPlayersSort.key === k) {
          this._searchPlayersSort.dir =
            this._searchPlayersSort.dir === "asc" ? "desc" : "asc";
        } else {
          this._searchPlayersSort = { key: k, dir: "asc" };
        }
        this._renderSearchPlayers(body);
      });
    });

    // Wire player-name click → open Player Details. Free agents
    // get the Offer Contract footer; their lookup is the search
    // pool so the right object reference (with contract state)
    // is opened.
    this._wirePlayerLinks(
      body,
      (id, dataset) => {
        const idStr = String(id);
        if (dataset.marketType === "listed") {
          const rec = listedRecords.find(
            (x) =>
              String(x.player.id) === idStr &&
              (x.club?.clubName || "") === (dataset.clubName || ""),
          );
          return rec?.player || null;
        }
        return (freePool || []).find((x) => String(x.id) === idStr) || null;
      },
      {
        canOfferContract: mode === "free",
        resolveOptions: (_id, dataset) => {
          if (dataset.marketType !== "listed") {
            return { canOfferContract: true };
          }
          const rec = listedRecords.find(
            (x) =>
              String(x.player.id) === String(_id) &&
              (x.club?.clubName || "") === (dataset.clubName || ""),
          );
          return rec
            ? { sellingClub: rec.club, sellingClubScope: rec.scope || "league" }
            : {};
        },
      },
    );
  }

  // ─── Free-agent detail view ───────────────────────────────────
  // Navigates to the dedicated player-detail clubhouse view,
  // renders the player's full profile (reusing the squad detail
  // HTML builder), and wires the Offer Contract footer button.
  _showFreeAgentDetail(player) {
    if (!player) return;
    this._navigateTo(`👤 ${player.name}`, () => {
      this._setClubhouseView("player-detail");
      this._renderPlayerDetailView(player, { canOfferContract: true });
    });
  }

  _renderPlayerDetailView(player, opts = {}) {
    const body = document.getElementById("chPlayerDetailBody");
    const titleEl = document.getElementById("chPlayerDetailTitle");
    const footer = document.getElementById("chPlayerDetailFooter");
    if (!body) return;
    if (titleEl) titleEl.textContent = player.name;
    body.innerHTML = this._buildPlayerDetailHTML(player);
    this._wirePerformancePagination(player);

    // Show / hide Offer Contract button + wire it.
    if (footer) {
      footer.style.display = opts.canOfferContract ? "" : "none";
    }
    const btn = document.getElementById("chOfferContractBtn");
    if (btn && opts.canOfferContract) {
      const fresh = btn.cloneNode(true);
      btn.parentNode.replaceChild(fresh, btn);
      fresh.addEventListener("click", () =>
        this._openContractOfferView(player),
      );
    }
    if (!opts.canOfferContract && !opts.sellingClub) {
      this._appendOwnSeniorPlayerActions(body, player, {
        onTransferList: () => {
          this._renderPlayerDetailView(player, opts);
        },
        onRelease: () => {
          this._navBack();
        },
      });
    }
    if (opts.sellingClub) {
      this._appendTransferBidAction(body, player, opts.sellingClub, {
        sellingClubScope: opts.sellingClubScope || "league",
      });
    }
    const back = document.getElementById("chPlayerDetailBackBtn");
    if (back) {
      const fresh = back.cloneNode(true);
      back.parentNode.replaceChild(fresh, back);
      fresh.addEventListener("click", () => this._navBack());
    }
    // Nation name + "Plays for <club>" are both links.
    this._wireNationLinks(body);
    this._wireClubLinks(body);
  }

  _appendTransferBidAction(body, player, sellingClub, opts = {}) {
    if (!body || !player || !sellingClub) return;
    const asking = player.transferListed?.askingPrice || this._estimatePlayerValue(player);
    const actionBar = document.createElement("div");
    actionBar.className = "ch-contract-actions";
    actionBar.innerHTML = `
      <button type="button" class="ch-cta-btn ch-cta-secondary" id="chTransferBidBtn">
        Make Bid · £${this._fmtMoney(asking)}
      </button>`;
    body.appendChild(actionBar);
    actionBar.querySelector("#chTransferBidBtn")?.addEventListener("click", () => {
      this._openTransferBidView(player, sellingClub, opts.sellingClubScope || "league");
    });
  }

  // Tiny inline status badges shown at the end of a player's name
  // in any grid: injury cross, red-card / suspension chip, yellow
  // warning (≥4 yellows accumulated). Returns "" when fit + clean.
  _playerStatusIcons(p) {
    if (!p) return "";
    const parts = [];
    if (p.injury && p.injury.daysRemaining > 0) {
      const inj = p.injury;
      const isMinor = inj.severity === "minor";
      const tip =
        (inj.description || "Injury") +
        ` · ${inj.daysRemaining}d` +
        (isMinor ? " (still available)" : " remaining");
      parts.push(
        `<span class="csc-stat stat-injury${isMinor ? " stat-injury-minor" : ""}" title="${tip}">🤕 ${inj.daysRemaining}d</span>`,
      );
    }
    if (p.suspension && p.suspension.matchesRemaining > 0) {
      const m = p.suspension.matchesRemaining;
      parts.push(
        `<span class="csc-stat stat-suspended" title="Suspended · ${m} match${m === 1 ? "" : "es"}">🟥 ${m}m</span>`,
      );
    }
    if (p.transferListed?.status === "listed") {
      const asking = p.transferListed.askingPrice || this._estimatePlayerValue(p);
      parts.push(
        `<span class="csc-stat stat-warn" title="Transfer listed · £${this._fmtMoney(asking)}">TL</span>`,
      );
    }
    const yellows = p.career?.yellowCards || 0;
    if (yellows >= 4 && !(p.suspension && p.suspension.matchesRemaining > 0)) {
      parts.push(
        `<span class="csc-stat stat-warn" title="${yellows} yellow cards — close to a ban">🟨 ${yellows}</span>`,
      );
    }
    return parts.length ? " " + parts.join("") : "";
  }

  // Row-level status class for the Squad list. Severe (knock-out)
  // injury OR a current suspension dims the whole row and adds a
  // red left border so the status reads at a glance — distinct
  // from the inline icon which can be missed in a 20+ row table.
  _playerRowStatusClass(p) {
    if (!p) return "";
    if (p.suspension && p.suspension.matchesRemaining > 0)
      return "is-suspended";
    if (p.injury && p.injury.daysRemaining > 0 && p.injury.severity !== "minor")
      return "is-injured";
    if (p.injury && p.injury.daysRemaining > 0) return "is-injured-minor";
    return "";
  }

  // Players who genuinely can't take part in a match.
  // - Suspended (any matchesRemaining)
  // - Injured AND severity is moderate / severe / critical
  //   (minor injuries are "carrying a knock — still available")
  _isPlayerUnavailable(p) {
    if (!p) return false;
    if (p.suspension && (p.suspension.matchesRemaining || 0) > 0) return true;
    if (
      p.injury &&
      (p.injury.daysRemaining || 0) > 0 &&
      p.injury.severity !== "minor"
    )
      return true;
    return false;
  }

  // Scan the user's current Starting XI for any unavailable
  // player. Returns an array of `{ player, reason }` (empty if
  // the XI is clean). Used by the match-eligibility validator.
  _unavailableInStartingXI() {
    const xi = this.playerTeam?.onField || [];
    const out = [];
    for (const p of xi) {
      if (!this._isPlayerUnavailable(p)) continue;
      let reason = "";
      if (p.suspension?.matchesRemaining > 0) {
        const m = p.suspension.matchesRemaining;
        reason = `suspended (${m} match${m === 1 ? "" : "es"})`;
      } else if (p.injury?.daysRemaining > 0) {
        reason = `injured (${p.injury.daysRemaining}d)`;
      }
      out.push({ player: p, reason });
    }
    return out;
  }

  // ─── Match-eligibility validator ────────────────────────────────
  // Runs a list of rule checks against the user's team and returns
  // every failure as `{ rule, message }`. Empty array means the
  // squad is good to go. New rules go in this one place — both
  // the Play Match preview button and the Match Management
  // Kick Off button consult the same validator.
  _validateMatchEligibility() {
    const errors = [];
    const team = this.playerTeam;
    if (!team) return [{ rule: "no-team", message: "No squad loaded." }];

    const xi = team.onField || [];

    // 1. Exactly 11 in the Starting XI.
    if (xi.length !== 11) {
      errors.push({
        rule: "xi-count",
        message: `Starting 11 has ${xi.length} player${xi.length === 1 ? "" : "s"} — must be exactly 11.`,
      });
    }

    // 2. Exactly one goalkeeper.
    const gkCount = xi.filter((p) => p.position === "GK").length;
    if (gkCount !== 1) {
      errors.push({
        rule: "gk-count",
        message:
          gkCount === 0
            ? "No goalkeeper in the Starting 11."
            : `${gkCount} goalkeepers in the Starting 11 — must be exactly 1.`,
      });
    }

    // 3. No duplicate players in the XI.
    const seenIds = new Set();
    for (const p of xi) {
      if (seenIds.has(p.id)) {
        errors.push({
          rule: "duplicate",
          message: `<b>${p.name}</b> appears more than once in the Starting 11.`,
        });
        break;
      }
      seenIds.add(p.id);
    }

    // 4. No unavailable (suspended / non-minor-injured) players.
    const unavailable = this._unavailableInStartingXI();
    if (unavailable.length) {
      const list = unavailable
        .map((u) => `<b>${u.player.name}</b> — ${u.reason}`)
        .join(", ");
      errors.push({
        rule: "unavailable",
        message: `Unavailable player${unavailable.length === 1 ? "" : "s"} in XI: ${list}.`,
      });
    }

    // 5. Bench size — at least 1 sub on the bench so the user
    //    has options for injuries / tactical changes. Real
    //    football allows tiny benches but for our purposes
    //    flag an empty bench.
    if (Array.isArray(team.bench) && team.bench.length === 0) {
      errors.push({
        rule: "bench-empty",
        message: "The bench is empty — name at least one substitute.",
      });
    }

    return errors;
  }

  // Returns the inner HTML for a player detail card — extracted
  // from _renderSquadDetail so both the squad overlay and the
  // dedicated player-detail view can render the same content.
  _buildPlayerDetailHTML(player) {
    const ovr = Math.round(player.overall || 60);
    const ovrCls =
      ovr >= 90
        ? "ovr-90"
        : ovr >= 80
          ? "ovr-80"
          : ovr >= 70
            ? "ovr-70"
            : ovr >= 60
              ? "ovr-60"
              : ovr >= 50
                ? "ovr-50"
                : "ovr-40";
    const jersey = this.playerTeam?.jerseyColor || "#888";
    const av =
      typeof AvatarGenerator !== "undefined" && player.avatar
        ? AvatarGenerator.createSVG(player.avatar, 84, jersey)
        : "";
    const ATTR_GROUPS = [
      { label: "Physical", keys: ["pace", "stamina", "strength"] },
      {
        label: "Mental",
        keys: [
          "composure",
          "determination",
          "anticipation",
          "vision",
          "creativity",
          "offTheBall",
          "positioning",
        ],
      },
      {
        label: "Technical",
        keys: [
          "finishing",
          "passing",
          "dribbling",
          "crossing",
          "heading",
          "tackling",
          "marking",
        ],
      },
      { label: "Goalkeeping", keys: ["reflexes", "handling"] },
    ];
    const attrLabel = (k) =>
      k.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase());
    const attrColor = (v) =>
      v >= 85
        ? "#16A34A"
        : v >= 70
          ? "#86EFAC"
          : v >= 55
            ? "#A0A0A0"
            : v >= 40
              ? "#FACC15"
              : "#EF4444";
    const attrRow = (k) => {
      const v = Math.round(player[k] || 0);
      return `<div class="ch-attr-row">
                        <span>${attrLabel(k)}</span>
                        <span class="ch-attr-bar"><div style="width:${v}%;background:${attrColor(v)};"></div></span>
                        <span class="ch-attr-val">${v}</span>
                    </div>`;
    };
    const groupSection = (g) => `
                    <div class="ch-detail-section">
                        <div class="ch-detail-section-head">${g.label}</div>
                        <div class="ch-attr-grid">${g.keys.map(attrRow).join("")}</div>
                    </div>`;
    // ─── Compact meta strip — positions · form · status ─────
    // One condensed row replacing the old "Positions" + "Form" +
    // "Status" sections. Wraps on narrow viewports.
    const secondaries = (player.secondaryPositions || []).filter(Boolean);
    const posChips =
      `
                    <span class="cdc-pill cdc-pos cdc-natural">${player.naturalPosition || player.position || "?"}</span>` +
      secondaries
        .map((s) => `<span class="cdc-pill cdc-pos">${s}</span>`)
        .join("");

    const formChip =
      player.morale &&
      this._moraleArrowSVG &&
      this._moraleColor &&
      this._moraleLabel
        ? `<span class="cdc-pill cdc-form" style="color:${this._moraleColor(player.morale)};">
                            ${this._moraleArrowSVG(player.morale, 12)}
                            <span>${this._moraleLabel(player.morale)}</span>
                       </span>`
        : "";

    const statusChips = [];
    if (player.injury && player.injury.daysRemaining > 0) {
      const d = player.injury.daysRemaining;
      const desc = player.injury.description || "Injury";
      const isMinorInjury = player.injury.severity === "minor";
      const cls = isMinorInjury ? "cdc-pill cdc-warn" : "cdc-pill cdc-injured";
      const label = isMinorInjury
        ? `🤕 ${desc} · ${d}d (still available)`
        : `🤕 ${desc} · ${d}d`;
      statusChips.push(
        `<span class="${cls}" title="${desc} — ${isMinorInjury ? "still available" : "out for " + d + " days"}">${label}</span>`,
      );
    }
    if (player.suspension && player.suspension.matchesRemaining > 0) {
      const m = player.suspension.matchesRemaining;
      statusChips.push(
        `<span class="cdc-pill cdc-suspended" title="${player.suspension.reason || "sent off"}">🟥 ${m}m</span>`,
      );
    }
    if (!statusChips.length) {
      statusChips.push(
        `<span class="cdc-pill cdc-available">✓ Available</span>`,
      );
    }
    const yC = player.career?.yellowCards || 0;
    const rC = player.career?.redCards || 0;
    statusChips.push(
      `<span class="cdc-pill cdc-cards" title="Career cards">🟨 ${yC} · 🟥 ${rC}</span>`,
    );

    const metaHtml = `<div class="ch-detail-meta">
                    <span class="cdc-label">POS</span>${posChips}
                    ${formChip ? `<span class="cdc-sep"></span><span class="cdc-label">FORM</span>${formChip}` : ""}
                    <span class="cdc-sep"></span><span class="cdc-label">STATUS</span>${statusChips.join("")}
                </div>`;

    const career = `${player.appearances || 0} apps · ${player.goals || 0} g · ${player.assists || 0} a`;

    // ─── Contract block — sits after attributes, beneath a divider
    let contractHtml = "";
    if (player.contract && typeof player.contract.wage === "number") {
      const c = player.contract;
      const fmt = (n) => "£" + Math.round(n).toLocaleString();
      const expiryStr = (() => {
        if (!c.signedDate || !c.lengthYears) return "—";
        try {
          const d = new Date(c.signedDate);
          d.setFullYear(d.getFullYear() + c.lengthYears);
          return this._formatDate(d.toISOString().slice(0, 10));
        } catch (e) {
          return "—";
        }
      })();
      contractHtml = `
                        <div class="ch-detail-divider"></div>
                        <div class="ch-detail-section">
                            <div class="ch-detail-section-head">Contract</div>
                            <div class="ch-contract-grid">
                                <div class="ch-contract-line"><span>Weekly wage</span><b>${fmt(c.wage)}</b></div>
                                <div class="ch-contract-line"><span>Length</span><b>${c.lengthYears || "—"} yr${c.lengthYears === 1 ? "" : "s"}</b></div>
                                <div class="ch-contract-line"><span>Expires</span><b>${expiryStr}</b></div>
                                ${c.signOnFee ? `<div class="ch-contract-line"><span>Sign-on fee</span><b>${fmt(c.signOnFee)}</b></div>` : ""}
                                ${c.yearlyRise ? `<div class="ch-contract-line"><span>Yearly rise</span><b>${c.yearlyRise}%</b></div>` : ""}
                            </div>
                        </div>`;
    }

    const oop =
      this._isOutOfPosition && this._isOutOfPosition(player)
        ? ` · <span style="color:#FF9500;">⚠ playing ${player.position}</span>`
        : "";

    // Current club affiliation — clickable when the player is on
    // any known roster (user squad / league / world clubs).
    // Free agents render a neutral chip; unresolved players just
    // skip the line entirely so the layout doesn't break.
    const clubInfo = this._resolvePlayerClub(player);
    let clubLine = "";
    if (clubInfo?.kind === "free") {
      clubLine = `<div class="ch-detail-bio" style="margin-top:6px;">Plays for <span style="color:#888;">Free agent</span></div>`;
    } else if (clubInfo?.name) {
      clubLine = `<div class="ch-detail-bio" style="margin-top:6px;">Plays for <span class="club-link" data-club-name="${clubInfo.name}">${clubInfo.name}</span></div>`;
    }

    return `
                    <div class="ch-detail-head">
                        <div class="ch-detail-avatar">${av}</div>
                        <div class="ch-detail-titles">
                            <div class="ch-detail-name">${player.flag ? player.flag + " " : ""}${player.name}${this._playerStatusIcons(player)}</div>
                            <div class="ch-detail-pos">${player.nationality ? `<span class="nation-link" data-nation-name="${player.nationality}">${player.nationality}</span> · ` : ""}${this._positionDisplay(player)}
                                <span class="ch-ovr ${ovrCls}">${ovr}</span>
                            </div>
                            <div class="ch-detail-bio">Age ${player.age ?? "?"} · ${player.height ?? "?"} cm · ${this._footDisplay(player.foot)}${oop}</div>
                            ${clubLine}
                            <div class="ch-detail-bio" style="margin-top:6px;">${player.number != null ? "#" + player.number + " · " : ""}${career}</div>
                        </div>
                    </div>
                    ${metaHtml}
                    ${ATTR_GROUPS.map(groupSection).join("")}
                    ${this._buildPerformanceSectionHTML(player)}
                    ${contractHtml}
                `;
  }

  // Walk GameStorage.loadHistory() for matches this player featured
  // in. Returns rows newest-first with opponent / score / line stats.
  // Only the user's matches are stored (history doesn't snapshot
  // CPU-vs-CPU lineups), so this is empty for non-user-club players.
  _getPlayerMatchHistory(player) {
    if (!player || typeof GameStorage === "undefined") return [];
    const history = GameStorage.loadHistory() || [];
    const out = [];
    for (const h of history) {
      const inP = h.playerLineup?.lineup?.find((l) => l.name === player.name);
      const inC = h.cpuLineup?.lineup?.find((l) => l.name === player.name);
      const lineup = inP || inC;
      if (!lineup) continue;
      const opponent = inP ? h.cpuTeam : h.playerTeam;
      const myScore = inP ? h.playerScore : h.cpuScore;
      const oppScore = inP ? h.cpuScore : h.playerScore;
      out.push({
        date: h.date,
        opponent: opponent || "—",
        myScore,
        oppScore,
        position: lineup.position,
        minutes: lineup.minutes,
        goals: lineup.goals,
        assists: lineup.assists,
        yellow: lineup.yellowCards,
        red: lineup.redCards,
        rating: lineup.rating,
      });
    }
    return out.reverse();
  }

  // Build the Performance section HTML — paginated 5 rows per page.
  // Resets to page 0 when switching to a different player.
  _buildPerformanceSectionHTML(player) {
    const rows = this._getPlayerMatchHistory(player);
    if (this._perfPagePlayerId !== player.id) {
      this._perfPage = 0;
      this._perfPagePlayerId = player.id;
    }
    if (!rows.length) {
      return `
                        <div class="ch-detail-section ch-detail-performance">
                            <div class="ch-detail-section-head">Performance</div>
                            <div class="ch-perf-empty">No matches recorded yet — play a few games to populate this.</div>
                        </div>`;
    }
    const PAGE_SIZE = 5;
    const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const safePage = Math.min(Math.max(0, this._perfPage || 0), totalPages - 1);
    this._perfPage = safePage;
    const slice = rows.slice(
      safePage * PAGE_SIZE,
      safePage * PAGE_SIZE + PAGE_SIZE,
    );

    const fmtDate = (d) => {
      try {
        return this._formatDate(typeof d === "string" ? d.slice(0, 10) : d);
      } catch (e) {
        return "";
      }
    };
    const ratingTone = (v) =>
      v >= 7.5
        ? "#86EFAC"
        : v >= 7.0
          ? "#FFD700"
          : v >= 6.0
            ? "#ddd"
            : v >= 5.0
              ? "#FACC15"
              : "#EF4444";

    const rowHtml = (r) => {
      const score = `${r.myScore}-${r.oppScore}`;
      const result =
        r.myScore > r.oppScore
          ? "win"
          : r.myScore < r.oppScore
            ? "loss"
            : "draw";
      return `<div class="ch-perf-row">
                        <span class="cp-date">${fmtDate(r.date)}</span>
                        <span class="cp-opp">${r.opponent}</span>
                        <span class="cp-score result-${result}">${score}</span>
                        <span class="cp-pos">${r.position || "—"}</span>
                        <span class="cp-min">${r.minutes || 0}'</span>
                        <span class="cp-g">${r.goals || 0}</span>
                        <span class="cp-a">${r.assists || 0}</span>
                        <span class="cp-y">${r.yellow || 0}</span>
                        <span class="cp-r">${r.red || 0}</span>
                        <span class="cp-rtg" style="color:${ratingTone(r.rating || 0)};">${(r.rating || 0).toFixed(1)}</span>
                    </div>`;
    };

    return `
                    <div class="ch-detail-section ch-detail-performance">
                        <div class="ch-detail-section-head">Performance</div>
                        <div class="ch-perf-table">
                            <div class="ch-perf-row header">
                                <span class="cp-date">Date</span>
                                <span class="cp-opp">Opponent</span>
                                <span class="cp-score">Score</span>
                                <span class="cp-pos">Pos</span>
                                <span class="cp-min">Min</span>
                                <span class="cp-g">G</span>
                                <span class="cp-a">A</span>
                                <span class="cp-y">Y</span>
                                <span class="cp-r">R</span>
                                <span class="cp-rtg">Rtg</span>
                            </div>
                            ${slice.map(rowHtml).join("")}
                        </div>
                        <div class="ch-perf-paginate">
                            <button class="ch-perf-prev" type="button" ${safePage === 0 ? "disabled" : ""}>‹</button>
                            <span class="ch-perf-page">Page ${safePage + 1} / ${totalPages} · ${rows.length} match${rows.length === 1 ? "" : "es"}</span>
                            <button class="ch-perf-next" type="button" ${safePage >= totalPages - 1 ? "disabled" : ""}>›</button>
                        </div>
                    </div>`;
  }

  // Re-renders the Performance section in place, after a pagination
  // click. Called after _wirePerformancePagination updates this._perfPage.
  _refreshPerformanceSection(player) {
    const sect = document.querySelector(".ch-detail-performance");
    if (!sect) return;
    const wrap = document.createElement("div");
    wrap.innerHTML = this._buildPerformanceSectionHTML(player);
    const next = wrap.firstElementChild;
    if (next) sect.replaceWith(next);
    this._wirePerformancePagination(player);
  }

  // Wire ‹ / › buttons inside the active Performance section.
  // Safe to call repeatedly — uses cloneNode to avoid stale listeners.
  _wirePerformancePagination(player) {
    [".ch-perf-prev", ".ch-perf-next"].forEach((sel) => {
      const btn = document.querySelector(sel);
      if (!btn) return;
      const fresh = btn.cloneNode(true);
      btn.parentNode.replaceChild(fresh, btn);
      fresh.addEventListener("click", () => {
        if (fresh.disabled) return;
        const delta = sel === ".ch-perf-prev" ? -1 : 1;
        this._perfPage = Math.max(0, (this._perfPage || 0) + delta);
        this._refreshPerformanceSection(player);
      });
    });
  }

  // ─── Contract offer view (CM 03/04-style negotiation) ────────
  // Four sliders: wage / length / sign-on / yearly rise. Default
  // wage comes from Team.estimateWage adjusted by the player's
  // personality demand multiplier. Submit fires the response.
  _openContractOfferView(player, opts = {}) {
    this._navigateTo(`📜 Offer · ${player.name}`, () => {
      this._setClubhouseView("contract-offer");
      this._renderContractOfferView(player, opts);
    });
  }

  // Open the offer form in inter-club bid mode. The selling club
  // adds a fee slider on top of the existing contract sliders;
  // submit dispatches through _submitTransferBid which evaluates
  // both the selling-club's fee response AND the player's personal
  // terms response (Phase 3b).
  _openTransferBidView(player, sellingClub, sellingClubScope = "league") {
    if (!player || !sellingClub) return;
    this._openContractOfferView(player, { sellingClub, sellingClubScope });
  }

  // opts.startingWage — pre-fill the wage slider with a specific
  //                     value (used to thread a counter-offer
  //                     wage back into the form).
  _renderContractOfferView(player, opts = {}) {
    const body = document.getElementById("chContractOfferBody");
    if (!body) return;
    const club = this.playerTeam;
    const budget = club?.budget || 60;
    const baseWage = Team.estimateWage(player, budget);
    const demandedWage = this._playerDemandedWage(player, budget);

    // If there's already a pending offer for this player, render
    // the pending / response state instead of the form. The user
    // can clear it to submit a fresh offer once a response is in.
    const pending = this._getPendingOfferFor(player.id);
    if (pending) {
      this._renderPendingOfferState(body, player, pending);
      return;
    }

    // Inter-club bid mode: the player belongs to a rival club,
    // so skip the free-agent guard and add a fee slider below.
    const sellingClub = opts.sellingClub || null;
    const isInterClub = !!sellingClub;
    const sellingClubScope = opts.sellingClubScope || "league";

    // Guard: free-agent bids require the player to still be a free
    // agent. Inter-club bids require the player to still be on the
    // selling club's roster.
    let stillAvailable = false;
    if (isInterClub) {
      stillAvailable =
        Array.isArray(sellingClub.players) &&
        sellingClub.players.some((p) => p.id === player.id);
    } else {
      const freeAgents =
        typeof GameStorage !== "undefined"
          ? GameStorage.loadFreeAgents()
          : [];
      stillAvailable =
        Array.isArray(freeAgents) && freeAgents.some((p) => p.id === player.id);
    }
    if (!stillAvailable) {
      body.innerHTML = `
                        <div class="ch-contract-form">
                            <div class="ch-contract-meta">
                                <div>
                                    <div class="cm-name player-link" data-player-id="${player.id}">${player.flag ? player.flag + " " : ""}${player.name}</div>
                                    <div class="cm-sub">${this._positionDisplay(player)} · Age ${player.age}${player.nationality ? ` · <span class="nation-link" data-nation-name="${player.nationality}">${player.nationality}</span>` : ""}</div>
                                </div>
                            </div>
                            <div class="ch-contract-response rejected">
                                <div class="cr-head">✗ No longer available</div>
                                <div class="cr-body">${isInterClub ? `${player.name} is no longer at ${sellingClub.clubName}.` : `${player.name} is not in the free-agent pool — they've signed elsewhere or are already on a roster.`} No offer can be made.</div>
                            </div>
                            <div class="ch-contract-actions">
                                <button id="chContractUnavailableBackBtn" class="ch-cta-btn ch-cta-secondary">← Back</button>
                            </div>
                        </div>`;
      document
        .getElementById("chContractUnavailableBackBtn")
        ?.addEventListener("click", () => this._navBack());
      this._wirePlayerLinks(body, () => player);
      this._wireNationLinks(body);
      return;
    }

    // Slider ranges scale with the demanded wage so the user can
    // always reach both insulting-low and generous-high values.
    const startingWage =
      opts.startingWage && opts.startingWage > 0
        ? Math.round(opts.startingWage)
        : demandedWage;
    // Wage range needs to encompass either the demanded or the
    // counter wage — whichever is higher — so the slider doesn't
    // clip the pre-fill value.
    const wageCeil = Math.max(demandedWage, startingWage);
    const wageMax = Math.max(2000, Math.ceil((wageCeil * 2) / 500) * 500);
    const wageStep = wageMax > 50000 ? 500 : 100;
    const signOnMax = Math.max(50000, demandedWage * 12);
    const signOnStep = signOnMax > 200000 ? 5000 : 1000;

    // Inter-club fee slider: range = 0..2× the selling club's
    // expected ask. Default to the bare estimate so the user has
    // to bump up if the selling club holds out.
    const estValue = isInterClub ? this._estimatePlayerValue(player) : 0;
    const listedAsk =
      isInterClub && player.transferListed?.status === "listed"
        ? Math.round(player.transferListed.askingPrice || 0)
        : 0;
    const startingFee =
      isInterClub && opts.startingFee && opts.startingFee > 0
        ? Math.round(opts.startingFee)
        : listedAsk || estValue;
    const feeMax = isInterClub
      ? Math.max(1_000_000, Math.ceil((Math.max(estValue, listedAsk) * 2.5) / 100_000) * 100_000)
      : 0;
    const feeStep = feeMax > 20_000_000 ? 250_000 : feeMax > 5_000_000 ? 100_000 : 25_000;

    const jersey = club?.jerseyColor || "#888";
    const av =
      typeof AvatarGenerator !== "undefined" && player.avatar
        ? AvatarGenerator.createSVG(player.avatar, 52, jersey)
        : "";
    const ovr = Math.round(player.overall || 60);
    const ovrCls =
      ovr >= 90
        ? "ovr-90"
        : ovr >= 80
          ? "ovr-80"
          : ovr >= 70
            ? "ovr-70"
            : ovr >= 60
              ? "ovr-60"
              : ovr >= 50
                ? "ovr-50"
                : "ovr-40";

    const interClubMetaLine = isInterClub
      ? `<div class="cm-sub" style="margin-top:4px;">Currently at <b>${sellingClub.clubName}</b> · ${listedAsk ? `Asking <b style="color:#FFD700;">£${this._fmtMoney(listedAsk)}</b> · ` : ""}Est. value <b style="color:#FFD700;">£${this._fmtMoney(estValue)}</b></div>`
      : "";

    const feeRow = isInterClub
      ? `<div class="ch-contract-row">
            <div>
                <div class="cl-lbl">Transfer fee</div>
                <div class="cl-hint">Paid to ${sellingClub.clubName}</div>
            </div>
            <input type="range" id="coFee"
                min="0" max="${feeMax}" step="${feeStep}" value="${startingFee}">
            <div class="cl-val" id="coFeeVal">£${this._fmtMoney(startingFee)}</div>
         </div>`
      : "";

    body.innerHTML = `
                    <div class="ch-contract-form">
                        <div class="ch-contract-meta">
                            <div class="cm-avatar">${av}</div>
                            <div>
                                <div class="cm-name player-link" data-player-id="${player.id}">${player.flag ? player.flag + " " : ""}${player.name}</div>
                                <div class="cm-sub">${this._positionDisplay(player)} · Age ${player.age}${player.nationality ? ` · <span class="nation-link" data-nation-name="${player.nationality}">${player.nationality}</span>` : ""}</div>
                                ${interClubMetaLine}
                                <div class="cm-sub" style="margin-top:4px;">Demanding around <b style="color:#FFD700;">£${demandedWage.toLocaleString()}/wk</b></div>
                            </div>
                            <span class="cm-ovr ${ovrCls}">${ovr}</span>
                        </div>

                        ${feeRow}

                        <div class="ch-contract-row">
                            <div>
                                <div class="cl-lbl">Weekly wage</div>
                                <div class="cl-hint">Base estimate £${baseWage.toLocaleString()}</div>
                            </div>
                            <input type="range" id="coWage"
                                min="500" max="${wageMax}" step="${wageStep}" value="${startingWage}">
                            <div class="cl-val" id="coWageVal">£${startingWage.toLocaleString()}</div>
                        </div>

                        <div class="ch-contract-row">
                            <div>
                                <div class="cl-lbl">Contract length</div>
                                <div class="cl-hint">1-5 years</div>
                            </div>
                            <input type="range" id="coLength" min="1" max="5" step="1" value="3">
                            <div class="cl-val" id="coLengthVal">3 years</div>
                        </div>

                        <div class="ch-contract-row">
                            <div>
                                <div class="cl-lbl">Signing-on fee</div>
                                <div class="cl-hint">One-off, paid on signing</div>
                            </div>
                            <input type="range" id="coSignOn"
                                min="0" max="${signOnMax}" step="${signOnStep}" value="0">
                            <div class="cl-val" id="coSignOnVal">£0</div>
                        </div>

                        <div class="ch-contract-row">
                            <div>
                                <div class="cl-lbl">Yearly wage rise</div>
                                <div class="cl-hint">Compounds — watch the cost</div>
                            </div>
                            <input type="range" id="coRise" min="0" max="15" step="1" value="5">
                            <div class="cl-val" id="coRiseVal">5%</div>
                        </div>

                        <div class="ch-contract-affordability" style="margin: 8px 0; padding: 8px 12px; border-radius: 6px; font-size: 11px; line-height: 1.5;"></div>

                        <div class="ch-contract-actions">
                            <button id="coSubmitBtn" class="ch-cta-btn">Submit Offer</button>
                        </div>

                        <div id="coResponseSlot"></div>
                    </div>
                `;

    // Live-update slider value labels.
    const bind = (sliderId, labelId, fmt) => {
      const s = document.getElementById(sliderId);
      const l = document.getElementById(labelId);
      if (!s || !l) return;
      const update = () => {
        l.textContent = fmt(parseInt(s.value, 10));
      };
      s.addEventListener("input", update);
      update();
    };
    bind("coWage", "coWageVal", (v) => `£${v.toLocaleString()}`);
    bind("coLength", "coLengthVal", (v) => `${v} year${v === 1 ? "" : "s"}`);
    bind("coSignOn", "coSignOnVal", (v) => `£${v.toLocaleString()}`);
    bind("coRise", "coRiseVal", (v) => `${v}%`);
    if (isInterClub) bind("coFee", "coFeeVal", (v) => `£${this._fmtMoney(v)}`);

    // Live affordability + reputation-gap banner. Updates as the
    // user moves sliders so they can see exactly when the board
    // will refuse to release the offer (or when the player is
    // simply too good for the club to sign).
    const playerRep = this._playerReputation(player);
    const clubRep = this._clubReputation(club);
    const gap = playerRep - clubRep;
    const updateAffordability = () => {
      const banner = body.querySelector(".ch-contract-affordability");
      const submitBtn = document.getElementById("coSubmitBtn");
      if (!banner) return;
      const terms = {
        wage: parseInt(document.getElementById("coWage").value, 10) || 0,
        lengthYears: parseInt(document.getElementById("coLength").value, 10) || 1,
        signOnFee: parseInt(document.getElementById("coSignOn").value, 10) || 0,
        yearlyRise: parseInt(document.getElementById("coRise").value, 10) || 0,
      };
      const feeVal = isInterClub
        ? parseInt(document.getElementById("coFee")?.value, 10) || 0
        : 0;
      // Roll the transfer fee into the affordability check by adding
      // it to the sign-on (both are upfront cash outflows).
      const checkTerms = isInterClub
        ? { ...terms, signOnFee: terms.signOnFee + feeVal }
        : terms;
      const afford = this._clubCanAffordOffer(this.playerTeam, checkTerms);
      const lines = [];
      // Reputation gap — non-blocking note for gap === 1, blocking
      // for gap >= 2 (mirrors the evaluator's flat-refusal threshold).
      if (gap >= 2) {
        lines.push(
          `<b>⚠ Reputation gap.</b> Player tier ${playerRep} vs club tier ${clubRep} — they won't sign regardless of wage.`,
        );
      } else if (gap === 1) {
        lines.push(
          `<b>Reputation gap (tier ${playerRep} vs ${clubRep})</b> — expect demands 50% above the wage estimate.`,
        );
      }
      // Affordability line — always shown so the user gets a sense
      // of where the lifetime cost lands relative to club cash.
      lines.push(
        afford.ok
          ? `<b>✓ Within budget.</b> £${this._fmtMoney(afford.lifetime)} contract on £${this._fmtMoney(afford.cash)} cash · £${this._fmtMoney(afford.annual)}/yr projected.`
          : `<b>✗ Board refuses.</b> ${afford.reason}`,
      );
      banner.innerHTML = lines.join("<br>");
      const blocked = !afford.ok || gap >= 2;
      banner.classList.toggle("ok", !blocked);
      banner.classList.toggle("bad", blocked);
      banner.style.background = blocked
        ? "rgba(220, 50, 50, 0.18)"
        : "rgba(100, 200, 100, 0.14)";
      banner.style.border = blocked
        ? "1px solid rgba(220, 50, 50, 0.55)"
        : "1px solid rgba(100, 200, 100, 0.5)";
      banner.style.color = blocked ? "#FFB4B4" : "#CFE9CF";
      if (submitBtn) {
        submitBtn.disabled = blocked;
        submitBtn.style.opacity = blocked ? "0.5" : "";
        submitBtn.style.cursor = blocked ? "not-allowed" : "";
        submitBtn.title = blocked
          ? gap >= 2
            ? "Player tier too high — grow the club first."
            : "Board won't fund this contract."
          : "";
      }
    };
    ["coWage", "coLength", "coSignOn", "coRise", "coFee"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", updateAffordability);
    });
    updateAffordability();

    // Wire back + submit.
    const back = document.getElementById("chContractOfferBackBtn");
    if (back) {
      const fresh = back.cloneNode(true);
      back.parentNode.replaceChild(fresh, back);
      fresh.addEventListener("click", () => this._navBack());
    }
    const submit = document.getElementById("coSubmitBtn");
    if (submit) {
      submit.addEventListener("click", () => {
        const terms = {
          wage: parseInt(document.getElementById("coWage").value, 10),
          lengthYears: parseInt(document.getElementById("coLength").value, 10),
          signOnFee: parseInt(document.getElementById("coSignOn").value, 10),
          yearlyRise: parseInt(document.getElementById("coRise").value, 10),
        };
        if (isInterClub) {
          const fee = parseInt(
            document.getElementById("coFee")?.value || 0,
            10,
          );
          this._submitTransferBid(
            player,
            sellingClub,
            sellingClubScope,
            fee,
            terms,
            demandedWage,
          );
        } else {
          this._submitContractOffer(player, terms, demandedWage);
        }
      });
    }
    // Player name → Player Details. Looking up by id resolves
    // against the standard pools (free agents / clubs).
    this._wirePlayerLinks(body, () => player);
    this._wireNationLinks(body);
  }

  // Evaluate the offer (accept / counter / reject), then schedule
  // its delivery for 1-14 days into the in-game future. The user
  // sees a "pending" card until the calendar advances past the
  // response date (which happens via _fastForwardToMatch). The
  // outcome is pre-computed and frozen at submit time — the delay
  // is purely a reveal, not a re-roll.
  _submitContractOffer(player, terms, demandedWage) {
    // Affordability gate — the board only lets the offer leave the
    // building if the club can fund the whole contract over its
    // term. Without this the user could rack up bankruptcy-grade
    // commitments and sign anyone by sliding wages high enough.
    const afford = this._clubCanAffordOffer(this.playerTeam, terms);
    if (!afford.ok) {
      const body = document.getElementById("chContractOfferBody");
      const banner = body?.querySelector(".ch-contract-affordability");
      if (banner) {
        banner.classList.remove("ok");
        banner.classList.add("bad");
        banner.innerHTML =
          `<b>✗ Board refuses to release the offer.</b><br>${afford.reason}`;
      }
      return;
    }
    const evalResult = this._evaluateContractOffer(
      player,
      terms,
      demandedWage,
      this.playerTeam,
    );

    // Random delay 1-14 days. Reject is often quicker (snap
    // decision); accept/counter takes a beat longer. Sampling
    // is biased toward the middle of each band.
    const day = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
    const days =
      evalResult.outcome === "rejected"
        ? day(1, 5)
        : evalResult.outcome === "counter"
          ? day(2, 10)
          : day(3, 14);

    const startISO =
      typeof GameStorage !== "undefined"
        ? GameStorage.loadCurrentDate() || new Date().toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    const respDate = new Date(startISO);
    respDate.setDate(respDate.getDate() + days);
    const responseISO = respDate.toISOString().slice(0, 10);

    const offer = {
      id: "off_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      playerId: player.id,
      playerName: player.name,
      terms,
      demandedWage,
      submittedDate: startISO,
      responseDate: responseISO,
      delayDays: days,
      outcome: evalResult.outcome,
      counterWage: evalResult.counterWage || null,
      response: evalResult.response,
    };
    this._addPendingOffer(offer);

    // Re-render the view to show the pending state.
    const body = document.getElementById("chContractOfferBody");
    if (body) this._renderPendingOfferState(body, player, offer);
  }

  // ─── Inter-club bid submission (Phase 3b) ────────────────────
  // Two-stage evaluation:
  //   1. Selling club evaluates the fee vs their asking price.
  //   2. Iff fee accepted, the player evaluates personal terms
  //      (the existing Phase 1 rep-gap + wage satisfaction logic).
  // Combined outcome is one of:
  //   'rejected' — selling club refused the fee
  //   'fee-counter' — selling club wants more (price exposed in body)
  //   'player-rejected' — fee ok but player refuses (rep gap / wage)
  //   'player-counter' — fee ok but player demands a wage premium
  //   'accepted' — both stages green, ready to sign
  // The offer is then stored exactly like a free-agent offer with an
  // added `bidType: 'inter-club'`, `sellingClubName`, `fee` so the
  // pending-offer renderer and Sign Player handler can dispatch.
  _submitTransferBid(player, sellingClub, sellingClubScope, fee, terms, demandedWage) {
    // Affordability gate — Phase 1 logic, but the fee is folded into
    // the sign-on portion since both are upfront cash outflows.
    const checkTerms = { ...terms, signOnFee: terms.signOnFee + fee };
    const afford = this._clubCanAffordOffer(this.playerTeam, checkTerms);
    if (!afford.ok) {
      const banner = document
        .getElementById("chContractOfferBody")
        ?.querySelector(".ch-contract-affordability");
      if (banner) {
        banner.classList.remove("ok");
        banner.classList.add("bad");
        banner.innerHTML = `<b>✗ Board refuses to release the bid.</b><br>${afford.reason}`;
      }
      return;
    }

    // Stage 1 — selling club evaluates fee.
    const value = this._estimatePlayerValue(player);
    const accepts = this._sellerAcceptsBid(sellingClub, player, fee);
    const askingMult = (() => {
      const same = (sellingClub.players || []).filter(
        (p) => p.position === player.position,
      ).length;
      let m = same >= 4 ? 1.0 : same >= 3 ? 1.2 : 1.5;
      if ((player.age || 0) >= 30) m *= 0.8;
      return m;
    })();
    const listedAsk =
      player.transferListed?.status === "listed"
        ? Math.round(player.transferListed.askingPrice || 0)
        : 0;
    const asking = listedAsk || Math.round(value * askingMult);

    let outcome,
      headline,
      body,
      counterWage = null,
      counterFee = null;

    if (!accepts) {
      // Reject vs counter — within 25% of asking → counter, else reject.
      if (fee >= asking * 0.75) {
        outcome = "fee-counter";
        counterFee = asking;
        headline = "… Selling club counter";
        body =
          `${sellingClub.clubName} have rejected your £${this._fmtMoney(fee)} bid for ${player.name}. ` +
          `They've valued him at <b>£${this._fmtMoney(asking)}</b>. ` +
          `Improve the offer to keep the deal alive.`;
      } else {
        outcome = "rejected";
        headline = "✗ Bid rejected";
        body =
          `${sellingClub.clubName} have rejected your £${this._fmtMoney(fee)} bid for ${player.name} ` +
          `outright — the figure was a long way short of their valuation.`;
      }
    } else {
      // Stage 2 — player personal terms.
      const evalRes = this._evaluateContractOffer(
        player,
        terms,
        demandedWage,
        this.playerTeam,
      );
      if (evalRes.outcome === "accepted") {
        outcome = "accepted";
        headline = "✓ Deal Agreed";
        body =
          `${sellingClub.clubName} accept your £${this._fmtMoney(fee)} bid AND ` +
          `${player.name} has agreed personal terms ` +
          `(<b>£${terms.wage.toLocaleString()}/wk</b> over <b>${terms.lengthYears} yr</b>). ` +
          `Click <b>Sign Player</b> to finalise.`;
      } else if (evalRes.outcome === "counter") {
        outcome = "player-counter";
        counterWage = evalRes.counterWage;
        headline = "… Personal terms counter";
        body =
          `${sellingClub.clubName} accept your £${this._fmtMoney(fee)} bid, but ` +
          `${player.name} wants <b>£${(counterWage || 0).toLocaleString()}/wk</b>. ` +
          `Improve the wage and re-submit (the fee will still hold).`;
      } else {
        outcome = "player-rejected";
        headline = "✗ Player refuses";
        body =
          `${sellingClub.clubName} accept your £${this._fmtMoney(fee)} bid, but ` +
          `${player.name} has refused personal terms. ` +
          (evalRes.response?.body || "");
      }
    }

    // 1-14 day random delay, biased like the free-agent path.
    const day = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
    const days =
      outcome === "rejected" || outcome === "player-rejected"
        ? day(1, 5)
        : outcome === "accepted"
          ? day(3, 14)
          : day(2, 10);
    const startISO =
      typeof GameStorage !== "undefined"
        ? GameStorage.loadCurrentDate() || new Date().toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    const respDate = new Date(startISO);
    respDate.setDate(respDate.getDate() + days);
    const responseISO = respDate.toISOString().slice(0, 10);

    const offer = {
      id: "icbid_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      bidType: "inter-club",
      sellingClubName: sellingClub.clubName,
      sellingClubScope: sellingClubScope || "league",
      fee,
      playerId: player.id,
      playerName: player.name,
      terms,
      demandedWage,
      submittedDate: startISO,
      responseDate: responseISO,
      delayDays: days,
      outcome,
      counterWage,
      counterFee,
      response: { headline, body },
    };
    this._addPendingOffer(offer);

    const bodyEl = document.getElementById("chContractOfferBody");
    if (bodyEl) this._renderPendingOfferState(bodyEl, player, offer);
  }

  // Pure outcome calculator — no UI, no persistence. Returns
  // { outcome: 'accepted'|'counter'|'rejected', response: { headline, body } }.
  _evaluateContractOffer(player, terms, demandedWage, club = null) {
    // Reputation-gap pre-check. A star (player rep 5) won't sign
    // for a small-town club (rep 2) regardless of the money — CM
    // 03/04 modeled this as a flat refusal once the gap exceeds
    // one tier. At gap === 1 the player still considers the offer
    // but at a 50% wage premium, reflecting "you're going to have
    // to pay me to drop down a level".
    if (club) {
      const playerRep = this._playerReputation(player);
      const clubRep = this._clubReputation(club);
      const gap = playerRep - clubRep;
      if (gap >= 2) {
        return {
          outcome: "rejected",
          counterWage: null,
          response: {
            headline: "✗ Out of our league",
            body:
              `${player.name} is a reputation-${playerRep} player and won't ` +
              `sign for a reputation-${clubRep} club regardless of the wage. ` +
              `You'd need to grow the club's standing first.`,
          },
        };
      }
      if (gap === 1) {
        // Inflate the demand so the gap requires a salary premium.
        demandedWage = Math.round((demandedWage * 1.5) / 100) * 100;
      }
    }

    const signOnPerWeek = terms.signOnFee / Math.max(1, terms.lengthYears * 52);
    const effectiveWeekly = terms.wage + signOnPerWeek;
    const riseBonus = 1 + (terms.yearlyRise / 100) * 0.5;
    const satisfaction =
      (effectiveWeekly * riseBonus) / Math.max(1, demandedWage);

    const age = player.age ?? 25;
    const preferredLength = age >= 32 ? 1 : age >= 29 ? 2 : age >= 24 ? 3 : 4;
    const lengthMiss = Math.abs(terms.lengthYears - preferredLength);
    const lengthPenalty = 1 - lengthMiss * 0.03;
    const finalScore = satisfaction * lengthPenalty;

    let outcome,
      headline,
      body,
      counterWage = null;
    if (finalScore >= 1.0) {
      outcome = "accepted";
      headline = "✓ Contract Agreed";
      body = `${player.name} has accepted your offer of <b>£${terms.wage.toLocaleString()}/wk</b> over <b>${terms.lengthYears} year${terms.lengthYears === 1 ? "" : "s"}</b>. Click <b>Sign Player</b> to finalise the deal.`;
    } else if (finalScore >= 0.8) {
      outcome = "counter";
      counterWage =
        Math.round(demandedWage / Math.max(0.85, lengthPenalty) / 100) * 100;
      headline = "… Counter Offer";
      body = `${player.name} isn't quite sold. They'd sign for <b>£${counterWage.toLocaleString()}/wk</b> on the same terms. Adjust your offer and try again.`;
    } else {
      outcome = "rejected";
      headline = "✗ Offer Rejected";
      body = `${player.name} has walked away from the negotiating table. Your offer was a long way short of expectations.`;
    }
    // counterWage is the player's stated demand — surfaced so
    // the "Submit another offer" button can pre-fill the slider
    // instead of resetting to the original demand.
    return { outcome, counterWage, response: { headline, body } };
  }

  // ─── Pending offers store ────────────────────────────────────
  _getPendingOfferFor(playerId) {
    if (typeof GameStorage === "undefined") return null;
    const list = GameStorage.loadPendingOffers();
    return list.find((o) => o.playerId === playerId) || null;
  }
  _addPendingOffer(offer) {
    if (typeof GameStorage === "undefined") return;
    const list = GameStorage.loadPendingOffers().filter(
      (o) => o.playerId !== offer.playerId,
    ); // replace any existing offer
    list.push(offer);
    GameStorage.savePendingOffers(list);
  }
  _clearPendingOffer(playerId) {
    if (typeof GameStorage === "undefined") return;
    const list = GameStorage.loadPendingOffers().filter(
      (o) => o.playerId !== playerId,
    );
    GameStorage.savePendingOffers(list);
  }

  // ─── Club finance ────────────────────────────────────────────
  // Initialise finance for the user club + assign default contracts
  // to any squad player that doesn't have one. Idempotent: skips
  // clubs that already have finance set up. Called from onboarding;
  // also lazily from the Manager's Office view for older saves.
  _initialiseClubFinance(league) {
    if (!Array.isArray(league)) return;
    const today = GameStorage.loadCurrentDate?.() || null;
    for (const club of league) {
      if (!club) continue;
      this._ensureSquadContracts(club);
      this._ensureYouthSquad(club);
      if (club.finance && typeof club.finance.cash === "number") continue;
      const budgetM = club.budget || 60;
      // CPU clubs get a slightly smaller starting cushion than the
      // user (90% of budget) so they aren't infinitely flush. The
      // user club still starts at the full budget — they need the
      // runway to scout and bid in the first season.
      const startMult = club.isUserClub ? 1.0 : 0.9;
      club.finance = {
        cash: Math.round(budgetM * 1_000_000 * startMult),
        initialCash: Math.round(budgetM * 1_000_000 * startMult),
        history: club.isUserClub ? [] : null, // history only on user club to keep storage bounded
        lastTickDate: today,
        totals: { tickets: 0, sponsorship: 0, wages: 0, operations: 0, prize: 0, tv: 0, sales: 0 },
      };
    }
  }

  // Assign a sensible default contract to every player on the
  // user-club roster that lacks one. Wage from Team.estimateWage;
  // length skewed by age. Called once at onboarding and any time
  // a roster might have unsigned-but-on-squad entries.
  _ensureSquadContracts(club) {
    if (!club || !Array.isArray(club.players)) return;
    const budget = club.budget || 60;
    const today =
      GameStorage.loadCurrentDate?.() || new Date().toISOString().slice(0, 10);
    for (const p of club.players) {
      if (p.contract && typeof p.contract.wage === "number") continue;
      const wage = Team.estimateWage(p, budget);
      const age = p.age || 25;
      const lengthYears = age >= 32 ? 1 : age >= 28 ? 2 : age >= 24 ? 3 : 4;
      p.contract = {
        wage,
        lengthYears,
        signOnFee: 0,
        yearlyRise: 4,
        signedDate: today,
      };
    }
  }

  // Seed `youthPlayers` on a club if it doesn't already have one.
  // Called lazily from _initialiseClubFinance so older saves and
  // newly-generated CPU clubs both get academies on first use.
  _ensureYouthSquad(club) {
    if (!club) return;
    if (Array.isArray(club.youthPlayers) && club.youthPlayers.length) return;
    club.youthPlayers = Team.generateYouthSquad(club, {
      homeNation: club.homeNation,
    });
  }

  _ensureLeagueYouthSquads(league, homeNation = null) {
    const result = { clubs: 0, players: 0, changed: false };
    if (
      !Array.isArray(league) ||
      typeof Team === "undefined" ||
      !Team.generateYouthSquad
    ) {
      return result;
    }
    for (const club of league) {
      if (!club) continue;
      if (!club.homeNation && homeNation) club.homeNation = homeNation;
      const before = Array.isArray(club.youthPlayers)
        ? club.youthPlayers.length
        : 0;
      this._ensureYouthSquad(club);
      const after = Array.isArray(club.youthPlayers)
        ? club.youthPlayers.length
        : 0;
      if (after) {
        result.clubs++;
        result.players += after;
      }
      if (!before && after) result.changed = true;
    }
    return result;
  }

  _ensurePlayerTeamYouthBackfill() {
    if (typeof GameStorage === "undefined" || !this.playerTeam) return;
    const current = Array.isArray(this.playerTeam.youthPlayers)
      ? this.playerTeam.youthPlayers
      : [];
    if (current.length) return;

    const league = GameStorage.loadLeague?.();
    if (!Array.isArray(league) || !league.length) return;
    const userClub = league.find((c) => c.isUserClub);
    if (!userClub) return;

    const manager = GameStorage.loadManager?.();
    const homeNation =
      userClub.homeNation ||
      this.playerTeam.homeNation ||
      (manager?.nation && typeof getNationByCode === "function"
        ? getNationByCode(manager.nation)
        : null);
    const result = this._ensureLeagueYouthSquads(league, homeNation);

    this.playerTeam.youthPlayers = Array.isArray(userClub.youthPlayers)
      ? userClub.youthPlayers
      : [];
    if (result.changed) {
      GameStorage.saveLeague?.(league);
      GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
    }
  }

  // Compute weekly wage bill — sum of contract wages across the
  // user squad. Falls back to estimateWage for unsigned players
  // (defensive; _ensureSquadContracts should have filled them).
  _weeklyWageBill(club) {
    if (!club || !Array.isArray(club.players)) return 0;
    const budget = club.budget || 60;
    return club.players.reduce((s, p) => {
      const w = p.contract?.wage ?? Team.estimateWage(p, budget);
      return s + w;
    }, 0);
  }

  // ─── Phase 1 finance/contract helpers ─────────────────────────
  // Cash-equivalent for any club. The user club tracks real cash in
  // `finance.cash`; CPU clubs currently use `budget × 1M` as a
  // static proxy (live CPU finance arrives in Phase 2).
  _clubCash(club) {
    if (!club) return 0;
    if (club.finance && typeof club.finance.cash === "number") {
      return club.finance.cash;
    }
    return Math.round((club.budget || 60) * 1_000_000);
  }

  // Projected annual operating cashflow for a club:
  //   sponsorship + match-day tickets − existing wages − ops.
  // Used by _clubCanAffordOffer to project the club's cash position
  // over the new contract's lifetime — without this, only clubs with
  // a giant bank balance could ever sign anyone on a 4-yr deal.
  _clubProjectedAnnualCashflow(club) {
    if (!club) return 0;
    // We don't have a per-club league rank to hand — pass null so the
    // helpers fall through to their flat-rate defaults. Phase 2 will
    // pipe the real rank in for CPU clubs.
    const sponsorship = this._weeklySponsorshipIncome(club, null, null) * 52;
    const homeGames = 19; // standard 38-game league split
    const tickets = this._matchDayTicketIncome(club, null, null) * homeGames;
    const wages = this._weeklyWageBill(club) * 52;
    const ops = this._weeklyOperationsCost(club) * 52;
    return sponsorship + tickets - wages - ops;
  }

  // Whole-contract affordability check. Returns { ok, reason, cash,
  // projected, lifetime }. The board only releases the offer if the
  // club's cash + projected operating cashflow across the contract
  // term covers sign-on + the lifetime wage bill (with a 10% margin
  // so a marginally-tight club isn't permanently barred).
  _clubCanAffordOffer(club, terms) {
    const cash = this._clubCash(club);
    const years = Math.max(1, terms?.lengthYears || 1);
    const annual = this._clubProjectedAnnualCashflow(club);
    const projected = cash + annual * years;
    const lifetime =
      (terms?.signOnFee || 0) + (terms?.wage || 0) * 52 * years;
    const ok = projected >= lifetime * 0.9;
    let reason = null;
    if (!ok) {
      const shortBy = Math.max(0, lifetime - projected);
      reason =
        `£${this._fmtMoney(lifetime)} contract on £${this._fmtMoney(cash)} cash + ` +
        `£${this._fmtMoney(Math.max(0, annual * years))} projected — ` +
        `short by £${this._fmtMoney(shortBy)} over ${years} year${years === 1 ? "" : "s"}.`;
    }
    return { ok, reason, cash, projected, lifetime, annual };
  }

  // Compact money formatter for affordability messages. Avoids
  // dragging .toLocaleString() through every call site.
  _fmtMoney(n) {
    if (n == null || !isFinite(n)) return "—";
    const abs = Math.abs(n);
    if (abs >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
    if (abs >= 1_000) return (n / 1_000).toFixed(0) + "k";
    return String(Math.round(n));
  }

  // Map a player to a 1-5 reputation tier so it can be compared
  // against club reputation. OVR is the dominant axis; international
  // experience (caps ≥ 50) bumps the tier by 1 for one-club legends.
  _playerReputation(player) {
    if (!player) return 3;
    const ovr = Math.round(player.overall || 60);
    let rep;
    if (ovr >= 86) rep = 5;
    else if (ovr >= 79) rep = 4;
    else if (ovr >= 71) rep = 3;
    else if (ovr >= 60) rep = 2;
    else rep = 1;
    if ((player.intlCaps || 0) >= 50 && rep < 5) rep += 1;
    return rep;
  }

  // 1-5 reputation tier for a club. Honors the explicit `reputation`
  // field (set on world clubs during onboarding) and falls back to a
  // budget-driven derivation for SEA-league clubs that lack one.
  _clubReputation(club) {
    if (!club) return 3;
    if (club.reputation) return club.reputation;
    const b = club.budget || 60;
    if (b >= 200) return 5;
    if (b >= 100) return 4;
    if (b >= 50) return 3;
    if (b >= 20) return 2;
    return 1;
  }

  // Operations cost per week — staff, stadium upkeep, training
  // ground, travel. Scales with stadium capacity (which itself
  // tracks budget). Anchor: 25k capacity ≈ £37k/wk.
  _weeklyOperationsCost(club) {
    const budget = club.budget || 60;
    // Approximate cap from _stadiumInfo formula
    const cap = Math.round(
      7000 + (budget / 100) * 35000 + Math.pow(budget / 100, 1.7) * 12000,
    );
    return Math.round(cap * 1.5);
  }

  // Sponsorship trickle per week — flat seasonal rate spread over
  // 52 weeks. Anchor: 60M budget ≈ £58k/wk; better league rank
  // adds a small premium (top of table = up to +25%).
  _weeklySponsorshipIncome(club, leagueRank, leagueSize) {
    const budget = club.budget || 60;
    const annual = budget * 50_000; // 60M → £3M/yr
    const rankBoost =
      leagueRank && leagueSize
        ? 1.0 + (1 - (leagueRank - 1) / Math.max(1, leagueSize - 1)) * 0.25
        : 1.0;
    return Math.round((annual / 52) * rankBoost);
  }

  // Estimate match-day attendance + revenue. Form scales attendance
  // between 45% and 110% of capacity by league rank (1st → high,
  // bottom → low). Ticket price = standard band (premium ignored
  // for simplicity; weighted blend would be marginal).
  _matchDayTicketIncome(club, leagueRank, leagueSize) {
    const budget = club.budget || 60;
    const cap = Math.round(
      7000 + (budget / 100) * 35000 + Math.pow(budget / 100, 1.7) * 12000,
    );
    const ticket = Math.round(10 + budget * 0.45); // £/seat
    const rankPct =
      leagueRank && leagueSize
        ? (leagueRank - 1) / Math.max(1, leagueSize - 1)
        : 0.5;
    const formFactor = 1.1 - rankPct * 0.65; // 1st: 1.10, last: 0.45
    const attendance = Math.round(cap * Math.max(0.3, formFactor));
    return Math.max(0, attendance * ticket);
  }

  // Apply one finance "tick" — runs after each user match-day
  // result is persisted. Income (tickets when home + sponsorship
  // for the days elapsed) and expenses (wages + ops for the
  // elapsed period) are both applied to cash + logged in history.
  _applyFinanceForMatchDay() {
    if (typeof GameStorage === "undefined") return;
    const league = GameStorage.loadLeague();
    if (!Array.isArray(league)) return;
    const user = league.find((c) => c.isUserClub);
    if (!user) return;
    this._initialiseClubFinance(league); // lazy-init for older saves + all CPU clubs

    const lastRound = this._lastPlayedRound;
    if (!lastRound) return;

    const today =
      GameStorage.loadCurrentDate?.() || new Date().toISOString().slice(0, 10);
    // Standings-driven scalars (shared across all clubs this tick).
    const sorted =
      typeof LeagueGenerator !== "undefined"
        ? LeagueGenerator.sortTable(league)
        : league.slice();
    const size = sorted.length;
    const clubsByName = new Map(league.map((c) => [c.clubName, c]));

    // Youth fixtures run the day before the senior matches.
    // Simulate every youth match in this round (using each club's
    // `youthPlayers`) and emit a bulletin for the user's youth
    // result so the manager learns who scored in the U-19 game.
    this._simulateYouthRoundForLeague(lastRound, league, today);

    // Tick every club whose match appeared in this round — they
    // collect (or lose) match-day income alongside their share of
    // sponsorship / wages / ops for the days elapsed.
    for (const m of lastRound.matches || []) {
      const home = clubsByName.get(m.home);
      const away = clubsByName.get(m.away);
      const rankHome = home
        ? sorted.findIndex((c) => c.clubName === home.clubName) + 1 || size
        : size;
      const rankAway = away
        ? sorted.findIndex((c) => c.clubName === away.clubName) + 1 || size
        : size;
      if (home)
        this._tickClubFinance(home, today, {
          isHome: true,
          opponent: m.away,
          rank: rankHome,
          size,
        });
      if (away)
        this._tickClubFinance(away, today, {
          isHome: false,
          opponent: m.home,
          rank: rankAway,
          size,
        });
    }

    // After all clubs have had a finance tick, surface bankruptcy
    // measures for any CPU clubs deep in the red — they sell their
    // top earner to claw back. Skipped for the user club (the user
    // gets a board-confidence flag in a later phase instead).
    this._handleBankruptCpuClubs(league);

    // Inter-club transfer market — every match-day cycle, rival CPU
    // clubs probe each other's squads for plausible transfers.
    // Adds news/movement so the world feels alive rather than the
    // free-agent pool being the only source of player churn.
    this._processCpuTransferListings(league);
    this._simulateInterClubTransfers(league);

    // If this was the final round of the season, distribute prize
    // money + TV money to every club by final standings, then run
    // the year-end progression tick — every player ages a year,
    // youngsters grow toward potential, veterans decline.
    if (this._isSeasonComplete()) {
      this._distributeSeasonEndMoney(league, sorted, today);
      this._runSeasonProgression(league, today);
      // Academy rollover: promote ready-to-graduate 19yos into the
      // senior squad, push a fresh intake of 15-16yos, and surface
      // a bulletin summarising promotions + recruits for the user.
      this._runYouthSeasonRollover(league);
    }

    GameStorage.saveLeague(league);
  }

  // Year-end progression: walk every roster in the world (league
  // clubs + world clubs + free agents + user-squad mirror) and apply
  // Team.applySeasonProgression to each player. Surfaces a single
  // user-club summary bulletin so the manager learns who grew, who
  // declined, and who retired without scrolling through every name.
  _runSeasonProgression(league, today) {
    const userClub = league?.find?.((c) => c.isUserClub) || null;
    const grew = []; // { name, flag, oldOvr, newOvr, delta }
    const declined = [];
    const retired = []; // { name, flag, age, oldOvr }

    const tickRoster = (players, club) => {
      if (!Array.isArray(players)) return players;
      const survivors = [];
      for (const p of players) {
        const oldOvr = Math.round(p.overall || 60);
        const oldAge = p.age || 25;
        const result = Team.applySeasonProgression(p);
        const isUser = club && club.isUserClub;
        // Retire ageing players who've fallen below the floor.
        // ≥34 and OVR < 50 → hangs up the boots. Frees the roster
        // slot and shows up in the user's season report.
        if ((p.age || 0) >= 34 && (p.overall || 0) < 50) {
          if (isUser) {
            retired.push({
              name: p.name,
              flag: p.flag,
              age: p.age,
              oldOvr,
            });
          }
          continue; // skip — removed from roster
        }
        if (isUser && Math.abs(result.delta) >= 3) {
          (result.delta > 0 ? grew : declined).push({
            name: p.name,
            flag: p.flag,
            oldOvr: result.oldOverall,
            newOvr: result.newOverall,
            delta: result.delta,
          });
        }
        survivors.push(p);
      }
      return survivors;
    };

    // League clubs (user + CPU peers).
    for (const club of league || []) {
      club.players = tickRoster(club.players, club);
    }
    // World clubs (~150 nations × clubs).
    let worldClubs = null;
    try {
      worldClubs = GameStorage.loadWorldClubs?.() || null;
    } catch (e) {}
    if (Array.isArray(worldClubs)) {
      for (const club of worldClubs) {
        club.players = tickRoster(club.players, null);
      }
      try {
        GameStorage.saveWorldClubs(worldClubs);
      } catch (e) {}
    }
    // Free-agent pool — tick + drop anyone who retired (overall
    // floor 40 here, slightly lower than rostered cutoff because
    // free agents already trend older).
    let freeAgents = null;
    try {
      freeAgents = GameStorage.loadFreeAgents?.() || null;
    } catch (e) {}
    if (Array.isArray(freeAgents)) {
      const survivors = [];
      for (const p of freeAgents) {
        Team.applySeasonProgression(p);
        if ((p.age || 0) >= 36 && (p.overall || 0) < 50) continue;
        survivors.push(p);
      }
      try {
        GameStorage.saveFreeAgents(survivors);
      } catch (e) {}
    }
    // User's in-memory squad mirror (separate ref from league.user
    // post-load — keep them aligned so the Tactic view sees the
    // new ratings + ages immediately).
    if (this.playerTeam?.players && userClub?.players) {
      // The league entry is authoritative since we just ticked it.
      // Reuse those references so career stats stay shared.
      this.playerTeam.players = userClub.players;
      try {
        GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
      } catch (e) {}
    }

    // Build a single Bulletin summarising the user's squad changes.
    if (userClub && (grew.length || declined.length || retired.length)) {
      const lines = [];
      if (grew.length) {
        const sample = grew
          .sort((a, b) => b.delta - a.delta)
          .slice(0, 5)
          .map(
            (g) =>
              `${g.flag || ""} ${g.name} ${g.oldOvr}→${g.newOvr} (+${g.delta})`,
          )
          .join(" · ");
        lines.push(`<b>Risers (${grew.length}):</b> ${sample}`);
      }
      if (declined.length) {
        const sample = declined
          .sort((a, b) => a.delta - b.delta)
          .slice(0, 5)
          .map(
            (g) =>
              `${g.flag || ""} ${g.name} ${g.oldOvr}→${g.newOvr} (${g.delta})`,
          )
          .join(" · ");
        lines.push(`<b>Decliners (${declined.length}):</b> ${sample}`);
      }
      if (retired.length) {
        const sample = retired
          .map((r) => `${r.flag || ""} ${r.name} (${r.age})`)
          .join(" · ");
        lines.push(`<b>Retired (${retired.length}):</b> ${sample}`);
      }
      const bulletin = {
        id: "season_report_" + Date.now(),
        category: "media",
        icon: "📈",
        scope: "info",
        eventType: "seasonReport",
        player: null,
        headline: "Season report · player progression",
        body: lines.join("<br>"),
      };
      if (!this.eventQueue) this.eventQueue = [];
      this.eventQueue.push({ type: "social", event: bulletin });
    }
  }

  // ─── Youth fixtures + auto-results ───────────────────────────
  // Simulate every youth match for the round whose senior fixtures
  // were just played. Youth dates are senior-date − 1 day; the user
  // gets a Bulletin summarising their U-19 result. Score generation
  // uses each youth squad's average OVR through the same Poisson
  // model as the senior simulation.
  _simulateYouthRoundForLeague(round, league, seniorDate) {
    if (!round?.matches?.length || !Array.isArray(league)) return;
    const userClub = league.find((c) => c.isUserClub) || null;
    const userClubName = userClub?.clubName || null;
    const clubsByName = new Map(league.map((c) => [c.clubName, c]));
    const youthDate = this._dateMinusDays(seniorDate, 1);

    let userYouth = null;
    for (const m of round.matches) {
      const home = clubsByName.get(m.home);
      const away = clubsByName.get(m.away);
      if (!home || !away) continue;
      this._ensureYouthSquad(home);
      this._ensureYouthSquad(away);
      const result = this._simulateYouthMatch(home, away);
      // Persist the youth result onto the senior match record so
      // it's queryable later (e.g. for a future Youth Fixtures
      // view). Idempotent — skips if already simulated.
      if (!m.youthResult) {
        m.youthResult = {
          date: youthDate,
          homeScore: result.homeScore,
          awayScore: result.awayScore,
          scorers: result.scorers,
        };
      }
      if (m.home === userClubName || m.away === userClubName) {
        userYouth = { match: m, home, away, ...result };
      }
    }

    // Bulletin for the user's youth fixture.
    if (userYouth) {
      const isHome = userYouth.match.home === userClubName;
      const us = isHome ? userYouth.home : userYouth.away;
      const them = isHome ? userYouth.away : userYouth.home;
      const usScore = isHome ? userYouth.homeScore : userYouth.awayScore;
      const themScore = isHome ? userYouth.awayScore : userYouth.homeScore;
      const verdict =
        usScore > themScore ? "Won" : usScore < themScore ? "Lost" : "Drew";
      const scoreStr = `${usScore}-${themScore} ${isHome ? "at home" : "away"}`;
      const ourScorers = (userYouth.scorers || [])
        .filter((s) => s.clubName === userClubName)
        .map((s) => `${s.name} (${s.minute}')`)
        .join(", ");
      const bulletin = {
        id: "youth_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
        category: "media",
        icon: "🧒",
        scope: "info",
        eventType: "youthResult",
        player: null,
        headline: `Youth match — ${verdict} ${scoreStr} vs ${them.clubName}`,
        body:
          `Played ${youthDate}. ${us.clubName} U-19 ${verdict.toLowerCase()} ` +
          `${usScore}-${themScore}.` +
          (ourScorers ? `<br><b>Scorers:</b> ${ourScorers}` : ""),
      };
      if (!this.eventQueue) this.eventQueue = [];
      this.eventQueue.push({ type: "social", event: bulletin });
    }
  }

  // One youth match. Reuses simulateScore's Poisson model but
  // anchors lambdas on the youth squads' average OVR (not club
  // budget) — academy strength differs from senior budget. Picks
  // scorers via _pickYouthScorer and stamps each goal with a
  // minute for the bulletin. Mutates youth player goals/assists.
  _simulateYouthMatch(home, away) {
    const homeOvr = this._avgYouthOverall(home);
    const awayOvr = this._avgYouthOverall(away);
    // Map OVR delta (-30..+30) onto goal expectations roughly
    // matching the senior model's budget-delta scale.
    const base = 1.2;
    const homeBoost = 0.25;
    const diff = (homeOvr - awayOvr) / 30;
    const homeExp = Math.max(0.2, base + homeBoost + diff);
    const awayExp = Math.max(0.2, base - diff);
    const homeScore =
      typeof LeagueGenerator !== "undefined"
        ? LeagueGenerator._poisson(homeExp)
        : Math.floor(homeExp + Math.random());
    const awayScore =
      typeof LeagueGenerator !== "undefined"
        ? LeagueGenerator._poisson(awayExp)
        : Math.floor(awayExp + Math.random());

    const scorers = [];
    const attribute = (club, n) => {
      for (let i = 0; i < n; i++) {
        const s = this._pickYouthScorer(club);
        if (!s) continue;
        s.goals = (s.goals || 0) + 1;
        s.appearances = (s.appearances || 0) + 0; // appearances bumped below
        scorers.push({
          clubName: club.clubName,
          name: s.name,
          flag: s.flag,
          minute: 1 + Math.floor(Math.random() * 89),
        });
      }
    };
    attribute(home, homeScore);
    attribute(away, awayScore);
    // Bump appearances for every youth player (assume rotation —
    // half the squad plays). Cheap proxy so the academy roster
    // tracks meaningful season totals without a full XI sim.
    for (const club of [home, away]) {
      const yp = club.youthPlayers || [];
      const playing = yp
        .slice()
        .sort(() => Math.random() - 0.5)
        .slice(0, 11);
      playing.forEach((p) => {
        p.appearances = (p.appearances || 0) + 1;
      });
    }
    return { homeScore, awayScore, scorers };
  }

  _avgYouthOverall(club) {
    const yp = club?.youthPlayers || [];
    if (!yp.length) return 50;
    const sum = yp.reduce((s, p) => s + (p.overall || 50), 0);
    return sum / yp.length;
  }

  _pickYouthScorer(club) {
    const pool = (club?.youthPlayers || []).filter(
      (p) => p.position !== "GK",
    );
    if (!pool.length) return null;
    const fwdBias = {
      ST: 6,
      CF: 6,
      LW: 4,
      RW: 4,
      CAM: 4,
      LM: 2,
      RM: 2,
      CM: 2,
      CDM: 1,
      CB: 1,
      LB: 1,
      RB: 1,
      LWB: 1,
      RWB: 1,
    };
    const weights = pool.map((p) => {
      const skill = ((p.finishing || 50) + (p.offTheBall || 50)) / 2;
      return Math.max(1, skill / 10) * (fwdBias[p.position] || 1);
    });
    const total = weights.reduce((s, w) => s + w, 0);
    let r = Math.random() * total;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  _dateMinusDays(iso, days) {
    try {
      const d = new Date(iso);
      d.setDate(d.getDate() - days);
      return d.toISOString().slice(0, 10);
    } catch (e) {
      return iso;
    }
  }

  // Season-end youth intake + auto-promotion of stand-outs. Run
  // alongside _runSeasonProgression so academy rosters refresh each
  // season — promote players who are ≥19 and rated ≥ 65, then
  // back-fill with a new 15-16yo intake.
  _runYouthSeasonRollover(league) {
    if (!Array.isArray(league)) return;
    const userClub = league.find((c) => c.isUserClub) || null;
    const promoted = []; // { name, flag, oldOvr, age } — for user bulletin
    const intake = []; // { name, flag, age, potential }
    for (const club of league) {
      this._ensureYouthSquad(club);
      const yp = club.youthPlayers || [];
      // Auto-promote: aged out of academy + ready to contribute.
      const stayers = [];
      for (const p of yp) {
        const age = p.age || 17;
        const ovr = p.overall || 50;
        // 19yo with OVR ≥ 65 → auto-promote into senior squad.
        // 20yo regardless → promoted (academies don't keep adults).
        if ((age >= 19 && ovr >= 65) || age >= 20) {
          club.players = club.players || [];
          club.players.push(p);
          if (club.isUserClub) {
            promoted.push({
              name: p.name,
              flag: p.flag,
              age,
              ovr,
            });
          }
        } else {
          stayers.push(p);
        }
      }
      // New intake — refill to the academy target. New recruits
      // start at 15-16, low OVR, high potential.
      const target = Team.youthSquadSize(club.reputation || 3);
      const clubSeeds = Team.seedsForClub(
        club.homeNation?.code || club.country || null,
        club.seeds || null,
      );
      const positions = [
        "GK",
        "CB",
        "CB",
        "LB",
        "RB",
        "CDM",
        "CM",
        "CM",
        "CAM",
        "LM",
        "RM",
        "ST",
        "CF",
        "LW",
        "RW",
      ];
      const needed = Math.max(0, target - stayers.length);
      for (let i = 0; i < needed; i++) {
        const pos = positions[Math.floor(Math.random() * positions.length)];
        const seedKey = Team.positionSeedKey(pos);
        const seedLevel = clubSeeds[seedKey] || "professional";
        const sq =
          Team.SEED_QUALITY[seedLevel] || Team.SEED_QUALITY.professional;
        const fresh = Team.createYouthPlayer(stayers.length + i, club.jerseyColor || "#888888", {
          position: pos,
          nation: club.homeNation,
          qualityShift: sq.median,
          age: 15 + Math.floor(Math.random() * 2),
        });
        stayers.push(fresh);
        if (club.isUserClub) {
          intake.push({
            name: fresh.name,
            flag: fresh.flag,
            age: fresh.age,
            potential: fresh.potential,
          });
        }
      }
      club.youthPlayers = stayers;
    }

    // User bulletin summarising promotions + intake.
    if (userClub && (promoted.length || intake.length)) {
      const lines = [];
      if (promoted.length) {
        const sample = promoted
          .map((p) => `${p.flag || ""} ${p.name} (${p.age}, OVR ${p.ovr})`)
          .slice(0, 6)
          .join(" · ");
        lines.push(`<b>Promoted (${promoted.length}):</b> ${sample}`);
      }
      if (intake.length) {
        const sample = intake
          .map((p) => `${p.flag || ""} ${p.name} (${p.age}, PA ${p.potential})`)
          .slice(0, 6)
          .join(" · ");
        lines.push(`<b>Intake (${intake.length}):</b> ${sample}`);
      }
      const bulletin = {
        id: "youth_season_" + Date.now(),
        category: "media",
        icon: "🎓",
        scope: "info",
        eventType: "youthSeason",
        player: null,
        headline: "Academy report · season summary",
        body: lines.join("<br>"),
      };
      if (!this.eventQueue) this.eventQueue = [];
      this.eventQueue.push({ type: "social", event: bulletin });
    }
  }

  // Move a player from the youth pool into the senior squad.
  // Default contract assigned via _ensureSquadContracts. Used by
  // the squad-detail "Promote" button on user-club youth.
  _promoteFromYouth(playerId) {
    if (!this.playerTeam) return false;
    const yp = this.playerTeam.youthPlayers || [];
    const idx = yp.findIndex((p) => p.id === playerId);
    if (idx < 0) return false;
    const [player] = yp.splice(idx, 1);
    this.playerTeam.players = this.playerTeam.players || [];
    player.number = this._pickAvailableSquadNumber(player, this.playerTeam.players);
    this.playerTeam.players.push(player);
    this.playerTeam.bench = (this.playerTeam.bench || []).filter(
      (p) => p.id !== player.id,
    );
    this.playerTeam.bench.push(player);
    // New contract on promotion — fresh senior terms.
    this._ensureSquadContracts(this.playerTeam);
    // Persist to both stores.
    try {
      GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
    } catch (e) {}
    this._syncUserClubInLeague();
    return true;
  }

  // Move a senior player into the youth pool. The user spec
  // allows demoting "even old player" — no age gate. Strips
  // contract since youth aren't on senior wages.
  _demoteToYouth(playerId) {
    if (!this.playerTeam) return false;
    const players = this.playerTeam.players || [];
    const idx = players.findIndex((p) => p.id === playerId);
    if (idx < 0) return false;
    const [player] = players.splice(idx, 1);
    delete player.contract;
    delete player.transferListed;
    player.number = null;
    // Remove from onField/bench if present so the formation re-picks.
    this.playerTeam.onField = (this.playerTeam.onField || []).filter(
      (p) => p.id !== playerId,
    );
    this.playerTeam.bench = (this.playerTeam.bench || []).filter(
      (p) => p.id !== playerId,
    );
    this.playerTeam.youthPlayers = this.playerTeam.youthPlayers || [];
    this.playerTeam.youthPlayers.push(player);
    try {
      GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
    } catch (e) {}
    this._syncUserClubInLeague();
    return true;
  }

  _pickAvailableSquadNumber(player, squad) {
    const taken = new Set(
      (squad || [])
        .filter((p) => p && p.id !== player?.id)
        .map((p) => p.number)
        .filter((n) => n != null),
    );
    if (player?.position === "GK" && !taken.has(1)) return 1;
    const pool = [];
    for (let n = 2; n <= 99; n++) {
      if (!taken.has(n)) pool.push(n);
    }
    if (!pool.length) return null;
    const totalWeight = pool.reduce((sum, n) => sum + (n <= 23 ? 4 : 1), 0);
    let roll = Math.random() * totalWeight;
    for (const n of pool) {
      roll -= n <= 23 ? 4 : 1;
      if (roll <= 0) return n;
    }
    return pool[0];
  }

  _applySeniorTransferListed(playerId, fee) {
    if (!this.playerTeam || typeof GameStorage === "undefined") return false;
    const player = (this.playerTeam.players || []).find((p) => p.id === playerId);
    if (!player) return false;
    if (!Number.isFinite(fee) || fee <= 0) {
      return false;
    }
    player.transferListed = {
      status: "listed",
      askingPrice: Math.max(100_000, Math.round(fee / 25_000) * 25_000),
      listedDate:
        GameStorage.loadCurrentDate?.() || new Date().toISOString().slice(0, 10),
      reason: "manager-listed",
    };
    try {
      GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
    } catch (e) {}
    this._syncUserClubInLeague();
    return true;
  }

  _openTransferListDialog(playerId, onDone = null) {
    if (!this.playerTeam || typeof GameStorage === "undefined") return;
    const player = (this.playerTeam.players || []).find((p) => p.id === playerId);
    if (!player) return;
    const estimate = this._estimatePlayerValue(player);
    const current = player.transferListed?.askingPrice || estimate;
    let modal = document.getElementById("transferListModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "transferListModal";
      modal.className = "modal-overlay";
      document.body.appendChild(modal);
    }
    const ovr = Math.round(player.overall || this.calculateOverall(player) || 60);
    modal.innerHTML = `
      <div class="modal-card tl-dialog" role="dialog" aria-modal="true" aria-labelledby="tlDialogTitle">
        <div class="modal-head">
          <span id="tlDialogTitle">Transfer List Player</span>
          <button class="modal-close" aria-label="Close">×</button>
        </div>
        <div class="modal-body">
          <div class="ch-contract-meta">
            <div>
              <div class="cm-name">${player.flag ? player.flag + " " : ""}${player.name}</div>
              <div class="cm-sub">${this._positionDisplay(player)} · Age ${player.age || "—"} · OVR ${ovr}</div>
              <div class="cm-sub">Estimated value <b style="color:#FFD700;">£${this._fmtMoney(estimate)}</b></div>
            </div>
          </div>
          <label class="tl-field" for="tlAskingPrice">
            <span>Asking price</span>
            <input id="tlAskingPrice" type="text" inputmode="numeric" value="${Math.round(current).toLocaleString()}" autocomplete="off">
          </label>
          <div class="tl-error" id="tlError" aria-live="polite"></div>
          <div class="ch-contract-actions">
            <button type="button" class="ch-cta-btn ch-cta-secondary" id="tlCancelBtn">Cancel</button>
            <button type="button" class="ch-cta-btn" id="tlConfirmBtn">List Player</button>
          </div>
        </div>
      </div>`;
    const close = () => {
      modal.classList.remove("active");
      modal.setAttribute("aria-hidden", "true");
    };
    const input = modal.querySelector("#tlAskingPrice");
    const error = modal.querySelector("#tlError");
    const parseFee = () =>
      parseInt(String(input?.value || "").replace(/[^\d]/g, ""), 10);
    const formatInput = () => {
      const fee = parseFee();
      if (Number.isFinite(fee)) input.value = fee.toLocaleString();
    };
    modal.querySelector(".modal-close")?.addEventListener("click", close);
    modal.querySelector("#tlCancelBtn")?.addEventListener("click", close);
    modal.onclick = (e) => {
      if (e.target === modal) close();
    };
    input?.addEventListener("blur", formatInput);
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") modal.querySelector("#tlConfirmBtn")?.click();
      if (e.key === "Escape") close();
    });
    modal.querySelector("#tlConfirmBtn")?.addEventListener("click", () => {
      const fee = parseFee();
      if (!Number.isFinite(fee) || fee <= 0) {
        if (error) error.textContent = "Enter a valid asking price.";
        input?.focus();
        return;
      }
      if (this._applySeniorTransferListed(playerId, fee)) {
        close();
        onDone?.();
      }
    });
    modal.classList.add("active");
    modal.setAttribute("aria-hidden", "false");
    setTimeout(() => {
      input?.focus();
      input?.select();
    }, 0);
  }

  _clearSeniorTransferListed(playerId) {
    if (!this.playerTeam) return false;
    const player = (this.playerTeam.players || []).find((p) => p.id === playerId);
    if (!player?.transferListed) return false;
    delete player.transferListed;
    try {
      GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
    } catch (e) {}
    this._syncUserClubInLeague();
    return true;
  }

  _releaseSeverance(player) {
    if (!player) return 0;
    const c = player.contract || {};
    const wage =
      c.wage ?? Team.estimateWage(player, this.playerTeam?.budget || 60);
    let years = c.lengthYears || 1;
    if (c.signedDate && c.lengthYears) {
      try {
        const start = new Date(c.signedDate);
        const end = new Date(start);
        end.setFullYear(end.getFullYear() + c.lengthYears);
        const todayISO =
          typeof GameStorage !== "undefined" && GameStorage.loadCurrentDate
            ? GameStorage.loadCurrentDate()
            : new Date().toISOString().slice(0, 10);
        const today = new Date(todayISO);
        const days = Math.max(0, (end - today) / 86400000);
        years = Math.max(0.25, days / 365);
      } catch (e) {}
    }
    return Math.round(wage * 52 * years * 0.35);
  }

  _releaseSeniorPlayer(playerId) {
    if (this.isRunning || this._inMatch) return false;
    if (!this.playerTeam || typeof GameStorage === "undefined") return false;
    const players = this.playerTeam.players || [];
    if (players.length <= 16) {
      alert("You need at least 16 senior players before releasing anyone.");
      return false;
    }
    const idx = players.findIndex((p) => p.id === playerId);
    if (idx < 0) return false;
    const player = players[idx];
    const severance = this._releaseSeverance(player);
    const ok = confirm(
      `Release ${player.name} from contract?\n\nSeverance: £${this._fmtMoney(severance)}\nThey will become a free agent.`,
    );
    if (!ok) return false;

    players.splice(idx, 1);
    this.playerTeam.onField = (this.playerTeam.onField || []).filter(
      (p) => p.id !== playerId,
    );
    this.playerTeam.bench = (this.playerTeam.bench || []).filter(
      (p) => p.id !== playerId,
    );
    this.playerTeam.startingXI = (this.playerTeam.startingXI || []).filter(
      (p) => p.id !== playerId,
    );

    delete player.contract;
    player.number = null;
    player.isOnField = false;
    player.releasedBy = this.playerTeam.clubName;
    player.releaseDate =
      GameStorage.loadCurrentDate?.() || new Date().toISOString().slice(0, 10);

    const freeAgents = GameStorage.loadFreeAgents?.() || [];
    if (!freeAgents.some((p) => p.id === player.id)) freeAgents.push(player);

    const league = GameStorage.loadLeague?.() || [];
    const userClub = league.find((c) => c.isUserClub);
    if (userClub) {
      userClub.players = this.playerTeam.players;
      userClub.youthPlayers = this.playerTeam.youthPlayers;
      if (userClub.finance) {
        userClub.finance.cash = (userClub.finance.cash || 0) - severance;
        userClub.finance.totals = userClub.finance.totals || {};
        userClub.finance.totals.operations =
          (userClub.finance.totals.operations || 0) + severance;
        if (Array.isArray(userClub.finance.history)) {
          userClub.finance.history.push({
            date: player.releaseDate,
            type: "contract-release",
            amount: -severance,
            note: `${player.name} severance`,
          });
        }
      }
      GameStorage.saveLeague?.(league);
    }
    GameStorage.saveFreeAgents?.(freeAgents);
    GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
    return true;
  }

  _appendOwnSeniorPlayerActions(container, player, opts = {}) {
    if (!container || !player || this.isRunning || this._inMatch) return;
    const inSenior = (this.playerTeam?.players || []).some(
      (p) => p.id === player.id,
    );
    if (!inSenior) return;
    const actionBar = document.createElement("div");
    actionBar.className = "ch-contract-actions";
    actionBar.style.justifyContent = "stretch";

    const demoteBtn = document.createElement("button");
    demoteBtn.className = "ch-cta-btn ch-cta-secondary";
    demoteBtn.type = "button";
    demoteBtn.textContent = "Demote to Youth";
    demoteBtn.addEventListener("click", () => {
      if (this._demoteToYouth(player.id)) {
        this.playerTeam.setupSquad(this.playerFormation);
        opts.onDemote?.();
      }
    });
    actionBar.appendChild(demoteBtn);

    const listBtn = document.createElement("button");
    listBtn.className = "ch-cta-btn ch-cta-secondary";
    listBtn.type = "button";
    const isListed = player.transferListed?.status === "listed";
    listBtn.textContent = isListed
      ? "Remove from Transfer List"
      : `Transfer List · £${this._fmtMoney(this._estimatePlayerValue(player))}`;
    listBtn.addEventListener("click", () => {
      if (isListed) {
        if (this._clearSeniorTransferListed(player.id)) opts.onTransferList?.();
        return;
      }
      this._openTransferListDialog(player.id, () => opts.onTransferList?.());
    });
    actionBar.appendChild(listBtn);

    const releaseBtn = document.createElement("button");
    releaseBtn.className = "ch-cta-btn";
    releaseBtn.type = "button";
    releaseBtn.style.background = "linear-gradient(180deg, #9B2222 0%, #6F1717 100%)";
    releaseBtn.style.color = "#fff";
    releaseBtn.textContent = `Release · £${this._fmtMoney(this._releaseSeverance(player))}`;
    releaseBtn.addEventListener("click", () => {
      if (this._releaseSeniorPlayer(player.id)) {
        this.playerTeam.setupSquad(this.playerFormation);
        opts.onRelease?.();
      }
    });
    actionBar.appendChild(releaseBtn);

    container.appendChild(actionBar);
  }

  // Keep the league-stored user club in sync with the in-memory
  // playerTeam after a promote/demote. The league JSON is what
  // CPU clubs see when scouting — we want the youth pool to
  // reflect what the manager intended.
  _syncUserClubInLeague() {
    if (typeof GameStorage === "undefined" || !this.playerTeam) return;
    try {
      const lg = GameStorage.loadLeague();
      const uc = lg?.find?.((c) => c.isUserClub);
      if (!uc) return;
      uc.players = this.playerTeam.players;
      uc.youthPlayers = this.playerTeam.youthPlayers;
      GameStorage.saveLeague(lg);
    } catch (e) {}
  }

  // Per-club finance tick for one match-day cycle. Adds match-day
  // tickets (if home) + sponsorship for the elapsed period, deducts
  // wages + ops. Updates totals and (for the user club) appends a
  // history line for each non-zero entry.
  _tickClubFinance(club, today, ctx) {
    if (!club?.finance) return;
    const fin = club.finance;
    let days = 7;
    if (fin.lastTickDate) {
      try {
        const ms = new Date(today) - new Date(fin.lastTickDate);
        days = Math.max(1, Math.round(ms / 86400000));
      } catch (e) {}
    }
    const weeks = days / 7;
    const isHome = !!ctx?.isHome;
    const rank = ctx?.rank;
    const size = ctx?.size;

    const tickets = isHome ? this._matchDayTicketIncome(club, rank, size) : 0;
    const sponsorship = Math.round(
      this._weeklySponsorshipIncome(club, rank, size) * weeks,
    );
    const wages = Math.round(this._weeklyWageBill(club) * weeks);
    const ops = Math.round(this._weeklyOperationsCost(club) * weeks);

    fin.cash += tickets + sponsorship - wages - ops;
    fin.lastTickDate = today;
    fin.totals.tickets = (fin.totals.tickets || 0) + tickets;
    fin.totals.sponsorship = (fin.totals.sponsorship || 0) + sponsorship;
    fin.totals.wages = (fin.totals.wages || 0) + wages;
    fin.totals.operations = (fin.totals.operations || 0) + ops;

    // Only the user club keeps a per-entry history (CPU history would
    // bloat localStorage with hundreds of entries per season).
    if (Array.isArray(fin.history)) {
      const push = (type, amount, note) =>
        fin.history.push({ date: today, type, amount, note });
      if (tickets)
        push("tickets", tickets, `Match-day vs ${ctx?.opponent || "—"}`);
      if (sponsorship)
        push(
          "sponsorship",
          sponsorship,
          `${Math.round(weeks * 10) / 10}wk sponsorship`,
        );
      if (wages)
        push("wages", -wages, `${Math.round(weeks * 10) / 10}wk wages bill`);
      if (ops)
        push("operations", -ops, `${Math.round(weeks * 10) / 10}wk operations`);
      if (fin.history.length > 50) fin.history = fin.history.slice(-50);
    }
  }

  // Detect "every fixture is played" — used as the season-end signal
  // for prize money distribution. Returns false if fixtures are
  // missing/malformed so we never double-distribute on edge cases.
  _isSeasonComplete() {
    if (typeof GameStorage === "undefined") return false;
    const fixtures = GameStorage.loadFixtures?.();
    if (!Array.isArray(fixtures) || !fixtures.length) return false;
    // Guard against double-distribution by tracking last season's
    // end on the storage key. If this season has already been paid,
    // skip — otherwise mark it as the next call's blocker.
    const allPlayed = fixtures.every((round) =>
      (round.matches || []).every((m) => m.played),
    );
    if (!allPlayed) return false;
    // Use the date of the last match as the season key.
    const lastRound = fixtures[fixtures.length - 1];
    const seasonKey = lastRound?.date || lastRound?.round || "unknown";
    const paidKey = this._lastPaidSeason;
    if (paidKey === seasonKey) return false;
    this._lastPaidSeason = seasonKey;
    return true;
  }

  // Season-end prize money + TV money distribution. Top-of-table
  // takes the lion's share; mid-table gets modest payouts; bottom
  // clubs at least bank something so they aren't insta-broke.
  // Scales with league size so a 10-club league pays out less in
  // aggregate than a 20-club league.
  _distributeSeasonEndMoney(league, sorted, today) {
    if (!Array.isArray(sorted) || !sorted.length) return;
    const size = sorted.length;
    // Top-of-table anchor: champion gets ~£10M prize + ~£15M TV.
    // Decays linearly to ~£1M / ~£3M for last place.
    sorted.forEach((c, idx) => {
      const club = league.find((x) => x.clubName === c.clubName);
      if (!club?.finance) return;
      const rank = idx + 1;
      const tier = 1 - (rank - 1) / Math.max(1, size - 1); // 1.0 at top → 0 at bottom
      const prize = Math.round(1_000_000 + tier * 9_000_000);
      const tv = Math.round(3_000_000 + tier * 12_000_000);
      club.finance.cash += prize + tv;
      club.finance.totals.prize = (club.finance.totals.prize || 0) + prize;
      club.finance.totals.tv = (club.finance.totals.tv || 0) + tv;
      if (Array.isArray(club.finance.history)) {
        club.finance.history.push({
          date: today,
          type: "prize",
          amount: prize,
          note: `Prize money · finished ${rank}/${size}`,
        });
        club.finance.history.push({
          date: today,
          type: "tv",
          amount: tv,
          note: `TV revenue · finished ${rank}/${size}`,
        });
        if (club.finance.history.length > 50)
          club.finance.history = club.finance.history.slice(-50);
      }
    });
  }

  // Force-sell hook for CPU clubs in deep red. Triggers when cash is
  // negative and the projected annual cashflow can't claw out by the
  // end of next season. The club sells its top earner (highest wage)
  // into the free-agent pool to clear that wage from the books and
  // claw back something approximating a transfer fee.
  _handleBankruptCpuClubs(league) {
    if (!Array.isArray(league)) return;
    const freeAgents =
      typeof GameStorage !== "undefined" ? GameStorage.loadFreeAgents() : [];
    if (!Array.isArray(freeAgents)) return;
    let touched = false;
    for (const club of league) {
      if (club.isUserClub) continue;
      const fin = club.finance;
      if (!fin) continue;
      if (fin.cash >= 0) continue;
      const annual = this._clubProjectedAnnualCashflow(club);
      // Already on track to recover within a season → leave alone.
      if (fin.cash + annual >= 0) continue;
      const players = club.players || [];
      if (players.length <= 12) continue; // skip if roster already minimal
      // Top earner; tiebreak by overall (higher OVR sells first).
      let victim = null;
      for (const p of players) {
        const w = p.contract?.wage ?? Team.estimateWage(p, club.budget || 60);
        const score = w * 100 + (p.overall || 0);
        if (!victim || score > victim._score) victim = { ...p, _score: score };
      }
      if (!victim) continue;
      // Pull the canonical reference (not the cloned _score copy).
      const idx = players.findIndex((p) => p.id === victim.id);
      if (idx < 0) continue;
      const [sold] = players.splice(idx, 1);
      // Fire-sale fee: ~½ year of their wage capitalised. Cleans up
      // contract on the way out.
      const fee = Math.round(
        (sold.contract?.wage ?? Team.estimateWage(sold, club.budget || 60)) *
          26,
      );
      delete sold.contract;
      freeAgents.push(sold);
      fin.cash += fee;
      fin.totals.sales = (fin.totals.sales || 0) + fee;
      touched = true;
    }
    if (touched && typeof GameStorage !== "undefined") {
      GameStorage.saveFreeAgents(freeAgents);
    }
  }

  // ─── Inter-club transfer market (Phase 3a) ───────────────────
  // Player transfer fee estimate. CM 03/04's value model is a
  // power curve on CA + position-aware bumps + age + contract
  // remaining. We approximate with:
  //   base   = ((OVR-40)/50)^3.5 × £30M
  //   age    = ×1.3 (<24), ×1.0 (24-29), ×0.6 (30-32), ×0.3 (33+)
  //   PA     = ×(1 + max(0, gap-10) × 0.03)  ; high-PA youngsters worth more
  //   ctr    = ×0.5 (<1y left), ×0.8 (<2y left), ×1.0 (otherwise)
  // Floor £100k so even reserves carry a token fee.
  _estimatePlayerValue(player) {
    if (!player) return 100_000;
    const ovr = Math.round(player.overall || 60);
    const norm = Math.max(0, (ovr - 40) / 50);
    let base = Math.pow(norm, 3.5) * 30_000_000;
    const age = player.age || 25;
    let ageMult = 1.0;
    if (age < 24) ageMult = 1.3;
    else if (age <= 29) ageMult = 1.0;
    else if (age <= 32) ageMult = 0.6;
    else ageMult = 0.3;
    const pa = Math.round(player.potential || ovr);
    const gap = Math.max(0, pa - ovr);
    const paMult = 1 + Math.max(0, gap - 10) * 0.03;
    const yearsLeft = player.contract?.lengthYears || 3;
    let ctrMult = 1.0;
    if (yearsLeft < 1) ctrMult = 0.5;
    else if (yearsLeft < 2) ctrMult = 0.8;
    const value = Math.round(base * ageMult * paMult * ctrMult);
    return Math.max(100_000, value);
  }

  // Does the selling club accept this bid? Compared against the
  // player's estimated value, with a depth-driven asking-price
  // multiplier — clubs over-stocked at the player's position
  // sell cheaper, thin squads hold out for more. Age tilt: older
  // players are easier to offload (selling club happy to clear
  // wages off the books).
  _sellerAcceptsBid(seller, player, fee) {
    if (player?.transferListed?.status === "listed") {
      const asking = Math.round(
        player.transferListed.askingPrice || this._estimatePlayerValue(player),
      );
      return fee >= Math.round(asking * 0.9);
    }
    const value = this._estimatePlayerValue(player);
    const sameDepth = (seller?.players || []).filter(
      (p) => p.position === player.position,
    ).length;
    let askMult = sameDepth >= 4 ? 1.0 : sameDepth >= 3 ? 1.2 : 1.5;
    if ((player.age || 0) >= 30) askMult *= 0.8;
    // Random softener so the same fee doesn't always succeed/fail.
    askMult *= 0.95 + Math.random() * 0.1;
    return fee >= Math.round(value * askMult);
  }

  // Run K random bid attempts between CPU clubs. Each attempt picks
  // a random buyer + a random seller + a random target player, then
  // walks the full chain: cpuConsidersFreeAgent (positional need
  // and quality band) → affordability gate → personal terms (rep
  // gap + wage satisfaction) → seller's fee gate. If every step
  // succeeds, the transfer executes and a bulletin is queued.
  _simulateInterClubTransfers(league) {
    if (!Array.isArray(league)) return;
    const cpuClubs = league.filter((c) => !c.isUserClub);
    if (cpuClubs.length < 2) return;
    const bulletins = [];

    // ~5 attempts per match-day cycle. Most won't go through (the
    // valuation/gate stack is intentionally strict), so a small
    // number of completions per week is realistic.
    const NUM_ATTEMPTS = 5;
    for (let i = 0; i < NUM_ATTEMPTS; i++) {
      const buyer = cpuClubs[Math.floor(Math.random() * cpuClubs.length)];
      const sellers = cpuClubs.filter((c) => c !== buyer);
      if (!sellers.length) continue;
      const seller = sellers[Math.floor(Math.random() * sellers.length)];
      const sellerSquad = seller.players || [];
      if (sellerSquad.length <= 14) continue; // don't strip thin rosters
      const target =
        sellerSquad[Math.floor(Math.random() * sellerSquad.length)];
      if (!target) continue;

      // Buyer must have positional need + quality fit.
      if (!Team.cpuConsidersFreeAgent(target, buyer)) continue;

      // Build candidate offer — fee from valuation, fresh contract
      // tracking buyer's wage scale.
      const fee = this._estimatePlayerValue(target);
      const wage = Team.estimateWage(target, buyer.budget || 60);
      const terms = {
        wage,
        lengthYears: target.age >= 30 ? 2 : 3,
        signOnFee: Math.round(fee * 0.08),
        yearlyRise: 5,
      };

      // Affordability — buyer must fund the WHOLE deal (fee +
      // sign-on + lifetime wages). Phase 1's gate handles the
      // sign-on + wage piece; layer the fee in here.
      const gatedTerms = {
        ...terms,
        signOnFee: terms.signOnFee + fee,
      };
      if (!this._clubCanAffordOffer(buyer, gatedTerms).ok) continue;

      // Player accepts personal terms (rep gap + wage satisfaction).
      const demanded = this._playerDemandedWage(target, buyer.budget || 60);
      const evalRes = this._evaluateContractOffer(
        target,
        terms,
        demanded,
        buyer,
      );
      if (evalRes.outcome !== "accepted") continue;

      // Selling club's last word — accept this fee?
      if (!this._sellerAcceptsBid(seller, target, fee)) continue;

      // Execute the transfer + bank money on both sides.
      if (this._executeInterClubTransfer(buyer, seller, target, fee, terms)) {
        bulletins.push(this._buildInterClubTransferBulletin(target, buyer, seller, fee, terms));
      }
    }

    // Push up to 3 newsworthy bulletins; cap to keep the news feed
    // readable when several stars move in one tick.
    if (bulletins.length) {
      if (!this.eventQueue) this.eventQueue = [];
      bulletins
        .sort((a, b) => (b._newsRank || 0) - (a._newsRank || 0))
        .slice(0, 3)
        .forEach((b) =>
          this.eventQueue.push({ type: "social", event: b }),
        );
    }
  }

  // Move the player + bank the fee on both sides. Buyer pays fee +
  // sign-on, seller receives fee. Contract is renewed for the new
  // club. Returns true on success.
  _executeInterClubTransfer(buyer, seller, player, fee, terms) {
    const sellerPlayers = seller.players || [];
    const idx = sellerPlayers.findIndex((p) => p.id === player.id);
    if (idx < 0) return false;
    sellerPlayers.splice(idx, 1);
    const today =
      GameStorage.loadCurrentDate?.() || new Date().toISOString().slice(0, 10);
    player.contract = {
      wage: terms.wage,
      lengthYears: terms.lengthYears,
      signOnFee: terms.signOnFee,
      yearlyRise: terms.yearlyRise,
      signedDate: today,
    };
    delete player.transferListed;
    // Take a free shirt number (lowest unused 1-30, else 30+).
    const taken = new Set(
      (buyer.players || []).map((p) => p.number).filter((n) => n != null),
    );
    let num = 1;
    while (taken.has(num) && num < 99) num++;
    player.number = num;
    (buyer.players = buyer.players || []).push(player);

    if (buyer.finance) {
      buyer.finance.cash -= fee + (terms.signOnFee || 0);
      buyer.finance.totals.purchases =
        (buyer.finance.totals.purchases || 0) + fee + (terms.signOnFee || 0);
    }
    if (seller.finance) {
      seller.finance.cash += fee;
      seller.finance.totals.sales = (seller.finance.totals.sales || 0) + fee;
    }
    return true;
  }

  // Bulletin for an inter-club transfer. Different shape from the
  // free-agent variant — surfaces fee + selling club + receiving
  // club so the news reads like a real transfer story.
  _buildInterClubTransferBulletin(player, buyer, seller, fee, terms) {
    const flag = player.flag ? player.flag + " " : "";
    const ovr = Math.round(player.overall || 0);
    const isStar = ovr >= 78;
    const newsworthy =
      isStar || (buyer.reputation || 3) >= 4 || (seller.reputation || 3) >= 4;
    const feeStr = this._fmtMoney(fee);
    const tag = isStar
      ? "Marquee deal"
      : (buyer.reputation || 3) >= 4
        ? "Top-flight move"
        : "League transfer";
    return {
      id: "icxfer_" + player.id + "_" + Date.now(),
      category: "media",
      icon: isStar ? "⭐" : "🔁",
      scope: "info",
      eventType: "transferRumor",
      player,
      clubs: [
        { name: seller.clubName },
        { name: buyer.clubName },
      ],
      _newsRank: (isStar ? 100 : 0) + (newsworthy ? 30 : 0) + Math.max(0, ovr - 60),
      headline: `${flag}${player.name} (OVR ${ovr}) ${seller.clubName} → ${buyer.clubName} · £${feeStr}`,
      body:
        `<b>${tag}.</b> ${buyer.clubName} have completed the signing of ` +
        `${player.name} from ${seller.clubName} for <b>£${feeStr}</b> on a ` +
        `<b>${terms.lengthYears}-year</b> deal worth ` +
        `<b>£${(terms.wage || 0).toLocaleString()}/wk</b>.`,
    };
  }

  // Decrement injury (by days elapsed) and suspension (by 1
  // match) for every player on every club roster — including
  // the user's own squad. Clears the field when remaining ≤ 0.
  // Runs once per match-day cycle and once per Next-Week
  // calendar advance.
  //
  // Both `loadLeague().user.players` and `this.playerTeam.players`
  // need ticking because, once persisted, they live in separate
  // localStorage keys and lose reference-sharing. Skipping one
  // means injuries persist forever on the squad the user
  // actually looks at.
  _tickPlayerStatuses() {
    if (typeof GameStorage === "undefined") return;
    const today = GameStorage.loadCurrentDate?.() || null;

    const tick = (p) => {
      let changed = false;
      if (p.injury) {
        let days = 7;
        if (today && p.injury.startDate) {
          try {
            const ms = new Date(today) - new Date(p.injury.startDate);
            const elapsed = Math.max(0, Math.round(ms / 86400000));
            days = Math.max(1, elapsed - (p.injury._lastElapsed || 0));
            p.injury._lastElapsed = elapsed;
          } catch (e) {}
        }
        p.injury.daysRemaining = Math.max(
          0,
          (p.injury.daysRemaining || 0) - days,
        );
        if (p.injury.daysRemaining <= 0) p.injury = null;
        changed = true;
      }
      if (p.suspension && (p.suspension.matchesRemaining || 0) > 0) {
        p.suspension.matchesRemaining -= 1;
        if (p.suspension.matchesRemaining <= 0) p.suspension = null;
        changed = true;
      }
      return changed;
    };

    // Tick the league (every club's roster, including the
    // user club's mirror entry).
    let leagueChanged = false;
    const league = GameStorage.loadLeague();
    if (Array.isArray(league)) {
      for (const club of league) {
        for (const p of club.players || []) {
          if (tick(p)) leagueChanged = true;
        }
      }
      if (leagueChanged) GameStorage.saveLeague(league);
    }

    // Tick the in-memory user squad and persist so the Tactic
    // / Squad views read the decremented values immediately.
    // These are separate from `league.user.players` post-load.
    let teamChanged = false;
    (this.playerTeam?.players || []).forEach((p) => {
      if (tick(p)) teamChanged = true;
    });
    if (teamChanged && this.playerTeam) {
      try {
        GameStorage.savePlayerTeam(this.playerTeam.serialize());
      } catch (e) {}
    }
  }

  // Intrinsic wage demand for a player — what they think they're
  // worth, before any offering club's perspective. Used both by
  // the user-facing offer form and by the CPU bidding simulator
  // so all offers are evaluated against the same yardstick.
  _playerDemandedWage(player, refBudget) {
    const budget = refBudget || this.playerTeam?.budget || 60;
    const base = Team.estimateWage(player, budget);
    let mult = 1.0;
    if (typeof PlayerPersonality !== "undefined" && player.personality) {
      const ev = PlayerPersonality.evaluateWageNegotiation?.(
        player,
        player.personality,
        budget,
      );
      mult = ev?.demandMultiplier || 1.0;
    }
    return Math.round((base * mult) / 100) * 100;
  }

  // ─── Free-agent market simulator (Tier 3 — full CPU bidding) ─
  // Called once per match-day calendar advance from
  // _fastForwardToMatch. Every CPU club scouts the free-agent pool;
  // those willing to bid put forward terms. For each player, the
  // best accepted bid (highest wage satisfaction) wins. If the
  // user has a pending offer that the player would prefer, the
  // user keeps it; otherwise the CPU signs and the user gets a
  // poach bulletin queued for the next news cycle.
  // Play every international fixture whose date ≤ the new
  // calendar position. Updates NT records (W/D/L, GF/GA, Elo
  // rating, recentResults) + bumps caps + intlGoals on the
  // selected XI / scorers. If the season's last NT window is
  // already played, lazily schedules the next season so the
  // calendar never runs dry.
  _simulateDueIntlFixtures(currentISO) {
    if (typeof IntlEngine === "undefined" || typeof GameStorage === "undefined")
      return;
    let nts = GameStorage.loadNationalTeams();
    let fixtures = GameStorage.loadIntlFixtures();
    if (!nts?.length || !fixtures?.length) return;

    // Lazy season rollover: if every window is in the past + all
    // played, generate the next year's calendar.
    const allDone = fixtures.every(
      (w) => w.date <= currentISO && (w.matches || []).every((m) => m.played),
    );
    if (allDone) {
      const newFixtures = IntlEngine.scheduleSeason(nts, currentISO);
      fixtures = newFixtures;
    }

    const league = GameStorage.loadLeague() || [];
    const worldClubs = GameStorage.loadWorldClubs() || [];
    const freeAgents = GameStorage.loadFreeAgents() || [];
    const pool = IntlEngine.flattenPool({ league, worldClubs, freeAgents });
    const ntsByCode = new Map(nts.map((n) => [n.code, n]));

    const summary = IntlEngine.simulateDueFixtures(
      fixtures,
      ntsByCode,
      pool,
      currentISO,
    );
    if (summary.played > 0) {
      GameStorage.saveNationalTeams(nts);
      GameStorage.saveIntlFixtures(fixtures);
      // Caps/goals were mutated on the same player objects
      // that live inside league + worldClubs + freeAgents,
      // so we re-persist those containers.
      GameStorage.saveLeague(league);
      GameStorage.saveWorldClubs(worldClubs);
      GameStorage.saveFreeAgents(freeAgents);
      console.log(`Int'l matches simulated: ${summary.played}`);
    }
  }

  _simulateFreeAgentMarket() {
    if (typeof GameStorage === "undefined") return;
    const freeAgents = GameStorage.loadFreeAgents();
    const league = GameStorage.loadLeague();
    if (!Array.isArray(freeAgents) || !freeAgents.length) return;
    if (!Array.isArray(league) || !league.length) return;
    // Ensure every club has live finance before the CPU bidding
    // checks affordability — older saves only had user-club finance,
    // so without this every CPU bid would fall back to the static
    // `budget × 1M` proxy and ignore CPU cashflow.
    this._initialiseClubFinance(league);

    const cpuClubs = league.filter((c) => !c.isUserClub);
    const pending = GameStorage.loadPendingOffers();
    const bulletins = [];
    const signedIds = new Set();

    for (const player of freeAgents) {
      if (signedIds.has(player.id)) continue;

      // Intrinsic demanded wage — same for every offer evaluation.
      const demanded = this._playerDemandedWage(
        player,
        this.playerTeam?.budget || 60,
      );

      // Collect CPU bids that the player would accept.
      const cpuBids = [];
      for (const club of cpuClubs) {
        if (!Team.cpuConsidersFreeAgent(player, club)) continue;
        const terms = Team.cpuOfferTermsForFreeAgent(player, club);
        // Phase 1: gate CPU bids by affordability so a CPU club can't
        // sign a player it can't pay for. _evaluateContractOffer also
        // applies the reputation-gap refusal (gap ≥ 2 → flat reject),
        // so stars naturally turn down small clubs.
        if (!this._clubCanAffordOffer(club, terms).ok) continue;
        const res = this._evaluateContractOffer(
          player,
          terms,
          demanded,
          club,
        );
        if (res.outcome === "accepted") {
          // Satisfaction: effective weekly wage vs. demanded.
          const signOnPerWk =
            terms.signOnFee / Math.max(1, terms.lengthYears * 52);
          const eff =
            (terms.wage + signOnPerWk) * (1 + (terms.yearlyRise / 100) * 0.5);
          cpuBids.push({ club, terms, sat: eff / demanded });
        }
      }
      if (!cpuBids.length) continue;
      cpuBids.sort((a, b) => b.sat - a.sat);
      const best = cpuBids[0];

      // User's pending offer satisfaction — if the player
      // already prefers the user's deal, leave the offer alone.
      const userOffer = pending.find((o) => o.playerId === player.id);
      if (userOffer && userOffer.outcome === "accepted") {
        const u = userOffer.terms;
        const signOnPerWk = u.signOnFee / Math.max(1, u.lengthYears * 52);
        const eff = (u.wage + signOnPerWk) * (1 + (u.yearlyRise / 100) * 0.5);
        const userSat = eff / Math.max(1, userOffer.demandedWage);
        if (userSat >= best.sat) continue; // user wins, no poach
      }

      // CPU wins — player signs with `best.club`.
      signedIds.add(player.id);
      this._signFreeAgentToClub(player, best.club, best.terms, league);
      // Bulletin if the user was in the running.
      if (userOffer) {
        bulletins.push(
          this._buildFreeAgentPoachBulletin(
            player,
            best.club,
            best.terms,
            userOffer,
          ),
        );
        // Clear the pending offer — the player is gone.
        const idx = pending.findIndex((o) => o.playerId === player.id);
        if (idx >= 0) pending.splice(idx, 1);
      } else if (this._isNewsworthyTransfer(player, best.club)) {
        // Same-league signing of a notable player, or any signing by
        // a famous club, gets a Bulletin even when the user wasn't
        // bidding — keeps the transfer market feeling alive.
        bulletins.push(
          this._buildTransferBulletin(player, best.club, best.terms),
        );
      }
    }

    // Cap newsworthy (non-user-poach) bulletins per week so a single
    // active transfer window doesn't drown out other headlines.
    // User-poach bulletins are NOT capped — those are personal news.
    const MAX_NEWS_BULLETINS = 3;
    const userPoach = bulletins.filter((b) => b.id.startsWith("poach_"));
    const newsXfer = bulletins
      .filter((b) => b.id.startsWith("xfer_"))
      .sort((a, b) => (b._newsRank || 0) - (a._newsRank || 0))
      .slice(0, MAX_NEWS_BULLETINS);
    bulletins.length = 0;
    bulletins.push(...userPoach, ...newsXfer);

    if (signedIds.size > 0) {
      GameStorage.saveFreeAgents(
        freeAgents.filter((p) => !signedIds.has(p.id)),
      );
      GameStorage.saveLeague(league);
      GameStorage.savePendingOffers(pending);
    }
    if (bulletins.length) {
      if (!this.eventQueue) this.eventQueue = [];
      // Push to back of queue so user reads them on their next
      // Next-Event click. Each is logged into bulletin history
      // when rendered (via _appendBulletinHistory).
      bulletins.forEach((b) =>
        this.eventQueue.push({ type: "social", event: b }),
      );
    }
  }

  // Move a free agent onto a CPU club's roster + tag with contract
  // terms. Updates the league entry in place; caller persists.
  _signFreeAgentToClub(player, club, terms, league) {
    const target = league.find((c) => c.clubName === club.clubName);
    if (!target) return;
    if (!Array.isArray(target.players)) target.players = [];
    // Take a roster shirt number — lowest unused 1-30, else 30+.
    const taken = new Set(
      target.players.map((p) => p.number).filter((n) => n != null),
    );
    let num = 1;
    while (taken.has(num) && num < 99) num++;
    const signedISO =
      GameStorage.loadCurrentDate() || new Date().toISOString().slice(0, 10);
    const signed = {
      ...player,
      number: num,
      contract: {
        wage: terms.wage,
        lengthYears: terms.lengthYears,
        signOnFee: terms.signOnFee,
        yearlyRise: terms.yearlyRise,
        signedDate: signedISO,
      },
    };
    target.players.push(signed);
  }

  // Construct a "rival signed your target" bulletin event in the
  // same shape SocialEvents.pickWeek would produce, so the existing
  // event queue + render path picks it up unchanged. Uses `media`
  // category (transfer story) and `scope: 'info'` so the morale
  // applier skips it.
  // True when this transfer is worth a Bulletin even though the user
  // wasn't involved. The user's three criteria, OR'd:
  //   1. signing club is in the user's league (always true here —
  //      _simulateFreeAgentMarket only iterates user-league clubs —
  //      so we additionally gate on a quality floor to avoid flooding
  //      the feed with every reserve-tier signing),
  //   2. signing club is "famous" top-tier (reputation ≥ 4),
  //   3. the player himself is a star (overall ≥ 78).
  // Sets `_newsRank` so the per-week cap keeps the best stories.
  _isNewsworthyTransfer(player, club) {
    const ovr = Math.round(player?.overall || 0);
    const rep = club?.reputation || 3;
    const isStar = ovr >= 78;
    const isFamous = rep >= 4;
    const isSolidLeagueSigning = ovr >= 72; // floor for league color
    if (!isStar && !isFamous && !isSolidLeagueSigning) return false;
    player._newsRank =
      (isStar ? 100 : 0) + (isFamous ? 30 : 0) + Math.max(0, ovr - 60);
    return true;
  }

  // Bulletin shape for a transfer the user wasn't part of. Same
  // event-queue contract as _buildFreeAgentPoachBulletin (so the
  // existing render path picks it up unchanged), but uses scope:
  // 'info' to skip the morale applier and a "⭐" icon for stars
  // vs "🔁" for regular moves.
  _buildTransferBulletin(player, signingClub, terms) {
    const flag = player.flag ? player.flag + " " : "";
    const ovr = Math.round(player.overall || 0);
    const isStar = ovr >= 78;
    const wage = (terms?.wage || 0).toLocaleString();
    const len = terms?.lengthYears || 0;
    const tag = isStar
      ? "Marquee signing"
      : (signingClub?.reputation || 3) >= 4
        ? "Top-flight move"
        : "League transfer";
    return {
      id: "xfer_" + player.id + "_" + Date.now(),
      category: "media",
      icon: isStar ? "⭐" : "🔁",
      scope: "info",
      eventType: "transferRumor",
      player,
      clubs: [{ name: signingClub.clubName }],
      _newsRank: player._newsRank || 0,
      headline: `${flag}${player.name} (OVR ${ovr}) signs for ${signingClub.clubName}`,
      body:
        `<b>${tag}.</b> ${signingClub.clubName} have completed the signing of ` +
        `${player.name} on a <b>${len}-year</b> contract worth ` +
        `<b>£${wage}/wk</b>.`,
    };
  }

  _buildFreeAgentPoachBulletin(player, signingClub, cpuTerms, userOffer) {
    const flag = player.flag ? player.flag + " " : "";
    const cw = cpuTerms.wage.toLocaleString();
    const cl = cpuTerms.lengthYears;
    const uw = userOffer?.terms?.wage?.toLocaleString() || "—";
    return {
      id: "poach_" + player.id + "_" + Date.now(),
      category: "media",
      icon: "🔁",
      scope: "info",
      eventType: "transferRumor", // no morale impact on user squad
      player,
      clubs: [{ name: signingClub.clubName }],
      headline: `${flag}${player.name} signs for ${signingClub.clubName}`,
      body:
        `Your contract talks with ${player.name} have collapsed. ` +
        `${signingClub.clubName} have completed a deal worth ` +
        `<b>£${cw}/wk</b> over <b>${cl} year${cl === 1 ? "" : "s"}</b>, ` +
        `which the player chose ahead of your offer of <b>£${uw}/wk</b>.`,
    };
  }

  // True once the in-game date has passed the offer's response date.
  _isOfferDue(offer) {
    if (!offer?.responseDate) return false;
    const now =
      typeof GameStorage !== "undefined" ? GameStorage.loadCurrentDate() : null;
    return !!(now && now >= offer.responseDate);
  }

  // Renders either the "awaiting response" countdown card or the
  // revealed outcome card, depending on whether the response date
  // has arrived. Includes a "Submit another offer" reset button
  // once the response is in.
  _renderPendingOfferState(body, player, offer) {
    const isDue = this._isOfferDue(offer);

    // Log the response to Bulletin History the first time the
    // user sees it as "due". Without this, contract decisions
    // never showed up in the persistent news feed even though
    // they're significant story beats. Persist the flag on
    // the offer record so re-renders / re-opens don't double
    // log.
    if (isDue && !offer._loggedToHistory && offer.response) {
      this._logContractResponseBulletin(player, offer);
      offer._loggedToHistory = true;
      if (typeof GameStorage !== "undefined") {
        const list = GameStorage.loadPendingOffers() || [];
        const idx = list.findIndex((o) => o.playerId === player.id);
        if (idx >= 0) {
          list[idx]._loggedToHistory = true;
          GameStorage.savePendingOffers(list);
        }
      }
    }
    const jersey = this.playerTeam?.jerseyColor || "#888";
    const av =
      typeof AvatarGenerator !== "undefined" && player.avatar
        ? AvatarGenerator.createSVG(player.avatar, 52, jersey)
        : "";
    const ovr = Math.round(player.overall || 60);
    const ovrCls =
      ovr >= 90
        ? "ovr-90"
        : ovr >= 80
          ? "ovr-80"
          : ovr >= 70
            ? "ovr-70"
            : ovr >= 60
              ? "ovr-60"
              : ovr >= 50
                ? "ovr-50"
                : "ovr-40";

    const fmtDate = (iso) => {
      try {
        return this._formatDate(iso);
      } catch {
        return iso;
      }
    };
    const t = offer.terms;
    const termsLine = `£${t.wage.toLocaleString()}/wk · ${t.lengthYears}yr · sign-on £${t.signOnFee.toLocaleString()} · ${t.yearlyRise}%/yr`;

    // Days remaining until the player responds.
    let daysRemaining = 0;
    try {
      const now =
        typeof GameStorage !== "undefined"
          ? GameStorage.loadCurrentDate()
          : null;
      if (now) {
        const ms = new Date(offer.responseDate) - new Date(now);
        daysRemaining = Math.max(0, Math.round(ms / 86400000));
      }
    } catch (e) {}

    // Outcome-specific action button:
    //   accepted        → Sign Player (commits player to user squad)
    //   counter         → Submit revised offer (free-agent path)
    //   fee-counter     → Submit revised bid (inter-club: pre-fill fee)
    //   player-counter  → Submit revised bid (inter-club: pre-fill wage)
    //   player-rejected → Try another bid
    //   rejected        → Try another offer
    const isCounter =
      offer.outcome === "counter" ||
      offer.outcome === "fee-counter" ||
      offer.outcome === "player-counter";
    const actionsBlock =
      offer.outcome === "accepted"
        ? `<div class="ch-contract-actions">
                          <button id="coSignBtn"   class="ch-cta-btn">✓ Sign Player</button>
                          <button id="coWalkBtn"   class="ch-cta-btn ch-cta-secondary">Walk away</button>
                       </div>`
        : isCounter
          ? `<div class="ch-contract-actions">
                          <button id="coResetBtn"  class="ch-cta-btn">Submit revised offer</button>
                          <button id="coWalkBtn"   class="ch-cta-btn ch-cta-secondary">Walk away</button>
                       </div>`
          : `<div class="ch-contract-actions">
                          <button id="coResetBtn"  class="ch-cta-btn">Try another offer</button>
                       </div>`;

    const stateBlock = isDue
      ? `
                        <div class="ch-contract-response ${offer.outcome}">
                            <div class="cr-head">${offer.response.headline}</div>
                            <div class="cr-body">${offer.response.body}</div>
                        </div>
                        ${actionsBlock}`
      : `
                        <div class="ch-contract-response counter">
                            <div class="cr-head">⏳ Offer Sent — Awaiting Response</div>
                            <div class="cr-body">
                                You submitted on <b>${fmtDate(offer.submittedDate)}</b>.
                                ${player.name}'s agent has indicated a response by <b>${fmtDate(offer.responseDate)}</b>
                                (<b>${daysRemaining}</b> day${daysRemaining === 1 ? "" : "s"} from now).
                                Play through fixtures to advance the calendar.
                            </div>
                        </div>`;

    body.innerHTML = `
                    <div class="ch-contract-form">
                        <div class="ch-contract-meta">
                            <div class="cm-avatar">${av}</div>
                            <div>
                                <div class="cm-name player-link" data-player-id="${player.id}">${player.flag ? player.flag + " " : ""}${player.name}</div>
                                <div class="cm-sub">${this._positionDisplay(player)} · Age ${player.age}${player.nationality ? ` · <span class="nation-link" data-nation-name="${player.nationality}">${player.nationality}</span>` : ""}</div>
                                <div class="cm-sub" style="margin-top:4px;">Your offer: <b style="color:#FFD700;">${termsLine}</b></div>
                            </div>
                            <span class="cm-ovr ${ovrCls}">${ovr}</span>
                        </div>
                        ${stateBlock}
                    </div>
                `;

    // Wire back + reset.
    const back = document.getElementById("chContractOfferBackBtn");
    if (back) {
      const fresh = back.cloneNode(true);
      back.parentNode.replaceChild(fresh, back);
      fresh.addEventListener("click", () => this._navBack());
    }
    const reset = document.getElementById("coResetBtn");
    if (reset) {
      reset.addEventListener("click", () => {
        // Pass the counterWage / counterFee forward so the revised
        // form opens pre-loaded with the right starting points. For
        // inter-club bids we also need to re-thread the selling
        // club so the form re-opens in bid mode.
        const opts = {};
        if (offer.counterWage) opts.startingWage = offer.counterWage;
        if (offer.counterFee) opts.startingFee = offer.counterFee;
        if (offer.bidType === "inter-club") {
          // Resolve the selling club from the league by name. If
          // it's gone (rare — relegation, etc.), fall back to a
          // plain re-render which will hit the unavailable guard.
          const league =
            typeof GameStorage !== "undefined"
              ? GameStorage.loadLeague() || []
              : [];
          const worldClubs =
            typeof GameStorage !== "undefined"
              ? GameStorage.loadWorldClubs?.() || []
              : [];
          const pool = offer.sellingClubScope === "world" ? worldClubs : league;
          const sellingClub = pool.find(
            (c) => c.clubName === offer.sellingClubName,
          );
          if (sellingClub) {
            opts.sellingClub = sellingClub;
            opts.sellingClubScope = offer.sellingClubScope || "league";
          }
        }
        this._clearPendingOffer(player.id);
        this._renderContractOfferView(player, opts);
      });
    }
    const signBtn = document.getElementById("coSignBtn");
    if (signBtn) {
      signBtn.addEventListener("click", () => {
        this._signAcceptedOffer(player, offer);
      });
    }
    const walkBtn = document.getElementById("coWalkBtn");
    if (walkBtn) {
      walkBtn.addEventListener("click", () => {
        this._clearPendingOffer(player.id);
        this._navBack();
      });
    }
    // Player name → Player Details (same player).
    this._wirePlayerLinks(body, () => player);
    this._wireNationLinks(body);
  }

  // Finalise an accepted offer: commit the free agent to the
  // user's squad, deduct the sign-on fee, clear the pending
  // offer, log a bulletin, and land on the Squad view so the
  // new player is visible.
  _signAcceptedOffer(player, offer) {
    if (typeof GameStorage === "undefined" || !this.playerTeam) return;
    // Inter-club bids take a different commit path — the player
    // is on a rival roster, not the free-agent pool, and a fee
    // changes hands. Dispatch before the free-agent guard.
    if (offer.bidType === "inter-club") {
      return this._signInterClubOffer(player, offer);
    }
    // Defence against double-clicks / double signings.
    if (this._signingInProgress) return;
    this._signingInProgress = true;
    try {
      // Verify the player is still a free agent. If a CPU
      // club poached them between offer-due and click, fail
      // gracefully and refresh the view.
      const freeAgents = GameStorage.loadFreeAgents() || [];
      const idx = freeAgents.findIndex((p) => p.id === player.id);
      if (idx < 0) {
        alert(`${player.name} has already signed elsewhere.`);
        this._clearPendingOffer(player.id);
        this._navBack();
        return;
      }
      const sourcePlayer = freeAgents[idx]; // canonical free-agent record
      const today =
        GameStorage.loadCurrentDate() || new Date().toISOString().slice(0, 10);

      // Assign an unused squad number.
      const taken = new Set(
        (this.playerTeam.players || [])
          .map((p) => p.number)
          .filter((n) => n != null),
      );
      let num = 1;
      while (taken.has(num) && num < 99) num++;

      const signed = {
        ...sourcePlayer,
        number: num,
        contract: {
          wage: offer.terms.wage,
          lengthYears: offer.terms.lengthYears,
          signOnFee: offer.terms.signOnFee,
          yearlyRise: offer.terms.yearlyRise,
          signedDate: today,
        },
        // Fresh appearance counters for the new club.
        appearances: 0,
        goals: 0,
        assists: 0,
      };
      delete signed.transferListed;

      // Add to user squad. New signings land in Reserve (the
      // squad-view section that holds anyone not in the
      // current Starting 11) — the manager promotes them
      // manually from the Tactic view if/when they want.
      this.playerTeam.players.push(signed);
      if (Array.isArray(this.playerTeam.bench)) {
        this.playerTeam.bench.push(signed);
      }
      const league = GameStorage.loadLeague() || [];
      const userClub = league.find((c) => c.isUserClub);
      if (userClub) userClub.players = this.playerTeam.players;

      // Deduct sign-on from the user club's cash. Recurring
      // wages flow through the existing finance tick.
      if (userClub?.finance && offer.terms.signOnFee > 0) {
        userClub.finance.cash -= offer.terms.signOnFee;
        userClub.finance.totals.operations += offer.terms.signOnFee;
        userClub.finance.history.push({
          date: today,
          type: "signing",
          amount: -offer.terms.signOnFee,
          note: `Sign-on · ${signed.name}`,
        });
        if (userClub.finance.history.length > 50) {
          userClub.finance.history = userClub.finance.history.slice(-50);
        }
      }

      // Persist all the storage that changed.
      GameStorage.saveFreeAgents(freeAgents.filter((p) => p.id !== player.id));
      GameStorage.saveLeague(league);
      GameStorage.savePlayerTeam(this.playerTeam.serialize());
      this._clearPendingOffer(player.id);

      // Bulletin for the news feed.
      this._appendBulletinHistory({
        id: `sign:${signed.id}:${today}`,
        category: "transfer",
        icon: "✍️",
        headline: `Signed: ${signed.name}`,
        body:
          `${signed.name} joins on £${offer.terms.wage.toLocaleString()}/wk for ${offer.terms.lengthYears} year${offer.terms.lengthYears === 1 ? "" : "s"}` +
          (offer.terms.signOnFee
            ? `, sign-on £${offer.terms.signOnFee.toLocaleString()}.`
            : "."),
        scope: "player",
        player: { id: signed.id, name: signed.name },
      });

      // Land on Squad so the user sees the new addition.
      this._navigateTo("👥 Squad", () => {
        this._setClubhouseView("squad");
        this._renderClubhouseSquad();
      });
    } finally {
      this._signingInProgress = false;
    }
  }

  // Finalise an accepted inter-club bid: move the player from the
  // selling club's roster to the user squad, debit the fee +
  // sign-on from user cash, credit the fee to the selling club,
  // log a transfer bulletin. Mirrors _signFreeAgentToClub's
  // shape but persists across two club records.
  _signInterClubOffer(player, offer) {
    if (typeof GameStorage === "undefined" || !this.playerTeam) return;
    if (this._signingInProgress) return;
    this._signingInProgress = true;
    try {
      const league = GameStorage.loadLeague() || [];
      const scope = offer.sellingClubScope || "league";
      const worldClubs = GameStorage.loadWorldClubs?.() || [];
      const sellingPool = scope === "world" ? worldClubs : league;
      const sellingClub = sellingPool.find(
        (c) => c.clubName === offer.sellingClubName,
      );
      if (!sellingClub) {
        alert(`Selling club ${offer.sellingClubName} not found.`);
        this._clearPendingOffer(player.id);
        this._navBack();
        return;
      }
      const sellerPlayers = sellingClub.players || [];
      const idx = sellerPlayers.findIndex((p) => p.id === player.id);
      if (idx < 0) {
        // CPU activity may have already moved the player elsewhere
        // (inter-club sim from Phase 3a, or selling club's bankruptcy
        // fire-sale). Bail gracefully.
        alert(`${player.name} is no longer at ${sellingClub.clubName}.`);
        this._clearPendingOffer(player.id);
        this._navBack();
        return;
      }
      const sourcePlayer = sellerPlayers[idx];
      const today =
        GameStorage.loadCurrentDate() || new Date().toISOString().slice(0, 10);

      // Take a free shirt number on the user squad.
      const taken = new Set(
        (this.playerTeam.players || [])
          .map((p) => p.number)
          .filter((n) => n != null),
      );
      let num = 1;
      while (taken.has(num) && num < 99) num++;

      const signed = {
        ...sourcePlayer,
        number: num,
        contract: {
          wage: offer.terms.wage,
          lengthYears: offer.terms.lengthYears,
          signOnFee: offer.terms.signOnFee,
          yearlyRise: offer.terms.yearlyRise,
          signedDate: today,
        },
        // Fresh per-club appearance counters (player's career
        // totals carry through naturally via shared references).
        appearances: 0,
        goals: 0,
        assists: 0,
      };
      delete signed.transferListed;

      // Move player.
      sellerPlayers.splice(idx, 1);
      this.playerTeam.players.push(signed);
      if (Array.isArray(this.playerTeam.bench)) {
        this.playerTeam.bench.push(signed);
      }

      const userClub = league.find((c) => c.isUserClub);
      if (userClub) userClub.players = this.playerTeam.players;

      // Money swap — buyer pays fee + sign-on, seller receives fee.
      const fee = offer.fee || 0;
      const signOn = offer.terms.signOnFee || 0;
      if (userClub?.finance) {
        userClub.finance.cash -= fee + signOn;
        userClub.finance.totals.purchases =
          (userClub.finance.totals.purchases || 0) + fee;
        userClub.finance.totals.operations =
          (userClub.finance.totals.operations || 0) + signOn;
        userClub.finance.history.push({
          date: today,
          type: "transfer-in",
          amount: -(fee + signOn),
          note: `${signed.name} from ${sellingClub.clubName} · fee £${this._fmtMoney(fee)}`,
        });
        if (userClub.finance.history.length > 50) {
          userClub.finance.history = userClub.finance.history.slice(-50);
        }
      }
      if (sellingClub.finance) {
        sellingClub.finance.cash += fee;
        sellingClub.finance.totals.sales =
          (sellingClub.finance.totals.sales || 0) + fee;
      }

      // Persist both rosters + finances.
      GameStorage.saveLeague(league);
      if (scope === "world" && GameStorage.saveWorldClubs) {
        GameStorage.saveWorldClubs(worldClubs);
      }
      try {
        GameStorage.savePlayerTeam(this.playerTeam.serialize());
      } catch (e) {}

      // Clear pending offer + log bulletin.
      this._clearPendingOffer(player.id);
      this._appendBulletinHistory({
        id: `xfer-in:${signed.id}:${today}`,
        category: "transfer",
        icon: "✍️",
        headline: `Signed ${signed.name} from ${sellingClub.clubName}`,
        body:
          `${signed.name} joins from ${sellingClub.clubName} for ` +
          `<b>£${this._fmtMoney(fee)}</b> on £${offer.terms.wage.toLocaleString()}/wk for ` +
          `${offer.terms.lengthYears} year${offer.terms.lengthYears === 1 ? "" : "s"}.`,
        scope: "player",
        player: { id: signed.id, name: signed.name },
      });

      // Land on Squad so the user sees the new addition.
      this._navigateTo("👥 Squad", () => {
        this._setClubhouseView("squad");
        this._renderClubhouseSquad();
      });
    } finally {
      this._signingInProgress = false;
    }
  }

  // Every league club — crest, name, city, budget. Click → visit
  // that club's clubhouse (uses the existing _wireClubLinks hook).
  _renderSearchClubs(body) {
    const league =
      typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : [];
    const worldClubs =
      typeof GameStorage !== "undefined" ? GameStorage.loadWorldClubs() : [];
    if ((!league || !league.length) && (!worldClubs || !worldClubs.length)) {
      body.innerHTML = `<div class="tm-hist-empty">No clubs loaded.</div>`;
      return;
    }
    // Lazy backfill: careers created before world-club generation
    // existed have no worldClubs in storage. Fire off a one-shot
    // build and re-render when it lands. The flag prevents
    // multiple backfills if the user re-enters the tab.
    if ((!worldClubs || !worldClubs.length) && !this._worldClubsBackfilling) {
      this._worldClubsBackfilling = true;
      body.insertAdjacentHTML(
        "afterbegin",
        `<div class="ch-search-section" id="worldClubsBackfillBanner">Generating world clubs…</div>`,
      );
      this._backfillWorldClubs().finally(() => {
        this._worldClubsBackfilling = false;
        this._renderSearchClubs(body);
      });
    }
    const crest = (c) =>
      typeof CrestGenerator !== "undefined" && c.crestSeed
        ? CrestGenerator.generateSVG(c.crestSeed, c.jerseyColor, 28)
        : "";
    const stars = (n) =>
      "★".repeat(Math.max(0, Math.min(5, n))) +
      '<span style="color:#444">' +
      "★".repeat(Math.max(0, 5 - Math.min(5, n))) +
      "</span>";

    const filter = (this._searchClubsFilter || "").toLowerCase();
    const matches = (s) => !filter || (s || "").toLowerCase().includes(filter);

    // Sort the world list once per render: reputation desc, then
    // country code A→Z, then name. Cached on `this` so the heavy
    // sort doesn't run on every keystroke for the filter.
    if (
      !this._searchClubsSortedWorld ||
      this._searchClubsSortedWorld._stamp !== worldClubs
    ) {
      const sorted = worldClubs
        .slice()
        .sort(
          (a, b) =>
            (b.reputation || 0) - (a.reputation || 0) ||
            (a.country || "").localeCompare(b.country || "") ||
            (a.name || "").localeCompare(b.name || ""),
        );
      sorted._stamp = worldClubs;
      this._searchClubsSortedWorld = sorted;
    }
    const worldSorted = this._searchClubsSortedWorld;
    const worldFiltered = filter
      ? worldSorted.filter(
          (c) =>
            matches(c.name) ||
            matches(c.countryName) ||
            matches(c.country) ||
            matches(c.cityName),
        )
      : worldSorted;

    const leagueFiltered = filter
      ? (league || []).filter((c) => matches(c.clubName) || matches(c.cityName))
      : league || [];

    const leagueRows = leagueFiltered
      .map(
        (c) => `
                    <div class="ch-search-row clubs ${c.isUserClub ? "user-club" : ""}">
                        <span class="cs-crest">${crest(c)}</span>
                        <span class="cs-name club-link" data-club-name="${c.clubName}">${c.clubName}</span>
                        <span class="cs-city">${c.cityName || "—"}</span>
                        <span class="cs-budget">£${c.budget || 0}M</span>
                    </div>
                `,
      )
      .join("");

    const worldRows = worldFiltered
      .map(
        (c) => `
                    <div class="ch-search-row clubs world-club" data-world-club="${c.code}" title="${c.stadium || ""}${c.capacity ? " · " + c.capacity.toLocaleString() : ""}">
                        <span class="cs-crest" style="font-size:20px;line-height:1">${c.flag || "🏳️"}</span>
                        <span class="cs-name club-link" data-club-name="${c.name}">${c.name}</span>
                        <span class="cs-city">${c.cityName || c.countryName || "—"}</span>
                        <span class="cs-budget" title="Reputation ${c.reputation}/5">${stars(c.reputation || 0)}</span>
                    </div>
                `,
      )
      .join("");

    body.innerHTML = `
                    <div class="ch-search-toolbar">
                        <input type="text" id="searchClubsFilter" class="ch-search-filter"
                               placeholder="Filter by club, city, or country…" value="${(this._searchClubsFilter || "").replace(/"/g, "&quot;")}" />
                        <span class="ch-search-count">${leagueFiltered.length + worldFiltered.length} / ${(league?.length || 0) + worldSorted.length}</span>
                    </div>
                    <div class="ch-search-list">
                        ${
                          leagueFiltered.length
                            ? `
                            <div class="ch-search-section">Your league</div>
                            <div class="ch-search-row header clubs">
                                <span></span><span class="cs-name">Club</span><span class="cs-city">City</span><span class="cs-budget">Budget</span>
                            </div>
                            ${leagueRows}
                        `
                            : ""
                        }
                        ${
                          worldFiltered.length
                            ? `
                            <div class="ch-search-section">World clubs</div>
                            <div class="ch-search-row header clubs">
                                <span></span><span class="cs-name">Club</span><span class="cs-city">City</span><span class="cs-budget">Reputation</span>
                            </div>
                            ${worldRows}
                        `
                            : ""
                        }
                    </div>
                `;
    this._wireClubLinks(body);

    // Live-filter as the user types (no debounce — list is small).
    const inp = body.querySelector("#searchClubsFilter");
    if (inp) {
      inp.addEventListener("input", (e) => {
        this._searchClubsFilter = e.target.value;
        this._renderSearchClubs(body);
        const re = body.querySelector("#searchClubsFilter");
        if (re) {
          re.focus();
          re.setSelectionRange(re.value.length, re.value.length);
        }
      });
    }
  }

  // One-shot rebuild of the world-clubs roster for save files that
  // pre-date the world-init step. Re-fetches the data files (or
  // reuses an already-loaded copy) and replays the same generator
  // the onboarding init runs. Persists via GameStorage so the next
  // page load short-circuits this path.
  async _backfillWorldClubs() {
    try {
      if (!this._worldData) {
        await this._initLoadWorldData({});
      }
      if (!this._worldIndex) {
        this._initIndexWorld({});
      }
      const ctx = {
        league:
          typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : [],
      };
      this._initGenerateWorldClubs(ctx);
    } catch (e) {
      console.error("World-club backfill failed:", e);
    }
  }

  // One-shot rebuild of nationalTeams + intlFixtures for save files
  // that pre-date the international system. Re-uses the same init
  // helpers run during onboarding so the result is identical.
  async _backfillNationalTeams() {
    try {
      if (!this._worldData) {
        await this._initLoadWorldData({});
      }
      if (!this._worldIndex) {
        this._initIndexWorld({});
      }
      this._initFormNationalTeams({});
      this._initScheduleIntl({});
    } catch (e) {
      console.error("National-team backfill failed:", e);
    }
  }

  // Search → Nations: lists every active national team from
  // storage (built at onboarding by IntlEngine.createNationalTeams).
  // Click a row to drill into a detail view (squad / results /
  // upcoming). The currently-focused NT lives on `this._searchNation`
  // so re-entering the tab returns to where the user was.
  _renderSearchNations(body) {
    if (this._searchNation) {
      this._renderNationDetail(body, this._searchNation);
      return;
    }
    const nts =
      typeof GameStorage !== "undefined" ? GameStorage.loadNationalTeams() : [];
    // Backfill when missing OR when an older save has the
    // legacy 64-nation list (pre-"all nations" upgrade).
    const isStale = nts && nts.length > 0 && nts.length < 150;
    if ((!nts || !nts.length || isStale) && !this._ntBackfilling) {
      this._ntBackfilling = true;
      body.innerHTML = `<div class="ch-search-section">${isStale ? "Upgrading" : "Forming"} national teams…</div>`;
      this._backfillNationalTeams().finally(() => {
        this._ntBackfilling = false;
        this._renderSearchNations(body);
      });
      return;
    }
    if (!nts || !nts.length) {
      body.innerHTML = `<div class="tm-hist-empty">No national teams generated yet.</div>`;
      return;
    }
    const filter = (this._searchNationsFilter || "").toLowerCase();
    const matches = (s) => !filter || (s || "").toLowerCase().includes(filter);
    const filtered = nts
      .filter(
        (n) =>
          !filter ||
          matches(n.name) ||
          matches(n.code) ||
          matches(n.confederation),
      )
      .slice()
      .sort((a, b) => (b.rating || 0) - (a.rating || 0));

    body.innerHTML = `
                    <div class="ch-search-toolbar">
                        <input type="text" id="searchNationsFilter" class="ch-search-filter"
                               placeholder="Filter by name, code, or confederation…" value="${(this._searchNationsFilter || "").replace(/"/g, "&quot;")}" />
                        <span class="ch-search-count">${filtered.length} / ${nts.length}</span>
                    </div>
                    <div class="ch-search-list">
                        <div class="ch-search-row header nations-nt">
                            <span class="cs-flag"></span>
                            <span class="cs-name">Nation</span>
                            <span class="cs-conf">Confed</span>
                            <span class="cs-rating">Rating</span>
                            <span class="cs-rec">Record</span>
                        </div>
                        ${filtered
                          .map(
                            (n) => `
                            <div class="ch-search-row nations-nt nation-link" data-nation-code="${n.code}">
                                <span class="cs-flag" style="font-size:18px;line-height:1">${n.flag || "🏳️"}</span>
                                <span class="cs-name">${n.name}</span>
                                <span class="cs-conf">${n.confederation || "—"}</span>
                                <span class="cs-rating">${Math.round(n.rating || 0)}</span>
                                <span class="cs-rec">${n.played || 0}P · ${n.won || 0}W ${n.drawn || 0}D ${n.lost || 0}L</span>
                            </div>
                        `,
                          )
                          .join("")}
                    </div>
                `;

    const inp = body.querySelector("#searchNationsFilter");
    if (inp) {
      inp.addEventListener("input", (e) => {
        this._searchNationsFilter = e.target.value;
        this._renderSearchNations(body);
        const re = body.querySelector("#searchNationsFilter");
        if (re) {
          re.focus();
          re.setSelectionRange(re.value.length, re.value.length);
        }
      });
    }
    // Generic nation-link wiring → opens NT detail via the
    // shared _openNationDetail (which pushes a breadcrumb so
    // Back returns to the list).
    this._wireNationLinks(body);
  }

  // Drill-in view for a single national team. Top: flag / name /
  // confederation / rating / record. Then upcoming fixtures (next
  // 4), the top-23 eligible squad sorted by overall, and recent
  // match results. Back button returns to the nations list.
  _renderNationDetail(body, code) {
    if (
      typeof GameStorage === "undefined" ||
      typeof IntlEngine === "undefined"
    ) {
      body.innerHTML = `<div class="tm-hist-empty">National-team data unavailable.</div>`;
      return;
    }
    const nts = GameStorage.loadNationalTeams();
    const nt = nts.find((n) => n.code === code);
    if (!nt) {
      this._searchNation = null;
      this._renderSearchNations(body);
      return;
    }
    const ntsByCode = new Map(nts.map((n) => [n.code, n]));
    const league = GameStorage.loadLeague() || [];
    const worldClubs = GameStorage.loadWorldClubs() || [];
    const freeAgents = GameStorage.loadFreeAgents() || [];
    const pool = IntlEngine.flattenPool({ league, worldClubs, freeAgents });
    const squad = IntlEngine.pickSquad(pool, nt.name, 23);

    const fixtures = GameStorage.loadIntlFixtures() || [];
    const upcoming = [];
    for (const win of fixtures) {
      for (const m of win.matches || []) {
        if (m.played) continue;
        if (m.home === code || m.away === code) upcoming.push(m);
      }
      if (upcoming.length >= 4) break;
    }

    const fmtDate = (iso) => (this._formatDate ? this._formatDate(iso) : iso);
    const dimFlag = (c) => ntsByCode.get(c)?.flag || "🏳️";
    const dimName = (c) => ntsByCode.get(c)?.name || c;

    // NT shirt numbers are the call-up order (1-23) — NOT the
    // player's club squad number. We assign them here so the
    // base list has stable shirt numbers; the sort below
    // doesn't reshuffle the assignment.
    squad.forEach((w, idx) => {
      w.ntNumber = idx + 1;
    });

    // Resolve sort settings (default: OVR desc).
    if (!this._ntSquadSort) this._ntSquadSort = { key: "ovr", dir: "desc" };
    const { key: sortKey, dir: sortDir } = this._ntSquadSort;
    const numVal = (w, k) => {
      const p = w.player;
      switch (k) {
        case "num":
          return w.ntNumber;
        case "pos":
          return p.position || "";
        case "name":
          return p.name || "";
        case "club":
          return w.holder?.clubName || w.holder?.name || "";
        case "age":
          return p.age || 0;
        case "ovr":
          return p.overall || 0;
        case "caps":
          return p.caps || 0;
        case "goals":
          return p.internationalGoals || 0;
        default:
          return 0;
      }
    };
    const sorted = squad.slice().sort((a, b) => {
      const va = numVal(a, sortKey),
        vb = numVal(b, sortKey);
      if (va === vb) return 0;
      const cmp =
        typeof va === "string" ? va.localeCompare(vb) : va < vb ? -1 : 1;
      return sortDir === "asc" ? cmp : -cmp;
    });

    // Active-sort indicator on the header cell.
    const sortCls = (k) =>
      k === sortKey ? (sortDir === "asc" ? "sort-asc" : "sort-desc") : "";

    const clubCell = (w) => {
      const clubName = w.holder?.clubName || w.holder?.name;
      if (clubName)
        return `<span class="club-link" data-club-name="${clubName}">${clubName}</span>`;
      if (w.holderKind === "free") return "Free agent";
      return "—";
    };

    const squadRows = sorted
      .map((w) => {
        const p = w.player;
        return `
                        <div class="ch-search-row nt-squad">
                            <span class="cs-num">${w.ntNumber}</span>
                            <span class="cs-name player-link" data-player-id="${p.id}">${p.name}</span>
                            <span class="cs-pos">${p.position || "—"}</span>
                            <span class="cs-club">${clubCell(w)}</span>
                            <span class="cs-age">${p.age || "—"}</span>
                            <span class="cs-ovr">${p.overall || "—"}</span>
                            <span class="cs-caps">${p.caps || 0} / ${p.internationalGoals || 0}</span>
                        </div>
                    `;
      })
      .join("");

    const resultRows =
      (nt.recentResults || [])
        .map((r) => {
          const win = r.gfor > r.gagainst,
            draw = r.gfor === r.gagainst;
          const cls = win ? "res-w" : draw ? "res-d" : "res-l";
          return `
                        <div class="ch-search-row nt-result">
                            <span class="cs-date">${fmtDate(r.date)}</span>
                            <span class="cs-kind">${r.kind}</span>
                            <span class="cs-opp">vs ${r.oppFlag || ""} ${r.oppName}</span>
                            <span class="cs-score ${cls}">${r.gfor}–${r.gagainst}</span>
                        </div>
                    `;
        })
        .join("") ||
      `<div class="ch-search-row nt-empty">No matches played yet.</div>`;

    const upcomingRows =
      upcoming
        .map((m) => {
          const isHome = m.home === code;
          const opp = isHome ? m.away : m.home;
          return `
                        <div class="ch-search-row nt-result">
                            <span class="cs-date">${fmtDate(m.date)}</span>
                            <span class="cs-kind">${m.kind}</span>
                            <span class="cs-opp">${isHome ? "vs" : "@"} ${dimFlag(opp)} ${dimName(opp)}</span>
                            <span class="cs-score">—</span>
                        </div>
                    `;
        })
        .join("") ||
      `<div class="ch-search-row nt-empty">No upcoming fixtures scheduled.</div>`;

    body.innerHTML = `
                    <div class="nt-detail-head">
                        <button class="onb-back" id="ntBackBtn">← All nations</button>
                        <span class="nt-flag">${nt.flag || "🏳️"}</span>
                        <div class="nt-head-text">
                            <div class="nt-name">${nt.name}</div>
                            <div class="nt-meta">${nt.confederation || "—"} · Rating ${Math.round(nt.rating || 0)} · Init rank #${nt.rankInit || "—"}</div>
                        </div>
                        <div class="nt-record">${nt.played || 0}P · ${nt.won || 0}W ${nt.drawn || 0}D ${nt.lost || 0}L · ${nt.gf || 0}:${nt.ga || 0}</div>
                    </div>

                    <div class="ch-search-section">Upcoming fixtures</div>
                    <div class="ch-search-list">${upcomingRows}</div>

                    <div class="ch-search-section">Squad (${squad.length} eligible)</div>
                    <div class="ch-search-list">
                        <div class="ch-search-row header nt-squad">
                            <span class="cs-num  nt-sortable ${sortCls("num")}"  data-nt-sort="num">#</span>
                            <span class="cs-name nt-sortable ${sortCls("name")}" data-nt-sort="name">Player</span>
                            <span class="cs-pos  nt-sortable ${sortCls("pos")}"  data-nt-sort="pos">Pos</span>
                            <span class="cs-club nt-sortable ${sortCls("club")}" data-nt-sort="club">Club</span>
                            <span class="cs-age  nt-sortable ${sortCls("age")}"  data-nt-sort="age">Age</span>
                            <span class="cs-ovr  nt-sortable ${sortCls("ovr")}"  data-nt-sort="ovr">OVR</span>
                            <span class="cs-caps nt-sortable ${sortCls("caps")}" data-nt-sort="caps">Caps/G</span>
                        </div>
                        ${squadRows || `<div class="ch-search-row nt-empty">No eligible players in the world pool.</div>`}
                    </div>

                    <div class="ch-search-section">Recent results</div>
                    <div class="ch-search-list">${resultRows}</div>
                `;
    const back = body.querySelector("#ntBackBtn");
    if (back)
      back.addEventListener("click", () => {
        this._searchNation = null;
        this._renderSearchNations(body);
      });
    // Player names in the NT squad → Player Details. Lookup
    // resolves against the squad's own pool wrappers so the
    // right object reference is opened (world-club marquees
    // live inside worldClubs, not the user's league).
    this._wirePlayerLinks(body, (id) => {
      const idStr = String(id);
      const w = squad.find((x) => String(x.player.id) === idStr);
      return w?.player || this._lookupPlayerById(id);
    });
    // Club column links → visiting clubhouse (league or world).
    this._wireClubLinks(body);
    // Sortable squad headers — same toggle pattern as Squad view.
    body.querySelectorAll(".nt-sortable").forEach((el) => {
      el.addEventListener("click", () => {
        const k = el.dataset.ntSort;
        if (this._ntSquadSort.key === k) {
          this._ntSquadSort.dir =
            this._ntSquadSort.dir === "asc" ? "desc" : "asc";
        } else {
          // Numeric columns default to descending (highest first),
          // text columns default to ascending. Matches what users
          // expect when clicking "OVR" vs "Player".
          const numericCols = new Set(["num", "age", "ovr", "caps", "goals"]);
          this._ntSquadSort = {
            key: k,
            dir: numericCols.has(k) ? "desc" : "asc",
          };
        }
        this._renderNationDetail(body, code);
      });
    });
  }

  // ─── Manager's Office (finance dashboard) ────────────────────
  // Shows current bank balance, season-to-date income/expense
  // breakdown, and the recent transaction ledger. Lazy-inits the
  // finance object for saves that pre-date this feature.
  _renderManagersOffice() {
    const body = document.getElementById("chOfficeBody");
    if (!body) return;
    const league =
      typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : null;
    if (!Array.isArray(league)) {
      body.innerHTML = `<div class="ch-office-empty">No club data loaded yet.</div>`;
      return;
    }
    this._initialiseClubFinance(league);
    GameStorage.saveLeague(league);

    const user = league.find((c) => c.isUserClub);
    const fin = user?.finance;
    if (!fin) {
      body.innerHTML = `<div class="ch-office-empty">No finance data available.</div>`;
      return;
    }

    const fmt = (n) => "£" + Math.round(n).toLocaleString();
    const fmtSigned = (n) => (n >= 0 ? "+" : "−") + fmt(Math.abs(n));

    const t = fin.totals;
    const totalIncome = (t.tickets || 0) + (t.sponsorship || 0);
    const totalExpense = (t.wages || 0) + (t.operations || 0);
    const pnl = totalIncome - totalExpense;
    const cashDelta = fin.cash - (fin.initialCash || 0);
    const deltaCls = cashDelta >= 0 ? "pos" : "neg";

    // Projected weekly burn — useful at-a-glance scan.
    const sorted =
      typeof LeagueGenerator !== "undefined"
        ? LeagueGenerator.sortTable(league)
        : league.slice();
    const rank =
      sorted.findIndex((c) => c.clubName === user.clubName) + 1 ||
      sorted.length;
    const size = sorted.length;
    const wkWages = this._weeklyWageBill(user);
    const wkOps = this._weeklyOperationsCost(user);
    const wkSpons = this._weeklySponsorshipIncome(user, rank, size);
    const wkBurn = wkSpons - wkWages - wkOps; // tickets are bursty, not weekly

    const ledger = (fin.history || []).slice(-20).reverse();
    const ledgerHtml = ledger.length
      ? ledger
          .map((h) => {
            const cls = h.amount >= 0 ? "pos" : "neg";
            return `<div class="ol-row">
                            <span class="ol-date">${this._formatDate(h.date)}</span>
                            <span class="ol-note">${h.note || h.type}</span>
                            <span class="ol-amt ${cls}">${fmtSigned(h.amount)}</span>
                        </div>`;
          })
          .join("")
      : `<div class="ch-office-empty">No transactions yet — play a match to start the ledger.</div>`;
    const transferTypes = new Set([
      "signing",
      "transfer-in",
      "transfer-out",
      "sale",
      "contract-release",
    ]);
    const transfers = (fin.history || [])
      .filter((h) => transferTypes.has(h.type))
      .slice(-20)
      .reverse();
    const transferHtml = transfers.length
      ? transfers
          .map((h) => {
            const cls = h.amount >= 0 ? "pos" : "neg";
            const label =
              h.type === "transfer-in"
                ? "Bought"
                : h.type === "signing"
                  ? "Signed"
                  : h.type === "contract-release"
                    ? "Released"
                    : "Sold";
            return `<div class="ol-row">
                            <span class="ol-date">${this._formatDate(h.date)}</span>
                            <span class="ol-note"><b>${label}</b> · ${h.note || h.type}</span>
                            <span class="ol-amt ${cls}">${fmtSigned(h.amount)}</span>
                        </div>`;
          })
          .join("")
      : `<div class="ch-office-empty">No manager transfer activity yet.</div>`;

    body.innerHTML = `
                    <div class="ch-office">
                        <div class="ch-office-balance">
                            <div class="obh-lbl">Cash balance</div>
                            <div class="obh-val">${fmt(fin.cash)}</div>
                            <div class="obh-sub">
                                Net since career start:
                                <span class="obh-delta ${deltaCls}">${fmtSigned(cashDelta)}</span>
                                ·  Weekly run-rate (excl. tickets):
                                <span class="obh-delta ${wkBurn >= 0 ? "pos" : "neg"}">${fmtSigned(wkBurn)}</span>
                            </div>
                        </div>

                        <div class="ch-office-grid">
                            <div class="ch-office-card income">
                                <div class="oc-head">Income (to date)</div>
                                <div class="oc-row"><span>Match tickets</span><span class="oc-val pos">${fmt(t.tickets || 0)}</span></div>
                                <div class="oc-row"><span>Sponsorship</span><span class="oc-val pos">${fmt(t.sponsorship || 0)}</span></div>
                                <div class="oc-row total"><span>Total</span><span class="oc-val pos">${fmt(totalIncome)}</span></div>
                            </div>
                            <div class="ch-office-card expenses">
                                <div class="oc-head">Expenses (to date)</div>
                                <div class="oc-row"><span>Wages</span><span class="oc-val">${fmt(t.wages || 0)}</span></div>
                                <div class="oc-row"><span>Operations</span><span class="oc-val">${fmt(t.operations || 0)}</span></div>
                                <div class="oc-row total"><span>Total</span><span class="oc-val">${fmt(totalExpense)}</span></div>
                            </div>
                        </div>

                        <div class="ch-office-grid">
                            <div class="ch-office-card">
                                <div class="oc-head">Profit / Loss</div>
                                <div class="oc-row"><span>Income − Expenses</span>
                                    <span class="oc-val" style="color:${pnl >= 0 ? "#86EFAC" : "#EF4444"};">${fmtSigned(pnl)}</span></div>
                            </div>
                            <div class="ch-office-card">
                                <div class="oc-head">Weekly outlook</div>
                                <div class="oc-row"><span>Wages</span><span class="oc-val" style="color:#EF4444;">${fmt(wkWages)}</span></div>
                                <div class="oc-row"><span>Operations</span><span class="oc-val" style="color:#EF4444;">${fmt(wkOps)}</span></div>
                                <div class="oc-row"><span>Sponsorship</span><span class="oc-val" style="color:#86EFAC;">${fmt(wkSpons)}</span></div>
                            </div>
                        </div>

                        <div class="ch-office-ledger">
                            <div class="olh">Recent transactions</div>
                            ${ledgerHtml}
                        </div>
                        <div class="ch-office-ledger">
                            <div class="olh">Transfers by this manager</div>
                            ${transferHtml}
                        </div>
                    </div>
                `;
  }

  // Navigate to the bulletin-history clubhouse view (right pane).
  // Uses the standard _navigateTo + _setClubhouseView pattern so
  // Back / Forward nav respects it. The view sits "on top of" the
  // Bulletin view in the same right-pane slot.
  _showBulletinHistory() {
    this._navigateTo("📜 Bulletin History", () => {
      this._setClubhouseView("bulletin-history");
      this._renderBulletinHistoryView();
    });
  }

  _renderBulletinHistoryView() {
    const history = this._loadBulletinHistory();
    const body = document.getElementById("chBulletinHistoryBody");
    const count = document.getElementById("chBulletinHistoryCount");
    const back = document.getElementById("chBulletinHistoryBackBtn");
    if (count) count.textContent = history.length ? String(history.length) : "";
    if (back && !back._wired) {
      back._wired = true;
      back.addEventListener("click", () => this._navBack?.());
    }
    if (!body) return;
    if (!history.length) {
      body.innerHTML = `<div class="bh-empty">No bulletins yet — they'll log here as you click <b>Next Event</b>.</div>`;
      return;
    }
    const fmt = (b, realIdx) => {
      let dateStr = "";
      if (b.gameDate) {
        try {
          dateStr = this._formatDate(b.gameDate);
        } catch (e) {}
      }
      if (!dateStr && b.when) {
        try {
          dateStr = new Date(b.when).toLocaleDateString();
        } catch (e) {}
      }
      const shortBody =
        (b.body || "").length > 140 ? b.body.slice(0, 137) + "…" : b.body || "";
      // Wrap the player name in the headline + body with a link
      // so clicking it navigates to the Squad → player detail.
      const wrapName = (text) => {
        if (!b.playerName) return text;
        const re = new RegExp(
          b.playerName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          "g",
        );
        return text.replace(
          re,
          `<a class="se-player-link" data-player-id="${b.playerId ?? ""}" data-player-name="${b.playerName}" href="#">${b.playerName}</a>`,
        );
      };
      return `<div class="bh-row" role="button" tabindex="0" data-bulletin-idx="${realIdx}">
                        <span class="bh-icon">${b.icon || "📰"}</span>
                        <span class="se-head-chip" style="margin:0;">${(b.category || "").toUpperCase()}</span>
                        <div>
                            <div class="bh-headline">${wrapName(b.headline)}</div>
                            <div class="bh-body">${wrapName(shortBody)}</div>
                        </div>
                        <span class="bh-date">${dateStr}</span>
                    </div>`;
    };
    body.innerHTML = history
      .map((b, i) => ({ b, i }))
      .reverse()
      .map(({ b, i }) => fmt(b, i))
      .join("");

    // Player-name links: open the squad detail. Stop bubbling so
    // the row's re-open handler doesn't also fire.
    body.querySelectorAll(".se-player-link").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pid = parseInt(a.dataset.playerId, 10);
        const pname = a.dataset.playerName;
        let player = null;
        if (Number.isFinite(pid)) {
          player = (this.playerTeam?.players || []).find((p) => p.id === pid);
        }
        if (!player && pname) {
          player = (this.playerTeam?.players || []).find(
            (p) => p.name === pname,
          );
        }
        if (!player) return;
        this._navigateTo("👥 Squad", () => {
          this._setClubhouseView("squad");
          this._renderClubhouseSquad();
          this._showSquadDetail?.(player);
        });
      });
    });

    // Row click → re-open that bulletin in read-only mode.
    body.querySelectorAll(".bh-row").forEach((row) => {
      const open = () => {
        const idx = parseInt(row.dataset.bulletinIdx, 10);
        if (Number.isFinite(idx)) this._reopenBulletin(idx);
      };
      row.addEventListener("click", open);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      });
    });
  }

  // Newspaper byline tailored to the event category — small flavour
  // detail so the cards don't all read identically.
  _socialEventByline(ev) {
    const date =
      typeof GameStorage !== "undefined"
        ? GameStorage.loadCurrentDate?.()
        : null;
    const dateStr = date ? this._formatDate(date) : "";
    const source =
      {
        board: "Boardroom Briefing",
        fans: "Supporters' Bulletin",
        media: "Sports Desk",
        personal: "Off the Pitch",
      }[ev.category] || "Football News";
    return `${source}${dateStr ? " · " + dateStr : ""}`;
  }

  // Fast-forward overlay: animates the in-game date from current to
  // the fixture date over ~1.2s while a gold bar fills, then jumps
  // to the formation screen. The opponent identity is stashed on
  // the simulator so _buildCpuOpponent can read it instead of
  // picking a random league club.
  _fastForwardToMatch(ctx) {
    const overlay = document.getElementById("ffOverlay");
    const dateEl = document.getElementById("ffDate");
    const fill = document.getElementById("ffFill");
    if (!overlay || !dateEl || !fill) {
      // Fall back to immediate switch if overlay markup is missing
      this._pendingFixture = ctx;
      this.switchScreen("formationScreen");
      return;
    }
    this._pendingFixture = ctx;

    const startISO =
      typeof GameStorage !== "undefined" ? GameStorage.loadCurrentDate() : null;
    const endISO = ctx.date;
    const start = startISO ? new Date(startISO) : new Date();
    const end = endISO ? new Date(endISO) : start;
    const totalDays = Math.max(1, Math.round((end - start) / 86400000));

    overlay.classList.add("active");
    overlay.setAttribute("aria-hidden", "false");
    fill.style.width = "0%";
    dateEl.textContent = this._formatDate(start.toISOString().slice(0, 10));

    const duration = 1200; // ms
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      fill.style.width = (p * 100).toFixed(1) + "%";
      const dayOffset = Math.round(p * totalDays);
      const d = new Date(start);
      d.setDate(d.getDate() + dayOffset);
      dateEl.textContent = this._formatDate(d.toISOString().slice(0, 10));
      if (p < 1) {
        requestAnimationFrame(tick);
      } else {
        // Advance and persist the calendar to the match day,
        // then recover everyone's condition over the days that
        // just elapsed (user team + every league club roster).
        if (typeof GameStorage !== "undefined" && endISO) {
          GameStorage.saveCurrentDate(endISO);
        }
        // Simulate any international fixtures whose match
        // day falls between the previous calendar position
        // and the new one. Updates NT records + Elo + caps.
        this._simulateDueIntlFixtures(endISO);
        // CPU clubs scout the free-agent pool this cycle.
        // Runs after date save so pending-offer due-checks
        // use the new calendar. Bulletins (if any) go onto
        // the event queue for the user's next news cycle.
        this._simulateFreeAgentMarket();
        this._recoverConditionOverDays(totalDays);
        this._refreshDateLabel();
        overlay.classList.remove("active");
        overlay.setAttribute("aria-hidden", "true");
        // Clone the user's team / formation / tactics so the
        // engine has its own playground for the next 90′. The
        // canonical playerTeam stays exactly as set in the
        // Clubhouse Tactic view and is restored at endMatch.
        this._enterMatch();
        // Land on the Match Management screen in kickoff mode —
        // the user reviews / tweaks XI + tactics, then clicks
        // Kick Off to actually start the match.
        this.isPreMatch = true;
        this._openTacticsView("kickoff");
      }
    };
    requestAnimationFrame(tick);
  }

  // After the user's match ends and they click Back to Clubhouse:
  //   1) mark the user's fixture as played + persist the score,
  //   2) simulate the other 4 matches in the same round,
  //   3) update league standings + persist,
  //   4) show a brief loading bar, then land on Today's Fixture view.
  _finalizeMatchDay() {
    this._showSimOverlay("Simulating other matches…", 1200, () => {
      // (a) record the user's match result + (b) simulate the rest.
      this._persistRoundResults();
      // (a.4) tick player statuses — drain injury days remaining
      // by days elapsed; decrement suspension matches by 1.
      this._tickPlayerStatuses();
      // (a.5) finance tick — tickets (if home), sponsorship,
      // wages, operations. Drives the Manager's Office numbers.
      this._applyFinanceForMatchDay();
      // (c) reset the live match state so the player team / tactics
      //     reload cleanly when the user next opens Tactics or Play.
      this.reset();
      // (d) drop into the clubhouse Today's Fixture view.
      this._enterClubhouse();
      this._navigateTo("📋 Today's Results", () => {
        this._setClubhouseView("today-fixture");
        this._renderTodaysFixturePanel();
      });
    });
  }

  // Find the user's current fixture, mark it played with the final
  // score, then simulate every other unplayed match in that round
  // and apply all results to the league standings. Persists both.
  _persistRoundResults() {
    if (typeof GameStorage === "undefined") return;
    const fixtures = GameStorage.loadFixtures();
    const league = GameStorage.loadLeague();
    if (!Array.isArray(fixtures) || !Array.isArray(league)) return;
    const pending = this._pendingFixture;
    if (!pending) return;

    const userClubName = pending.userClub?.clubName;
    const round = fixtures.find((r) => r.round === pending.round);
    if (!round) return;

    // (1) Mark the user's match
    const userMatch = round.matches.find(
      (m) => m.home === pending.match.home && m.away === pending.match.away,
    );
    if (userMatch && !userMatch.played) {
      // Map sim scores by user side. The user might be home or away.
      const userIsHome = userMatch.home === userClubName;
      userMatch.homeScore = userIsHome ? this.playerScore : this.cpuScore;
      userMatch.awayScore = userIsHome ? this.cpuScore : this.playerScore;
      userMatch.played = true;
      LeagueGenerator.applyResult(
        league,
        userMatch.home,
        userMatch.away,
        userMatch.homeScore,
        userMatch.awayScore,
      );
    }

    // (2) Simulate every other unplayed match in this round —
    // simulateMatch picks scorers/assisters from each club's
    // persistent roster, so the league-wide top scorer / assist
    // tables get attribution for these games too. Pass `nation` so
    // older saves without rosters get a lazy-seeded one.
    const mgr =
      typeof GameStorage !== "undefined" ? GameStorage.loadManager() : null;
    const nation = mgr?.nation ? getNationByCode(mgr.nation) : null;
    LeagueGenerator.simulateRound(round, league, (m) => m === userMatch, {
      nation,
    });

    // (3) Persist + remember the round just played so the Today's
    //     Fixture view can render it.
    GameStorage.saveFixtures(fixtures);
    GameStorage.saveLeague(league);
    this._lastPlayedRound = round;
    this._pendingFixture = null;
  }

  // Reusable loading overlay (same DOM as fast-forward). Plays a
  // gold-bar fill over `durationMs`, then runs `onDone`. Used by
  // _finalizeMatchDay to mask the brief simulation work.
  _showSimOverlay(title, durationMs, onDone) {
    const overlay = document.getElementById("ffOverlay");
    const titleEl = document.getElementById("ffTitle");
    const dateEl = document.getElementById("ffDate");
    const fill = document.getElementById("ffFill");
    if (!overlay || !fill) {
      onDone?.();
      return;
    }
    if (titleEl) titleEl.textContent = title;
    const iso =
      typeof GameStorage !== "undefined" ? GameStorage.loadCurrentDate() : null;
    if (dateEl) dateEl.textContent = iso ? this._formatDate(iso) : "";
    overlay.classList.add("active");
    overlay.setAttribute("aria-hidden", "false");
    fill.style.width = "0%";

    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / durationMs);
      fill.style.width = (p * 100).toFixed(1) + "%";
      if (p < 1) requestAnimationFrame(tick);
      else {
        overlay.classList.remove("active");
        overlay.setAttribute("aria-hidden", "true");
        // Restore default title for the next fast-forward use.
        if (titleEl) titleEl.textContent = "Fast-forwarding";
        onDone?.();
      }
    };
    requestAnimationFrame(tick);
  }

  // Render the Today's Fixture view — every match in the round the
  // user just played, in display order. User's match is highlighted.
  _renderTodaysFixturePanel() {
    const body = document.getElementById("chTodayBody");
    const title = document.getElementById("chTodayTitle");
    if (!body) return;
    const round = this._lastPlayedRound;
    const league =
      typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : [];
    const userClubName =
      (league || []).find((c) => c.isUserClub)?.clubName || null;

    if (!round) {
      body.innerHTML = `<div class="tm-hist-empty">No round played yet.</div>`;
      if (title) title.textContent = "Today's Results";
      return;
    }
    if (title) {
      title.textContent = `Round ${round.round} · ${round.date ? this._formatDate(round.date) : ""}`;
    }
    body.innerHTML = `<div class="ch-fix-round today">
                    ${round.matches
                      .map((m) => {
                        const isUser =
                          userClubName &&
                          (m.home === userClubName || m.away === userClubName);
                        return `<div class="ch-fix-match ${isUser ? "user-club" : ""} played">
                            <span class="ch-fix-home club-link" data-club-name="${m.home}">${m.home}</span>
                            <span class="ch-fix-vs">${m.homeScore ?? 0} – ${m.awayScore ?? 0}</span>
                            <span class="ch-fix-away club-link" data-club-name="${m.away}">${m.away}</span>
                        </div>`;
                      })
                      .join("")}
                </div>`;
    this._wireClubLinks(body);
  }

  // Squad panel — full-pane player list (Starting XI, Bench, Reserves).
  // Clicking a row slides an overlayed detail panel over the list.
  // When viewing another club, render the squad as one flat group
  // (visiting clubs have no onField / bench grouping in storage).
  // ─── Youth Academy view ─────────────────────────────────────
  // Dedicated landing for the user's youth squad. Three panels:
  //   - Roster (sortable by OVR / potential / age)
  //   - Last 3 youth fixture results (read from finance.history-
  //     adjacent bulletin records on the user club's matches via
  //     fixtures store; falls back to "no fixtures yet" otherwise)
  //   - Last intake summary
  // Each roster row has an inline "Promote" button so the user
  // doesn't have to dig into the squad-detail overlay.
  _renderClubhouseYouth() {
    const body = document.getElementById("chYouthBody");
    if (!body || !this.playerTeam) return;
    this._ensurePlayerTeamYouthBackfill();
    this.playerTeam.youthPlayers = this.playerTeam.youthPlayers || [];
    const yp = this.playerTeam.youthPlayers.slice();
    // Default sort: OVR desc, tie-break by potential desc.
    yp.sort((a, b) => {
      const o = (b.overall || 0) - (a.overall || 0);
      if (o) return o;
      return (b.potential || 0) - (a.potential || 0);
    });

    const avgOvr = yp.length
      ? Math.round(yp.reduce((s, p) => s + (p.overall || 0), 0) / yp.length)
      : 0;
    const avgPot = yp.length
      ? Math.round(yp.reduce((s, p) => s + (p.potential || 0), 0) / yp.length)
      : 0;

    // Recent youth fixture results — pull from the fixtures store
    // and surface the user club's last 3 youth match outcomes.
    const userClubName = this.playerTeam.clubName;
    const fixtures =
      typeof GameStorage !== "undefined" ? GameStorage.loadFixtures() || [] : [];
    const recentYouth = [];
    for (let i = fixtures.length - 1; i >= 0 && recentYouth.length < 3; i--) {
      const r = fixtures[i];
      for (const m of r.matches || []) {
        if (!m.youthResult) continue;
        if (m.home !== userClubName && m.away !== userClubName) continue;
        const isHome = m.home === userClubName;
        const us = isHome ? m.youthResult.homeScore : m.youthResult.awayScore;
        const them = isHome ? m.youthResult.awayScore : m.youthResult.homeScore;
        const opp = isHome ? m.away : m.home;
        const verdict = us > them ? "W" : us < them ? "L" : "D";
        recentYouth.push({
          date: m.youthResult.date,
          opp,
          us,
          them,
          verdict,
          isHome,
        });
        if (recentYouth.length >= 3) break;
      }
    }

    const rosterRows = yp
      .map((p) => {
        const ovr = Math.round(p.overall || 0);
        const pot = Math.round(p.potential || 0);
        const gap = Math.max(0, pot - ovr);
        return `
          <div class="ch-youth-row" data-player-id="${p.id}">
            <span class="ch-youth-pos">${p.position || "?"}</span>
            <span class="ch-youth-name player-link" data-player-id="${p.id}"><span class="csc-flag">${p.flag || ""}</span>${p.name}</span>
            <span class="ch-youth-age">${p.age || "—"}</span>
            <span class="ch-youth-ovr">${ovr}</span>
            <span class="ch-youth-pot">${pot}<span class="ch-youth-gap">${gap ? "+" + gap : ""}</span></span>
            <button class="ch-youth-promote" data-player-id="${p.id}" type="button">Promote</button>
          </div>`;
      })
      .join("");

    const resultsBlock = recentYouth.length
      ? recentYouth
          .map(
            (r) =>
              `<div class="ch-youth-result ch-youth-result-${r.verdict.toLowerCase()}">
                <span class="ch-youth-result-verdict">${r.verdict}</span>
                <span class="ch-youth-result-score">${r.us} - ${r.them}</span>
                <span class="ch-youth-result-opp">${r.isHome ? "vs" : "@"} ${r.opp}</span>
                <span class="ch-youth-result-date">${r.date || ""}</span>
              </div>`,
          )
          .join("")
      : `<div class="tm-hist-empty" style="padding:12px;">No youth fixtures played yet — play through a league round.</div>`;

    body.innerHTML = `
      <div class="ch-youth-shell">
      <div class="ch-youth-stats">
        <span class="ch-youth-stat">Players <b>${yp.length}</b></span>
        <span class="ch-youth-stat">Avg OVR <b>${avgOvr}</b></span>
        <span class="ch-youth-stat">Avg Potential <b>${avgPot}</b></span>
      </div>
      <div class="ch-search-section">Roster (sorted by OVR)</div>
      <div class="ch-youth-list">
      <div class="ch-youth-row ch-youth-head">
        <span>Pos</span>
        <span class="ch-youth-name-head">Name</span>
        <span>Age</span>
        <span>OVR</span>
        <span>PA</span>
        <span></span>
      </div>
      ${rosterRows || `<div class="tm-hist-empty" style="padding:12px;">Academy empty — wait for season-end intake.</div>`}
      </div>
      <div class="ch-search-section">Recent youth fixtures</div>
      ${resultsBlock}
      </div>
    `;

    // Wire promote buttons.
    body.querySelectorAll(".ch-youth-promote").forEach((btn) => {
      const pid = parseInt(btn.dataset.playerId, 10);
      if (!pid) return;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this._promoteFromYouth(pid)) this._renderClubhouseYouth();
      });
    });
    this._wirePlayerLinks(body, (id) => {
      const idStr = String(id);
      return (
        (this.playerTeam.youthPlayers || []).find(
          (p) => String(p.id) === idStr,
        ) || null
      );
    });
  }

  // ─── Training view ──────────────────────────────────────────
  // Per-player Focus + Intensity controls that bias the season-end
  // progression model.
  //   Focus     — general | physical | technical | mental
  //   Intensity — light | standard | heavy
  // Stored on `player.training = { focus, intensity }` and consumed
  // by Team.applySeasonProgression when computing per-attribute
  // deltas (see growth code on Team). Heavy intensity speeds growth
  // but adds a small fatigue/injury risk; light slows but is safer.
  _renderClubhouseTraining() {
    const body = document.getElementById("chTrainingBody");
    if (!body || !this.playerTeam) return;
    const players = (this.playerTeam.players || []).slice();
    players.sort((a, b) => (b.overall || 0) - (a.overall || 0));

    const FOCUS = ["general", "physical", "technical", "mental"];
    const INTENSITY = ["light", "standard", "heavy"];

    const rows = players
      .map((p) => {
        const t = p.training || { focus: "general", intensity: "standard" };
        const focusOpts = FOCUS.map(
          (f) =>
            `<option value="${f}"${t.focus === f ? " selected" : ""}>${f}</option>`,
        ).join("");
        const intensityOpts = INTENSITY.map(
          (i) =>
            `<option value="${i}"${t.intensity === i ? " selected" : ""}>${i}</option>`,
        ).join("");
        const ovr = Math.round(p.overall || 0);
        return `
          <div class="ch-training-row" data-player-id="${p.id}">
            <span class="ch-training-num">${p.number != null ? p.number : "·"}</span>
            <span class="ch-training-name"><span class="csc-flag">${p.flag || ""}</span>${p.name}</span>
            <span class="ch-training-pos">${p.position || "?"}</span>
            <span class="ch-training-age">${p.age || "—"}</span>
            <span class="ch-training-ovr">${ovr}</span>
            <select class="ch-training-select ch-training-focus" data-field="focus" data-player-id="${p.id}" title="Training focus">${focusOpts}</select>
            <select class="ch-training-select ch-training-intensity" data-field="intensity" data-player-id="${p.id}" title="Training intensity">${intensityOpts}</select>
          </div>`;
      })
      .join("");

    body.innerHTML = `
      <div class="ch-training-shell">
      <div class="ch-training-toolbar">
        <span class="ch-training-toolbar-label">Squad default</span>
        <select class="ch-training-select" id="chTrainingDefaultFocus" title="Default training focus">${FOCUS.map((f) => `<option value="${f}">${f}</option>`).join("")}</select>
        <select class="ch-training-select" id="chTrainingDefaultIntensity" title="Default training intensity">${INTENSITY.map((i) => `<option value="${i}"${i === "standard" ? " selected" : ""}>${i}</option>`).join("")}</select>
        <button class="ch-training-apply" id="chTrainingApplyAll" type="button">Apply to all</button>
      </div>
      <div class="ch-search-section">Per-player schedules</div>
      <div class="ch-training-list">
      <div class="ch-training-row ch-training-head">
        <span>#</span>
        <span class="ch-training-name-head">Name</span>
        <span>Pos</span>
        <span>Age</span>
        <span>OVR</span>
        <span>Focus</span>
        <span>Intensity</span>
      </div>
      ${rows || `<div class="tm-hist-empty" style="padding:12px;">No senior players yet.</div>`}
      </div>
      </div>
    `;

    // Wire dropdowns → mutate `player.training` + persist.
    body.querySelectorAll(".ch-training-focus, .ch-training-intensity").forEach((sel) => {
      const pid = parseInt(sel.dataset.playerId, 10);
      const field = sel.dataset.field;
      sel.addEventListener("change", () => {
        const p = (this.playerTeam.players || []).find((x) => x.id === pid);
        if (!p) return;
        p.training = p.training || { focus: "general", intensity: "standard" };
        p.training[field] = sel.value;
        try {
          GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
        } catch (e) {}
      });
    });
    // "Apply to all" — bulk-set both fields on every senior player.
    const applyBtn = document.getElementById("chTrainingApplyAll");
    if (applyBtn) {
      applyBtn.addEventListener("click", () => {
        const focus = document.getElementById("chTrainingDefaultFocus").value;
        const intensity = document.getElementById("chTrainingDefaultIntensity").value;
        (this.playerTeam.players || []).forEach((p) => {
          p.training = { focus, intensity };
        });
        try {
          GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
        } catch (e) {}
        this._renderClubhouseTraining();
      });
    }
  }

  _renderClubhouseSquad() {
    const listEl = document.getElementById("chSquadList");
    const team = this._currentClubhouseClub();
    if (!listEl || !team?.players) return;
    this._hideSquadDetail();

    // Backfill default contracts on the user's own squad so the
    // detail view can show wage/length (saves that pre-date the
    // contract system don't have them). Persist immediately so
    // the Manager's Office wage bill sees the same numbers.
    if (team === this.playerTeam && this._ensureSquadContracts) {
      this._ensureSquadContracts(team);
      try {
        GameStorage?.savePlayerTeam?.(this.playerTeam.serialize());
      } catch (e) {}
    }

    const isOwnTeam = !this._visitingClub;
    // World clubs carry slim "ghost" depth players who have no
    // attributes, no name, and aren't meant to be interactable.
    // Strip them from the visiting squad view so the list shows
    // only the named marquees.
    const visibleSquad = isOwnTeam
      ? team.players
      : team.players.filter((p) => !p.isGhost);
    // Own team splits into Starting 11 + Reserve so the manager
    // can plan subs. Visiting clubs collapse to a single
    // "Squads" section — XI selection is not the user's
    // concern there.
    const isOn = (id) => team.onField?.some((p) => p.id === id);
    const xi = isOwnTeam ? visibleSquad.filter((p) => isOn(p.id)) : [];
    const reserve = isOwnTeam ? visibleSquad.filter((p) => !isOn(p.id)) : [];
    const allSquad = isOwnTeam ? [] : visibleSquad;

    // Tab dispatch — default 'attributes'. Tab buttons live in the
    // ch-view-head; wired below so switching re-renders in place.
    if (!this._squadTab) this._squadTab = "attributes";
    document.querySelectorAll(".ch-squad-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.squadTab === this._squadTab);
      // Re-bind by clone to keep listeners idempotent.
      const fresh = btn.cloneNode(true);
      btn.parentNode.replaceChild(fresh, btn);
      fresh.addEventListener("click", () => {
        this._squadTab = fresh.dataset.squadTab;
        this._renderClubhouseSquad();
      });
    });
    listEl.classList.toggle(
      "squad-tab-performance",
      this._squadTab === "performance",
    );

    // CM 03/04-style attribute grid. Columns chosen to mirror the
    // canonical squad-attributes view: identity → summary → physical →
    // technical → mental → defensive → goalkeeping → fitness.
    // Each attribute cell is colour-tiered by value via `_attTone`.
    const COLS_ATTRIBUTES = [
      // [key, label, group ('id' | 'sum' | 'phy' | 'tec' | 'men' | 'def' | 'gk' | 'fit')]
      ["num", "#", "id"],
      ["name", "Name", "id"],
      ["pos", "Pos", "id"],
      ["age", "Age", "id"],
      ["ovr", "OVR", "sum"],
      ["pace", "Pac", "phy"],
      ["stamina", "Stm", "phy"],
      ["strength", "Str", "phy"],
      ["finishing", "Fin", "tec"],
      ["passing", "Pas", "tec"],
      ["dribbling", "Drb", "tec"],
      ["crossing", "Crs", "tec"],
      ["heading", "Hed", "tec"],
      ["tackling", "Tck", "def"],
      ["marking", "Mrk", "def"],
      ["positioning", "Pos", "def"],
      ["vision", "Vis", "men"],
      ["creativity", "Cre", "men"],
      ["offTheBall", "OtB", "men"],
      ["composure", "Cmp", "men"],
      ["determination", "Det", "men"],
      ["anticipation", "Ant", "men"],
      ["reflexes", "Ref", "gk"],
      ["handling", "Hnd", "gk"],
      ["condition", "Cnd", "fit"],
      ["naturalFitness", "NF", "fit"],
      ["form", "Form", "form"], // Rolling avg of last 10 ratings
    ];

    // Performance columns — career-stat aggregates (filled by
    // _mergeMatchStatsIntoCareer at endMatch). Shared identity
    // columns first, then Apps / Min / Gls / Asst (totals) and
    // averages per match where they make more sense.
    const COLS_PERFORMANCE = [
      ["num", "#", "id"],
      ["name", "Name", "id"],
      ["pos", "Pos", "id"],
      ["age", "Age", "id"],
      ["apps", "App", "count"],
      ["minutes", "Min", "count"],
      ["goals", "Gls", "count"],
      ["assists", "Ast", "count"],
      ["keyPasses", "KP", "count"],
      ["shots", "Sht", "count"],
      ["shotsOnTarget", "SoT", "count"],
      ["saves", "Sv", "count"],
      ["tackles", "Tck", "count"],
      ["interceptions", "Int", "count"],
      ["clearances", "Clr", "count"],
      ["aerialDuelsWon", "AD", "count"],
      ["crosses", "Crs", "count"],
      ["dribblesPast", "Drb", "count"],
      ["fouls", "Fls", "count"],
      ["yellowCards", "Y", "card-y"],
      ["redCards", "R", "card-r"],
      ["distanceCovered", "Km", "avg"],
      ["passPct", "Pas%", "passpct"],
      ["avgRating", "Avg", "rating"],
      ["form", "Form", "form"],
    ];

    const COLS =
      this._squadTab === "performance" ? COLS_PERFORMANCE : COLS_ATTRIBUTES;

    const attTone = (v) => {
      if (v == null) return "att-na";
      if (v >= 85) return "att-elite";
      if (v >= 75) return "att-good";
      if (v >= 65) return "att-ok";
      if (v >= 55) return "att-low";
      return "att-poor";
    };

    const headerHtml =
      `<div class="ch-squad-head">` +
      COLS.map(([key, lbl, group]) => {
        const cls = `csh-${key} csh-grp-${group}`;
        return `<span class="${cls}">${lbl}</span>`;
      }).join("") +
      `</div>`;

    // 1–10 rating tier → colour class for the Form / Avg cells.
    const ratingTone = (v) => {
      if (v == null) return "att-na";
      if (v >= 7.5) return "att-elite";
      if (v >= 7.0) return "att-good";
      if (v >= 6.5) return "att-ok";
      if (v >= 6.0) return "att-low";
      return "att-poor";
    };

    // Pass% colour scale (0–100 %).
    const passPctTone = (pct) => {
      if (pct == null) return "att-na";
      if (pct >= 90) return "att-elite";
      if (pct >= 82) return "att-good";
      if (pct >= 72) return "att-ok";
      if (pct >= 60) return "att-low";
      return "att-poor";
    };

    const cellHtml = (p, [key, _lbl, group]) => {
      // Identity columns are shared by both tabs.
      if (group === "id") {
        if (key === "num")
          return `<span class="csc-num">${p.number ?? "·"}</span>`;
        if (key === "name") {
          const flag = p.flag ? `<span class="csc-flag">${p.flag}</span>` : "";
          const status = this._playerStatusIcons(p);
          return `<span class="csc-name">${flag}${p.name}${status}</span>`;
        }
        if (key === "pos")
          return `<span class="csc-pos">${this._positionDisplay(p)}</span>`;
        if (key === "age")
          return `<span class="csc-age">${p.age ?? "·"}</span>`;
      }

      // ── Performance-tab cells ─────────────────────────────
      if (
        group === "count" ||
        group === "card-y" ||
        group === "card-r" ||
        group === "avg" ||
        group === "passpct" ||
        group === "rating"
      ) {
        const c = p.career || {};
        const apps = c.appearances || 0;
        if (key === "apps")
          return `<span class="csc-att csc-count">${apps || "·"}</span>`;
        if (key === "minutes")
          return `<span class="csc-att csc-count">${c.minutes || "·"}</span>`;
        if (key === "goals")
          return `<span class="csc-att csc-count">${c.goals || "·"}</span>`;
        if (key === "assists")
          return `<span class="csc-att csc-count">${c.assists || "·"}</span>`;
        if (key === "keyPasses")
          return `<span class="csc-att csc-count">${c.keyPasses || "·"}</span>`;
        if (key === "shots")
          return `<span class="csc-att csc-count">${c.shots || "·"}</span>`;
        if (key === "shotsOnTarget")
          return `<span class="csc-att csc-count">${c.shotsOnTarget || "·"}</span>`;
        if (key === "saves")
          return `<span class="csc-att csc-count">${c.saves || "·"}</span>`;
        if (key === "tackles")
          return `<span class="csc-att csc-count">${c.tackles || "·"}</span>`;
        if (key === "interceptions")
          return `<span class="csc-att csc-count">${c.interceptions || "·"}</span>`;
        if (key === "clearances")
          return `<span class="csc-att csc-count">${c.clearances || "·"}</span>`;
        if (key === "aerialDuelsWon")
          return `<span class="csc-att csc-count">${c.aerialDuelsWon || "·"}</span>`;
        if (key === "crosses")
          return `<span class="csc-att csc-count">${c.crosses || "·"}</span>`;
        if (key === "dribblesPast")
          return `<span class="csc-att csc-count">${c.dribblesPast || c.dribbles || "·"}</span>`;
        if (key === "fouls")
          return `<span class="csc-att csc-count">${c.fouls || "·"}</span>`;
        if (key === "distanceCovered") {
          const km = c.distanceCovered || 0;
          return `<span class="csc-att csc-avg">${km > 0 ? km.toFixed(1) : "·"}</span>`;
        }
        if (key === "yellowCards") {
          const y = c.yellowCards || 0;
          return `<span class="csc-att csc-count ${y > 0 ? "card-y-tone" : "att-na"}">${y || "·"}</span>`;
        }
        if (key === "redCards") {
          const r = c.redCards || 0;
          return `<span class="csc-att csc-count ${r > 0 ? "card-r-tone" : "att-na"}">${r || "·"}</span>`;
        }
        if (key === "shotsPerMatch") {
          const v = apps ? (c.shots || 0) / apps : null;
          return `<span class="csc-att csc-avg">${v != null ? v.toFixed(1) : "·"}</span>`;
        }
        if (key === "tacklesPerMatch") {
          const v = apps ? (c.tackles || 0) / apps : null;
          return `<span class="csc-att csc-avg">${v != null ? v.toFixed(1) : "·"}</span>`;
        }
        if (key === "passPct") {
          const passes = c.passes || 0;
          const pct =
            passes > 0
              ? Math.round(((c.passesCompleted || 0) / passes) * 100)
              : null;
          const display = pct == null ? "·" : `${pct}%`;
          return `<span class="csc-att csc-passpct ${passPctTone(pct)}">${display}</span>`;
        }
        if (key === "avgRating") {
          const avg = this._averageForm(p);
          const display = avg == null ? "·" : avg.toFixed(1);
          return `<span class="csc-att csc-avg-rating ${ratingTone(avg)}">${display}</span>`;
        }
      }

      // ── Attributes-tab cells ──────────────────────────────
      if (key === "ovr") {
        const ovr = Math.round(p.overall || this.calculateOverall(p) || 60);
        return `<span class="csc-att csc-ovr ${attTone(ovr)}">${ovr}</span>`;
      }
      if (group === "form") {
        // Show the last 5 ratings as a hyphen-joined sequence
        // (oldest → newest, left → right) e.g. "6-7-6-8-9".
        // Each digit is the rating rounded to nearest integer;
        // the cell colour reflects the most recent rating, since
        // that's what "current form" means.
        const list = Array.isArray(p.formRatings)
          ? p.formRatings.slice(-5)
          : [];
        if (!list.length) {
          return `<span class="csc-att csc-form att-na" title="No matches played yet">·</span>`;
        }
        const display = list.map((r) => Math.round(r)).join("-");
        const latest = list[list.length - 1];
        const avg = this._averageForm(p);
        const tip = `Last ${list.length} ratings — avg ${avg?.toFixed(1) ?? "–"}`;
        return `<span class="csc-att csc-form ${ratingTone(latest)}" title="${tip}">${display}</span>`;
      }
      const v = typeof p[key] === "number" ? Math.round(p[key]) : null;
      // Dim GK-only attributes for outfielders (they're irrelevant)
      const dim = group === "gk" && p.position !== "GK" ? " csc-dim" : "";
      const display = v == null ? "·" : v;
      return `<span class="csc-att ${attTone(v)}${dim}">${display}</span>`;
    };

    const rowHtml = (p) => {
      const cells = COLS.map((col) => cellHtml(p, col)).join("");
      const stat = this._playerRowStatusClass(p);
      return `<div class="ch-squad-row${stat ? " " + stat : ""}" data-player-id="${p.id}">${cells}</div>`;
    };

    const section = (label, group) =>
      group.length
        ? `<div class="ch-squad-section-head">${label} (${group.length})</div>${group.map(rowHtml).join("")}`
        : "";

    listEl.innerHTML = isOwnTeam
      ? headerHtml + section("Starting 11", xi) + section("Reserve", reserve)
      : headerHtml + section("Squads", allSquad);

    // Persist the displayed ordering so the detail panel's Prev /
    // Next buttons walk through players in the same visual order
    // (Starting 11 → Reserve; or all squad for visits).
    this._squadOrder = isOwnTeam
      ? [...xi, ...reserve].map((p) => p.id)
      : allSquad.map((p) => p.id);

    listEl.querySelectorAll(".ch-squad-row").forEach((row) => {
      row.addEventListener("click", () => {
        // Use the team that's currently being viewed — visiting
        // a rival club means `this.playerTeam` is still the
        // user's own squad, NOT the squad in the list. Look up
        // by id against the rendered senior team.
        const pid = parseInt(row.dataset.playerId, 10);
        const club = this._currentClubhouseClub?.() || this.playerTeam;
        const p = (club?.players || []).find((x) => x.id === pid);
        if (!p) return;
        this._showSquadDetail(p);
      });
    });

    // Wire the detail-overlay controls once per render (cloneNode
    // wipes stale handlers from the previous render).
    const wireBtn = (id, fn) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      const fresh = btn.cloneNode(true);
      btn.parentNode.replaceChild(fresh, btn);
      fresh.addEventListener("click", fn);
    };
    wireBtn("chSquadCloseBtn", () => this._hideSquadDetail());
    wireBtn("chSquadPrevBtn", () => this._stepSquadDetail(-1));
    wireBtn("chSquadNextBtn", () => this._stepSquadDetail(+1));

    // Keyboard nav (bound once): Esc closes; ←/→ step through.
    if (!this._squadEscBound) {
      this._squadEscBound = true;
      document.addEventListener("keydown", (e) => {
        const overlay = document.getElementById("chSquadDetail");
        if (!overlay?.classList.contains("active")) return;
        if (e.key === "Escape") {
          this._hideSquadDetail();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          this._stepSquadDetail(-1);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          this._stepSquadDetail(+1);
        }
      });
    }
  }

  // Show/hide the absolutely-positioned detail overlay over the squad list.
  _showSquadDetail(player) {
    if (!player) return;
    // Track where in the displayed squad order this player sits so
    // Prev / Next can step from here. _squadOrder is filled by the
    // most recent _renderClubhouseSquad().
    this._squadIdx = (this._squadOrder || []).indexOf(player.id);
    this._renderSquadDetail(player);
    this._refreshSquadNav();
    this._highlightSquadRow(player.id);
    const overlay = document.getElementById("chSquadDetail");
    if (overlay) {
      overlay.classList.add("active");
      overlay.setAttribute("aria-hidden", "false");
    }
    // Swap the squad pane to detail mode — hides the table + tabs
    // so the player detail takes the whole pane instead of being
    // nested inside the grid.
    document.querySelector(".ch-view-squad")?.classList.add("is-detail");
    // Row-scroll no longer needed (the list is hidden), but keep
    // the call cheap-noop for the case where the user toggles back.
    document
      .querySelector(`.ch-squad-row[data-player-id="${player.id}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }

  // Move to the previous / next player in the displayed squad order.
  // Wraps at the ends (clicking Next on the last player jumps back to
  // the top), so the overlay never gets "stuck".
  _stepSquadDetail(delta) {
    const order = this._squadOrder || [];
    if (!order.length) return;
    const len = order.length;
    const idx = ((((this._squadIdx ?? 0) + delta) % len) + len) % len;
    const pid = order[idx];
    // Use the currently-viewed club (own or visiting) so Prev/Next
    // resolves against the squad that's actually rendered.
    const club = this._currentClubhouseClub?.() || this.playerTeam;
    const p = (club?.players || []).find((x) => x.id === pid);
    if (p) this._showSquadDetail(p);
  }

  // Update the "i / N" counter (Prev/Next are always enabled — we wrap).
  _refreshSquadNav() {
    const label = document.getElementById("chSquadNavLabel");
    const order = this._squadOrder || [];
    if (label) {
      label.textContent = order.length
        ? `${(this._squadIdx ?? 0) + 1} / ${order.length}`
        : "— / —";
    }
  }

  _highlightSquadRow(playerId) {
    document.querySelectorAll(".ch-squad-row").forEach((r) => {
      r.classList.toggle(
        "selected",
        parseInt(r.dataset.playerId, 10) === playerId,
      );
    });
  }

  _hideSquadDetail() {
    const overlay = document.getElementById("chSquadDetail");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.setAttribute("aria-hidden", "true");
    }
    // Restore the squad list + tab switch.
    document.querySelector(".ch-view-squad")?.classList.remove("is-detail");
    // Drop the "selected" highlight on whichever row was active
    document
      .querySelectorAll(".ch-squad-row.selected")
      .forEach((r) => r.classList.remove("selected"));
  }

  // Renders one player's full visible profile into the overlay body.
  // Hidden attributes (influence, luck) and the duplicate aliases
  // (shooting, speed, offensive, defensive — kept for legacy code
  // paths) are intentionally omitted.
  _renderSquadDetail(player) {
    const inner = document.getElementById("chSquadDetailInner");
    if (!inner) return;
    if (!player) {
      inner.innerHTML = "";
      return;
    }
    inner.innerHTML = this._buildPlayerDetailHTML(player);
    this._wirePerformancePagination(player);
    // Player's nationality + current club open their respective
    // detail views. Skipped during Tactic/Match by the helpers.
    this._wireNationLinks(inner);
    this._wireClubLinks(inner);

    // Action bar — branches by viewer context:
    //   own-team senior  → Demote to Youth
    //   own-team youth   → Promote to First Team
    //   rival-club senior → Make Bid (Phase 3b — inter-club transfer)
    const club = this._currentClubhouseClub?.() || this.playerTeam;
    if (!club) return;
    const isOwnTeam = club === this.playerTeam;
    const inSenior = (club.players || []).some((p) => p.id === player.id);
    const inYouth = (club.youthPlayers || []).some(
      (p) => p.id === player.id,
    );
    if (!inSenior && !inYouth) return;
    const actionBar = document.createElement("div");
    actionBar.style.cssText =
      "margin-top: 12px; padding: 10px; background: rgba(0,0,0,0.25); border-top: 1px solid rgba(255,215,0,0.3); display: flex; gap: 8px;";
    if (isOwnTeam && inYouth) {
      const btn = document.createElement("button");
      btn.textContent = "⬆ Promote to First Team";
      btn.style.cssText =
        "flex:1; padding: 8px; font-size: 12px; font-weight: bold; background: #2A8B2A; color: white; border: none; border-radius: 4px; cursor: pointer;";
      btn.addEventListener("click", () => {
        if (this._promoteFromYouth(player.id)) {
          this._renderClubhouseSquad();
          const promoted = (this.playerTeam.players || []).find(
            (p) => p.id === player.id,
          );
          this._showSquadDetail(promoted || player);
        }
      });
      actionBar.appendChild(btn);
    } else if (isOwnTeam && inSenior) {
      const btn = document.createElement("button");
      btn.textContent = "⬇ Demote to Youth";
      btn.style.cssText =
        "flex:1; padding: 8px; font-size: 12px; font-weight: bold; background: #6B4423; color: white; border: none; border-radius: 4px; cursor: pointer;";
      btn.addEventListener("click", () => {
        if (this._demoteToYouth(player.id)) {
          // Re-pick XI in case the demoted player was a starter.
          this.playerTeam.setupSquad(this.playerFormation);
          try {
            GameStorage.savePlayerTeam?.(this.playerTeam.serialize());
          } catch (e) {}
          this._renderClubhouseSquad();
          this._hideSquadDetail();
        }
      });
      actionBar.appendChild(btn);
      const listBtn = document.createElement("button");
      const isListed = player.transferListed?.status === "listed";
      listBtn.textContent = isListed
        ? "Remove from Transfer List"
        : `Transfer List · £${this._fmtMoney(this._estimatePlayerValue(player))}`;
      listBtn.style.cssText =
        "flex:1; padding: 8px; font-size: 12px; font-weight: bold; background: #2E5E88; color: white; border: none; border-radius: 4px; cursor: pointer;";
      listBtn.addEventListener("click", () => {
        const refresh = () => {
          this._renderClubhouseSquad();
          const fresh = (this.playerTeam.players || []).find(
            (p) => p.id === player.id,
          );
          this._showSquadDetail(fresh || player);
        };
        if (isListed) {
          if (this._clearSeniorTransferListed(player.id)) refresh();
          return;
        }
        this._openTransferListDialog(player.id, refresh);
      });
      actionBar.appendChild(listBtn);
      const releaseBtn = document.createElement("button");
      const severance = this._releaseSeverance(player);
      releaseBtn.textContent = `Release · £${this._fmtMoney(severance)}`;
      releaseBtn.style.cssText =
        "flex:1; padding: 8px; font-size: 12px; font-weight: bold; background: #8B1E1E; color: white; border: none; border-radius: 4px; cursor: pointer;";
      releaseBtn.addEventListener("click", () => {
        if (this._releaseSeniorPlayer(player.id)) {
          this.playerTeam.setupSquad(this.playerFormation);
          this._renderClubhouseSquad();
          this._hideSquadDetail();
        }
      });
      actionBar.appendChild(releaseBtn);
    } else if (!isOwnTeam && inSenior) {
      // Rival club's senior player → Make Bid. Skip ghost-tier
      // players (no attributes, just depth-fillers) so the bid
      // form doesn't open on someone the engine can't really
      // value.
      if (player.isGhost) return;
      const estValue = this._estimatePlayerValue(player);
      const btn = document.createElement("button");
      btn.innerHTML = `💷 Make Bid <span style="opacity:0.7;">(est. £${this._fmtMoney(estValue)})</span>`;
      btn.style.cssText =
        "flex:1; padding: 8px; font-size: 12px; font-weight: bold; background: #2C5AA0; color: white; border: none; border-radius: 4px; cursor: pointer;";
      btn.addEventListener("click", () => {
        this._hideSquadDetail();
        this._openTransferBidView(player, club);
      });
      actionBar.appendChild(btn);
    }
    if (actionBar.childElementCount > 0) inner.appendChild(actionBar);
  }

  // ─── Navigation stack (back / forward) ─────────────────────────
  // Pushes a labelled entry whose .apply() re-runs the navigation
  // (e.g. switch screen + set clubhouse view). The floating buttons
  // step through the stack without re-pushing.
  _initNavStack() {
    if (this._navStack) return; // idempotent
    this._navStack = [];
    this._navIdx = -1;
    const back = document.getElementById("navBackBtn");
    const fwd = document.getElementById("navFwdBtn");
    if (back) back.addEventListener("click", () => this._navBack());
    if (fwd) fwd.addEventListener("click", () => this._navForward());
    this._refreshNavButtons();
  }

  _navigateTo(label, applyFn) {
    if (!this._navStack) this._initNavStack();
    // Truncate any "forward" history — new branch
    if (this._navIdx < this._navStack.length - 1) {
      this._navStack = this._navStack.slice(0, this._navIdx + 1);
    }
    // Avoid pushing exact-same consecutive entry
    const last = this._navStack[this._navIdx];
    if (!last || last.label !== label) {
      this._navStack.push({ label, apply: applyFn });
      this._navIdx = this._navStack.length - 1;
    }
    applyFn();
    this._refreshNavButtons();
  }

  _navBack() {
    if (!this._navStack || this._navIdx <= 0) return;
    this._navIdx--;
    try {
      this._navStack[this._navIdx].apply();
    } catch (e) {
      console.warn("nav back failed", e);
    }
    this._refreshNavButtons();
  }

  _navForward() {
    if (!this._navStack || this._navIdx >= this._navStack.length - 1) return;
    this._navIdx++;
    try {
      this._navStack[this._navIdx].apply();
    } catch (e) {
      console.warn("nav forward failed", e);
    }
    this._refreshNavButtons();
  }

  _refreshNavButtons() {
    const backDisabled = !this._navStack || this._navIdx <= 0;
    const fwdDisabled =
      !this._navStack || this._navIdx >= this._navStack.length - 1;
    const label = this._navStack?.[this._navIdx]?.label || "—";

    // Desktop rail nav pill + mobile footer nav pill share the same
    // semantics; keep them in lockstep.
    ["navBackBtn", "mobileNavBackBtn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = backDisabled;
    });
    ["navFwdBtn", "mobileNavFwdBtn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = fwdDisabled;
    });
    ["navLabel", "mobileNavLabel"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = label;
    });
  }

  // Simple hash of a string → 32-bit unsigned int. Used to derive
  // deterministic-but-varied city / stadium info from the city name.
  _hashStr(s) {
    let h = 5381;
    for (let i = 0; i < (s || "").length; i++)
      h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h;
  }

  // Procedural city stats — population, area, climate, today's weather.
  // Major cities (capitals / large hubs) get higher numbers; smaller
  // cities scale down. Values are deterministic per city name so the
  // user's club always shows the same numbers across sessions.
  _cityInfo(cityName, nation) {
    if (!cityName) return null;
    const h = this._hashStr(cityName);
    // Position in the nation's city list — earlier = bigger.
    const cities = nation?.cities || [];
    const idx = Math.max(
      0,
      cities.findIndex((c) => c.name === cityName),
    );
    const size = cities.length || 1;
    const tier = idx / Math.max(1, size - 1); // 0 = biggest, 1 = smallest

    // Population: 9.5M (top) → 90k (bottom). Slight randomness per city.
    const popBase = Math.round(9500 * Math.pow(0.55, tier * 3)); // in thousands
    const popJitter = (h % 1500) - 750;
    const populationK = Math.max(60, popBase + popJitter);

    // Area in km² — capitals 1500–3500, small cities 50–250.
    const areaBase = Math.round(2500 * Math.pow(0.62, tier * 2.4));
    const areaJitter = ((h >> 8) % 400) - 200;
    const area = Math.max(45, areaBase + areaJitter);

    // Climate band from the nation's code (Southeast Asia is mostly
    // tropical / equatorial / monsoonal; the lookup gives a label).
    const climateByCode = {
      VN: "Tropical · monsoon",
      TH: "Tropical savanna",
      ID: "Equatorial · rainforest",
      MY: "Equatorial · humid",
      PH: "Tropical · typhoon belt",
      SG: "Equatorial · humid",
      LA: "Tropical · monsoon",
      KH: "Tropical · monsoon",
      MM: "Tropical · monsoon",
      BN: "Equatorial · humid",
      TL: "Tropical · two seasons",
    };
    const climate = climateByCode[nation?.code] || "Tropical";

    // Today's weather — temperature (°C) + condition. Tropical SEA
    // sits roughly 24–34 °C year-round; we shake the value by both
    // the city hash and the current in-game month.
    const dateISO =
      typeof GameStorage !== "undefined" ? GameStorage.loadCurrentDate() : null;
    const month = dateISO ? new Date(dateISO).getUTCMonth() + 1 : 6;
    const seasonal = Math.abs(7 - month) <= 2 ? -2 : 0; // mid-year a touch cooler
    const tempC = 26 + ((h >> 4) % 6) + seasonal; // 24–32 °C
    const wOpts = [
      "☀ Sunny",
      "⛅ Partly cloudy",
      "🌧 Light rain",
      "⛈ Thunderstorms",
      "🌥 Overcast",
    ];
    const condition = wOpts[(h >> 12) % wOpts.length];

    return {
      population:
        populationK >= 1000
          ? (populationK / 1000).toFixed(populationK >= 5000 ? 1 : 2) + " M"
          : populationK.toLocaleString() + " k",
      area: area.toLocaleString() + " km²",
      climate,
      weather: `${tempC}°C · ${condition}`,
    };
  }

  // Procedural stadium stats — capacity + ticket prices derived from
  // the club's budget. Bigger clubs get a bigger ground and pricier
  // seats. Returns formatted strings ready for the info card.
  _stadiumInfo(club) {
    if (!club) return null;
    const budget = club.budget || 60;
    // Capacity 8 k (small) → 65 k (mega). Logarithmic-ish scale.
    const cap = Math.round(
      7000 + (budget / 100) * 35000 + Math.pow(budget / 100, 1.7) * 12000,
    );
    // Ticket bands: standard = ~£12 + budget-scaled premium = ~£60+
    const standard = Math.round(10 + budget * 0.45);
    const premium = Math.round(40 + budget * 1.8);
    // Year founded — older for capital sides, newer for upstarts.
    const h = this._hashStr(club.clubName || "X");
    const founded = 1900 + (h % 80);
    return {
      name: `${club.cityName || club.clubName || "Home"} Stadium`,
      capacity: cap.toLocaleString() + " seats",
      standardPrice: "£" + standard,
      premiumPrice: "£" + premium,
      founded,
    };
  }

  // Compact shirt SVG used by the Kits card. Body + sleeves + collar,
  // coloured with `color`. label sits underneath.
  _renderKitSVG(color, label) {
    const c = color || "#888";
    return `
                <div class="ch-kit">
                    <svg viewBox="0 0 100 110" xmlns="http://www.w3.org/2000/svg" class="ch-kit-svg">
                        <path d="M30 18 L42 14 L50 18 L58 14 L70 18 L86 32 L78 42 L70 36 L70 96 L30 96 L30 36 L22 42 L14 32 Z"
                              fill="${c}" stroke="#0a0a0a" stroke-width="1.2" stroke-linejoin="round"/>
                        <path d="M42 14 L50 26 L58 14" fill="none" stroke="#0a0a0a" stroke-width="1.2" stroke-linejoin="round"/>
                        <path d="M30 36 L30 50 L24 50" fill="none" stroke="rgba(0,0,0,0.20)" stroke-width="1"/>
                        <path d="M70 36 L70 50 L76 50" fill="none" stroke="rgba(0,0,0,0.20)" stroke-width="1"/>
                    </svg>
                    <span class="ch-kit-label">${label}</span>
                </div>`;
  }

  // Fills the three Stadium-view info cards (Kits / City / Stadium).
  // Reads from _currentClubhouseClub() so it works both for the
  // user's own stadium and for any club they're visiting.
  _renderStadiumExtras() {
    const visiting = this._visitingClub;
    const team = visiting || this.playerTeam;
    const mgr =
      typeof GameStorage !== "undefined" ? GameStorage.loadManager() : null;
    const league =
      typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : null;
    const club =
      visiting ||
      (Array.isArray(league) ? league.find((c) => c.isUserClub) : null);
    // Domestic league is single-nation so the user's nation applies to
    // every other club too — keeps city / climate lookups working.
    const nation = mgr?.nation ? getNationByCode(mgr.nation) : null;
    const cityName = club?.cityName || (visiting ? "" : mgr?.city);

    // ── Kits card ───────────────────────────────────────────────
    const home = team?.homeColor || team?.jerseyColor || "#FFD700";
    const away =
      team?.awayColor ||
      (typeof Team !== "undefined" ? Team.computeAwayColor(home) : "#FFFFFF");
    const kitsEl = document.getElementById("chKitsBody");
    if (kitsEl) {
      kitsEl.innerHTML = `
                        ${this._renderKitSVG(home, "Home")}
                        ${this._renderKitSVG(away, "Away")}
                    `;
    }

    // ── City card ───────────────────────────────────────────────
    const cityEl = document.getElementById("chCityBody");
    if (cityEl) {
      const ci = this._cityInfo(cityName, nation);
      if (!ci) {
        cityEl.innerHTML = `<div class="ch-stad-empty">No city data.</div>`;
      } else {
        cityEl.innerHTML = `
                            <div class="ch-stad-row"><span class="csl-key">Name</span><span class="csl-val">${cityName}</span></div>
                            <div class="ch-stad-row"><span class="csl-key">Population</span><span class="csl-val">${ci.population}</span></div>
                            <div class="ch-stad-row"><span class="csl-key">Area</span><span class="csl-val">${ci.area}</span></div>
                            <div class="ch-stad-row"><span class="csl-key">Climate</span><span class="csl-val">${ci.climate}</span></div>
                            <div class="ch-stad-row"><span class="csl-key">Today</span><span class="csl-val">${ci.weather}</span></div>
                        `;
      }
    }

    // ── Stadium card ────────────────────────────────────────────
    const stadEl = document.getElementById("chStadBody");
    if (stadEl) {
      const si = this._stadiumInfo(
        club || { cityName, clubName: team?.clubName, budget: team?.budget },
      );
      if (!si) {
        stadEl.innerHTML = `<div class="ch-stad-empty">No stadium data.</div>`;
      } else {
        stadEl.innerHTML = `
                            <div class="ch-stad-row"><span class="csl-key">Ground</span><span class="csl-val">${si.name}</span></div>
                            <div class="ch-stad-row"><span class="csl-key">Capacity</span><span class="csl-val">${si.capacity}</span></div>
                            <div class="ch-stad-row"><span class="csl-key">Founded</span><span class="csl-val">${si.founded}</span></div>
                            <div class="ch-stad-row"><span class="csl-key">Standard</span><span class="csl-val">${si.standardPrice}</span></div>
                            <div class="ch-stad-row"><span class="csl-key">Premium</span><span class="csl-val">${si.premiumPrice}</span></div>
                        `;
      }
    }
  }

  // Renders a stylised football stadium into the #chStadium slot —
  // outer ring of stands, oval pitch, centre circle + halfway line,
  // floodlight cones, and the kit-colour seats in the lower tier.
  _renderStadiumSVG(kitColor) {
    const slot = document.getElementById("chStadium");
    if (!slot) return;
    const c = kitColor || "#FFD700";
    slot.innerHTML = `
                    <svg viewBox="0 0 200 130" xmlns="http://www.w3.org/2000/svg">
                        <!-- Sky / stand back -->
                        <defs>
                            <linearGradient id="chSky" x1="0" x2="0" y1="0" y2="1">
                                <stop offset="0" stop-color="#0a1428"/><stop offset="1" stop-color="#1c3960"/>
                            </linearGradient>
                            <radialGradient id="chPitch" cx="0.5" cy="0.5" r="0.6">
                                <stop offset="0" stop-color="#268f26"/><stop offset="1" stop-color="#155515"/>
                            </radialGradient>
                            <radialGradient id="chLight" cx="0.5" cy="0" r="0.9">
                                <stop offset="0" stop-color="rgba(255,250,200,0.65)"/>
                                <stop offset="1" stop-color="rgba(255,250,200,0)"/>
                            </radialGradient>
                        </defs>
                        <rect width="200" height="130" fill="url(#chSky)"/>
                        <!-- Floodlights -->
                        <ellipse cx="40" cy="20" rx="40" ry="22" fill="url(#chLight)"/>
                        <ellipse cx="160" cy="20" rx="40" ry="22" fill="url(#chLight)"/>
                        <!-- Outer stadium shell (stands) -->
                        <ellipse cx="100" cy="85" rx="92" ry="40" fill="#1a1a1a" stroke="#333" stroke-width="0.8"/>
                        <!-- Upper-tier seats -->
                        <ellipse cx="100" cy="80"  rx="86" ry="34" fill="#2a2a2a"/>
                        <!-- Lower tier seats in kit colour -->
                        <ellipse cx="100" cy="84"  rx="78" ry="30" fill="${c}" opacity="0.32"/>
                        <ellipse cx="100" cy="84"  rx="78" ry="30" fill="none" stroke="${c}" stroke-width="0.6" opacity="0.7"/>
                        <!-- Pitch -->
                        <ellipse cx="100" cy="86" rx="70" ry="24" fill="url(#chPitch)"/>
                        <!-- Mowing stripes -->
                        <ellipse cx="100" cy="86" rx="60" ry="20" fill="rgba(255,255,255,0.05)"/>
                        <ellipse cx="100" cy="86" rx="40" ry="13" fill="rgba(255,255,255,0.04)"/>
                        <!-- Halfway line + centre circle + spot -->
                        <line x1="100" y1="63" x2="100" y2="109" stroke="#fff" stroke-width="0.5" opacity="0.7"/>
                        <ellipse cx="100" cy="86" rx="10" ry="4" fill="none" stroke="#fff" stroke-width="0.5" opacity="0.7"/>
                        <circle  cx="100" cy="86" r="0.7" fill="#fff" opacity="0.85"/>
                        <!-- Goals (just hinted at) -->
                        <rect x="28" y="83" width="3" height="6" fill="#fff" opacity="0.6"/>
                        <rect x="169" y="83" width="3" height="6" fill="#fff" opacity="0.6"/>
                        <!-- Floodlight pylons -->
                        <line x1="22" y1="58" x2="22" y2="20"   stroke="#444" stroke-width="1"/>
                        <line x1="178" y1="58" x2="178" y2="20" stroke="#444" stroke-width="1"/>
                        <rect x="17" y="14" width="10" height="6" fill="#222" stroke="#555" stroke-width="0.4"/>
                        <rect x="173" y="14" width="10" height="6" fill="#222" stroke="#555" stroke-width="0.4"/>
                    </svg>
                `;
  }

  // Quick league table modal (re-uses .modal-overlay styling)
  _showLeagueModal() {
    const league =
      typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : null;
    let modal = document.getElementById("leagueModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "leagueModal";
      modal.className = "modal-overlay";
      document.body.appendChild(modal);
    }
    if (!league || !league.length) {
      modal.innerHTML = `<div class="modal-card"><div class="modal-head"><span>League Table</span><button class="modal-close">×</button></div><div class="modal-body"><p style="color:#888;text-align:center;padding:24px">No league generated yet.</p></div></div>`;
    } else {
      const ordered =
        typeof LeagueGenerator !== "undefined"
          ? LeagueGenerator.sortTable(league)
          : league;
      modal.innerHTML = `
                        <div class="modal-card modal-card-wide">
                            <div class="modal-head">
                                <span>League Table</span>
                                <button class="modal-close" aria-label="Close">×</button>
                            </div>
                            <div class="modal-body">
                                <div class="league-preview">
                                    <div class="league-row header">
                                        <span class="lp-num">#</span><span></span><span class="lp-name">Club</span>
                                        <span class="lp-num">P</span><span class="lp-num">W</span><span class="lp-num">D</span>
                                        <span class="lp-num">L</span><span class="lp-num">GF:GA</span><span class="lp-num">Pts</span>
                                    </div>
                                    ${ordered
                                      .map(
                                        (c, i) => `
                                        <div class="league-row ${c.isUserClub ? "user-club" : ""}">
                                            <span class="lp-num">${i + 1}</span>
                                            <span class="lp-crest" style="background:${c.jerseyColor};"></span>
                                            <span class="lp-name">${c.clubName}</span>
                                            <span class="lp-num">${c.played}</span>
                                            <span class="lp-num">${c.wins}</span>
                                            <span class="lp-num">${c.draws}</span>
                                            <span class="lp-num">${c.losses}</span>
                                            <span class="lp-num">${c.goalsFor}:${c.goalsAgainst}</span>
                                            <span class="lp-num">${c.points}</span>
                                        </div>
                                    `,
                                      )
                                      .join("")}
                                </div>
                            </div>
                        </div>`;
    }
    modal.classList.add("active");
    modal
      .querySelector(".modal-close")
      .addEventListener("click", () => modal.classList.remove("active"));
    modal.onclick = (e) => {
      if (e.target === modal) modal.classList.remove("active");
    };
  }

  // Player's intrinsic overall — always against their PRIMARY
  // (natural) position. Single source of truth: the stored
  // `player.overall` (set at creation via Team.computeOverall),
  // or a fresh Team.computeOverall pass for the natural position
  // when the cached value is missing (legacy saves, regens, etc).
  //
  // Previously this instance method had its own weight table that
  // diverged from Team.computeOverall — same player produced
  // different numbers in Squad view (which reads p.overall) and
  // Formation View (which read this method). Now everything
  // routes through the same calculation.
  calculateOverall(player) {
    if (!player) return 60;
    if (typeof player.overall === "number" && player.overall > 0) {
      return Math.round(player.overall);
    }
    if (typeof Team !== "undefined" && Team.computeOverall) {
      const pos = player.naturalPosition || player.position || "CM";
      return Math.round(Team.computeOverall(pos, player));
    }
    // Last-ditch fallback for some hypothetical environment
    // where Team isn't loaded yet (shouldn't happen in
    // practice — Team is defined before the simulator class).
    return 60;
  }

  setTactic(key, value) {
    this.tactics[key] = value;
    document
      .querySelectorAll(`.tactic-btn[data-tactic="${key}"]`)
      .forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.value === value);
      });
    // keep legacy teamInstruction in sync with mentality
    const mentMap = {
      "ultra-def": "defensive",
      defensive: "defensive",
      normal: "neutral",
      attacking: "offensive",
      "gung-ho": "offensive",
    };
    this.teamInstruction = mentMap[this.tactics.mentality] || "neutral";
    if (typeof GameStorage !== "undefined") {
      GameStorage.saveTactics(this.tactics, this.playerFormation);
    }
  }

  // Tiered colour scale for an overall rating (0–100):
  // red → yellow → grey → light green → dark green → purple
  _overallColor(score) {
    if (score >= 90) return "#C084FC"; // purple — legendary
    if (score >= 80) return "#16A34A"; // dark green — great
    if (score >= 70) return "#86EFAC"; // light green — good
    if (score >= 60) return "#A0A0A0"; // grey — average
    if (score >= 50) return "#FACC15"; // yellow — poor
    return "#EF4444"; // red — terrible
  }

  // Stamina bar colour scale: red → yellow → green
  _staminaColor(stamina) {
    if (stamina < 30) return "#EF4444";
    if (stamina < 60) return "#FACC15";
    return "#22C55E";
  }

  // ─── Per-player match performance stats ──────────────────────────────────
  // Tracks dribbles, passes, shots, duels won, and minutes played per player so the
  // post-match result screen can show individual performance.

  // Reset per-player stats and mark every starter as on-field from minute 0.
  // Stats live on the player object directly (see generatePlayers), so each team's
  // players have their own independent stats — no shared map / ID collisions.
  _initPlayerStats() {
    const reset = (p) => {
      p.stats = p.stats || {};
      // Existing counters
      p.stats.dribblesPast = 0; // successful (renamed from `dribbles`)
      p.stats.dribblesAttempted = 0; // including failed take-ons
      p.stats.passes = 0;
      p.stats.passesCompleted = 0;
      p.stats.shots = 0;
      p.stats.shotsOnTarget = 0;
      p.stats.tacklesAttempted = 0; // every tackle try
      p.stats.tackles = 0; // tackles won
      p.stats.fouls = 0;
      p.stats.yellowCards = 0;
      p.stats.redCards = 0;
      p.stats.goalsScored = 0;
      p.stats.assistsGiven = 0;
      p.stats.minutesPlayed = 0;
      p.stats.subbedOnMinute = null;
      p.stats.rating = 0;
      // Tier 3 — full CM 03/04 set
      p.stats.saves = 0; // GK
      p.stats.crosses = 0;
      p.stats.crossesCompleted = 0;
      p.stats.interceptions = 0;
      p.stats.clearances = 0;
      p.stats.aerialDuelsWon = 0; // headers won (defensive + duels)
      p.stats.groundDuelsWon = 0; // alias of `tackles` for completeness
      p.stats.keyPasses = 0; // pass leading to a shot, not a goal
      p.stats.foulsSuffered = 0;
      p.stats.freeKicksTaken = 0;
      p.stats.cornersTaken = 0;
      p.stats.distanceCovered = 0; // km, accrued each tick
      // Backwards-compat: keep `dribbles` and `duelsWon` writable
      // so any legacy reader gets sensible totals.
      p.stats.dribbles = 0;
      p.stats.duelsWon = 0;
      p.injuryUntil = null;
    };
    this.playerTeam?.players?.forEach(reset);
    this.cpuTeam?.players?.forEach(reset);
    this.playerTeam?.onField?.forEach((p) => {
      if (p.stats) p.stats.subbedOnMinute = 0;
    });
    this.cpuTeam?.onField?.forEach((p) => {
      if (p.stats) p.stats.subbedOnMinute = 0;
    });
  }

  _addStat(player, key, n = 1) {
    if (!player?.stats) return;
    player.stats[key] = (player.stats[key] || 0) + n;
  }

  // ─── Carrier-pursuit hook ─────────────────────────────────────
  // Called every time a player gains possession. Computes the
  // tempo-derived time-on-ball, the next event the carrier is
  // committing to, the geometric pursuers, and an interception
  // pre-roll. If a pursuer wins the roll, the turnover is applied
  // immediately (event line + stats + attack-team flip); otherwise
  // the decision is logged for inspection and the engine's regular
  // event loop continues unmodified.
  //
  // Live engine only (needs matchFlow for live pitch coords). In
  // NonLive mode the matchFlow is null, so this is a no-op — the
  // legacy event router still works.
  _onBallReceived(carrierId) {
    if (carrierId == null) return null;
    // GKs catch passes but the pursuit model isn't designed for
    // them (no zone events, no carry runs). Skip.
    if (carrierId === 0 || carrierId === 100) return null;
    if (typeof CarrierPursuit === "undefined") return null;

    if (!this.pursuit) this.pursuit = new CarrierPursuit(this);
    const decision = this.pursuit.decide(carrierId);
    if (!decision) return null;

    // Ring-buffer the decision so the test harness / debug panel
    // can inspect what the system is computing.
    this._pursuitLog.push({
      minute: this.rules.getMatchMinute(this.timeRemaining),
      carrierId,
      event: decision.event,
      zone: decision.zone,
      timeOnBall: Math.round(decision.timeOnBall),
      pursuers: decision.pursuers?.length || 0,
      intercepted: decision.intercepted,
    });
    if (this._pursuitLog.length > 200) this._pursuitLog.shift();

    // Live-engine visuals — animate committed pursuers toward their
    // projected foot on the carrier path, with each pursuer's walk
    // duration set to their geometric arrival time. The intercepting
    // pursuer (if any) gets a faster, decisive close; non-intercepting
    // pursuers still move (visible pressure) but a shade slower so
    // the carrier visibly outpaces them.
    this._animatePursuers(decision);

    // Intent-aware support runs — dispatch teammate runs NOW (during
    // the carrier window) so they're in position by the time the
    // event fires. The carrier's own knowledge of "what's coming" is
    // the missing ingredient the legacy event-driven `_scheduleSupportRuns`
    // call couldn't have: it fired AFTER the event, not before.
    this._dispatchCarrierIntentRuns(decision, carrierId);

    if (decision.intercepted) {
      this._applyInterception(carrierId, decision);
    }
    return decision;
  }

  // Map the pre-committed event → a support-run kind, then ask the
  // engine to dispatch 2-3 teammate runs ahead of the event firing.
  _dispatchCarrierIntentRuns(decision, carrierId) {
    if (!this.matchFlow) return;
    if (!this.matchFlow._scheduleSupportRuns) return;
    const team = carrierId < 100 ? "player" : "cpu";
    const dir = team === "player" ? 1 : -1;
    const target = decision.target || null;
    const anchor = target
      ? { pitchX: target.x, pitchY: target.y }
      : null;

    // Kind map. Hold + shortPass / longPass / dribble all get the
    // gentle 'pass' overlap. throughBall / longPass-into-attacking-
    // third / cross / shot get specialised runs.
    const kindByEvent = {
      hold:        null,           // no support runs — carrier waits
      shortPass:   "pass",
      longPass:    "longBall",
      throughBall: "throughBall",
      dribble:     "pass",
      carry:       "carry",
      cross:       "cross_prep",
      shot:        "shot",
    };
    const kind = kindByEvent[decision.event];
    if (!kind) return;

    this.matchFlow._scheduleSupportRuns(team, { kind, anchor, dir });
  }

  // Push each committed pursuer toward their projected foot on the
  // carrier path. Lives in the simulator (not the pursuit module) so
  // the visual touch lives next to other animation helpers and stays
  // Live-only (matchFlow gated). NonLive is a no-op.
  _animatePursuers(decision) {
    if (!this.matchFlow) return;
    const flow = this.matchFlow;
    if (!flow._move) return;
    const pursuers = decision.intercepted
      ? [decision.pursuer]
      : (decision.pursuers || []);
    if (!pursuers.length) return;
    for (const pu of pursuers) {
      if (pu?.id == null || !pu.foot) continue;
      // t_pursuer is seconds; convert to ms. Tighten the close for
      // the actual interceptor so the dot arrives sharply at the foot.
      const baseMs = Math.max(180, pu.t_pursuer * 1000);
      const ms = decision.intercepted && pu === decision.pursuer
        ? baseMs * 0.85
        : baseMs;
      flow._move(pu.id, pu.foot.x, pu.foot.y, ms);
    }
  }

  // Loose-ball race. Pick the nearest outfielder from each side to
  // (ballX, ballY) and race them. Inside a 150 ms tie window the
  // result is a strength/determination duel. The winner becomes the
  // new carrier and the pursuit pipeline restarts on them. Returns
  // the winning side ('player'/'cpu') if a winner was resolved,
  // null otherwise (so the caller can fall back to a deterministic
  // restart).
  _onBallLoose(ballX, ballY) {
    if (typeof CarrierPursuit === "undefined") return null;
    if (!this.pursuit) this.pursuit = new CarrierPursuit(this);
    const race = this.pursuit.looseBallRace(ballX, ballY);
    if (!race?.winner) return null;

    const winnerSide = race.winnerSide;
    const winnerName = race.winner.player?.name || "A player";
    const verb = race.contested ? "muscles in"
               : race.winner.dist < 5 ? "is right there"
               : "gets there first";
    this.addEvent(
      `⚪ Loose ball — <b class="ev-name">${winnerName}</b> ${verb} to claim possession!`,
      "tackle",
      winnerSide,
      "low",
    );

    // Hand the ball over visually. The Live engine animates the
    // ball flying to the winner; NonLive is a no-op.
    this.matchFlow?._ballTo?.(race.winner.id, 320);

    this._attackTeam  = winnerSide;
    this._attackPhase = "buildup";
    this._phaseTicks  = 0;

    // Restart the pursuit pipeline from the new carrier — a pressed
    // recovery can be intercepted immediately, just like a pass.
    this._onBallReceived(race.winner.id);

    return winnerSide;
  }

  // Resolve a pre-rolled interception. Turnover semantics match the
  // existing `tackleEvent` path: opp gains possession, attack phase
  // resets to buildup, stats credited on both sides.
  _applyInterception(carrierId, decision) {
    const carrierTeam = carrierId < 100 ? "player" : "cpu";
    const oppTeam     = carrierTeam === "player" ? "cpu" : "player";
    const carrierObj  = this.pursuit._playerFromSlot(carrierId);
    const pursuer     = decision.pursuer;
    if (!pursuer || !carrierObj) return;

    this._addStat(pursuer.player, "interceptions");
    this._addStat(carrierObj, "dispossessed");
    if (oppTeam === "player") this.stats.playerTackles++;
    else this.stats.cpuTackles++;

    const evLabel = {
      hold: "scan", shortPass: "pass", longPass: "long ball",
      throughBall: "through-ball", dribble: "drive", carry: "carry",
      cross: "cross", shot: "shot",
    }[decision.event] || "play";

    this.addEvent(
      `🛡️ <b class="ev-name">${pursuer.player.name}</b> reads the ${evLabel} and intercepts <b class="ev-name">${carrierObj.name}</b>!`,
      "tackle",
      oppTeam,
      "medium",
    );

    // Hand the ball over visually + flip the attack state so the
    // next processNextEvent rolls from the opponent's perspective.
    this.matchFlow?._ballTo?.(pursuer.id, 240);
    this._attackTeam  = oppTeam;
    this._attackPhase = "buildup";
    this._phaseTicks  = 0;
    this.momentum = oppTeam === "player"
      ? Math.min(100, this.momentum + 3)
      : Math.max(0, this.momentum - 3);
  }

  // Effective attribute value for in-match event resolution —
  // raw value × Team._rolePenalty for the slot the player is
  // filling. Ensures a CB at LM tackles / passes / finishes at
  // the appropriate fraction of their natural ability, rather
  // than at full strength. GKs always play GK (penalty = 1.00)
  // so this is a no-op there.
  _effectiveAttr(player, attrName, fallback = 70) {
    const raw = player?.[attrName];
    const base = typeof raw === "number" && raw > 0 ? raw : fallback;
    const mult =
      typeof Team !== "undefined" && Team._rolePenalty
        ? Team._rolePenalty(player, player?.position)
        : 1.0;
    return base * mult;
  }

  // Credit the last completed passer with a "key pass" if a shot
  // for the same team follows the pass. Cleared after crediting
  // or whenever possession changes (failed pass, tackle, intercept).
  _creditKeyPass(team) {
    const lp = this._lastPasser;
    if (!lp || lp.team !== team) return;
    this._addStat(lp.player, "keyPasses");
    this._lastPasser = null;
  }

  // CM 03/04-style between-match condition recovery. Called when the
  // calendar advances (today: in _fastForwardToMatch over the days
  // between current date and kickoff). Recovery per day scales with
  // naturalFitness:
  //
  //   perDay = 8 + naturalFitness / 3      (≈ 18–35 % per day)
  //
  // Applied to every player on every roster the user can see — their
  // own playerTeam plus every league club's persistent CPU roster —
  // capped at 100. Then persists the updated league + playerTeam so
  // the recovered values survive a reload.
  _recoverConditionOverDays(days) {
    if (!days || days < 1) return;
    const bumpRoster = (players) => {
      if (!Array.isArray(players)) return;
      players.forEach((p) => {
        if (typeof p.condition !== "number") p.condition = 100;
        const nf = p.naturalFitness || 75;
        const perDay = 8 + nf / 3;
        p.condition = Math.min(100, p.condition + perDay * days);
      });
    };
    bumpRoster(this.playerTeam?.players);
    if (typeof GameStorage !== "undefined") {
      const league = GameStorage.loadLeague();
      if (Array.isArray(league)) {
        league.forEach((c) => bumpRoster(c.players));
        GameStorage.saveLeague(league);
      }
      if (this.playerTeam) {
        GameStorage.savePlayerTeam(this.playerTeam.serialize());
      }
    }
  }

  // After a match ends, fold this match's per-player stats into
  // the player's persistent career totals. Two layers:
  //   p.goals / p.assists  — legacy top-level counters (kept in sync)
  //   p.career             — full career stat object for the
  //                          Clubhouse Squad → Performance tab.
  //
  // p.stats is shared by reference across the onField shallow copy
  // (see setupSquad), so reading p.stats.* here returns the genuine
  // per-match totals for both starters and players who came on.
  _mergeMatchStatsIntoCareer(teamObj) {
    if (!teamObj?.players) return;
    teamObj.players.forEach((p) => {
      const s = p.stats || {};
      const mins = s.minutesPlayed || 0;
      if (!mins) return; // didn't feature — nothing to add

      // Legacy top-level counters. The detail-card "career"
      // line reads `player.appearances / goals / assists`
      // directly (not from `player.career.*`), so bump the
      // appearance counter here too — otherwise it stays at
      // the createPlayer-initialised 0 forever and the Squad
      // view shows "0 apps" for a player who clearly played.
      const g = s.goalsScored || 0;
      const a = s.assistsGiven || 0;
      p.appearances = (p.appearances || 0) + 1;
      if (g) p.goals = (p.goals || 0) + g;
      if (a) p.assists = (p.assists || 0) + a;

      // Career-stat aggregate — full CM 03/04 set.
      if (!p.career)
        p.career = {
          appearances: 0,
          minutes: 0,
          goals: 0,
          assists: 0,
          shots: 0,
          shotsOnTarget: 0,
          tackles: 0,
          tacklesAttempted: 0,
          fouls: 0,
          foulsSuffered: 0,
          yellowCards: 0,
          redCards: 0,
          passes: 0,
          passesCompleted: 0,
          dribblesPast: 0,
          dribblesAttempted: 0,
          saves: 0,
          crosses: 0,
          crossesCompleted: 0,
          interceptions: 0,
          clearances: 0,
          aerialDuelsWon: 0,
          groundDuelsWon: 0,
          keyPasses: 0,
          freeKicksTaken: 0,
          cornersTaken: 0,
          distanceCovered: 0,
          // Legacy fields kept for older code paths
          dribbles: 0,
          duelsWon: 0,
        };
      const add = (k) => {
        p.career[k] = (p.career[k] || 0) + (s[k] || 0);
      };
      p.career.appearances += 1;
      p.career.minutes += mins;
      p.career.goals += g;
      p.career.assists += a;
      [
        "shots",
        "shotsOnTarget",
        "tackles",
        "tacklesAttempted",
        "fouls",
        "foulsSuffered",
        "yellowCards",
        "redCards",
        "passes",
        "passesCompleted",
        "dribblesPast",
        "dribblesAttempted",
        "saves",
        "crosses",
        "crossesCompleted",
        "interceptions",
        "clearances",
        "aerialDuelsWon",
        "groundDuelsWon",
        "keyPasses",
        "freeKicksTaken",
        "cornersTaken",
        "distanceCovered",
        "dribbles",
        "duelsWon",
      ].forEach(add);

      // Snapshot of this match's stats — Tactic view reads it
      // for "booked in last match" indicators. Extended set
      // available for Performance section + future reports.
      const snapshot = {
        yellowCards: s.yellowCards || 0,
        redCards: s.redCards || 0,
        goals: g,
        assists: a,
        rating: s.rating || 0,
        minutes: mins,
        shots: s.shots || 0,
        shotsOnTarget: s.shotsOnTarget || 0,
        passes: s.passes || 0,
        passesCompleted: s.passesCompleted || 0,
        tackles: s.tackles || 0,
        tacklesAttempted: s.tacklesAttempted || 0,
        dribblesPast: s.dribblesPast || 0,
        dribblesAttempted: s.dribblesAttempted || 0,
        crosses: s.crosses || 0,
        crossesCompleted: s.crossesCompleted || 0,
        interceptions: s.interceptions || 0,
        clearances: s.clearances || 0,
        aerialDuelsWon: s.aerialDuelsWon || 0,
        keyPasses: s.keyPasses || 0,
        saves: s.saves || 0,
        foulsSuffered: s.foulsSuffered || 0,
        freeKicksTaken: s.freeKicksTaken || 0,
        cornersTaken: s.cornersTaken || 0,
        distanceCovered: Math.round((s.distanceCovered || 0) * 10) / 10,
      };
      p.lastMatchStats = snapshot;
      const onFieldCopy = (teamObj.onField || []).find((x) => x.id === p.id);
      if (onFieldCopy) onFieldCopy.lastMatchStats = snapshot;
    });
  }

  _statSubOn(player) {
    if (!player?.stats) return;
    player.stats.subbedOnMinute = this.rules.getMatchMinute(this.timeRemaining);
  }

  // Live "minutes-on-pitch" for a player, including the in-flight
  // stretch since they last came on. stats.minutesPlayed alone only
  // increments on subbedOff — so a starter who's been on the whole
  // match would otherwise show 0 until they leave.
  _liveMinutesPlayed(player) {
    if (!player?.stats) return 0;
    const banked = player.stats.minutesPlayed || 0;
    const onSince = player.stats.subbedOnMinute;
    if (onSince == null) return banked;
    const now = this.rules?.getMatchMinute?.(this.timeRemaining) ?? 0;
    return banked + Math.max(0, now - onSince);
  }

  _statSubOff(player) {
    if (!player?.stats) return;
    if (player.stats.subbedOnMinute != null) {
      player.stats.minutesPlayed +=
        this.rules.getMatchMinute(this.timeRemaining) -
        player.stats.subbedOnMinute;
      player.stats.subbedOnMinute = null;
    }
  }

  // CM 03/04-style 1.0–10.0 match rating, computed from in-match
  // stats. Position-weighted (defenders rewarded for clean sheets;
  // attackers rewarded harder for goals; passing matters more for
  // mids), and shifted by team-result on full-time.
  //
  // Args:
  //   player         — must have .stats and .position / .naturalPosition
  //   teamWon        — true / false / null=draw / undefined=mid-match
  //   teamConceded   — goals conceded by the player's team (for the
  //                    clean-sheet bonus; mid-match: live count)
  _computePlayerRating(player, teamWon, teamConceded) {
    if (!player?.stats) return 0;
    const s = player.stats;
    if ((s.minutesPlayed || 0) < 5) return 0; // didn't really feature

    const pos = player.naturalPosition || player.position;
    const isGK = pos === "GK";
    const isDef =
      !isGK && ["CB", "LB", "RB", "LWB", "RWB", "CDM"].includes(pos);
    const isMid = ["CM", "CAM", "LM", "RM", "LW", "RW"].includes(pos);
    const isAtk = ["ST", "CF"].includes(pos);

    // Baseline — CM 03/04-style: GK/Def average a hair below mid/atk.
    // Mirrors community-observed ~6.7-6.8 average for the team.
    let r = isGK ? 6.7 : isDef ? 6.5 : isMid ? 6.6 : 6.7;

    // ── Attacking contributions, scaled by how attacking the role is ──
    const atkWeight = isGK ? 0.3 : isDef ? 0.6 : isMid ? 1.0 : 1.2;
    r += (s.goalsScored || 0) * 1.1 * atkWeight;
    r += (s.assistsGiven || 0) * 0.55 * atkWeight;
    r += Math.min(0.5, (s.shotsOnTarget || 0) * 0.12) * atkWeight;
    r += Math.min(0.45, (s.dribbles || 0) * 0.09);

    // ── Passing — completion above a 70 % baseline; mids care more ──
    if ((s.passes || 0) >= 4) {
      const pct = (s.passesCompleted || 0) / s.passes;
      const passWeight = isMid ? 1.2 : 1.0;
      r += Math.max(-1.0, Math.min(1.0, (pct - 0.7) * 1.4)) * passWeight;
    }

    // ── Defensive contributions, scaled by how defensive the role is ──
    const defWeight = isGK ? 0.4 : isDef ? 1.3 : isMid ? 0.9 : 0.5;
    r += Math.min(0.8, (s.tackles || 0) * 0.13) * defWeight;
    r += Math.min(0.5, (s.duelsWon || 0) * 0.07) * defWeight;

    // ── Clean-sheet bonus / leaky-defence penalty (DEF + GK) ──
    // Applied at full-time only (teamWon != null) so mid-match
    // ratings don't oscillate when the opponent scores.
    if (
      teamWon != null &&
      (isDef || isGK) &&
      typeof teamConceded === "number"
    ) {
      if (teamConceded === 0) r += isGK ? 0.85 : 0.45;
      else if (teamConceded === 1) r += isGK ? 0.1 : 0.05;
      else if (teamConceded >= 3) r -= isGK ? 0.7 : 0.3;
    }

    // ── Discipline ──
    r -= (s.fouls || 0) * 0.12;
    r -= (s.yellowCards || 0) * 0.4;
    r -= (s.redCards || 0) * 2.0;

    // ── Team-result modifier (full-time only) ──
    if (teamWon === true) r += 0.3;
    else if (teamWon === false) r -= 0.2;

    return Math.max(3.0, Math.min(10.0, Math.round(r * 10) / 10));
  }

  // Computes rating for every player on both squads that featured
  // (minutesPlayed > 0). Called once at endMatch. Also appends each
  // user-team starter's rating to their rolling form history so the
  // Form column in the Clubhouse squad view updates.
  _computeAllRatings() {
    const ps = this.playerScore,
      cs = this.cpuScore;
    const playerWon = ps === cs ? null : ps > cs;
    const cpuWon = ps === cs ? null : cs > ps;
    this.playerTeam?.players?.forEach((p) => {
      p.stats.rating = this._computePlayerRating(p, playerWon, cs);
      this._recordFormRating(p, p.stats.rating);
    });
    this.cpuTeam?.players?.forEach((p) => {
      p.stats.rating = this._computePlayerRating(p, cpuWon, ps);
      this._recordFormRating(p, p.stats.rating);
    });
  }

  // Append a non-zero rating to the player's rolling form history,
  // capped at the most recent 10 matches. Persists with the player.
  _recordFormRating(player, rating) {
    if (!player || !rating) return;
    if (!Array.isArray(player.formRatings)) player.formRatings = [];
    player.formRatings.push(rating);
    if (player.formRatings.length > 10) {
      player.formRatings = player.formRatings.slice(-10);
    }
  }

  // Average of the player's last N form ratings; null when no history.
  _averageForm(player) {
    const list = Array.isArray(player?.formRatings) ? player.formRatings : null;
    if (!list || !list.length) return null;
    const sum = list.reduce((a, b) => a + b, 0);
    return Math.round((sum / list.length) * 10) / 10;
  }

  // Close out minutes for anyone still on the field — called at endMatch.
  _finalizePlayerStats() {
    const endMin = this.rules.getMatchMinute(this.timeRemaining);
    [this.playerTeam, this.cpuTeam].forEach((t) => {
      t?.onField?.forEach((p) => {
        if (p.stats && p.stats.subbedOnMinute != null) {
          p.stats.minutesPlayed += endMin - p.stats.subbedOnMinute;
          p.stats.subbedOnMinute = null;
        }
      });
    });
    // Sync persistent injuries from the in-match onField/bench
    // shallow copies back to the canonical `players[]` array, so
    // the injury survives `serialize()` and shows up on the
    // Squad / Formation views after the result screen.
    // setupSquad's `{...p, isOnField: true}` spread makes
    // injuryEvent write to a copy that the canonical roster
    // doesn't see otherwise.
    [this.playerTeam, this.cpuTeam].forEach((t) => this._syncInjuryToRoster(t));
  }

  // Walk every onField + bench entry and copy any `injury` field
  // onto the matching canonical players[] entry (matched by id).
  // Safe no-op when nothing changed. Also runs at half-time so a
  // first-half injury can drive the Tactic view's bench badges.
  _syncInjuryToRoster(team) {
    if (!team?.players) return;
    const byId = new Map(team.players.map((p) => [p.id, p]));
    const visit = (p) => {
      if (!p) return;
      const canon = byId.get(p.id);
      if (!canon || canon === p) return;
      // Persistent injury wins. The transient in-match
      // `injuryUntil` field is intentionally left on the
      // shallow copy — it's only meaningful for the live
      // match minute.
      if (p.injury) canon.injury = p.injury;
    };
    (team.onField || []).forEach(visit);
    (team.bench || []).forEach(visit);
  }

  // Single chokepoint for personality-driven morale changes. Updates
  // the numeric moraleScore (source of truth) AND refreshes the tier
  // string used by all UI surfaces. No-op if the player has no
  // personality (e.g. very old saves that haven't been migrated yet).
  _applyPersonality(player, eventType) {
    if (!player?.personality) return;
    player.moraleScore = player.personality.applyEvent(
      eventType,
      player.moraleScore,
    );
    player.morale = Team.moraleTier(player.moraleScore);
  }

  // Personality hook for endMatch: fires 'win' | 'loss' | 'draw' on every
  // player with a personality, and a 'playerOfMatch' bonus to the top-rated
  // featured player on each side. Trait modifiers mean the same result
  // affects different players differently (low-professionalism players take
  // losses harder, etc.).
  _applyMatchResultMorale() {
    const playerResult =
      this.playerScore > this.cpuScore
        ? "win"
        : this.playerScore < this.cpuScore
          ? "loss"
          : "draw";
    const cpuResult =
      playerResult === "win"
        ? "loss"
        : playerResult === "loss"
          ? "win"
          : "draw";

    const apply = (teamObj, result) => {
      if (!teamObj) return;
      (teamObj.players || []).forEach((p) => this._applyPersonality(p, result));
      const featured = (teamObj.players || []).filter(
        (p) => p.stats?.minutesPlayed > 0,
      );
      if (featured.length) {
        const mom = featured.reduce((best, p) =>
          (p.stats.rating || 0) > (best.stats.rating || 0) ? p : best,
        );
        this._applyPersonality(mom, "playerOfMatch");
      }
    };

    apply(this.playerTeam, playerResult);
    apply(this.cpuTeam, cpuResult);
  }

  // CM 03/04: per-player Mentality / Tackling / Passing override the team setting.
  // 'default' on the player means "follow team". Returns the effective value.
  _playerTactic(player, key) {
    const v = player?.instructions?.[key];
    if (v && v !== "default") return v;
    return this.tactics[key];
  }

  // Display a player's positional competence as "Natural/Sec1/Sec2".
  // E.g. ST with secondaries [CF, CAM] → "ST/CF/CAM". Falls back to plain natural
  // (or current position) when no secondaries exist.
  _positionDisplay(player) {
    const natural = player.naturalPosition || player.position;
    const secs = player.secondaryPositions || [];
    // Natural position is wrapped in .pos-primary so it stands out
    // from the secondaries. Returns HTML — callers should render
    // via template literals into innerHTML. For attribute uses
    // (e.g. title=""), use _positionDisplayPlain instead.
    const primary = `<span class="pos-primary">${natural}</span>`;
    return secs.length ? `${primary}/${secs.join("/")}` : primary;
  }

  // Short display name for the FORMATION-VIEW player card (large
  // chip with avatar). For `last_first` cultures (Vietnamese:
  // family · middle · given) the FULL name is shown — picking
  // just the last token would leave the given name alone, which
  // is rarely distinctive in those cultures. All other cultures
  // get the last surname token (e.g. "John Robert Smith" → "Smith").
  _shortName(player) {
    if (!player?.name) return "";
    if (player.nameFormat === "last_first") return player.name;
    return player.name.trim().split(/\s+/).pop();
  }

  // Compact name for the LIVE-MATCH pitch SVG (tiny chip under
  // each player circle). Always the last token: for Vietnamese
  // (last_first) this is the GIVEN name ("Nguyễn Văn An" → "An"),
  // for first_last cultures the family name ("John Smith" → "Smith").
  // Tight on space — the full Vietnamese name doesn't fit here.
  _pitchName(player) {
    if (!player?.name) return "";
    return player.name.trim().split(/\s+/).pop();
  }

  // Plain-text version of the position list — used wherever HTML
  // markup would leak as visible text (e.g. title="" tooltips).
  _positionDisplayPlain(player) {
    const natural = player.naturalPosition || player.position;
    const secs = player.secondaryPositions || [];
    return secs.length ? `${natural}/${secs.join("/")}` : natural;
  }

  // True when a player is being asked to play a slot their natural+secondaries don't cover.
  _isOutOfPosition(player) {
    const playing = player.position;
    const natural = player.naturalPosition;
    if (!natural || playing === natural) return false;
    const secs = player.secondaryPositions || [];
    return !secs.includes(playing);
  }

  // Pretty label for a player's foot preference (used in the detail card).
  _footDisplay(foot) {
    if (foot === "left") return "🦶 Left foot";
    if (foot === "both") return "🦶 Two-footed";
    return "🦶 Right foot"; // default + 'right'
  }

  // PES condition-arrow palette (classic PES era — best → worst:
  // red ↑ → orange ↗ → yellow → → blue ↘ → purple ↓).
  _moraleColor(morale) {
    return (
      {
        top: "#FF2D55", // red / pink
        good: "#FF9500", // orange
        normal: "#FFCC00", // yellow
        poor: "#3B82F6", // blue
        terrible: "#A855F7", // purple
      }[morale] || "#FFCC00"
    );
  }
  _moraleGlyph(morale) {
    return (
      { top: "↑", good: "↗", normal: "→", poor: "↘", terrible: "↓" }[morale] ||
      "→"
    );
  }
  _moraleLabel(morale) {
    return (
      {
        top: "Top form",
        good: "Good",
        normal: "Normal",
        poor: "Poor",
        terrible: "Terrible",
      }[morale] || "Normal"
    );
  }

  // Render the personality block for the player detail overlay.
  // Hidden in production — archetype + per-event morale deltas are
  // underlying game-logic the manager shouldn't see. Toggle with the
  // 3-tap-city debug switch (or `localStorage.fsim_debug='1'`).
  _personalityPanelHTML(player) {
    if (!this._isDebug()) return "";
    const pers = player?.personality;
    if (!pers) return "";
    const icons = {
      goalScored: "⚽",
      assist: "🅰️",
      yellowCard: "🟨",
      sentOff: "🟥",
      win: "✓",
      loss: "✗",
      draw: "=",
      playerOfMatch: "⭐",
      benched: "🪑",
      managerPraise: "👏",
      publicCriticism: "⚠️",
      injury: "🤕",
      return_from_injury: "🩹",
    };
    const fmt = (d) => (d > 0 ? "+" : "") + Math.round(d);
    const chips = (pers.recentEvents || [])
      .slice(-4)
      .map((e) => {
        const ic = icons[e.eventType] || "·";
        const col =
          e.delta > 0 ? "#34D399" : e.delta < 0 ? "#F87171" : "var(--c-text-2)";
        return `<span style="display:inline-flex;align-items:center;gap:2px;margin-right:8px;font-size:0.85em;">
                        ${ic}<span style="color:${col};font-weight:600;">${fmt(e.delta)}</span>
                    </span>`;
      })
      .join("");
    return `
                    <div class="player-detail-personality" style="margin-top:6px;font-size:0.85em;color:var(--c-text-2);line-height:1.45;">
                        <span style="font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:var(--c-gold);font-weight:700;">Debug · </span>
                        <span style="font-weight:700;letter-spacing:0.4px;color:var(--c-text-1);">${pers.archetype || "Balanced"}</span>
                        <span style="opacity:0.8;"> · ${pers.personalityDescription || ""}</span>
                        ${chips ? `<div style="margin-top:3px;">${chips}</div>` : ""}
                    </div>`;
  }

  // Chunky SVG arrow for the PES-style morale indicator. Far more legible than the
  // unicode glyph at small sizes — drawn as a thick filled shape with a black outline,
  // rotated per tier. Used by the bench list, formation slot, and details overlay.
  _moraleArrowSVG(morale, size = 14) {
    if (!morale) return "";
    const color = this._moraleColor(morale);
    const rot =
      { top: 0, good: 45, normal: 90, poor: 135, terrible: 180 }[morale] ?? 90;
    // 24×24 viewBox; default shape points up
    return `<svg class="morale-arrow-svg" viewBox="0 0 24 24" width="${size}" height="${size}"
                    style="transform: rotate(${rot}deg); display: inline-block; vertical-align: middle;"
                    aria-label="${this._moraleLabel(morale)}">
                    <path d="M12 2 L21 12 L15.5 12 L15.5 22 L8.5 22 L8.5 12 L3 12 Z"
                          fill="${color}" stroke="#000" stroke-width="2" stroke-linejoin="round"/>
                </svg>`;
  }

  // Compute a goalkeeper jersey colour from the outfield kit with maximum contrast.
  //   1. Convert team RGB → HSL.
  //   2. Rotate hue 180° (complementary).
  //   3. Avoid the pitch's green band [90°,150°] by shifting +60° if needed.
  //   4. Push saturation high so the kit pops against grass.
  //   5. Invert lightness — dark team → bright GK kit, light team → dark GK kit.
  _gkJerseyColor(teamHex) {
    if (!teamHex || teamHex.charAt(0) !== "#") return "#FFD700";
    const r = parseInt(teamHex.slice(1, 3), 16) / 255;
    const g = parseInt(teamHex.slice(3, 5), 16) / 255;
    const b = parseInt(teamHex.slice(5, 7), 16) / 255;

    // RGB → HSL
    const max = Math.max(r, g, b),
      min = Math.min(r, g, b),
      d = max - min;
    let h = 0,
      s = 0,
      l = (max + min) / 2;
    if (d !== 0) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }

    // Derive GK HSL
    let gkH = (h + 180) % 360;
    if (gkH >= 90 && gkH <= 150) gkH = (gkH + 60) % 360; // dodge pitch green
    const gkS = Math.max(0.85, s);
    const gkL = l < 0.55 ? 0.72 : 0.28;

    // HSL → RGB
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = gkL < 0.5 ? gkL * (1 + gkS) : gkL + gkS - gkL * gkS;
    const p = 2 * gkL - q;
    const hh = gkH / 360;
    const rr = hue2rgb(p, q, hh + 1 / 3);
    const gg = hue2rgb(p, q, hh);
    const bb = hue2rgb(p, q, hh - 1 / 3);

    const toHex = (v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, "0");
    return "#" + toHex(rr) + toHex(gg) + toHex(bb);
  }

  // Resolve which jersey colour a player should wear — GKs get a contrasting kit.
  _jerseyFor(player, teamColor) {
    return player.position === "GK"
      ? this._gkJerseyColor(teamColor)
      : teamColor;
  }

  showPlayerDetail(player, opts = {}) {
    const scope = this._mgmtScope || this._getActiveMgmtScope();
    const overlay = scope?.querySelector(".player-detail-overlay");
    const content = scope?.querySelector(".player-detail-overlay-content");
    if (!overlay || !content) return;

    const avatar = AvatarGenerator.createSVG(
      player.avatar,
      80,
      this._jerseyFor(player, this.playerTeam?.jerseyColor),
    );
    const ovr = this.calculateOverall(player);
    const ovrColor = this._overallColor(ovr);
    const personalityHTML = this._personalityPanelHTML(player);

    content.innerHTML = `
                    <div class="player-detail-header">
                        <div style="display:flex;flex-direction:column;align-items:center;gap:10px;margin-right:18px;">
                            <div class="player-detail-avatar">${avatar}</div>
                            <div style="display:flex;align-items:center;justify-content:center;gap:10px;line-height:1;">
                                <span style="font-size:32px;font-weight:900;color:${ovrColor};line-height:1;letter-spacing:-0.5px;">${ovr}</span>
                                <span title="${this._moraleLabel(player.morale)} form" style="display:inline-flex;align-items:center;line-height:0;">${this._moraleArrowSVG(player.morale, 30)}</span>
                            </div>
                        </div>
                        <div class="player-detail-info">
                            <div class="player-detail-name">${player.flag ? player.flag + " " : ""}${player.name}</div>
                            <div class="player-detail-position">
                                <span style="color:var(--c-text-2);font-weight:700;">#${player.number}</span>
                                · ${this._positionDisplay(player)}
                            </div>
                            <div class="player-detail-bio">Age ${player.age ?? "?"} · ${player.height ?? "?"} cm · ${this._footDisplay(player.foot)}${
                              this._isOutOfPosition(player)
                                ? ` · <span style="color:#FF9500;">⚠ playing ${player.position}</span>`
                                : ""
                            }</div>
                            ${personalityHTML}
                        </div>
                    </div>
                    <div class="radar-chart-container">
                        <svg id="radarChart" width="200" height="200" viewBox="0 0 250 250" xmlns="http://www.w3.org/2000/svg"></svg>
                    </div>
                    <div class="attribute-bars" id="attributeBars"></div>
                `;

    this.createRadarChart(player);
    this.createAttributeBars(player);

    overlay.style.display = "block";
    overlay.scrollTop = 0;

    // Wire the close button (it's static markup, but bind every open so a fresh handler is safe)
    const closeBtn = document.getElementById("playerDetailCloseX");
    if (closeBtn) {
      closeBtn.onclick = () => {
        overlay.style.display = "none";
      };
    }
  }

  createRadarChart(player) {
    const svg = document.getElementById("radarChart");
    svg.innerHTML = "";

    const centerX = 125,
      centerY = 125;
    const radius = 85;
    const isGK = player.position === "GK";
    const attrs = [
      { key: "stamina", label: "Stamina" },
      { key: "speed", label: "Speed" },
      { key: "shooting", label: "Shooting" },
      { key: "passing", label: "Passing" },
      { key: "heading", label: isGK ? "Reflex" : "Heading" },
      { key: "offensive", label: "Offensive" },
      { key: "defensive", label: "Defensive" },
      { key: "tackling", label: isGK ? "Goalkeeping" : "Tackling" },
      { key: "strength", label: "Strength" },
    ];
    const n = attrs.length;
    const values = attrs.map((a) => Math.min(100, player[a.key] || 0));

    // Grid circles
    for (let i = 1; i <= 5; i++) {
      const r = (radius / 5) * i;
      const circle = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "circle",
      );
      circle.setAttribute("cx", centerX);
      circle.setAttribute("cy", centerY);
      circle.setAttribute("r", r);
      circle.setAttribute("fill", "none");
      circle.setAttribute("stroke", "#FFD700");
      circle.setAttribute("stroke-width", "0.5");
      circle.setAttribute("opacity", "0.3");
      svg.appendChild(circle);
    }

    // Axes and labels
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      const x = centerX + Math.cos(angle) * radius;
      const y = centerY + Math.sin(angle) * radius;

      const line = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "line",
      );
      line.setAttribute("x1", centerX);
      line.setAttribute("y1", centerY);
      line.setAttribute("x2", x);
      line.setAttribute("y2", y);
      line.setAttribute("stroke", "#FFD700");
      line.setAttribute("stroke-width", "0.5");
      line.setAttribute("opacity", "0.3");
      svg.appendChild(line);

      const labelR = radius + 18;
      const lx = centerX + Math.cos(angle) * labelR;
      const ly = centerY + Math.sin(angle) * labelR;
      const text = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      text.setAttribute("x", lx);
      text.setAttribute("y", ly);
      text.setAttribute("dominant-baseline", "middle");
      text.setAttribute("text-anchor", "middle");
      text.setAttribute("fill", "#FFD700");
      text.setAttribute("font-size", "9");
      text.setAttribute("font-weight", "bold");
      text.textContent = attrs[i].label;
      svg.appendChild(text);
    }

    // Data polygon
    let polygonPoints = "";
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      const v = (values[i] / 100) * radius;
      polygonPoints += `${centerX + Math.cos(angle) * v},${centerY + Math.sin(angle) * v} `;
    }
    const polygon = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "polygon",
    );
    polygon.setAttribute("points", polygonPoints);
    polygon.setAttribute("fill", "#00FF00");
    polygon.setAttribute("stroke", "#00FF00");
    polygon.setAttribute("stroke-width", "2");
    polygon.setAttribute("opacity", "0.6");
    svg.appendChild(polygon);

    // Data points
    for (let i = 0; i < n; i++) {
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      const v = (values[i] / 100) * radius;
      const dot = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "circle",
      );
      dot.setAttribute("cx", centerX + Math.cos(angle) * v);
      dot.setAttribute("cy", centerY + Math.sin(angle) * v);
      dot.setAttribute("r", "3");
      dot.setAttribute("fill", "#FFD700");
      dot.setAttribute("stroke", "#00FF00");
      dot.setAttribute("stroke-width", "1.5");
      svg.appendChild(dot);
    }
  }

  createAttributeBars(player) {
    const container = document.getElementById("attributeBars");
    container.innerHTML = "";

    // CM 03/04-style attributes, grouped. `influence` and `luck` are hidden and intentionally omitted.
    const groups = [
      {
        title: "Physical",
        attrs: [
          { name: "Pace", key: "pace" },
          { name: "Stamina", key: "stamina" },
          { name: "Strength", key: "strength" },
        ],
      },
      {
        title: "Mental",
        attrs: [
          { name: "Composure", key: "composure" },
          { name: "Determination", key: "determination" },
          { name: "Anticipation", key: "anticipation" },
          { name: "Vision", key: "vision" },
          { name: "Creativity", key: "creativity" },
          { name: "Off The Ball", key: "offTheBall" },
          { name: "Positioning", key: "positioning" },
        ],
      },
      {
        title: "Technical",
        attrs: [
          { name: "Finishing", key: "finishing" },
          { name: "Passing", key: "passing" },
          { name: "Dribbling", key: "dribbling" },
          { name: "Crossing", key: "crossing" },
          { name: "Heading", key: "heading" },
          { name: "Tackling", key: "tackling" },
          { name: "Marking", key: "marking" },
        ],
      },
      {
        title: "Goalkeeping",
        attrs: [
          { name: "Reflexes", key: "reflexes" },
          { name: "Handling", key: "handling" },
        ],
      },
    ];

    groups.forEach((group) => {
      const header = document.createElement("div");
      header.className = "attribute-group-title";
      header.style.cssText =
        "grid-column: 1 / -1; color: var(--c-gold); font-weight: 700; font-size: 10px; letter-spacing: 0.8px; text-transform: uppercase; margin: 6px 0 2px; border-bottom: 1px solid var(--c-border-gold); padding-bottom: 2px;";
      header.textContent = group.title;
      container.appendChild(header);

      group.attrs.forEach((attr) => {
        const raw = player[attr.key];
        if (raw == null) return;
        const value = Math.min(100, raw);
        const barColor =
          value < 50
            ? "linear-gradient(90deg,#aa0000,#ff3333)"
            : value < 70
              ? "linear-gradient(90deg,#aa6600,#ffaa00)"
              : value < 85
                ? "linear-gradient(90deg,#aaaa00,#dddd00)"
                : "linear-gradient(90deg,#00aa00,#00ff00)";
        const div = document.createElement("div");
        div.className = "attribute-bar";
        div.innerHTML = `
                            <div class="attribute-label">${attr.name}</div>
                            <div class="attribute-value">${Math.round(value)}</div>
                            <div class="attribute-bar-bg">
                                <div class="attribute-bar-fill" style="width:${value}%;background:${barColor}"></div>
                            </div>
                        `;
        container.appendChild(div);
      });
    });
  }

  // CM 01/02-style per-player instruction panel, rendered inside the detail overlay.
  // Update a player's instruction and propagate to the live on-field copy.
  setPlayerInstruction(player, key, value) {
    if (!player) return;
    if (!player.instructions)
      player.instructions = Team.defaultInstructions(player.position);
    player.instructions[key] = value;
    // Sync the on-field clone (spread copies in setupSquad/subs mean we have two refs)
    const onField = this.playerTeam?.onField?.find((p) => p.id === player.id);
    if (onField && onField !== player) {
      onField.instructions = { ...player.instructions };
    }
    const bench = this.playerTeam?.bench?.find((p) => p.id === player.id);
    if (bench && bench !== player) {
      bench.instructions = { ...player.instructions };
    }
    const roster = this.playerTeam?.players?.find((p) => p.id === player.id);
    if (roster && roster !== player) {
      roster.instructions = { ...player.instructions };
    }
    this._savePlayerTeam();
  }

  selectFormation(btn) {
    try {
      if (!btn) return;
      const formation = btn.dataset.formation;
      if (!formation) return;
      if (formation === this.playerFormation) return;

      // A formation change reshapes the slots, so a By Score
      // snapshot taken under the old formation can no longer
      // be restored cleanly. Cycle restarts on next click.
      this._resetByScoreCycle();

      const oldFormation = this.playerFormation;

      document
        .querySelectorAll(".formation-btn")
        .forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");

      this.playerFormation = formation;

      // Any customPos drags were relative to the OLD formation
      // layout — they don't translate to the new shape. Clear
      // them so every slot snaps back to its new home coord.
      // Mid-match path also clears these (see _applyPlayer-
      // FormationChange), but pre-match needs the explicit
      // reset because setupSquad below preserves player fields.
      ["onField", "bench", "players"].forEach((k) => {
        this.playerTeam?.[k]?.forEach((p) => {
          if (p.customPos) delete p.customPos;
        });
      });
      // Drop any "expanded all-positions" UI state too — the
      // previously-clicked slot might be a different player now.
      this._expandedSlotId = null;

      const startBtn = document.getElementById("startBtn");
      if (startBtn) startBtn.disabled = false;

      if (this.isPreMatch && this.playerTeam) {
        // Pre-match: rebuild the squad's starting XI to suit the new shape.
        this.playerTeam.setupSquad(formation);
        this.renderManagementPanel();
      } else if (this.playerTeam && this.isRunning) {
        // Mid-match: keep the current XI but reassign slot roles and animate them
        // into the new formation's home positions.
        this._applyPlayerFormationChange(oldFormation, formation);
      }
      if (typeof GameStorage !== "undefined") {
        GameStorage.saveTactics(this.tactics, this.playerFormation);
      }
    } catch (error) {
      console.error("Error in selectFormation:", error);
    }
  }

  // Mid-match formation change for the player team. Mirrors changeCpuFormation:
  // reassigns slot roles, clears customPos overrides (the old drags don't make sense
  // in a new shape), refreshes MatchFlow's id→player map, recomputes home positions,
  // animates the team into the new shape, and logs a manager event.
  _applyPlayerFormationChange(oldFormation, newFormation) {
    if (this.playerTeam.onField.length !== 11) {
      this._flashMgmtNotice(
        `Can't change formation — playing with ${this.playerTeam.onField.length} on the pitch.`,
      );
      // Revert the stored formation
      this.playerFormation = oldFormation;
      document.querySelectorAll(".formation-btn").forEach((b) => {
        b.classList.toggle("selected", b.dataset.formation === oldFormation);
      });
      return;
    }

    // Clear any per-player drag-positioning overrides — they were valid for the old shape.
    ["onField", "bench", "players"].forEach((k) => {
      this.playerTeam[k]?.forEach((p) => {
        if (p.customPos) delete p.customPos;
      });
    });

    this.playerTeam.assignSlotPositions(newFormation);
    this._refreshMatchFlowPlayerInfo?.();

    if (this.matchFlow && this.pitchRenderer) {
      try {
        const formPlayer = [1, ...newFormation.split("").map(Number)];
        const playerPositions = this.pitchRenderer.calculatePositions(
          formPlayer,
          1,
        );
        playerPositions.forEach((p, i) =>
          this.matchFlow._home.set(i, { x: p.x, y: p.y }),
        );
        setTimeout(() => this.matchFlow._reshape("player", 900), 100);
      } catch (e) {
        console.warn("Player formation reshape failed:", e);
      }
    }

    const minute = this.rules.getMatchMinute(this.timeRemaining);
    const fmt = (f) => f.split("").join("-");
    this.addEvent(
      `📋 Manager (${minute}'): ${fmt(oldFormation)} → ${fmt(newFormation)}`,
      "card",
      "player",
      "medium",
    );

    this.renderManagementPanel();
    this._flashMgmtNotice(
      `Formation: ${fmt(oldFormation)} → ${fmt(newFormation)}`,
      "ok",
    );
  }

  startMatch() {
    try {
      console.log("startMatch called");
      // Match start makes any pre-kickoff Auto-XI snapshot stale.
      this._resetByScoreCycle();
      this.isPreMatch = false;
      this._inMatch = true; // gate clubhouse access until match ends
      this.rules.reset();
      // Clear last match's sent-off slots so the Formation View
      // doesn't carry over greyed-out players from a prior game.
      if (this.playerTeam) this.playerTeam.sentOffPool = [];
      if (this.cpuTeam) this.cpuTeam.sentOffPool = [];
      // Wipe everything tied to the previous match so the HUD
      // reads zero from kickoff onwards. reset() handles this
      // when the user clicks "Back to Clubhouse", but a fresh
      // match started from any other entry point would otherwise
      // inherit stale score / goals / substitutions / stats.
      this.playerScore = 0;
      this.cpuScore = 0;
      this.timeRemaining = 60;
      this.goals = [];
      this.substitutions = [];
      this.cardData = { player: [], cpu: [] };
      this.eventLog = [];
      this.momentum = 50;
      this._attackPhase = null;
      this._attackTeam = null;
      this._phaseTicks = 0;
      this._lastAutoSubCheck = null;
      this.stats = {
        playerShots: 0,
        cpuShots: 0,
        playerShotsOnTarget: 0,
        cpuShotsOnTarget: 0,
        playerTackles: 0,
        cpuTackles: 0,
        playerPasses: 0,
        cpuPasses: 0,
        playerPassesCompleted: 0,
        cpuPassesCompleted: 0,
        playerCorners: 0,
        cpuCorners: 0,
        playerFouls: 0,
        cpuFouls: 0,
        playerOffsides: 0,
        cpuOffsides: 0,
        playerFreeKicks: 0,
        cpuFreeKicks: 0,
        playerPossession: 50,
        cpuPossession: 50,
      };
      // Persist the player team + tactics now so any mid-match
      // adjustments (instructions, customPos drags) survive a reload.
      if (typeof GameStorage !== "undefined" && this.playerTeam) {
        GameStorage.savePlayerTeam(this.playerTeam.serialize());
        GameStorage.saveTactics(this.tactics, this.playerFormation);
      }
      this.cpuFormation = this.getRandomFormation();
      console.log("CPU formation:", this.cpuFormation);

      console.log("Creating CPU team...");
      // playerTeam already set up via management panel.
      // If we have a league, draw the opponent from the table so the
      // CPU side carries a real club identity (crest, kit, budget) and
      // its squad is generated with the right home nation + budget.
      this.cpuTeam = this._buildCpuOpponent();
      console.log("CPU team created successfully");

      console.log("Setting up CPU squad...");
      this.cpuTeam.setupSquad(this.cpuFormation);
      console.log("CPU squad set up successfully");

      console.log("Updating UI...");
      // Inject crests and club names
      document.getElementById("playerTeamDisplay").innerHTML =
        `${this.playerTeam.crestSVG}<div class="match-team-name">${this.playerTeam.clubName}</div>`;
      document.getElementById("cpuTeamDisplay").innerHTML =
        `${this.cpuTeam.crestSVG}<div class="match-team-name">${this.cpuTeam.clubName}</div>`;
      // Match meta strip (competition · round · date · venue) +
      // empty scorer strips ready to be filled by goal events.
      this._renderMatchMeta();
      this._renderScorerStrip();

      // Show manage team button during match
      document.getElementById("manageBtn").style.display = "block";

      console.log("Switching to match screen...");
      this.switchScreen("matchScreen");

      // Initialize pitch visualization
      console.log("Initializing pitch visualization...");
      this.pitchRenderer.createPitchSVG("pitchSVG");
      console.log("Pitch SVG created");

      this.setupPitchPlayers();
      console.log("Pitch players set up");

      this._initPlayerStats(); // reset per-player performance counters
      // Push the freshly-zeroed state into the DOM right away
      // so the first frame the user sees shows 0–0 / blank
      // scorers / blank subs, instead of last match's leftovers.
      this.updateUI();
      this.isRunning = true;
      console.log("Starting match...");
      this.audio?.whistle(true); // kick-off whistle
      this.dramatic?.play("kickoff", {
        attackTeam: this.playerTeam?.onField || [],
        defendTeam: this.cpuTeam?.onField || [],
        attackColor: this.playerTeam?.jerseyColor,
        defendColor: this.cpuTeam?.jerseyColor,
        minute: 1,
      });
      this.runMatch();
      console.log("Match running");
    } catch (error) {
      console.error("Error in startMatch:", error);
      console.error("Error stack:", error.stack);
      alert("Error starting match: " + error.message);
    }
  }

  // Build the id → player map MatchFlow uses to read per-player instructions.
  // Called once at match start and again after every substitution / formation change.
  _refreshMatchFlowPlayerInfo() {
    if (!this.matchFlow) return;
    const info = {};
    this.playerTeam?.onField?.forEach((p, i) => {
      info[i] = p;
    });
    this.cpuTeam?.onField?.forEach((p, i) => {
      info[i + 100] = p;
    });
    this.matchFlow.setPlayerInfo(info);
  }

  setupPitchPlayers() {
    try {
      console.log("setupPitchPlayers called");
      const formPlayer = [1, ...this.playerFormation.split("").map(Number)];
      const formCpu = [1, ...this.cpuFormation.split("").map(Number)];
      console.log("Player formation:", formPlayer, "CPU formation:", formCpu);

      const playerPositions = this.pitchRenderer.calculatePositions(
        formPlayer,
        1,
      );
      const cpuPositions = this.pitchRenderer.calculatePositions(formCpu, 2);
      console.log(
        "Calculated positions. Player count:",
        playerPositions.length,
        "CPU count:",
        cpuPositions.length,
      );

      // Apply customPos overrides for any player team starter that's been dragged on
      // the formation view. Formation-view coords are (x: 0–100, y: 0–100) with the GK
      // at the bottom — translate to match-pitch coords where player team's GK is at x≈8.
      this.playerTeam.onField.forEach((player, idx) => {
        if (player.customPos && idx < playerPositions.length) {
          playerPositions[idx] = {
            x: 100 - player.customPos.y,
            y: player.customPos.x,
          };
        }
      });

      console.log("Rendering player team...");
      this.playerTeam.onField.forEach((player, idx) => {
        if (idx < playerPositions.length) {
          const pos = playerPositions[idx];
          const kit = this._jerseyFor(player, this.playerTeam.jerseyColor);
          this.pitchRenderer.renderPlayer(
            idx,
            pos.x,
            pos.y,
            player.number,
            kit,
            this._pitchName(player),
          );
        }
      });
      console.log("Player team rendered");

      console.log("Rendering CPU team...");
      this.cpuTeam.onField.forEach((player, idx) => {
        if (idx < cpuPositions.length) {
          const pos = cpuPositions[idx];
          const kit = this._jerseyFor(player, this.cpuTeam.jerseyColor);
          this.pitchRenderer.renderPlayer(
            idx + 100,
            pos.x,
            pos.y,
            player.number,
            kit,
            this._pitchName(player),
          );
        }
      });
      console.log("CPU team rendered");

      this.pitchRenderer.renderBall(50, 50);
      console.log("Ball rendered");

      if (this.matchFlow) this.matchFlow.stop();
      this.matchFlow = new MatchFlow(this.pitchRenderer, this.animationEngine);
      this.matchFlow.init(playerPositions, cpuPositions);
      // V4 carrier autonomy was removed from the engine entirely so
      // generateEvent is the only event source — no override needed.
      // Push the current speed multiplier so animations are
      // already in sync from the very first tick.
      if (this.matchFlow.setSpeed) {
        this.matchFlow.setSpeed(
          { slow: 3, normal: 2.8, fast: 1 }[this.matchSpeed] || 1,
        );
      }
      this._refreshMatchFlowPlayerInfo();
      this.matchFlow.start();
      console.log("MatchFlow started");
      // Movement engine trial: each match randomly picks V1, V2,
      // or V4 so blind playthroughs can compare legacy drift,
      // CM-style drift, and phase-aware movement. Direct assignment
      // + _rescheduleIntervals bypasses setEngineVersion so the
      // pick is NOT persisted to localStorage (every match gets a
      // fresh roll). The DEBUG badge still lets a tester override
      // the pick mid-match, including V3.
      const enginePool = ["V1", "V2", "V4"];
      const abPick = enginePool[Math.floor(Math.random() * enginePool.length)];
      if (this.matchFlow && abPick !== this.matchFlow.engineVersion) {
        this.matchFlow.engineVersion = abPick;
        this.matchFlow._rescheduleIntervals?.();
      }
      console.log(`Movement engine trial: ${abPick}`);
      // Show / wire the DEBUG-mode movement-engine badge
      // (top-right of the pitch). Idempotent.
      this._refreshEngineVersionBadge();
      // Capture starting-XI IDs at kick-off so the Performance
      // grid can divide rows into "Starting XI" and
      // "Substitutes" once subs happen. Sets stay valid for
      // the entire match — even after subs the starter set
      // is unchanged.
      this._matchStartingIds = {
        player: new Set((this.playerTeam?.onField || []).map((p) => p.id)),
        cpu: new Set((this.cpuTeam?.onField || []).map((p) => p.id)),
      };
      // Reset match-screen tabs to Live + wire button clicks
      // (idempotent, safe to call on every match start).
      this._matchTab = "live";
      this._wireMatchTabs();
    } catch (error) {
      console.error("Error in setupPitchPlayers:", error);
      console.error("Error stack:", error.stack);
      alert("Error setting up pitch: " + error.message);
    }
  }

  getRandomFormation() {
    const formations = ["442", "433", "451", "532", "541", "352", "343"];
    return formations[Math.floor(Math.random() * formations.length)];
  }

  // Build the CPU side for a match. Prefers a real opposing club from
  // the saved league (so we get a proper crest, kit and budget-driven
  // squad). Falls back to a neutral random team when no league exists
  // (e.g. before onboarding, or on a wiped career).
  _buildCpuOpponent() {
    const mgr =
      typeof GameStorage !== "undefined" ? GameStorage.loadManager() : null;
    const league =
      typeof GameStorage !== "undefined" ? GameStorage.loadLeague() : null;
    const homeCode = mgr?.nation;
    const homeNation = homeCode ? getNationByCode(homeCode) : null;

    if (Array.isArray(league) && league.length > 1) {
      let club = null;
      // If the user came in through "Play Next Match", honour the
      // fixture's opponent so the right two clubs actually meet.
      const pending = this._pendingFixture;
      if (pending?.match && pending?.userClub) {
        const oppName =
          pending.match.home === pending.userClub.clubName
            ? pending.match.away
            : pending.match.home;
        club = league.find((c) => c.clubName === oppName) || null;
      }
      // Fallback: pick any non-user club (used for "Play again" /
      // testing flows where there's no scheduled fixture).
      if (!club) {
        const opponents = league.filter((c) => !c.isUserClub);
        if (opponents.length) {
          club = opponents[Math.floor(Math.random() * opponents.length)];
        }
      }
      if (club) {
        // Lazy-seed the roster for clubs that pre-date the league
        // roster feature (older saves) so this match contributes
        // its CPU's scorers to the league-wide leaderboard.
        if (typeof LeagueGenerator !== "undefined" && homeNation) {
          LeagueGenerator.ensureRoster(club, homeNation);
        }
        // Pick the CPU's match-day kit: default to their home
        // colour; switch to away if it clashes with the user
        // team's home (same logic as a real-life referee kit check).
        const clubHome = club.homeColor || club.jerseyColor;
        const clubAway = club.awayColor || Team.computeAwayColor(clubHome);
        const userHome = this.playerTeam.jerseyColor;
        const cpuKit = Team.colorsClash(userHome, clubHome)
          ? clubAway
          : clubHome;

        const cpu = new Team("CPU", userHome, null, {
          homeNation,
          budget: club.budget,
          // Hand Team the persistent league roster so stats
          // mutations during the match land on the same player
          // objects the leaderboard reads from.
          players: Array.isArray(club.players) ? club.players : undefined,
        });
        // Overwrite the auto-rolled identity with the league club's,
        // and rebuild the crest from its seed so visuals stay stable.
        cpu.clubName = club.clubName;
        cpu.homeColor = clubHome;
        cpu.awayColor = clubAway;
        cpu.jerseyColor = cpuKit; // the kit actually worn this match
        cpu.crestSeed = club.crestSeed;
        if (typeof CrestGenerator !== "undefined") {
          cpu.crestSVG = CrestGenerator.generateSVG(club.crestSeed, cpuKit, 70);
          cpu.crestSVGSm = CrestGenerator.generateSVG(
            club.crestSeed,
            cpuKit,
            44,
          );
        }
        return cpu;
      }
    }

    // No league saved — degrade to the previous behaviour.
    return new Team("CPU", this.playerTeam.jerseyColor, null, { homeNation });
  }

  // ─── CPU manager AI: reactively change formation based on match state ───
  _evaluateCpuFormation() {
    if (
      !this.isRunning ||
      this.isPaused ||
      !this.cpuFormation ||
      !this.matchFlow
    )
      return;

    const minute = this.rules.getMatchMinute(this.timeRemaining);
    const sinceLast = minute - this._cpuLastFormationChangeMinute;
    if (this._cpuLastFormationChangeMinute > 0 && sinceLast < 12) return; // 12-min cooldown
    if (minute < 15) return; // don't react before 15 minutes
    if (minute > 88) return; // too late to bother

    const scoreDiff = this.cpuScore - this.playerScore; // + = CPU leading
    const minLeft = 90 - minute;
    const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

    let target = null,
      reason = "";

    if (scoreDiff <= -2 && minLeft <= 35) {
      target = pick(["343", "433"]);
      reason = "chasing the game";
    } else if (scoreDiff === -1 && minLeft <= 25) {
      target = pick(["433", "352", "343"]);
      reason = "pushing for the equaliser";
    } else if (scoreDiff >= 2 && minLeft <= 30) {
      target = pick(["541", "532"]);
      reason = "parking the bus";
    } else if (scoreDiff === 1 && minLeft <= 18) {
      target = pick(["451", "532"]);
      reason = "protecting the lead";
    } else if (scoreDiff === 0) {
      // Tied: react to midfield imbalance, but only after the hour mark
      if (minute < 60) return;
      const pZones = this.getZoneRatings(this.playerTeam, this.playerFormation);
      const cZones = this.getZoneRatings(this.cpuTeam, this.cpuFormation);
      if (cZones.midfield < pZones.midfield - 8) {
        target = pick(["451", "352"]);
        reason = "losing the midfield battle";
      } else if (cZones.attack < pZones.defense - 10) {
        target = pick(["433", "352"]);
        reason = "searching for a winner";
      }
    }

    // Avoid switching to the current formation
    if (!target || target === this.cpuFormation) return;

    this.changeCpuFormation(target, reason);
    this._cpuLastFormationChangeMinute = minute;
  }

  changeCpuFormation(newFormation, reason = "tactical change") {
    const oldFormation = this.cpuFormation;
    this.cpuFormation = newFormation;

    // Re-role CPU players to the new formation's slot-expected positions.
    // Any mismatch with their naturalPosition triggers the efficiency penalty.
    this.cpuTeam?.assignSlotPositions?.(newFormation);
    this._refreshMatchFlowPlayerInfo?.();

    // Recompute and animate CPU players to their new home positions.
    // Only update CPU side of matchFlow._home so player team is untouched.
    if (this.matchFlow && this.pitchRenderer) {
      try {
        const formCpu = [1, ...newFormation.split("").map(Number)];
        const cpuPositions = this.pitchRenderer.calculatePositions(formCpu, 2);
        cpuPositions.forEach((p, i) =>
          this.matchFlow._home.set(100 + i, { x: p.x, y: p.y }),
        );
        setTimeout(() => this.matchFlow._reshape("cpu", 900), 100);
      } catch (e) {
        console.warn("CPU formation reshape failed:", e);
      }
    }

    const minute = this.rules.getMatchMinute(this.timeRemaining);
    const fmt = (f) => f.split("").join("-");
    this.addEvent(
      `📋 CPU MANAGER (${minute}'): ${fmt(oldFormation)} → ${fmt(newFormation)} (${reason})`,
      "card",
      "cpu",
    );
  }

  switchScreen(screenId) {
    document.querySelectorAll(".screen").forEach((s) => {
      s.classList.remove("active");
      s.style.display = "none";
    });
    const screen = document.getElementById(screenId);
    screen.classList.add("active");
    if (screenId === "managementScreen") {
      screen.style.display = "flex";
    } else {
      screen.style.display = "block";
    }
  }

  runMatch() {
    // Recursive setTimeout so changes to matchSpeed take effect on the next tick.
    const mult = () => ({ slow: 3, normal: 2.8, fast: 1 })[this.matchSpeed] || 1;

    // Phase B sync — tickEvent is async and awaits the engine's
    // animation chain (via the Promise returned from generateEvent's
    // dispatched event) before scheduling the next tick. Each event
    // handler returns a Promise that resolves when its animation
    // finishes. `_nextTickDelay` is the legacy fallback for events
    // that didn't (yet) return a duration — applied only when no
    // Promise was awaited, so we never double-count.
    const tickEvent = async () => {
      if (!this.isRunning) return;
      let awaitedAnim = false;
      if (!this.isPaused) {
        try {
          const p = this.generateEvent();
          if (p && typeof p.then === 'function') {
            awaitedAnim = true;
            await p;
          }
        } catch (e) {
          console.error("generateEvent failed:", e);
        }
        this.updateStats();
        this.updateUI();
        // Auto-sub policies — stamina/performance evaluation
        // (internally throttled to every ~5 in-game minutes).
        this._evaluateAutoSubs();
      }
      // If we awaited the animation Promise, the engine already
      // told us exactly how long the chain took — no extra delay
      // needed. Otherwise fall back to the legacy _nextTickDelay
      // (still set by chain events that need cross-phase tension).
      let nextMs = 500 * mult();
      if (!awaitedAnim && this._nextTickDelay > 0) {
        nextMs += this._nextTickDelay * mult();
      }
      this._nextTickDelay = 0;
      setTimeout(tickEvent, nextMs);
    };
    const tickTimer = () => {
      if (!this.isRunning) return;
      if (!this.isPaused) {
        this.timeRemaining--;
        this.updateUI();
        if (this.timeRemaining <= 0) {
          this.isRunning = false;
          this.endMatch();
          return;
        }
      }
      setTimeout(tickTimer, 1000 * mult());
    };
    setTimeout(tickEvent, 500 * mult());
    setTimeout(tickTimer, 1000 * mult());
  }

  // ─── NonLive engine ──────────────────────────────────────────
  // Runs the same `generateEvent` → `*Event` chain as runMatch but
  // synchronously with no animations / no setTimeout-paced cadence.
  // Stats accumulate via the exact same code path as Live, so the
  // resulting per-player + team stats are identical in shape to a
  // Live match. Used by `simulateNonLive` (and ultimately by
  // `LeagueGenerator.simulateMatch`) for CPU-vs-CPU rounds.
  //
  // `opts.autoSubs` (default false) — when true, calls
  // `_evaluateAutoSubs` after each event. This is the ONE thing the
  // Live engine does that headless NonLive skips by default, so
  // toggling it gives a "Live-style headless" path you can A/B
  // against pure NonLive. The stamina/performance triggers will only
  // actually fire when the team's tactics enable them
  // (`autoSubs: { onStamina: 'low' | 'critical', ... }`).
  async runMatchNonLive(opts = {}) {
    const includeAutoSubs = !!opts.autoSubs;
    this.isRunning = true;
    this.isPaused = false;
    // Mirror Live's 2-events-per-second pacing (tickEvent at 500ms,
    // tickTimer at 1000ms). Decrement timeRemaining by 0.5 per event.
    //
    // No await in this hot loop. Under NonLive `_emitMatchEvent`
    // returns an immediately-resolved Promise and every chain event
    // (penalty / freekick / header / one-on-one) skips its inner
    // awaits via the `if (!this._nonLive) await ...` guard — so the
    // returned Promise's body is already done synchronously. Awaiting
    // it would just add microtask overhead (one per event = 120 per
    // match × 100k matches = 12M microtasks).
    let guard = 5000; // safety cap — should never hit
    while (this.timeRemaining > 0 && this.isRunning && guard-- > 0) {
      try {
        this.generateEvent();
        if (includeAutoSubs) this._evaluateAutoSubs?.();
      } catch (e) {
        console.error("NonLive generateEvent failed:", e);
      }
      this.timeRemaining = Math.max(0, this.timeRemaining - 0.5);
    }
    this.isRunning = false;
    this._finalizePlayerStats?.();
  }

  // Static factory — spin up a headless FootballSimulator instance
  // for one CPU-vs-CPU match. Returns { homeScore, awayScore, stats,
  // events } so callers don't need to know about the instance.
  // Caller is responsible for `home` + `away` being well-formed
  // Team-shaped objects (with `players`, `jerseyColor`, etc.).
  static async simulateNonLive({
    home,
    away,
    homeFormation = "442",
    awayFormation = "442",
    homeTactics = null,
    awayTactics = null,
    autoSubs = false,
  }) {
    const sim = new FootballSimulator({ nonLive: true });
    sim.playerTeam = home;
    sim.cpuTeam = away;
    sim.playerFormation = homeFormation;
    sim.cpuFormation = awayFormation;
    if (homeTactics) sim.tactics = { ...sim.tactics, ...homeTactics };
    sim.cpuTactics = awayTactics || sim.tactics;
    // Ensure each team has a valid onField XI for stat attribution.
    if (typeof home.setupSquad === "function" && (!home.onField || !home.onField.length)) {
      home.setupSquad(homeFormation);
    }
    if (typeof away.setupSquad === "function" && (!away.onField || !away.onField.length)) {
      away.setupSquad(awayFormation);
    }
    sim.timeRemaining = 60;
    sim._matchStartedAt = Date.now();
    await sim.runMatchNonLive({ autoSubs });
    // Return a populated Match — symmetric "home"/"away" schema,
    // typed container, supports `.diff(other)` for comparison.
    if (typeof Match !== "undefined" && Match.fromSimulator) {
      return Match.fromSimulator(sim, { engine: "NonLive" });
    }
    // Fallback if match.js wasn't loaded (legacy shape).
    return {
      homeScore: sim.playerScore,
      awayScore: sim.cpuScore,
      stats: sim.stats,
      events: sim.eventLog || [],
    };
  }

  setMatchSpeed(speed) {
    if (!["slow", "normal", "fast"].includes(speed)) return;
    this.matchSpeed = speed;
    document.querySelectorAll(".speed-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.speed === speed);
    });
    if (typeof GameStorage !== "undefined") {
      GameStorage.saveSettings({ speed });
    }
    // Keep the animation engine's speed multiplier in lockstep
    // with the event-tick cadence ('fast'→1, 'normal'→2, 'slow'→3).
    if (this.matchFlow && this.matchFlow.setSpeed) {
      const mult = { slow: 3, normal: 2.8, fast: 1 }[speed] || 1;
      this.matchFlow.setSpeed(mult);
    }
  }

  // CM 03/04-style zone ratings: weighted attribute averages per zone
  // 3-band engine ratings and the formation-bonus table now live in zone-strength.js
  // — these stay as instance methods so existing call sites work unchanged.
  getZoneRatings(teamObj, formation) {
    return ZoneStrength.bandRatings(teamObj, formation);
  }

  getFormationBonus(formation) {
    return ZoneStrength.formationBonus(formation);
  }

  // ─── Attack-zone helpers ──────────────────────────────────────────────────
  // The pitch is divided into 5 bands × 3 lanes (the debug-grid). Every event that
  // involves the ball or a player carries its zone, and the rendering layer places
  // the ball at the matching pitch coordinates.

  static BANDS = 5;
  static LANES = 3;

  // (band, lane) → pitch-percent (x, y). Optional jitter shakes the result within the cell.
  _zoneToCoords(band, lane, jitter = 0) {
    const bandSize = 100 / FootballSimulator.BANDS;
    const laneSize = 100 / FootballSimulator.LANES;
    const x = (band + 0.5) * bandSize + (Math.random() - 0.5) * jitter;
    const y = (lane + 0.5) * laneSize + (Math.random() - 0.5) * jitter;
    return { x: Math.max(2, Math.min(98, x)), y: Math.max(2, Math.min(98, y)) };
  }

  // Current attack zone as pitch coordinates (with light jitter).
  _eventCoords(jitter = 8) {
    return this._zoneToCoords(this._attackBand, this._attackLane, jitter);
  }

  // Set the attack zone explicitly.
  _setZone(band, lane) {
    this._attackBand = Math.max(0, Math.min(FootballSimulator.BANDS - 1, band));
    this._attackLane = Math.max(0, Math.min(FootballSimulator.LANES - 1, lane));
  }

  // Move the ball "forward" by `steps` bands in the attacking team's direction.
  _advanceZone(steps = 1) {
    const dir = this._attackTeam === "player" ? 1 : -1;
    this._setZone(this._attackBand + dir * steps, this._attackLane);
  }

  // Pick a fresh lane (with a slight centre-bias) — called when a new possession starts.
  _resetLane() {
    const r = Math.random();
    this._attackLane = r < 0.45 ? 1 : r < 0.725 ? 0 : 2; // 45 % centre, 27.5 % wings each
  }

  // Build the payload appended to every onEvent call so matchFlow can place the ball.
  _eventPayload(extra = {}) {
    const { x, y } = this._eventCoords(extra.jitter ?? 8);
    return { x, y, band: this._attackBand, lane: this._attackLane, ...extra };
  }

  // Single relay to matchFlow.onEvent: automatically annotates the payload with the
  // current zone coords unless the caller already supplied x/y (e.g. corner, freekick,
  // throw-in have their own fixed coords).
  // Returns a Promise that resolves when the engine's animation chain
  // for this event finishes (Phase B sync). Callers can `await` it to
  // block the next event tick until the animation is visually done.
  //
  // NonLive mode: returns an immediately-resolved Promise without
  // calling MatchFlow.onEvent. Stats + side effects still fire from
  // the calling event handler (passEvent, goalEvent, etc.) — only
  // the visual animation is skipped. This is how the headless engine
  // produces identical stats to the live engine.
  //
  // Side-effect: stashes the resulting Promise on `this._lastEmitPromise`
  // so a non-async event handler that doesn't explicitly `return` the
  // emit's Promise still propagates animation timing up to generateEvent
  // / tickEvent.
  _emitMatchEvent(type, payload = {}) {
    if (this._nonLive || !this.matchFlow) {
      this._lastEmitPromise = Promise.resolve();
      return this._lastEmitPromise;
    }
    const hasCoords = payload.x != null && payload.y != null;
    const final = hasCoords
      ? { ...payload, band: this._attackBand, lane: this._attackLane }
      : { ...this._eventPayload(payload), ...payload, ...this._eventCoords(8) };
    const p = this.matchFlow.onEvent(type, final) || Promise.resolve();
    this._lastEmitPromise = p;
    return p;
  }

  // Returns a Promise (when an event handler animated something) or
  // undefined (flavor / log-only events). The async tickEvent awaits
  // this so the next tick doesn't fire mid-animation.
  // Per-call we reset _lastEmitPromise; non-async handlers that just
  // emit at the end have their Promise picked up via that field, so
  // the return value covers async- and sync-emitting handlers alike.
  generateEvent() {
    this._lastEmitPromise = null;
    // Hold off while the kickoff is being set up — the matchFlow is animating players
    // into their halves and the ball hasn't been kicked yet.
    if (this.matchFlow?._kickoffMode) return;

    // Walk down the phase dispatcher. Handlers may return their own
    // Promise (async chain events) or rely on _lastEmitPromise.
    const result = (() => {
      // Rare: late-game special events interrupt any phase
      if (this.timeRemaining < 35 && Math.random() < 0.03) {
        this._attackPhase = null;
        return this.substitutionEvent();
      }
      if (this.timeRemaining < 45 && Math.random() < 0.02) {
        this._attackPhase = null;
        return this.injuryEvent();
      }

      // Flavor events: atmosphere, weather, oddities. Don't reset attack phase.
      const fr = Math.random();
      if (fr < 0.006) return this.streakerEvent();
      if (fr < 0.012) return this.pitchInvaderEvent();
      if (fr < 0.02)  return this.floodlightEvent();
      if (fr < 0.03)  return this.weatherEvent();
      if (fr < 0.045) return this.ballBoyEvent();
      if (fr < 0.065) return this.crowdChantEvent();
      if (fr < 0.08)  return this.managerArguesEvent(Math.random() < 0.5 ? "player" : "cpu");

      if (!this._attackPhase) return this._beginPossession();
      if (this._attackPhase === "buildup") return this._doBuildup();
      if (this._attackPhase === "progression") return this._doProgression();
      return this._doDanger();
    })();

    // If the handler returned a Promise (async path), use that;
    // otherwise fall back to whatever _emitMatchEvent stashed.
    return (result && typeof result.then === 'function')
      ? result
      : this._lastEmitPromise;
  }

  // ── Midfield battle: determines who wins possession, starts an attack ────
  _beginPossession() {
    const pZones = this.getZoneRatings(this.playerTeam, this.playerFormation);
    const cZones = this.getZoneRatings(this.cpuTeam, this.cpuFormation);

    const mentalityInstr = {
      "ultra-def": -16,
      defensive: -8,
      normal: 0,
      attacking: 8,
      "gung-ho": 16,
    };
    const instrMod = mentalityInstr[this.tactics.mentality] || 0;
    const closingMod = {
      always: 8,
      standard: 0,
      "stand-off": -5,
      "own-half": 2,
    };
    const pressingBoost = closingMod[this.tactics.closingDown] || 0;

    const pMid =
      pZones.midfield + instrMod + pressingBoost + (this.momentum - 50) * 0.15;
    const cMid = cZones.midfield - instrMod;
    const midTotal = pMid + cMid;
    const playerHasBall =
      Math.random() < (midTotal > 0 ? pMid / midTotal : 0.5);
    const possession = playerHasBall ? "player" : "cpu";

    // Update possession stat
    const possBias = (pMid / (midTotal || 1)) * 40 + 30;
    this.stats.playerPossession = Math.round(
      this.stats.playerPossession * 0.9 + possBias * 0.1,
    );
    this.updatePossession();

    // Card events are possession-neutral: don't reset the attack flow
    const scoreDiff = this.playerScore - this.cpuScore;
    const chaseMod = playerHasBall
      ? scoreDiff < -1
        ? 0.03
        : 0
      : scoreDiff > 1
        ? 0.03
        : 0;
    if (Math.random() < 0.04 + chaseMod) {
      this.cardEvent(possession === "player" ? "cpu" : "player");
      return; // Phase stays null; next tick re-battles
    }

    this._attackTeam = possession;
    this._phaseTicks = 0;
    this._dribbleStreak = 0; // fresh attack — chain resets

    // Possession resets to the attacking team's own half. Lane is freshly chosen
    // with a centre-bias.
    this._setZone(possession === "player" ? 1 : 3, this._attackLane);
    this._resetLane();

    // Visual: show the ball changing hands, now anchored to the new zone
    this._emitMatchEvent(
      "possession",
      this._eventPayload({ team: possession, jitter: 14 }),
    );

    // Gung-ho / direct teams launch immediately, skipping patient buildup.
    // Counter-Attack tactic adds a big +35 % chance to skip — the team wins it deep
    // and breaks fast (only applies for the player team for now; CPU baseline is no).
    const skipChance =
      possession === "player"
        ? ({
            "gung-ho": 0.4,
            attacking: 0.2,
            normal: 0,
            defensive: 0,
            "ultra-def": 0,
          }[this.tactics.mentality] || 0) +
          ({ direct: 0.2, mixed: 0, short: 0 }[this.tactics.passing] || 0) +
          (this.tactics.counterAttack === "yes" ? 0.35 : 0)
        : 0;

    this._attackPhase = Math.random() < skipChance ? "progression" : "buildup";
    if (this._attackPhase === "progression") this._advanceZone(1);
  }

  // ── Buildup phase: working ball out from defense / own half ───────────────
  _doBuildup() {
    const team = this._attackTeam;
    const opp = team === "player" ? "cpu" : "player";
    this._phaseTicks++;

    // High press by opponent: chance to steal the ball in deep buildup
    const defTeamObj = opp === "player" ? this.playerTeam : this.cpuTeam;
    const defZones = this.getZoneRatings(
      defTeamObj,
      opp === "player" ? this.playerFormation : this.cpuFormation,
    );
    const pressMod =
      opp === "player"
        ? { always: 1.4, standard: 1.0, "stand-off": 0.6, "own-half": 0.75 }[
            this.tactics.closingDown
          ] || 1.0
        : 1.0;
    // Man-marking sticks tighter to ball-carriers → modest turnover bonus.
    const markMod =
      opp === "player" ? (this.tactics.marking === "man" ? 1.1 : 1.0) : 1.0;
    const turnoverChance =
      (defZones.midfield / 100) * pressMod * markMod * 0.18;

    if (Math.random() < turnoverChance) {
      // Sometimes a defensive header wins the duel instead of a tackle
      if (Math.random() < 0.3) this.headerEvent(opp, false);
      else this.tackleEvent(opp);
      this._attackTeam = opp;
      this._attackPhase = "buildup";
      this._phaseTicks = 0;
      return;
    }

    // (Random throw-in and goal-kick interjections used to fire
    // here at 6% / 10%. They were the main "out of nowhere"
    // events the user noticed. Throw-ins + goal kicks now
    // emerge naturally as outcomes of failed passes (see
    // passEvent), and goal kicks also follow restart(opp) after
    // a missed shot / save / blocked attempt in the danger
    // phase. The time-wasting tactic still gets honoured: a
    // leading team with timeWasting=often is more likely to
    // slow play with a slight extra pass-failure tilt below.)
    const isLeading =
      team === "player"
        ? this.playerScore > this.cpuScore
        : this.cpuScore > this.playerScore;
    if (
      team === "player" &&
      isLeading &&
      this.tactics.timeWasting === "often"
    ) {
      // Tiny chance the buildup is interrupted by a deliberate
      // ball-out-of-play moment for a throw-in. Cosmetic only
      // — still hands the ball to the throwing team.
      if (Math.random() < 0.04) {
        this.throwInEvent(team);
        return;
      }
    }

    // How many buildup passes before pushing forward.
    //   Base    — team passing style (short / mixed / direct).
    //   Mentality — defensive sides recycle longer, attacking
    //               sides push earlier.
    //   Counter — break fast → one fewer touch.
    //   Forward with holdUpBall: yes → patient link-play (+1).
    //   2+ eager playmakers (throughBalls: often) → quick
    //   release (−1). Floor at 1, cap at 5 so the chain never
    //   degenerates into 0-pass or endless-touch buildups.
    const teamObjBO = team === "player" ? this.playerTeam : this.cpuTeam;
    const buildBase =
      team === "player"
        ? { short: 3, mixed: 2, direct: 1 }[this.tactics.passing] || 2
        : 2;
    const buildMent =
      team === "player"
        ? {
            "ultra-def": 1,
            defensive: 1,
            normal: 0,
            attacking: -1,
            "gung-ho": -1,
          }[this.tactics.mentality] || 0
        : 0;
    const buildCntr =
      team === "player" && this.tactics.counterAttack === "yes" ? -1 : 0;
    const buildHold = teamObjBO?.onField?.some(
      (p) =>
        ["ST", "CF", "CAM"].includes(p.position) &&
        p.instructions?.holdUpBall === "yes",
    )
      ? 1
      : 0;
    const eagerCount =
      teamObjBO?.onField?.filter(
        (p) =>
          ["CM", "CAM", "CDM"].includes(p.position) &&
          p.instructions?.throughBalls === "often",
      ).length || 0;
    const buildRel = eagerCount >= 2 ? -1 : 0;
    const maxBuildup = Math.max(
      1,
      Math.min(5, buildBase + buildMent + buildCntr + buildHold + buildRel),
    );

    if (this._phaseTicks >= maxBuildup) {
      const ok = this.passEvent(team); // final ball over the top / into midfield
      if (!ok) {
        // pass given away / offside
        this._attackTeam = opp;
        this._attackPhase = "buildup";
        this._phaseTicks = 0;
        return;
      }
      this._attackPhase = "progression";
      this._phaseTicks = 0;
      this._advanceZone(1); // shift one band forward
    } else if (Math.random() < 0.18) {
      // Small chance the carrier runs the ball forward instead of
      // passing — adds visible on-ball carrying that the old pass-
      // -only buildup never showed. Fires the dedicated `carry`
      // animation in MatchFlow, then stays in buildup.
      this.carryEvent(team);
    } else {
      const ok = this.passEvent(team); // safe pass, staying in own half
      if (!ok) {
        this._attackTeam = opp;
        this._attackPhase = "buildup";
        this._phaseTicks = 0;
        return;
      }
      // Occasional small lane shift to keep things visually varied
      if (Math.random() < 0.25)
        this._attackLane =
          (this._attackLane + (Math.random() < 0.5 ? -1 : 1) + 3) % 3;
    }
  }

  // ── Progression phase: pushing into the attacking third ───────────────────
  _doProgression() {
    const team = this._attackTeam;
    const opp = team === "player" ? "cpu" : "player";
    this._phaseTicks++;

    const defTeamObj = opp === "player" ? this.playerTeam : this.cpuTeam;
    const defZones = this.getZoneRatings(
      defTeamObj,
      opp === "player" ? this.playerFormation : this.cpuFormation,
    );
    const pressMod =
      opp === "player"
        ? { always: 1.3, standard: 1.0, "stand-off": 0.65, "own-half": 0.8 }[
            this.tactics.closingDown
          ] || 1.0
        : 1.0;
    const interceptionChance = (defZones.defense / 100) * pressMod * 0.2;

    const r = Math.random();

    if (r < interceptionChance) {
      if (r < interceptionChance * 0.4) {
        // Defense sprung the offside trap
        this.offsideTrapEvent(opp);
        this._attackTeam = opp;
        this._attackPhase = "buildup";
        this._phaseTicks = 0;
      } else if (r < interceptionChance * 0.75) {
        // Defense wins ball cleanly in the final third
        this.tackleEvent(opp);
        this._attackTeam = opp;
        this._attackPhase = "buildup";
        this._phaseTicks = 0;
      } else {
        // Defense clears — ball goes out for a corner. The attacking
        // team takes the corner, so they retain possession; the next
        // tick lands in the danger phase to resolve the in-box action.
        this.cornerEvent(team);
        this._attackPhase = "danger";
        this._attackTeam = team;
        this._phaseTicks = 0;
      }
      return;
    }

    // Speculative long shot from outside the box — ends the attack.
    // Probability scales only with how many onfield mids have the individual
    // longShots instruction set to 'often' (Long Shots is per-player only in CM 03/04).
    const teamObjLS = team === "player" ? this.playerTeam : this.cpuTeam;
    const oftenShooters =
      teamObjLS?.onField?.filter(
        (p) =>
          ["CM", "CAM", "CDM", "LM", "RM"].includes(p.position) &&
          p.instructions?.longShots === "often",
      ).length || 0;
    const lsProb = Math.min(0.25, 0.06 + oftenShooters * 0.045);
    if (Math.random() < lsProb) {
      this.longShotEvent(team);
      this._attackPhase = null;
      this._attackTeam = null;
      this._phaseTicks = 0;
      return;
    }

    // Mazy dribble past defenders — pushes attack on if successful.
    //   Base    8 % per tick.
    //   Players runWithBall: often boost it (capped).
    //   Passing style — direct teams attack on the carry,
    //                   short teams favour combinations.
    //   Mentality — gung-ho / attacking biases up,
    //               defensive / ultra-def biases down.
    //   Counter-attack — +4 % (charge in transition).
    //   Chain bonus — a player who just beat his man is
    //                 more likely to try again, capped at
    //                 2 successive dribbles so the chain
    //                 doesn't loop forever.
    const teamObjDB = team === "player" ? this.playerTeam : this.cpuTeam;
    const oftenRunners =
      teamObjDB?.onField?.filter(
        (p) =>
          ["LW", "RW", "CAM", "ST", "CF", "LM", "RM"].includes(p.position) &&
          p.instructions?.runWithBall === "often",
      ).length || 0;
    const passingDrib =
      team === "player"
        ? { direct: 0.05, mixed: 0, short: -0.03 }[this.tactics.passing] || 0
        : 0;
    const mentalityDrib =
      team === "player"
        ? {
            "gung-ho": 0.05,
            attacking: 0.03,
            normal: 0,
            defensive: -0.02,
            "ultra-def": -0.04,
          }[this.tactics.mentality] || 0
        : 0;
    const counterDrib =
      team === "player" && this.tactics.counterAttack === "yes" ? 0.04 : 0;
    const chainBonus =
      this._dribbleStreak > 0 && this._dribbleStreak < 2 ? 0.12 : 0;
    const dribProb = Math.max(
      0,
      Math.min(
        0.4,
        0.08 +
          oftenRunners * 0.025 +
          passingDrib +
          mentalityDrib +
          counterDrib +
          chainBonus,
      ),
    );
    if (Math.random() < dribProb) {
      const kept = this.dribbleEvent(team) !== false;
      if (kept) {
        this._dribbleStreak = (this._dribbleStreak || 0) + 1;
        return; // stay in progression
      }
      // Lost the ball mid-dribble — possession swaps to the
      // defender's team, attack restarts from their half.
      this._dribbleStreak = 0;
      this._attackTeam = opp;
      this._attackPhase = "buildup";
      this._phaseTicks = 0;
      return;
    }
    // Any non-dribble branch breaks the chain.
    this._dribbleStreak = 0;

    // Carry forward — middle third of the pitch invites the
    // carrier to drive at the defence before passing. Fires the
    // dedicated `carry` MatchFlow animation so the ball visibly
    // travels with the player. Stays in progression.
    if (Math.random() < 0.20) {
      this.carryEvent(team);
      return;
    }

    // How long to build in the final third before forcing a shot.
    // Same tactic / instruction levers as buildup, plus the
    // CM 01/02 hold-up-ball signal that's been there from day 1.
    const menMod =
      team === "player"
        ? ({
            "gung-ho": 0,
            attacking: 0,
            normal: 1,
            defensive: 2,
            "ultra-def": 2,
          }[this.tactics.mentality] ?? 1)
        : 1;
    const pasMod =
      team === "player"
        ? ({ direct: 0, mixed: 0, short: 1 }[this.tactics.passing] ?? 0)
        : 0;
    const counterMod =
      team === "player" && this.tactics.counterAttack === "yes" ? -1 : 0;
    const teamObjForHold = team === "player" ? this.playerTeam : this.cpuTeam;
    const holdMod = teamObjForHold?.onField?.some(
      (p) =>
        ["ST", "CF", "CAM"].includes(p.position) &&
        p.instructions?.holdUpBall === "yes",
    )
      ? 1
      : 0;
    const progEagerCount =
      teamObjForHold?.onField?.filter(
        (p) =>
          ["CM", "CAM", "CDM"].includes(p.position) &&
          p.instructions?.throughBalls === "often",
      ).length || 0;
    const releaseMod = progEagerCount >= 2 ? -1 : 0;
    const maxProg = Math.max(
      0,
      Math.min(4, menMod + pasMod + holdMod + counterMod + releaseMod),
    );

    if (this._phaseTicks > maxProg) {
      // Final ball: through-ball frequency scales with how many onfield playmakers
      // have throughBalls: often (base 18 %, up to ~50 %).
      const oftenPassers =
        teamObjForHold?.onField?.filter(
          (p) =>
            ["CAM", "CM", "LW", "RW"].includes(p.position) &&
            p.instructions?.throughBalls === "often",
        ).length || 0;
      const tbProb = Math.min(0.55, 0.18 + oftenPassers * 0.1);
      // Wing crosses: when wide players are set to crossBall: often, the final ball
      // becomes a cross into the box (resolves as an aerial chance / header).
      const oftenCrossers =
        teamObjForHold?.onField?.filter(
          (p) =>
            ["LB", "RB", "LWB", "RWB", "LM", "RM", "LW", "RW"].includes(
              p.position,
            ) && p.instructions?.crossBall === "often",
        ).length || 0;
      const crossProb = Math.min(0.45, 0.05 + oftenCrossers * 0.1);
      // Ball travels into the danger zone (final third)
      this._setZone(team === "player" ? 4 : 0, this._attackLane);
      // Final ball: header/through-ball always commits to danger;
      // a plain pass can be intercepted, which hands the ball over.
      let ok = true;
      if (Math.random() < crossProb) this.headerEvent(team, true);
      else if (Math.random() < tbProb) this.throughBallEvent(team);
      else ok = this.passEvent(team);
      if (!ok) {
        this._attackTeam = opp;
        this._attackPhase = "buildup";
        this._phaseTicks = 0;
        return;
      }
      this._attackPhase = "danger";
      this._phaseTicks = 0;
    } else {
      const ok = this.passEvent(team); // patient build-up in the final third
      if (!ok) {
        this._attackTeam = opp;
        this._attackPhase = "buildup";
        this._phaseTicks = 0;
        return;
      }
      // 25 % chance to advance one more band — keeps the attack moving forward
      if (Math.random() < 0.25) this._advanceZone(1);
      // Or a small lateral shift to widen / cut inside
      else if (Math.random() < 0.3)
        this._attackLane =
          (this._attackLane + (Math.random() < 0.5 ? -1 : 1) + 3) % 3;
    }
  }

  // ── Danger phase: shot situation — always ends the attack sequence ────────
  _doDanger() {
    const team = this._attackTeam;
    const opp = team === "player" ? "cpu" : "player";

    // Lock the zone to the attacking team's final third for this whole resolution.
    // Subsequent events (goal / save / chance / etc.) inherit this zone.
    this._setZone(team === "player" ? 4 : 0, this._attackLane);

    // Reset state first so any re-entrant call (goalEvent → missedChanceEvent) is clean
    this._attackPhase = null;
    this._attackTeam = null;
    this._phaseTicks = 0;
    this._dribbleStreak = 0;

    const pZones = this.getZoneRatings(this.playerTeam, this.playerFormation);
    const cZones = this.getZoneRatings(this.cpuTeam, this.cpuFormation);

    const atkZone = team === "player" ? pZones.attack : cZones.attack;
    const defZone = team === "player" ? cZones.defense : pZones.defense;

    const atkMult =
      team === "player"
        ? {
            "ultra-def": 0.78,
            defensive: 0.9,
            normal: 1.0,
            attacking: 1.12,
            "gung-ho": 1.28,
          }[this.tactics.mentality] || 1.0
        : 1.0;
    const defMult =
      team === "player"
        ? 1.0
        : {
            "ultra-def": 1.28,
            defensive: 1.12,
            normal: 1.0,
            attacking: 0.9,
            "gung-ho": 0.78,
          }[this.tactics.mentality] || 1.0;
    const passMult =
      team === "player"
        ? { direct: 1.1, mixed: 1.0, short: 0.92 }[this.tactics.passing] || 1.0
        : 1.0;

    const moMod = (this.momentum - 50) * (team === "player" ? 0.2 : -0.2);
    const effAtk = atkZone * atkMult * passMult + moMod;
    const effDef = defZone * defMult;
    const attackScore = effAtk / (effAtk + effDef + 0.01);

    const r2 = Math.random();

    // Sets the post-event possession so the NEXT generateEvent tick
    // continues from the correct team. Pass the team that owns the
    // ball after the event resolves; pass nothing to leave the
    // state as null/null (kick-off or midfield-battle restart).
    const restart = (nextTeam) => {
      if (!nextTeam) return;
      this._attackTeam = nextTeam;
      this._attackPhase = "buildup";
    };

    // Rare specials — most resolve internally (penalty / free kick /
    // 1-on-1 / spectacular / own goal end the attack and the next
    // tick starts with a midfield battle or kickoff). The ones with
    // a clear post-event owner explicitly call restart().
    if (Math.random() < 0.04) {
      this.penaltyEvent(team);
      return;
    }
    if (Math.random() < 0.05) {
      this.freeKickEvent(team);
      return;
    }
    if (Math.random() < 0.06 && attackScore > 0.5) {
      this.oneOnOneEvent(team);
      return;
    }
    if (Math.random() < 0.05) {
      this.headerEvent(team, true);
      return;
    }
    if (Math.random() < 0.04) {
      this.goalmouthScrambleEvent(team);
      restart(opp);
      return;
    } // scramble usually cleared
    if (Math.random() < 0.015 && attackScore > 0.55) {
      this.spectacularEvent(team);
      return;
    }
    if (Math.random() < 0.012) {
      this.ownGoalEvent(team);
      return;
    }
    if (Math.random() < 0.02) {
      this.goalDisallowedEvent(team);
      restart(opp);
      return;
    } // defender's restart

    // A "save" branch is still a shot — increment BOTH shots and
    // shotsOnTarget. Inlined helper keeps the branch tables compact.
    const countSave = () => {
      if (team === "player") {
        this.stats.playerShots++;
        this.stats.playerShotsOnTarget++;
      } else {
        this.stats.cpuShots++;
        this.stats.cpuShotsOnTarget++;
      }
    };
    if (attackScore > 0.62) {
      if (r2 < 0.28)
        this.goalEvent(team); // → kickoff
      else if (r2 < 0.55)
        this.chanceEvent(team); // → ambiguous (midfield battle)
      else if (r2 < 0.68) {
        this.missedChanceEvent(team);
        restart(opp);
      } // defender's goal kick
      else if (r2 < 0.78) {
        if (!this.barEvent(team)) restart(opp);
      } // rebound — winner from loose-ball race, else opp clears
      else if (r2 < 0.86) {
        this.cornerEvent(team);
        restart(team);
      } // attacker retains via corner
      else {
        countSave();
        if (!this.saveEvent()) restart(opp);
      }
    } else if (attackScore > 0.48) {
      if (r2 < 0.12) this.goalEvent(team);
      else if (r2 < 0.32) this.chanceEvent(team);
      else if (r2 < 0.5) {
        this.missedChanceEvent(team);
        restart(opp);
      } else if (r2 < 0.64) {
        countSave();
        if (!this.saveEvent()) restart(opp);
      } else if (r2 < 0.76) {
        if (!this.barEvent(team)) restart(opp);
      } else if (r2 < 0.88) {
        this.cornerEvent(team);
        restart(team);
      } else {
        this.tackleEvent(opp);
        restart(opp);
      } // defender wins the ball
    } else {
      if (r2 < 0.05) this.goalEvent(team);
      else if (r2 < 0.16) this.chanceEvent(team);
      else if (r2 < 0.38) {
        countSave();
        if (!this.saveEvent()) restart(opp);
      } else if (r2 < 0.58) {
        this.missedChanceEvent(team);
        restart(opp);
      } else if (r2 < 0.72) {
        this.cornerEvent(team);
        restart(team);
      } else {
        this.tackleEvent(opp);
        restart(opp);
      }
    }
  }

  goalEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const defTeamObj = team === "player" ? this.cpuTeam : this.playerTeam;
    if (teamObj.onField.length === 0) return;

    // Hold the next event tick so the goal animation (wind-up +
    // ball-to-net + celebration runs ≈ 2 s base) can finish before
    // the engine reads the next action.
    this._nextTickDelay = 1500;

    // Every goal event is a shot — the last passer (if any)
    // gets a key-pass credit. Assist supersedes when the shot
    // becomes a goal, but the key-pass tally still moves.
    this._creditKeyPass(team);

    // Prefer attackers (ST/CF/LW/RW/CAM) as scorer, biased by their forwardRuns
    // instruction so "often" runners are more likely to be on the end of moves.
    const attackers = teamObj.onField.filter((p) =>
      ["ST", "CF", "LW", "RW", "CAM"].includes(p.position),
    );
    const scorer =
      attackers.length > 0
        ? this._pickByInstruction(attackers, "forwardRuns")
        : teamObj.getRandomPlayer(true);
    // Assist must not be the scorer themselves.
    let assist = null;
    if (Math.random() > 0.35) {
      const helpers = (teamObj.onField || []).filter((p) => p !== scorer);
      if (helpers.length)
        assist = helpers[Math.floor(Math.random() * helpers.length)];
    }

    // GK opposition resistance
    const gk = defTeamObj.onField.find((p) => p.position === "GK");
    const gkSave = gk
      ? ((gk.reflexes || 70) * 0.4 +
          (gk.handling || 70) * 0.3 +
          (gk.positioning || 70) * 0.3) /
        100
      : 0.65;

    // Scorer quality: finishing × composure, both adjusted for
    // the role the scorer is playing.
    const finishRating =
      (this._effectiveAttr(scorer, "finishing", 70) +
        this._effectiveAttr(scorer, "composure", 70)) /
      200;
    const luckBoost = ((scorer.luck || 50) - 50) / 200;
    const goalChance = finishRating - gkSave * 0.5 + luckBoost + 0.3;

    if (Math.random() > Math.max(0.15, Math.min(0.92, goalChance))) {
      this.missedChanceEvent(team);
      return;
    }

    const minute = this.rules.getMatchMinute(this.timeRemaining);
    this.goals.push({
      team,
      scorer: scorer.name,
      assister: assist?.name ?? null,
      time: `${minute}'`,
      kind: "open",
    });

    const scorerId =
      team === "player"
        ? this.playerTeam.onField.indexOf(scorer)
        : this.cpuTeam.onField.indexOf(scorer) + 100;
    const teamId = team === "player" ? 1 : 2;

    if (team === "player") {
      this.playerScore++;
      this.stats.playerShots++;
      this.stats.playerShotsOnTarget++;
      this.momentum = Math.min(100, this.momentum + 20);
    } else {
      this.cpuScore++;
      this.stats.cpuShots++;
      this.stats.cpuShotsOnTarget++;
      this.momentum = Math.max(0, this.momentum - 15);
    }
    const assistText = assist
      ? ` (assist: <b class="ev-name">${assist.name}</b>)`
      : "";
    this._addStat(scorer, "shots");
    this._addStat(scorer, "shotsOnTarget");
    this._addStat(scorer, "goalsScored"); // per-match goals
    if (scorer && typeof scorer.goals === "number") scorer.goals++; // career
    this._applyPersonality(scorer, "goalScored");
    if (assist) {
      this._addStat(assist, "assistsGiven");
      if (typeof assist.assists === "number") assist.assists++;
      this._applyPersonality(assist, "assist");
    }
    this.audio?.goalRoar();
    this.dramatic?.play("goal", {
      name: scorer.name,
      minute,
      color:
        team === "player"
          ? this.playerTeam?.jerseyColor
          : this.cpuTeam?.jerseyColor,
    });
    this.addEvent(
      `⚽ GOAL (${minute}')! <b class="ev-name">${scorer.name}</b> scores!${assistText}`,
      "goal",
      team,
    );

    this._emitMatchEvent("goal", { scorer: scorerId, team });
    this.showCelebration(scorer, team);
  }

  getTeamStrength(teamObj) {
    if (!teamObj || teamObj.onField.length === 0) return 50;
    let total = 0,
      n = 0;
    teamObj.onField.forEach((p) => {
      if (p.position !== "GK") {
        const skill =
          (this._effectiveAttr(p, "finishing", 60) +
            this._effectiveAttr(p, "passing", 60) +
            this._effectiveAttr(p, "offTheBall", 60) +
            this._effectiveAttr(p, "tackling", 60)) /
          4;
        total += skill * (1 + (p.influence || 70) / 200);
        n++;
      }
    });
    return n > 0 ? Math.round(total / n) : 50;
  }

  chanceEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    // Chance is a shot that ends ambiguously — give the animation
    // (~1 s) time to play before the next event tick.
    this._nextTickDelay = 800;
    // Prefer off-the-ball movement positions, weighted by forwardRuns instruction
    // so 'often' runners get into shooting positions more frequently.
    const movers = teamObj.onField.filter((p) =>
      ["ST", "CF", "CAM", "LW", "RW"].includes(p.position),
    );
    const player =
      movers.length > 0
        ? this._pickByInstruction(movers, "forwardRuns")
        : teamObj.getRandomPlayer(true);
    const otb = this._effectiveAttr(player, "offTheBall", 70);
    const quality = otb > 82 ? "Clear" : otb > 68 ? "Good" : "Half";
    if (team === "player") {
      this.stats.playerShots++;
      this.momentum = Math.min(100, this.momentum + 5);
    } else {
      this.stats.cpuShots++;
      this.momentum = Math.max(0, this.momentum - 4);
    }
    this._addStat(player, "shots");
    this.audio?.crowdCheer();
    this.addEvent(
      `🎯 ${quality} chance for <b class="ev-name">${player.name}</b>!`,
      "chance",
      team,
    );
    this._emitMatchEvent("chance", { team });
  }

  tackleEvent(team) {
    // _evTackle animates a defender + ball-carrier converging on
    // the same spot, then a ball-clear pass to a teammate.
    // Full chain ~1.2 s base.
    this._nextTickDelay = 700;
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const attTeam = team === "player" ? "cpu" : "player";
    // Prefer CDM/CB/LB/RB as tacklers
    const tacklers = teamObj.onField.filter((p) =>
      ["CDM", "CB", "LB", "RB", "LWB", "RWB"].includes(p.position),
    );
    const defender =
      tacklers.length > 0
        ? tacklers[Math.floor(Math.random() * tacklers.length)]
        : teamObj.getRandomPlayer(true);
    // Every attempt counts — success rate = tackles / tacklesAttempted
    this._addStat(defender, "tacklesAttempted");

    // Tackle success: tackling + anticipation vs stamina
    const staminaFactor = (defender.stamina || 70) / 100;
    const det = (defender.determination || 70) / 100;
    const tacklePower =
      (this._effectiveAttr(defender, "tackling", 65) * 0.55 +
        this._effectiveAttr(defender, "anticipation", 65) * 0.45) /
      100;
    const tackleSuccess =
      tacklePower * (staminaFactor + (1 - staminaFactor) * det * 0.5) * 0.9 +
      0.15;

    // Tackling style: defender's individual setting overrides team via _playerTactic.
    // hard = more success but more fouls; easy = fewer fouls, fewer wins.
    const tacklingStyle = this._playerTactic(defender, "tackling") || "normal";
    const tackleBoost =
      tacklingStyle === "hard" ? 0.08 : tacklingStyle === "easy" ? -0.08 : 0;
    // Tight-marking tacklers stick closer and read the ball-carrier — modest extra boost
    const tightBoost = defender.instructions?.tightMarking === "yes" ? 0.06 : 0;
    const adjustedSuccess = Math.min(
      0.92,
      tackleSuccess + tackleBoost + tightBoost,
    );
    const foulRate =
      tacklingStyle === "hard" ? 0.55 : tacklingStyle === "easy" ? 0.2 : 0.4;

    if (Math.random() > adjustedSuccess) {
      const minute = this.rules.getMatchMinute(this.timeRemaining);
      // player tackling style sets foul rate; CPU always uses base 40%
      const effectiveFoulRate = team === "player" ? foulRate : 0.4;
      if (Math.random() < effectiveFoulRate) {
        this.audio?.foul();
        this._addStat(defender, "fouls");
        // Credit a victim from the opposing team — picks a random
        // attacker as the player who was fouled.
        const victims =
          (team === "player" ? this.cpuTeam : this.playerTeam)?.onField || [];
        if (victims.length) {
          const victim = victims[Math.floor(Math.random() * victims.length)];
          this._addStat(victim, "foulsSuffered");
        }
        if (team === "player") this.stats.playerFouls++;
        else this.stats.cpuFouls++;
        this.addEvent(
          `🟡 Foul by <b class="ev-name">${defender.name}</b> (${minute}')! Free kick awarded.`,
          "tackle",
          team,
          "medium",
        );

        // Foul coords from the engine's attack band so freeKickEvent
        // can route to the right section resolver (own / mid / att).
        // Band → x map (attacker's perspective):
        //   1 = defensive third, 2 = midfield, 3 = attacking third.
        const band = this._attackBand;
        const foulX = (() => {
          if (attTeam === "player") {
            if (band <= 1) return 12 + Math.random() * 20;   // own third
            if (band === 2) return 38 + Math.random() * 24;  // midfield
            return 68 + Math.random() * 20;                  // attacking
          }
          if (band >= 3) return 68 + Math.random() * 20;     // cpu own
          if (band === 2) return 38 + Math.random() * 24;
          return 12 + Math.random() * 20;
        })();
        const foulY = 25 + Math.random() * 50;
        this.freeKickEvent(attTeam, foulX, foulY);

        if (Math.random() < 0.2) this.cardEvent(team, defender); // card the actual fouler
      } else {
        this.addEvent(
          `🛡️ <b class="ev-name">${defender.name}</b> misses the tackle!`,
          "tackle",
          team,
        );
      }
      return;
    }

    this._addStat(defender, "duelsWon");
    this._addStat(defender, "groundDuelsWon");
    this._addStat(defender, "tackles"); // per-player tackle counter for rating
    if (team === "player") {
      this.stats.playerTackles++;
      this.momentum = Math.min(100, this.momentum + 3);
      this.addEvent(
        `🛡️ <b class="ev-name">${defender.name}</b> wins the ball!`,
        "tackle",
        team,
      );
    } else {
      this.stats.cpuTackles++;
      this.momentum = Math.max(0, this.momentum - 3);
      this.addEvent(
        `🛡️ <b class="ev-name">${defender.name}</b> dispossesses the attacker!`,
        "tackle",
        team,
      );
    }
    this._emitMatchEvent("tackle", { team });

    // Carrier-pursuit on the new ball-winner — same pipeline as
    // pass reception. May immediately turn the recovery into an
    // interception by an opposing presser (which then flips
    // possession again).
    const defIdx = teamObj.onField.findIndex((p) => p.id === defender.id);
    if (defIdx >= 0) {
      const defSlotId = team === "player" ? defIdx : 100 + defIdx;
      this._onBallReceived(defSlotId);
    }

    // Tackle costs condition (determination softens it). Drains the
    // rolling `condition` field — the static `stamina` rating stays.
    const detMod = (defender.determination || 70) / 100;
    if (typeof defender.condition !== "number") defender.condition = 100;
    defender.condition = Math.max(
      0,
      defender.condition - 3 * (1 - detMod * 0.4),
    );
  }

  passEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    // Pass animation (~700 ms base) + supporting runs need room.
    this._nextTickDelay = 350;
    const passer = teamObj.getRandomPlayer(true);
    // Receiver must be a different teammate. Two independent
    // random picks used to produce the same player ~1-in-10
    // times, leading to "X passes to X" in the commentary.
    const teammates = (teamObj.onField || []).filter((p) => p !== passer);
    const receiver = teammates.length
      ? teammates[Math.floor(Math.random() * teammates.length)]
      : passer; // 11-vs-11 always has teammates; defensive only

    // Pass quality from vision/creativity/passing, modulated by
    // current condition — a tired passer mishits more, even if
    // their underlying stamina rating is high.
    const passSkill =
      (this._effectiveAttr(passer, "passing", 70) * 0.45 +
        this._effectiveAttr(passer, "vision", 60) * 0.3 +
        this._effectiveAttr(passer, "creativity", 60) * 0.25) /
      100;
    const conditionFactor = (passer.condition ?? 100) / 100;
    let passAccuracy = passSkill * (conditionFactor * 0.3 + 0.7);

    // Passing style — passer's individual setting overrides team via _playerTactic.
    // short = safer; direct = riskier but enables through-balls.
    const passerStyle =
      team === "player"
        ? this._playerTactic(passer, "passing") || "mixed"
        : "mixed";
    if (passerStyle === "short")
      passAccuracy = Math.min(0.96, passAccuracy * 1.06);
    if (passerStyle === "direct") passAccuracy *= 0.92;

    if (Math.random() > Math.min(0.96, passAccuracy)) {
      // Count the attempt even though it failed — pass-completion %
      // wouldn't make sense otherwise.
      this._addStat(passer, "passes");
      if (team === "player") this.stats.playerPasses++;
      else this.stats.cpuPasses++;
      this._lastPasser = null; // failed pass — clear key-pass candidate

      // Where did the ball go? Three outcomes weighted realistically.
      // Direct/long passes are likelier to miss the target entirely
      // and end up in the stands or behind the goal line.
      //   65% — intercepted in play  → opp defender gets credit
      //   25% — out for a throw-in   → opp restarts from touchline
      //   10% — overhit, goal-kick   → opp restarts from own box
      // Direct style bumps the dead-ball share a touch (worse touch
      // on the ball, more likely to fly out).
      const oppTeam = team === "player" ? "cpu" : "player";
      let outcomeRoll = Math.random();
      if (passerStyle === "direct") outcomeRoll *= 0.85; // skew toward dead ball
      const isThrowIn = outcomeRoll >= 0.65 && outcomeRoll < 0.9;
      const isGoalKick = outcomeRoll >= 0.9;

      if (isThrowIn) {
        this.addEvent(
          `⚪ <b class="ev-name">${passer.name}</b>'s pass drifts out for a throw-in.`,
          "pass",
          team,
        );
        this.throwInEvent(oppTeam);
      } else if (isGoalKick) {
        this.addEvent(
          `⚪ <b class="ev-name">${passer.name}</b> overhits — goal kick.`,
          "pass",
          team,
        );
        this.goalKickEvent(oppTeam);
      } else {
        // In-play interception — credit a defender on the
        // opposing team. Prefers CDM/CB/CM (good readers).
        const lostDesc =
          passerStyle === "direct"
            ? `⚪ <b class="ev-name">${passer.name}</b>'s direct pass is intercepted!`
            : `⚪ <b class="ev-name">${passer.name}</b> gives the ball away!`;
        this.addEvent(lostDesc, "pass", team);
        const opp =
          (team === "player" ? this.cpuTeam : this.playerTeam)?.onField || [];
        const readers = opp.filter((p) =>
          ["CDM", "CB", "CM", "LB", "RB", "LWB", "RWB"].includes(p.position),
        );
        const interceptor = (readers.length ? readers : opp)[
          Math.floor(
            Math.random() * (readers.length ? readers.length : opp.length),
          )
        ];
        if (interceptor) this._addStat(interceptor, "interceptions");
      }
      return false; // turnover → caller hands possession to opp
    }

    const passerId = teamObj.onField.indexOf(passer);
    const receiverId = teamObj.onField.indexOf(receiver);
    const baseId = team === "player" ? 0 : 100;
    const recvPitchId = baseId + receiverId;

    // Offside check: forward pass to an attacker who is beyond the last defender.
    // Only fires 25% of the time — reflects that linesmen don't catch everything.
    const isAttacker = ["ST", "CF", "LW", "RW", "CAM"].includes(
      receiver.position,
    );
    if (isAttacker && this.matchFlow && Math.random() < 0.25) {
      if (this.matchFlow.checkPassOffside(team, recvPitchId)) {
        const minute = this.rules.getMatchMinute(this.timeRemaining);
        this.addEvent(
          `🚩 OFFSIDE (${minute}') — <b class="ev-name">${receiver.name}</b> is flagged!`,
          "tackle",
          team === "player" ? "cpu" : "player",
        );
        this._emitMatchEvent("offside", { team }); // team = the offside attacker's team
        if (team === "player") this.stats.playerOffsides++;
        else this.stats.cpuOffsides++;
        this.momentum =
          team === "player"
            ? Math.max(0, this.momentum - 4)
            : Math.min(100, this.momentum + 4);
        return false; // free kick to the defending team
      }
    }

    // Describe pass quality — passerStyle already resolved with per-player override
    const vision = passer.vision || 60;
    const styleLabel =
      passerStyle === "direct"
        ? "direct ball"
        : passerStyle === "short"
          ? "short pass"
          : vision > 80
            ? "incisive ball"
            : vision > 65
              ? "good pass"
              : "short pass";
    const passDesc = styleLabel;

    this._addStat(passer, "passes");
    this._addStat(passer, "passesCompleted");
    // Remember the last completed pass — used by shot/header
    // events to credit key passes when a shot follows soon after.
    this._lastPasser = {
      player: passer,
      team,
      minute: this.rules.getMatchMinute(this.timeRemaining),
    };
    let recvSlotId;
    if (team === "player") {
      this.stats.playerPasses++;
      this.stats.playerPassesCompleted++;
      this.addEvent(
        `⚪ <b class="ev-name">${passer.name}</b> — ${passDesc} to <b class="ev-name">${receiver.name}</b>`,
        "pass",
        team,
      );
      recvSlotId = receiverId;
      this._emitMatchEvent("pass", {
        passer: passerId,
        receiver: receiverId,
        team,
      });
    } else {
      this.stats.cpuPasses++;
      this.stats.cpuPassesCompleted++;
      this.addEvent(
        `⚪ <b class="ev-name">${passer.name}</b> threads a ${passDesc} to <b class="ev-name">${receiver.name}</b>`,
        "pass",
        team,
      );
      recvSlotId = receiverId + baseId;
      this._emitMatchEvent("pass", {
        passer: passerId + baseId,
        receiver: receiverId + baseId,
        team,
      });
    }
    this.updatePossession();
    // Carrier-pursuit pre-roll on the receiver — may turn this into
    // an immediate interception. No-op in NonLive.
    this._onBallReceived(recvSlotId);
    return true; // pass completed — caller can continue the attack
  }

  saveEvent() {
    // Save animation (ball → GK → catch/parry + support runs ≈ 1.5 s).
    this._nextTickDelay = 900;
    // Saving team is the one being attacked
    const team =
      this.momentum > 55
        ? "cpu"
        : this.momentum < 45
          ? "player"
          : Math.random() > 0.5
            ? "player"
            : "cpu";
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const keeper = teamObj.onField.find((p) => p.position === "GK");

    this.audio?.save();
    if (keeper) {
      this._addStat(keeper, "saves");
      const reflexes = keeper.reflexes || 75;
      const quality =
        reflexes > 85
          ? "world-class save"
          : reflexes > 72
            ? "excellent save"
            : "decent stop";
      this.addEvent(
        `🧤 <b class="ev-name">${keeper.name}</b> — ${quality}!`,
        "save",
        team,
      );
      // Good saves boost morale a little
      if (team === "player") this.momentum = Math.min(100, this.momentum + 4);
      else this.momentum = Math.max(0, this.momentum - 4);
    } else {
      this.addEvent(`🧤 Great save!`, "save", team);
    }
    this._emitMatchEvent("save", { team });

    // Parry sub-roll — 35% of saves spill into the box, the rest
    // are clean catches. On a parry, race for the loose ball.
    // Returns the winning side if claimed, null otherwise.
    if (Math.random() < 0.35) {
      const ballX = team === "player" ? 90 : 10;
      const ballY = 50 + (Math.random() - 0.5) * 14;
      this.addEvent(
        `↩️ <b class="ev-name">${keeper?.name || "The keeper"}</b> parries — loose in the box!`,
        "save",
        team,
        "low",
      );
      return this._onBallLoose(ballX, ballY);
    }
    return null;
  }

  substitutionEvent() {
    // Auto-sub only ever applies to the CPU team — the user manages their own
    // subs via the Management Panel.
    const team = "cpu";
    if (!this.rules.canSubstitute(team)) return;
    const teamObj = this.cpuTeam;
    const sub = teamObj.makeSubstitution();

    if (sub) {
      const minute = this.rules.getMatchMinute(this.timeRemaining);
      this.rules.recordSub(team);
      this.substitutions.push({
        team,
        playerOut: sub.playerOut.name,
        playerIn: sub.playerIn.name,
        time: `${minute}'`,
      });
      this.addEvent(
        `🔄 Sub (${minute}'): <b class="ev-name">${sub.playerOut.name}</b> off, <b class="ev-name">${sub.playerIn.name}</b> on!`,
        "tackle",
        team,
        "medium",
      );
      // Track minutes played for both sides of the swap (CPU subs too).
      this._statSubOff(sub.playerOut);
      this._statSubOn(sub.playerIn);
      this._renderSubsStrip?.(); // instant chip update
    }
  }

  possessionChange() {
    const change = Math.random() > 0.5 ? 5 : -5;
    this.stats.playerPossession = Math.max(
      30,
      Math.min(70, this.stats.playerPossession + change),
    );
    this.updatePossession();
    const team = change > 0 ? "player" : "cpu";
    this._emitMatchEvent("possession", { team });
  }

  missedChanceEvent(team) {
    // Miss animation (~1 s) + scrambles.
    this._nextTickDelay = 600;
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const attackers = teamObj.onField.filter((p) =>
      ["ST", "CF", "LW", "RW", "CAM"].includes(p.position),
    );
    const player =
      attackers.length > 0
        ? attackers[Math.floor(Math.random() * attackers.length)]
        : teamObj.getRandomPlayer(true);

    // Low composure = more miss descriptions
    const composure = player.composure || 70;
    let missDesc;
    if (composure < 60) missDesc = "loses composure and blazes over!";
    else if (composure < 73) missDesc = "misses a great opportunity!";
    else missDesc = "can't find the finish!";

    if (team === "player") {
      this.stats.playerShots++;
      this.momentum = Math.max(0, this.momentum - 3);
    } else {
      this.stats.cpuShots++;
      this.momentum = Math.min(100, this.momentum + 2);
    }
    this.audio?.crowdGroan();
    this.addEvent(
      `❌ <b class="ev-name">${player.name}</b> ${missDesc}`,
      "chance",
      team,
    );
    this._emitMatchEvent("miss", { team });
  }

  barEvent(team) {
    // Woodwork — 50/50 split between crossbar (rebounds down into
    // the box) and a side post (deflects across or out for a corner).
    // Engine animates each branch differently per `kind`.
    this._nextTickDelay = 850;
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const player = teamObj.getRandomPlayer(true);

    const isPost = Math.random() < 0.5;
    // For posts pick which side — top (y≈46) or bottom (y≈54). The
    // engine uses this to anchor the impact + rebound geometry.
    const postSide = isPost ? (Math.random() < 0.5 ? "top" : "bottom") : null;

    this.audio?.woodwork();
    if (team === "player") this.stats.playerShots++;
    else this.stats.cpuShots++;
    this._addStat(player, "shots");

    const verb = isPost
      ? Math.random() < 0.5
        ? "smashes the post"
        : "rattles the upright"
      : Math.random() < 0.5
        ? "hits the crossbar"
        : "thunders against the bar";
    this.addEvent(
      `🔴 <b class="ev-name">${player.name}</b> ${verb}!`,
      "save",
      team,
    );
    this._emitMatchEvent("bar", {
      team,
      kind: isPost ? "post" : "bar",
      postSide,
    });

    // Woodwork hits ALWAYS produce a loose ball — race to the
    // rebound. Returns the winning side if a winner was claimed,
    // null otherwise (caller falls back to a deterministic clearance).
    const ballX = team === "player" ? 98 : 2;
    const ballY = postSide === "top" ? 46
                : postSide === "bottom" ? 54
                : 50;
    return this._onBallLoose(ballX, ballY);
  }

  cornerEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const defTeamObj = team === "player" ? this.cpuTeam : this.playerTeam;
    // Pick the best crosser (highest `crossing`) to take the corner.
    const corners = teamObj.onField
      .slice()
      .sort((a, b) => (b.crossing || 50) - (a.crossing || 50));
    const player = corners[0] || teamObj.getRandomPlayer(true);
    this._addStat(player, "cornersTaken");
    this._addStat(player, "crosses");
    if (team === "player") this.stats.playerCorners++;
    else this.stats.cpuCorners++;
    this.audio?.kick();
    this.addEvent(
      `🚩 Corner kick! <b class="ev-name">${player.name}</b> delivers into the box`,
      "pass",
      team,
      "medium",
    );
    // Pass both formations so _evCorner can pick the right attacking
    // shape (4-4-2 vs 4-3-3 etc.) and the right defender style
    // (man-mark vs zonal). Phase B formation-aware corners.
    const attackerFormation =
      team === "player" ? this.playerFormation : this.cpuFormation;
    const defenderFormation =
      team === "player" ? this.cpuFormation : this.playerFormation;
    // Defender's tactic — drives the counter-outlet count (1 by
    // default, 2 if counterAttack='yes'). Player's tactics live on
    // `this.tactics`; cpu side mirrors them unless cpuTactics is set
    // (NonLive harness wires its own).
    const defTactics =
      team === "player" ? (this.cpuTactics || this.tactics) : this.tactics;
    const defenderCounterAttack = defTactics?.counterAttack === "yes";
    this._emitMatchEvent("corner", {
      team,
      attackerFormation,
      defenderFormation,
      defenderCounterAttack,
    });
    this.dramatic?.play("corner", {
      takerColor: teamObj.jerseyColor,
      defenderColor: defTeamObj.jerseyColor,
      attackTeam: teamObj.onField || [],
      defendTeam: defTeamObj.onField || [],
    });
    // Stall the next event tick — corner kicks need the most
    // positioning time (taker walks to flag, attackers crowd
    // the box, defenders zone-mark). 4500 ms covers:
    //   • ~640 ms positioning animations
    //   • ~1100 ms tension beat before the cross is taken (matches
    //              MatchFlow._evCorner's 1700 ms cross-delivery delay
    //              minus the positioning window)
    //   • ~1300 ms cross + contest + ball settling
    //   • ~1500 ms silent gap before the next event fires (gives the
    //              eye a moment to register the outcome)
    // At Normal speed (mult 2.8) this becomes ~12.6 s of total corner
    // sequence — same cadence as a televised corner.
    this._nextTickDelay = 4500;
  }

  throwInEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    // Pick a realistic throw-in location along the touchline
    const sideY = Math.random() > 0.5 ? 2 : 98;
    const throwX = 18 + Math.random() * 64;
    const attackerFormation =
      team === "player" ? this.playerFormation : this.cpuFormation;
    const defenderFormation =
      team === "player" ? this.cpuFormation : this.playerFormation;
    const directFms = ["442", "451", "532", "541"];
    const isAttackingThird =
      (team === "player" && throwX > 67) ||
      (team === "cpu" && throwX < 33);
    const isLongThrow =
      directFms.includes(attackerFormation) && isAttackingThird;

    // Throw-in picker — pick the teammate physically nearest the
    // throw spot. The matchFlow engine knows real pitch positions
    // for every player; without that, fall back to a role-based
    // heuristic (wide players first) then random as a last resort.
    // For attacking-third throws on direct formations (4-4-2 /
    // 4-5-1 / 5-3-2 / 5-4-1), prefer a long-throw specialist —
    // the highest `crossing + strength` player within range.
    const player = this._pickThrower(
      teamObj,
      team,
      throwX,
      sideY,
      isLongThrow,
    );
    if (!player) return;

    this.addEvent(
      `🤾 Throw-in by <b class="ev-name">${player.name}</b>`,
      "pass",
      team,
      "medium",
    );

    // Pass the chosen thrower's slot ID into the event payload so
    // the engine animates the same player the commentary names.
    // Without this, _evThrowin would re-pick randomly and the two
    // could disagree.
    const slot = teamObj.onField.findIndex((p) => p.id === player.id);
    const throwerSlotId =
      slot >= 0 ? (team === "player" ? slot : 100 + slot) : null;

    // Pass both formations + the throw section so _evThrowin can pick
    // the right shape (short fan vs long throw, possession vs direct).
    // Phase C section + formation-aware throw-ins.
    this._emitMatchEvent("throwin", {
      team,
      sideY,
      throwX,
      throwerId: throwerSlotId,
      attackerFormation,
      defenderFormation,
    });
    // Long-throw into the box needs a longer beat so the cross +
    // jump animation lands; short throws are quick — small tension
    // only.
    this._nextTickDelay = isLongThrow ? 1600 : 800;
  }

  // Choose the most plausible throw-in taker.
  //   1. Long-throw specialist (attacking-third + direct formation):
  //      pick the highest `crossing + strength` player within 25
  //      pitch units of the throw spot. This is how real teams use
  //      a Delap-style specialist for attacking throws.
  //   2. Nearest teammate to the throw spot — needs live coords from
  //      MatchFlow.pitch.getPitchCoords; if those aren't available
  //      (engine not yet running), use a role-based proxy: wide
  //      players (FB/LWB/RWB/LM/RM/LW/RW) for the same touchline.
  //   3. Random outfield as final fallback.
  _pickThrower(teamObj, team, throwX, sideY, isLongThrow) {
    const candidates = (teamObj.onField || []).filter(
      (p) => p.position !== "GK",
    );
    if (!candidates.length) return null;

    // Try live pitch coords first — MatchFlow tracks visible
    // positions per slot id. Build a map id → { x, y } if the
    // engine is mounted.
    const flow = this.matchFlow;
    const slotIdOf = (idx) => (team === "player" ? idx : 100 + idx);
    const liveCoords = new Map();
    if (flow && flow._vis) {
      candidates.forEach((p) => {
        const slot = teamObj.onField.findIndex((x) => x.id === p.id);
        if (slot < 0) return;
        const v = flow._vis(slotIdOf(slot));
        if (v) liveCoords.set(p.id, { x: v.pitchX, y: v.pitchY });
      });
    }
    const distTo = (p) => {
      const c = liveCoords.get(p.id);
      if (c) return Math.hypot(c.x - throwX, c.y - sideY);
      return null;
    };

    if (isLongThrow) {
      // Specialist within range. If live coords are available, gate
      // by distance ≤ 25; otherwise fall back to "any wide / forward
      // player" since we can't see where they are.
      const ranged = candidates.filter((p) => {
        const d = distTo(p);
        return d == null || d <= 25;
      });
      const specialist = ranged
        .slice()
        .sort(
          (a, b) =>
            (b.crossing || 0) + (b.strength || 0) -
            ((a.crossing || 0) + (a.strength || 0)),
        )[0];
      if (specialist) return specialist;
    }

    // Nearest by live coords.
    if (liveCoords.size) {
      const sorted = candidates
        .map((p) => ({ p, d: distTo(p) }))
        .filter((e) => e.d != null)
        .sort((a, b) => a.d - b.d);
      if (sorted.length) return sorted[0].p;
    }

    // No live coords — role-based proxy. Throws from the top
    // touchline (sideY < 50, player attacking right means LEFT
    // side from player's perspective) favour left-side players;
    // bottom touchline favours right-side. For CPU the orientation
    // flips because CPU attacks left.
    const leftRoles = ["LB", "LWB", "LM", "LW"];
    const rightRoles = ["RB", "RWB", "RM", "RW"];
    const wantLeft =
      (team === "player" && sideY < 50) ||
      (team === "cpu" && sideY > 50);
    const wantRoles = wantLeft ? leftRoles : rightRoles;
    const wideMatch = candidates.find((p) => wantRoles.includes(p.position));
    if (wideMatch) return wideMatch;
    const anyWide = candidates.find((p) =>
      [...leftRoles, ...rightRoles].includes(p.position),
    );
    if (anyWide) return anyWide;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  _dramaticPlayerPayload(team, player, extra = {}) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    return {
      name: player?.name,
      minute: this.rules.getMatchMinute(this.timeRemaining),
      team,
      teamName: teamObj?.clubName || (team === "player" ? "Your team" : "CPU"),
      teamColor: teamObj?.jerseyColor || "#777777",
      player,
      ...extra,
    };
  }

  cardEvent(team, specificPlayer = null) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    if (teamObj.onField.length === 0) return;

    // Prefer the player who actually committed the foul; fall back
    // to a random on-field teammate when no specific player was
    // supplied (e.g. flavor cards in the build-up battle).
    const player =
      specificPlayer && teamObj.onField.find((p) => p.id === specificPlayer.id)
        ? specificPlayer
        : teamObj.getRandomPlayer(true);
    if (this.rules.isSentOff(player)) return;

    const requestedType = Math.random() < 0.15 ? "red" : "yellow";
    const result = this.rules.issueCard(player, requestedType);
    if (!result) return;

    if (!this.cardData) this.cardData = { player: [], cpu: [] };
    const minute = this.rules.getMatchMinute(this.timeRemaining);
    const teamLabel = team === "player" ? "Your team" : "CPU";

    // Helper — instant pitch-card-icon update for the booked
    // player (otherwise it would lag the next 5-tick refresh).
    const flashCardIcon = (kind) => {
      if (!this.pitchRenderer) return;
      const list = teamObj.onField || [];
      const idx = list.findIndex((x) => x.id === player.id);
      if (idx < 0) return;
      const slotId = team === "player" ? idx : 100 + idx;
      this.pitchRenderer.updateCardIcon(slotId, kind);
    };

    if (result.cardType === "yellow") {
      const count = this.rules.yellowCount(player);
      this.cardData[team].push({
        player: player.name,
        type: "yellow",
        time: minute,
      });
      this._addStat(player, "yellowCards");
      this._applyPersonality(player, "yellowCard");
      this.audio?.yellowCard();
      flashCardIcon("yellow");
      this.addEvent(
        `🟡 YELLOW CARD (${minute}') — <b class="ev-name">${player.name}</b> is booked!` +
          (count === 1 ? " One more and they walk." : ""),
        "card",
        team,
      );
      if (team === "player") this._refreshFormationView();
    } else if (result.cardType === "second_yellow") {
      this.cardData[team].push({
        player: player.name,
        type: "yellow",
        time: minute,
      });
      this.cardData[team].push({
        player: player.name,
        type: "red",
        time: minute,
      });
      this._addStat(player, "yellowCards");
      this._addStat(player, "redCards");
      this._applyPersonality(player, "sentOff");
      this.audio?.redCard();
      flashCardIcon("red");
      player.suspension = { matchesRemaining: 1, reason: "second yellow" };
      this.dramatic?.play(
        "redCard",
        this._dramaticPlayerPayload(team, player, { kind: "second" }),
      );
      this.addEvent(
        `🟡🔴 SECOND YELLOW (${minute}') — <b class="ev-name">${player.name}</b> is sent off!`,
        "card",
        team,
        "critical",
      );
      this._recordSentOffSlot(teamObj, player, "second_yellow");
      this._sendOffCleanup(team, teamObj, player);
      if (player.position === "GK") {
        this.rules.handleGKSendOff(teamObj, team, this.addEvent.bind(this));
      } else {
        this.addEvent(
          `🚨 ${teamLabel} reduced to ${teamObj.onField.length} players!`,
          "card",
          team,
        );
      }
      if (team === "player") this._refreshFormationView();
    } else {
      // Direct red card
      this.cardData[team].push({
        player: player.name,
        type: "red",
        time: minute,
      });
      this._addStat(player, "redCards");
      this._applyPersonality(player, "sentOff");
      this.audio?.redCard();
      flashCardIcon("red");
      player.suspension = { matchesRemaining: 2, reason: "red card" };
      this.dramatic?.play(
        "redCard",
        this._dramaticPlayerPayload(team, player, { kind: "red" }),
      );
      this.addEvent(
        `🔴 RED CARD (${minute}') — <b class="ev-name">${player.name}</b> is sent off!`,
        "card",
        team,
        "critical",
      );
      this._recordSentOffSlot(teamObj, player, "red");
      this._sendOffCleanup(team, teamObj, player);
      if (player.position === "GK") {
        this.rules.handleGKSendOff(teamObj, team, this.addEvent.bind(this));
      } else {
        this.addEvent(
          `🚨 ${teamLabel} reduced to ${teamObj.onField.length} players!`,
          "card",
          team,
        );
      }
      if (team === "player") this._refreshFormationView();
    }
  }

  // Shared post-red-card cleanup. Removes the player from
  // onField, banks their minutes so live counters stop, and
  // destroys their on-pitch visual so the pitch SVG reflects
  // that they've walked. Visual destruction also drops them out
  // of MatchFlow's _outfield iteration (which keys on
  // pitchRenderer.playerVisuals) so drift / winger / GK ticks
  // no longer move them.
  _sendOffCleanup(team, teamObj, player) {
    if (!teamObj || !player) return;
    // Slot index BEFORE we splice from onField — used to compute
    // the pitch visual ID (player team uses slot index 0-10,
    // CPU uses slot index + 100).
    const slot = teamObj.onField.findIndex((p) => p.id === player.id);
    this.rules.removeFromField(teamObj, player);
    // Bank minutes + clear subbedOnMinute → live-minutes helper
    // stops growing for this player.
    this._statSubOff?.(player);
    // Destroy the pitch visual.
    if (slot >= 0 && this.pitchRenderer?.destroyPlayer) {
      const pitchId = team === "player" ? slot : slot + 100;
      try {
        this.pitchRenderer.destroyPlayer(pitchId);
      } catch (e) {}
    }
    // Sent-off player leaves the XI permanently — clear their
    // formation-slot-bound adjustments (customPos + per-match
    // instructions) so a future Auto-XI doesn't resurrect stale
    // arrows / drags from their final slot.
    if (team === "player") {
      this._clearStarterAdjustments(player);
      this._savePlayerTeam();
    }
  }

  // Re-render the open Formation View (Match Management screen
  // OR Clubhouse Tactic view) so live match-event badges — cards,
  // injuries, send-offs — appear without waiting for the next sub.
  // Cheap no-op when no pitch element is on-screen.
  _refreshFormationView() {
    try {
      this.renderFormationPitch();
    } catch (e) {}
  }

  // Stash a sent-off player's last on-pitch slot so the Formation
  // View can render them as a blurry "ghost" slot in place. The
  // pool is cleared at match start (see `reset()` / `_setupSquad`).
  _recordSentOffSlot(teamObj, player, kind) {
    if (!teamObj || !player) return;
    const slot = teamObj.onField.findIndex((p) => p.id === player.id);
    if (slot < 0) return;
    teamObj.sentOffPool = teamObj.sentOffPool || [];
    teamObj.sentOffPool.push({
      player,
      lastSlot: slot,
      customPos: player.customPos ? { ...player.customPos } : null,
      kind: kind || "red",
    });
  }

  injuryEvent() {
    const team = Math.random() > 0.5 ? "player" : "cpu";
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    if (teamObj.onField.length === 0) return;
    const injuredPlayer = teamObj.getRandomPlayer(true);
    const minute = this.rules.getMatchMinute(this.timeRemaining);

    const severity = Math.random();
    const today =
      typeof GameStorage !== "undefined"
        ? GameStorage.loadCurrentDate?.()
        : null;

    // Map severity roll → tier. Most injuries are minor/moderate;
    // critical injuries are rare (1% of injury events).
    const tier =
      severity < 0.55
        ? "minor"
        : severity < 0.85
          ? "moderate"
          : severity < 0.99
            ? "severe"
            : "critical";
    const roll = Team.rollInjury(tier);

    if (tier === "minor") {
      // Player stays on — quick treatment, ~3 in-match minutes
      // — and carries the injury for a couple of days. They
      // can still be selected for the next match but the icon
      // shows on the bench / pitch slot as a warning.
      injuredPlayer.injuryUntil = minute + 3;
      injuredPlayer.injury = {
        daysRemaining: roll.days,
        startDate: today,
        description: roll.name,
        severity: roll.kind,
      };
      this.addEvent(
        `⚠️ <b class="ev-name">${injuredPlayer.name}</b> picks up a ${roll.name.toLowerCase()} — receives treatment but plays on`,
        "injury",
        team,
      );
      if (team === "player") this._refreshFormationView();
      return;
    }

    // Respect the user's auto-sub policy for the player team. When
    // 'off', a stretcher-worthy injury still gets the description
    // but the player keeps playing (the manager will sub them
    // manually if they want to).
    const playerAutoSubOff =
      team === "player" && (this.tactics?.autoSubs?.onInjury || "on") === "off";
    if (playerAutoSubOff) {
      // Persistent injury still flagged — they shouldn't be in
      // the next match either way — but stay on the pitch now.
      injuredPlayer.injury = {
        daysRemaining: roll.days,
        startDate: today,
        description: roll.name,
        severity: roll.kind,
      };
      this.addEvent(
        `⚠️ <b class="ev-name">${injuredPlayer.name}</b> (${roll.name}) plays on — auto-sub disabled.`,
        "injury",
        team,
      );
      return;
    }
    injuredPlayer.injury = {
      daysRemaining: roll.days,
      startDate: today,
      description: roll.name,
      severity: roll.kind,
    };
    if (team === "player") this._refreshFormationView();

    const canSub = teamObj.bench.length > 0 && this.rules.canSubstitute(team);
    if (canSub) {
      // Prefer same-type replacement (GK for GK, outfield for outfield)
      const isGK = injuredPlayer.position === "GK";
      const replacement = isGK
        ? teamObj.bench.find((p) => p.position === "GK") || teamObj.bench[0]
        : teamObj.bench.find((p) => p.position !== "GK") || teamObj.bench[0];

      const outIndex = teamObj.onField.findIndex(
        (p) => p.id === injuredPlayer.id,
      );
      teamObj.onField[outIndex] = { ...replacement, isOnField: true };
      teamObj.bench = teamObj.bench.filter((p) => p.id !== replacement.id);
      // Injured player goes to bench reverted to natural position label
      injuredPlayer.position =
        injuredPlayer.naturalPosition || injuredPlayer.position;
      teamObj.bench.push(injuredPlayer);
      // Replacement assumes the slot's expected position (efficiency penalty if mismatched)
      teamObj.assignSlotPositions(
        team === "player" ? this.playerFormation : this.cpuFormation,
      );
      // Track minutes played
      this._statSubOff(injuredPlayer);
      this._statSubOn(replacement);
      this.rules.recordSub(team);
      this.substitutions.push({
        team,
        playerOut: injuredPlayer.name,
        playerIn: replacement.name,
        time: `${minute}'`,
      });
      this.dramatic?.play(
        "injury",
        this._dramaticPlayerPayload(team, injuredPlayer),
      );
      this._renderSubsStrip?.(); // instant chip update
      this.addEvent(
        `🚑 <b class="ev-name">${injuredPlayer.name}</b> (${roll.name}) stretchered off (${minute}')! <b class="ev-name">${replacement.name}</b> comes on`,
        "injury",
        team,
        "critical",
      );
    } else if (teamObj.bench.length === 0) {
      this.addEvent(
        `🚑 <b class="ev-name">${injuredPlayer.name}</b> is seriously injured — no substitutes left! Playing on reduced.`,
        "injury",
        team,
      );
      this.rules.removeFromField(teamObj, injuredPlayer);
    } else {
      // Bench exists but sub quota exhausted — player must play through
      this.addEvent(
        `🚑 <b class="ev-name">${injuredPlayer.name}</b> is injured but all ${this.rules.MAX_SUBS} substitutions are used. Playing on.`,
        "injury",
        team,
      );
    }
  }

  // ─── CM 01/02-style additional events ─────────────────────────────────────

  async penaltyEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const defTeamObj = team === "player" ? this.cpuTeam : this.playerTeam;
    if (teamObj.onField.length === 0) return;

    const minute = this.rules.getMatchMinute(this.timeRemaining);
    const fouler = defTeamObj.getRandomPlayer(true);
    // Penalty taker: prefer composed forward
    const candidates = teamObj.onField.filter((p) =>
      ["ST", "CF", "CAM", "LW", "RW"].includes(p.position),
    );
    const taker =
      (candidates.length ? candidates : teamObj.onField)
        .slice()
        .sort((a, b) => (b.composure || 60) - (a.composure || 60))[0] ||
      teamObj.getRandomPlayer(true);
    const gk = defTeamObj.onField.find((p) => p.position === "GK");

    this.audio?.whistle(true);
    this.audio?.crowdCheer();
    // Trigger the live pitch setup: ball on the spot, taker ready,
    // keeper on the line, players waiting outside the area.
    // AWAIT the setup animation — its Promise resolves when the
    // engine has finished moving everyone into place. No more
    // setTimeout-based "wait and hope" guess.
    this.dramatic?.play("penalty", {
      name: fouler.name,
      minute,
      kickerColor: teamObj.jerseyColor,
      defColor: defTeamObj.jerseyColor,
      gkColor: this._gkJerseyColor(defTeamObj.jerseyColor),
      attackTeam: teamObj.onField || [],
      defendTeam: defTeamObj.onField || [],
      taker,
    });
    this.addEvent(
      `⚖️ PENALTY (${minute}')! <b class="ev-name">${fouler.name}</b> brings down the attacker in the box!`,
      "card",
      team,
    );
    { const _p = this._emitMatchEvent("penalty", { team, taker });
      if (!this._nonLive) await _p; }

    // Tension beat — taker stands over the ball before striking.
    // Skipped under NonLive (no animation, no need to wait for visual).
    if (!this._nonLive) {
      const _speedMult =
        ({ slow: 3, normal: 2.8, fast: 1 })[this.matchSpeed] || 1;
      await new Promise((r) => setTimeout(r, 1000 * _speedMult));
    }

    const finish =
      ((taker.finishing || 70) * 0.5 + (taker.composure || 70) * 0.5) / 100;
    const save = gk
      ? ((gk.reflexes || 70) * 0.5 + (gk.anticipation || 70) * 0.5) / 100
      : 0.55;
    const goalP = Math.max(0.45, Math.min(0.88, 0.72 + (finish - save) * 0.4));
    const r = Math.random();

    if (team === "player") this.stats.playerShots++;
    else this.stats.cpuShots++;
    this._addStat(taker, "shots");

    {
    if (r < goalP) {
      if (team === "player") {
        this.playerScore++;
        this.momentum = Math.min(100, this.momentum + 18);
      } else {
        this.cpuScore++;
        this.momentum = Math.max(0, this.momentum - 14);
      }
      this.goals.push({
        team,
        scorer: taker.name,
        assister: null,
        time: `${minute}'`,
        kind: "pen",
      });
      // Credit the scorer's per-match + career goal counters so
      // the team score and the per-player Performance grid /
      // career stats stay in sync (the old code only bumped
      // playerScore, leaving stats.goalsScored at 0).
      this._addStat(taker, "shotsOnTarget");
      this._addStat(taker, "goalsScored");
      if (typeof taker.goals === "number") taker.goals++;
      this._applyPersonality(taker, "goalScored");
      this.audio?.goalRoar();
      this.addEvent(
        `⚽ GOAL — <b class="ev-name">${taker.name}</b> coolly slots home the penalty!`,
        "goal",
        team,
      );
      { const _p = this._emitMatchEvent("goal", { team });
        if (!this._nonLive) await _p; }
      this.showCelebration(taker, team);
    } else if (r < goalP + (1 - goalP) * 0.55 && gk) {
      this._addStat(gk, "saves");
      this.addEvent(
        `🧤 SAVED! <b class="ev-name">${gk.name}</b> dives to push the penalty away!`,
        "save",
        team === "player" ? "cpu" : "player",
      );
      { const _p = this._emitMatchEvent("save", {
          team: team === "player" ? "cpu" : "player",
        });
        if (!this._nonLive) await _p; }
    } else {
      this.addEvent(
        `❌ <b class="ev-name">${taker.name}</b> blazes the penalty over the bar!`,
        "chance",
        team,
      );
      { const _p = this._emitMatchEvent("miss", { team });
        if (!this._nonLive) await _p; }
    }
    }
  }

  async freeKickEvent(team, foulX, foulY) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const defTeamObj = team === "player" ? this.cpuTeam : this.playerTeam;
    if (teamObj.onField.length === 0) return;
    if (team === "player") this.stats.playerFreeKicks++;
    else this.stats.cpuFreeKicks++;

    // Foul spot — default to a dangerous attacking-third location
    // when the caller doesn't pass one (the random "rare special"
    // path on line ~17482). Real foul-restarts pass real coords.
    const bx = foulX != null ? foulX
      : (team === "player" ? 70 + Math.random() * 18 : 12 + Math.random() * 18);
    const by = foulY != null ? foulY : 28 + Math.random() * 44;

    // Section from the attacker's perspective. Player attacks RIGHT
    // (high x = attacking third); CPU attacks LEFT.
    const section = (() => {
      if (team === "player") {
        if (bx > 67) return "attacking_third";
        if (bx > 33) return "middle_third";
        return "own_third";
      }
      if (bx < 33) return "attacking_third";
      if (bx < 67) return "middle_third";
      return "own_third";
    })();

    // Section-aware taker — specialist near goal, best-passing
    // midfielder in midfield, nearest player deep in own half.
    const taker = this._pickFreekickTaker(teamObj, team, bx, by, section);
    if (!taker) return;
    const gk = defTeamObj.onField.find((p) => p.position === "GK");

    // Pipe the slot id through so the dot animated as the taker is
    // the same player named in commentary (same pattern as throw-in).
    const takerSlot = teamObj.onField.findIndex((p) => p.id === taker.id);
    const takerSlotId =
      takerSlot >= 0 ? (team === "player" ? takerSlot : 100 + takerSlot) : null;

    // Section-tinted intro line.
    if (section === "attacking_third") {
      this.addEvent(
        `📐 Dangerous free kick — <b class="ev-name">${taker.name}</b> stands over it...`,
        "pass", team, "medium",
      );
      this.dramatic?.play("freekick", {
        takerColor: teamObj.jerseyColor,
        wallColor: defTeamObj.jerseyColor,
        gkColor: this._gkJerseyColor(defTeamObj.jerseyColor),
        attackTeam: teamObj.onField || [],
        defendTeam: defTeamObj.onField || [],
        taker,
      });
    } else if (section === "middle_third") {
      this.addEvent(
        `🦶 Free kick in midfield — <b class="ev-name">${taker.name}</b> looks for an option.`,
        "pass", team, "low",
      );
    } else {
      this.addEvent(
        `⚪ Deep free kick — <b class="ev-name">${taker.name}</b> restarts from his own half.`,
        "pass", team, "low",
      );
    }

    // Visual setup (taker walks to the ball, walls / runners as
    // appropriate per section) — engine awaits the walk + a prep
    // beat scaled by distance, so the kick lands AFTER the walk.
    { const _p = this._emitMatchEvent("freekick", {
        team, x: bx, y: by, takerId: takerSlotId, section,
      });
      if (!this._nonLive) await _p; }

    this._addStat(taker, "freeKicksTaken");

    if (section === "attacking_third") {
      await this._freekickAttThird(team, taker, gk);
    } else if (section === "middle_third") {
      await this._freekickMidThird(team, taker, teamObj, defTeamObj, gk);
    } else {
      await this._freekickOwnThird(team, taker, teamObj);
    }
  }

  // Section-aware taker pick.
  //   attacking_third — direct-FK specialist (highest finishing + crossing).
  //   middle_third    — best-passing midfielder (passing + vision).
  //   own_third       — nearest outfield teammate to the foul spot.
  _pickFreekickTaker(teamObj, team, x, y, section) {
    const candidates = (teamObj.onField || []).filter((p) => p.position !== "GK");
    if (!candidates.length) return null;

    if (section === "attacking_third") {
      return candidates.slice().sort((a, b) =>
        (b.finishing || 0) + (b.crossing || 0)
        - ((a.finishing || 0) + (a.crossing || 0)))[0];
    }

    if (section === "middle_third") {
      const mids = candidates.filter((p) =>
        ["CM", "CAM", "CDM", "LM", "RM"].includes(p.position));
      const pool = mids.length ? mids : candidates;
      return pool.slice().sort((a, b) =>
        (b.passing || 0) + (b.vision || 0)
        - ((a.passing || 0) + (a.vision || 0)))[0];
    }

    // own_third — nearest teammate to the foul spot, via live pitch
    // coords if the engine is mounted, otherwise a defender as proxy.
    const flow = this.matchFlow;
    if (flow && flow._vis) {
      const slotIdOf = (idx) => team === "player" ? idx : 100 + idx;
      let best = null, bestD = Infinity;
      candidates.forEach((p) => {
        const slot = teamObj.onField.findIndex((q) => q.id === p.id);
        if (slot < 0) return;
        const v = flow._vis(slotIdOf(slot));
        if (!v) return;
        const d = Math.hypot(v.pitchX - x, v.pitchY - y);
        if (d < bestD) { bestD = d; best = p; }
      });
      if (best) return best;
    }
    const defenders = candidates.filter((p) =>
      ["CB", "LB", "RB", "LWB", "RWB", "SW"].includes(p.position));
    return defenders[0] || candidates[0];
  }

  // ── Section resolvers ────────────────────────────────────────────
  // Attacking third — existing "dangerous" outcomes: direct goal /
  // wall block / corner-tip save / over the bar.
  async _freekickAttThird(team, taker, gk) {
    if (team === "player") this.stats.playerShots++;
    else this.stats.cpuShots++;
    this._addStat(taker, "shots");

    const skill = ((taker.finishing || 60) + (taker.crossing || 60)) / 200;
    const r = Math.random();

    if (r < skill * 0.18) {
      const minute = this.rules.getMatchMinute(this.timeRemaining);
      if (team === "player") {
        this.playerScore++;
        this.momentum = Math.min(100, this.momentum + 16);
      } else {
        this.cpuScore++;
        this.momentum = Math.max(0, this.momentum - 12);
      }
      this.goals.push({
        team, scorer: taker.name, assister: null,
        time: `${minute}'`, kind: "fk",
      });
      this._addStat(taker, "shotsOnTarget");
      this._addStat(taker, "goalsScored");
      if (typeof taker.goals === "number") taker.goals++;
      this._applyPersonality(taker, "goalScored");
      this.audio?.goalRoar();
      this.addEvent(
        `⚽ GOAL — <b class="ev-name">${taker.name}</b> curls a stunning free kick into the top corner!`,
        "goal", team,
      );
      { const _p = this._emitMatchEvent("goal", { team });
        if (!this._nonLive) await _p; }
      this.showCelebration(taker, team);
    } else if (r < 0.32) {
      this.addEvent(
        `🧱 The wall blocks <b class="ev-name">${taker.name}</b>'s effort!`,
        "save", team,
      );
    } else if (r < 0.55) {
      if (gk) this._addStat(gk, "saves");
      this.addEvent(
        `🧤 <b class="ev-name">${gk?.name || "The keeper"}</b> tips it over for a corner!`,
        "save", team === "player" ? "cpu" : "player",
      );
      { const _p = this.cornerEvent(team);
        if (!this._nonLive && _p && typeof _p.then === "function") await _p; }
    } else {
      this.addEvent(
        `❌ <b class="ev-name">${taker.name}</b> launches the free kick high over the bar`,
        "chance", team,
      );
    }
  }

  // Midfield — pass / through-ball / long shot, weighted by the
  // taker's passing + vision (no goalmouth wall, no shot drama unless
  // they really go for it).
  async _freekickMidThird(team, taker, teamObj, defTeamObj, gk) {
    const skill = ((taker.passing || 60) + (taker.vision || 60)) / 200;
    const r = Math.random();
    const oppTeam = team === "player" ? "cpu" : "player";

    if (r < 0.55) {
      // Short pass to a nearby midfielder.
      const pool = teamObj.onField.filter((p) =>
        p !== taker && ["CM", "CAM", "CDM", "LM", "RM", "LB", "RB"].includes(p.position));
      const mate = (pool[Math.floor(Math.random() * pool.length)])
        || teamObj.onField.find((p) => p !== taker);
      this._addStat(taker, "passes");
      if (team === "player") this.stats.playerPasses++;
      else this.stats.cpuPasses++;
      if (Math.random() < 0.85 + skill * 0.1) {
        this._addStat(taker, "passesCompleted");
        if (team === "player") this.stats.playerPassesCompleted++;
        else this.stats.cpuPassesCompleted++;
        this.addEvent(
          `➡️ <b class="ev-name">${taker.name}</b> rolls it short to <b class="ev-name">${mate?.name || "a teammate"}</b>.`,
          "pass", team,
        );
      } else {
        this.addEvent(
          `🚫 <b class="ev-name">${taker.name}</b>'s short pass is cut out!`,
          "tackle", oppTeam,
        );
      }
    } else if (r < 0.85) {
      // Through-ball / long pass forward to a forward or attacking mid.
      const fwd = teamObj.onField.filter((p) =>
        ["ST", "CF", "LW", "RW", "CAM"].includes(p.position));
      const target = fwd[Math.floor(Math.random() * fwd.length)]
        || teamObj.getRandomPlayer(true);
      this._addStat(taker, "passes");
      if (team === "player") this.stats.playerPasses++;
      else this.stats.cpuPasses++;
      if (Math.random() < 0.45 + skill * 0.3) {
        this._addStat(taker, "passesCompleted");
        if (team === "player") this.stats.playerPassesCompleted++;
        else this.stats.cpuPassesCompleted++;
        this._addStat(taker, "keyPasses");
        this.addEvent(
          `🎯 <b class="ev-name">${taker.name}</b> slides a through-ball for <b class="ev-name">${target?.name || "a runner"}</b>!`,
          "pass", team, "medium",
        );
      } else {
        this.addEvent(
          `🚫 <b class="ev-name">${taker.name}</b>'s through-ball is read by the defence.`,
          "tackle", oppTeam,
        );
      }
    } else {
      // Long shot from distance — rare from this far out.
      if (team === "player") this.stats.playerShots++;
      else this.stats.cpuShots++;
      this._addStat(taker, "shots");
      const shotR = Math.random();
      if (shotR < skill * 0.06) {
        const minute = this.rules.getMatchMinute(this.timeRemaining);
        if (team === "player") {
          this.playerScore++;
          this.momentum = Math.min(100, this.momentum + 16);
        } else {
          this.cpuScore++;
          this.momentum = Math.max(0, this.momentum - 12);
        }
        this.goals.push({
          team, scorer: taker.name, assister: null,
          time: `${minute}'`, kind: "long",
        });
        this._addStat(taker, "shotsOnTarget");
        this._addStat(taker, "goalsScored");
        if (typeof taker.goals === "number") taker.goals++;
        this._applyPersonality(taker, "goalScored");
        this.audio?.goalRoar();
        this.addEvent(
          `⚽ INCREDIBLE — <b class="ev-name">${taker.name}</b>'s free kick from distance flies in!`,
          "goal", team,
        );
        { const _p = this._emitMatchEvent("goal", { team });
          if (!this._nonLive) await _p; }
        this.showCelebration(taker, team);
      } else if (shotR < 0.45) {
        if (gk) this._addStat(gk, "saves");
        this.addEvent(
          `🧤 <b class="ev-name">${gk?.name || "The keeper"}</b> gathers the long-range free kick.`,
          "save", oppTeam,
        );
      } else {
        this.addEvent(
          `❌ <b class="ev-name">${taker.name}</b>'s long-range free kick sails wide.`,
          "chance", team,
        );
      }
    }
  }

  // Own third — quiet restart. Mostly a short pass to a nearby
  // teammate; occasionally hoofed long forward to a forward.
  async _freekickOwnThird(team, taker, teamObj) {
    const skill = ((taker.passing || 60) + (taker.composure || 60)) / 200;
    const oppTeam = team === "player" ? "cpu" : "player";

    if (team === "player") this.stats.playerPasses++;
    else this.stats.cpuPasses++;
    this._addStat(taker, "passes");

    if (Math.random() < 0.7) {
      const pool = teamObj.onField.filter((p) =>
        p !== taker && ["CB", "LB", "RB", "LWB", "RWB", "CDM", "CM"].includes(p.position));
      const mate = (pool[Math.floor(Math.random() * pool.length)])
        || teamObj.onField.find((p) => p !== taker);
      this._addStat(taker, "passesCompleted");
      if (team === "player") this.stats.playerPassesCompleted++;
      else this.stats.cpuPassesCompleted++;
      this.addEvent(
        `⚪ <b class="ev-name">${taker.name}</b> plays it short to <b class="ev-name">${mate?.name || "a teammate"}</b>.`,
        "pass", team,
      );
    } else {
      const fwd = teamObj.onField.filter((p) =>
        ["ST", "CF", "LW", "RW", "CAM"].includes(p.position));
      const target = fwd[Math.floor(Math.random() * fwd.length)]
        || teamObj.getRandomPlayer(true);
      if (Math.random() < 0.4 + skill * 0.3) {
        this._addStat(taker, "passesCompleted");
        if (team === "player") this.stats.playerPassesCompleted++;
        else this.stats.cpuPassesCompleted++;
        this.addEvent(
          `⚡ <b class="ev-name">${taker.name}</b> launches it long — <b class="ev-name">${target?.name || "a runner"}</b> brings it down!`,
          "pass", team, "medium",
        );
      } else {
        this.addEvent(
          `💨 <b class="ev-name">${taker.name}</b>'s long ball is cleared out for a goal kick.`,
          "pass", oppTeam,
        );
      }
    }
  }

  // Weighted pick: choose by instruction weight. `often`→3, `mixed`→1, `rarely`→filtered out upstream.
  _pickByInstruction(pool, instKey) {
    if (!pool.length) return null;
    const weights = pool.map(
      (p) =>
        ({ often: 3, mixed: 1, rarely: 0.15, yes: 3, no: 1 })[
          p.instructions?.[instKey]
        ] ?? 1,
    );
    const total = weights.reduce((s, w) => s + w, 0);
    if (total <= 0) return pool[Math.floor(Math.random() * pool.length)];
    let r = Math.random() * total;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  longShotEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const defTeamObj = team === "player" ? this.cpuTeam : this.playerTeam;
    // Midfielders take long shots more often. Player instruction (longShots: often/mixed/rarely)
    // weights selection; 'rarely' players opt out unless no one else is eligible.
    const mids = teamObj.onField.filter((p) =>
      ["CM", "CAM", "CDM", "LM", "RM"].includes(p.position),
    );
    const eligible = mids.filter((p) => p.instructions?.longShots !== "rarely");
    const pool = eligible.length ? eligible : mids;
    const shooter = pool.length
      ? this._pickByInstruction(pool, "longShots")
      : teamObj.getRandomPlayer(true);
    const gk = defTeamObj.onField.find((p) => p.position === "GK");

    if (team === "player") this.stats.playerShots++;
    else this.stats.cpuShots++;
    this._addStat(shooter, "shots");

    const skill = ((shooter.finishing || 55) + (shooter.composure || 60)) / 200;
    const r = Math.random();
    if (r < skill * 0.22) {
      const minute = this.rules.getMatchMinute(this.timeRemaining);
      if (team === "player") {
        this.playerScore++;
        this.momentum = Math.min(100, this.momentum + 14);
      } else {
        this.cpuScore++;
        this.momentum = Math.max(0, this.momentum - 10);
      }
      this.goals.push({
        team,
        scorer: shooter.name,
        assister: null,
        time: `${minute}'`,
        kind: "long",
      });
      // Sync scorer's per-match goal counter with the team score.
      this._addStat(shooter, "shotsOnTarget");
      this._addStat(shooter, "goalsScored");
      if (typeof shooter.goals === "number") shooter.goals++;
      this._applyPersonality(shooter, "goalScored");
      this.audio?.goalRoar();
      this.addEvent(
        `⚽ SCREAMER! <b class="ev-name">${shooter.name}</b> lets fly from 25 yards — top bins!`,
        "goal",
        team,
      );
      this._emitMatchEvent("goal", { team });
      this.showCelebration(shooter, team);
      // Long-shot goal — same animation budget as goalEvent.
      this._nextTickDelay = 1500;
    } else if (r < 0.55) {
      this.addEvent(
        `🧤 <b class="ev-name">${shooter.name}</b>'s long-range effort is gathered by <b class="ev-name">${gk?.name || "the keeper"}</b>`,
        "save",
        team === "player" ? "cpu" : "player",
      );
      this._nextTickDelay = 800;
    } else if (r < 0.75) {
      this.addEvent(
        `❌ <b class="ev-name">${shooter.name}</b> drags the long shot wide`,
        "chance",
        team,
      );
      this._nextTickDelay = 700;
    } else {
      this.addEvent(
        `💨 <b class="ev-name">${shooter.name}</b> tries his luck from distance — sails over the crossbar`,
        "chance",
        team,
      );
      this._nextTickDelay = 700;
    }
  }

  async headerEvent(team, attacking = true) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    if (teamObj.onField.length === 0) return;
    if (attacking) {
      // Phase B sync — await the cross+jump animation, then await
      // the outcome. No more setTimeout-based outcome firing.
      // Pick a crosser — wide players with the highest crossing
      // — and credit them with crosses/crossesCompleted whether
      // or not the header finds the target. The header that
      // follows is a separate shot stat.
      const wide = teamObj.onField.filter((p) =>
        ["LB", "RB", "LWB", "RWB", "LM", "RM", "LW", "RW"].includes(p.position),
      );
      const crosser = wide.length
        ? wide
            .slice()
            .sort((a, b) => (b.crossing || 50) - (a.crossing || 50))[0]
        : teamObj.getRandomPlayer(true);
      if (crosser) this._addStat(crosser, "crosses");

      const tall = teamObj.onField.filter((p) =>
        ["ST", "CF", "CB", "CAM"].includes(p.position),
      );
      const headerer = tall.length
        ? tall[Math.floor(Math.random() * tall.length)]
        : teamObj.getRandomPlayer(true);
      this._addStat(headerer, "shots");
      this._addStat(headerer, "aerialDuelsWon"); // contested the cross
      // A shot or goal from the cross = the cross found a man.
      if (crosser) this._addStat(crosser, "crossesCompleted");
      // Crosser is the de-facto last passer for key-pass purposes.
      this._lastPasser = {
        player: crosser || headerer,
        team,
        minute: this.rules.getMatchMinute(this.timeRemaining),
      };

      // Fire the cross + jump animation, then resolve the outcome.
      const crosserSlot = teamObj.onField.findIndex((p) => p.id === crosser?.id);
      const headererSlot = teamObj.onField.findIndex((p) => p.id === headerer?.id);
      const slotIdOf = (idx) => idx >= 0 ? (team === "player" ? idx : 100 + idx) : null;
      { const _p = this._emitMatchEvent("header", {
          crosser: slotIdOf(crosserSlot),
          headerer: slotIdOf(headererSlot),
          attacking: true,
        });
        if (!this._nonLive) await _p; }

      const r = Math.random();
      const head = (headerer.heading || 60) / 100;
      if (r < head * 0.25) {
        // Headed goal — goalEvent owns the team shot counter.
        { const _p = this.goalEvent(team);
          if (!this._nonLive && _p && typeof _p.then === "function") await _p; }
      } else if (r < 0.55) {
        // Saved by the keeper — counts as a shot on target.
        if (team === "player") {
          this.stats.playerShots++;
          this.stats.playerShotsOnTarget++;
        } else {
          this.stats.cpuShots++;
          this.stats.cpuShotsOnTarget++;
        }
        this._creditKeyPass(team);
        // Credit the saving keeper.
        const defGk = (
          team === "player" ? this.cpuTeam : this.playerTeam
        )?.onField?.find((p) => p.position === "GK");
        if (defGk) this._addStat(defGk, "saves");
        this.addEvent(
          `🧤 <b class="ev-name">${headerer.name}</b>'s header is well saved!`,
          "save",
          team === "player" ? "cpu" : "player",
        );
        { const _p = this._emitMatchEvent("save", { team: team === "player" ? "cpu" : "player" });
          if (!this._nonLive) await _p; }
      } else {
        // Over the bar — shot, but off target.
        if (team === "player") this.stats.playerShots++;
        else this.stats.cpuShots++;
        this._creditKeyPass(team);
        this.addEvent(
          `💢 <b class="ev-name">${headerer.name}</b> rises but heads it over!`,
          "chance",
          team,
        );
        { const _p = this._emitMatchEvent("miss", { team });
          if (!this._nonLive) await _p; }
      }
    } else {
      const cbs = teamObj.onField.filter((p) =>
        ["CB", "CDM"].includes(p.position),
      );
      const clearer = cbs.length
        ? cbs[Math.floor(Math.random() * cbs.length)]
        : teamObj.getRandomPlayer(true);
      // Defensive header — both an aerial duel won and a clearance.
      this._addStat(clearer, "duelsWon");
      this._addStat(clearer, "aerialDuelsWon");
      this._addStat(clearer, "clearances");
      this._lastPasser = null; // possession changes
      this.addEvent(
        `🛡️ <b class="ev-name">${clearer.name}</b> wins the aerial duel and clears!`,
        "tackle",
        team,
      );
    }
  }

  throughBallEvent(team) {
    // Through ball emits a `pass` MatchFlow event — same animation
    // budget as a regular pass.
    this._nextTickDelay = 350;
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    // Players told to play through balls 'often' are heavily preferred as the passer.
    const playmakers = teamObj.onField.filter((p) =>
      ["CAM", "CM", "LW", "RW"].includes(p.position),
    );
    const eligible = playmakers.filter(
      (p) => p.instructions?.throughBalls !== "rarely",
    );
    const passerPool = eligible.length ? eligible : playmakers;
    const passer = passerPool.length
      ? this._pickByInstruction(passerPool, "throughBalls")
      : teamObj.getRandomPlayer(true);
    const runners = teamObj.onField.filter(
      (p) =>
        ["ST", "CF", "LW", "RW"].includes(p.position) && p.id !== passer.id,
    );
    const receiver = runners.length
      ? runners[Math.floor(Math.random() * runners.length)]
      : teamObj.getRandomPlayer(true);
    this.addEvent(
      `✨ <b class="ev-name">${passer.name}</b> slides a perfect through ball to <b class="ev-name">${receiver.name}</b>!`,
      "pass",
      team,
    );
    this._emitMatchEvent("pass", { team });
  }

  // Carry forward — the carrier runs the ball into space. Selected
  // from `_doBuildup` / `_doProgression` so on-ball carrying is
  // visibly happening between passes. Picks the most likely carrier
  // (wingers / attacking mids / forwards weighted by `runWithBall`)
  // and fires the dedicated `carry` MatchFlow event.
  carryEvent(team) {
    // Carry animation (~700 ms base).
    this._nextTickDelay = 400;
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const carriers = teamObj.onField.filter((p) =>
      ["LW", "RW", "CAM", "ST", "CF", "LM", "RM", "CM", "LWB", "RWB"].includes(
        p.position,
      ),
    );
    const carrier = carriers.length
      ? this._pickByInstruction(carriers, "runWithBall")
      : teamObj.getRandomPlayer(true);
    if (!carrier) return;
    this._addStat(carrier, "carries");
    this.addEvent(
      `🏃 <b class="ev-name">${carrier.name}</b> drives forward with it`,
      "pass",
      team,
    );
    const slot = teamObj.onField.findIndex((p) => p.id === carrier.id);
    const slotId = slot >= 0 ? (team === "player" ? slot : 100 + slot) : null;
    this._emitMatchEvent("carry", { carrier: slotId, team });
  }

  dribbleEvent(team) {
    // Dribble animation (control touch + swerve ≈ 1 s base).
    this._nextTickDelay = 550;
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    // Wingers/forwards run with the ball; instruction (runWithBall) biases who attempts it.
    const wingers = teamObj.onField.filter((p) =>
      ["LW", "RW", "CAM", "ST", "CF", "LM", "RM"].includes(p.position),
    );
    const eligible = wingers.filter(
      (p) => p.instructions?.runWithBall !== "rarely",
    );
    const pool = eligible.length ? eligible : wingers;
    const dribbler = pool.length
      ? this._pickByInstruction(pool, "runWithBall")
      : teamObj.getRandomPlayer(true);
    this._addStat(dribbler, "dribblesAttempted");
    // Pitch slot ID for MatchFlow's animation (0..10 for player, 100..110 for CPU).
    const slot = teamObj.onField.findIndex((p) => p.id === dribbler.id);
    const dribblerSlotId =
      slot >= 0 ? (team === "player" ? slot : 100 + slot) : null;
    const drib = (dribbler.dribbling || 60) / 100;
    if (Math.random() < drib * 0.7) {
      this._addStat(dribbler, "dribbles"); // legacy
      this._addStat(dribbler, "dribblesPast");
      this.addEvent(
        `🏃 <b class="ev-name">${dribbler.name}</b> dances past two defenders!`,
        "pass",
        team,
      );
      this._emitMatchEvent("dribble", {
        dribbler: dribblerSlotId,
        team,
        success: true,
      });
      return true; // kept possession — chain may continue
    }
    this.addEvent(
      `🛡️ <b class="ev-name">${dribbler.name}</b> tries to take on the defence but loses it`,
      "tackle",
      team === "player" ? "cpu" : "player",
    );
    this._emitMatchEvent("dribble", {
      dribbler: dribblerSlotId,
      team,
      success: false,
    });
    this._lastPasser = null; // dispossessed → possession changes
    return false;
  }

  async oneOnOneEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const defTeamObj = team === "player" ? this.cpuTeam : this.playerTeam;
    const fwds = teamObj.onField.filter((p) =>
      ["ST", "CF", "LW", "RW", "CAM"].includes(p.position),
    );
    const striker = fwds.length
      ? fwds[Math.floor(Math.random() * fwds.length)]
      : teamObj.getRandomPlayer(true);
    const gk = defTeamObj.onField.find((p) => p.position === "GK");

    this.audio?.crowdCheer();
    this.addEvent(
      `🎯 <b class="ev-name">${striker.name}</b> is clean through, one-on-one with the keeper!`,
      "chance",
      team,
    );
    if (team === "player") this.stats.playerShots++;
    else this.stats.cpuShots++;
    this._addStat(striker, "shots");

    // MatchFlow choreography — GK rushes out, striker beats him.
    // AWAIT the setup; outcome fires immediately after with its own
    // await. No more setTimeout-based outcome firing.
    const slot = teamObj.onField.findIndex((p) => p.id === striker.id);
    const strikerSlotId =
      slot >= 0 ? (team === "player" ? slot : 100 + slot) : null;
    { const _p = this._emitMatchEvent("one-on-one", { striker: strikerSlotId, team });
      if (!this._nonLive) await _p; }

    const composure = (striker.composure || 70) / 100;
    const gkRating = gk
      ? ((gk.reflexes || 70) + (gk.positioning || 70)) / 200
      : 0.6;
    const goalP = Math.max(
      0.3,
      Math.min(0.78, 0.55 + (composure - gkRating) * 0.6),
    );
    const willGoal = Math.random() < goalP;

    if (willGoal) {
      { const _p = this.goalEvent(team);
        if (!this._nonLive && _p && typeof _p.then === "function") await _p; }
    } else {
      // GK SMOTHERS — credit the save + fire the save animation so
      // there's a visible "keeper holds on to it" beat instead of just
      // a text line. Without _emitMatchEvent('save'), MatchFlow's
      // _evSave choreography never runs.
      const teamSaved = team === "player" ? "cpu" : "player";
      this.audio?.save();
      if (gk) {
        this._addStat(gk, "saves");
        this._addStat(gk, "reflexSaves");
      }
      this.addEvent(
        `🧤 <b class="ev-name">${gk?.name || "The keeper"}</b> stands tall and smothers it!`,
        "save",
        teamSaved,
      );
      { const _p = this._emitMatchEvent("save", { team: teamSaved });
        if (!this._nonLive) await _p; }
    }
  }

  ownGoalEvent(team) {
    // Emits a `goal` MatchFlow event — same animation budget as
    // goalEvent (shot wind-up + ball + scorer follow-through +
    // celebration runs).
    this._nextTickDelay = 1500;
    // `team` benefits; the own goal is scored by a defender on the opposing team
    const benefits = team;
    const losing = team === "player" ? this.cpuTeam : this.playerTeam;
    const defs = losing.onField.filter((p) =>
      ["CB", "LB", "RB", "LWB", "RWB"].includes(p.position),
    );
    const culprit = defs.length
      ? defs[Math.floor(Math.random() * defs.length)]
      : losing.getRandomPlayer(true);
    if (!culprit) return;

    const minute = this.rules.getMatchMinute(this.timeRemaining);
    if (benefits === "player") {
      this.playerScore++;
      this.momentum = Math.min(100, this.momentum + 14);
    } else {
      this.cpuScore++;
      this.momentum = Math.max(0, this.momentum - 14);
    }
    // Scorer recorded without the "(OG)" inline marker — the
    // renderer adds it from `kind: 'og'` for a cleaner chip layout.
    this.goals.push({
      team: benefits,
      scorer: culprit.name,
      assister: null,
      time: `${minute}'`,
      kind: "og",
    });
    this.audio?.goalRoar();
    this.addEvent(
      `😱 OWN GOAL (${minute}')! <b class="ev-name">${culprit.name}</b> turns the ball into his own net!`,
      "goal",
      benefits,
    );
    this._emitMatchEvent("goal", { team: benefits });
  }

  goalDisallowedEvent(team) {
    // Emits an `offside` MatchFlow event — ball flag + retreat run
    // animation ~700 ms base.
    this._nextTickDelay = 500;
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const scorer = teamObj.getRandomPlayer(true);
    const reason = Math.random() < 0.6 ? "offside" : "foul in the build-up";
    this.audio?.whistle(true);
    this.audio?.crowdGroan();
    // Dramatic 'disallowed' scene intentionally disabled — the event
    // log + audio cues are enough; the full-screen wash interrupts flow.
    this.addEvent(
      `🚫 GOAL DISALLOWED — <b class="ev-name">${scorer.name}</b>'s effort ruled out for ${reason}!`,
      "card",
      team,
      "critical",
    );
    this._emitMatchEvent("offside", { team });
  }

  spectacularEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const defTeamObj = team === "player" ? this.cpuTeam : this.playerTeam;
    const fwds = teamObj.onField.filter((p) =>
      ["ST", "CF", "CAM", "LW", "RW"].includes(p.position),
    );
    const acrobat = fwds.length
      ? fwds[Math.floor(Math.random() * fwds.length)]
      : teamObj.getRandomPlayer(true);
    const gk = defTeamObj.onField.find((p) => p.position === "GK");

    const moves = [
      "acrobatic volley",
      "bicycle kick",
      "overhead kick",
      "diving header",
    ];
    const move = moves[Math.floor(Math.random() * moves.length)];
    if (team === "player") this.stats.playerShots++;
    else this.stats.cpuShots++;
    this._addStat(acrobat, "shots");

    const skill =
      ((acrobat.finishing || 65) +
        (acrobat.composure || 65) +
        (acrobat.luck || 50)) /
      300;
    if (Math.random() < skill * 0.35) {
      const minute = this.rules.getMatchMinute(this.timeRemaining);
      if (team === "player") {
        this.playerScore++;
        this.momentum = Math.min(100, this.momentum + 22);
      } else {
        this.cpuScore++;
        this.momentum = Math.max(0, this.momentum - 16);
      }
      this.goals.push({
        team,
        scorer: acrobat.name,
        assister: null,
        time: `${minute}'`,
        kind: "spec",
      });
      // Sync scorer's per-match goal counter with the team score.
      this._addStat(acrobat, "shotsOnTarget");
      this._addStat(acrobat, "goalsScored");
      if (typeof acrobat.goals === "number") acrobat.goals++;
      this._applyPersonality(acrobat, "goalScored");
      this.audio?.goalRoar();
      this.addEvent(
        `🤸 WONDER GOAL — <b class="ev-name">${acrobat.name}</b> with an outrageous ${move}!`,
        "goal",
        team,
      );
      this._emitMatchEvent("goal", { team });
      this.showCelebration(acrobat, team);
      // Spectacular goal — full goal animation budget.
      this._nextTickDelay = 1500;
    } else {
      this.addEvent(
        `🤸 <b class="ev-name">${acrobat.name}</b> attempts an audacious ${move} — ${gk?.name || "the keeper"} watches it sail wide!`,
        "chance",
        team,
      );
      this._nextTickDelay = 700;
    }
  }

  goalKickEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const gk = teamObj.onField.find((p) => p.position === "GK");
    if (!gk) return;
    this.addEvent(
      `🥅 Goal kick — <b class="ev-name">${gk.name}</b> launches it long`,
      "pass",
      team,
    );
    this._nextTickDelay = 1100; // GK walks out + winds up
  }

  offsideTrapEvent(team) {
    // Emits an `offside` MatchFlow event — same as goalDisallowed.
    this._nextTickDelay = 500;
    // `team` is the defending team that sprung the trap
    const attTeam = team === "player" ? "cpu" : "player";
    const attObj = attTeam === "player" ? this.playerTeam : this.cpuTeam;
    const fwds = attObj.onField.filter((p) =>
      ["ST", "CF", "LW", "RW"].includes(p.position),
    );
    const caught = fwds.length
      ? fwds[Math.floor(Math.random() * fwds.length)]
      : attObj.getRandomPlayer(true);
    this.audio?.foul();
    this.addEvent(
      `🚩 Offside! <b class="ev-name">${caught.name}</b> is caught the wrong side of the last defender`,
      "pass",
      attTeam,
      "medium",
    );
    this._emitMatchEvent("offside", { team: attTeam });
  }

  goalmouthScrambleEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    const p1 = teamObj.getRandomPlayer(true);
    this.addEvent(
      `💥 Goalmouth scramble! <b class="ev-name">${p1?.name || "A player"}</b> goes close as bodies fly in the six-yard box!`,
      "chance",
      team,
    );
    if (team === "player") this.stats.playerShots++;
    else this.stats.cpuShots++;
  }

  // ─── Flavor events (no possession change, atmosphere) ────────────────────

  streakerEvent() {
    this.addEvent(
      `🩲 A streaker has invaded the pitch! Stewards give chase as the players look on bemused...`,
      "card",
      null,
      "flavor",
    );
  }
  pitchInvaderEvent() {
    this.addEvent(
      `👤 An over-excited supporter rushes onto the pitch! Play is briefly halted.`,
      "card",
      null,
      "flavor",
    );
  }
  crowdChantEvent() {
    const chants = [
      "The home end is in full voice!",
      "The away fans are belting out their anthem.",
      '"Olé! Olé! Olé!" rings around the stadium.',
      "The crowd whistles every touch from the visitors.",
    ];
    this.addEvent(
      `📣 ${chants[Math.floor(Math.random() * chants.length)]}`,
      "pass",
      null,
      "flavor",
    );
  }
  weatherEvent() {
    const w = [
      "☔ Rain begins to lash down — the pitch is getting slick.",
      "🌫️ A thick fog rolls in across the stadium.",
      "🌬️ A swirling wind is making life hard for the goalkeepers.",
      "❄️ Light snow flurries are blowing across the pitch.",
    ];
    this.addEvent(
      w[Math.floor(Math.random() * w.length)],
      "pass",
      null,
      "flavor",
    );
  }
  floodlightEvent() {
    this.addEvent(
      `💡 One of the floodlights flickers — brief delay as the officials check it.`,
      "card",
      null,
      "flavor",
    );
  }
  managerArguesEvent(team) {
    const teamObj = team === "player" ? this.playerTeam : this.cpuTeam;
    this.addEvent(
      `📋 The ${teamObj?.clubName || "manager"} boss is raging at the fourth official on the touchline!`,
      "card",
      team,
      "flavor",
    );
  }
  ballBoyEvent() {
    this.addEvent(
      `👦 A ball boy holds onto the ball just a touch too long — words exchanged!`,
      "pass",
      null,
      "flavor",
    );
  }

  updatePossession() {
    this.stats.cpuPossession = 100 - this.stats.playerPossession;
  }

  updateStats() {
    this.updatePossession();

    // CM 03/04-style fatigue: the static `stamina` rating drives
    // how fast the rolling `condition` drops; high `determination`
    // mildly slows that further; GKs barely tire.
    //
    //   drain/tick = baseRate × (1 - stam/100 × 0.6) × (1 - det/100 × 0.15)
    //
    // Calibrated against a 60-real-second / 90-game-minute match:
    //   stam 90, det 80 → ~30 condition drop over 90'  (100 → 70)
    //   stam 70, det 70 → ~40 condition drop over 90'  (100 → 60)
    //   stam 50, det 60 → ~50 condition drop over 90'  (100 → 50)
    // So a low-stam player passes the Low threshold (<60) in the
    // second half, while elite-stam players stay above it.
    const drainPlayer = (p) => {
      if (typeof p.condition !== "number") p.condition = 100;
      const stam = (p.stamina || 75) / 100;
      const det = (p.determination || 70) / 100;
      const baseRate = p.position === "GK" ? 0.2 : 0.65;
      const drain = baseRate * (1 - stam * 0.6) * (1 - det * 0.15);
      p.condition = Math.max(0, p.condition - drain);
    };

    if (this.playerTeam) this.playerTeam.onField.forEach(drainPlayer);
    if (this.cpuTeam) this.cpuTeam.onField.forEach(drainPlayer);

    // Distance covered per tick — accrued in km, calibrated so a
    // full-match starter covers ~9-13 km depending on attributes.
    // Match runs ~120 ticks across 60s real / 90 in-game min, so
    // per-tick delta is in metres.
    //   base = 90m per tick, ±30m from pace + stamina, ±15m by
    //   position (wide/full-backs cover the most ground).
    const accrueDist = (p) => {
      const stam = (p.stamina || 70) / 100;
      const pace = (p.pace || 65) / 100;
      const positionBonus = [
        "LB",
        "RB",
        "LM",
        "RM",
        "LWB",
        "RWB",
        "CM",
        "CDM",
      ].includes(p.position)
        ? 1.1
        : ["GK"].includes(p.position)
          ? 0.3
          : 1.0;
      const metres = (75 + pace * 25 + stam * 15) * positionBonus;
      p.stats.distanceCovered = (p.stats.distanceCovered || 0) + metres / 1000;
    };
    this.playerTeam?.onField?.forEach((p) => p.stats && accrueDist(p));
    this.cpuTeam?.onField?.forEach((p) => p.stats && accrueDist(p));

    // Live-refresh the per-player condition bars on the match pitch.
    // (The renderer's `updateStamina` API name is historical.)
    if (this.pitchRenderer) {
      this.playerTeam?.onField?.forEach((p, i) =>
        this.pitchRenderer.updateStamina(i, p.condition ?? 100),
      );
      this.cpuTeam?.onField?.forEach((p, i) =>
        this.pitchRenderer.updateStamina(100 + i, p.condition ?? 100),
      );
    }

    // CM 03/04-style on-pitch status icons — rating bubble, card,
    // injury cross. Computed less often than stamina (every 5 ticks
    // ≈ every 2.5s real-time / ~7.5 in-game minutes at Fast) to
    // keep the per-tick cost down.
    this._statusTickCount = (this._statusTickCount || 0) + 1;
    if (this._statusTickCount % 5 === 0 && this.pitchRenderer) {
      const minute = this.rules.getMatchMinute(this.timeRemaining);
      const refresh = (p, slotId, conceded) => {
        // Rating — only meaningful after a few minutes on the pitch.
        // teamWon=undefined (mid-match) so the result modifier
        // and clean-sheet bonus don't apply yet — only stats.
        // Use live minutes-played (including the current spell)
        // so starters get rated, not just subbed-off players.
        const liveMins = this._liveMinutesPlayed(p);
        let rating = 0;
        if (liveMins >= 5) {
          const banked = p.stats.minutesPlayed;
          p.stats.minutesPlayed = liveMins;
          rating = this._computePlayerRating(p, undefined, conceded);
          p.stats.minutesPlayed = banked;
        }
        this.pitchRenderer.updateRating(slotId, rating);
        // Card icon — red overrides yellow.
        const cardKind =
          (p.stats?.redCards || 0) > 0
            ? "red"
            : (p.stats?.yellowCards || 0) > 0
              ? "yellow"
              : null;
        this.pitchRenderer.updateCardIcon(slotId, cardKind);
        // Injury cross — shown while p.injuryUntil > current minute.
        const injured = p.injuryUntil != null && minute < p.injuryUntil;
        this.pitchRenderer.updateInjuryIcon(slotId, injured);
      };
      // Player team's "conceded" = CPU's score so far, and vice versa.
      this.playerTeam?.onField?.forEach((p, i) => refresh(p, i, this.cpuScore));
      this.cpuTeam?.onField?.forEach((p, i) =>
        refresh(p, 100 + i, this.playerScore),
      );
    }

    // Momentum drifts slowly back to 50 (regression)
    this.momentum += (50 - this.momentum) * 0.02;

    // CPU manager reviews tactics periodically (sampled to avoid every-tick cost)
    if (Math.random() < 0.15) this._evaluateCpuFormation();

    // Keep the debug overlay numbers fresh
    if (this._isDebug()) this._updateDebugOverlay();
  }

  updateUI() {
    document.getElementById("playerScore").textContent = this.playerScore;
    document.getElementById("cpuScore").textContent = this.cpuScore;

    document.getElementById("timer").textContent =
      `${this.rules.getMatchMinute(this.timeRemaining)}'`;

    document.getElementById("playerShots").textContent = this.stats.playerShots;
    document.getElementById("cpuShots").textContent = this.stats.cpuShots;
    document.getElementById("playerTackles").textContent =
      this.stats.playerTackles;
    document.getElementById("cpuTackles").textContent = this.stats.cpuTackles;
    document.getElementById("playerPasses").textContent =
      this.stats.playerPasses;
    document.getElementById("cpuPasses").textContent = this.stats.cpuPasses;
    document.getElementById("playerPoss").textContent = Math.round(
      this.stats.playerPossession,
    );
    document.getElementById("cpuPoss").textContent = Math.round(
      this.stats.cpuPossession,
    );

    // Top stats strip tiles + scorers + subs tickers
    this._renderTopStatsStrip();
    this._renderScorerStrip();
    this._renderSubsStrip();

    // Keep the Match Management score chip in sync while the match
    // is running. Cheap no-op when the management screen isn't open.
    this._renderMatchMgmtScoreChip();

    // Refresh the live per-player performance grid if the
    // Performance tab is the active match tab. Cheap no-op
    // when hidden — the renderer bails on a hidden pane.
    this._renderLiveMatchPerformance();
  }

  // ─── Match-screen tabs (Live / Performance) ─────────────────────
  // Idempotent — safe to call on every match start. Wires the
  // tab buttons to toggle visibility on the two .match-tab-pane
  // siblings and triggers a fresh performance render when the
  // user lands on that tab.
  _wireMatchTabs() {
    // Stamp the current club names onto the two Performance tabs
    // (the HTML markup has placeholders "Home" / "Away"). Done
    // on every match start since the opponent changes.
    const homeLabel = this.playerTeam?.clubName || "Your Squad";
    const awayLabel = this.cpuTeam?.clubName || "Opponent";
    const setLabel = (key, label) => {
      const btn = document.querySelector(
        `#matchTabs .match-tab[data-match-tab="${key}"]`,
      );
      if (btn) btn.textContent = label;
    };
    setLabel("perf-home", homeLabel);
    setLabel("perf-away", awayLabel);

    if (this._matchTabsWired) {
      this._setMatchTab(this._matchTab || "live");
      return;
    }
    const tabs = document.querySelectorAll("#matchTabs .match-tab");
    if (!tabs.length) return;
    this._matchTabsWired = true;
    tabs.forEach((btn) => {
      btn.addEventListener("click", () =>
        this._setMatchTab(btn.dataset.matchTab),
      );
    });
    this._setMatchTab(this._matchTab || "live");
  }

  _setMatchTab(name) {
    const valid = new Set(["live", "perf-home", "perf-away"]);
    this._matchTab = valid.has(name) ? name : "live";
    document.querySelectorAll("#matchTabs .match-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.matchTab === this._matchTab);
    });
    document.querySelectorAll(".match-tab-pane").forEach((pane) => {
      const show = pane.dataset.matchTabPane === this._matchTab;
      pane.style.display = show ? "" : "none";
      pane.classList.toggle("active", show);
    });
    // When switching INTO a Performance tab, do a fresh render so the
    // grid reflects current stats immediately (the tick-driven
    // updateUI path bails if the pane is hidden).
    if (this._matchTab === "perf-home" || this._matchTab === "perf-away") {
      this._renderLiveMatchPerformance(true);
    }
  }

  // Per-player performance grid shown in the Performance match-tab.
  // Mirrors the post-match result-screen grid but reads stats live.
  // `force=true` re-renders even when the pane appears hidden —
  // used by _setMatchTab so the first switch fills the grid.
  _renderLiveMatchPerformance(force = false) {
    // Cheap no-op when neither tab is open — saves a full table
    // re-render on every match tick.
    const homePane = document.querySelector(
      '.match-tab-pane[data-match-tab-pane="perf-home"]',
    );
    const awayPane = document.querySelector(
      '.match-tab-pane[data-match-tab-pane="perf-away"]',
    );
    const visible = (pane) => pane && pane.style.display !== "none";
    if (!force && !visible(homePane) && !visible(awayPane)) return;

    this._renderTeamStatsGrid(
      "matchPerfHome",
      this.playerTeam,
      this.cpuScore || 0,
    );
    this._renderTeamStatsGrid(
      "matchPerfAway",
      this.cpuTeam,
      this.playerScore || 0,
    );
  }

  // Shared builder for the full-stat grid: one row per player who
  // either started, came on as a sub, or is currently on the pitch.
  // A "Substitutes" divider row separates the starting XI from
  // players who came on later. Used by both the in-match
  // Performance tabs and the post-match Result screen — same
  // shape, same colours.
  //
  // The "starting XI" set is captured at kick-off via
  // `_matchStartingIds` (see kickoff entry). Falls back to the
  // current onField list if that wasn't stamped (legacy / freshly
  // reloaded mid-match).
  _renderTeamStatsGrid(containerId, team, conceded) {
    const el = document.getElementById(containerId);
    if (!el || !team) return;

    const startingSet =
      this._matchStartingIds?.[team === this.playerTeam ? "player" : "cpu"] ||
      new Set((team.onField || []).map((p) => p.id));
    const onFieldIds = new Set((team.onField || []).map((p) => p.id));
    const allPlayers = (team.players || []).map((p) => ({
      p,
      s: p.stats || {},
      live: this._liveMinutesPlayed(p),
      on: onFieldIds.has(p.id),
    }));
    // Anyone who started OR who's spent any minutes on the pitch.
    const featured = allPlayers.filter(
      (x) => startingSet.has(x.p.id) || x.live > 0,
    );
    const starters = featured
      .filter((x) => startingSet.has(x.p.id))
      .sort((a, b) => b.live - a.live);
    const subsOn = featured
      .filter((x) => !startingSet.has(x.p.id) && x.live > 0)
      .sort((a, b) => b.live - a.live);

    const ratingTone = (r) =>
      r >= 7.5
        ? "#16A34A"
        : r >= 7.0
          ? "#FFD700"
          : r >= 6.0
            ? "#aaa"
            : r >= 5.0
              ? "#FACC15"
              : "#EF4444";

    const HEADER = `
                    <div class="player-stats-row header">
                        <span>Player</span>
                        <span class="ps-num">#</span>
                        <span class="ps-num" title="Minutes">Min</span>
                        <span class="ps-num" title="Rating (1.0–10.0)">Rtg</span>
                        <span class="ps-num" title="Goals">G</span>
                        <span class="ps-num" title="Assists">A</span>
                        <span class="ps-num" title="Shots">Sh</span>
                        <span class="ps-num" title="Shots on target">SoT</span>
                        <span class="ps-num" title="Key passes">KP</span>
                        <span class="ps-num" title="Passes attempted">Ps</span>
                        <span class="ps-num" title="Passes completed">PsC</span>
                        <span class="ps-num" title="Crosses attempted">Cr</span>
                        <span class="ps-num" title="Crosses completed">CrC</span>
                        <span class="ps-num" title="Dribbles past">Dr</span>
                        <span class="ps-num" title="Dribbles attempted">DAt</span>
                        <span class="ps-num" title="Tackles won">Tk</span>
                        <span class="ps-num" title="Tackles attempted">TAt</span>
                        <span class="ps-num" title="Interceptions">Int</span>
                        <span class="ps-num" title="Clearances">Clr</span>
                        <span class="ps-num" title="Aerial duels won">Ae</span>
                        <span class="ps-num" title="Fouls committed">F</span>
                        <span class="ps-num" title="Fouls suffered">FS</span>
                        <span class="ps-num" title="Yellow cards">YC</span>
                        <span class="ps-num" title="Red cards">RC</span>
                        <span class="ps-num" title="Saves (GK)">Sv</span>
                    </div>`;

    const row = ({ p, s, live, on }) => {
      const dim = (v) => (!v ? " zero" : "");
      const minLabel = on
        ? `${Math.round(live)}'`
        : `${Math.round(live)}' (off)`;
      // Live rating — _computePlayerRating gates on
      // p.stats.minutesPlayed >= 5. That field only ticks
      // up at sub-off / endMatch, so an on-pitch starter
      // reads 0 minutes during the match → no rating.
      // Mirror the swap-in pattern used by the on-pitch
      // rating badge: temporarily set minutesPlayed to the
      // live count, compute, then restore.
      let rRaw = 0;
      if (this._computePlayerRating && p.stats && live >= 5) {
        const banked = p.stats.minutesPlayed;
        p.stats.minutesPlayed = live;
        rRaw = this._computePlayerRating(p, undefined, conceded);
        p.stats.minutesPlayed = banked;
      }
      const rLabel = rRaw > 0 ? rRaw.toFixed(1) : "—";
      const rStyle =
        rRaw > 0
          ? ` style="color:${ratingTone(rRaw)};"`
          : ' style="color:#666;font-weight:600;"';
      const drb = (s.dribblesPast || 0) + (s.dribbles || 0);
      return `
                        <div class="player-stats-row" title="${this._positionDisplayPlain(p)}">
                            <span class="ps-name">${p.flag ? p.flag + " " : ""}${p.name}</span>
                            <span class="ps-num">${p.number != null ? p.number : "·"}</span>
                            <span class="ps-num">${minLabel}</span>
                            <span class="ps-rtg"${rStyle}>${rLabel}</span>
                            <span class="ps-num${dim(s.goalsScored)}">${s.goalsScored || 0}</span>
                            <span class="ps-num${dim(s.assistsGiven)}">${s.assistsGiven || 0}</span>
                            <span class="ps-num${dim(s.shots)}">${s.shots || 0}</span>
                            <span class="ps-num${dim(s.shotsOnTarget)}">${s.shotsOnTarget || 0}</span>
                            <span class="ps-num${dim(s.keyPasses)}">${s.keyPasses || 0}</span>
                            <span class="ps-num${dim(s.passes)}">${s.passes || 0}</span>
                            <span class="ps-num${dim(s.passesCompleted)}">${s.passesCompleted || 0}</span>
                            <span class="ps-num${dim(s.crosses)}">${s.crosses || 0}</span>
                            <span class="ps-num${dim(s.crossesCompleted)}">${s.crossesCompleted || 0}</span>
                            <span class="ps-num${dim(drb)}">${drb}</span>
                            <span class="ps-num${dim(s.dribblesAttempted)}">${s.dribblesAttempted || 0}</span>
                            <span class="ps-num${dim(s.tackles)}">${s.tackles || 0}</span>
                            <span class="ps-num${dim(s.tacklesAttempted)}">${s.tacklesAttempted || 0}</span>
                            <span class="ps-num${dim(s.interceptions)}">${s.interceptions || 0}</span>
                            <span class="ps-num${dim(s.clearances)}">${s.clearances || 0}</span>
                            <span class="ps-num${dim(s.aerialDuelsWon)}">${s.aerialDuelsWon || 0}</span>
                            <span class="ps-num${dim(s.fouls)}">${s.fouls || 0}</span>
                            <span class="ps-num${dim(s.foulsSuffered)}">${s.foulsSuffered || 0}</span>
                            <span class="ps-num${dim(s.yellowCards)}">${s.yellowCards || 0}</span>
                            <span class="ps-num${dim(s.redCards)}">${s.redCards || 0}</span>
                            <span class="ps-num${dim(s.saves)}">${s.saves || 0}</span>
                        </div>
                    `;
    };

    const subsDivider = subsOn.length
      ? `<div class="ps-divider">Substitutes (${subsOn.length})</div>`
      : "";
    const empty =
      !starters.length && !subsOn.length
        ? `<div class="ps-empty">No players logged yet.</div>`
        : "";

    el.innerHTML = `
                    <div class="ps-team-head">${team.clubName || ""}</div>
                    ${HEADER}
                    ${starters.map(row).join("")}
                    ${subsDivider}
                    ${subsOn.map(row).join("")}
                    ${empty}
                `;
  }

  // Compact context strip above the score: Competition · Round · Date · Venue.
  // Pulled from _pendingFixture (set at fast-forward) — empty when
  // playing a friendly with no fixture context.
  _renderMatchMeta() {
    const el = document.getElementById("matchMeta");
    if (!el) return;
    const ctx = this._pendingFixture;
    const parts = [];
    const comp =
      typeof this._currentCompetitionName === "function"
        ? this._currentCompetitionName()
        : null;
    if (comp) parts.push(`<span class="mm-comp">${comp}</span>`);
    if (ctx?.round)
      parts.push(`<span class="mm-round">Round ${ctx.round}</span>`);
    if (ctx?.date)
      parts.push(`<span class="mm-date">${this._formatDate(ctx.date)}</span>`);
    if (ctx?.match && ctx?.userClub) {
      const userIsHome = ctx.match.home === ctx.userClub.clubName;
      const home = ctx.match.home;
      parts.push(
        `<span class="mm-venue">${home} Stadium · ${userIsHome ? "Home" : "Away"}</span>`,
      );
    }
    el.innerHTML = parts.join('<span class="mm-sep">·</span>');
  }

  // Top stats strip — pure stat readouts; renders even before any
  // events fire (zeros).
  _renderTopStatsStrip() {
    const s = this.stats || {};
    const set = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    set("mssShotsP", s.playerShots ?? 0);
    set("mssShotsC", s.cpuShots ?? 0);
    set("mssSotP", s.playerShotsOnTarget ?? 0);
    set("mssSotC", s.cpuShotsOnTarget ?? 0);
    set("mssCornP", s.playerCorners ?? 0);
    set("mssCornC", s.cpuCorners ?? 0);
    set("mssFoulsP", s.playerFouls ?? 0);
    set("mssFoulsC", s.cpuFouls ?? 0);

    // Cards — count from the cardData log (yellow / red per team).
    const yc = (team) =>
      (this.cardData?.[team] || []).filter((c) => c.type === "yellow").length;
    const rc = (team) =>
      (this.cardData?.[team] || []).filter((c) => c.type === "red").length;
    set("mssYelP", yc("player"));
    set("mssYelC", yc("cpu"));
    set("mssRedP", rc("player"));
    set("mssRedC", rc("cpu"));

    set("mssPossP", Math.round(s.playerPossession ?? 50));
    set("mssPossC", Math.round(s.cpuPossession ?? 50));
  }

  // Scorers ticker (under the score). Livescore-style chip:
  //
  //   ⚽ Smith 45' (pen)
  //      Asst Jones
  //
  // Markers per goal `kind`:
  //   pen  → "(pen)"
  //   fk   → "(fk)"          (direct free kick)
  //   og   → "(og)"          (own goal — credited to the opposing team)
  //   long → "(long)"        (worldie from distance)
  //   spec → "(spec)"        (acrobatic / bicycle / overhead)
  // Open-play goals get no marker.
  _renderScorerStrip() {
    const KIND_LABEL = {
      pen: "(pen)",
      fk: "(fk)",
      og: "(og)",
      long: "(long)",
      spec: "(spec)",
    };
    const renderSide = (id, team) => {
      const el = document.getElementById(id);
      if (!el) return;
      const list = (this.goals || []).filter((g) => g.team === team);
      if (!list.length) {
        el.innerHTML = "";
        return;
      }
      el.innerHTML = list
        .map((g) => {
          const minute = (g.time || "").toString().replace("'", "");
          const marker = KIND_LABEL[g.kind] || "";
          const markerCls =
            g.kind === "pen"
              ? "ms-mark-pen"
              : g.kind === "og"
                ? "ms-mark-og"
                : "ms-mark";
          const markerHtml = marker
            ? ` <span class="${markerCls}">${marker}</span>`
            : "";
          const assistHtml = g.assister
            ? `<span class="ms-assist-line">↳ Asst <span class="ms-assist-name">${g.assister}</span></span>`
            : "";
          const tip = `${g.scorer} ${minute}'${marker ? " " + marker : ""}${g.assister ? " · assist " + g.assister : ""}`;
          return (
            `<span class="ms-goal" title="${tip}">` +
            `<span class="ms-goal-line">` +
            `<span class="ms-icon">⚽</span>` +
            `<span class="ms-name">${g.scorer}</span>` +
            `<span class="ms-min">${minute}'</span>` +
            markerHtml +
            `</span>` +
            assistHtml +
            `</span>`
          );
        })
        .join("");
    };
    renderSide("playerScorersStrip", "player");
    renderSide("cpuScorersStrip", "cpu");
  }

  // Substitutions ticker (under the scorers strip). Reads
  // this.substitutions — each entry has
  //   { team, playerOut, playerIn, time }
  // pushed by confirmSubstitution / _executeAutoSub / substitutionEvent
  // / injuryEvent. Shows the "in / arrow / out / minute" chip per sub.
  _renderSubsStrip() {
    const renderSide = (id, team) => {
      const el = document.getElementById(id);
      if (!el) return;
      const list = (this.substitutions || []).filter((s) => s.team === team);
      if (!list.length) {
        el.innerHTML = "";
        return;
      }
      el.innerHTML = list
        .map((s) => {
          const minute = (s.time || "").toString().replace("'", "");
          return (
            `<span class="msub" title="${s.playerIn} on, ${s.playerOut} off (${minute}')">` +
            `<span class="msub-in">↑ ${s.playerIn}</span>` +
            `<span class="msub-arrow">·</span>` +
            `<span class="msub-out">↓ ${s.playerOut}</span>` +
            `<span class="msub-min">${minute}'</span>` +
            `</span>`
          );
        })
        .join("");
    };
    renderSide("playerSubsStrip", "player");
    renderSide("cpuSubsStrip", "cpu");
  }

  // Fills the live score chip in the Match Management layout. Reads
  // playerScore/cpuScore, the match minute, and the player's sub
  // quota. Also lists scorers in compact form when there are any.
  // If `scope` is omitted, finds the active Match Mgmt panel itself.
  _renderMatchMgmtScoreChip(scope) {
    const panel =
      scope || document.querySelector("#managementScreen .mgmt-panel-match");
    if (!panel) return;
    const chip = panel.querySelector(".mm-score-chip");
    if (!chip) return;

    // Hide before kickoff (score is 0–0 and there's no minute yet)
    // and when no CPU team is set (i.e. before a match exists).
    if (this.isPreMatch || !this.cpuTeam) {
      chip.style.display = "none";
      return;
    }
    chip.style.display = "flex";

    const playerName = this.playerTeam?.clubName || "You";
    const cpuName = this.cpuTeam?.clubName || "CPU";
    const minute =
      this.timeRemaining != null
        ? this.rules.getMatchMinute(this.timeRemaining)
        : null;
    const subsUsed = this.rules?.subCount?.player ?? 0;
    const subsTotal = this.rules?.MAX_SUBS ?? 5;
    const subsLeft = Math.max(0, subsTotal - subsUsed);

    chip.querySelector(".mm-score-club").textContent = playerName;
    chip.querySelector(".mm-score-opponent").textContent = cpuName;
    chip.querySelector(".mm-score-value").textContent =
      `${this.playerScore} – ${this.cpuScore}`;
    chip.querySelector(".mm-score-minute").textContent =
      minute != null ? `${minute}'` : "";

    const subsEl = chip.querySelector(".mm-score-subs");
    subsEl.textContent = `Subs ${subsLeft}/${subsTotal}`;
    subsEl.style.color = subsLeft > 0 ? "#86EFAC" : "#FCA5A5";
  }

  // Fills the next-match preview chip in the Tactic layout. Uses
  // _findNextUserFixture(). Hidden when no fixture is queued.
  _renderTacticNextMatchChip(scope) {
    const panel =
      scope || document.querySelector(".ch-view-tactic .mgmt-panel-tactic");
    if (!panel) return;
    const chip = panel.querySelector(".tactic-next-match-chip");
    if (!chip) return;

    const next = this._findNextUserFixture?.();
    if (!next) {
      chip.style.display = "none";
      return;
    }
    chip.style.display = "flex";

    const { date, match, userClub } = next;
    const userIsHome = match.home === userClub.clubName;
    const opp = userIsHome ? match.away : match.home;
    const venue = userIsHome ? "(H)" : "(A)";

    chip.querySelector(".next-match-opponent").textContent =
      `vs ${opp} ${venue}`;
    chip.querySelector(".next-match-date").textContent = date
      ? this._formatDate(date)
      : "";
  }

  // Default importance tier per coarse event type. Specific call sites can override by
  // passing an explicit `priority` argument (e.g. a routine pass is 'low' by default,
  // but a "through ball" or "screamer goal" can call addEvent(...'critical')).
  //   critical → goal, red card, send-off, stretchered injury, penalty/freekick goal
  //   high     → chance / save / bar / miss / spectacular / one-on-one / through-ball
  //   medium   → corner, throw-in, freekick award, yellow card, sub, offside
  //   low      → routine pass / tackle / dribble / goal kick
  //   flavor   → streaker, weather, ball boy, crowd chant, manager argues
  static EVENT_PRIORITY_DEFAULT = {
    goal: "critical",
    chance: "high",
    save: "high",
    card: "medium",
    injury: "medium",
    pass: "low",
    tackle: "low",
  };

  addEvent(message, type, team = null, priority = null) {
    const pri =
      priority || FootballSimulator.EVENT_PRIORITY_DEFAULT[type] || "low";
    // Capture every event into a per-match log so the Result
    // screen's Events tab can replay the full commentary feed
    // after the whistle.
    if (!this.eventLog) this.eventLog = [];
    this.eventLog.push({
      message,
      type,
      team,
      priority: pri,
      minute: this.rules?.getMatchMinute?.(this.timeRemaining) ?? null,
    });
    const eventsLog = document.getElementById("eventsLog");
    if (!eventsLog) return;
    const eventEl = document.createElement("div");
    eventEl.className = `event ${type} event-pri-${pri}`;
    eventEl.dataset.priority = pri;
    eventEl.innerHTML = message;
    if (team === "player" && this.playerTeam) {
      const c = this.playerTeam.jerseyColor;
      const [r, g, b] = [
        parseInt(c.slice(1, 3), 16),
        parseInt(c.slice(3, 5), 16),
        parseInt(c.slice(5, 7), 16),
      ];
      eventEl.style.background = `rgba(${r},${g},${b},0.18)`;
      eventEl.style.borderLeft = `3px solid rgba(${r},${g},${b},0.85)`;
      eventEl.style.color = "#EEF3EE";
    } else if (team === "cpu" && this.cpuTeam) {
      const c = this.cpuTeam.jerseyColor;
      const [r, g, b] = [
        parseInt(c.slice(1, 3), 16),
        parseInt(c.slice(3, 5), 16),
        parseInt(c.slice(5, 7), 16),
      ];
      eventEl.style.background = `rgba(${r},${g},${b},0.18)`;
      eventEl.style.borderLeft = `3px solid rgba(${r},${g},${b},0.85)`;
      eventEl.style.color = "#EEF3EE";
    }

    // Hide on the fly if the user has filtered to a higher tier
    const filter = this.eventLogFilter || "all";
    const rank = { critical: 4, high: 3, medium: 2, low: 1, flavor: 0 };
    const minRank = { all: 0, important: 2, critical: 4 }[filter] || 0;
    if (rank[pri] < minRank) eventEl.style.display = "none";

    eventsLog.appendChild(eventEl);
    eventsLog.scrollTop = eventsLog.scrollHeight;
  }

  // Re-apply the visibility filter to all existing rows. Called when the user clicks
  // the All / Important / Critical buttons above the event log.
  setEventLogFilter(filter) {
    if (!["all", "important", "critical"].includes(filter)) return;
    this.eventLogFilter = filter;
    const rank = { critical: 4, high: 3, medium: 2, low: 1, flavor: 0 };
    const minRank = { all: 0, important: 2, critical: 4 }[filter] || 0;
    document.querySelectorAll(".events-log .event").forEach((el) => {
      const r = rank[el.dataset.priority || "low"] ?? 1;
      el.style.display = r < minRank ? "none" : "";
    });
    document.querySelectorAll(".event-log-filter-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.filter === filter);
    });
    // Auto-scroll to bottom after filter change
    const el = document.getElementById("eventsLog");
    if (el) el.scrollTop = el.scrollHeight;
  }

  togglePause() {
    this.isPaused = !this.isPaused;
    // pauseBtn was retired from the match view (Pause now lives in
    // the header dropdown). Keep the legacy lookup tolerant so any
    // remaining ref doesn't throw.
    const pauseBtn = document.getElementById("pauseBtn");
    if (pauseBtn) pauseBtn.textContent = this.isPaused ? "Resume" : "Pause";
    this._refreshTopMenuState();
  }

  // Triple-click counter on the match clock — three clicks within 1500 ms toggles debug.
  _registerTimerClick() {
    this._timerClickCount += 1;
    if (this._timerClickTimer) clearTimeout(this._timerClickTimer);
    if (this._timerClickCount >= 3) {
      this._timerClickCount = 0;
      this._toggleDebugMode();
      return;
    }
    this._timerClickTimer = setTimeout(() => {
      this._timerClickCount = 0;
    }, 1500);
  }

  // Toggle the unified DEBUG mode (localStorage `fsim_debug`).
  // Triggered by triple-clicking the match clock, mirroring the
  // triple-tap on the city name in the top bar. Single source of
  // truth via _isDebug() so the engine-version badge, dotted area
  // overlays, debug toasts, on-pitch zone-strength grid, etc.
  // all stay in sync.
  _toggleDebugMode() {
    const enabled = this._isDebug();
    try {
      if (enabled) window.localStorage.removeItem("fsim_debug");
      else window.localStorage.setItem("fsim_debug", "1");
    } catch (e) {}
    this._refreshDebugVisuals();
    this._refreshEngineVersionBadge?.();
  }

  // Re-render every DEBUG-gated visual: zone-strength grid, timer
  // "debug-active" highlight, engine-version badge. Called from any
  // path that flips the DEBUG state so the UI follows immediately.
  _refreshDebugVisuals() {
    const on = this._isDebug();
    const overlay = document.getElementById("debugOverlay");
    const timerEl = document.getElementById("timer");
    if (overlay) overlay.style.display = on ? "grid" : "none";
    if (timerEl) timerEl.classList.toggle("debug-active", on);
    if (on) this._updateDebugOverlay?.();
    this._refreshEngineVersionBadge?.();
  }

  // Debug-overlay grid strengths — delegates to ZoneStrength.gridStrengths, supplying
  // the live home-position lookup (matchFlow._home) and the simulator's calculateOverall.
  _computeGridZoneStrengths(bands = 5, lanes = 3) {
    return ZoneStrength.gridStrengths({
      playerTeam: this.playerTeam,
      cpuTeam: this.cpuTeam,
      homeLookup: (idx, isPlayer) =>
        this.matchFlow?._home?.get(isPlayer ? idx : 100 + idx),
      overallOf: (p) => this.calculateOverall(p),
      bands,
      lanes,
    });
  }

  _updateDebugOverlay() {
    if (!this._isDebug() || !this.playerTeam || !this.cpuTeam) return;
    const overlay = document.getElementById("debugOverlay");
    if (!overlay || overlay.style.display === "none") return;

    const bands = 5,
      lanes = 3;
    const data = this._computeGridZoneStrengths(bands, lanes);
    const pColor = this.playerTeam.jerseyColor || "#FFFFFF";
    const cColor = this.cpuTeam.jerseyColor || "#FFFFFF";

    // CSS-grid order: lanes are rows (top→bottom = top of pitch→bottom),
    // bands are columns (left→right = own-goal→opponent-goal for player team).
    let html = "";
    for (let l = 0; l < lanes; l++) {
      for (let b = 0; b < bands; b++) {
        const cell = data[l * bands + b];
        const coord = `B${b + 1}·L${l + 1}`;
        const p = cell.player,
          c = cell.cpu;
        html += `
                            <div class="debug-cell">
                                <span class="debug-cell-coord">${coord}</span>
                                <span class="debug-num${p == null ? " empty" : ""}"
                                      style="color:${pColor};">${p == null ? "—" : p}</span>
                                <span class="debug-num${c == null ? " empty" : ""}"
                                      style="color:${cColor};">${c == null ? "—" : c}</span>
                            </div>`;
      }
    }
    overlay.innerHTML = html;
  }

  openManagement() {
    this.isPaused = true;
    this._managementOpen = true;
    this.isPreMatch = false;
    this.selectedPlayerOut = null;
    this.selectedPlayerIn = null;
    // Open the independent Match Management screen in in-match mode.
    // No _navigateTo — the back/forward nav stack is clubhouse-scoped.
    this._openTacticsView("inMatch");
  }

  // Short-lived notice shown at the top of the management panel.
  // Used for "substitution limit reached" and similar feedback that would
  // otherwise be a silent failure.
  // Persistent eligibility-blocker banner. Lives inside the
  // primary-action-host so it sits directly above the Kick Off
  // button. Pass an empty array to clear. Each rule from
  // _validateMatchEligibility() is rendered as a bullet so the
  // user can fix everything in one pass instead of guessing.
  _renderKickoffBlockerBanner(scope, errors) {
    if (!scope) return;
    const host = scope.querySelector(".primary-action-host");
    if (!host) return;
    let banner = host.querySelector(".kickoff-blocker-banner");
    if (!errors || errors.length === 0) {
      if (banner) banner.remove();
      return;
    }
    if (!banner) {
      banner = document.createElement("div");
      banner.className = "kickoff-blocker-banner";
      banner.style.cssText = [
        "margin-bottom:10px",
        "padding:10px 12px",
        "background:rgba(124,45,18,0.35)",
        "border:1px solid #FF9500",
        "border-radius:6px",
        "color:#fed7aa",
        "font-size:12px",
        "line-height:1.45",
        "text-align:left",
      ].join(";");
      // Insert at the top of the host so the button stays
      // below the warning.
      host.insertBefore(banner, host.firstChild);
    }
    const items = errors
      .map((e) => `<li style="margin:2px 0;">${e.message}</li>`)
      .join("");
    banner.innerHTML =
      `<div style="font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#FF9500;margin-bottom:6px;">` +
      `⚠ Can't kick off — fix the following in Tactics` +
      `</div>` +
      `<ul style="margin:0;padding-left:18px;">${items}</ul>`;
  }

  _flashMgmtNotice(msg, kind = "warn") {
    let el = document.getElementById("mgmtNotice");
    if (!el) {
      el = document.createElement("div");
      el.id = "mgmtNotice";
      el.style.cssText =
        "position:absolute;left:50%;top:60px;transform:translateX(-50%);" +
        "padding:8px 16px;border-radius:6px;font-size:12px;font-weight:bold;" +
        "letter-spacing:1px;text-transform:uppercase;z-index:9999;" +
        "box-shadow:0 4px 14px rgba(0,0,0,0.5);pointer-events:none;" +
        "transition:opacity 0.3s ease;";
      document.getElementById("managementScreen")?.appendChild(el);
    }
    const palette =
      kind === "warn"
        ? { bg: "#7c2d12", fg: "#fed7aa", border: "#FF9500" }
        : { bg: "#14532d", fg: "#86efac", border: "#22c55e" };
    el.style.background = palette.bg;
    el.style.color = palette.fg;
    el.style.border = `1px solid ${palette.border}`;
    el.style.opacity = "1";
    el.textContent = msg;
    clearTimeout(this._mgmtNoticeTimer);
    this._mgmtNoticeTimer = setTimeout(() => {
      el.style.opacity = "0";
    }, 2400);
  }

  closeManagement() {
    this._managementOpen = false;
    this.isPaused = false;
    this.selectedPlayerOut = null;
    this.selectedPlayerIn = null;
    // Popovers (context menu / instructions / arrow picker) live outside the
    // management screen DOM subtree, so they'd persist over the match screen
    // unless we explicitly close them here.
    this._hideAllPlayerPopovers?.();
    // Sync the live pitch with whatever changed during management:
    // subs, formation, customPos drags, kit overrides. Done BEFORE
    // showing the match screen so the user never sees stale visuals.
    this._refreshPitchAfterManagement();
    // Keep the match-screen pause button in sync — clicking Close always
    // resumes the match, so the label should read "Pause", not stale "Resume".
    const pauseBtn = document.getElementById("pauseBtn");
    if (pauseBtn) pauseBtn.textContent = "Pause";
    this.switchScreen("matchScreen");
  }

  // Replace every player visual on the pitch with the current
  // playerTeam.onField / cpuTeam.onField roster. Preserves each
  // visual's last known pitch coordinate so the swap doesn't
  // teleport players back to their home position.
  _refreshPitchAfterManagement() {
    if (
      !this.matchFlow ||
      !this.pitchRenderer ||
      !this.playerTeam ||
      !this.cpuTeam
    )
      return;

    const refresh = (player, slotId, teamColor) => {
      if (!player) return;
      const v = this.pitchRenderer.playerVisuals[slotId];
      // Preserve the visual's last on-pitch position so subs
      // don't snap everyone back to home coords.
      const x = v && typeof v.pitchX === "number" ? v.pitchX : 50;
      const y = v && typeof v.pitchY === "number" ? v.pitchY : 50;
      const kit = this._jerseyFor(player, teamColor);
      this.pitchRenderer.destroyPlayer(slotId);
      this.pitchRenderer.renderPlayer(
        slotId,
        x,
        y,
        player.number,
        kit,
        this._pitchName(player),
      );
    };
    this.playerTeam.onField.forEach((p, i) =>
      refresh(p, i, this.playerTeam.jerseyColor),
    );
    this.cpuTeam.onField.forEach((p, i) =>
      refresh(p, 100 + i, this.cpuTeam.jerseyColor),
    );

    // Rebind matchFlow's id→player map AND its home positions so
    // any newly-introduced player's instructions + drift target
    // are read by the live engine.
    this._refreshMatchFlowPlayerInfo();
    try {
      const formPlayer = [1, ...this.playerFormation.split("").map(Number)];
      const formCpu = [1, ...this.cpuFormation.split("").map(Number)];
      const playerHome = this.pitchRenderer.calculatePositions(formPlayer, 1);
      const cpuHome = this.pitchRenderer.calculatePositions(formCpu, 2);
      this.playerTeam.onField.forEach((player, idx) => {
        if (player.customPos && idx < playerHome.length) {
          playerHome[idx] = {
            x: 100 - player.customPos.y,
            y: player.customPos.x,
          };
        }
      });
      playerHome.forEach((p, i) =>
        this.matchFlow._home.set(i, { x: p.x, y: p.y }),
      );
      cpuHome.forEach((p, i) =>
        this.matchFlow._home.set(100 + i, { x: p.x, y: p.y }),
      );
    } catch (e) {
      console.warn("refresh home failed:", e);
    }
  }

  renderFormationPitch() {
    const scope = this._mgmtScope || this._getActiveMgmtScope();
    const pitch = scope?.querySelector(".formation-pitch");
    if (!pitch || !this.playerTeam) return;

    const formation = this.playerFormation || "442";

    // Pre-defined (x%, y%) coordinates — top = opponent goal, bottom = GK
    // Slot order within each group: left → right
    // 5-mid rows use a slight arc so central mids are higher than wide mids
    const layouts = {
      442: [
        [50, 91],
        [12, 76],
        [36, 78],
        [64, 78],
        [88, 76],
        [12, 52],
        [36, 50],
        [64, 50],
        [88, 52],
        [34, 20],
        [66, 20],
      ],
      433: [
        [50, 91],
        [12, 76],
        [36, 78],
        [64, 78],
        [88, 76],
        [24, 51],
        [50, 47],
        [76, 51],
        [18, 22],
        [50, 17],
        [82, 22],
      ],
      451: [
        [50, 91],
        [12, 76],
        [36, 78],
        [64, 78],
        [88, 76],
        [8, 54],
        [28, 58],
        [50, 47],
        [72, 58],
        [92, 54],
        [50, 17],
      ],
      532: [
        [50, 91],
        [7, 70],
        [26, 76],
        [50, 78],
        [74, 76],
        [93, 70],
        [22, 51],
        [50, 47],
        [78, 51],
        [34, 20],
        [66, 20],
      ],
      541: [
        [50, 91],
        [7, 70],
        [26, 76],
        [50, 78],
        [74, 76],
        [93, 70],
        [12, 53],
        [36, 51],
        [64, 51],
        [88, 53],
        [50, 17],
      ],
      352: [
        [50, 91],
        [25, 77],
        [50, 79],
        [75, 77],
        [8, 55],
        [28, 58],
        [50, 47],
        [72, 58],
        [92, 55],
        [34, 20],
        [66, 20],
      ],
      343: [
        [50, 91],
        [25, 77],
        [50, 79],
        [75, 77],
        [12, 53],
        [36, 51],
        [64, 51],
        [88, 53],
        [18, 22],
        [50, 17],
        [82, 22],
      ],
    };
    const coords = layouts[formation] || layouts["442"];

    // setupSquad / confirmSubstitution / _applyPlayerFormationChange
    // all guarantee that `onField[i]` is the player occupying
    // SLOT_POSITIONS[i]. Coord layouts are designed in the same
    // L→R + role-by-slot order, so squad[i] ↔ coords[i] is the
    // correct mapping. A previous re-sort by horizontal weight
    // moved e.g. CAM past CM (both deep-leaning hw=4/5), which
    // mis-placed CAM into a back-right coord while CM grabbed
    // the advanced central one. We use slot order directly.
    const squad = this.playerTeam.onField;
    const ordered = squad.slice(0, 11);

    const fmtLabels = {
      442: "4-4-2",
      433: "4-3-3",
      451: "4-5-1",
      532: "5-3-2",
      541: "5-4-1",
      352: "3-5-2",
      343: "3-4-3",
    };

    // Build the players' positions list (so we can also draw arrow overlays for them)
    const slotPositions = ordered.map((p, i) => {
      if (!p || !coords[i]) return null;
      const [defX, defY] = coords[i];
      return {
        p,
        defX,
        defY,
        cx: p.customPos ? p.customPos.x : defX,
        cy: p.customPos ? p.customPos.y : defY,
      };
    });

    // Append sent-off players from the per-match pool as ghost
    // slots, anchored on their last on-pitch position. Rendered
    // blurry + non-interactive; show a red-card badge.
    const sentOffSlots = (this.playerTeam.sentOffPool || []).map((entry) => {
      const [defX, defY] = coords[entry.lastSlot] || [50, 50];
      return {
        p: entry.player,
        defX,
        defY,
        cx: entry.customPos?.x ?? defX,
        cy: entry.customPos?.y ?? defY,
        sentOff: true,
      };
    });

    // Debug-only overlay: dotted rectangles showing the canonical
    // "area" for EVERY position the engine knows about, not just
    // the slots in the active formation. The overlay doubles as
    // a reference grid for the dev.
    //
    // Pitch coords: 0-100 with y=0 at the opponent's goal
    // (attacking end) and y=100 at the team's own GK. Anchored
    // to actual pitch markings:
    //   - own penalty box  = (x:24-76, y:87-100)
    //   - centre line      = y:50
    //   - opp. penalty box = (x:24-76, y:0-13)
    //
    // Central column tiles top-to-bottom with no gaps:
    //   ST (4-22) → CF (22-30) → CAM (30-44) → CM (44-56) →
    //   CDM (56-66) → CB (66-79) → SW (80-87) → GK (87-100)
    // CM is centred on the halfway line (y=50). GK sits fully
    // inside the penalty box. SW and CB share a 1-unit gap.
    //
    // Wide bands are split LW (high) → LM (mid) → LWB (mid-low)
    // → LB (deep), with LM and LWB overlapping slightly because
    // those roles cover the same x-range from different y depths.
    // Single source of truth lives on Team — see Team.POSITION_AREAS.
    const POSITION_AREAS = Team.POSITION_AREAS;
    // Build a Set of positions that are filled in the active
    // formation so we can render them more prominently — full
    // opacity + brighter stroke — vs. the reference-only ones
    // that stay faint.
    const activePositions = new Set(
      slotPositions.filter(Boolean).map((s) => s.p.position),
    );
    const debugAreasSvg = this._isDebug?.()
      ? `
                    <svg class="fm-debug-areas-overlay" viewBox="0 0 100 100" preserveAspectRatio="none">
                        ${Object.entries(POSITION_AREAS)
                          .map(([pos, area]) => {
                            const active = activePositions.has(pos);
                            const stroke = active
                              ? "#FFD700"
                              : "rgba(255,215,0,0.45)";
                            const fill = active
                              ? "rgba(255,215,0,0.07)"
                              : "rgba(255,215,0,0.02)";
                            const sw = active ? 0.45 : 0.3;
                            const op = active ? 0.95 : 0.55;
                            const txtOp = active ? 1.0 : 0.65;
                            return `<rect x="${area.x}" y="${area.y}" width="${area.w}" height="${area.h}"
                                          fill="${fill}" stroke="${stroke}" stroke-width="${sw}"
                                          stroke-dasharray="1.2,0.9" opacity="${op}"/>
                                    <text x="${area.x + area.w / 2}" y="${area.y + 2.6}"
                                          font-size="2.2" fill="rgba(255,215,0,${txtOp})" text-anchor="middle"
                                          font-family="monospace">${pos}</text>`;
                          })
                          .join("")}
                    </svg>
                `
      : "";

    // CM 01/02-style arrow overlay — long dashed lines from each player's slot to
    // their movement target. Drawn as an SVG that fills the pitch and is non-interactive.
    const arrowsSvg = `
                    <svg class="fm-arrows-overlay" viewBox="0 0 100 100" preserveAspectRatio="none">
                        <defs>
                            <marker id="fmArrowHead" viewBox="0 0 10 10" markerUnits="userSpaceOnUse"
                                    markerWidth="4" markerHeight="4" refX="8" refY="5" orient="auto">
                                <path d="M0,0 L10,5 L0,10 L2.5,5 Z" fill="#FFD700"/>
                            </marker>
                        </defs>
                        ${slotPositions
                          .map((s) => {
                            if (!s) return "";
                            const dir = s.p.instructions?.arrow;
                            if (!dir) return "";
                            const t = this._arrowOffsetForView(dir);
                            if (!t) return "";
                            // Start the line at the OUTER edge of the player card on the side the
                            // arrow points toward (so the line emerges from the front of the
                            // player and continues outward). The slot is approximated as a small
                            // rectangle in pitch-percent (rx≈5.5, ry≈6.5).
                            const len = Math.hypot(t.dx, t.dy);
                            const ux = t.dx / len,
                              uy = t.dy / len;
                            const rx = 5.5,
                              ry = 6.5;
                            const edge =
                              ux === 0
                                ? ry
                                : uy === 0
                                  ? rx
                                  : Math.min(
                                      rx / Math.abs(ux),
                                      ry / Math.abs(uy),
                                    );
                            const sx = s.cx + ux * edge;
                            const sy = s.cy + uy * edge;
                            const ex = Math.max(2, Math.min(98, s.cx + t.dx));
                            const ey = Math.max(2, Math.min(98, s.cy + t.dy));
                            return `<line x1="${sx.toFixed(2)}" y1="${sy.toFixed(2)}" x2="${ex.toFixed(2)}" y2="${ey.toFixed(2)}"
                                          stroke="#FFD700" stroke-width="0.7" stroke-linecap="round"
                                          stroke-dasharray="2,1.4" marker-end="url(#fmArrowHead)"
                                          opacity="0.9"/>`;
                          })
                          .join("")}
                    </svg>
                `;

    pitch.innerHTML = `
                    <div class="fm-field-lines">
                        <div class="fm-line-center"></div>
                        <div class="fm-circle-center"></div>
                        <div class="fm-box-top"></div>
                        <div class="fm-box-bot"></div>
                    </div>
                    ${debugAreasSvg}
                    ${arrowsSvg}
                    ${[...slotPositions, ...sentOffSlots]
                      .map((s) => {
                        if (!s) return "";
                        const { p, defX, defY, cx, cy, sentOff } = s;
                        const lastName = this._shortName(p);
                        const sel =
                          !sentOff && this.selectedPlayerOut?.id === p.id;
                        const avatarSVG = AvatarGenerator.createSVG(
                          p.avatar,
                          34,
                          this._jerseyFor(p, this.playerTeam.jerseyColor),
                        );
                        // Bar shows rolling match-day condition (0–100), not
                        // the static stamina rating. Falls back to 100 for any
                        // fresh-built / un-migrated player.
                        const stamPct = Math.max(
                          0,
                          Math.min(100, Math.round(p.condition ?? 100)),
                        );
                        const stamCol = this._staminaColor(stamPct);
                        const moraleCol = this._moraleColor(p.morale);
                        const moraleLb = this._moraleLabel(p.morale);
                        const slotPos = p.position;
                        const naturalPos = p.naturalPosition || p.position;
                        const oop = !sentOff && this._isOutOfPosition(p);
                        const slotColor = oop ? "#FF9500" : "#FFD700";

                        // The position label reflects which POSITION_AREA the
                        // card's coord actually sits inside — so dragging a
                        // player from CM to LM (or anywhere) updates the
                        // label to the area they now occupy. Falls back to
                        // the slot's expected position if no area matches
                        // (player parked in a gap between areas).
                        let areaPos = slotPos;
                        let bestDist = Infinity;
                        for (const [name, a] of Object.entries(
                          POSITION_AREAS,
                        )) {
                          if (
                            cx >= a.x &&
                            cx <= a.x + a.w &&
                            cy >= a.y &&
                            cy <= a.y + a.h
                          ) {
                            const acx = a.x + a.w / 2,
                              acy = a.y + a.h / 2;
                            const d = Math.hypot(cx - acx, cy - acy);
                            if (d < bestDist) {
                              bestDist = d;
                              areaPos = name;
                            }
                          }
                        }
                        const natSuffix =
                          areaPos !== naturalPos
                            ? `<span style="opacity:0.6;font-weight:400;"> (${naturalPos})</span>`
                            : "";
                        const posHtml = `<b style="color:${slotColor};letter-spacing:0.5px;" title="${oop ? `area ${areaPos} — out of natural/secondary list` : `area ${areaPos} (slot ${slotPos})`}">${areaPos}${oop ? "*" : ""}</b>${natSuffix}`;

                        // Formation cards show the position-adjusted overall:
                        // intrinsic score × role-fit for the area the card
                        // currently sits in. Using `areaPos` (live coordinate
                        // lookup) instead of `p.position` (the static slot
                        // label) means dragging the card into a new area
                        // immediately updates the badge — matching what the
                        // user reads from the position text right above it.
                        // Squad / Player Details continue to show the
                        // intrinsic overall.
                        const intrinsicOvr = this.calculateOverall(p);
                        const penalty =
                          typeof Team !== "undefined" && Team._rolePenalty
                            ? Team._rolePenalty(p, areaPos)
                            : 1.0;
                        const ovr = Math.round(intrinsicOvr * penalty);
                        const ovrColor = this._overallColor(ovr);
                        const ovrTitle =
                          penalty < 1.0
                            ? `Overall ${ovr} at ${areaPos} · ${Math.round(penalty * 100)}% role fit (natural ${naturalPos}: ${intrinsicOvr})`
                            : `Overall ${ovr}`;

                        // Secondary-positions line — always visible when the
                        // player actually has any, so the user reads them
                        // consistently across every card without having to
                        // click each one. Natural position is already
                        // surfaced by posHtml; we list only the secondaries
                        // here, prefixed with `+` to read as "also plays".
                        const secs = !sentOff
                          ? (p.secondaryPositions || []).filter(Boolean)
                          : [];
                        const allPosHtml = secs.length
                          ? `<span class="fm-player-allpos" title="Also plays ${secs.join(", ")}">+${secs.join("/")}</span>`
                          : "";

                        // ── In-match status badges ──────────────────────
                        // Card badge: red for sent-off ghost slots, yellow
                        // for a live booking (this.rules.yellowCount) OR a
                        // booking carried in from the previous match (from
                        // p.lastMatchStats). The latter persists across the
                        // calendar advance so the user can see "this player
                        // got a yellow last time" in the Tactic view.
                        const yc = this.rules?.yellowCount?.(p) || 0;
                        const lastYc = p.lastMatchStats?.yellowCards || 0;
                        const showYellow = yc > 0 || lastYc > 0;
                        const cardBadge = sentOff
                          ? `<span class="fm-card-badge red" title="Sent off"></span>`
                          : showYellow
                            ? `<span class="fm-card-badge" title="${yc > 0 ? "On a booking — one more and they walk" : "Booked in last match"}"></span>`
                            : "";
                        // Live match rating — only meaningful once a real
                        // value has been computed during play.
                        const matchRating =
                          !sentOff && p.stats?.rating > 0 ? p.stats.rating : 0;
                        const ratingTone =
                          matchRating >= 7.5
                            ? "#16A34A"
                            : matchRating >= 7.0
                              ? "#FFD700"
                              : matchRating >= 6.0
                                ? "#aaa"
                                : matchRating >= 5.0
                                  ? "#FACC15"
                                  : "#EF4444";
                        const ratingBadge =
                          matchRating > 0
                            ? `<span class="fm-rating-badge" title="Match rating ${matchRating.toFixed(1)}" style="background:${ratingTone};">${matchRating.toFixed(1)}</span>`
                            : "";
                        // Injury indicator — in-match treatment (p.injuryUntil)
                        // OR a persistent injury carried in from a prior match.
                        const liveMin =
                          this.rules?.getMatchMinute?.(this.timeRemaining) ?? 0;
                        const inMatchInjury =
                          !sentOff &&
                          p.injuryUntil != null &&
                          liveMin < p.injuryUntil;
                        const persistentInjury =
                          !sentOff && p.injury && p.injury.daysRemaining > 0;
                        const injuryBadge =
                          inMatchInjury || persistentInjury
                            ? `<span class="fm-injury-badge" title="${persistentInjury ? `Injured · ${p.injury.daysRemaining}d` : "Receiving treatment"}">✚</span>`
                            : "";

                        const cls = ["fm-player-slot"];
                        if (sel) cls.push("selected");
                        if (oop) cls.push("out-of-position");
                        if (sentOff) cls.push("sent-off");
                        // Persistent injury (not in-match treatment) →
                        // dim the card + red tint so the user can tell at
                        // a glance who can't play / who'll miss matches.
                        if (persistentInjury) cls.push("injured");
                        if (p.suspension && p.suspension.matchesRemaining > 0)
                          cls.push("suspended");

                        return `<button class="${cls.join(" ")}"
                                style="left:${cx}%;top:${cy}%;transform:translate(-50%,-50%);"
                                ${sentOff ? 'disabled aria-disabled="true"' : 'draggable="true"'}
                                data-player-id="${p.id}"
                                data-default-x="${defX}" data-default-y="${defY}">
                            ${cardBadge}
                            ${injuryBadge}
                            <span class="fm-morale-arrow" title="${moraleLb} form" style="background:${moraleCol};">${this._moraleArrowSVG(p.morale, 14)}</span>
                            <span class="fm-player-ovr-badge" title="${ovrTitle}" style="background:${ovrColor};">${ovr}</span>
                            ${ratingBadge}
                            <div class="fm-player-avatar">${avatarSVG}</div>
                            <span class="fm-player-name">${lastName}</span>
                            ${allPosHtml}
                            <span class="fm-player-meta">${posHtml}</span>
                            <div class="stamina-bar" title="Stamina ${stamPct}%">
                                <div class="stamina-bar-fill" style="width:${stamPct}%;background:${stamCol};"></div>
                            </div>
                        </button>`;
                      })
                      .join("")}
                    <div class="fm-formation-label">${fmtLabels[formation] || formation}</div>
                `;

    // Wire single-click → context menu + toggle the all-positions
    // reveal line, double-click → details overlay.
    // _bindClicks defers the single-click action by 240 ms so a dblclick can cancel it.
    pitch.querySelectorAll(".fm-player-slot").forEach((btn) => {
      const lookup = () =>
        squad.find((pl) => pl.id === parseInt(btn.dataset.playerId));
      this._bindClicks(
        btn,
        // Single click — pop the context menu in its
        // usual spot. (The "expanded reveal" toggle that
        // used to live here was removed because every
        // card now shows its secondary positions
        // permanently — no click needed.)
        () => {
          const p = lookup();
          if (!p) return;
          const r = btn.getBoundingClientRect();
          this._showPlayerContextMenu(p, r.right, r.top);
        },
        // double click — open details overlay directly
        () => {
          const p = lookup();
          if (p) this.showPlayerDetail(p);
        },
      );
      this._bindSlotDrag(btn, "xi");
    });
    // Make the pitch area itself a drop target (for repositioning + dropping bench players)
    this._bindPitchDropZone(pitch);
  }

  // Arrow direction → (dx, dy) target offset in formation-pitch percent coords.
  // For the player team the pitch is rendered with the opponent's goal at the TOP,
  // so "forward" decreases y. Lengths are deliberately big (≈20 pitch %) so the line
  // looks like a CM 01/02 run-direction marker, not a tiny icon.
  _arrowOffsetForView(arrow) {
    const LEN = 20;
    const DIAG = Math.round(LEN * 0.72); // ≈ LEN / √2
    const map = {
      forward: { dx: 0, dy: -LEN },
      back: { dx: 0, dy: LEN },
      left: { dx: -LEN, dy: 0 },
      right: { dx: LEN, dy: 0 },
      "forward-left": { dx: -DIAG, dy: -DIAG },
      "forward-right": { dx: DIAG, dy: -DIAG },
      "back-left": { dx: -DIAG, dy: DIAG },
      "back-right": { dx: DIAG, dy: DIAG },
    };
    return map[arrow] || null;
  }

  // Single click vs. double click: defer the single-click action briefly so a
  // following dblclick can cancel it. 240ms matches typical OS double-click thresholds.
  _bindClicks(el, onSingle, onDouble) {
    let timer = null;
    el.addEventListener("click", () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        onSingle();
      }, 240);
    });
    el.addEventListener("dblclick", () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      onDouble();
    });
  }

  // ─── Player context menu (shown on click of a starting-XI slot) ──────────

  _showPlayerContextMenu(player, clientX, clientY) {
    const menu = document.getElementById("playerContextMenu");
    const title = document.getElementById("playerContextMenuTitle");
    if (!menu || !player) return;

    // Always close any sibling popover first so only one is visible at a time
    this._hideAllPlayerPopovers();

    // Detect whether this is a starter (onField) or a bench player —
    // bench players don't have meaningful Instructions / Arrow actions.
    const isOnField = !!this.playerTeam?.onField?.some(
      (p) => p.id === player.id,
    );

    title.textContent = `${player.flag ? player.flag + " " : ""}${player.name} (${player.position})`;

    menu.querySelectorAll(".context-menu-item").forEach((btn) => {
      const action = btn.dataset.action;
      // Hide Instructions + Arrow when the player isn't on the pitch.
      if (!isOnField && (action === "instructions" || action === "arrow")) {
        btn.style.display = "none";
      } else {
        btn.style.display = "";
      }
      btn.onclick = (e) => {
        e.stopPropagation();
        this._hideAllPlayerPopovers();
        if (action === "substitute") this.selectPlayer(player, isOnField);
        else if (action === "details") this.showPlayerDetail(player);
        else if (action === "instructions")
          this._showInstructionsPopover(player);
        else if (action === "arrow") this._showArrowPopover(player);
      };
    });

    menu.style.display = "block";
    this._positionPopoverAt(menu, clientX + 6, clientY + 6);
    this._installPopoverDismiss([menu]);
  }

  // Floating instructions popover, anchored next to the player's slot.
  _showInstructionsPopover(player) {
    const menu = document.getElementById("playerInstructionsMenu");
    const title = document.getElementById("playerInstructionsMenuTitle");
    const body = document.getElementById("playerInstructionsMenuBody");
    if (!menu || !body || !player) return;
    this._hideAllPlayerPopovers();

    if (!player.instructions)
      player.instructions = Team.defaultInstructions(player.position);
    title.textContent = `⚙ ${player.name} — Instructions`;

    const isFwd = ["ST", "CF", "CAM", "LW", "RW"].includes(player.position);
    const isWide = ["LB", "RB", "LWB", "RWB", "LM", "RM", "LW", "RW"].includes(
      player.position,
    );
    const isDef = ["CB", "CDM", "LB", "RB", "LWB", "RWB", "CM", "CDM"].includes(
      player.position,
    );
    const rows = [
      {
        key: "forwardRuns",
        label: "Forward Runs",
        opts: ["rarely", "mixed", "often"],
      },
      {
        key: "runWithBall",
        label: "Run With Ball",
        opts: ["rarely", "mixed", "often"],
      },
      {
        key: "longShots",
        label: "Long Shots",
        opts: ["rarely", "mixed", "often"],
      },
      {
        key: "throughBalls",
        label: "Through Balls",
        opts: ["rarely", "mixed", "often"],
      },
      {
        key: "crossBall",
        label: "Cross Ball",
        opts: ["rarely", "mixed", "often"],
        show: isWide,
      },
      {
        key: "holdUpBall",
        label: "Hold Up Ball",
        opts: ["no", "yes"],
        show: isFwd,
      },
      {
        key: "tightMarking",
        label: "Tight Marking",
        opts: ["no", "yes"],
        show: isDef,
      },
      { key: "freeRole", label: "Free Role", opts: ["no", "yes"] },
      // Per-player overrides of team tactics — 'default' means "follow team"
      {
        key: "mentality",
        label: "Mentality",
        opts: [
          "default",
          "ultra-def",
          "defensive",
          "normal",
          "attacking",
          "gung-ho",
        ],
      },
      {
        key: "tackling",
        label: "Tackling",
        opts: ["default", "hard", "normal", "easy"],
      },
      {
        key: "passing",
        label: "Passing",
        opts: ["default", "direct", "mixed", "short"],
      },
    ];
    body.innerHTML = rows
      .filter((r) => r.show !== false)
      .map(
        (row) => `
                    <div class="tactic-row">
                        <span class="tactic-label">${row.label}</span>
                        <div class="tactic-options">
                            ${row.opts
                              .map(
                                (opt) => `
                                <button class="tactic-btn${player.instructions[row.key] === opt ? " active" : ""}"
                                        data-inst="${row.key}" data-value="${opt}" type="button">
                                    ${opt.charAt(0).toUpperCase() + opt.slice(1)}
                                </button>
                            `,
                              )
                              .join("")}
                        </div>
                    </div>
                `,
      )
      .join("");

    body.querySelectorAll("button[data-inst]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const key = btn.dataset.inst,
          value = btn.dataset.value;
        this.setPlayerInstruction(player, key, value);
        body.querySelectorAll(`button[data-inst="${key}"]`).forEach((b) => {
          b.classList.toggle("active", b.dataset.value === value);
        });
      };
    });

    menu.style.display = "block";
    this._positionPopoverNearSlot(menu, player.id);
    this._installPopoverDismiss([menu]);
  }

  // Floating arrow-picker popover.
  _showArrowPopover(player) {
    const menu = document.getElementById("playerArrowMenu");
    const title = document.getElementById("playerArrowMenuTitle");
    const body = document.getElementById("playerArrowMenuBody");
    if (!menu || !body || !player) return;
    this._hideAllPlayerPopovers();

    if (!player.instructions)
      player.instructions = Team.defaultInstructions(player.position);
    title.textContent = `🎯 ${player.name} — Arrow`;

    const layout = [
      ["forward-left", "forward", "forward-right"],
      ["left", null, "right"],
      ["back-left", "back", "back-right"],
    ];
    const glyph = {
      "forward-left": "↖",
      forward: "↑",
      "forward-right": "↗",
      left: "←",
      right: "→",
      "back-left": "↙",
      back: "↓",
      "back-right": "↘",
    };
    const current = player.instructions?.arrow || null;
    body.innerHTML = `<div class="arrow-picker">${layout
      .flat()
      .map(
        (dir) => `
                        <button class="arrow-picker-cell${dir === current ? " active" : ""}${dir === null ? " clear" : ""}"
                                data-dir="${dir === null ? "" : dir}" type="button"
                                title="${dir === null ? "No arrow" : dir.replace("-", " ")}">
                            ${dir === null ? "×" : glyph[dir]}
                        </button>
                    `,
      )
      .join("")}</div>`;

    body.querySelectorAll(".arrow-picker-cell").forEach((cell) => {
      cell.onclick = (e) => {
        e.stopPropagation();
        const dir = cell.dataset.dir || null;
        this._setPlayerArrow(player, dir);
        body.querySelectorAll(".arrow-picker-cell").forEach((c) => {
          c.classList.toggle("active", (c.dataset.dir || null) === dir);
        });
      };
    });

    menu.style.display = "block";
    this._positionPopoverNearSlot(menu, player.id);
    this._installPopoverDismiss([menu]);
  }

  // Position a popover so it sits to the right of the player's slot (fallback: left),
  // with viewport clamping.
  _positionPopoverNearSlot(menuEl, playerId) {
    const slot = document.querySelector(
      `.fm-player-slot[data-player-id="${playerId}"]`,
    );
    if (!slot) return this._positionPopoverAt(menuEl, 60, 60);
    const sRect = slot.getBoundingClientRect();
    const mRect = menuEl.getBoundingClientRect();
    const gap = 8;
    let x = sRect.right + gap;
    let y = sRect.top;
    // If it would overflow right, place to the left of the slot
    if (x + mRect.width > window.innerWidth - 6)
      x = sRect.left - mRect.width - gap;
    this._positionPopoverAt(menuEl, x, y);
  }

  _positionPopoverAt(menuEl, x, y) {
    const rect = menuEl.getBoundingClientRect();
    const vw = window.innerWidth,
      vh = window.innerHeight;
    if (x + rect.width > vw - 6) x = vw - rect.width - 6;
    if (y + rect.height > vh - 6) y = vh - rect.height - 6;
    menuEl.style.left = `${Math.max(6, x)}px`;
    menuEl.style.top = `${Math.max(6, y)}px`;
  }

  // Single shared outside-click / Escape dismiss handler. `keepOpen` is the set of
  // popover elements that should NOT be closed by a click on them.
  _installPopoverDismiss(keepOpen) {
    this._removePopoverDismiss();
    this._popoverOutsideHandler = (ev) => {
      if (keepOpen.some((el) => el && el.contains(ev.target))) return;
      this._hideAllPlayerPopovers();
    };
    this._popoverKeyHandler = (ev) => {
      if (ev.key === "Escape") this._hideAllPlayerPopovers();
    };
    setTimeout(() => {
      document.addEventListener("click", this._popoverOutsideHandler);
      document.addEventListener("keydown", this._popoverKeyHandler);
    }, 0);
  }

  _removePopoverDismiss() {
    if (this._popoverOutsideHandler) {
      document.removeEventListener("click", this._popoverOutsideHandler);
      document.removeEventListener("keydown", this._popoverKeyHandler);
      this._popoverOutsideHandler = null;
      this._popoverKeyHandler = null;
    }
  }

  _hideAllPlayerPopovers() {
    ["playerContextMenu", "playerInstructionsMenu", "playerArrowMenu"].forEach(
      (id) => {
        const el = document.getElementById(id);
        if (el) el.style.display = "none";
      },
    );
    this._removePopoverDismiss();
  }

  // Backwards-compat shim: keep the old name working since renderManagementPanel calls it
  _hidePlayerContextMenu() {
    this._hideAllPlayerPopovers();
  }

  // ─── Drag and drop: substitution and on-pitch position adjustment ────────

  // Attach dragstart/dragover/drop/dragend handlers to a player slot or bench item.
  _bindSlotDrag(el, source /* 'xi' | 'bench' */) {
    el.addEventListener("dragstart", (e) => {
      const id = parseInt(el.dataset.playerId);
      // Capture the cursor's offset from the element's visual
      // centre at dragstart. At drop time we subtract this so
      // the card's centre ends up exactly where the drag ghost
      // was at release — instead of off by ½-card whenever the
      // user happens to click the corner of the slot. Without
      // this, drops feel "snapped" because every drop lands
      // at the cursor (~30-40 px from where the ghost was).
      const r = el.getBoundingClientRect();
      this._dndPayload = {
        id,
        source,
        offX: e.clientX - (r.left + r.width / 2),
        offY: e.clientY - (r.top + r.height / 2),
      };
      el.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(id));
      }
    });
    el.addEventListener("dragend", () => {
      el.classList.remove("dragging");
      document
        .querySelectorAll(".drop-target")
        .forEach((n) => n.classList.remove("drop-target"));
    });
    // This element is also a drop target — swap when another player is dropped onto it
    el.addEventListener("dragover", (e) => {
      if (!this._dndPayload) return;
      e.preventDefault();
      el.classList.add("drop-target");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drop-target"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove("drop-target");
      if (!this._dndPayload) return;
      const dstId = parseInt(el.dataset.playerId);
      const dst = source;
      this._handleDragDrop(this._dndPayload, { id: dstId, source: dst });
      this._dndPayload = null;
    });
  }

  // The pitch background itself is a drop zone — drop on empty grass to nudge
  // a starter's customPos, or to drop a bench player onto an empty area (becomes a sub
  // requires a target slot, so empty-pitch drops from bench are ignored).
  _bindPitchDropZone(pitchEl) {
    pitchEl.addEventListener("dragover", (e) => {
      if (!this._dndPayload) return;
      e.preventDefault();
      pitchEl.classList.add("drop-active");
    });
    pitchEl.addEventListener("dragleave", (e) => {
      if (e.target === pitchEl) pitchEl.classList.remove("drop-active");
    });
    pitchEl.addEventListener("drop", (e) => {
      pitchEl.classList.remove("drop-active");
      if (!this._dndPayload) return;
      // If the drop landed on a slot, the slot's own drop handler took it
      if (e.target.closest(".fm-player-slot")) return;
      if (this._dndPayload.source !== "xi") {
        this._dndPayload = null;
        return;
      }
      e.preventDefault();

      // Convert mouse position to pitch % coords. Subtract the
      // cursor-from-element-centre offset captured at dragstart
      // so the card's CENTRE lands where the drag ghost was at
      // release — feels natural instead of the previous half-
      // a-card mismatch that read as "snapping to a grid".
      const rect = pitchEl.getBoundingClientRect();
      const offX = this._dndPayload.offX || 0;
      const offY = this._dndPayload.offY || 0;
      const px = Math.max(
        2,
        Math.min(98, ((e.clientX - offX - rect.left) / rect.width) * 100),
      );
      const py = Math.max(
        4,
        Math.min(96, ((e.clientY - offY - rect.top) / rect.height) * 100),
      );
      this._adjustPlayerCustomPos(this._dndPayload.id, px, py);
      this._dndPayload = null;
    });
  }

  _bindBenchDropZone(benchEl) {
    benchEl.addEventListener("dragover", (e) => {
      if (!this._dndPayload) return;
      if (this._dndPayload.source !== "xi") return; // only XI→bench drops accepted on empty area
      e.preventDefault();
      benchEl.classList.add("drop-active");
    });
    benchEl.addEventListener("dragleave", (e) => {
      if (e.target === benchEl) benchEl.classList.remove("drop-active");
    });
    benchEl.addEventListener("drop", (e) => {
      benchEl.classList.remove("drop-active");
      if (!this._dndPayload) return;
      if (e.target.closest(".player-item")) return; // a specific bench item handled it
      // XI → empty bench area: requires a swap partner, so we just no-op
      this._dndPayload = null;
    });
  }

  // Dispatch a completed drag/drop to the right action.
  _handleDragDrop(src, dst) {
    if (!src || !dst || src.id === dst.id) return;

    // XI ↔ bench: substitute
    if (src.source !== dst.source) {
      const fromXI = src.source === "xi" ? src : dst;
      const toBench = src.source === "bench" ? src : dst;
      const xiPlayer = this.playerTeam.onField.find((p) => p.id === fromXI.id);
      const bnPlayer = this.playerTeam.bench.find((p) => p.id === toBench.id);
      if (!xiPlayer || !bnPlayer) return;
      this.selectedPlayerOut = xiPlayer;
      this.selectedPlayerIn = bnPlayer;
      if (this.isPreMatch || this.rules.canSubstitute("player")) {
        this.confirmSubstitution();
      } else {
        this.selectedPlayerOut = null;
        this.selectedPlayerIn = null;
        this._flashMgmtNotice(
          `Substitution limit reached (${this.rules.MAX_SUBS}/${this.rules.MAX_SUBS}).`,
        );
      }
      return;
    }

    // Bench ↔ bench: reorder within team.bench. The first
    // MAX_BENCH (9) entries are the named matchday subs and
    // the rest are Reserve — so swapping a reserve with a
    // bench entry promotes the reserve and demotes the
    // displaced bench player. Without this branch, dragging
    // a Reserve card onto a Bench card silently no-ops.
    if (src.source === "bench" && dst.source === "bench") {
      const arr = this.playerTeam?.bench;
      if (!Array.isArray(arr)) return;
      const a = arr.findIndex((p) => p.id === src.id);
      const b = arr.findIndex((p) => p.id === dst.id);
      if (a === -1 || b === -1 || a === b) return;
      [arr[a], arr[b]] = [arr[b], arr[a]];
      this.renderManagementPanel();
      this._savePlayerTeam();
      return;
    }

    // XI → XI: swap slots — but each slot's VISUAL position
    // stays put (the customPos belongs to the slot, not the
    // player). User intent: "I want B to play where A was".
    // Implementation: swap the player objects AND swap the
    // customPos values between them, so the player who lands
    // in slot a inherits whatever customPos slot a had.
    if (src.source === "xi" && dst.source === "xi") {
      const a = this.playerTeam.onField.findIndex((p) => p.id === src.id);
      const b = this.playerTeam.onField.findIndex((p) => p.id === dst.id);
      if (a === -1 || b === -1) return;
      const playerA = this.playerTeam.onField[a];
      const playerB = this.playerTeam.onField[b];
      // Capture each slot's customPos before swapping.
      const customA = playerA.customPos ? { ...playerA.customPos } : null;
      const customB = playerB.customPos ? { ...playerB.customPos } : null;
      // Swap players
      this.playerTeam.onField[a] = playerB;
      this.playerTeam.onField[b] = playerA;
      // Assign each player the OTHER's customPos so the cards
      // stay where they were on screen.
      const apply = (player, pos) => {
        if (pos) player.customPos = pos;
        else if (player.customPos) delete player.customPos;
        // Sync across bench/players refs.
        ["onField", "bench", "players"].forEach((k) => {
          const ref = this.playerTeam?.[k]?.find((pl) => pl.id === player.id);
          if (!ref || ref === player) return;
          if (pos) ref.customPos = { ...pos };
          else if (ref.customPos) delete ref.customPos;
        });
      };
      apply(playerA, customB);
      apply(playerB, customA);
      // Re-apply slot-expected positions — each player plays the new slot's role.
      this.playerTeam.assignSlotPositions(this.playerFormation);
      this._refreshMatchFlowPlayerInfo();
      this.renderManagementPanel();
      this._savePlayerTeam();
    }
  }

  // Clear the formation-slot-bound state a player accumulated while
  // in the Starting XI — their dragged customPos and per-match
  // instruction overrides (movement arrow, freeRole, etc.). Called
  // whenever a player leaves the XI (substituted off, demoted by
  // Auto-XI, sent off). The next time they're selected as a starter
  // they begin with defaults for their natural position.
  _clearStarterAdjustments(player) {
    if (!player) return;
    const id = player.id;
    const fresh = Team.defaultInstructions(
      player.naturalPosition || player.position,
    );
    ["onField", "bench", "players"].forEach((k) => {
      const ref = this.playerTeam?.[k]?.find((p) => p.id === id);
      if (!ref) return;
      if (ref.customPos) delete ref.customPos;
      ref.instructions = { ...fresh };
    });
  }

  // Persist the player team's current state. Used by every Formation
  // View mutation so navigating away can't lose adjustments. Cheap —
  // serialize + localStorage write — so no throttling is needed.
  _savePlayerTeam() {
    try {
      GameStorage?.savePlayerTeam?.(this.playerTeam.serialize());
    } catch (e) {}
  }

  // Update a player's customPos (free-form drag-within-pitch).
  // The caller (pitch drop zone) already clamps the mouse to pitch
  // bounds (2-98, 4-96), so we just snap to those — the previous
  // ±15-from-slot clamp made it impossible to drag e.g. a CM into
  // the CAM area, or a striker into a CF/SS pocket.
  _adjustPlayerCustomPos(playerId, newX, newY) {
    const p = this.playerTeam?.onField?.find((pl) => pl.id === playerId);
    if (!p) return;
    // Manual drag invalidates any in-progress By Score cycle.
    this._resetByScoreCycle();
    const cx = Math.max(2, Math.min(98, newX));
    const cy = Math.max(4, Math.min(96, newY));
    p.customPos = { x: cx, y: cy };
    // Keep on-field, bench, roster references in sync (instructions share too)
    ["onField", "bench", "players"].forEach((k) => {
      const ref = this.playerTeam?.[k]?.find((pl) => pl.id === playerId);
      if (ref && ref !== p) ref.customPos = { x: cx, y: cy };
    });
    this.renderFormationPitch();
    this._savePlayerTeam();
  }

  // Set the movement arrow direction on a player and refresh visuals.
  _setPlayerArrow(player, dir /* string or null */) {
    if (!player) return;
    if (!player.instructions)
      player.instructions = Team.defaultInstructions(player.position);
    player.instructions.arrow = dir;
    ["onField", "bench", "players"].forEach((k) => {
      const ref = this.playerTeam?.[k]?.find((pl) => pl.id === player.id);
      if (ref && ref !== player) {
        if (!ref.instructions)
          ref.instructions = Team.defaultInstructions(ref.position);
        ref.instructions.arrow = dir;
      }
    });
    this.renderFormationPitch();
    this._savePlayerTeam();
  }

  renderManagementPanel() {
    // The active panel scope (managementScreen's panel or the
    // clubhouse Tactic view's panel). Renderers below take this
    // as an argument so they don't depend on global IDs.
    const scope = this._getActiveMgmtScope();
    if (!scope) return;
    this._mgmtScope = scope;

    // Title + crest live in managementScreen's header (still by ID
    // since there's only one instance of those). The clubhouse
    // Tactic view has its own static "Tactics & XI" header, so we
    // only update mgmt-screen title when we're in that scope.
    // The score chip (mm-score-chip) carries live minute/subs/score
    // info — title stays clean.
    const mode = this._mgmtMode || (this.isPreMatch ? "kickoff" : "inMatch");
    if (mode !== "tactics") {
      const crestEl = document.getElementById("managementCrest");
      const titleEl = document.getElementById("managementTitle");
      if (crestEl && this.playerTeam) {
        crestEl.innerHTML = this.playerTeam.crestSVGSm;
      }
      if (titleEl) {
        titleEl.textContent = this.isPreMatch
          ? "⚽ PICK YOUR SQUAD ⚽"
          : this.playerTeam?.clubName || "⚽ MATCH MANAGEMENT ⚽";
      }
      this._renderMatchMgmtScoreChip(scope);
    } else {
      this._renderTacticNextMatchChip(scope);
    }

    // Re-renders implicitly close any open detail overlay or floating popover.
    const detailOverlay = scope.querySelector(".player-detail-overlay");
    if (detailOverlay) detailOverlay.style.display = "none";
    this._hideAllPlayerPopovers?.();

    // Primary action button — content depends on mode. Hidden in
    // 'tactics' since the clubhouse menu already lets you leave.
    if (typeof MgmtComponents !== "undefined") {
      if (mode === "kickoff") {
        // Mirror the Play Match gate via the shared
        // _validateMatchEligibility validator. Every
        // failing rule is surfaced as a persistent banner
        // sitting just above the kickoff button, so the
        // user can see what to fix without dismissing a
        // transient toast. The button itself is disabled
        // while any blocker remains.
        const errors = this._validateMatchEligibility?.() || [];
        this._renderKickoffBlockerBanner(scope, errors);
        MgmtComponents.setPrimaryAction(scope, {
          text: "▶ Kick Off Match",
          onClick: () => {
            const cur = this._validateMatchEligibility?.() || [];
            if (cur.length) {
              // Re-render in case the user resolved some
              // but not all issues since the last paint.
              this._renderKickoffBlockerBanner(scope, cur);
              const plain = cur[0].message.replace(/<[^>]+>/g, "");
              const extra = cur.length > 1 ? ` (+${cur.length - 1} more)` : "";
              this._flashMgmtNotice?.(`Can't kick off — ${plain}${extra}`);
              return;
            }
            this.startMatch();
          },
        });
        // Disable/dim the actual button when blocked. setPrimaryAction
        // doesn't expose a disabled flag, so we touch the DOM directly.
        const btn = scope.querySelector(".primary-action-btn");
        if (btn) {
          const blocked = errors.length > 0;
          btn.disabled = blocked;
          btn.style.opacity = blocked ? "0.55" : "";
          btn.style.cursor = blocked ? "not-allowed" : "";
          btn.title = blocked
            ? "Resolve the issues above before kicking off."
            : "";
        }
      } else if (mode === "inMatch") {
        this._renderKickoffBlockerBanner(scope, []);
        MgmtComponents.setPrimaryAction(scope, {
          text: "← Resume Match",
          onClick: () => this.closeManagement(),
        });
      } else {
        // tactics — clubhouse menu handles navigation
        this._renderKickoffBlockerBanner(scope, []);
        MgmtComponents.setPrimaryAction(scope, { visible: false });
      }
    }

    // Highlight selected formation button (within this scope only).
    if (this.playerFormation) {
      scope.querySelectorAll(".formation-btn").forEach((b) => {
        b.classList.toggle(
          "selected",
          b.dataset.formation === this.playerFormation,
        );
      });
    }

    // Auto-XI panel — hide during a live match (mid-match it would
    // bypass the sub quota). Visible at kickoff + in the Tactic view.
    const isLive = this.isRunning && !this.isPreMatch;
    const autoXIPanel = scope.querySelector('[data-section="auto-xi"]');
    if (autoXIPanel) autoXIPanel.style.display = isLive ? "none" : "";

    // Sync tactic button active states (within this scope only).
    // .tactic-btn[data-tactic]  → team tactic value
    // .tactic-btn[data-autosub] → auto-sub policy value
    scope.querySelectorAll(".tactic-btn[data-tactic]").forEach((b) => {
      b.classList.toggle(
        "active",
        this.tactics[b.dataset.tactic] === b.dataset.value,
      );
    });
    const autoSubs = this.tactics?.autoSubs || {};
    const autoSubDefaults = {
      onInjury: "on",
      onStamina: "off",
      onPerformance: "off",
    };
    scope.querySelectorAll(".tactic-btn[data-autosub]").forEach((b) => {
      const cur =
        autoSubs[b.dataset.autosub] ??
        autoSubDefaults[b.dataset.autosub] ??
        "off";
      b.classList.toggle("active", cur === b.dataset.value);
    });

    // Render formation pitch (right top)
    this.renderFormationPitch();

    // Render bench / player list (left column).
    //
    // FIFA Laws of the Game + the major federations cap a matchday
    // bench at 9 named subs (Premier League, Bundesliga). Modern
    // tournaments allow up to 12-15 — we use 9 as a conservative
    // default. Anything beyond is "Reserve" — they're on the books
    // but not in the matchday squad and never see the pitch on
    // a Match Management screen.
    //
    // Tactic (Clubhouse) mode: both sections visible so the user
    // can reorder players between bench + reserve before the
    // match starts.
    // Match Management mode (kickoff / inMatch): Reserve hidden;
    // only the 9 named subs are available to drag onto the pitch.
    const MAX_BENCH = 9;
    const benchList = scope.querySelector(".bench-list");
    if (benchList && this.playerTeam) {
      benchList.innerHTML = "";
      const all = this.playerTeam.bench || [];
      const bench = all.slice(0, MAX_BENCH);
      const reserve = all.slice(MAX_BENCH);
      const isTactic = mode === "tactics";

      const renderHead = (label) => {
        const head = document.createElement("div");
        head.className = "bench-section-head";
        head.textContent = label;
        benchList.appendChild(head);
      };
      const renderPlayers = (players, kind) => {
        players.forEach((player) => {
          const playerEl = this.createPlayerElement(player, false);
          playerEl.setAttribute("draggable", "true");
          if (kind === "reserve") playerEl.classList.add("reserve");
          playerEl.addEventListener("click", () => {
            const r = playerEl.getBoundingClientRect();
            this._showPlayerContextMenu(player, r.right, r.top);
          });
          this._bindSlotDrag(playerEl, "bench");
          benchList.appendChild(playerEl);
        });
      };

      renderHead(`Bench (${bench.length} / ${MAX_BENCH})`);
      if (bench.length) {
        renderPlayers(bench, "bench");
      } else {
        const empty = document.createElement("div");
        empty.className = "bench-empty";
        empty.textContent = "No substitutes named.";
        benchList.appendChild(empty);
      }

      if (isTactic && reserve.length) {
        renderHead(`Reserve (${reserve.length})`);
        renderPlayers(reserve, "reserve");
      }
      this._bindBenchDropZone(benchList);
    }
  }

  createPlayerElement(player, isOnField) {
    const div = document.createElement("div");
    // Suspended / injured players are visually "out" — disabled
    // for selection and rendered blurry. Booking from last match
    // is a soft warning (still selectable).
    const isSuspended = !!(
      player.suspension && player.suspension.matchesRemaining > 0
    );
    const isInjured = !!(player.injury && player.injury.daysRemaining > 0);
    const bookedLastGame = (player.lastMatchStats?.yellowCards || 0) > 0;
    const unavailable = isSuspended || isInjured;

    div.className = `player-item ${isOnField ? "onfield" : ""} ${unavailable ? "unavailable" : ""}`;
    div.dataset.playerId = player.id;
    if (unavailable) div.dataset.unavailable = "1";

    const avatarSVG = AvatarGenerator.createSVG(
      player.avatar,
      50,
      this._jerseyFor(player, this.playerTeam?.jerseyColor),
    );
    // Bench bar reads rolling condition — same as pitch slots.
    const stamPct = Math.max(
      0,
      Math.min(100, Math.round(player.condition ?? 100)),
    );
    const stamCol = this._staminaColor(stamPct);
    const moraleCol = this._moraleColor(player.morale);
    const moraleGl = this._moraleGlyph(player.morale);
    const moraleLb = this._moraleLabel(player.morale);

    // Status badges shown inline after the player's name.
    const statusBadges = [];
    if (isSuspended) {
      const m = player.suspension.matchesRemaining;
      statusBadges.push(
        `<span class="pi-stat pi-suspended" title="Suspended · ${m} match${m === 1 ? "" : "es"}">🟥</span>`,
      );
    }
    if (isInjured) {
      const d = player.injury.daysRemaining;
      const isMinorInjury = player.injury.severity === "minor";
      const cls = isMinorInjury ? "pi-injured pi-warn" : "pi-injured";
      const desc = player.injury.description
        ? " (" + player.injury.description + ")"
        : "";
      const tip = isMinorInjury
        ? `Carrying knock${desc} · ${d}d — still available`
        : `Injured${desc} · ${d}d remaining`;
      statusBadges.push(
        `<span class="pi-stat ${cls}" title="${tip}">🤕</span>`,
      );
    }
    if (bookedLastGame && !isSuspended) {
      statusBadges.push(
        `<span class="pi-stat pi-warn" title="Booked in last match — at risk of suspension">🟨</span>`,
      );
    }
    const statusHtml = statusBadges.length ? " " + statusBadges.join("") : "";

    div.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 10px; width: 100%;">
                        <div style="flex-shrink: 0;">
                            ${avatarSVG}
                        </div>
                        <div class="player-info" style="flex: 1;">
                            <div class="player-name">${player.flag ? player.flag + " " : ""}${player.name}${statusHtml}</div>
                            <div class="player-position">${player.nationality ? player.nationality + " · " : ""}${this._positionDisplay(player)} · <span style="font-weight:600;color:var(--c-text-1);">#${player.number}</span> <span class="morale-arrow" title="${moraleLb} form">${this._moraleArrowSVG(player.morale, 14)}</span></div>
                            <div class="stamina-bar" title="Stamina ${stamPct}%">
                                <div class="stamina-bar-fill" style="width:${stamPct}%;background:${stamCol};"></div>
                            </div>
                        </div>
                        <div class="player-number" style="color:${this._overallColor(this.calculateOverall(player))};">${this.calculateOverall(player)}</div>
                    </div>
                `;

    // Click handlers (single = sub, double = view details) are wired by the caller.
    return div;
  }

  // True for players who can't take part in the next match —
  // currently injured (above a minor knock) or suspended. This is
  // a match-eligibility rule, not an editing rule: Formation View
  // still lets managers drag, reorder, and swap unavailable players
  // while kickoff validation blocks an illegal XI.
  _isPlayerUnavailable(player) {
    if (!player) return false;
    if (
      player.injury &&
      player.injury.daysRemaining > 0 &&
      player.injury.severity !== "minor"
    )
      return true;
    if (player.suspension && player.suspension.matchesRemaining > 0)
      return true;
    return false;
  }

  selectPlayer(player, isOnField) {
    if (isOnField) {
      // Deselect if clicking the same player
      if (this.selectedPlayerOut?.id === player.id) {
        this.selectedPlayerOut = null;
      } else {
        this.selectedPlayerOut = player;
      }
    } else {
      if (this.selectedPlayerIn?.id === player.id) {
        this.selectedPlayerIn = null;
      } else {
        this.selectedPlayerIn = player;
      }
    }

    this.updateSelectionUI();

    // Auto-confirm: as soon as both a starting XI player and a bench player
    // are selected (either order), swap them immediately.
    if (this.selectedPlayerOut && this.selectedPlayerIn) {
      const allowed = this.isPreMatch || this.rules.canSubstitute("player");
      if (allowed) this.confirmSubstitution();
    }
  }

  updateSelectionUI() {
    document.querySelectorAll(".player-item, .fm-player-slot").forEach((el) => {
      el.classList.remove("selected");
    });

    // Both the Match Management screen and the Clubhouse Tactic
    // view render their own .player-item / .fm-player-slot trees
    // with overlapping data-player-id values. Use querySelectorAll
    // and a class-scoped selector so every matching instance gets
    // the highlight (only one tree is visible at a time anyway,
    // and .ch-squad-row uses its own .selected semantic — we
    // explicitly exclude it).
    const markSelected = (id) => {
      document
        .querySelectorAll(
          `.player-item[data-player-id="${id}"], .fm-player-slot[data-player-id="${id}"]`,
        )
        .forEach((el) => el.classList.add("selected"));
    };

    if (this.selectedPlayerOut) markSelected(this.selectedPlayerOut.id);
    if (this.selectedPlayerIn) markSelected(this.selectedPlayerIn.id);

    // Info bar + Confirm button were removed — selection is purely visual now
    // (auto-confirm swaps as soon as both ends are picked).
  }

  confirmSubstitution() {
    if (!this.selectedPlayerOut || !this.selectedPlayerIn) return;
    // Manual bench/XI swap invalidates any in-progress By Score cycle.
    this._resetByScoreCycle();

    // During a live match, enforce the substitution quota
    if (!this.isPreMatch && !this.rules.canSubstitute("player")) return;

    const outIndex = this.playerTeam.onField.findIndex(
      (p) => p.id === this.selectedPlayerOut.id,
    );
    if (outIndex === -1) {
      // Player is no longer on field (e.g. sent off between opening panel and confirming)
      this.selectedPlayerOut = null;
      this.selectedPlayerIn = null;
      this.updateSelectionUI();
      return;
    }

    // Preserve the slot's customPos — the incoming player slots
    // into the EXACT same visual position the outgoing player
    // held, so any drag-to-CAM-type repositioning the user did
    // earlier survives the substitution.
    const slotCustomPos = this.selectedPlayerOut.customPos
      ? { ...this.selectedPlayerOut.customPos }
      : null;

    this.playerTeam.onField[outIndex] = {
      ...this.selectedPlayerIn,
      isOnField: true,
    };
    if (slotCustomPos) {
      this.playerTeam.onField[outIndex].customPos = slotCustomPos;
    } else if (this.playerTeam.onField[outIndex].customPos) {
      // Incoming player happened to carry a customPos from a
      // prior stint — it doesn't apply in this new slot.
      delete this.playerTeam.onField[outIndex].customPos;
    }

    const inIndex = this.playerTeam.bench.findIndex(
      (p) => p.id === this.selectedPlayerIn.id,
    );
    if (inIndex !== -1) this.playerTeam.bench[inIndex] = this.selectedPlayerOut;

    // Sync customPos across all references for the incoming player.
    // The outgoing player gets a full reset (customPos + instructions)
    // via _clearStarterAdjustments below — formation-slot-bound state
    // doesn't survive being benched.
    const incomingId = this.selectedPlayerIn.id;
    ["onField", "bench", "players"].forEach((k) => {
      const refIn = this.playerTeam?.[k]?.find((pl) => pl.id === incomingId);
      if (refIn) {
        if (slotCustomPos) refIn.customPos = { ...slotCustomPos };
        else if (refIn.customPos) delete refIn.customPos;
      }
    });
    this._clearStarterAdjustments(this.selectedPlayerOut);

    // Reset the outgoing player back to their natural position label, and force the
    // incoming player into the slot's expected role (with efficiency penalty if they
    // don't naturally fit).
    this.selectedPlayerOut.position =
      this.selectedPlayerOut.naturalPosition || this.selectedPlayerOut.position;
    this.playerTeam.assignSlotPositions(this.playerFormation);
    if (this.isPreMatch && this._isPlayerUnavailable(this.playerTeam.onField[outIndex])) {
      this._flashMgmtNotice?.(
        "Player moved into XI, but they are unavailable for kickoff.",
      );
    }

    if (!this.isPreMatch) {
      const minute = this.rules.getMatchMinute(this.timeRemaining);
      this.rules.recordSub("player");
      this.substitutions.push({
        team: "player",
        playerOut: this.selectedPlayerOut.name,
        playerIn: this.selectedPlayerIn.name,
        time: `${minute}'`,
      });
      this.addEvent(
        `🔄 Sub (${minute}'): <b class="ev-name">${this.selectedPlayerOut.name}</b> off, <b class="ev-name">${this.selectedPlayerIn.name}</b> on!`,
        "tackle",
        "player",
        "medium",
      );
      // Track minutes played for both sides of the swap.
      this._statSubOff(this.selectedPlayerOut);
      this._statSubOn(this.selectedPlayerIn);
      this._renderSubsStrip?.(); // instant chip update
    }

    this.selectedPlayerOut = null;
    this.selectedPlayerIn = null;

    // Sub changed who's on the pitch → refresh MatchFlow's id→player map so
    // the new player's instructions drive their movement.
    this._refreshMatchFlowPlayerInfo();

    // Persist the new lineup so navigating away can't lose the sub.
    this._savePlayerTeam();

    // Re-render in place — don't auto-close mid-match so the user can chain
    // more subs / tweak tactics without re-opening the panel each time.
    this.renderManagementPanel();
  }

  showCelebration(scorer, team) {
    const celebrationScreen = document.getElementById("celebrationScreen");
    const scoringTeam = team === "player" ? this.playerTeam : this.cpuTeam;
    const goalScorer = scorer;

    // Banner info
    document.getElementById("celPlayerName").textContent =
      this.playerTeam.clubName;
    document.getElementById("celScoreLine").textContent =
      `${this.playerScore} - ${this.cpuScore}`;
    document.getElementById("celCpuName").textContent = this.cpuTeam.clubName;

    // Scorer figure
    const scorerWrap = document.getElementById("celScorerWrap");
    scorerWrap.innerHTML = "";
    if (goalScorer) {
      const fig = document.createElement("div");
      fig.className = "cel-scorer-fig";
      fig.innerHTML = AvatarGenerator.createSVG(
        goalScorer.avatar,
        110,
        scoringTeam.jerseyColor,
      );
      const lbl = document.createElement("div");
      lbl.className = "cel-scorer-name";
      lbl.textContent =
        (goalScorer.flag ? goalScorer.flag + " " : "") + goalScorer.name;
      scorerWrap.appendChild(fig);
      scorerWrap.appendChild(lbl);
    }

    // Teammates (3 from scoring team, split 2 left / 1 right)
    const matesLeft = document.getElementById("celMatesLeft");
    const matesRight = document.getElementById("celMatesRight");
    matesLeft.innerHTML = "";
    matesRight.innerHTML = "";

    const mates = scoringTeam.onField
      .filter((p) => !goalScorer || p.id !== goalScorer.id)
      .sort(() => 0.5 - Math.random())
      .slice(0, 3);

    mates.forEach((m, i) => {
      const d = document.createElement("div");
      d.className = "cel-mate";
      d.style.animationDelay = i * 0.18 + "s";
      d.innerHTML = AvatarGenerator.createSVG(
        m.avatar,
        72,
        scoringTeam.jerseyColor,
      );
      (i < 2 ? matesLeft : matesRight).appendChild(d);
    });

    celebrationScreen.style.display = "block";
    this.isPaused = true;
    this._runConfetti();

    setTimeout(() => {
      this._stopConfetti();
      celebrationScreen.style.display = "none";
      // Don't resume if the user opened the Management Panel during the celebration.
      if (!this._managementOpen) this.isPaused = false;
    }, 5000);
  }

  _runConfetti() {
    const canvas = document.getElementById("celCanvas");
    if (!canvas) return;
    canvas.width = canvas.offsetWidth || window.innerWidth;
    canvas.height = canvas.offsetHeight || window.innerHeight;
    const ctx = canvas.getContext("2d");
    const COLORS = [
      "#FFD700",
      "#FF4444",
      "#44AAFF",
      "#44FF88",
      "#FF88CC",
      "#FF8800",
      "#FFFFFF",
    ];
    const pieces = Array.from({ length: 120 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * -canvas.height,
      w: 6 + Math.random() * 8,
      h: 4 + Math.random() * 6,
      r: Math.random() * Math.PI * 2,
      dr: (Math.random() - 0.5) * 0.18,
      vx: (Math.random() - 0.5) * 2.4,
      vy: 2.8 + Math.random() * 3.2,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      circle: Math.random() > 0.6,
    }));
    let alive = true;
    this._confettiStop = () => {
      alive = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
    const tick = () => {
      if (!alive) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.dr;
        if (p.y > canvas.height) {
          p.y = -p.h;
          p.x = Math.random() * canvas.width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = 0.88;
        if (p.circle) {
          ctx.beginPath();
          ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _stopConfetti() {
    if (this._confettiStop) {
      this._confettiStop();
      this._confettiStop = null;
    }
  }

  endMatch() {
    this.isRunning = false;
    if (this.matchFlow) {
      this.matchFlow.stop();
      this.matchFlow = null;
    }
    document.getElementById("stats").style.display = "grid";
    // pauseBtn + endBtn were removed from the match view in favour of
    // the header Pause control. Lookups stay optional so old DOM (if
    // any caller re-injects it) still works.
    document.getElementById("pauseBtn")?.style?.setProperty("display", "none");
    document.getElementById("endBtn")?.style?.setProperty("display", "block");
    this._refreshTopMenuState();

    this._finalizePlayerStats(); // close minute counters for everyone still on
    this._computeAllRatings(); // 1.0–10.0 rating for every featured player
    this._applyMatchResultMorale();
    this._logInMatchEventsToHistory(); // injuries + red cards into Bulletin History
    // Snapshot the finished match into a typed Match container.
    // Consumers (result screen, history, A/B comparison) read from
    // here for stable symmetric naming. The simulator's own fields
    // (this.stats, player.stats) are left untouched for backwards
    // compatibility with existing UI code that reads them directly.
    if (typeof Match !== "undefined" && Match.fromSimulator) {
      this.match = Match.fromSimulator(this, { engine: "Live" });
    }
    // Swap the canonical playerTeam back in (it's been sitting
    // untouched since kickoff). Match-day tweaks were all made
    // on the clone and are dropped here. Career stats / injuries
    // / morale / suspension carry across via _exitMatch's copy.
    this._exitMatch();
    this.audio?.whistle(false); // long full-time whistle

    // ── Persist the result + the updated player team ───────────────
    if (typeof GameStorage !== "undefined") {
      try {
        // Snapshot every player who featured (minutesPlayed > 0) for
        // the saved history entry, so the Match History detail view
        // can render line-ups + ratings without needing the full
        // team objects.
        const snapTeam = (teamObj) => {
          if (!teamObj) return null;
          const lineup = (teamObj.players || [])
            .filter((p) => p.stats?.minutesPlayed > 0)
            .map((p) => ({
              name: p.name,
              position: p.position,
              number: p.number,
              rating: p.stats?.rating || 0,
              minutes: Math.round(p.stats?.minutesPlayed || 0),
              goals: p.stats?.goalsScored || 0,
              assists: p.stats?.assistsGiven || 0,
              shots: p.stats?.shots || 0,
              shotsOnTarget: p.stats?.shotsOnTarget || 0,
              passes: p.stats?.passes || 0,
              passesCompleted: p.stats?.passesCompleted || 0,
              tackles: p.stats?.tackles || 0,
              tacklesAttempted: p.stats?.tacklesAttempted || 0,
              dribbles: p.stats?.dribblesPast || p.stats?.dribbles || 0,
              dribblesAttempted: p.stats?.dribblesAttempted || 0,
              fouls: p.stats?.fouls || 0,
              foulsSuffered: p.stats?.foulsSuffered || 0,
              yellowCards: p.stats?.yellowCards || 0,
              redCards: p.stats?.redCards || 0,
              // Tier 3 — full CM 03/04 set
              saves: p.stats?.saves || 0,
              crosses: p.stats?.crosses || 0,
              crossesCompleted: p.stats?.crossesCompleted || 0,
              interceptions: p.stats?.interceptions || 0,
              clearances: p.stats?.clearances || 0,
              aerialDuelsWon: p.stats?.aerialDuelsWon || 0,
              keyPasses: p.stats?.keyPasses || 0,
              freeKicksTaken: p.stats?.freeKicksTaken || 0,
              cornersTaken: p.stats?.cornersTaken || 0,
              distanceCovered:
                Math.round((p.stats?.distanceCovered || 0) * 10) / 10,
            }))
            .sort((a, b) => b.rating - a.rating);
          return {
            clubName: teamObj.clubName,
            jerseyColor: teamObj.jerseyColor,
            lineup,
          };
        };

        GameStorage.appendHistory({
          playerTeam: this.playerTeam?.clubName,
          cpuTeam: this.cpuTeam?.clubName,
          playerScore: this.playerScore,
          cpuScore: this.cpuScore,
          playerFormation: this.playerFormation,
          cpuFormation: this.cpuFormation,
          goals: (this.goals || []).map((g) => ({
            team: g.team,
            scorer: g.scorer,
            assister: g.assister,
            minute: parseInt(g.time, 10),
          })),
          cards: {
            player: (this.cardData?.player || []).slice(),
            cpu: (this.cardData?.cpu || []).slice(),
          },
          substitutions: (this.substitutions || []).slice(),
          teamStats: { ...this.stats },
          playerLineup: snapTeam(this.playerTeam),
          cpuLineup: snapTeam(this.cpuTeam),
        });
        if (this.playerTeam) {
          // Carry per-match goals/assists onto each player's
          // career counter (top-level p.goals/p.assists) before
          // saving, since live-match increments target the
          // shallow onField copies, not the canonical roster.
          this._mergeMatchStatsIntoCareer(this.playerTeam);
          GameStorage.savePlayerTeam(this.playerTeam.serialize());
        }
        // Re-persist the (restored) Clubhouse tactic so any
        // mid-match writes that happened at the time of the
        // change (lines around setTactic / selectFormation)
        // are overwritten with the pre-match defaults.
        GameStorage.saveTactics(this.tactics, this.playerFormation);
        if (this.cpuTeam) {
          this._mergeMatchStatsIntoCareer(this.cpuTeam);
        }
        // Persist the league so the CPU club's roster (now with
        // updated per-player career goals/assists from this match)
        // is available to the next render of the leaderboard.
        const league = GameStorage.loadLeague?.();
        if (Array.isArray(league)) GameStorage.saveLeague(league);
      } catch (e) {
        console.warn("endMatch: persist failed", e?.message);
      }
    }

    this._inMatch = false; // clubhouse access restored
    this.switchScreen("resultScreen");
    this.displayResult();
  }

  // Render the two per-team performance columns on the result screen.
  _renderPlayerPerformanceTable() {
    const section = document.getElementById("playerStatsSection");
    if (!section) return;
    // Reuse the same full-stat grid as the in-match Performance
    // tabs — single source of truth, same column set, same
    // colours, same Starting XI / Substitutes divider.
    this._renderTeamStatsGrid(
      "resultStatsHome",
      this.playerTeam,
      this.cpuScore || 0,
    );
    this._renderTeamStatsGrid(
      "resultStatsAway",
      this.cpuTeam,
      this.playerScore || 0,
    );
    this._renderResultEventList();
    this._wireResultTabs();
    section.style.display = "block";
  }

  // Render the captured commentary feed onto the Events tab.
  // Pulled from `this.eventLog` (populated by every `addEvent`
  // call during the match). Each row carries the minute + the
  // original event HTML so links / formatting survive.
  _renderResultEventList() {
    const list = document.getElementById("resultEventList");
    if (!list) return;
    const log = this.eventLog || [];
    if (!log.length) {
      list.innerHTML = `<div class="event event-pri-low" style="color:#888;">No events captured.</div>`;
      return;
    }
    list.innerHTML = log
      .map((ev) => {
        const min =
          ev.minute != null
            ? `<span class="event-minute">${ev.minute}'</span>`
            : "";
        // Per-team tint matching the live commentary feed.
        let style = "";
        const colorOf = (t) =>
          t === "player"
            ? this.playerTeam?.jerseyColor
            : t === "cpu"
              ? this.cpuTeam?.jerseyColor
              : null;
        const c = colorOf(ev.team);
        if (c) {
          const r = parseInt(c.slice(1, 3), 16),
            g = parseInt(c.slice(3, 5), 16),
            b = parseInt(c.slice(5, 7), 16);
          style = ` style="background:rgba(${r},${g},${b},0.15);border-left-color:rgba(${r},${g},${b},0.75);"`;
        }
        return `<div class="event ${ev.type} event-pri-${ev.priority}"${style}>${min}${ev.message}</div>`;
      })
      .join("");
  }

  // Wire the Performance / Events tab toggle on the result screen.
  // Idempotent — safe to call on every endMatch render.
  _wireResultTabs() {
    const tabs = document.querySelectorAll("#resultTabs .result-tab");
    if (!tabs.length) return;
    tabs.forEach((btn) => {
      if (btn._resultTabWired) return;
      btn._resultTabWired = true;
      btn.addEventListener("click", () => {
        const name = btn.dataset.resultTab;
        document
          .querySelectorAll("#resultTabs .result-tab")
          .forEach((b) =>
            b.classList.toggle("active", b.dataset.resultTab === name),
          );
        document.querySelectorAll(".result-tab-pane").forEach((p) => {
          const show = p.dataset.resultTabPane === name;
          p.style.display = show ? "" : "none";
          p.classList.toggle("active", show);
        });
      });
    });
  }

  displayResult() {
    // Team crests + score
    const teamsEl = document.getElementById("resultTeamsDisplay");
    if (teamsEl && this.playerTeam && this.cpuTeam) {
      teamsEl.innerHTML = `
                        <div class="result-team">
                            ${this.playerTeam.crestSVG}
                            <div class="result-team-name">${this.playerTeam.clubName}</div>
                        </div>
                        <div class="result-score-display">${this.playerScore} - ${this.cpuScore}</div>
                        <div class="result-team">
                            ${this.cpuTeam.crestSVG}
                            <div class="result-team-name">${this.cpuTeam.clubName}</div>
                        </div>
                    `;
    }

    const resultEl = document.getElementById("resultMessage");
    let resultClass, message;

    if (this.playerScore > this.cpuScore) {
      resultClass = "win";
      message = "🎉 Victory!";
    } else if (this.playerScore < this.cpuScore) {
      resultClass = "loss";
      message = "😢 Defeat!";
    } else {
      resultClass = "draw";
      message = "🤝 Draw!";
    }

    resultEl.className = `result-message ${resultClass}`;
    resultEl.textContent = message;

    document.getElementById("finalPlayerScore").textContent = this.playerScore;
    document.getElementById("finalCpuScore").textContent = this.cpuScore;
    document.getElementById("finalPlayerShots").textContent =
      this.stats.playerShots;
    document.getElementById("finalCpuShots").textContent = this.stats.cpuShots;
    document.getElementById("finalPlayerPoss").textContent = Math.round(
      this.stats.playerPossession,
    );
    document.getElementById("finalCpuPoss").textContent = Math.round(
      this.stats.cpuPossession,
    );
    document.getElementById("finalPlayerPasses").textContent =
      this.stats.playerPasses;
    document.getElementById("finalCpuPasses").textContent =
      this.stats.cpuPasses;

    // Display goals
    if (this.goals.length > 0) {
      const goalsList = document.getElementById("goalsList");
      goalsList.innerHTML = "";

      this.goals.forEach((goal) => {
        const goalEl = document.createElement("div");
        goalEl.style.cssText =
          "padding: 10px; margin-bottom: 7px; background: rgba(74,222,128,0.08); border-radius: 5px; font-size: 13px; border-left: 3px solid #4ADE80; color: #EEF3EE;";

        const team = goal.team === "player" ? "👤 You" : "🤖 CPU";
        const assistText = goal.assister ? ` (assist: ${goal.assister})` : "";
        goalEl.innerHTML = `<strong style="color:#FFD700">${team}</strong> - ${goal.scorer}${assistText} <span style="float: right; color: #90ADA0;">${goal.time}'</span>`;

        goalsList.appendChild(goalEl);
      });

      document.getElementById("goalsSection").style.display = "block";
    }

    // Display substitutions
    if (this.substitutions.length > 0) {
      const subsList = document.getElementById("substitutionsList");
      subsList.innerHTML = "";

      this.substitutions.forEach((sub) => {
        const subEl = document.createElement("div");
        subEl.style.cssText =
          "padding: 10px; margin-bottom: 7px; background: rgba(68,153,255,0.08); border-radius: 5px; font-size: 13px; border-left: 3px solid #4499FF; color: #EEF3EE;";

        const team = sub.team === "player" ? "👤 You" : "🤖 CPU";
        subEl.innerHTML = `<strong style="color:#FFD700">${team}</strong> - ${sub.playerOut} <span style="color:#FF4444;">→ off</span>, ${sub.playerIn} <span style="color:#4ADE80;">→ on</span> <span style="float: right; color: #90ADA0;">${sub.time}'</span>`;

        subsList.appendChild(subEl);
      });

      document.getElementById("substitutionsSection").style.display = "block";
    }

    // Display cards
    const allCards = [
      ...(this.cardData.player || []),
      ...(this.cardData.cpu || []),
    ];
    if (allCards.length > 0) {
      const cardsList = document.getElementById("cardsList");
      cardsList.innerHTML = "";

      this.cardData.player.forEach((card) => {
        const cardEl = document.createElement("div");
        cardEl.style.cssText =
          "padding: 10px; margin-bottom: 7px; background: rgba(255,153,0,0.08); border-radius: 5px; font-size: 13px; border-left: 3px solid #FF9900; color: #EEF3EE;";

        const cardIcon = card.type === "red" ? "🔴" : "🟡";
        const cardType = card.type === "red" ? "RED CARD" : "YELLOW CARD";
        cardEl.innerHTML = `<strong style="color:#FFD700">👤 You</strong> - ${cardIcon} ${cardType} to ${card.player}`;

        cardsList.appendChild(cardEl);
      });

      this.cardData.cpu.forEach((card) => {
        const cardEl = document.createElement("div");
        cardEl.style.cssText =
          "padding: 10px; margin-bottom: 7px; background: rgba(255,153,0,0.08); border-radius: 5px; font-size: 13px; border-left: 3px solid #FF9900; color: #EEF3EE;";

        const cardIcon = card.type === "red" ? "🔴" : "🟡";
        const cardType = card.type === "red" ? "RED CARD" : "YELLOW CARD";
        cardEl.innerHTML = `<strong style="color:#FFD700">🤖 CPU</strong> - ${cardIcon} ${cardType} to ${card.player}`;

        cardsList.appendChild(cardEl);
      });

      document.getElementById("cardsSection").style.display = "block";
    }

    // Per-player performance table — minutes / shots / passes / dribbles / duels
    this._renderPlayerPerformanceTable();
  }

  reset() {
    if (this.matchFlow) {
      this.matchFlow.stop();
      this.matchFlow = null;
    }
    this.isPreMatch = true;
    this.playerFormation = "442";
    this.cpuFormation = null;
    // "Play again" should keep the career squad + tactics if persisted.
    // resetCareer() wipes that storage so this falls back to fresh generation.
    const savedTactics =
      typeof GameStorage !== "undefined" ? GameStorage.loadTactics() : null;
    if (savedTactics?.formation) this.playerFormation = savedTactics.formation;
    const savedTeam =
      typeof GameStorage !== "undefined" ? GameStorage.loadPlayerTeam() : null;
    if (
      savedTeam &&
      Array.isArray(savedTeam.players) &&
      savedTeam.players.length
    ) {
      this.playerTeam = new Team("You", null, savedTeam);
      try {
        GameStorage.savePlayerTeam(this.playerTeam.serialize());
      } catch (e) {}
    } else {
      this.playerTeam = new Team("You");
    }
    // Honor the saved Clubhouse-Tactic lineup so the post-match
    // pitch re-loads with the user's chosen XI, not setupSquad's
    // greedy auto-pick. Falls back to greedy when no lineup is
    // stored (fresh save, legacy data).
    if (
      savedTeam?.lineup &&
      Array.isArray(savedTeam.lineup) &&
      savedTeam.lineup.length
    ) {
      this.playerTeam.setupSquadWithLineup(
        this.playerFormation,
        savedTeam.lineup,
      );
    } else {
      this.playerTeam.setupSquad(this.playerFormation);
    }
    this.cpuTeam = null;
    this.playerScore = 0;
    this.cpuScore = 0;
    this.timeRemaining = 60;
    this.isRunning = false;
    this.isPaused = false;
    this.selectedPlayerOut = null;
    this.selectedPlayerIn = null;
    this.goals = [];
    this.substitutions = [];
    this.cardData = { player: [], cpu: [] };
    this.teamInstruction = "neutral";
    this._cpuLastFormationChangeMinute = 0;
    this.tactics = {
      mentality: "normal",
      closingDown: "standard",
      tackling: "normal",
      passing: "mixed",
      marking: "zonal",
      timeWasting: "mixed",
      counterAttack: "no",
      autoSubs: { onInjury: "on", onStamina: "off", onPerformance: "off" },
    };
    if (savedTactics?.tactics)
      this.tactics = { ...this.tactics, ...savedTactics.tactics };
    this.momentum = 50;
    this._attackPhase = null;
    this._attackTeam = null;
    this._phaseTicks = 0;
    this.rules.reset();
    this.stats = {
      playerShots: 0,
      cpuShots: 0,
      playerShotsOnTarget: 0,
      cpuShotsOnTarget: 0,
      playerTackles: 0,
      cpuTackles: 0,
      playerPasses: 0,
      cpuPasses: 0,
      playerPassesCompleted: 0,
      cpuPassesCompleted: 0,
      playerCorners: 0,
      cpuCorners: 0,
      playerFouls: 0,
      cpuFouls: 0,
      playerOffsides: 0,
      cpuOffsides: 0,
      playerFreeKicks: 0,
      cpuFreeKicks: 0,
      playerPossession: 50,
      cpuPossession: 50,
    };

    // pauseBtn + endBtn were removed from the match view; optional-chained.
    document.getElementById("pauseBtn")?.style?.setProperty("display", "block");
    const pb = document.getElementById("pauseBtn");
    if (pb) pb.textContent = "Pause";
    document.getElementById("manageBtn").style.display = "none";
    document.getElementById("endBtn")?.style?.setProperty("display", "none");
    document.getElementById("stats").style.display = "none";
    document.getElementById("eventsLog").innerHTML =
      '<div class="event pass">⚪ Match started! Possession: 50-50</div>';
    // Reset tactic buttons to defaults
    document
      .querySelectorAll(".tactic-btn")
      .forEach((b) => b.classList.remove("active"));
    [
      ["mentality", "normal"],
      ["closingDown", "standard"],
      ["tackling", "normal"],
      ["passing", "mixed"],
    ].forEach(([k, v]) => {
      const btn = document.querySelector(
        `.tactic-btn[data-tactic="${k}"][data-value="${v}"]`,
      );
      if (btn) btn.classList.add("active");
    });

    this._openTacticsView();
  }

  // Wipes the saved manager profile, player team, tactics, and match
  // history — does NOT touch settings (mute / volume / speed) — then
  // resets the simulator with a freshly-generated squad and sends
  // the user back to the onboarding step 1. Callable from console:
  //   game.resetCareer()
  resetCareer() {
    if (typeof GameStorage !== "undefined") {
      GameStorage.resetCareer(); // wipes manager + team + tactics + history
    }
    this._inMatch = false; // clear the in-match guard
    this.reset();
    this._refreshManagerLabel(); // title falls back to generic label
    this._refreshDateLabel(); // and the date chip
    this._showOnboarding(); // back to step 1 (choose manager name)
    console.log("Career reset — onboarding shown.");
  }
}

function bootstrapSimulator() {
  console.log("Initializing Football Simulator...");
  try {
    window.game = new FootballSimulator();
    console.log("Football Simulator initialized successfully");
    console.log("Game object available at window.game");
    document.body.style.opacity = "1"; // Ensure page is visible
  } catch (error) {
    console.error("Error initializing Football Simulator:", error);
    console.error("Stack:", error.stack);
    alert(
      "FATAL ERROR during initialization:\n\n" +
        error.message +
        "\n\nCheck browser console (F12) for more details.",
    );
    document.body.innerHTML =
      '<div style="padding: 20px; font-family: monospace; color: red;"><h1>Game Initialization Failed</h1><p>Error: ' +
      error.message +
      "</p><p>Stack: " +
      error.stack +
      "</p></div>";
  }
}

// Wait for screens/<name>.html partials to inject into the page before
// querying DOM nodes inside them. The loader (screens/screen-loader.js)
// exposes window.__screensReady (a Promise) and dispatches 'screensReady'.
// If the loader is absent (e.g. someone opened the page without it),
// bootstrap immediately as the legacy path.
if (window.__screensReady && typeof window.__screensReady.then === "function") {
  window.__screensReady.then(bootstrapSimulator, () => {
    /* loader already showed the error */
  });
} else {
  bootstrapSimulator();
}
