/**
 * Corner kick scene — low, ground-level view from the corner.
 *
 * The camera sits low (a few metres up) back behind the corner flag,
 * looking across the penalty area at the goal. Everything is placed in
 * 3-D world coordinates and run through a pinhole projection, so the byline
 * and the 18-/6-yard boxes converge correctly and players shrink with
 * distance.
 *
 * World axes (units ≈ metres):
 *   X — along the byline, 0 at the near corner, +X toward the goal
 *   Y — depth into the pitch, 0 on the byline, +Y toward midfield
 *   Z — height above the turf
 *
 * The taker is drawn OUTSIDE the pitch lines, on the side that suits his
 * kicking foot, with the ball offset to the matching side of the flag pole:
 *   • right / two-footed → taker behind the touchline, ball on the
 *     touchline (screen-left) side of the pole
 *   • left-footed        → taker behind the byline, ball on the byline
 *     (screen-right) side of the pole
 *
 * drawBackdrop — far stand, projected pitch, mowing stripes, all markings.
 * drawObjects  — goal frame, GK, players in the box, corner flag, ball,
 *                taker (drawn from behind — the camera is over his shoulder).
 */
(function (NS) {

    // ── Camera / projection ─────────────────────────────────────────────
    // Low, close behind the corner taker — an over-the-shoulder view: the
    // taker stands large in the foreground next to the flag, and the camera
    // looks past him across the box at the goal.
    // Camera dollied 2 m horizontally left from the base over-the-shoulder
    // setup (base was CAM [-7.5,-5,3.1] / TGT [34,10,0.8]).
    const CAM = [-8.18, -3.12, 3.1];
    const TGT = [33.32, 11.88, 0.8];
    const FOC = 90;
    const SCX = 50, SCY = 44;

    const project = (function () {
        const sub   = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
        const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
        const dot   = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
        const norm  = a => { const l = Math.hypot(a[0],a[1],a[2]) || 1; return [a[0]/l,a[1]/l,a[2]/l]; };
        const fwd   = norm(sub(TGT, CAM));
        const right = norm(cross(fwd, [0, 0, 1]));
        const up    = cross(right, fwd);
        return function (X, Y, Z) {
            const rel = sub([X, Y, Z || 0], CAM);
            const cz  = Math.max(dot(rel, fwd), 0.1);
            return {
                x: SCX + FOC * dot(rel, right) / cz,
                y: SCY - FOC * dot(rel, up)    / cz,
                depth: cz,
            };
        };
    })();

    // figure scale = SF / depth, clamped — players shrink with distance.
    const SF = 20;
    const figScale = depth => Math.max(0.5, Math.min(3.2, SF / depth));

    // ── Pitch dimensions (metres) ───────────────────────────────────────
    const GC = 34, POST = 3.66, BOXW = 20.16, BOXD = 16.5,
          SIXW = 9.16, SIXD = 5.5, PSPOT = 11, GH = 2.44, NETD = 2.2;
    const HORIZON = project(GC, 1e6, 0).y;   // vanishing line of the ground plane

    // project a list of world points → "x,y x,y ..." for polygon / polyline
    function chain(pts) {
        return pts.map(p => {
            const r = project(p[0], p[1], p[2] || 0);
            return r.x.toFixed(2) + ',' + r.y.toFixed(2);
        }).join(' ');
    }

    function drawBackdrop(draw) {
        const line = '#FFFFFF';

        // ── Far stand + crowd, above the horizon ─────────────────────────
        const skyH = Math.max(HORIZON - 9, 1);
        const sky = draw.gradient('linear', add => {
            add.stop(0, '#0a1428');
            add.stop(1, '#1c3354');
        }).from(0, 0).to(0, 1);
        draw.rect(100, skyH).fill(sky);
        draw.rect(100, HORIZON - skyH).fill('#243a55').move(0, skyH);
        const crowd = ['#cc0000','#1133cc','#dddd00','#cc6600','#22C55E','#A855F7','#FFFFFF','#00CCCC'];
        for (let row = 0; row < 7; row++) {
            for (let c = 0; c < 82; c++) {
                draw.circle(0.9)
                    .fill(crowd[Math.floor(Math.random() * crowd.length)])
                    .center(c * 1.25 + 0.4 + (row % 2 ? 0.6 : 0), skyH + 0.6 + row * 1.1)
                    .opacity(0.85);
            }
        }
        draw.rect(100, 0.5).fill('#dcdcdc').move(0, HORIZON - 0.5);

        // ── Pitch (everything below the horizon) ─────────────────────────
        draw.rect(100, 100 - HORIZON).fill('#1a7a1a').move(0, HORIZON);

        // Mowing stripes — bands of constant depth, projected as quads.
        for (let i = 0; i < 15; i++) {
            if (i % 2 === 0) continue;
            const y0 = i * 5, y1 = y0 + 5;
            draw.polygon(chain([[-90,y0],[150,y0],[150,y1],[-90,y1]]))
                .fill('#239023').opacity(0.5);
        }

        // ── Markings (all projected) ─────────────────────────────────────
        const seg = (a, b, w) => {
            const A = project(a[0], a[1], 0), B = project(b[0], b[1], 0);
            draw.line(A.x, A.y, B.x, B.y)
                .stroke({ color: line, width: w, linecap: 'round' });
        };
        // Byline (goal line) + near touchline running off the corner.
        seg([0, 0], [66, 0], 0.45);
        seg([0, 0], [0, 32], 0.45);
        // 18-yard box.
        seg([GC-BOXW, 0], [GC-BOXW, BOXD], 0.36);
        seg([GC-BOXW, BOXD], [GC+BOXW, BOXD], 0.36);
        seg([GC+BOXW, BOXD], [GC+BOXW, 0], 0.36);
        // 6-yard box.
        seg([GC-SIXW, 0], [GC-SIXW, SIXD], 0.32);
        seg([GC-SIXW, SIXD], [GC+SIXW, SIXD], 0.32);
        seg([GC+SIXW, SIXD], [GC+SIXW, 0], 0.32);
        // Penalty spot.
        const ps = project(GC, PSPOT, 0);
        draw.circle(0.4 * figScale(ps.depth)).fill(line).center(ps.x, ps.y);
        // Penalty arc — the part of the 9.15 m circle outside the box.
        const pa = [];
        for (let k = 0; k <= 26; k++) {
            const ang = (37 + (143 - 37) * k / 26) * Math.PI / 180;
            pa.push([GC + 9.15 * Math.cos(ang), PSPOT + 9.15 * Math.sin(ang)]);
        }
        draw.polyline(chain(pa)).fill('none').stroke({ color: line, width: 0.3, linecap: 'round' });
        // Corner arc — quarter circle of radius 1 m at the corner spot.
        const ca = [];
        for (let k = 0; k <= 12; k++) {
            const ang = Math.PI / 2 * k / 12;
            ca.push([Math.cos(ang), Math.sin(ang)]);
        }
        draw.polyline(chain(ca)).fill('none').stroke({ color: line, width: 0.45, linecap: 'round' });
    }

    function drawObjects(draw, p) {
        const takerColor = p.takerColor    || p.attackColor || '#FFD700';
        const defColor   = p.defenderColor || p.defendColor || '#3B82F6';
        const gkColor    = p.gkColor       || '#39FF14';
        const ink = '#0a0a0a';

        const atk = (Array.isArray(p.attackTeam) ? p.attackTeam : []).slice().sort(() => 0.5 - Math.random());
        const def = (Array.isArray(p.defendTeam) ? p.defendTeam : []).slice().sort(() => 0.5 - Math.random());
        const takerPlayer  = atk[0] || { number: 7 };
        const boxAttackers = [atk[1] || null, atk[2] || null, atk[3] || null];
        const gkPlayer     = def.find(q => q && q.position === 'GK') || def[0] || { number: 1 };
        const boxDefenders = def.filter(q => q !== gkPlayer);

        // The taker stands just outside the pitch, right next to the flag
        // pole. A right/two-footed taker stands on the touchline-extension
        // side (ball on that side of the pole); a left-footed taker on the
        // byline-extension side (ball on the other side of the pole).
        const leftFooted = !!(takerPlayer && takerPlayer.foot === 'left');
        // Taker stands back behind the touchline — far enough left that his
        // figure clears the flag pole and ball, and far enough back that his
        // feet stay inside the frame.
        const takerSpot  = leftFooted ? [-2.3, 1.0] : [-3.2, 1.0];
        const ballSpot   = leftFooted ? [0.85, 0.35] : [0.35, 0.85];

        // ── Goal frame, projected in 3-D ─────────────────────────────────
        // The players are drawn at a stylised (enlarged) scale, so a true-
        // scale goal would look too small beside them. GOAL_MAG enlarges the
        // goal by that same factor, restoring the real-life ratio — a 2.44 m
        // crossbar standing ~1.35× a ~1.8 m player. The enlargement is a
        // screen-space scale about the goal's base, so it still sits on the
        // byline at the correct spot.
        const gx0 = GC - POST, gx1 = GC + POST;   // near / far post X
        const GOAL_MAG = 1.8;
        const gAnchor = project(GC, 0, 0);
        const gp = (X, Y, Z) => {
            const r = project(X, Y, Z || 0);
            return { x: gAnchor.x + GOAL_MAG * (r.x - gAnchor.x),
                     y: gAnchor.y + GOAL_MAG * (r.y - gAnchor.y) };
        };
        const gchain = pts => pts.map(q => {
            const r = gp(q[0], q[1], q[2] || 0);
            return r.x.toFixed(2) + ',' + r.y.toFixed(2);
        }).join(' ');
        const goal = draw.group().opacity(0);
        const quad = (pts, fill, sw) => goal.polygon(gchain(pts))
            .fill(fill).stroke({ color: 'rgba(255,255,255,0.34)', width: sw * GOAL_MAG });
        const bar  = (a, b, w, col) => {
            const A = gp(a[0], a[1], a[2]), B = gp(b[0], b[1], b[2]);
            goal.line(A.x, A.y, B.x, B.y).stroke({ color: col, width: w * GOAL_MAG, linecap: 'round' });
        };
        // Net panels (translucent) — back, two sides, roof.
        quad([[gx0,-NETD,GH],[gx1,-NETD,GH],[gx1,-NETD,0],[gx0,-NETD,0]], 'rgba(255,255,255,0.13)', 0.1);
        quad([[gx0,0,GH],[gx0,-NETD,GH],[gx0,-NETD,0],[gx0,0,0]],         'rgba(255,255,255,0.10)', 0.09);
        quad([[gx1,0,GH],[gx1,-NETD,GH],[gx1,-NETD,0],[gx1,0,0]],         'rgba(255,255,255,0.10)', 0.09);
        quad([[gx0,0,GH],[gx1,0,GH],[gx1,-NETD,GH],[gx0,-NETD,GH]],       'rgba(255,255,255,0.07)', 0.09);
        // Net mesh hints on the back panel.
        for (let k = 1; k <= 3; k++) {
            const t = k / 4;
            bar([gx0+(gx1-gx0)*t,-NETD,0],[gx0+(gx1-gx0)*t,-NETD,GH], 0.09, 'rgba(255,255,255,0.26)');
            bar([gx0,-NETD,GH*t],[gx1,-NETD,GH*t], 0.08, 'rgba(255,255,255,0.22)');
        }
        // Back frame, far post and crossbar. The near (front) post is drawn
        // later — after the keeper — so it correctly stands in front of him.
        bar([gx0,-NETD,0],[gx0,-NETD,GH], 0.2, '#d9d9d9');
        bar([gx1,-NETD,0],[gx1,-NETD,GH], 0.2, '#d9d9d9');
        bar([gx0,-NETD,GH],[gx1,-NETD,GH], 0.2, '#d9d9d9');
        bar([gx1,0,0],[gx1,0,GH], 0.42, '#FFFFFF');
        bar([gx0,0,GH],[gx1,0,GH], 0.42, '#FFFFFF');
        setTimeout(() => goal.animate(380).opacity(1), 150);

        // ── Players (GK + box), placed on the ground & depth-sorted ──────
        const place = (wx, wy, player, color, opts) => {
            opts = opts || {};
            const foot = project(wx, wy, 0);
            const s = figScale(foot.depth);
            const g = draw.group().opacity(0);
            // ground shadow is now drawn by _figure / _backFigure itself
            if (opts.back) NS._backFigure(g, foot.x, foot.y - 6 * s, player, color, s, opts.stance || 'default');
            else           NS._figure(g, foot.x, foot.y - 6 * s, player, color, s, opts.gesture || 'default', opts.stance || 'default');
            return g;
        };

        // GK + players in the box. Sorted far → near BEFORE drawing so the
        // SVG paint order makes nearer figures overlap the ones behind them.
        const cast = [
            { wx: GC,   wy: 0.7,  player: gkPlayer,        color: gkColor,    gesture: 'spread' },
            { wx: 25.5, wy: 6.0,  player: boxDefenders[0], color: defColor },
            { wx: 29.5, wy: 4.5,  player: boxAttackers[0], color: takerColor },
            { wx: 33.0, wy: 8.0,  player: boxAttackers[1], color: takerColor },
            { wx: 37.0, wy: 6.5,  player: boxDefenders[1], color: defColor },
            { wx: 30.5, wy: 12.0, player: boxAttackers[2], color: takerColor },
        ];
        cast.sort((a, b) => project(b.wx, b.wy, 0).depth - project(a.wx, a.wy, 0).depth);
        cast.forEach((c, i) => {
            // GK keeps his planted ready stance; box players get a little
            // jostling variety so they don't all stand rigidly to attention.
            const stance = c.gesture === 'spread' ? 'default' : (i % 2 ? 'default' : 'stride');
            const g = place(c.wx, c.wy, c.player, c.color, { gesture: c.gesture, stance });
            setTimeout(() => g.animate(280).opacity(0.97), 350 + i * 70);
        });

        // ── Near post — drawn AFTER the keeper so the post correctly stands
        //    in front of him (the keeper is deeper than the near post) ────
        const nearPost = draw.group().opacity(0);
        const npA = gp(gx0, 0, 0), npB = gp(gx0, 0, GH);
        nearPost.line(npA.x, npA.y, npB.x, npB.y)
            .stroke({ color: '#FFFFFF', width: 0.42 * GOAL_MAG, linecap: 'round' });
        setTimeout(() => nearPost.animate(380).opacity(1), 150);

        // ── Corner flag — planted exactly on the corner, where the goal
        //    line meets the touchline ───────────────────────────────────
        const fb = project(0, 0, 0);
        const fs = figScale(fb.depth);
        const flag = draw.group().opacity(0);
        const poleH = 13 * fs, poleW = 0.55 * fs;
        flag.rect(poleW, poleH).fill('#FFFFFF').stroke({ color: ink, width: 0.15 })
            .move(fb.x - poleW / 2, fb.y - poleH);
        flag.polygon(
            `${fb.x},${fb.y - poleH} ` +
            `${fb.x + 6 * fs},${fb.y - poleH + 1.7 * fs} ` +
            `${fb.x},${fb.y - poleH + 3.4 * fs}`
        ).fill('#FFD700').stroke({ color: ink, width: 0.3 });
        flag.animate(350).opacity(1).delay(250);

        // ── Ball — inside the corner arc, on the taker's side of the pole ─
        const bp = project(ballSpot[0], ballSpot[1], 0.12);
        const bs = figScale(bp.depth);
        const ball = draw.group().opacity(0);
        ball.circle(2.1 * bs).fill('white').stroke({ color: ink, width: 0.3 }).center(bp.x, bp.y);
        ball.circle(0.42 * bs).fill(ink).center(bp.x - 0.5 * bs, bp.y - 0.45 * bs);
        ball.circle(0.42 * bs).fill(ink).center(bp.x + 0.5 * bs, bp.y + 0.4 * bs);
        setTimeout(() => ball.animate(300).opacity(1), 700);

        // ── Taker — standing OUTSIDE the pitch, seen from behind (the
        //    camera is over his shoulder) ───────────────────────────────
        const tp = project(takerSpot[0], takerSpot[1], 0);
        const ts = figScale(tp.depth);
        const taker = draw.group().opacity(0);
        NS._backFigure(taker, tp.x, tp.y - 6 * ts, takerPlayer, takerColor, ts, 'stride');
        setTimeout(() => taker.animate(380).opacity(1), 820);

        // ── Caption ──────────────────────────────────────────────────────
        const caption = draw.text('CORNER KICK')
            .font({ family: 'Arial', size: 5.5, weight: 'bold' })
            .fill('#FFD700').stroke({ color: ink, width: 0.3 })
            .center(50, 6).opacity(0);
        setTimeout(() => caption.animate(280).opacity(1), 320);
    }

    NS.corner = function (draw, p) {
        drawBackdrop(draw);
        drawObjects(draw, p);
        return 2000;
    };
})(window.DramaticScenes);
