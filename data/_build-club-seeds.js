#!/usr/bin/env node
/**
 * One-shot build script: augment data/clubs.json with squad-section seeding.
 *
 * Each club gets `seeds: { defence, midfield, attack }` — six-level scale:
 *   amateur < semipro < professional < national < elite < worldclass
 *
 * Derivation:
 *   1. Base level mapped from `reputation` (1-5), modulated by the club's
 *      country FIFA-ranking tier (top, strong, mid, weak).
 *   2. Hand-coded SECTION_OVERRIDES per club for iconic strengths/weaknesses
 *      (e.g. Atlético = worldclass defence, PSG = worldclass attack).
 *
 * Rerun manually whenever clubs.json gains entries:
 *   node data/_build-club-seeds.js
 */
const fs   = require('fs');
const path = require('path');

const CLUBS_PATH = path.join(__dirname, 'clubs.json');
const FIFA_PATH  = path.join(__dirname, 'fifa-rankings.json');

const clubsData = JSON.parse(fs.readFileSync(CLUBS_PATH, 'utf8'));
const fifaData  = JSON.parse(fs.readFileSync(FIFA_PATH, 'utf8'));

const LEVELS = ['amateur','semipro','professional','national','elite','worldclass'];

/** Look up a country's current FIFA rank for tier-modulation. */
const fifaByCode = {};
fifaData.countries.forEach(c => { fifaByCode[c.code] = c.currentRank || 200; });
function countryTier(code) {
  const r = fifaByCode[code] || 200;
  if (r <= 15)  return 'top';
  if (r <= 35)  return 'strong';
  if (r <= 80)  return 'mid';
  return 'weak';
}

/**
 * Base level (same for defence/midfield/attack unless overridden) derived
 * from reputation + country tier. Six-tier scale with `elite` slotted in
 * between national and worldclass — used as the default for rep-4 sides
 * in strong leagues, so worldclass is reserved for the absolute global
 * elite (rep 5 + per-club overrides).
 */
function baseLevel(rep, tier) {
  if (rep >= 5) return 'worldclass';
  if (rep === 4) {
    if (tier === 'top')    return 'elite';
    if (tier === 'strong') return 'elite';
    return 'national';
  }
  if (rep === 3) {
    if (tier === 'top')    return 'national';
    if (tier === 'strong') return 'national';
    if (tier === 'mid')    return 'professional';
    return 'semipro';
  }
  if (rep === 2) {
    if (tier === 'top')    return 'professional';
    if (tier === 'strong') return 'professional';
    if (tier === 'mid')    return 'semipro';
    return 'semipro';
  }
  return 'amateur';
}

const bump   = (lvl, n) => LEVELS[Math.max(0, Math.min(LEVELS.length - 1, LEVELS.indexOf(lvl) + n))];
const down   = (lvl, n) => bump(lvl, -n);

/**
 * Per-club section overrides — only where a real-world identity is strongly
 * defensive / attacking. Each value is a level string OR a relative delta
 * (e.g. '+1', '-1'). Omitted sections inherit the base level.
 */
