# Player Personality System - Code Implementation Guide

## Overview
This document outlines the specific code changes needed to integrate the player personality system into your football simulation game. All changes are modular and can be added incrementally without disrupting existing functionality.

---

## 1. New Module: `personality-system.js`

Create a new file `personality-system.js` that contains all personality-related logic. This keeps the system modular and separate from the core game engine.

### 1.1 PersonalityTraits Class

```javascript
/**
 * Encapsulates the 8 core personality traits (0-100 scale).
 * Each trait affects how a player responds to game events and situations.
 */
class PersonalityTraits {
    constructor(opts = {}) {
        // Core traits (all 0-100)
        this.ambition = opts.ambition ?? this.randomTrait();
        this.loyalty = opts.loyalty ?? this.randomTrait();
        this.ego = opts.ego ?? this.randomTrait();
        this.professionalism = opts.professionalism ?? this.randomTrait();
        this.temperament = opts.temperament ?? this.randomTrait();
        this.sociability = opts.sociability ?? this.randomTrait();
        this.greed = opts.greed ?? this.randomTrait();
        // Additional trait (hunger for success, impacts transfer decisions)
        this.hunger = opts.hunger ?? this.randomTrait();
    }

    static randomTrait() {
        // Gaussian-like distribution (biased toward center, some extremes)
        const rand = Math.random() + Math.random() + Math.random();
        return Math.round(Math.max(0, Math.min(100, (rand / 3) * 100)));
    }

    /**
     * Get trait value with optional bounds checking
     */
    get(traitName) {
        const value = this[traitName];
        return typeof value === 'number' ? value : 50;
    }

    /**
     * Serialize traits for storage
     */
    serialize() {
        return {
            ambition: this.ambition,
            loyalty: this.loyalty,
            ego: this.ego,
            professionalism: this.professionalism,
            temperament: this.temperament,
            sociability: this.sociability,
            greed: this.greed,
            hunger: this.hunger,
        };
    }

    /**
     * Restore from serialized data
     */
    static deserialize(data) {
        return new PersonalityTraits(data);
    }
}
```

### 1.2 PlayerPersonality Class

