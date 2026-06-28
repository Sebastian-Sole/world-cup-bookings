import { cache } from "react";
import matchesData from "@/data/matches.json";
import type { Match } from "@/lib/types";

/**
 * Shared access to openfootball's public-domain worldcup.json — the single
 * upstream feed that carries the tournament's fixture skeleton AND, crucially,
 * the resolved knockout matchups once each round's qualifiers are known (e.g.
 * "South Africa v Canada" replaces "Runner-up Group A v Runner-up Group B").
 *
 * Both `worldcup-live.ts` (standings/bracket) and the knockout resolver in
 * `matches.ts` read from here, so there's one fetch and one name->code map.
 * Cached for 10 minutes: openfootball updates within hours of a result, which
 * keeps knockout teams rolling forward through the bracket day to day without
 * hammering GitHub. Never throws — any failure degrades to null/empty.
 */

const SOURCE_URL =
  "https://raw.githubusercontent.com/openfootball/worldcup.json/master/2026/worldcup.json";

const FEED_REVALIDATE_SECONDS = 600; // 10 minutes

// ---- openfootball raw shapes ----------------------------------------------

export interface RawMatch {
  round?: string;
  num?: number;
  date?: string;
  time?: string;
  team1?: string;
  team2?: string;
  group?: string;
  ground?: string;
  score?: { ft?: [number, number]; ht?: [number, number] };
}

export interface RawFeed {
  name?: string;
  matches?: RawMatch[];
}

/**
 * Fetch + parse the live feed. React-cached so every consumer in a single
 * request shares one fetch (Next's Data Cache also dedupes across requests via
 * the revalidate window). Returns null on any failure.
 */
export const getRawFeed = cache(async (): Promise<RawFeed | null> => {
  try {
    const res = await fetch(SOURCE_URL, {
      next: { revalidate: FEED_REVALIDATE_SECONDS },
    });
    if (!res.ok) return null;
    return (await res.json()) as RawFeed;
  } catch {
    return null;
  }
});

// ---- Team name -> ISO3 code (for flags / odds + score matching) ------------

/** Normalize a team name for tolerant matching across naming variants. */
function norm(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip accents
    .replace(/[^a-z0-9]/g, ""); // strip spaces/punctuation
}

/**
 * Build display-name -> code and code -> canonical-display from our own
 * fixtures (matches.json pairs each resolved team's display with its ISO3
 * code). A few aliases cover openfootball spelling variants. Only group-stage
 * teams are resolved in the static data, but every knockout qualifier is a
 * group team, so this map covers all of them.
 */
const { nameToCode, codeToDisplay } = (() => {
  const nameToCode = new Map<string, string>();
  const codeToDisplay = new Map<string, string>();
  for (const m of matchesData as Match[]) {
    for (const t of [m.team1, m.team2]) {
      if (!t.resolved) continue;
      nameToCode.set(norm(t.display), t.code);
      if (!codeToDisplay.has(t.code)) codeToDisplay.set(t.code, t.display);
    }
  }
  const aliases: Record<string, string> = {
    bosniaherzegovina: "BIH",
    bosniaandherzegovina: "BIH",
    cotedivoire: "CIV",
    ivorycoast: "CIV",
    drcongo: "COD",
    congodr: "COD",
    capeverde: "CPV",
    caboverde: "CPV",
    southkorea: "KOR",
    korearepublic: "KOR",
    usa: "USA",
    unitedstates: "USA",
    iranislamicrepublic: "IRN",
  };
  for (const [k, v] of Object.entries(aliases))
    if (!nameToCode.has(k)) nameToCode.set(k, v);
  return { nameToCode, codeToDisplay };
})();

/** Public: ISO3 code for a team name (for odds matching / shared use), or null. */
export function codeForTeamName(teamName: string): string | null {
  return nameToCode.get(norm(teamName)) ?? null;
}

// ---- Knockout team resolution ---------------------------------------------

export interface ResolvedSide {
  code: string;
  display: string;
}

function resolveSide(name: string | undefined): ResolvedSide | undefined {
  if (!name) return undefined;
  const code = codeForTeamName(name);
  if (!code) return undefined; // placeholder ("W74", "Winner Group A", …)
  // Use our canonical display so a knockout team reads exactly as it does in
  // the group stage (e.g. "South Korea", not the feed's "Korea Republic").
  return { code, display: codeToDisplay.get(code) ?? name };
}

/**
 * Knockout matchups the feed has resolved, keyed by match `num` (the stable
 * join key shared with our static fixtures). Each side is included only when
 * the feed's team name maps to a real ISO3 code — placeholder strings are
 * skipped, so not-yet-qualified rounds fall back to our static TBD
 * placeholders. Empty map on any feed failure.
 */
export const getKnockoutTeamsByNum = cache(
  async (): Promise<
    Map<number, { team1?: ResolvedSide; team2?: ResolvedSide }>
  > => {
    const out = new Map<
      number,
      { team1?: ResolvedSide; team2?: ResolvedSide }
    >();
    const feed = await getRawFeed();
    if (!feed?.matches) return out;
    for (const m of feed.matches) {
      if (m.group || m.num == null) continue; // knockout only
      const team1 = resolveSide(m.team1);
      const team2 = resolveSide(m.team2);
      if (!team1 && !team2) continue;
      out.set(m.num, { team1, team2 });
    }
    return out;
  },
);
