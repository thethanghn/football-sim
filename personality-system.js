/**
 * personality-system.js
 *
 * Player Personality System for Football Manager Simulation
 * Handles personality traits, morale state, and behavior decisions
 *
 * Usage:
 *   const traits = new PersonalityTraits();
 *   const personality = new PlayerPersonality(playerId, { traits });
 *   player.morale = personality.applyEvent('goalScored', player.morale);
 *   const modifier = personality.getPerformanceModifier(player.morale);
 *
 * Morale lives on the player object (player.morale), not on the personality —
 * personality is the engine that mutates it.
 */

// ============================================================================
// PersonalityTraits Class
// ============================================================================

class PersonalityTraits {
    /**
     * Create a new personality traits object.
     * @param {Object} opts - Optional trait overrides (e.g., { ambition: 85, loyalty: 70 })
     */
    constructor(opts = {}) {
        // Core traits (all 0-100 scale)
        this.ambition = opts.ambition ?? PersonalityTraits.randomTrait();
        this.loyalty = opts.loyalty ?? PersonalityTraits.randomTrait();
        this.ego = opts.ego ?? PersonalityTraits.randomTrait();
        this.professionalism = opts.professionalism ?? PersonalityTraits.randomTrait();
        this.temperament = opts.temperament ?? PersonalityTraits.randomTrait();
        this.sociability = opts.sociability ?? PersonalityTraits.randomTrait();
        this.greed = opts.greed ?? PersonalityTraits.randomTrait();
        this.hunger = opts.hunger ?? PersonalityTraits.randomTrait();
    }

    /**
     * Generate a random trait value (0-100) with bias toward center
     * Uses pseudo-Gaussian distribution via averaging multiple randoms
     */
    static randomTrait() {
        // Sum of 3 random values creates a bell curve centered ~50
        const rand = Math.random() + Math.random() + Math.random();
        const value = (rand / 3) * 100;
        return Math.round(Math.max(0, Math.min(100, value)));
    }

    /**
     * Get trait value safely (returns 50 if undefined)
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

    // JSON.stringify hook — lets a player object embedding a PersonalityTraits
    // instance round-trip cleanly through GameStorage's plain JSON layer.
    toJSON() { return this.serialize(); }

    /**
     * Restore from serialized data
     */
    static deserialize(data = {}) {
        return new PersonalityTraits(data);
    }
}

// ============================================================================
// PlayerPersonality Class
// ============================================================================

class PlayerPersonality {
    /**
     * Create a new player personality profile
     * @param {number} playerId - Unique player identifier
     * @param {Object} opts - Options { traits, archetype, morale, relationships }
     */
    constructor(playerId, opts = {}) {
        this.playerId = playerId;

        // Personality traits (core immutable data)
        this.traits = opts.traits instanceof PersonalityTraits
            ? opts.traits
            : new PersonalityTraits(opts.traits || {});

        // Archetype (derived from traits, for UI/narrative)
        this.archetype = opts.archetype || this._deriveArchetype();

        // Human-readable personality description
        this.personalityDescription = opts.description || this._generateDescription();

        // Historical events (for debugging, UI, narrative)
        this.recentEvents = opts.recentEvents || [];
        this.maxHistorySize = 10;
    }

    /**
     * Derive archetype from trait values
     * One of: 'Loyal', 'Ambitious', 'PrimaDonna', 'Mercenary', 'Professional', 'Rebel'
     */
    _deriveArchetype() {
        const t = this.traits;
        // Score each archetype by how strongly the relevant traits deviate from
        // the mean (50). Pick the max above a minimum threshold; sub-threshold
        // players are 'Balanced' rather than being funnelled into a fallback.
        const scores = {
            'Loyal':        (t.loyalty - 50)        + (t.professionalism - 50) * 0.7,
            'Ambitious':    (t.ambition - 50)       + (50 - t.loyalty) * 0.6,
            'PrimaDonna':   (t.ego - 50)            + (t.ambition - 50) * 0.5,
            'Mercenary':    (t.greed - 50)          + (50 - t.loyalty) * 0.6,
            'Professional': (t.professionalism - 50) + (50 - t.ego) * 0.4,
            'Rebel':        (t.ambition - 50) * 0.6 + (t.ego - 50) * 0.6 + (50 - t.loyalty) * 0.5,
        };
        let best = 'Balanced';
        let bestScore = 15;
        for (const name in scores) {
            if (scores[name] > bestScore) {
                best = name;
                bestScore = scores[name];
            }
        }
        return best;
    }