```javascript
/**
 * Encapsulates a player's full personality profile including traits,
 * morale state, and relationships. One instance per player.
 */
class PlayerPersonality {
    constructor(playerId, opts = {}) {
        this.playerId = playerId;
        
        // Personality traits (core data)
        this.traits = opts.traits instanceof PersonalityTraits
            ? opts.traits
            : new PersonalityTraits(opts.traits || {});
        
        // Archetype (for narrative/UI purposes)
        this.archetype = opts.archetype || this._deriveArchetype();
        
        // Dynamic morale (0-100, affected by events)
        this.morale = opts.morale ?? 60;
        
        // Personality name/description for UI
        this.personalityDescription = this._generateDescription();
        
        // Relationships with teammates, manager, club
        this.relationships = opts.relationships || new Map(); // Map<playerId, number>
        
        // Historical events affecting current state
        this.recentEvents = [];
        this.maxHistorySize = 10;
        
        // Performance modifiers based on morale (cached, updated when morale changes)
        this._performanceModifier = this._calculatePerformanceModifier();
    }

    /**
     * Derive archetype from trait values
     * Returns one of: 'Loyal', 'Ambitious', 'PrimaDonna', 'Mercenary', 'Professional', 'Rebel'
     */
    _deriveArchetype() {
        const a = this.traits.ambition;
        const l = this.traits.loyalty;
        const e = this.traits.ego;
        const g = this.traits.greed;
        const p = this.traits.professionalism;

        if (l > 70 && p > 65) return 'Loyal';
        if (a > 75 && l < 40) return 'Ambitious';
        if (e > 75 && a > 70) return 'PrimaDonna';
        if (g > 75 && l < 50) return 'Mercenary';
        if (p > 75 && e < 50) return 'Professional';
        if (a > 70 && e > 70 && l < 45) return 'Rebel';
        
        return 'Professional'; // default
    }

    /**
     * Generate human-readable description of personality
     */
    _generateDescription() {
        const arch = this.archetype;
        const descriptions = {
            'Loyal': 'Dedicated to the club, unlikely to leave',
            'Ambitious': 'Constantly seeks bigger challenges and better clubs',
            'PrimaDonna': 'Talented but temperamental, needs ego stroking',
            'Mercenary': 'Motivated purely by wages and signing bonuses',
            'Professional': 'Reliable and consistent, unaffected by drama',
            'Rebel': 'Talented rule-breaker, responds well to challenge',
        };
        return descriptions[arch] || 'Balanced personality';
    }

    /**
     * Apply a morale-affecting event
     * eventType: one of 'goalScored', 'benched', 'wageIncrease', 'publicCriticism', 
     *            'clubRelegate', 'win', 'loss', 'injury', 'return', 'managerPraise'
     */
    applyEvent(eventType, context = {}) {
        const baseDelta = this._getEventBaseDelta(eventType);
        const traitModifier = this._getTraitModifier(eventType);
        const moraleChange = baseDelta * traitModifier;
        
        // Decay recent events (older events have less weight)
        const recencyFactor = 1.0;
        const finalChange = moraleChange * recencyFactor;
        
        this.morale = Math.max(0, Math.min(100, this.morale + finalChange));
        
        // Log event for debugging/narrative
        this.recentEvents.push({ eventType, delta: finalChange, timestamp: Date.now() });
        if (this.recentEvents.length > this.maxHistorySize) {
            this.recentEvents.shift();
        }
        
        // Update cached performance modifier
        this._performanceModifier = this._calculatePerformanceModifier();
    }

    /**
     * Base morale delta for each event type (before trait modifiers)
     */
    _getEventBaseDelta(eventType) {
        const bases = {
            'goalScored': 8,
            'assist': 6,
            'benched': -12,
            'benched_consecutive': -18, // multiplied by number of consecutive
            'wageIncrease': 6,
            'publicCriticism': -15,
            'managerPraise': 8,
            'clubRelegate': -20,
            'clubPromote': 15,
            'win': 3,
            'loss': -5,
            'draw': 0,
            'injury': -10,
            'return_from_injury': 8,
            'transfer_denied': -8,
            'transfer_approved': 10,
            'managerChange': -5,
        };
        return bases[eventType] || 0;
    }

    /**
     * Trait-based modifier for an event
     * Multiplies the base delta; high values amplify the event's impact
     */
    _getTraitModifier(eventType) {
        const t = this.traits;
        
        const modifiers = {
            'goalScored': 1.0 + (t.ego / 100) * 0.5,      // High ego: +0.5x
            'assist': 1.0,
            'benched': 1.0 + (t.ambition / 100) * 1.5,    // High ambition: ×2.5
            'wageIncrease': 1.0 + (t.greed / 100) * 1.5,  // High greed: ×2.5
            'publicCriticism': 1.0 + (t.ego / 100) * 2.0, // High ego: ×3.0
            'managerPraise': 1.0 - (t.ego / 100) * 0.3,   // Low ego: more impactful
            'clubRelegate': 1.0 + (t.ambition / 100) * 1.0, // Ambition amplifies pain
            'win': 1.0 - (t.professionalism / 100) * 0.2, // Professional players: less euphoria
            'loss': 1.0 + (1 - t.professionalism / 100) * 0.5, // Low professionalism: hits harder
            'injury': 1.0 - (t.professionalism / 100) * 0.3, // Professional: more resilient
        };
        
        return modifiers[eventType] ?? 1.0;
    }

    /**
     * Calculate performance modifier based on current morale
     * Returns 0.7–1.3 multiplier applied to player stats during matches
     */
    _calculatePerformanceModifier() {
        const m = this.morale;
        if (m < 20) return 0.70;      // Very low: -30%
        if (m < 40) return 0.85;      // Low: -15%
        if (m < 60) return 1.00;      // Neutral: no change
        if (m < 80) return 1.10;      // High: +10%
        return 1.20;                   // Very high: +20%
    }

    /**
     * Get the current performance modifier (for match engine to apply)
     */
    getPerformanceModifier() {
        return this._performanceModifier;
    }

    /**
     * Get morale category for UI display
     */
    getMoraleCategory() {
        if (this.morale < 20) return 'Very Low';
        if (this.morale < 40) return 'Low';
        if (this.morale < 60) return 'Neutral';
        if (this.morale < 80) return 'High';
        return 'Very High';
    }

    serialize() {
        return {
            playerId: this.playerId,
            traits: this.traits.serialize(),
            archetype: this.archetype,
            morale: this.morale,
            recentEvents: this.recentEvents,
        };
    }

    static deserialize(data) {
        return new PlayerPersonality(data.playerId, {
            traits: PersonalityTraits.deserialize(data.traits),
            archetype: data.archetype,
            morale: data.morale,
        });
    }
}
```

