/**
 * Kick-off scene — the pitch seen from behind the attacking team (team A),
 * looking up toward the opposition goal at the far end.
 *
 *   - The opposition goal + penalty area + keeper sit at the far end, which
 *     runs deep up toward the stand.
 *   - The ball is on the centre spot, with team A's two forwards beside it.
 *   - Both full XIs (11 a side) are spread across their own halves.
 *   - Players carry a gentle perspective (nearer the camera = a bit bigger),
 *     a small height nudge, and varied standing poses.
 *
 * drawBackdrop — stadium, pitch, far goal, penalty area, halfway / circle.
 * drawObjects  — flash, both XIs, keeper, ref, ball, caption.
 *
 * Payload: attackTeam, defendTeam (player arrays), attackColor, defendColor,
 *          minute (optional), label (optional, defaults to 'KICK OFF').
 */
(function (NS) {

    // Opposition goal frame (far end) — shared by backdrop + keeper placement.
    const GX0 = 41, GX1 = 59, GTOP = 11.5, GBASE = 22;
    const HALFWAY = 60;   // halfway line — pushed down so the far half is long

    function drawBackdrop(draw) {
        const ink = '#0a0a0a';
        const line = '#FFFFFF';

        // Sky → stand (compact — the far stand reads as a thin distant band)
        const sky = draw.gradient('linear', add => {
            add.stop(0, '#0a1428');
            add.stop(1, '#1c3960');
        }).from(0, 0).to(0, 1);
        draw.rect(100, 2).fill(sky);
        draw.rect(100, 1.2).fill('#2a2a2a').move(0, 2);

        // Crowd — three compact rows of multi-coloured dots
        const crowdColors = ['#cc0000','#1133cc','#dddd00','#cc6600','#ff00ff','#00CCCC','#FFFFFF','#22C55E','#A855F7'];
        for (let row = 0; row < 3; row++) {
            for (let col = 0; col < 44; col++) {
                const cx = col * 2.31 + 0.6 + (row % 2 ? 1.15 : 0);
                const cy = 4.5 + row * 1.5;
                const color = crowdColors[Math.floor(Math.random() * crowdColors.length)];
                draw.circle(0.92).fill(color).stroke({ color: ink, width: 0.1 }).center(cx, cy).opacity(0.9);
            }
        }

        // Hoarding (barrier + white panel + advert blocks)
        draw.rect(100, 0.8).fill('#444').move(0, 8.6);
        draw.rect(100, 1.0).fill('#FFFFFF').move(0, 9.4).opacity(0.85);
        for (let i = 0; i < 5; i++) {
            const adv = crowdColors[Math.floor(Math.random() * crowdColors.length)];
            draw.rect(18, 1.0).fill(adv).move(i * 20, 9.5).opacity(0.45);
        }

        // Pitch — opaque green + perspective mowing stripes. It runs deep up
        // toward the stand so the far half has plenty of length.
        draw.rect(100, 89.6).fill('#1a7a1a').move(0, 10.4);
        [
            { y: 14, h: 6 }, { y: 30, h: 10 }, { y: 52, h: 15 }, { y: 80, h: 16 },
        ].forEach(b => {
            draw.rect(100, b.h).fill('#268f26').move(0, b.y).opacity(0.5);
        });

        // ── Opposition goal at the far end ───────────────────────────────
        draw.line(0, GBASE, 100, GBASE).stroke({ color: line, width: 0.4, opacity: 0.5 });
        draw.rect(GX1 - GX0, GBASE - GTOP).fill('rgba(255,255,255,0.10)').move(GX0, GTOP);
        for (let i = 1; i <= 3; i++) {
            const x = GX0 + (GX1 - GX0) * i / 4;
            draw.line(x, GTOP, x, GBASE).stroke({ color: 'rgba(255,255,255,0.3)', width: 0.16 });
        }
        for (let i = 1; i <= 2; i++) {
            const y = GTOP + (GBASE - GTOP) * i / 3;
            draw.line(GX0, y, GX1, y).stroke({ color: 'rgba(255,255,255,0.3)', width: 0.16 });
        }
        draw.rect(0.8, GBASE - GTOP).fill(line).stroke({ color: ink, width: 0.18 }).move(GX0 - 0.4, GTOP);
        draw.rect(0.8, GBASE - GTOP).fill(line).stroke({ color: ink, width: 0.18 }).move(GX1 - 0.4, GTOP);
        draw.rect(GX1 - GX0 + 0.8, 0.8).fill(line).stroke({ color: ink, width: 0.18 }).move(GX0 - 0.4, GTOP - 0.4);

        // ── Opposition penalty area + 6-yard box (perspective taper) ─────
        const pw = 0.5;
        draw.line(30, GBASE, 20, 39).stroke({ color: line, width: pw });
        draw.line(20, 39, 80, 39).stroke({ color: line, width: pw });
        draw.line(80, 39, 70, GBASE).stroke({ color: line, width: pw });
        draw.line(38, GBASE, 35, 28).stroke({ color: line, width: pw });
        draw.line(35, 28, 65, 28).stroke({ color: line, width: pw });
        draw.line(65, 28, 62, GBASE).stroke({ color: line, width: pw });
        draw.circle(0.7).fill(line).center(50, 32);
        draw.path('M 42,39 Q 50,43.5 58,39').fill('none').stroke({ color: line, width: pw });

        // Halfway line + centre circle (perspective ellipse) + centre spot
        draw.line(0, HALFWAY, 100, HALFWAY).stroke({ color: line, width: 0.6 });
        draw.ellipse(46, 16).center(50, HALFWAY).fill('none').stroke({ color: line, width: 0.6 });
        draw.circle(0.9).fill(line).center(50, HALFWAY);
    }

    function drawObjects(draw, p) {
        const attackTeam = Array.isArray(p.attackTeam) ? p.attackTeam : [];
        const defendTeam = Array.isArray(p.defendTeam) ? p.defendTeam : [];
        const takerColor = p.attackColor || p.takerColor || '#FFD700';
        const altColor   = p.defendColor || p.altColor   || '#3B82F6';
        // Goalkeeper kit — a distinct neon colour, same default the other
        // scenes use, so the keeper never blends into his outfield team.
        const gkColor    = p.gkColor     || '#39FF14';
        const ink = '#0a0a0a';

        const shuffled = arr => arr.slice().sort(() => 0.5 - Math.random());
        const atk = shuffled(attackTeam);
        const def = shuffled(defendTeam);
        const atkAll = atk.slice(0, 11);
        const gk     = def.find(q => q && q.position === 'GK') || def[0] || null;
        const defAll = [gk, ...def.filter(q => q !== gk)].slice(0, 11);

        NS._flashAndRings(draw, takerColor);

        // Figure size: one base size, with a gentle perspective (players
        // nearer the camera — lower on screen — render a bit bigger) and a
        // small nudge for the player's own height.
        const BASE = 0.7;
        const figScaleOf = (y, pl) => {
            const persp   = 1 + (y - 61) * 0.0055;
            const h       = (pl && pl.height) || 180;
            const heightF = 1 + ((h - 180) / 180) * 0.6;
            return BASE * persp * heightF;
        };

        // Team A — two forwards on the centre spot, nine across their own half.
        const atkSpots = [
            { x: 46, y: 56 }, { x: 54, y: 56 },
            { x: 30, y: 70 }, { x: 50, y: 70 }, { x: 70, y: 70 },
            { x: 18, y: 81 }, { x: 40, y: 81 }, { x: 60, y: 81 }, { x: 82, y: 81 },
            { x: 38, y: 92 }, { x: 62, y: 92 },
        ];
        // Defending team — keeper in the goal, ten outfielders spread across
        // their (long) half.
        const defSpots = [
            { x: 50, y: 18.5, gesture: 'spread' },
            { x: 28, y: 28 }, { x: 45, y: 28 }, { x: 55, y: 28 }, { x: 72, y: 28 },
            { x: 18, y: 41 }, { x: 38, y: 41 }, { x: 62, y: 41 }, { x: 82, y: 41 },
            { x: 24, y: 54 }, { x: 76, y: 54 },
        ];

        // Draw all 22 back-to-front so nearer players overlap farther ones.
        // defSpots[0] is the keeper by the opposition goal — he wears the GK kit.
        const all = [
            ...atkSpots.map((s, i) => ({ ...s, player: atkAll[i], color: takerColor })),
            ...defSpots.map((s, i) => ({ ...s, player: defAll[i], color: i === 0 ? gkColor : altColor })),
        ].sort((a, b) => a.y - b.y);

        // Vary the standing pose so players don't all look identical — the
        // keeper keeps his 'spread' ready stance; everyone else gets a mix
        // of hands-at-side, hands-on-hips and hands-on-head.
        const GPOOL = ['default', 'hips', 'default', 'onHead', 'hips', 'default'];
        const SPOOL = ['default', 'default', 'stride', 'default', 'stride', 'default'];
        all.forEach((o, i) => {
            const g = draw.group().opacity(0);
            const num = ((o.player && o.player.number) || (i + 1));
            const gesture = o.gesture || GPOOL[num % GPOOL.length];
            // Keeper keeps his planted ready stance; outfielders get a
            // little weight-shift variety so the line-up isn't 22 clones.
            const stance = o.gesture === 'spread' ? 'default' : SPOOL[num % SPOOL.length];
            NS._figure(g, o.x, o.y, o.player, o.color, figScaleOf(o.y, o.player), gesture, stance);
            setTimeout(() => g.animate(220).opacity(0.95), 320 + i * 22);
        });

        // Referee, off toward the touchline.
        const ref = draw.group().opacity(0);
        ref.rect(4.5, 8).fill('#000000').stroke({ color: ink, width: 0.35 }).center(86, 64).radius(0.5);
        ref.circle(2.6).fill('#F5CBA7').stroke({ color: ink, width: 0.3 }).center(86, 59);
        ref.rect(1.4, 5).fill('#1f1f1f').stroke({ color: ink, width: 0.2 }).center(85, 70);
        ref.rect(1.4, 5).fill('#1f1f1f').stroke({ color: ink, width: 0.2 }).center(87, 70);
        ref.circle(1).fill('#C0C0C0').stroke({ color: ink, width: 0.25 }).center(87.6, 59);
        setTimeout(() => ref.animate(300).opacity(1), 700);

        // Ball on the centre spot, between the two forwards' feet.
        const ball = draw.group().opacity(0);
        ball.circle(2.2).fill('white').stroke({ color: ink, width: 0.4 }).center(50, HALFWAY);
        ball.circle(0.45).fill(ink).center(49.4, HALFWAY - 0.5);
        ball.circle(0.45).fill(ink).center(50.6, HALFWAY + 0.5);
        setTimeout(() => ball.animate(280).opacity(1), 1000);

        // Caption
        const caption = draw.text(p.label || 'KICK OFF')
            .font({ family: 'Arial', size: 6.5, weight: 'bold' })
            .fill('#FFD700').stroke({ color: ink, width: 0.35 })
            .center(50, 3).opacity(0);
        setTimeout(() => caption.animate(280).opacity(1), 350);

        if (p.minute != null) {
            const sub = draw.text(`${p.minute}'`)
                .font({ family: 'Arial', size: 4 })
                .fill('white').stroke({ color: ink, width: 0.15 })
                .center(50, 96).opacity(0);
            setTimeout(() => sub.animate(280).opacity(1), 500);
        }
    }

    NS.kickoff = function (draw, p) {
        drawBackdrop(draw);
        drawObjects(draw, p);
        return 2200;
    };
})(window.DramaticScenes);