    /**
     * Generate human-readable personality description
     */
    _generateDescription() {
        const descriptions = {
            'Loyal': 'Dedicated to the club, loyal and committed. Unlikely to seek transfers.',
            'Ambitious': 'Constantly seeks bigger challenges. Wants to play for a top club.',
            'PrimaDonna': 'Talented but temperamental. Needs constant praise and star treatment.',
            'Mercenary': 'Motivated purely by wages and signing bonuses. Money talks.',
            'Professional': 'Reliable and consistent. Maintains form regardless of circumstances.',
            'Rebel': 'Talented rule-breaker. Responds well to challenges and proving doubters wrong.',
            'Balanced': 'Well-rounded personality with no dominant traits.',
        };
        return descriptions[this.archetype] || 'Balanced personality';
    }

    /**
     * Apply a game event and return the new morale value.
     * Caller assigns the returned value back to player.morale.
     * @param {string} eventType - Type of event (see _getEventBaseDelta)
     * @param {number} currentMorale - Player's current morale (0-100)
     * @param {Object} context - Optional event context { details, etc }
     * @returns {number} New morale value (0-100), clamped
     */
    applyEvent(eventType, currentMorale, context = {}) {
        const baseDelta = this._getEventBaseDelta(eventType);
        const traitModifier = this._getTraitModifier(eventType);
        const moraleChange = baseDelta * traitModifier;

        const before = currentMorale;
        const after = Math.max(0, Math.min(100, before + moraleChange));

        this.recentEvents.push({
            eventType,
            delta: after - before, // actual delta after clamping
            before,
            after,
            timestamp: Date.now(),
        });
        if (this.recentEvents.length > this.maxHistorySize) {
            this.recentEvents.shift();
        }

        return after;
    }

    /**
     * Base morale delta for each event type (before trait modifiers)
     */
    _getEventBaseDelta(eventType) {
        const bases = {
            'goalScored': 8,
            'assist': 6,
            'benched': -12,
            'benched_consecutive': -18,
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
            'transfer_request_denied': -8,
            'transfer_approved': 10,
            'managerChange': -5,
            'captainArmband': 6,
            'captainArmbandLost': -10,
            'playerOfMatch': 6,
            'sentOff': -12,
            'yellowCard': -4,
            // ── Social events (CM 03/04-style news items) ────────────────
            'fanPraise':        6,
            'fanProtest':      -7,
            'mediaPraise':      8,
            'mediaCriticism': -10,
            'transferRumor':   -3,   // unsettling regardless of upside
            'boardEndorsement': 8,
            'boardWarning':    -8,
            'contractOffer':   10,
            'newborn':         12,
            'nightclubPhoto':  -8,
            'charityWork':      5,
            'gymInjury':       -6,
            'derbyWeekHype':    4,
        };
        return bases[eventType] ?? 0;
    }