### 1.3 BehaviorDecisionEngine Class

```javascript
/**
 * Evaluates decision trees based on player personality traits and game context.
 * Returns probabilistic outcomes for key player decisions.
 */
class BehaviorDecisionEngine {
    /**
     * Should this player request a transfer?
     * Returns { shouldRequest: bool, confidence: 0-1, reasons: string[] }
     */
    static evaluateTransferRequest(player, personality, clubContext) {
        const reasons = [];
        let transferScore = 0;
        const maxScore = 100;
        
        const traits = personality.traits;
        
        // Factor 1: Ambition + Club quality
        if (traits.ambition > 75) {
            if (clubContext.leaguePosition > 10) {
                transferScore += 40;
                reasons.push('High ambition + poor league position');
            } else if (clubContext.leaguePosition > 6) {
                transferScore += 20;
                reasons.push('High ambition + mid-table club');
            }
        }
        
        // Factor 2: Loyalty
        if (traits.loyalty > 70) {
            transferScore -= 25;
            reasons.push('High loyalty to club');
        }
        
        // Factor 3: Age/Career stage
        if (player.age > 28 && traits.hunger > 60) {
            transferScore += 15;
            reasons.push('Aging star still hungry for success');
        }
        
        // Factor 4: Playing time
        if (clubContext.avgPlayingTimePercent < 30) {
            transferScore += (traits.ambition / 100) * 30;
            reasons.push('Limited playing time');
        }
        
        // Factor 5: Recent performance
        if (player.stats && player.stats.goals > 5) {
            transferScore -= 10; // In-form players less likely to leave
        }
        
        const probability = Math.min(1, Math.max(0, transferScore / maxScore));
        return {
            shouldRequest: Math.random() < probability,
            confidence: probability,
            reasons,
            transferScore,
        };
    }

    /**
     * How aggressive should wage negotiation be?
     * Returns { demandMultiplier: 1.0-2.0, flexibility: 0-1 }
     */
    static evaluateWageNegotiation(player, personality, clubBudget) {
        const traits = personality.traits;
        
        // Greed-driven base demand
        const greedFactor = traits.greed / 100;
        const demandBase = 1.0 + greedFactor * 0.8;  // 1.0-1.8x current wage
        
        // Ambition: wants premium for top club
        const ambitionPremium = (traits.ambition / 100) * 0.3;
        
        // Loyalty: willing to accept less
        const loyaltyDiscount = Math.max(0, (traits.loyalty / 100) * 0.2);
        
        const demandMultiplier = Math.min(2.0, demandBase + ambitionPremium - loyaltyDiscount);
        
        // Flexibility: how much they'll budge
        const flexibility = 1.0 - (traits.greed / 100) * 0.5; // Greedy: inflexible
        
        return { demandMultiplier, flexibility };
    }

    /**
     * How will this player respond to being dropped/benched?
     * Returns { reaction: 'accept'|'protest'|'sulk'|'prove', moraleImpact: -30 to -5 }
     */
    static evaluateBenchReaction(player, personality) {
        const traits = personality.traits;
        const ego = traits.ego;
        const professionalism = traits.professionalism;
        const temperament = traits.temperament;
        
        let reaction = 'accept';
        let moraleImpact = -12;
        
        // High professionalism: accepts it quietly
        if (professionalism > 70) {
            reaction = 'accept';
            moraleImpact = -8;
        }
        // High ego + low professionalism: sulks
        else if (ego > 70 && professionalism < 40) {
            reaction = 'sulk';
            moraleImpact = -20;
        }
        // Ambitious + temperamental: might respond with aggression/protest
        else if (traits.ambition > 70 && temperament > 60) {
            reaction = 'protest';
            moraleImpact = -15;
        }
        // Determined: proves a point
        else if (traits.hunger > 70) {
            reaction = 'prove';
            moraleImpact = -5; // Actually tries harder
        }
        
        return { reaction, moraleImpact };
    }

    /**
     * How will player respond to manager criticism?
     * Returns { response: 'accepts'|'improved'|'defensive'|'bitter', performanceChange: -20 to +30 }
     */
    static evaluateCriticismResponse(player, personality) {
        const traits = personality.traits;
        
        let response = 'accepts';
        let performanceChange = 0;
        
        // Professional players: take it constructively
        if (traits.professionalism > 75) {
            response = 'accepts';
            performanceChange = 5;
        }
        // High ego: gets defensive
        else if (traits.ego > 75) {
            response = 'defensive';
            performanceChange = -15;
        }
        // Ambitious + resilient: gets better
        else if (traits.ambition > 70 && traits.temperament < 50) {
            response = 'improved';
            performanceChange = 25;
        }
        // Low professionalism: bitters
        else if (traits.professionalism < 40) {
            response = 'bitter';
            performanceChange = -20;
        }
        
        return { response, performanceChange };
    }
}
```

