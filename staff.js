/**
 * Staff — CM 01/02-style backroom team.
 *
 * Four roles, each affecting one part of the game:
 *   assistant — squad advice + a small match-day morale lift
 *   coach     — speeds player development in training
 *   scout     — assignable; reports reveal hidden potential + signings
 *   physio    — faster injury recovery, fewer training knocks
 *
 * Pure data + generation, no DOM. The gameplay effects are applied by
 * FootballSimulator (see _coachDevMult / _physioMult / _runScouting).
 */
class Staff {
    static ROLES = {
        assistant: { label: 'Assistant Manager', attr: 'Tactical',      icon: '🧑‍💼', max: 1 },
        coach:     { label: 'Coach',             attr: 'Coaching',      icon: '🎓',  max: 3 },
        scout:     { label: 'Scout',             attr: 'Judgement',     icon: '🔭',  max: 3 },
        physio:    { label: 'Physio',            attr: 'Physiotherapy', icon: '⚕️',  max: 2 },
    };

    static FIRST = [
        'James', 'David', 'Marco', 'Carlos', 'Andre', 'Pavel', 'Sergio', 'Lars',
        'Tien', 'Kenji', 'Diego', 'Paul', 'Stefan', 'Hassan', 'Bruno', 'Niall',
        'Yuki', 'Minh', 'Felix', 'Owen', 'Rui', 'Mateo', 'Karl', 'Sven', 'Hugo',
        'Ravi', 'Sandro', 'Lucas', 'Tomas', 'Iker', 'Gareth', 'Dieter', 'Aron',
    ];
    static LAST = [
        'Hill', 'Vargas', 'Bianchi', 'Novak', 'Mensah', 'Kovac', 'Hansen', 'Pham',
        'Tanaka', 'Silva', 'Moreau', 'Becker', 'Ferreira', 'Walsh', 'Romero',
        'Costa', 'Nguyen', 'Schmidt', 'Larsson', 'Khan', 'Adler', 'Marino',
        'Bauer', 'Reyes', 'Park', 'Ricci', 'Holt', 'Dubois', 'Wells', 'Ortiz',
    ];
    static FLAGS = ['🏴', '🇪🇸', '🇮🇹', '🇩🇪', '🇫🇷', '🇧🇷', '🇦🇷', '🇳🇱', '🇵🇹', '🇻🇳', '🇯🇵', '🇰🇷', '🇸🇪', '🇩🇰', '🌍'];

    // CM 01/02-style coaching philosophy — a coach (and the assistant)
    // has a preferred formation and playing style. They develop a squad
    // best when its setup matches their comfort zone (see _coachDevMult).
    static FORMATIONS = ['442', '433', '451', '532', '541', '352', '343'];
    static STYLES = ['attacking', 'balanced', 'defensive'];

    // Roles that carry a tactical philosophy.
    static _PHILOSOPHY_ROLES = { coach: true, assistant: true };

    static fmtFormation(f) {
        return (f || '442').split('').join('-');
    }

    // Fill in a coach/assistant's preferred formation + style if missing
    // (used to backfill staff saved before philosophies existed).
    static ensurePreferences(s) {
        if (!s || !Staff._PHILOSOPHY_ROLES[s.role]) return s;
        if (!s.preferredFormation) {
            s.preferredFormation =
                Staff.FORMATIONS[Math.floor(Math.random() * Staff.FORMATIONS.length)];
        }
        if (!s.preferredStyle) {
            s.preferredStyle =
                Staff.STYLES[Math.floor(Math.random() * Staff.STYLES.length)];
        }
        return s;
    }

    static _seq = 0;
    static _id() {
        Staff._seq += 1;
        return 's' + Date.now().toString(36) + Staff._seq.toString(36)
            + Math.floor(Math.random() * 1e4).toString(36);
    }

    // Quality 38..95, clustered around `center` via a 3-roll gaussian.
    static rollRating(center = 62, spread = 16) {
        let r = 0;
        for (let i = 0; i < 3; i++) r += Math.random();
        const g = (r / 3 - 0.5) * 2; // ≈ -1..+1, centre-weighted
        return Math.max(38, Math.min(95, Math.round(center + g * spread)));
    }

    // Weekly wage — rises steeply with quality so an elite coach is a
    // real budget commitment.
    static wageFor(rating) {
        return Math.round(80 + Math.pow(Math.max(0, rating - 38), 1.9) * 1.5);
    }

    // Effectiveness 0..1 — 38 → 0, 95 → 1. The single curve every
    // staff gameplay effect is derived from.
    static eff(rating) {
        return Math.max(0, Math.min(1, ((rating || 50) - 38) / 57));
    }

    static generate(role, opts = {}) {
        const rating = opts.rating != null
            ? opts.rating
            : Staff.rollRating(opts.center, opts.spread);
        const fi = Staff.FIRST[Math.floor(Math.random() * Staff.FIRST.length)];
        const la = Staff.LAST[Math.floor(Math.random() * Staff.LAST.length)];
        const s = {
            id: Staff._id(),
            role,
            name: fi + ' ' + la,
            flag: Staff.FLAGS[Math.floor(Math.random() * Staff.FLAGS.length)],
            age: 36 + Math.floor(Math.random() * 26), // 36–61
            rating,
            wage: Staff.wageFor(rating),
            assignment: null, // scouts only — a scouting brief label
        };
        // Coaches + the assistant carry a tactical philosophy.
        Staff.ensurePreferences(s);
        return s;
    }

    // A fresh hire market — a spread of roles and qualities.
    static generateMarket(n = 22) {
        const roles = Object.keys(Staff.ROLES);
        const out = [];
        for (let i = 0; i < n; i++) {
            const role = roles[Math.floor(Math.random() * roles.length)];
            // Most are journeymen; a few standouts.
            const center = Math.random() < 0.18 ? 80 : 60;
            out.push(Staff.generate(role, { center, spread: 14 }));
        }
        return out;
    }

    // A modest backroom for a brand-new save — one of each, mid quality.
    static starterStaff() {
        return [
            Staff.generate('assistant', { center: 58, spread: 7 }),
            Staff.generate('coach',     { center: 58, spread: 7 }),
            Staff.generate('scout',     { center: 56, spread: 7 }),
            Staff.generate('physio',    { center: 58, spread: 7 }),
        ];
    }

    // Scouting briefs a scout can be assigned to.
    static SCOUT_BRIEFS = [
        'Best available',
        'Young prospects',
        'Bargain free agents',
        'Proven goalscorers',
        'Defensive options',
    ];
}

if (typeof module !== 'undefined' && module.exports) module.exports = Staff;
