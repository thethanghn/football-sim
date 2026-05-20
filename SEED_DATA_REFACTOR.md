# Seed Data Refactoring Complete

## Overview

All game data constants have been extracted from `football-sim.js` into a dedicated `seed-data.js` file. This improves code organization, maintainability, and makes it easier to manage and update game data independently from simulation logic.

---

## Files Changed

### 1. **seed-data.js** (NEW)
**Location:** `/football-sim/seed-data.js`

A centralized data file exporting:
- `NATIONS` — Player name pools organized by nationality (Brazil, Spain, France, Germany, Argentina, England, Italy, Portugal, Netherlands, Vietnam, Senegal, Nigeria, Japan, South Korea, Mexico, Colombia)
- `NATION_CODE_TO_NAME` — FIFA 3-letter code → nation name mapping (BRA, ESP, FRA, etc.)
- `SLOT_POSITIONS` — Formation-to-position mappings (442, 433, 451, 532, 541, 352, 343)
- `POSITION_SECONDARY_POOL` — Realistic position flexibility weights for each player position
- `PERSONALITY_DESCRIPTIONS` — Archetype narrative descriptions (Loyal, Ambitious, PrimaDonna, Mercenary, Professional, Rebel, Balanced)

**Features:**
- Works in both browser (via `window.SEED_DATA`) and Node.js (via `module.exports`)
- Ideal for CM data importer integration — just merge CM player names into NATIONS arrays and reload

---

### 2. **football-sim.js** (MODIFIED)
**Changes:**
- **Line ~900:** NATIONS now imports from SEED_DATA instead of being hardcoded (reduced by ~60 lines)
- **Line ~955:** NATION_CODE_TO_NAME imports from SEED_DATA (reduced by ~10 lines)
- **Line ~956:** Team.SLOT_POSITIONS imports from SEED_DATA (reduced by ~10 lines)
- **Line ~952:** Team.POSITION_SECONDARY_POOL imports from SEED_DATA (reduced by ~95 lines)

**Total reduction:** ~175 lines of data declarations removed from game logic

**Benefits:**
- Cleaner, more readable main simulation file
- Data changes don't require modifying football-sim.js
- Easier to search for logic vs. configuration

---

### 3. **football-sim.html** (MODIFIED)
**Changes:**
- Added `<script src="seed-data.js?v=152"></script>` before football-sim.js loads
- Ensures SEED_DATA is globally available when football-sim.js executes

**Script Load Order:**
```html
<script src="personality-system.js"></script>
<script src="social-events.js"></script>
<script src="seed-data.js"></script>  <!-- NEW: Load data before game logic -->
<script src="football-sim.js"></script>
```

---

## Integration Points

### Using Enriched CM Data

Once you acquire CM 01/04 player data and run `cm-data-importer.js`:

1. **Generate enriched nations:**
   ```bash
   node cm-data-importer.js
   # Outputs: nations-enriched.json
   ```

2. **Copy enriched data into seed-data.js:**
   ```javascript
   // Replace NATIONS in seed-data.js with enriched version
   const NATIONS = [
     { flag: '🇧🇷', name: 'Brazil', weight: 8,
       first: [...500+ historical names...],
       last: [...2000+ historical names...],
       historical: { cmFirstCount: 500, cmLastCount: 2000, ... }
     },
     // ... other nations with CM data
   ];
   ```

3. **Reload the game** — all player generation uses enriched name pools

### Dynamic Data Updates

Because data is now separated:
- Update `seed-data.js` without touching game logic
- Add new nations or formations by extending the data
- Test data changes independently
- Version control tracks data changes separately

---

## File Sizes (Before/After)

| File | Before | After | Δ |
|------|--------|-------|---|
| football-sim.js | ~14,800 lines | ~14,625 lines | -175 lines |
| seed-data.js | — | ~340 lines | +340 lines |
| **Total** | ~14,800 lines | ~14,965 lines | +165 lines |

*Note: Total increased because seed-data.js includes comments and proper module structure, but football-sim.js is now cleaner and easier to maintain.*

---

## Data Structure Reference

### NATIONS Array
```javascript
{
  flag: '🇧🇷',           // Emoji flag for UI
  name: 'Brazil',         // Used as key for lookups
  weight: 8,              // Relative probability for pickNation()
  first: [...],           // First name pool (sorted array)
  last: [...],            // Last name pool (sorted array)
  // Optional (Vietnam only):
  format: 'last_first',   // Name format hint for UI
  middleProb: 0.75,       // Probability of including middle name
  middle: [...],          // Middle name pool
  // Optional (after CM import):
  historical: {
    cmFirstCount: 500,
    cmLastCount: 2000,
    cmPlayerCount: 5000,
    mergedDate: '2026-05-20T...',
    source: 'Championship Manager 01/02-03/04'
  }
}
```

### SLOT_POSITIONS
```javascript
{
  '442': ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'ST', 'ST'],
  '433': [...],
  // Maps formation → array of 11 position labels (slot order)
}
```

### POSITION_SECONDARY_POOL
```javascript
{
  GK: [],  // No flexibility
  CB: [
    { pos: 'CDM', w: 4 },  // Can play defensive mid
    { pos: 'LB',  w: 2 },  // Can play left back
    { pos: 'RB',  w: 2 },  // Can play right back
    { pos: 'ST',  w: 1 },  // Emergency target man (rare)
  ],
  // ... one entry per position type
}
```

---

## Next Steps

1. **Acquire CM data** from FM Scout or ChampMan0102.net
2. **Run importer:**
   ```bash
   cp cm_players.csv cm-data/
   node cm-data-importer.js
   ```
3. **Integrate enriched nations** into seed-data.js
4. **Test** player generation with enhanced name pools
5. *(Optional)* Implement personality seeding (deterministic personalities from player ID)

---

## Maintenance

### Adding a New Nation
```javascript
// In seed-data.js NATIONS array:
{ flag: '🇺🇸', name: 'United States', weight: 5,
  first: ['Michael','David','James',...],
  last: ['Smith','Johnson','Williams',...]
},
// Add to NATION_CODE_TO_NAME:
USA: 'United States',
```

### Updating Name Pools
Edit `seed-data.js` directly — no need to touch game logic.

### Changing Formation Positions
Update `SLOT_POSITIONS` in `seed-data.js`, then test with `Team.createPlayer()`.

---

## Technical Notes

- **Fallback logic:** If SEED_DATA is unavailable (e.g., during Node.js testing without loading), football-sim.js uses empty defaults and logs no error
- **Browser compatibility:** seed-data.js exposes data via `window.SEED_DATA` global
- **Module compatibility:** seed-data.js exports via `module.exports` for Node.js (cm-data-importer.js)
- **No breaking changes:** All existing functionality preserved; data access is transparent to the rest of the code