---

## 2. Integration with Existing Code

### 2.1 Modify `Team.createPlayer()` in `football-sim.js`

**Current code (around line 1235):**
```javascript
return {
    id: idx,
    name,
    flag: nation.flag,
    nationality: nation.name,
    position,
    naturalPosition: position,
    secondaryPositions: Team.randomSecondaries(position),
    number: idx + 1,
    age: Team.randomAge(),
    height,
    foot: Team.randomFoot(),
    appearances: 0,
    goals: 0,
    assists: 0,
    isOnField: false,
    avatar: AvatarGenerator.generateAvatar(idx, jerseyColor),
    instructions: Team.defaultInstructions(position),
    morale: Team.randomMorale(),
    condition: 100,
    stats: { dribbles: 0, passes: 0, shots: 0, duelsWon: 0, minutesPlayed: 0, subbedOnMinute: null },
    ...attributes,
};
```

**Add after `morale: Team.randomMorale(),`:**
```javascript
    // Initialize personality system
    personality: new PlayerPersonality(idx, {
        traits: new PersonalityTraits(),
        morale: Team.randomMorale(), // sync personality morale with old morale value
    }),
```

### 2.2 Modify `Team._migratePlayer()` in `football-sim.js`

**Current code (around line 1098):**
```javascript
static _migratePlayer(p) {
    if (!p) return p;
    if (typeof p.condition !== 'number') p.condition = 100;
    if (typeof p.naturalFitness !== 'number') {
        const stam = typeof p.stamina === 'number' ? Math.max(60, p.stamina) : 75;
        const jitter = Math.floor((Math.random() - 0.5) * 16);
        p.naturalFitness = Math.max(40, Math.min(95, stam + jitter));
    }
    if (typeof p.stamina === 'number' && p.stamina < 50) {
        p.stamina = Math.max(p.stamina, p.naturalFitness - 5);
    }
    return p;
}
```

**Add at end (before `return p;`):**
```javascript
    // Migrate personality data or create fresh personality if missing
    if (!p.personality) {
        p.personality = new PlayerPersonality(p.id, {
            traits: new PersonalityTraits(),
            morale: p.morale || 60,
        });
    } else if (p.personality && typeof p.personality === 'object' && !p.personality.playerId) {
        // Old serialized format: reconstruct
        p.personality = PlayerPersonality.deserialize({ ...p.personality, playerId: p.id });
    }
```

### 2.3 Modify `Team.serialize()` in `football-sim.js`

**Add personality to serialized players:**
```javascript
// In the serialize() method, ensure player serialization includes:
players: this.players.map(p => ({
    ...p,
    personality: p.personality ? p.personality.serialize() : undefined,
})),
```

---

## 3. Match Engine Integration

### 3.1 Apply Morale Performance Modifier in `MatchSimulator`

In the match simulation code where player attributes are evaluated, apply the personality performance modifier:

```javascript
// In MatchSimulator._evaluatePlayerAttribute() or similar:

// Get base attribute
const baseAttribute = player[attributeName] || 50;

// Apply morale-based modifier from personality
const moraleModifier = player.personality
    ? player.personality.getPerformanceModifier()
    : 1.0;

// Apply conditional modifier based on context
let conditionalModifier = 1.0;
if (player.condition < 40) conditionalModifier *= 0.85; // Tired players worse
if (player.morale < 30) conditionalModifier *= 0.85;    // Sad players worse

// Final attribute
const finalAttribute = baseAttribute * moraleModifier * conditionalModifier;
return Math.round(Math.max(0, Math.min(100, finalAttribute)));
```

