/**
 * CelebrationScene — a parametric SVG of a champion squad on the pitch
 * with the cup lifted at centre. Used as hero artwork on the
 * Competition detail page, the Season Review screen, and inside the
 * Champions news bulletin.
 *
 * The renderer is self-contained (returns an SVG string) and reuses
 * CompetitionEngine.trophySVG so the correct cup design is embedded
 * per competition. The starting XI fills two rows (6 standing + 4
 * kneeling) with the captain at centre lifting the trophy. The manager
 * and assistant flank them in suits, the crowd dots tint to the club
 * colour, and confetti rains down from a floodlit night sky.
 *
 * The XI is drawn with DramaticScenes._figure — the same builder the
 * squad photo uses — so heads carry the player's real avatar face and
 * the proportions match what the user sees elsewhere in the game.
 * Falls back to a simple hand-rolled silhouette when SVG.js isn't
 * loaded (Node test environment), keeping verification deterministic.
 *
 * Usage:
 *   CelebrationScene.renderSVG({
 *     clubName, competitionName, year,
 *     jerseyColor, comp,
 *     players,        // array of up to 11 player objects (XI)
 *     captain,        // optional player object — defaults to top-rated
 *     manager,        // { name, ... } — left-flank suit figure
 *     assistant,      // optional — right-flank suit figure
 *   })  →  SVG string
 */
