import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HostProvider } from "@/components/host-provider";
import { HostComment, HostStatusControl } from "@/components/host-status";
import { BackToMatches } from "@/components/match/back-to-matches";
import { MatchHero } from "@/components/match/match-hero";
import { PredictionPanel } from "@/components/match/prediction-panel";
import { RsvpPanel } from "@/components/match/rsvp-panel";
import { WeatherPanel } from "@/components/match/weather-panel";
import { getHostState, type HostState } from "@/lib/host";
import { getInterest } from "@/lib/interest";
import { getResolvedMatchById, getVenue } from "@/lib/matches";
import { getOddsByMatchId } from "@/lib/odds";
import { getResults, type MatchResult } from "@/lib/scores";
import type { InterestResponse } from "@/lib/types";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { id } = await params;
  const match = await getResolvedMatchById(id);
  if (!match) return { title: "Match not found" };
  return {
    title: `${match.team1.display} v ${match.team2.display}`,
  };
}

export default async function MatchPage({ params }: PageProps) {
  const { id } = await params;
  const match = await getResolvedMatchById(id);
  if (!match) notFound();

  const venue = getVenue(match.venueId);

  // Read initial interest server-side. Guard so a missing/unreachable DB (e.g.
  // local dev before Neon is provisioned) degrades to an empty list rather than
  // crashing the page.
  let initial: InterestResponse = { matchId: match.id, count: 0, names: [] };
  try {
    initial = await getInterest(match.id);
  } catch {
    // No DATABASE_URL yet, or DB unreachable — render with empty interest.
  }

  let hostState: HostState = { status: {}, comments: {} };
  try {
    hostState = await getHostState();
  } catch {
    // No DATABASE_URL yet — default (all "available", no notes).
  }

  // Head-to-head odds power the per-outcome points. Guard so a missing key /
  // quota / network error degrades to flat 1-point scoring rather than crashing.
  let oddsMap: Record<string, import("@/lib/odds").MatchOdds> = {};
  try {
    oddsMap = await getOddsByMatchId();
  } catch {
    // No ODDS_API_KEY or unreachable — render with flat-points fallback.
  }

  // Live / final score (The Odds API via scores.ts). Null until the match has a
  // score; guard so a missing key / quota / DB degrades to "no score yet".
  let result: MatchResult | null = null;
  try {
    result = (await getResults()).get(match.id) ?? null;
  } catch {
    // No score source available — render without a score.
  }

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
      <BackToMatches />

      <HostProvider
        initialStatus={hostState.status}
        initialComments={hostState.comments}
      >
        <div className="flex flex-col gap-6">
          <MatchHero match={match} venue={venue} result={result} />
          <div className="flex flex-col gap-4 rounded-4xl border bg-card p-5 shadow-sm">
            <HostStatusControl
              matchId={match.id}
              kickoffUtc={match.kickoffUtc}
              interestCount={initial.count}
            />
            <HostComment matchId={match.id} />
          </div>
          <PredictionPanel match={match} odds={oddsMap[match.id] ?? null} />
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <WeatherPanel matchId={match.id} />
            <RsvpPanel
              matchId={match.id}
              initialNames={initial.names}
              initialCount={initial.count}
            />
          </div>
        </div>
      </HostProvider>
    </main>
  );
}