### 3.2 Trigger Events During Match Simulation

As match events occur, call personality event handlers:

```javascript
// Example: When player scores
if (goalScoredThisTick) {
    const scorer = playersOnField[scoringPlayerIdx];
    if (scorer.personality) {
        scorer.personality.applyEvent('goalScored');
    }
}

// Example: When player is benched at half-time
if (halfTimeSubstitution) {
    const benchedPlayer = removedFromField;
    if (benchedPlayer.personality) {
        benchedPlayer.personality.applyEvent('benched');
    }
}

// Example: After match (win/loss)
if (matchEnded) {
    team.players.forEach(p => {
        if (p.personality) {
            p.personality.applyEvent(matchWon ? 'win' : 'loss');
        }
    });
}
```

---

## 4. UI/Management Screen Integration

### 4.1 Display Player Personality Info

Add a new section to player detail screens:

```javascript
// In player-detail.html or management screen template:

<div class="personality-panel">
    <h3>Personality Profile</h3>
    <p><strong>Archetype:</strong> <span id="personality-archetype"></span></p>
    <p><strong>Description:</strong> <span id="personality-description"></span></p>
    
    <h4>Traits</h4>
    <ul class="traits-list">
        <li>Ambition: <span id="trait-ambition"></span>/100</li>
        <li>Loyalty: <span id="trait-loyalty"></span>/100</li>
        <li>Ego: <span id="trait-ego"></span>/100</li>
        <li>Professionalism: <span id="trait-professionalism"></span>/100</li>
        <li>Temperament: <span id="trait-temperament"></span>/100</li>
        <li>Sociability: <span id="trait-sociability"></span>/100</li>
        <li>Greed: <span id="trait-greed"></span>/100</li>
    </ul>
    
    <h4>Morale Status</h4>
    <div class="morale-bar">
        <div class="morale-fill" style="width: ${player.personality.morale}%"></div>
    </div>
    <p>Morale: <span id="morale-value"></span>/100 (<span id="morale-category"></span>)</p>
    
    <h4>Recent Events</h4>
    <ul id="recent-events-list"></ul>
</div>
```

### 4.2 JavaScript to Populate Player Details

```javascript
function displayPlayerPersonality(player) {
    if (!player.personality) return;
    
    const p = player.personality;
    const traits = p.traits;
    
    document.getElementById('personality-archetype').textContent = p.archetype;
    document.getElementById('personality-description').textContent = p.personalityDescription;
    
    document.getElementById('trait-ambition').textContent = traits.ambition;
    document.getElementById('trait-loyalty').textContent = traits.loyalty;
    document.getElementById('trait-ego').textContent = traits.ego;
    // ... etc
    
    document.querySelector('.morale-fill').style.width = `${p.morale}%`;
    document.getElementById('morale-value').textContent = Math.round(p.morale);
    document.getElementById('morale-category').textContent = p.getMoraleCategory();
    
    // Recent events
    const eventsList = document.getElementById('recent-events-list');
    eventsList.innerHTML = p.recentEvents
        .slice(-3) // last 3 events
        .map(e => `<li>${e.eventType}: ${e.delta > 0 ? '+' : ''}${e.delta.toFixed(1)}</li>`)
        .join('');
}
```

---

## 5. Transfer Request System Integration

### 5.1 Evaluate Transfer Requests Each Season

Add to the off-season/management phase:

```javascript
function evaluatePlayerTransferRequests(team) {
    const requests = [];
    
    team.players.forEach(player => {
        if (!player.personality) return;
        
        const clubContext = {
            leaguePosition: team.leaguePosition || 8,
            avgPlayingTimePercent: (player.stats.minutesPlayed || 0) / (team.matchesPlayed * 90) * 100,
        };
        
        const decision = BehaviorDecisionEngine.evaluateTransferRequest(
            player,
            player.personality,
            clubContext
        );
        
        if (decision.shouldRequest) {
            requests.push({
                player,
                decision,
                timestamp: Date.now(),
            });
        }
    });
    
    return requests;
}
```

