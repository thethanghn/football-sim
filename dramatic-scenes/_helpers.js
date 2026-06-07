/**
 * DramaticScenes namespace + shared building blocks used across scene files.
 *
 * Each scene file in this folder attaches a single function to `window.DramaticScenes`,
 * keyed by the kind passed to `DramaticOverlay.play(kind, payload)`.
 *
 * Loaded by football-sim.html before any individual scene file — the scenes
 * reference `DramaticScenes._flashAndRings`, `_figure`, and `_avatarDataUri`.
 */
window.DramaticScenes = window.DramaticScenes || {};

(function (NS) {

    // Stable small-int hash for variation seeds (figure flip / lean,
    // staff stance, etc.). Accepts anything — under v2 player.id is an
    // 8-char base36 string, so the old `(id | 0)` trick coerced every
    // id to 0 and made every figure share the same flip + lean. This
    // hash gives each distinct value its own bucket.
    NS._stableIntSeed = function (val) {
        if (val == null) return 0;
        if (typeof val === 'number' && Number.isFinite(val)) return Math.abs(val | 0);
        const str = String(val);
        let h = 2166136261 >>> 0; // FNV-1a 32-bit offset basis
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0; // FNV prime
        }
        return h >>> 0; // unsigned 32-bit
    };

    // Full-screen rect that fades in to a target opacity. Used as the backdrop
    // for the text-driven scenes (red card, disallowed, penalty, injury) so the
    // foreground text + glyphs pop against a uniform wash.
    NS._dimBackdrop = function (draw, { color = '#000', opacity = 0.45, fadeMs = 200 } = {}) {
        const dim = draw.rect(100, 100).fill(color).opacity(0);
        dim.animate(fadeMs).opacity(opacity);
        return dim;
    };

    // Returns a group containing a rounded dark "name badge" — a high-contrast
    // pill behind bold white text. Used by the player-name sub-lines in red
    // card / injury / penalty scenes so the name reads cleanly on top of dim
    // overlays or pitch backdrops.
    //
    // Width is approximated from character count; tweak `charWidth` if a custom
    // font is needed. Returns the group so the caller can fade / animate it.
    NS._nameBadge = function (parent, text, cx, cy, opts = {}) {
        const o = {
            fontSize:    4.5,
            textColor:   '#FFFFFF',
            bgColor:     'rgba(0,0,0,0.82)',
            borderColor: '#FFD700',
            borderWidth: 0.35,
            padding:     1.8,
            charWidth:   0.55,
            ...opts,
        };
        const w = Math.max(8, text.length * o.fontSize * o.charWidth + o.padding * 2);
        const h = o.fontSize + o.padding * 1.5;

        const badge = parent.group();
        badge.rect(w, h).fill(o.bgColor).stroke({ color: o.borderColor, width: o.borderWidth })
            .radius(1.2).center(cx, cy);
        badge.text(text)
            .font({ family: 'Arial', size: o.fontSize, weight: 'bold' })
            .fill(o.textColor)
            .center(cx, cy);
        return badge;
    };

    NS._teamBadge = function (parent, payload, cx, cy, opts = {}) {
        if (!payload?.teamName) return null;
        return NS._nameBadge(parent, payload.teamName, cx, cy, {
            fontSize: 4,
            borderColor: payload.teamColor || '#777777',
            borderWidth: 0.45,
            bgColor: 'rgba(0,0,0,0.72)',
            ...opts,
        });
    };

    // Full-screen white flash that fades out, plus three staggered expanding rings.
    // Used by the goal, free-kick, and kick-off scenes for a high-energy opening beat.
    NS._flashAndRings = function (draw, ringColor = '#FFD700') {
        const flash = draw.rect(100, 100).fill('white').opacity(0.6);
        flash.animate(500).opacity(0);

        for (let i = 0; i < 3; i++) {
            setTimeout(() => {
                const ring = draw.circle(0).center(50, 50)
                    .fill('none').stroke({ color: ringColor, width: 1.4 }).opacity(0.85);
                ring.animate(1200).radius(55).opacity(0);
                setTimeout(() => { try { ring.remove(); } catch (e) {} }, 1300);
            }, i * 180);
        }
    };

    // Encodes the avatar's human figure as a data: URI we can drop into an SVG <image>.
    // Prefers the transparent figure-only renderer (createFigureSVG) so embeds don't drag
    // the sky-blue card background onto the pitch; falls back to the full card if not
    // available. utf-8 safe. Returns null if there's no avatar to render.
    NS._avatarDataUri = function (player, jerseyColor) {
        if (!player?.avatar || typeof AvatarGenerator === 'undefined') return null;
        try {
            const render = AvatarGenerator.createFigureSVG || AvatarGenerator.createSVG;
            const markup = render.call(AvatarGenerator, player.avatar, 100, jerseyColor);
            return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(markup)));
        } catch (e) {
            return null;
        }
    };

    // Band-polygon points for a tapered limb (leg or arm): walks the
    // shoulder/hip → … → wrist/foot polyline `pl`, offsetting each vertex by
    // its half-width `hw[i]` along the path normal. Returns a points string.
    NS._limbPoly = function (pl, hw) {
        const n = pl.length;
        const nrm = pl.map((p, i) => {
            let dx = 0, dy = 0;
            if (i > 0)     { dx += p[0] - pl[i - 1][0]; dy += p[1] - pl[i - 1][1]; }
            if (i < n - 1) { dx += pl[i + 1][0] - p[0]; dy += pl[i + 1][1] - p[1]; }
            const L = Math.hypot(dx, dy) || 1;
            return [-dy / L, dx / L];
        });
        const edge = (sgn) => pl.map((p, i) =>
            [p[0] + sgn * nrm[i][0] * hw[i], p[1] + sgn * nrm[i][1] * hw[i]]);
        return edge(1).concat(edge(-1).reverse())
            .map((p) => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' ');
    };

    // A stylised football boot at (bx, by) — a dark upper with a pointed toe
    // over a paler sole. `d` is the toe direction (-1 = left, +1 = right).
    NS._boot = function (g, bx, by, s, d) {
        const ink = '#0a0a0a';
        const X = (o) => bx + d * o * s;
        const Y = (o) => by + o * s;
        // upper — dark, sweeping from the heel over the ankle to a pointed toe
        g.path(
            `M${X(-0.85)},${Y(-0.2)} ` +
            `Q${X(-1.0)},${Y(-0.5)} ${X(0.15)},${Y(-0.45)} ` +
            `Q${X(0.9)},${Y(-0.42)} ${X(1.45)},${Y(-0.02)} ` +
            `Q${X(1.85)},${Y(0.28)} ${X(1.62)},${Y(0.55)} ` +
            `L${X(-0.85)},${Y(0.55)} Z`
        ).fill('#1c1c1c').stroke({ color: ink, width: 0.2 * s });
        // sole — a paler slab on the ground
        g.path(
            `M${X(-0.9)},${Y(0.46)} L${X(1.6)},${Y(0.46)} ` +
            `Q${X(1.85)},${Y(0.62)} ${X(1.55)},${Y(0.82)} ` +
            `L${X(-0.82)},${Y(0.82)} Q${X(-1.02)},${Y(0.64)} ${X(-0.9)},${Y(0.46)} Z`
        ).fill('#4a4a4a').stroke({ color: ink, width: 0.18 * s });
    };

    // Darken (pct < 0) or lighten (pct > 0) a #rrggbb colour by a percentage.
    NS._shade = function (hex, pct) {
        const n = parseInt(hex.replace('#', ''), 16);
        const a = Math.round(2.55 * pct);
        const c = (v) => Math.min(255, Math.max(0, v + a));
        return '#' + ((1 << 24) + (c((n >> 16) & 255) << 16) +
            (c((n >> 8) & 255) << 8) + c(n & 255)).toString(16).slice(1);
    };

    // Soft contact shadow on the pitch, under the figure's feet.
    NS._groundShadow = function (g, x, y, s) {
        g.ellipse(5.6 * s, 1.5 * s).fill('rgba(0,0,0,0.22)').center(x, y + 6.5 * s);
    };

    // Translucent shadow down the lower-right of the shirt / shorts — gives
    // the flat kit colours depth (light reads as coming from the upper-left).
    NS._torsoShade = function (g, x, shoulderY, waistY, halfShoulder, halfWaist, s) {
        g.polygon(
            `${x + 0.6 * s},${shoulderY} ${x + halfShoulder},${shoulderY} ` +
            `${x + halfWaist},${waistY} ${x - 0.7 * s},${waistY}`
        ).fill('rgba(0,0,0,0.15)');
    };
    NS._shortsShade = function (g, x, waistY, shortsBot, halfWaist, s) {
        g.polygon(
            `${x + 0.3 * s},${waistY} ${x + halfWaist},${waistY} ` +
            `${x + halfWaist + 0.3 * s},${shortsBot} ${x - halfWaist - 0.3 * s},${shortsBot}`
        ).fill('rgba(0,0,0,0.16)');
    };

    // Shared leg + boot renderer for _figure / _backFigure. `stance` poses
    // the legs for action moments: each leg is a hip → [knee] → foot polyline
    // drawn as a rounded, outlined limb (a middle knee point bends it). Drawn
    // before the shorts so the shorts overlap the hip end. 'default'
    // reproduces the original straight standing legs.
    NS._drawLegs = function (g, x, y, s, skin, ink, stance = 'default', flip = false) {
        const hipY = y + 2.6 * s;   // raised — gives the leg a longer thigh
        const hpL = x - 0.95 * s, hpR = x + 0.95 * s;
        const STANCES = {
            default: {
                l: [[hpL, hipY], [hpL, y + 5.5 * s]],
                r: [[hpR, hipY], [hpR, y + 5.5 * s]],
            },
            stride: {  // mid-walk — feet apart, one leg trailing
                l: [[hpL, hipY], [x - 1.9 * s, y + 5.6 * s]],
                r: [[hpR, hipY], [x + 1.3 * s, y + 5.3 * s]],
            },
            run: {     // scissored sprint — lead knee bent up, trail leg driven back
                l: [[hpL, hipY], [x - 1.95 * s, y + 4.7 * s], [x - 1.0 * s, y + 5.4 * s]],
                r: [[hpR, hipY], [x + 1.6 * s, y + 5.1 * s], [x + 2.9 * s, y + 6.15 * s]],
            },
            kick: {    // one leg planted, the other swung through
                l: [[hpL, hipY], [x - 1.05 * s, y + 5.6 * s]],
                r: [[hpR, hipY], [x + 2.1 * s, y + 4.6 * s], [x + 3.7 * s, y + 3.95 * s]],
            },
            leap: {    // both knees splayed, feet tucked up — mid-air / celebration
                l: [[hpL, hipY], [x - 1.85 * s, y + 4.6 * s], [x - 1.0 * s, y + 3.85 * s]],
                r: [[hpR, hipY], [x + 1.85 * s, y + 4.6 * s], [x + 1.0 * s, y + 3.8 * s]],
            },
        };
        let legs = STANCES[stance] || STANCES.default;
        // `flip` mirrors the (asymmetric) stance left↔right so a row of
        // players doesn't all stride/run the same way.
        if (flip) {
            const m = (pl) => pl.map((p) => [2 * x - p[0], p[1]]);
            legs = { l: m(legs.l), r: m(legs.r) };
        }
        // Each leg is a tapered limb — a band polygon down the hip → [knee]
        // → foot polyline, broad at the thigh and narrowing to the ankle.
        const HW = [0.82 * s, 0.64 * s, 0.5 * s];  // half-width: hip / knee / ankle
        const hwOf = (pl) => pl.map((_, i) =>
            (i === 0 ? HW[0] : i === pl.length - 1 ? HW[2] : HW[1]));
        [legs.l, legs.r].forEach((pl) => {
            g.polygon(NS._limbPoly(pl, hwOf(pl)))
                .fill(skin).stroke({ color: ink, width: 0.22 * s });
        });
        // boots — drawn last so they cap the ankle ends cleanly
        [legs.l, legs.r].forEach((pl) => {
            const f = pl[pl.length - 1];
            NS._boot(g, f[0], f[1] + 0.3 * s, s, f[0] < x ? -1 : 1);
        });
    };

    // Draws a stylised football player at (x, y) — head with real avatar face,
    // neck, V-neck shirt with shaped sleeves, exposed skin arms + hands, dark
    // shorts, exposed calves, and boots. Body width adapts to the avatar's
    // `build` (slim / athletic / stocky). Skin tone comes from the avatar so
    // arms / hands / calves match the face.
    //
    // `scale` ≈ 1 for background players, ≈ 1.6 for foreground takers.
    // `gesture` controls the arms+hands pose: 'default' (hanging at sides),
    //          'spread' (arms wide — GK ready), 'hips' (hands on hips),
    //          'onHead' (hands on head — anxious pose).
    // `stance` controls the legs: 'default' (standing), 'stride' (walking),
    //          'run' (sprint), 'kick' (planted + swing), 'leap' (mid-air).
    // Total figure span at scale 1 ≈ 14 units vertical, ~5 units wide.
    NS._figure = function (g, x, y, player, jerseyColor, scale = 1, gesture = 'default', stance = 'default') {
        const ink   = '#0a0a0a';
        const skin  = player?.avatar?.skin  || '#F5CBA7';
        const build = player?.avatar?.build || 'athletic';
        const num   = player?.number != null ? String(player.number) : '';
        const s     = scale;

        // ── Per-player variation — keeps a line-up from reading as
        // identical clones. A stable seed (id / shirt number) drives a
        // left↔right stance mirror and a small whole-body lean. v2 ids
        // are base36 strings — _stableIntSeed hashes them so each player
        // lands in a different flip/lean bucket.
        const seed  = NS._stableIntSeed(player?.id ?? player?.number ?? 0);
        const flip  = seed % 2 === 1;
        const lean  = ((seed % 7) - 3) * 1.1;   // ≈ -3.3° … +3.3°
        if (lean) g.attr('transform', `rotate(${lean.toFixed(2)} ${x} ${y + 6.5 * s})`);

        // ── Build-aware torso widths ────────────────────────────────────
        // Shoulder is ~22% wider than waist for a tapered torso silhouette.
        const baseW        = build === 'slim' ? 3.2 : build === 'stocky' ? 4.2 : 3.6;
        const halfShoulder = baseW * s * 0.55;
        const halfWaist    = baseW * s * 0.45;

        // ── Y-axis landmarks (top → bottom) ─────────────────────────────
        // headY = ellipse-clip center for the avatar head+hair region. The
        // chin lands at headY + headH/2; we align that to neckTop so the
        // jawline meets the top of the neck smoothly.
        const headH       = 5.6 * s;         // bigger head for chibi-ish proportions
        const headW       = 4.8 * s;
        const neckTop     = y - 2.9 * s;
        const headY       = neckTop - headH / 2 + 0.2 * s;   // chin ≈ neckTop
        const shoulderY   = y - 2.0 * s;
        const waistY      = y + 1.5 * s;   // raised — shorter torso, longer legs
        const shortsBot   = y + 3.4 * s;   // raised hemline shows more bare leg

        // ── X-axis landmarks ────────────────────────────────────────────
        const armX_L   = x - halfShoulder - 0.1 * s;
        const armX_R   = x + halfShoulder + 0.1 * s;

        // ── 0. Ground contact shadow (drawn first, behind everything) ───
        NS._groundShadow(g, x, y, s);

        // ── 1 + 2. Legs + boots — stance-aware (shared helper) ──────────
        NS._drawLegs(g, x, y, s, skin, ink, stance, flip);

        // ── 3. Shorts — a kit-tinted trapezoid (colour derived from the
        //    jersey so home / away kits read distinctly), with shading ───
        const shortsColor = NS._shade(jerseyColor, -40);
        g.polygon(
            `${x - halfWaist},${waistY} ${x + halfWaist},${waistY} ` +
            `${x + halfWaist + 0.3 * s},${shortsBot} ${x - halfWaist - 0.3 * s},${shortsBot}`
        ).fill(shortsColor).stroke({ color: ink, width: 0.25 });
        g.line(x, waistY + 0.3 * s, x, shortsBot).stroke({ color: ink, width: 0.2, opacity: 0.6 });
        NS._shortsShade(g, x, waistY, shortsBot, halfWaist, s);

        // ── 4 + 5. Arms + hands — tapered jointed limbs (shoulder →
        //    elbow → wrist), gesture-aware; thickness scales with build.
        const armBF = build === 'slim' ? 0.85 : build === 'stocky' ? 1.18 : 1.0;
        const armHW = [0.55 * s * armBF, 0.46 * s * armBF, 0.40 * s * armBF];
        const handR = 0.5 * s * armBF;
        const drawArm = (pl) => {
            g.polygon(NS._limbPoly(pl, armHW))
                .fill(skin).stroke({ color: ink, width: 0.2 * s });
            const w = pl[pl.length - 1];
            g.circle(handR * 2).fill(skin)
                .stroke({ color: ink, width: 0.2 * s }).center(w[0], w[1]);
        };
        let armL, armR;
        if (gesture === 'spread') {
            // GK — arms out wide, a slight elbow drop
            armL = [[armX_L, shoulderY + 0.5 * s], [armX_L - 1.7 * s, shoulderY + 0.25 * s], [armX_L - 3.3 * s, shoulderY + 0.8 * s]];
            armR = [[armX_R, shoulderY + 0.5 * s], [armX_R + 1.7 * s, shoulderY + 0.25 * s], [armX_R + 3.3 * s, shoulderY + 0.8 * s]];
        } else if (gesture === 'hips') {
            // hands on hips — elbow out, wrist at the waist
            armL = [[armX_L, shoulderY + 0.3 * s], [armX_L - 0.7 * s, shoulderY + 1.7 * s], [x - halfWaist + 0.3 * s, waistY]];
            armR = [[armX_R, shoulderY + 0.3 * s], [armX_R + 0.7 * s, shoulderY + 1.7 * s], [x + halfWaist - 0.3 * s, waistY]];
        } else if (gesture === 'onHead') {
            // hands on head — arms up
            armL = [[armX_L, shoulderY + 0.3 * s], [armX_L - 0.5 * s, shoulderY + 1.1 * s], [x - 2.0 * s, headY + 0.7 * s]];
            armR = [[armX_R, shoulderY + 0.3 * s], [armX_R + 0.5 * s, shoulderY + 1.1 * s], [x + 2.0 * s, headY + 0.7 * s]];
        } else {
            // default — hanging at the sides with a relaxed elbow
            armL = [[armX_L, shoulderY + 0.3 * s], [armX_L - 0.2 * s, shoulderY + 2.3 * s], [armX_L + 0.45 * s, shoulderY + 4.15 * s]];
            armR = [[armX_R, shoulderY + 0.3 * s], [armX_R + 0.2 * s, shoulderY + 2.3 * s], [armX_R - 0.45 * s, shoulderY + 4.15 * s]];
        }
        drawArm(armL);
        drawArm(armR);

        // ── 6. Shirt body (tapered torso polygon) + shading ─────────────
        g.polygon(
            `${x - halfShoulder},${shoulderY} ${x + halfShoulder},${shoulderY} ` +
            `${x + halfWaist},${waistY} ${x - halfWaist},${waistY}`
        ).fill(jerseyColor).stroke({ color: ink, width: 0.3 });
        NS._torsoShade(g, x, shoulderY, waistY, halfShoulder, halfWaist, s);

        // ── 7. Short sleeves — band-polygons that follow each arm's first
        //    segment, so the sleeve stays attached to the shoulder when
        //    arms are raised (onHead) or out wide (spread) instead of
        //    floating in the default hanging position. The band is
        //    slightly wider than the bare arm at the shoulder end and
        //    narrows toward mid-bicep where the sleeve hem lands.
        const drawSleeve = (pl) => {
            const tHem = 0.5;             // sleeve hem at 50% of upper arm
            const hem = [
                pl[0][0] + (pl[1][0] - pl[0][0]) * tHem,
                pl[0][1] + (pl[1][1] - pl[0][1]) * tHem,
            ];
            const sleeveHW = [armHW[0] + 0.18 * s, armHW[1]];
            g.polygon(NS._limbPoly([pl[0], hem], sleeveHW))
                .fill(jerseyColor).stroke({ color: ink, width: 0.22 * s });
        };
        drawSleeve(armL);
        drawSleeve(armR);

        // ── 8. V-neck cutout (skin showing through the collar) ──────────
        g.polygon(
            `${x - 0.7 * s},${shoulderY} ${x + 0.7 * s},${shoulderY} ` +
            `${x + 0.25 * s},${shoulderY + 1.1 * s} ${x - 0.25 * s},${shoulderY + 1.1 * s}`
        ).fill(skin);

        // ── 9. Shirt number on the chest ────────────────────────────────
        if (num) {
            g.text(num).font({ family: 'Arial', size: 1.7 * s, weight: 'bold' })
                .fill('white').stroke({ color: ink, width: 0.18, opacity: 0.5 })
                .center(x, y + 0.2 * s);
        }

        // ── 10. Neck (small skin trapezoid between shoulders and head) ──
        g.polygon(
            `${x - 0.85 * s},${shoulderY} ${x + 0.85 * s},${shoulderY} ` +
            `${x + 0.55 * s},${neckTop} ${x - 0.55 * s},${neckTop}`
        ).fill(skin).stroke({ color: ink, width: 0.2 });

        // ── 11. Head: avatar face + hair, ellipse-clipped ───────────────
        // The avatar viewbox positions the head ellipse at (50, 37) but
        // hair extends WAY above that: mohawk tips touch viewbox y≈4,
        // afro spreads to y≈1, spiky to y≈1. A simple circle clip around
        // (50, 37) sliced all that off — so we use a taller ellipse clip
        // centered at viewbox (50, 30): rx 24 covers ears + wide afros,
        // ry 28 covers hair top down to chin (y≈58).
        const uri = NS._avatarDataUri(player, jerseyColor);
        if (uri) {
            const VBX_CY = 30, VBX_RX = 24, VBX_RY = 28;
            const W = headH * 100 / (2 * VBX_RY);    // image width sized so clip-height = headH
            const ix = x - W / 2;
            const iy = headY - VBX_CY * W / 100;
            const img = g.image(uri).size(W, W).move(ix, iy);

            const clipW = 2 * VBX_RX * W / 100;
            const clipH = 2 * VBX_RY * W / 100;
            const clip  = g.ellipse(clipW, clipH).center(x, headY);
            img.clipWith(clip);
            // No outline — the avatar's own head/hair edges read cleanly against
            // the pitch and the ink ellipse looked like a "halo" around heads.
        } else {
            g.ellipse(headW, headH).fill(skin).stroke({ color: ink, width: 0.25 }).center(x, headY);
        }
    };

    // Same anatomy as `_figure` but drawn from BEHIND — no face features, the
    // head is a hair-coloured silhouette, the shirt back carries a LARGE shirt
    // number (no V-neck cutout), and the player's surname sits above the number.
    // Used for the corner-kick taker in the foreground where the camera is
    // looking over the player's shoulder.
    NS._backFigure = function (g, x, y, player, jerseyColor, scale = 1, stance = 'default') {
        const ink   = '#0a0a0a';
        const skin  = player?.avatar?.skin  || '#F5CBA7';
        const hair  = player?.avatar?.hair  || '#1a1a1a';
        const hairStyle = player?.avatar?.hairStyle || 'short';
        const build = player?.avatar?.build || 'athletic';
        const num   = player?.number != null ? String(player.number) : '';
        const nameLast = (player?.name || '').split(' ').pop().toUpperCase();
        const s     = scale;

        // Per-player variation — same seed-driven mirror + lean as _figure.
        const seed  = NS._stableIntSeed(player?.id ?? player?.number ?? 0);
        const flip  = seed % 2 === 1;
        const lean  = ((seed % 7) - 3) * 1.1;
        if (lean) g.attr('transform', `rotate(${lean.toFixed(2)} ${x} ${y + 6.5 * s})`);

        const baseW = build === 'slim' ? 3.2 : build === 'stocky' ? 4.2 : 3.6;
        const halfShoulder = baseW * s * 0.55;
        const halfWaist    = baseW * s * 0.45;

        const headH     = 5.6 * s;
        const headW     = 4.8 * s;
        const neckTop   = y - 2.9 * s;
        const headY     = neckTop - headH / 2 + 0.2 * s;
        const shoulderY = y - 2.0 * s;
        const waistY    = y + 1.5 * s;   // raised — shorter torso, longer legs
        const shortsBot = y + 3.4 * s;   // raised hemline shows more bare leg

        const armX_L  = x - halfShoulder - 0.1 * s;
        const armX_R  = x + halfShoulder + 0.1 * s;

        // Ground contact shadow (behind everything)
        NS._groundShadow(g, x, y, s);

        // Legs + boots — stance-aware (shared helper)
        NS._drawLegs(g, x, y, s, skin, ink, stance, flip);

        // Shorts — kit-tinted, derived from the jersey colour
        const shortsColor = NS._shade(jerseyColor, -40);
        g.polygon(
            `${x - halfWaist},${waistY} ${x + halfWaist},${waistY} ` +
            `${x + halfWaist + 0.3 * s},${shortsBot} ${x - halfWaist - 0.3 * s},${shortsBot}`
        ).fill(shortsColor).stroke({ color: ink, width: 0.25 });
        g.line(x, waistY + 0.3 * s, x, shortsBot).stroke({ color: ink, width: 0.2, opacity: 0.6 });
        NS._shortsShade(g, x, waistY, shortsBot, halfWaist, s);

        // Arms + hands — tapered jointed limbs (build-aware), hanging
        const armBF = build === 'slim' ? 0.85 : build === 'stocky' ? 1.18 : 1.0;
        const armHW = [0.55 * s * armBF, 0.46 * s * armBF, 0.40 * s * armBF];
        const handR = 0.5 * s * armBF;
        // Capture the arm polylines so the sleeves can follow them
        // after the shirt body is laid down.
        const armPolys = [-1, 1].map((d) => {
            const sx = d < 0 ? armX_L : armX_R;
            const pl = [
                [sx, shoulderY + 0.3 * s],
                [sx + d * 0.2 * s, shoulderY + 2.3 * s],
                [sx - d * 0.45 * s, shoulderY + 4.15 * s],
            ];
            g.polygon(NS._limbPoly(pl, armHW)).fill(skin).stroke({ color: ink, width: 0.2 * s });
            const w = pl[pl.length - 1];
            g.circle(handR * 2).fill(skin).stroke({ color: ink, width: 0.2 * s }).center(w[0], w[1]);
            return pl;
        });

        // Shirt back — solid, no V-neck cutout
        g.polygon(
            `${x - halfShoulder},${shoulderY} ${x + halfShoulder},${shoulderY} ` +
            `${x + halfWaist},${waistY} ${x - halfWaist},${waistY}`
        ).fill(jerseyColor).stroke({ color: ink, width: 0.3 });
        NS._torsoShade(g, x, shoulderY, waistY, halfShoulder, halfWaist, s);

        // Sleeves — band-polygons riding the first arm segment so they
        // stay attached to the shoulder regardless of pose.
        armPolys.forEach((pl) => {
            const tHem = 0.5;
            const hem = [
                pl[0][0] + (pl[1][0] - pl[0][0]) * tHem,
                pl[0][1] + (pl[1][1] - pl[0][1]) * tHem,
            ];
            const sleeveHW = [armHW[0] + 0.18 * s, armHW[1]];
            g.polygon(NS._limbPoly([pl[0], hem], sleeveHW))
                .fill(jerseyColor).stroke({ color: ink, width: 0.22 * s });
        });

        // Surname on the back, above the number
        if (nameLast) {
            g.text(nameLast).font({ family: 'Arial', size: 0.9 * s, weight: 'bold' })
                .fill('white').stroke({ color: ink, width: 0.1, opacity: 0.7 })
                .center(x, y - 1.1 * s);
        }

        // Large shirt number on the back
        if (num) {
            g.text(num).font({ family: 'Arial', size: 2.6 * s, weight: 'bold' })
                .fill('white').stroke({ color: ink, width: 0.3, opacity: 0.6 })
                .center(x, y + 0.4 * s);
        }

        // Back of neck
        g.polygon(
            `${x - 0.85 * s},${shoulderY} ${x + 0.85 * s},${shoulderY} ` +
            `${x + 0.55 * s},${neckTop} ${x - 0.55 * s},${neckTop}`
        ).fill(skin).stroke({ color: ink, width: 0.2 });

        // Back of head — hairstyle-aware solid silhouette
        if (hairStyle === 'bald') {
            g.ellipse(headW, headH).fill(skin).stroke({ color: ink, width: 0.3 }).center(x, headY);
        } else if (hairStyle === 'afro') {
            g.ellipse(headW * 1.25, headH * 1.1).fill(hair).stroke({ color: ink, width: 0.3 }).center(x, headY - 0.3 * s);
        } else if (hairStyle === 'mohawk') {
            g.ellipse(headW, headH).fill(skin).stroke({ color: ink, width: 0.3 }).center(x, headY);
            g.rect(0.9 * s, headH * 1.15).fill(hair).stroke({ color: ink, width: 0.2 })
                .center(x, headY - 0.3 * s).radius(0.2 * s);
        } else {
            g.ellipse(headW, headH).fill(hair).stroke({ color: ink, width: 0.3 }).center(x, headY);
        }
    };

    // ─────────────────────────────────────────────────────────────────
    // _suitFigure — touchline staff (manager, assistant, coaches) in a
    // tailored suit. Same proportions and head/avatar-face pipeline as
    // `_figure` so suit figures sit naturally next to players. Differs
    // from `_figure` in that the arms are full-length suit sleeves (no
    // skin showing on the limbs, only the hands), legs are long
    // trousers, feet are dress shoes, and the neckline carries lapels +
    // a dress shirt V + a tie.
    //
    // `gesture` poses the arms: 'default' (hanging), 'spread' (cheering
    //          arms wide), 'hips' (hands on hips), 'clap' (hands meeting
    //          in front of the chest), 'pointUp' (one arm up — game-day).
    NS._suitFigure = function (g, x, y, person, suitColor, tieColor, scale = 1, gesture = 'default') {
        const ink = '#0a0a0a';
        const skin = person?.avatar?.skin || '#F5CBA7';
        const hair = person?.avatar?.hair || '#3B1F0A';
        const build = person?.avatar?.build || 'athletic';
        const s = scale;

        // Per-person stance — a small lean so a manager + assistant pair
        // doesn't look like cloned cardboard cutouts. Staff ids are also
        // strings under v2, so route through _stableIntSeed.
        const seed = NS._stableIntSeed(person?.id ?? (person?.name?.length || 0) * 7);
        const lean = ((seed % 5) - 2) * 0.7;
        if (lean) g.attr('transform', `rotate(${lean.toFixed(2)} ${x} ${y + 6.5 * s})`);

        // Build-aware torso widths — slightly stockier than a player so
        // an older manager reads as more solid than the athletes.
        const baseW = build === 'slim' ? 3.4 : build === 'stocky' ? 4.4 : 3.8;
        const halfShoulder = baseW * s * 0.55;
        const halfWaist = baseW * s * 0.50;

        // Y-axis landmarks
        const headH = 5.6 * s;
        const headW = 4.8 * s;
        const neckTop = y - 2.9 * s;
        const headY = neckTop - headH / 2 + 0.2 * s;
        const shoulderY = y - 2.0 * s;
        const waistY = y + 1.7 * s;        // belt
        const trousersBot = y + 4.8 * s;   // shoe top

        // X-axis landmarks
        const armX_L = x - halfShoulder - 0.1 * s;
        const armX_R = x + halfShoulder + 0.1 * s;

        // 0. Ground contact shadow
        NS._groundShadow(g, x, y, s);

        // 1. Trousers — long pant legs in a slightly darker tone than
        //    the jacket so the suit reads as two pieces. A centre seam
        //    line separates the two legs.
        const trouserColor = NS._shade(suitColor, -12);
        g.polygon(
            `${x - halfWaist},${waistY} ${x + halfWaist},${waistY} ` +
            `${x + halfWaist * 0.78},${trousersBot} ${x - halfWaist * 0.78},${trousersBot}`
        ).fill(trouserColor).stroke({ color: ink, width: 0.3 });
        // Hard centre seam — separates legs
        g.line(x, waistY + 0.6 * s, x, trousersBot)
            .stroke({ color: ink, width: 0.6, opacity: 0.85 });
        // Faint outer creases
        g.line(x - halfWaist * 0.45, waistY + 0.6 * s, x - halfWaist * 0.39, trousersBot - 0.2 * s)
            .stroke({ color: ink, width: 0.22, opacity: 0.45 });
        g.line(x + halfWaist * 0.45, waistY + 0.6 * s, x + halfWaist * 0.39, trousersBot - 0.2 * s)
            .stroke({ color: ink, width: 0.22, opacity: 0.45 });

        // 2. Dress shoes — sleek, slightly pointed, with a subtle toe sheen.
        const shoeColor = '#0c0c0c';
        [-1, 1].forEach((d) => {
            const fx = x + d * halfWaist * 0.39;
            const fy = trousersBot;
            g.path(
                `M${fx - 0.85 * s},${fy} ` +
                `Q${fx - 1.0 * s},${fy + 0.45 * s} ${fx - 0.3 * s},${fy + 0.7 * s} ` +
                `L${fx + 1.65 * s * d},${fy + 0.7 * s} ` +
                `Q${fx + 1.95 * s * d},${fy + 0.35 * s} ${fx + 1.5 * s * d},${fy} Z`
            ).fill(shoeColor).stroke({ color: ink, width: 0.22 });
            // toe sheen
            g.ellipse(0.7 * s, 0.18 * s).fill('#3a3a3a').opacity(0.55)
                .center(fx + 0.95 * s * d, fy + 0.25 * s);
        });

        // 3. Compute arm polylines now (used in step 7 below). We don't
        //    DRAW them yet — arms are painted after the jacket / lapels /
        //    shirt / tie so they're visible regardless of gesture (a
        //    clap or hips pose would otherwise be entirely hidden under
        //    the same-coloured jacket polygon).
        const armBF = build === 'slim' ? 0.95 : build === 'stocky' ? 1.18 : 1.05;
        const armHW = [0.70 * s * armBF, 0.58 * s * armBF, 0.46 * s * armBF];
        const handR = 0.45 * s * armBF;
        let armL, armR;
        if (gesture === 'spread') {
            armL = [[armX_L, shoulderY + 0.5 * s], [armX_L - 1.5 * s, shoulderY + 0.35 * s], [armX_L - 2.9 * s, shoulderY + 0.85 * s]];
            armR = [[armX_R, shoulderY + 0.5 * s], [armX_R + 1.5 * s, shoulderY + 0.35 * s], [armX_R + 2.9 * s, shoulderY + 0.85 * s]];
        } else if (gesture === 'hips') {
            armL = [[armX_L, shoulderY + 0.3 * s], [armX_L - 0.7 * s, shoulderY + 1.7 * s], [x - halfWaist + 0.3 * s, waistY]];
            armR = [[armX_R, shoulderY + 0.3 * s], [armX_R + 0.7 * s, shoulderY + 1.7 * s], [x + halfWaist - 0.3 * s, waistY]];
        } else if (gesture === 'clap') {
            armL = [[armX_L, shoulderY + 0.4 * s], [armX_L + 0.4 * s, shoulderY + 1.7 * s], [x - 0.5 * s, shoulderY + 2.5 * s]];
            armR = [[armX_R, shoulderY + 0.4 * s], [armX_R - 0.4 * s, shoulderY + 1.7 * s], [x + 0.5 * s, shoulderY + 2.5 * s]];
        } else if (gesture === 'pointUp') {
            armL = [[armX_L, shoulderY + 0.3 * s], [armX_L - 0.2 * s, shoulderY + 2.3 * s], [armX_L + 0.4 * s, shoulderY + 4.0 * s]];
            armR = [[armX_R, shoulderY + 0.4 * s], [armX_R + 0.3 * s, shoulderY - 1.0 * s], [armX_R + 0.1 * s, shoulderY - 3.0 * s]];
        } else {
            armL = [[armX_L, shoulderY + 0.3 * s], [armX_L - 0.15 * s, shoulderY + 2.3 * s], [armX_L + 0.4 * s, shoulderY + 4.0 * s]];
            armR = [[armX_R, shoulderY + 0.3 * s], [armX_R + 0.15 * s, shoulderY + 2.3 * s], [armX_R - 0.4 * s, shoulderY + 4.0 * s]];
        }

        // 4. Suit jacket — tapered torso. Drawn before the arms so the
        //    arms (painted last) stay visible in every gesture, including
        //    poses where the arms cross the chest (clap, hips).
        g.polygon(
            `${x - halfShoulder},${shoulderY} ${x + halfShoulder},${shoulderY} ` +
            `${x + halfWaist},${waistY} ${x - halfWaist},${waistY}`
        ).fill(suitColor).stroke({ color: ink, width: 0.3 });
        NS._torsoShade(g, x, shoulderY, waistY, halfShoulder, halfWaist, s);

        // Single-button hint on the jacket front (low waist).
        g.circle(0.32 * s).fill(ink).opacity(0.7)
            .center(x, waistY - 0.5 * s);

        // 5. Lapels — slightly darker triangles falling either side of
        //    the V, with a thin notch at the top.
        const lapelColor = NS._shade(suitColor, -22);
        g.polygon(
            `${x - 1.4 * s},${shoulderY + 0.1 * s} ` +
            `${x - 0.0 * s},${shoulderY + 0.4 * s} ` +
            `${x - 0.1 * s},${shoulderY + 2.1 * s} ` +
            `${x - 1.0 * s},${shoulderY + 2.5 * s}`
        ).fill(lapelColor).stroke({ color: ink, width: 0.2 });
        g.polygon(
            `${x + 1.4 * s},${shoulderY + 0.1 * s} ` +
            `${x + 0.0 * s},${shoulderY + 0.4 * s} ` +
            `${x + 0.1 * s},${shoulderY + 2.1 * s} ` +
            `${x + 1.0 * s},${shoulderY + 2.5 * s}`
        ).fill(lapelColor).stroke({ color: ink, width: 0.2 });

        // 6. Dress shirt — white wedge between the lapels.
        g.polygon(
            `${x - 0.5 * s},${shoulderY + 0.25 * s} ` +
            `${x + 0.5 * s},${shoulderY + 0.25 * s} ` +
            `${x + 0.3 * s},${shoulderY + 1.3 * s} ` +
            `${x - 0.3 * s},${shoulderY + 1.3 * s}`
        ).fill('#FAFAFA').stroke({ color: ink, width: 0.18 });

        // 7. Tie — knot + body. Slightly darker knot to read as the
        //    tied loop on top of the body.
        g.polygon(
            `${x - 0.36 * s},${shoulderY + 0.7 * s} ` +
            `${x + 0.36 * s},${shoulderY + 0.7 * s} ` +
            `${x + 0.22 * s},${shoulderY + 1.25 * s} ` +
            `${x - 0.22 * s},${shoulderY + 1.25 * s}`
        ).fill(NS._shade(tieColor, -22)).stroke({ color: ink, width: 0.15 });
        g.polygon(
            `${x - 0.28 * s},${shoulderY + 1.25 * s} ` +
            `${x + 0.28 * s},${shoulderY + 1.25 * s} ` +
            `${x + 0.5 * s},${shoulderY + 2.7 * s} ` +
            `${x},${shoulderY + 3.05 * s} ` +
            `${x - 0.5 * s},${shoulderY + 2.7 * s}`
        ).fill(tieColor).stroke({ color: ink, width: 0.18 });

        // 7b. Arms — full-length suit sleeves with skin hand circles.
        //     Painted AFTER the jacket / lapels / shirt / tie so that
        //     poses crossing the chest (clap, hips) stay visible. A
        //     slightly darker fill than the jacket distinguishes the
        //     sleeve from the body where they meet at the shoulder.
        const sleeveColor = NS._shade(suitColor, -8);
        [armL, armR].forEach((pl) => {
            g.polygon(NS._limbPoly(pl, armHW))
                .fill(sleeveColor).stroke({ color: ink, width: 0.28 * s });
            const w = pl[pl.length - 1];
            g.circle(handR * 2).fill(skin)
                .stroke({ color: ink, width: 0.22 * s }).center(w[0], w[1]);
        });

        // 8. Neck (skin trapezoid between collar and chin).
        g.polygon(
            `${x - 0.85 * s},${shoulderY} ${x + 0.85 * s},${shoulderY} ` +
            `${x + 0.55 * s},${neckTop} ${x - 0.55 * s},${neckTop}`
        ).fill(skin).stroke({ color: ink, width: 0.2 });

        // 9. Head — same pipeline as `_figure`: avatar face clipped to
        //    an ellipse so hair extends above and ears + face frame
        //    sit inside. Falls back to a plain skin head + a small hair
        //    cap if no avatar exists (e.g. legacy save).
        const uri = NS._avatarDataUri(person, suitColor);
        if (uri) {
            const VBX_CY = 30, VBX_RX = 24, VBX_RY = 28;
            const W = headH * 100 / (2 * VBX_RY);
            const ix = x - W / 2;
            const iy = headY - VBX_CY * W / 100;
            const img = g.image(uri).size(W, W).move(ix, iy);
            const clipW = 2 * VBX_RX * W / 100;
            const clipH = 2 * VBX_RY * W / 100;
            const clip = g.ellipse(clipW, clipH).center(x, headY);
            img.clipWith(clip);
        } else {
            g.ellipse(headW, headH).fill(skin)
                .stroke({ color: ink, width: 0.25 }).center(x, headY);
            // Simple hair cap on top so the head isn't a bald egg.
            g.path(
                `M${x - 2.1 * s},${headY - 0.8 * s} ` +
                `Q${x},${headY - headH / 2 - 0.5 * s} ${x + 2.1 * s},${headY - 0.8 * s} ` +
                `L${x + 1.6 * s},${headY + 0.4 * s} L${x - 1.6 * s},${headY + 0.4 * s} Z`
            ).fill(hair).stroke({ color: ink, width: 0.22 });
        }
    };

})(window.DramaticScenes);