    /**
     * Trait-based modifier for an event (multiplies the base delta)
     */
    _getTraitModifier(eventType) {
        const t = this.traits;

        const modifiers = {
            'goalScored': 1.0 + (t.ego / 100) * 0.5,
            'assist': 1.0,
            'benched': 1.0 + (t.ambition / 100) * 1.5,
            'benched_consecutive': 1.0 + (t.ambition / 100) * 1.5,
            'wageIncrease': 1.0 + (t.greed / 100) * 1.5,
            'publicCriticism': 1.0 + (t.ego / 100) * 2.0,
            'managerPraise': 1.0 - (t.ego / 100) * 0.3,
            'clubRelegate': 1.0 + (t.ambition / 100) * 1.0,
            'clubPromote': 1.0 + (t.ambition / 100) * 0.5,
            'win': 1.0 - (t.professionalism / 100) * 0.2,
            'loss': 1.0 + (1 - t.professionalism / 100) * 0.5,
            'injury': 1.0 - (t.professionalism / 100) * 0.3,
            'return_from_injury': 1.0,
            'managerChange': 1.0 + (t.loyalty / 100) * 0.5,
            'captainArmband': 1.0 + (t.ambition / 100) * 0.5,
            'captainArmbandLost': 1.0 + (t.ego / 100) * 0.8,
            'sentOff': 1.0 + (t.temperament / 100) * 0.5,
            'yellowCard': 1.0 + (t.temperament / 100) * 0.3,
            // ── Social events ──────────────────────────────────────────
            'fanPraise':        1.0 + (t.ego / 100) * 0.4,
            'fanProtest':       1.0 + (t.loyalty / 100) * 0.5,         // loyal players hate fans turning
            'mediaPraise':      1.0 + (t.ego / 100) * 0.3,
            'mediaCriticism':   1.0 + (t.ego / 100) * 1.5,             // fragile egos spiral
            'transferRumor':    1.0 + (t.ambition / 100) * 0.8,        // ambitious players unsettled most
            'boardEndorsement': 1.0 + (t.professionalism / 100) * 0.3,
            'boardWarning':     1.0 + (1 - t.professionalism / 100) * 0.7, // pros take it in stride
            'contractOffer':    1.0 + (t.greed / 100) * 0.6,
            'nightclubPhoto':   1.0 + (t.temperament / 100) * 0.3,     // hot-headed ones overreact
            'charityWork':      1.0 + (t.sociability / 100) * 0.4,
            'gymInjury':        1.0 + (1 - t.professionalism / 100) * 0.3,
            'derbyWeekHype':    1.0 + (t.hunger / 100) * 0.5,
        };

        return modifiers[eventType] ?? 1.0;
    }

    /**
     * Calculate performance modifier based on morale (0.7–1.2 range)
     * Applied to player attributes during match simulation.
     * @param {number} morale - Player's current morale (0-100)
     */
    _calculatePerformanceModifier(morale) {
        if (morale < 20) return 0.70;
        if (morale < 40) return 0.85;
        if (morale < 60) return 1.00;
        if (morale < 80) return 1.10;
        return 1.20;
    }

    /**
     * Get performance modifier for a given morale value (use in match engine).
     * @param {number} morale - Player's current morale (0-100)
     */
    getPerformanceModifier(morale) {
        return this._calculatePerformanceModifier(morale);
    }

    /**
     * Get morale category for UI display.
     * @param {number} morale - Player's current morale (0-100)
     */
    getMoraleCategory(morale) {
        if (morale < 20) return 'Very Low';
        if (morale < 40) return 'Low';
        if (morale < 60) return 'Neutral';
        if (morale < 80) return 'High';
        return 'Very High';
    }

    /**
     * Serialize for storage
     */
    serialize() {
        return {
            playerId: this.playerId,
            traits: this.traits.serialize(),
            archetype: this.archetype,
            recentEvents: this.recentEvents.slice(-5),
        };
    }

    // JSON.stringify hook — see PersonalityTraits#toJSON.
    toJSON() { return this.serialize(); }

    /**
     * Deserialize from storage
     */
    static deserialize(data) {
        return new PlayerPersonality(data.playerId, {
            traits: PersonalityTraits.deserialize(data.traits),
            archetype: data.archetype,
            recentEvents: data.recentEvents || [],
        });
    }
}

// ============================================================================
// BehaviorDecisionEngine Class
// ============================================================================

class BehaviorDecisionEngine {
    /**
     * Evaluate if player should request a transfer
     * @param {Object} player - Player object
     * @param {PlayerPersonality} personality - Player's personality profile
     * @param {Object} clubContext - { leaguePosition, avgPlayingTimePercent }
     * @returns {Object} { shouldRequest, confidence, reasons, transferScore }
     */
    static evaluateTransferRequest(player, personality, clubContext) {
        const reasons = [];
        let transferScore = 0;
        const maxScore = 100;

        if (!personality) return { shouldRequest: false, confidence: 0, reasons: [], transferScore: 0 };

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
            transferScore += Math.round((traits.ambition / 100) * 30);
            reasons.push('Limited playing time');
        }

        // Factor 5: Recent performance
        if (player.stats && player.stats.goals > 5) {
            transferScore -= 10;
            reasons.push('Good recent form (stable)');
        }