const SECTION_OVERRIDES = {
  // ── Defensively elite ──
  ATM:    { defence: 'worldclass', midfield: 'elite',      attack: 'national' },
  INTER:  { defence: 'worldclass', midfield: 'worldclass', attack: 'elite' },
  JUVE:   { defence: 'worldclass', midfield: 'elite',      attack: 'national' },
  CFC:    { defence: 'elite',      midfield: 'elite',      attack: 'national' },
  AVFC:   { defence: '+1' },
  WOLVES: { defence: '+1' },
  NUFC:   { defence: '+1' },
  EVE:    { defence: '+1' },
  BHA:    { defence: '+1' },

  // ── Absolute world elite — the only clubs that get >1 worldclass section ──
  REAL:   { defence: 'worldclass', midfield: 'worldclass', attack: 'worldclass' },
  MCFC:   { defence: 'worldclass', midfield: 'worldclass', attack: 'worldclass' },
  LFC:    { defence: 'worldclass', midfield: 'worldclass', attack: 'elite' },
  AFC:    { defence: 'elite',      midfield: 'worldclass', attack: 'elite' },
  BAYERN: { defence: 'worldclass', midfield: 'worldclass', attack: 'worldclass' },
  BARC:   { defence: 'national',   midfield: 'worldclass', attack: 'worldclass' },
  PSG:    { defence: 'national',   midfield: 'elite',      attack: 'worldclass' },
  MILAN:  { defence: 'elite',      midfield: 'national',   attack: 'elite' },
  MANU:   { defence: 'national',   midfield: 'elite',      attack: 'worldclass' },
  THFC:   { defence: 'national',   midfield: 'national',   attack: 'elite' },
  NAPOLI: { defence: 'national',   midfield: 'elite',      attack: 'elite' },
  ROMA:   { defence: 'national',   midfield: 'national',   attack: 'national' },
  LAZIO:  { defence: 'national',   midfield: 'national',   attack: 'national' },

  // ── Continental contenders (rep 4) — elite, not worldclass ──
  BVB:    { midfield: 'elite',      attack: 'elite' },
  BAYER:  { midfield: 'elite',      attack: 'elite' },
  RBL:    { midfield: 'elite',      attack: 'national' },
  ATAL:   { midfield: 'national',   attack: 'elite' },
  AJAX:   { midfield: 'elite' },
  PSV:    { midfield: 'elite' },
  BENF:   { midfield: 'elite',      attack: 'elite' },
  PORTO:  { midfield: 'elite',      attack: 'national' },
  SPOR:   { midfield: 'national' },

  // ── Saudi Pro League — heavy attacking signings, still rep-4 ──
  ALHILL: { defence: 'national',   midfield: 'elite',      attack: 'elite' },
  ALNASR: { defence: 'national',   midfield: 'national',   attack: 'elite' },
  ALITTH: { defence: 'national',   midfield: 'national',   attack: 'elite' },

  // ── MLS / North America ──
  INTMIA: { attack: 'elite',       midfield: 'national',   defence: 'professional' },
  LAFC:   { attack: 'national',   midfield: 'national' },
  LAGAL:  { attack: 'national' },
  SEATT:  { defence: 'national',  midfield: 'national' },
  PORTLT: { attack: 'national' },
  NYCFC:  { midfield: 'national' },
  ATLU:   { attack: 'national' },

  // ── Mexico ──
  AMERIM: { defence: 'national',  midfield: 'national',   attack: 'national' },
  TIGRES: { defence: 'national',  midfield: 'national',   attack: 'national' },
  MTYMEX: { defence: 'national',  midfield: 'national',   attack: 'national' },
  CHIVAS: { defence: 'national',  midfield: 'national',   attack: 'professional' },

  // ── Brazil ──
  FLAM:   { defence: 'national',  midfield: 'elite',      attack: 'elite' },
  PALM:   { defence: 'national',  midfield: 'elite',      attack: 'national' },
  GREMIO: { defence: 'national',  midfield: 'national',   attack: 'national' },
  ATLM:   { defence: 'national',  midfield: 'national',   attack: 'national' },
  SAOPAU: { defence: 'national',  midfield: 'national',   attack: 'national' },
  COR:    { defence: 'national',  midfield: 'national',   attack: 'national' },

  // ── Argentina ──
  RIVER:  { defence: 'national',  midfield: 'elite',      attack: 'elite' },
  BOCA:   { defence: 'national',  midfield: 'national',   attack: 'elite' },
  RACING: { defence: 'national',  midfield: 'national',   attack: 'national' },
  INDEP:  { defence: 'national',  midfield: 'national',   attack: 'national' },
  ESTLP:  { defence: 'national' },                                                            // Estudiantes — historic defensive identity

  // ── Asia top clubs ──
  URAWA:  { midfield: 'national',  attack: 'national' },
  KASHI:  { defence: 'national',   midfield: 'national',  attack: 'national' },
  YOKMA:  { attack: 'national' },
  GAMBA:  { midfield: 'national' },
  FCSEL:  { midfield: 'national' },
  JEONB:  { defence: 'national',   midfield: 'national',  attack: 'national' },
  ULSAN:  { defence: 'national',   midfield: 'national',  attack: 'national' },
  POHANG: { defence: 'national' },
  BJGUO:  { midfield: 'national' },
  SHGSIP: { attack: 'national' },
  PERSEP: { defence: 'national',   attack: 'national' },
  ESTQL:  { defence: 'national' },
  AHLY:   { defence: 'national',   midfield: 'elite',      attack: 'national' },
  ZAMAL:  { defence: 'national',   midfield: 'national',   attack: 'national' },
  WYDAD:  { defence: 'national',   midfield: 'national' },
  ESPER:  { midfield: 'national' },
  MAMELO: { defence: 'national',   midfield: 'national',   attack: 'national' },

  // ── Eastern Europe — established league champions ──
  DZGRB:  { midfield: 'national' },
  REDST:  { defence: 'national',   midfield: 'national' },
  PART:   { defence: 'national' },
  SHAKHT: { midfield: 'elite',      attack: 'elite' },
  DYKIE:  { defence: 'national',   midfield: 'national' },
  ZENIT:  { defence: 'national',   midfield: 'elite',      attack: 'elite' },
  CSKAM:  { defence: 'national' },
  LEGIA:  { midfield: 'national' },
  CELTIC: { attack: 'elite',       midfield: 'national' },
  RANGERS:{ defence: 'national',  midfield: 'national',  attack: 'national' },

  // ── La Liga / Bundesliga / Serie A mid-table profiles ──
  SEV:    { defence: 'national',   midfield: 'national',  attack: 'national' },
  VAL:    { defence: 'national',   midfield: 'national' },
  BETIS:  { attack: '+1' },
  BILBAO: { defence: 'national',   midfield: 'national' },
  SOCIED: { midfield: 'national',  attack: 'national' },
  S04:    { defence: '+1' },
  SGE:    { attack: '+1' },
  VFB:    { attack: '+1' },
  FIO:    { midfield: 'national',  attack: 'national' },
  BOLOG:  { defence: 'national',   midfield: 'national' },
  TORINO: { defence: 'national' },
  UDIN:   { defence: '+1' },

  // ── Southeast Asia top — uniformly competitive nationally ──
  JDT:    { defence: 'professional', midfield: 'national', attack: 'national' },
  HANTL:  { midfield: 'professional', attack: 'professional' },
  HAGL:   { midfield: 'professional', attack: 'professional' },
  VTL:    { defence: 'professional', midfield: 'professional' },
  BURIRM: { defence: 'national', midfield: 'national', attack: 'professional' },
  BGPATH: { attack: 'professional' },
  PORTTH: { defence: 'professional' },
  PERSIB: { defence: 'professional', attack: 'professional' },
  PERSIJ: { attack: 'professional' },
  LIONS:  { midfield: 'professional' },
  BGTAM:  { defence: 'semipro' },
};

