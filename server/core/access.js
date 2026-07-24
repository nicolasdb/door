/**
 * Access control engine — channel-agnostic.
 *
 * Tiers are loaded from access_tiers.json. Each tier defines WHEN it can
 * open the door (daysOfWeek + timeRange) and, per adapter, WHO belongs to
 * it (a Discord role id, a Matrix power-level threshold, ...). Adapters
 * push membership snapshots in; this module answers "can member X open the
 * door right now, and if not, why".
 *
 * Member ids are namespaced by adapter ("discord:123", "matrix:@a:b") so
 * logs and lookups never assume one chat platform.
 */

const DAYS_OF_WEEK = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function parseTimeRange(timeRange) {
  if (timeRange === "anytime") return null;
  const [start, end] = timeRange.split("-").map((h) => parseInt(h, 10));
  if (Number.isNaN(start) || Number.isNaN(end)) {
    throw new Error(`Invalid timeRange: "${timeRange}" (expected "8-20" or "anytime")`);
  }
  return [start, end];
}

/**
 * Tiers have no explicit priority field; reuse each tier's Matrix
 * minPowerLevel as its rank (higher = checked first) so members holding
 * multiple tiers get the most privileged one currently open, instead of
 * whichever tier happens to come first in the adapter's role listing.
 */
function tierPriority(tier) {
  return tier.sources?.matrix?.minPowerLevel ?? 0;
}

class AccessControl {
  constructor(tiers) {
    this.tiers = tiers.map((tier) => ({
      ...tier,
      hourRange: parseTimeRange(tier.timeRange),
    }));
    // memberId -> { displayName, avatar, tierNames: [] }
    this.members = new Map();
    // adapter name -> last successful membership reload
    this.lastReloadAt = {};
  }

  /**
   * Replace the membership snapshot for one adapter. Members from other
   * adapters are untouched.
   * @param {string} adapterName - e.g. "discord", "matrix"
   * @param {Map<string, {displayName, avatar, tierNames: string[]}>} memberships
   *        keyed by namespaced member id
   */
  setMemberships(adapterName, memberships) {
    const prefix = `${adapterName}:`;
    for (const key of this.members.keys()) {
      if (key.startsWith(prefix)) this.members.delete(key);
    }
    for (const [memberId, info] of memberships) {
      this.members.set(memberId, info);
    }
    this.lastReloadAt[adapterName] = new Date();
    console.log(
      `>>> [access] ${adapterName}: loaded ${memberships.size} members`,
    );
  }

  /**
   * Upsert (or, with an empty tierNames, remove) a single member without
   * touching anyone else — for adapters that learn about a role change via
   * a targeted event and don't need/want a full membership refetch.
   */
  setMember(memberId, info) {
    if (!info.tierNames || info.tierNames.length === 0) {
      this.members.delete(memberId);
      return;
    }
    this.members.set(memberId, info);
  }

  getMember(memberId) {
    return this.members.get(memberId) || null;
  }

  getTier(name) {
    return this.tiers.find((t) => t.name === name) || null;
  }

  tiersForMember(memberId) {
    const member = this.members.get(memberId);
    if (!member) return [];
    return member.tierNames
      .map((name) => this.getTier(name))
      .filter(Boolean)
      .sort((a, b) => tierPriority(b) - tierPriority(a));
  }

  /** Whether a tier can open the door at the given moment. */
  tierAllowsNow(tier, date = new Date()) {
    const currentDay = DAYS_OF_WEEK[date.getDay()];
    if (tier.daysOfWeek !== "anytime" && !tier.daysOfWeek.includes(currentDay)) {
      return false;
    }
    if (!tier.hourRange) return true;
    const currentHour = date.getHours();
    return currentHour >= tier.hourRange[0] && currentHour < tier.hourRange[1];
  }

  /**
   * @returns {{granted: boolean, tier?: object, reason?: string}}
   */
  check(memberId, date = new Date()) {
    const tiers = this.tiersForMember(memberId);
    if (tiers.length === 0) {
      return {
        granted: false,
        reason:
          "No access tier. Either you hold no configured role/level, or it was granted after the last membership reload (retry in a bit).",
      };
    }
    for (const tier of tiers) {
      if (this.tierAllowsNow(tier, date)) {
        return { granted: true, tier };
      }
    }
    // Denied: explain each held tier's constraint.
    const currentDay = DAYS_OF_WEEK[date.getDay()];
    const currentHour = date.getHours();
    const reasons = tiers.map((tier) => {
      if (tier.daysOfWeek !== "anytime" && !tier.daysOfWeek.includes(currentDay)) {
        return `${tier.name}: not allowed on ${currentDay} (allowed: ${tier.daysOfWeek.join(", ")})`;
      }
      return `${tier.name}: hour ${currentHour}h is outside ${tier.hourRange[0]}-${tier.hourRange[1]}h`;
    });
    return { granted: false, tiers, reason: reasons.join("; ") };
  }
}

module.exports = { AccessControl, DAYS_OF_WEEK };
