import { cache } from "react";
import matchesData from "@/data/matches.json";
import venuesData from "@/data/venues.json";
import type { Match, Venue } from "@/lib/types";
import { getKnockoutTeamsByNum } from "@/lib/worldcup-feed";

const matches = matchesData as Match[];
const venues = venuesData as Venue[];

const venuesById = new Map<string, Venue>(venues.map((v) => [v.id, v]));

/**
 * All matches, sorted ascending by kickoff time. Knockout fixtures carry their
 * static TBD placeholders ("Runner-up Group A", …) — use `getResolvedMatches`
 * to fill in the real qualifiers from the live feed.
 */
export function getAllMatches(): Match[] {
  return [...matches].sort(
    (a, b) =>
      new Date(a.kickoffUtc).getTime() - new Date(b.kickoffUtc).getTime(),
  );
}

/** Look up a single match by its stable slug id (placeholder knockout teams). */
export function getMatchById(id: string): Match | undefined {
  return matches.find((m) => m.id === id);
}

/**
 * All matches with knockout teams resolved from openfootball's live feed where
 * the qualifiers are known (joined by the stable `num`). Falls back to the
 * static TBD placeholder for any side the feed hasn't resolved yet, so the
 * bracket fills in round by round as the tournament progresses. React-cached
 * per request; never throws — degrades to the static fixtures if the feed is
 * unreachable. This is the source of truth for the home + match pages, and for
 * the odds/score pair indexes (so knockout games get priced and scored too).
 */
export const getResolvedMatches = cache(async (): Promise<Match[]> => {
  const base = getAllMatches();
  let byNum: Map<
    number,
    {
      team1?: { code: string; display: string };
      team2?: { code: string; display: string };
    }
  >;
  try {
    byNum = await getKnockoutTeamsByNum();
  } catch {
    return base; // feed down — render with static placeholders
  }
  if (byNum.size === 0) return base;
  return base.map((m) => {
    if (m.stage !== "knockout") return m;
    const hit = byNum.get(m.num);
    if (!hit) return m;
    const team1 =
      hit.team1 && !m.team1.resolved
        ? { ...hit.team1, resolved: true }
        : m.team1;
    const team2 =
      hit.team2 && !m.team2.resolved
        ? { ...hit.team2, resolved: true }
        : m.team2;
    if (team1 === m.team1 && team2 === m.team2) return m;
    return { ...m, team1, team2 };
  });
});

/** Look up a single match by id, with knockout teams resolved from the feed. */
export async function getResolvedMatchById(
  id: string,
): Promise<Match | undefined> {
  return (await getResolvedMatches()).find((m) => m.id === id);
}

/** Look up a venue by its id. */
export function getVenue(venueId: string): Venue | undefined {
  return venuesById.get(venueId);
}

/** All venues. */
export function getAllVenues(): Venue[] {
  return venues;
}

/** Distinct group letters present in the fixtures, sorted A→Z. */
export function getGroups(): string[] {
  const groups = new Set<string>();
  for (const m of matches) {
    if (m.group) groups.add(m.group);
  }
  return [...groups].sort();
}

/**
 * Distinct knockout round names, in tournament order.
 * Sorted by the earliest kickoff of any match in that round so the
 * order tracks the real schedule (R32 → … → Final).
 */
export function getKnockoutRounds(): string[] {
  const firstKickoff = new Map<string, number>();
  for (const m of matches) {
    if (m.stage !== "knockout") continue;
    const t = new Date(m.kickoffUtc).getTime();
    const prev = firstKickoff.get(m.round);
    if (prev === undefined || t < prev) firstKickoff.set(m.round, t);
  }
  return [...firstKickoff.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([round]) => round);
}