function applyOverride(base, ovr) {
  if (!ovr) return base;
  if (typeof ovr === 'string' && ovr.startsWith('+')) return bump(base, parseInt(ovr.slice(1), 10));
  if (typeof ovr === 'string' && ovr.startsWith('-')) return down(base, parseInt(ovr.slice(1), 10));
  if (LEVELS.includes(ovr)) return ovr;
  return base;
}

let countByLevel = { amateur: 0, semipro: 0, professional: 0, national: 0, elite: 0, worldclass: 0 };
let touched = 0, fallback = 0;

clubsData.clubs.forEach(c => {
  const tier = countryTier(c.country);
  const base = baseLevel(c.reputation, tier);
  const ovr  = SECTION_OVERRIDES[c.code];
  if (ovr) touched++; else fallback++;
  c.seeds = {
    defence:  applyOverride(base, ovr?.defence),
    midfield: applyOverride(base, ovr?.midfield),
    attack:   applyOverride(base, ovr?.attack),
  };
  // Tally distribution for sanity check.
  ['defence','midfield','attack'].forEach(k => { countByLevel[c.seeds[k]]++; });
});

// Update schema doc
clubsData.schema.seeds = {
  description: "Six-tier squad-section seeding for player attribute generation",
  defence:     "amateur | semipro | professional | national | elite | worldclass",
  midfield:    "amateur | semipro | professional | national | elite | worldclass",
  attack:      "amateur | semipro | professional | national | elite | worldclass",
  levels:      LEVELS,
};
clubsData.lastUpdated = new Date().toISOString().slice(0, 10);

fs.writeFileSync(CLUBS_PATH, JSON.stringify(clubsData, null, 2) + '\n');
console.log(`Seeded ${clubsData.clubs.length} clubs (${touched} hand-tuned, ${fallback} reputation-derived)`);
console.log('Level distribution (across 3 sections × all clubs):', countByLevel);
