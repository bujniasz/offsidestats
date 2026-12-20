import { fetchLastSynced, fetchRows, isUpcomingMatch, kickoffTime, matchDay, seasonLabel, setClubName, setLastSynced, timeZone } from "./match-data.js";

const teamId = Number(window.location.pathname.match(/^\/teams\/(\d+)\/?$/)?.[1]);
const teamName = document.getElementById("team-name");
const teamStatus = document.getElementById("team-status");
const matchTemplate = document.getElementById("team-match-template");
const matchDate = new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric" });
const positions = new Map([
  ["goalkeeper", { label: "Goalkeeper", order: 0 }],
  ["defence", { label: "Defender", order: 1 }],
  ["defender", { label: "Defender", order: 1 }],
  ["midfield", { label: "Midfielder", order: 2 }],
  ["midfielder", { label: "Midfielder", order: 2 }],
  ["offence", { label: "Forward", order: 3 }],
  ["forward", { label: "Forward", order: 3 }],
]);

function showStatus(id, message) {
  const status = document.getElementById(id);
  if (message) {
    status.textContent = message;
  } else {
    status.hidden = true;
  }
}

async function loadSquad() {
  const players = await fetchRows(`teams/${teamId}/players`);
  if (!players.length) {
    showStatus("squad-status", "No current squad has been imported for this club.");
    return;
  }
  const squad = players.map((player) => ({
    player,
    position: positions.get(player.position?.trim().toLowerCase()) ?? { label: "—", order: 4 },
  }));
  squad.sort((a, b) => a.position.order - b.position.order
    || (b.player.matches_in_squad ?? -1) - (a.player.matches_in_squad ?? -1)
    || a.player.name.localeCompare(b.player.name, "en-GB"));

  const body = document.getElementById("squad-rows");
  for (const { player, position } of squad) {
    const row = body.insertRow();
    row.insertCell().textContent = player.name;
    row.insertCell().textContent = position.label;
    for (const value of [player.matches_in_squad, player.goals, player.assists]) {
      row.insertCell().textContent = value ?? "—";
    }
  }
  document.getElementById("squad-table").hidden = false;
  showStatus("squad-status");
}

function getResult(match) {
  const home = match.home_team_id === teamId;
  const scored = home ? match.home_score : match.away_score;
  const conceded = home ? match.away_score : match.home_score;
  const outcome = scored > conceded ? "W" : scored < conceded ? "L" : "D";
  const scoreline = `${match.home_team_name || "Unknown club"} ${match.home_score}–${match.away_score} ${match.away_team_name || "Unknown club"}`;
  return { outcome, conceded, scoreline };
}

function renderForm(results) {
  if (!results.length) {
    showStatus("form-status", "No completed results are available.");
    return;
  }
  const outcomes = results.map(({ match }) => getResult(match));
  const labels = { W: "Win", D: "Draw", L: "Loss" };
  const list = document.getElementById("form-results");
  for (const { outcome, scoreline } of outcomes.slice(0, 5).reverse()) {
    const badge = document.createElement("li");
    badge.dataset.outcome = outcome;
    badge.textContent = outcome;
    badge.tabIndex = 0;
    badge.setAttribute("aria-label", `${labels[outcome]}: ${scoreline}`);
    const tooltip = document.createElement("span");
    tooltip.className = "form-tooltip";
    tooltip.setAttribute("aria-hidden", "true");
    tooltip.textContent = scoreline;
    badge.append(tooltip);
    list.append(badge);
  }
  document.getElementById("clean-sheet-count").textContent = outcomes.filter(({ conceded }) => conceded === 0).length;
  document.getElementById("form-content").hidden = false;
  showStatus("form-status");
}

function renderMatch(id, entry, showResult) {
  if (!entry) {
    showStatus(`${id}-status`, showResult ? "No completed match is available." : "No upcoming fixture is available.");
    return;
  }
  const { match, timestamp } = entry;
  const card = matchTemplate.content.cloneNode(true);
  const time = card.querySelector("time");
  time.dateTime = match.kickoff_at ?? match.date;
  time.textContent = matchDate.format(timestamp);
  setClubName(card.querySelector(".match-home"), match.home_team_id, match.home_team_name);
  setClubName(card.querySelector(".match-away"), match.away_team_id, match.away_team_name);
  const score = card.querySelector(".match-score");
  if (showResult && match.home_score != null && match.away_score != null) {
    score.textContent = `${match.home_score} : ${match.away_score}`;
    score.classList.add("is-result");
  } else if (!showResult && match.status === "TIMED" && match.kickoff_at) {
    score.textContent = kickoffTime.format(timestamp);
  } else {
    score.textContent = "—";
  }
  const panel = document.getElementById(id);
  panel.append(card);
  panel.hidden = false;
  showStatus(`${id}-status`);
}

async function loadMatches() {
  const matches = await fetchRows(`matches?team_id=${teamId}`);
  const seasons = matches.map(({ season }) => season).filter(Number.isInteger);
  const season = seasons.length ? Math.max(...seasons) : null;
  const entries = matches.filter((match) => match.season === season)
    .map((match) => ({ match, timestamp: Date.parse(match.kickoff_at ?? match.date) }))
    .filter(({ timestamp }) => Number.isFinite(timestamp));
  const finished = entries.filter(({ match }) => match.status === "FINISHED")
    .sort((a, b) => b.timestamp - a.timestamp || b.match.id - a.match.id);
  const results = finished.filter(({ match }) => match.home_score != null && match.away_score != null);
  const now = Date.now();
  const today = matchDay.format(now);
  const upcoming = entries.filter(({ match, timestamp }) => isUpcomingMatch(match, timestamp, now, today))
    .sort((a, b) => a.timestamp - b.timestamp || a.match.id - b.match.id);

  if (season != null) {
    const label = document.getElementById("team-season");
    label.textContent = seasonLabel(season);
    label.hidden = false;
    const params = new URLSearchParams({ team_id: teamId, season, view: "dates", upcoming: "1" });
    const link = document.getElementById("team-fixtures-link");
    link.href = `/fixtures?${params}`;
    link.hidden = false;
  }
  renderForm(results);
  renderMatch("last-match", finished[0], true);
  renderMatch("next-match", upcoming[0], false);
}

async function loadTeam() {
  if (!Number.isSafeInteger(teamId) || teamId < 1) {
    teamStatus.textContent = "Club not found.";
    return;
  }
  const response = await fetch(`/api/teams/${teamId}`);
  if (response.status === 404) {
    teamStatus.textContent = "Club not found.";
    return;
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const team = await response.json();
  teamName.textContent = team.name;
  document.title = `${team.name} | OffsideStats`;
  teamStatus.hidden = true;
  document.getElementById("team-content").hidden = false;
  await Promise.all([
    loadSquad().catch(() => showStatus("squad-status", "Could not load squad. Refresh the page to try again.")),
    loadMatches().catch(() => {
      for (const id of ["form-status", "last-match-status", "next-match-status"]) {
        showStatus(id, "Could not load match data. Refresh the page to try again.");
      }
    }),
  ]);
}

fetchLastSynced().then((timestamp) => setLastSynced(document.getElementById("last-synced"), timestamp));

loadTeam().catch(() => {
  teamStatus.textContent = "Could not load this club. Refresh the page to try again.";
});