        // Factor 6: Greed
        if (traits.greed > 75) {
            transferScore += Math.round((traits.greed / 100) * 15);
            reasons.push('High greed (money motivates transfer)');
        }

        const probability = Math.min(1, Math.max(0, transferScore / maxScore));

        return {
            shouldRequest: Math.random() < probability,
            confidence: probability,
            reasons: reasons.length > 0 ? reasons : ['General discontent'],
            transferScore,
        };
    }

    /**
     * Evaluate wage negotiation aggressiveness
     * @param {Object} player - Player object
     * @param {PlayerPersonality} personality - Player's personality
     * @param {number} clubBudget - Club budget in millions
     * @returns {Object} { demandMultiplier, flexibility }
     */
    static evaluateWageNegotiation(player, personality, clubBudget) {
        if (!personality) {
            return { demandMultiplier: 1.0, flexibility: 0.5 };
        }

        const traits = personality.traits;

        // Greed-driven base demand
        const greedFactor = traits.greed / 100;
        const demandBase = 1.0 + greedFactor * 0.8;  // 1.0–1.8x current wage

        // Ambition: wants premium for top club
        const ambitionPremium = (traits.ambition / 100) * 0.3;

        // Loyalty: willing to accept less
        const loyaltyDiscount = Math.max(0, (traits.loyalty / 100) * 0.2);

        const demandMultiplier = Math.min(2.0, demandBase + ambitionPremium - loyaltyDiscount);

        // Flexibility: how much they'll budge (0-1, higher = more flexible)
        const flexibility = 1.0 - (traits.greed / 100) * 0.5;

        return { demandMultiplier, flexibility };
    }

    /**
     * How will player respond to being benched/dropped?
     * @param {Object} player - Player object
     * @param {PlayerPersonality} personality - Player's personality
     * @returns {Object} { reaction, moraleImpact }
     */
    static evaluateBenchReaction(player, personality) {
        if (!personality) {
            return { reaction: 'accept', moraleImpact: -12 };
        }

        const traits = personality.traits;

        let reaction = 'accept';
        let moraleImpact = -12;

        // High professionalism: accepts quietly
        if (traits.professionalism > 70) {
            reaction = 'accept';
            moraleImpact = -8;
        }
        // High ego + low professionalism: sulks
        else if (traits.ego > 70 && traits.professionalism < 40) {
            reaction = 'sulk';
            moraleImpact = -20;
        }
        // Ambitious + temperamental: protest
        else if (traits.ambition > 70 && traits.temperament > 60) {
            reaction = 'protest';
            moraleImpact = -15;
        }
        // Determined: tries harder
        else if (traits.hunger > 70) {
            reaction = 'prove';
            moraleImpact = -5; // Actually motivated
        }

        return { reaction, moraleImpact };
    }

    /**
     * How will player respond to manager criticism?
     * @param {Object} player - Player object
     * @param {PlayerPersonality} personality - Player's personality
     * @returns {Object} { response, performanceChange }
     */
    static evaluateCriticismResponse(player, personality) {
        if (!personality) {
            return { response: 'accepts', performanceChange: 0 };
        }

        const traits = personality.traits;

        let response = 'accepts';
        let performanceChange = 0;

        // Professional: takes it constructively
        if (traits.professionalism > 75) {
            response = 'accepts';
            performanceChange = 5;
        }
        // High ego: gets defensive
        else if (traits.ego > 75) {
            response = 'defensive';
            performanceChange = -15;
        }
        // Ambitious + calm: improves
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

    /**
     * Get a text description of transfer request likelihood
     */
    static getTransferRiskLevel(player, personality, clubContext) {
        const decision = this.evaluateTransferRequest(player, personality, clubContext);

        if (decision.confidence > 0.7) return 'Critical';
        if (decision.confidence > 0.5) return 'High';
        if (decision.confidence > 0.3) return 'Moderate';
        if (decision.confidence > 0.1) return 'Low';
        return 'None';
    }
}

// ============================================================================
// Export for use
// ============================================================================

// If using ES6 modules:
// export { PersonalityTraits, PlayerPersonality, BehaviorDecisionEngine };

// For vanilla JS / in-browser use, these classes are globally available as:
// - PersonalityTraits
// - PlayerPersonality
// - BehaviorDecisionEngine