(function () {
  "use strict";

  function escapeXML(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  // Short-form caption for the celebration scene. Routes through the
  // central Team.shortName helper when available so the captions match
  // the rest of the app — first-initial + last for Western names
  // ("C. Cuesta"), last-initial + middle-initials + given for
  // last_first cultures ("N. V. Dương"). Falls back to a local
  // replica when Team isn't defined (Node verifier path).
  function shortName(player) {
    if (
      typeof Team !== "undefined" &&
      typeof Team.shortName === "function"
    ) {
      const out = Team.shortName(player);
      // Tighten very long captions so they fit under the figure.
      return out.length > 16 ? out.slice(0, 15) + "…" : out;
    }
    // Standalone fallback — keep the new spec even without Team.
    const n = String((player && player.name) || "").trim();
    if (!n) return "";
    const parts = n.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0];
    const initial = (w) => {
      const ch = Array.from(String(w || ""))[0] || "";
      return ch ? ch.toLocaleUpperCase() : "";
    };
    let out;
    if (player && player.nameFormat === "last_first") {
      const last = parts[0];
      const given = parts[parts.length - 1];
      out = parts.length >= 3
        ? `${initial(last)}. ${parts.slice(1, -1).map(initial).join(". ")}. ${given}`
        : `${initial(last)}. ${given}`;
    } else {
      out = `${initial(parts[0])}. ${parts[parts.length - 1]}`;
    }
    return out.length > 16 ? out.slice(0, 15) + "…" : out;
  }

  // Skin + hair from the player's avatar (regenerated on demand via
  // Team.playerAvatar). Falls back to neutral colours on missing data.
  function figureColors(player) {
    let skin = "#F5CBA7",
      hair = "#3B1F0A";
    try {
      const av =
        typeof Team !== "undefined" && Team.playerAvatar
          ? Team.playerAvatar(player)
          : player && player.avatar;
      if (av) {
        if (av.skin) skin = av.skin;
        if (av.hair) hair = av.hair;
      }
    } catch (e) {}
    return { skin, hair };
  }

  // ── DramaticScenes figure path (browser) ──────────────────────────
  // True when we have everything needed to use the squad-photo builder:
  // SVG.js (window.SVG) + DramaticScenes._figure.
  function hasDramaticFigure() {
    return (
      typeof window !== "undefined" &&
      typeof SVG !== "undefined" &&
      typeof DramaticScenes !== "undefined" &&
      typeof DramaticScenes._figure === "function"
    );
  }

  // Hydrate p.avatar so _figure / _suitFigure can read a real face.
  // _figure tolerates a missing avatar but the face image (and the
  // skin/hair/build colour overrides) only render when avatar is present
  // — without this the manager + assistant would share default skin,
  // hair, and build and look like cardboard cutouts of each other.
  //
  // Players: route through Team.playerAvatar (caches on the object).
  // Staff (managers, assistants, coaches): they have a string id and
  // a role but no avatar field — generate one directly via
  // AvatarGenerator seeded off the id, and cache it on the object.
  function hydrateAvatar(person) {
    if (!person) return person;
    if (person.avatar) return person;
    try {
      // Players carry a position/number; staff carry a role.
      const isStaff = !!person.role && !person.position && person.number == null;
      if (isStaff) {
        if (typeof AvatarGenerator !== "undefined") {
          const seed = person.id != null ? person.id : person.name || "staff";
          person.avatar = AvatarGenerator.generateAvatar(seed, null, {
            age: person.age || 48,
            nation: person.nationName ? { name: person.nationName } : null,
          });
        }
      } else if (typeof Team !== "undefined" && Team.playerAvatar) {
        Team.playerAvatar(person);
      }
    } catch (e) {}
    return person;
  }

  // Render one DramaticScenes._figure into a detached SVG.js doc,
  // extract the inner markup, and wrap it in a transform that places
  // it at (cx, cy) on the celebration canvas at `scale`. The local
  // frame is sized so any arm pose (spread, onHead) stays inside.
  function dramaticFigure(player, jerseyColor, cx, cy, scale, gesture, stance) {
    if (!hasDramaticFigure()) return "";
    hydrateAvatar(player);
    const FW = 22,
      FH = 22,
      FX = 11,
      FY = 13;
    let inner = "";
    try {
      const draw = SVG().size(FW, FH).viewbox(0, 0, FW, FH);
      DramaticScenes._figure(
        draw.group(),
        FX,
        FY,
        player,
        jerseyColor,
        1,
        gesture || "default",
        stance || "default",
      );
      inner = draw
        .svg()
        .replace(/^<svg[^>]*>/, "")
        .replace(/<\/svg>\s*$/, "");
    } catch (e) {
      return "";
    }
    const s = scale;
    const tx = (cx - FX * s).toFixed(2);
    const ty = (cy - FY * s).toFixed(2);
    return `<g transform="matrix(${s} 0 0 ${s} ${tx} ${ty})">${inner}</g>`;
  }

  // Suit version — uses DramaticScenes._suitFigure for the manager +
  // assistant so they share the same proportions and avatar-face
  // pipeline as the players, but with full-length suit sleeves,
  // trousers, lapels, dress shirt + tie, and dress shoes.
  function hasDramaticSuit() {
    return (
      hasDramaticFigure() && typeof DramaticScenes._suitFigure === "function"
    );
  }
  function dramaticSuit(person, suitColor, tieColor, cx, cy, scale, gesture) {
    if (!hasDramaticSuit()) return "";
    hydrateAvatar(person);
    const FW = 22,
      FH = 22,
      FX = 11,
      FY = 13;
    let inner = "";
    try {
      const draw = SVG().size(FW, FH).viewbox(0, 0, FW, FH);
      DramaticScenes._suitFigure(
        draw.group(),
        FX,
        FY,
        person,
        suitColor,
        tieColor,
        1,
        gesture || "default",
      );
      inner = draw
        .svg()
        .replace(/^<svg[^>]*>/, "")
        .replace(/<\/svg>\s*$/, "");
    } catch (e) {
      return "";
    }
    const s = scale;
    const tx = (cx - FX * s).toFixed(2);
    const ty = (cy - FY * s).toFixed(2);
    return `<g transform="matrix(${s} 0 0 ${s} ${tx} ${ty})">${inner}</g>`;
  }

  // ── Hand-rolled fallback figures (Node test path) ─────────────────
  // Kept so the verification harness can still run head-less and
  // produce something visually sensible if SVG.js fails to load.

  function numberColor(jersey) {
    if (!jersey) return "#FFFFFF";
    const m = String(jersey).replace("#", "");
    if (m.length < 6) return "#FFFFFF";
    const r = parseInt(m.slice(0, 2), 16),
      g = parseInt(m.slice(2, 4), 16),
      b = parseInt(m.slice(4, 6), 16);
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    return luma > 175 ? "#1A1A1A" : "#FFFFFF";
  }

  function fbStanding(x, y, jersey, skin, hair, opts) {
    const o = opts || {};
    const numText =
      o.number != null
        ? `<text x="${x}" y="${y - 25}" text-anchor="middle" font-family="-apple-system, sans-serif" font-size="9" font-weight="500" fill="${numberColor(jersey)}" opacity="0.85">${o.number}</text>`
        : "";
    return (
      `<g class="cs-fb-fig">` +
      `<circle cx="${x}" cy="${y - 50}" r="9" fill="${skin}"/>` +
      `<path d="M ${x - 9} ${y - 55} Q ${x} ${y - 64} ${x + 9} ${y - 55} L ${x + 9} ${y - 49} L ${x - 9} ${y - 49} Z" fill="${hair}"/>` +
      `<rect x="${x - 11}" y="${y - 42}" width="22" height="24" rx="3" fill="${jersey}"/>` +
      numText +
      `<rect x="${x - 8}" y="${y - 9}" width="6" height="13" fill="${skin}"/>` +
      `<rect x="${x + 2}" y="${y - 9}" width="6" height="13" fill="${skin}"/>` +
      `<rect x="${x - 9}" y="${y + 4}" width="8" height="6" fill="#FAFAFA"/>` +
      `<rect x="${x + 1}" y="${y + 4}" width="8" height="6" fill="#FAFAFA"/>` +
      `</g>`
    );
  }
  function fbKneeling(x, y, jersey, skin, hair, opts) {
    const o = opts || {};
    const numText =
      o.number != null
        ? `<text x="${x}" y="${y - 17}" text-anchor="middle" font-family="-apple-system, sans-serif" font-size="8" font-weight="500" fill="${numberColor(jersey)}" opacity="0.85">${o.number}</text>`
        : "";
    return (
      `<g class="cs-fb-fig">` +
      `<circle cx="${x}" cy="${y - 38}" r="8" fill="${skin}"/>` +
      `<path d="M ${x - 8} ${y - 42} Q ${x} ${y - 50} ${x + 8} ${y - 42} L ${x + 8} ${y - 37} L ${x - 8} ${y - 37} Z" fill="${hair}"/>` +
      `<rect x="${x - 10}" y="${y - 30}" width="20" height="20" rx="3" fill="${jersey}"/>` +
      numText +
      `<rect x="${x - 9}" y="${y - 10}" width="18" height="8" fill="#FAFAFA"/>` +
      `<path d="M ${x - 7} ${y - 2} L ${x - 12} ${y + 8} L ${x - 5} ${y + 8} Z" fill="${skin}"/>` +
      `<path d="M ${x + 7} ${y - 2} L ${x + 12} ${y + 8} L ${x + 5} ${y + 8} Z" fill="${skin}"/>` +
      `</g>`
    );
  }
  function fbCaptain(x, y, jersey, skin, hair, opts) {
    const o = opts || {};
    const numText =
      o.number != null
        ? `<text x="${x}" y="${y - 25}" text-anchor="middle" font-family="-apple-system, sans-serif" font-size="9" font-weight="500" fill="${numberColor(jersey)}" opacity="0.85">${o.number}</text>`
        : "";
    return (
      `<g class="cs-fb-fig cs-fb-captain">` +
      `<circle cx="${x}" cy="${y - 50}" r="9" fill="${skin}"/>` +
      `<path d="M ${x - 9} ${y - 55} Q ${x} ${y - 64} ${x + 9} ${y - 55} L ${x + 9} ${y - 49} L ${x - 9} ${y - 49} Z" fill="${hair}"/>` +
      `<rect x="${x - 12}" y="${y - 42}" width="24" height="26" rx="3" fill="${jersey}"/>` +
      numText +
      `<path d="M ${x - 12} ${y - 42} Q ${x - 16} ${y - 100} ${x - 7} ${y - 160}" stroke="${skin}" stroke-width="6" stroke-linecap="round" fill="none"/>` +
      `<path d="M ${x + 12} ${y - 42} Q ${x + 16} ${y - 100} ${x + 7} ${y - 160}" stroke="${skin}" stroke-width="6" stroke-linecap="round" fill="none"/>` +
      `<rect x="${x - 8}" y="${y - 7}" width="6" height="13" fill="${skin}"/>` +
      `<rect x="${x + 2}" y="${y - 7}" width="6" height="13" fill="${skin}"/>` +
      `</g>`
    );
  }

  // Staff suit figure — used for manager + assistant on the touchline.
  // Kept as a flat silhouette since they aren't players and shouldn't
  // adopt the active jersey-figure styling.
  function suitFigure(x, y, suitColor, tieColor, skin, hair) {
    return (
      `<g class="cs-suit">` +
      `<circle cx="${x}" cy="${y - 50}" r="9" fill="${skin}"/>` +
      `<path d="M ${x - 9} ${y - 55} Q ${x} ${y - 62} ${x + 9} ${y - 55} L ${x + 9} ${y - 49} L ${x - 9} ${y - 49} Z" fill="${hair}"/>` +
      `<rect x="${x - 13}" y="${y - 42}" width="26" height="30" rx="3" fill="${suitColor}"/>` +
      `<path d="M ${x - 6} ${y - 42} L ${x} ${y - 32} L ${x + 6} ${y - 42} Z" fill="#FAFAFA"/>` +
      `<rect x="${x - 2}" y="${y - 38}" width="4" height="14" fill="${tieColor}"/>` +
      `<path d="M ${x - 13} ${y - 40} L ${x - 22} ${y - 58} L ${x - 18} ${y - 66}" stroke="${skin}" stroke-width="5" stroke-linecap="round" fill="none"/>` +
      `<path d="M ${x + 13} ${y - 40} L ${x + 22} ${y - 58} L ${x + 18} ${y - 66}" stroke="${skin}" stroke-width="5" stroke-linecap="round" fill="none"/>` +
      `<rect x="${x - 11}" y="${y - 12}" width="9" height="22" fill="${suitColor}"/>` +
      `<rect x="${x + 2}" y="${y - 12}" width="9" height="22" fill="${suitColor}"/>` +
      `<rect x="${x - 12}" y="${y + 10}" width="11" height="4" fill="#0E0E14"/>` +
      `<rect x="${x + 1}" y="${y + 10}" width="11" height="4" fill="#0E0E14"/>` +
      `</g>`
    );
  }

  // Name caption — white text on a semi-transparent dark pill so the
  // surname reads cleanly against the pitch / crowd / confetti behind.
  // `text` is the raw surname (not yet XML-escaped). x/y position the
  // text; the pill is sized from the text length and centred on x.
  function caption(x, y, text) {
    if (!text) return "";
    const t = escapeXML(text);
    const fontSize = 9;
    const charW = fontSize * 0.58;                // ≈ avg glyph advance
    const padX = 5;
    const w = String(text).length * charW + padX * 2;
    const h = 12;
    const rectX = (x - w / 2).toFixed(1);
    const rectY = (y - 9).toFixed(1);
    return (
      `<rect x="${rectX}" y="${rectY}" width="${w.toFixed(1)}" height="${h}" rx="3" ` +
      `fill="#0B0B12" fill-opacity="0.7" stroke="#FFD66E" stroke-width="0.5" stroke-opacity="0.55"/>` +
      `<text x="${x}" y="${y}" text-anchor="middle" ` +
      `font-family="-apple-system, sans-serif" font-size="${fontSize}" font-weight="600" ` +
      `fill="#FFFFFF">${t}</text>`
    );
  }

  // Embed the competition's CompetitionEngine.trophySVG at (cx, cy).
  // trophySVG uses a global UID counter for its gradient ids (ct1, ct2…),
  // which makes consecutive calls non-deterministic. We normalize those
  // ids to a stable suffix derived from `seedStr` so the same comp +
  // seed always produces identical markup.
  function embeddedTrophy(comp, cx, cy, size, seedStr) {
    if (typeof CompetitionEngine === "undefined" || !CompetitionEngine.trophySVG)
      return "";
    let raw = "";
    try {
      raw = CompetitionEngine.trophySVG(comp || {}, size);
    } catch (e) {
      return "";
    }
    const key = String(seedStr || (comp && (comp.id || comp.name || "")) || "x");
    let h = 0;
    for (let i = 0; i < key.length; i++) h = ((h * 31) + key.charCodeAt(i)) >>> 0;
    const stableSuffix = "s" + h.toString(36);
    const stable = String(raw).replace(/ct\d+/g, stableSuffix);
    const inner = stable
      .replace(/^<svg[^>]*>/, "")
      .replace(/<\/svg>\s*$/, "");
    const scale = size / 100;
    return (
      `<g transform="translate(${cx - size / 2}, ${cy - size * 0.55}) scale(${scale})">` +
      inner +
      `</g>`
    );
  }

  // ── Crowd ────────────────────────────────────────────────────────
  // A pseudo-random tinted-toward-club crowd. Seeded so a given club
  // gets the same crowd shape every render.
  function seededRandom(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function crowdRow(y, dy, rng, clubColor, dotR, gap) {
    const palette = [clubColor, clubColor, "#FFE07A", "#FAFAFA", "#1F4D8A"];
    let out = "";
    for (let x = gap; x < 680; x += gap) {
      const yy = y + Math.floor(rng() * 3) - 1 + (rng() > 0.5 ? dy : 0);
      const color = palette[Math.floor(rng() * palette.length)];
      out += `<circle cx="${x}" cy="${yy}" r="${dotR}" fill="${color}" fill-opacity="0.95"/>`;
    }
    return out;
  }

  // ── Confetti ─────────────────────────────────────────────────────
  function confetti(rng, clubColor) {
    const palette = [clubColor, "#FFE07A", "#FAFAFA", "#1F4D8A"];
    let out = "";
    for (let i = 0; i < 28; i++) {
      const x = Math.floor(rng() * 660) + 10;
      const y = Math.floor(rng() * 280) + 20;
      const r = Math.floor(rng() * 90) - 45;
      const c = palette[Math.floor(rng() * palette.length)];
      out += `<rect x="${x}" y="${y}" width="6" height="3" fill="${c}" transform="rotate(${r} ${x + 3} ${y + 1.5})"/>`;
    }
    return out;
  }

  // ── Pose pickers ────────────────────────────────────────────────
  // Mix of celebration arm gestures across the XI so it doesn't read
  // as a stiff line-up. Stable per-index so renders are deterministic.
  function backRowGesture(i) {
    return ["default", "hips", "default", "default", "hips", "default"][i % 6];
  }
  function backRowStance(i) {
    return ["default", "stride", "default", "stride", "default", "default"][i % 6];
  }
  function frontRowGesture(i) {
    return ["onHead", "spread", "spread", "onHead"][i % 4];
  }
  function frontRowStance(i) {
    return ["leap", "default", "default", "leap"][i % 4];
  }

  // ── Main render ──────────────────────────────────────────────────

  function renderSVG(opts) {
    const o = opts || {};
    const W = 680;
    const H = 500;
    const jersey = o.jerseyColor || "#D32F2F";
    const clubName = o.clubName || "";
    const competitionName = o.competitionName || "";
    const year = o.year || "";
    const players = Array.isArray(o.players) ? o.players.slice(0, 11) : [];

    // Captain: explicit, else top-overall in the XI, else first.
    let captain = o.captain || null;
    if (!captain && players.length) {
      captain = players
        .slice()
        .sort((a, b) => (b.overall || 0) - (a.overall || 0))[0];
    }
    const others = players.filter((p) => p !== captain);

    // Layout — XI fills the centre/right of the canvas, the left wing
    // is reserved for the coaches so they don't occlude any player.
    // 6 standing back row, 4 kneeling/celebrating front row, captain
    // at centre. Back row x-positions are pushed right of x=130 to
    // leave the touchline clear for the manager + assistant.
    const backX = [150, 220, 290, 420, 490, 560]; // 6 standing slots
    const frontX = [185, 255, 455, 525];           // 4 front slots
    const playerFeetBack = 400;
    const playerFeetFront = 455;
    const captainFeet = 425;
    const useDF = hasDramaticFigure();

    const backPlayers = others.slice(0, backX.length);
    const frontPlayers = others.slice(backX.length, backX.length + frontX.length);

    // Stable, jersey-seeded RNG so the same club gets the same crowd
    // and confetti every render.
    const seed = (function () {
      let s = 0;
      for (const ch of clubName + competitionName + year) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
      return s || 7;
    })();
    const rng = seededRandom(seed);

    // ── Build SVG fragments ──────────────────────────────────────
    const parts = [];

    parts.push(
      `<svg width="100%" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" class="celebration-scene-svg">`,
    );
    parts.push(`<title>${escapeXML(clubName)} — ${escapeXML(competitionName)} ${escapeXML(year)} champions</title>`);
    parts.push(
      `<desc>${escapeXML(clubName)} celebrate winning the ${escapeXML(competitionName)} ${escapeXML(year)}: captain lifts the cup at centre, teammates around, manager and assistant on the wings, confetti and a floodlit crowd.</desc>`,
    );

    // Defs
    parts.push(
      `<defs>` +
        `<linearGradient id="csSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0E1A35"/><stop offset="1" stop-color="#3D2C5F"/></linearGradient>` +
        `<linearGradient id="csPitch" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1E5E2C"/><stop offset="1" stop-color="#0E3D17"/></linearGradient>` +
        `<radialGradient id="csFlood" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFF4C0" stop-opacity="0.55"/><stop offset="1" stop-color="#FFF4C0" stop-opacity="0"/></radialGradient>` +
        `<radialGradient id="csTrophyGlow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFD66E" stop-opacity="0.7"/><stop offset="1" stop-color="#FFD66E" stop-opacity="0"/></radialGradient>` +
        `</defs>`,
    );

    // Sky + floodlight flares
    parts.push(`<rect width="${W}" height="290" fill="url(#csSky)"/>`);
    parts.push(`<ellipse cx="80" cy="40" rx="130" ry="70" fill="url(#csFlood)"/>`);
    parts.push(`<ellipse cx="600" cy="40" rx="130" ry="70" fill="url(#csFlood)"/>`);
    parts.push(`<ellipse cx="340" cy="20" rx="200" ry="55" fill="url(#csFlood)" opacity="0.4"/>`);

    // Stadium roof silhouette + upper tier
    parts.push(`<path d="M 0 160 L 90 130 L 200 120 L 340 112 L 480 120 L 590 130 L 680 160 L 680 200 L 0 200 Z" fill="#091322" opacity="0.92"/>`);
    parts.push(`<rect y="200" width="${W}" height="60" fill="#101D33"/>`);
    parts.push(`<line x1="0" y1="220" x2="${W}" y2="220" stroke="#000" stroke-width="1" opacity="0.5"/>`);
    parts.push(`<line x1="0" y1="240" x2="${W}" y2="240" stroke="#000" stroke-width="1" opacity="0.5"/>`);

    // Crowd
    parts.push(`<g>`);
    parts.push(crowdRow(208, 0, rng, jersey, 2.4, 16));
    parts.push(crowdRow(228, 0, rng, jersey, 2.4, 16));
    parts.push(crowdRow(248, 0, rng, jersey, 2.6, 18));
    parts.push(`</g>`);

    // Lower terrace (closer crowd)
    parts.push(`<rect y="260" width="${W}" height="30" fill="#162540"/>`);
    parts.push(`<g>`);
    parts.push(crowdRow(272, 0, rng, jersey, 3, 22));
    parts.push(`</g>`);

    // Pitch
    parts.push(`<rect y="290" width="${W}" height="150" fill="url(#csPitch)"/>`);
    parts.push(`<path d="M 200 290 Q 340 235 480 290" fill="none" stroke="#3B8B47" stroke-width="2" opacity="0.5"/>`);
    parts.push(`<line x1="340" y1="290" x2="340" y2="440" stroke="#3B8B47" stroke-width="1.5" opacity="0.3"/>`);

    // Banner
    const bannerTitle = "CHAMPIONS";
    const subtitleText =
      [clubName, competitionName, year].filter(Boolean).join(" · ");
    parts.push(`<rect x="220" y="8" width="240" height="32" fill="#0B0B12" stroke="#E2AC2E" stroke-width="2" rx="4"/>`);
    parts.push(`<text x="340" y="30" text-anchor="middle" font-family="-apple-system, sans-serif" font-size="16" font-weight="500" fill="#E2AC2E" letter-spacing="3">${bannerTitle}</text>`);
    if (subtitleText) {
      parts.push(`<text x="340" y="56" text-anchor="middle" font-family="-apple-system, sans-serif" font-size="12" font-weight="400" fill="#FFF4C0">${escapeXML(subtitleText)}</text>`);
    }

    // Confetti
    parts.push(`<g>${confetti(rng, jersey)}</g>`);

    // ── Figures ──────────────────────────────────────────────────
    // Paint order: back row first → trophy + captain → front row → staff.
    // This keeps the trophy in front of the back row but behind the
    // captain's hands, and lets the front-row kneelers overlap the
    // captain's torso when their bounding boxes brush.

    // Back row standing players.
    backPlayers.forEach((p, i) => {
      if (useDF) {
        parts.push(
          dramaticFigure(
            p,
            jersey,
            backX[i],
            playerFeetBack,
            10,
            backRowGesture(i),
            backRowStance(i),
          ),
        );
      } else {
        const c = figureColors(p);
        parts.push(
          fbStanding(backX[i], playerFeetBack, jersey, c.skin, c.hair, {
            number: p.number,
          }),
        );
      }
    });

    // Trophy glow + the embedded competition trophy lifted above the
    // captain. cy chosen so the trophy bottom sits just above the
    // captain's raised hands.
    parts.push(`<ellipse cx="340" cy="275" rx="70" ry="55" fill="url(#csTrophyGlow)"/>`);
    parts.push(embeddedTrophy(o.comp || null, 340, 280, 110, clubName + competitionName + year));

    // Captain — bigger scale than the rest, arms raised toward the cup.
    if (captain) {
      if (useDF) {
        parts.push(
          dramaticFigure(captain, jersey, 340, captainFeet, 12, "onHead", "leap"),
        );
      } else {
        const c = figureColors(captain);
        parts.push(
          fbCaptain(340, captainFeet, jersey, c.skin, c.hair, {
            number: captain.number,
          }),
        );
      }
    }

    // Front row — kneeling/celebrating. With _figure we use a smaller
    // scale + lower y plus 'leap'/'spread' poses to read as a hyped
    // front row. Without it we draw the simpler crouched fallback.
    frontPlayers.forEach((p, i) => {
      if (useDF) {
        parts.push(
          dramaticFigure(
            p,
            jersey,
            frontX[i],
            playerFeetFront,
            9,
            frontRowGesture(i),
            frontRowStance(i),
          ),
        );
      } else {
        const c = figureColors(p);
        parts.push(
          fbKneeling(frontX[i], playerFeetFront, jersey, c.skin, c.hair, {
            number: p.number,
          }),
        );
      }
    });

    // Manager + assistant clustered together on the left touchline.
    // Smaller scale than the players (8 vs 9–12) so the XI stays the
    // focal point. Manager throws an arm up ('pointUp'); assistant
    // claps along beside him. x=35 and x=85 keep both inside the canvas
    // and well clear of the leftmost back-row player at x=150.
    const useSF = hasDramaticSuit();
    const coachY = 418;
    const coachScale = 8;
    if (o.manager) {
      if (useSF) {
        parts.push(
          dramaticSuit(o.manager, "#1F2533", "#B41B22", 35, coachY, coachScale, "pointUp"),
        );
      } else {
        const mc = figureColors(o.manager);
        const hair = /^#?[8-9a-fA-F]/.test(mc.hair) ? mc.hair : "#8A8A8A";
        parts.push(suitFigure(35, coachY - 5, "#1F2533", "#B41B22", mc.skin, hair));
      }
      parts.push(caption(35, 478, shortName(o.manager) || "Manager"));
    }
    if (o.assistant) {
      if (useSF) {
        parts.push(
          dramaticSuit(o.assistant, "#2A2F3D", "#E2AC2E", 90, coachY, coachScale, "clap"),
        );
      } else {
        const ac = figureColors(o.assistant);
        const hair = /^#?[8-9a-fA-F]/.test(ac.hair) ? ac.hair : "#9A9A9A";
        parts.push(suitFigure(90, coachY - 5, "#2A2F3D", "#E2AC2E", ac.skin, hair));
      }
      parts.push(caption(90, 478, shortName(o.assistant) || "Assistant"));
    }

    // Name captions — back row (y=458, between figure feet and pitch
    // edge), front row + captain (y=478, just below the pitch).
    if (captain) parts.push(caption(340, 478, shortName(captain)));
    backPlayers.forEach((p, i) => parts.push(caption(backX[i], 458, shortName(p))));
    frontPlayers.forEach((p, i) => parts.push(caption(frontX[i], 478, shortName(p))));

    parts.push(`</svg>`);
    return parts.join("");
  }

  const CelebrationScene = { renderSVG };
  if (typeof window !== "undefined") window.CelebrationScene = CelebrationScene;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = CelebrationScene;
  }
})();