### 5.2 Handle Transfer Request in UI

```javascript
function handleTransferRequest(player, decision) {
    const message = `${player.name} requests transfer.\nReasons: ${decision.reasons.join(', ')}`;
    
    // Show notification to player
    showNotification(message, 'warning');
    
    // Player can accept, deny (morale impact), or counter-offer
    // If denied: apply morale penalty
    // If accepted: remove player, free up budget
}
```

---

## 6. Data Storage Updates

### 6.1 Update GameStorage Serialization

In `storage.js`, ensure personality data is included in save files:

```javascript
// When saving game state
const gameState = {
    // ... existing fields
    teams: this.teams.map(t => ({
        ...t.serialize(),
        // Personality data is now included via team.players serialization
    })),
};

localStorage.setItem('gameState', JSON.stringify(gameState));
```

### 6.2 Update Save File Structure

Add a version check to handle old saves:

```javascript
static loadGame(key = 'gameState') {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    
    const state = JSON.parse(raw);
    
    // Version migration
    if (!state.version || state.version < 2) {
        // Migrate old saves without personality data
        state.teams.forEach(t => {
            t.players.forEach(p => {
                if (!p.personality) {
                    p.personality = new PlayerPersonality(p.id, {
                        traits: new PersonalityTraits(),
                        morale: p.morale || 60,
                    }).serialize();
                }
            });
        });
        state.version = 2;
    }
    
    return state;
}
```

---

## 7. Implementation Checklist

- [ ] Create `personality-system.js` with PersonalityTraits, PlayerPersonality, BehaviorDecisionEngine
- [ ] Add personality initialization in `Team.createPlayer()`
- [ ] Add personality migration in `Team._migratePlayer()`
- [ ] Update `Team.serialize()` to include personality data
- [ ] Integrate morale modifier into match simulation engine
- [ ] Trigger personality events during match (goals, benching, etc.)
- [ ] Add player personality UI panel to player details screen
- [ ] Implement transfer request evaluation system
- [ ] Update storage/save system for personality data
- [ ] Add morale display to squad screen
- [ ] Test serialization/deserialization with load game
- [ ] Balance event deltas and trait modifiers through playtesting

---

## 8. Testing Strategy

### 8.1 Unit Tests

```javascript
describe('PersonalityTraits', () => {
    it('should generate random traits in 0-100 range', () => {
        const traits = new PersonalityTraits();
        expect(traits.ambition).toBeGreaterThanOrEqual(0);
        expect(traits.ambition).toBeLessThanOrEqual(100);
    });
});

describe('PlayerPersonality', () => {
    it('should apply morale events correctly', () => {
        const pers = new PlayerPersonality(1, { morale: 60 });
        pers.applyEvent('goalScored');
        expect(pers.morale).toBeGreaterThan(60);
    });
    
    it('should cap morale between 0-100', () => {
        const pers = new PlayerPersonality(1, { morale: 100 });
        pers.applyEvent('goalScored');
        expect(pers.morale).toBeLessThanOrEqual(100);
    });
});

describe('BehaviorDecisionEngine', () => {
    it('should recommend transfer for high ambition + low club position', () => {
        const player = { age: 25, stats: { goals: 0 } };
        const pers = new PlayerPersonality(1, { 
            traits: new PersonalityTraits({ ambition: 90 })
        });
        const result = BehaviorDecisionEngine.evaluateTransferRequest(player, pers, {
            leaguePosition: 15,
            avgPlayingTimePercent: 50,
        });
        expect(result.shouldRequest).toBe(true);
    });
});
```

### 8.2 Integration Tests

- Load a saved game with personality data ✓
- Verify personality morale changes during a match ✓
- Test transfer requests trigger correctly ✓
- Verify performance modifiers apply to match stats ✓

---

## 9. Future Extensions

Once the core system is working, consider adding:

- **Coach Personality**: Manager personality affects team morale and training effectiveness
- **Dressing Room Dynamics**: Player relationships affect team cohesion
- **Media Interactions**: Press conferences affect morale
- **Fan Sentiment**: Crowd reactions impact morale
- **Injury Impact**: Personality affects how players respond to injuries
- **Contract Negotiations**: Personality-driven salary discussions
- **Leadership**: High-morale star players lift teammates

