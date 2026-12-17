import { fetchRows, isUpcomingMatch, kickoffTime, matchDay, seasonLabel, timeZone } from "./match-data.js";

const matchLimit = 5;
const matchDate = new Intl.DateTimeFormat("en-GB", {
  timeZone, weekday: "short", day: "numeric", month: "short",
});

const matchTemplate = document.querySelector("#match-template");

function showStatus(id, message) {
  const status = document.getElementById(id);
  if (message) {
    status.textContent = message;
  } else {
    status.hidden = true;
  }
}

async function loadStandings() {
  const standings = await fetchRows("standings");
  if (standings.length === 0) {
    showStatus("standings-status", "No standings have been imported yet.");
    return;
  }

  const body = document.querySelector("#standings-rows");
  for (const team of standings) {
    const row = body.insertRow();
    row.insertCell().textContent = team.position;
    const club = row.insertCell();
    club.className = "club-name";
    club.textContent = team.team_name;
    row.insertCell().textContent = team.played;

    for (const count of [team.won, team.drawn, team.lost]) {
      const cell = row.insertCell();
      cell.className = "table-detail";
      cell.textContent = count;
    }

    row.insertCell().textContent = team.goal_difference > 0
      ? `+${team.goal_difference}` : team.goal_difference;
    const points = row.insertCell();
    points.className = "points";
    points.textContent = team.points;
  }

  const season = document.querySelector("#season");
  season.textContent = `Season ${seasonLabel(standings[0].season)}`;
  season.hidden = false;
  document.querySelector("#standings-table").hidden = false;
  showStatus("standings-status");
}

function renderMatch({ match, timestamp }, showResult) {
  const row = matchTemplate.content.cloneNode(true);
  const date = row.querySelector("time");
  const score = row.querySelector(".match-score");

  date.dateTime = match.kickoff_at ?? match.date;
  date.textContent = matchDate.format(timestamp);
  row.querySelector(".match-home").textContent = match.home_team_name || "To be confirmed";
  row.querySelector(".match-away").textContent = match.away_team_name || "To be confirmed";

  if (showResult) {
    score.textContent = match.home_score == null || match.away_score == null
      ? "—" : `${match.home_score} : ${match.away_score}`;
    score.classList.add("is-result");
  } else if (match.status === "TIMED" && match.kickoff_at) {
    score.textContent = kickoffTime.format(timestamp);
  } else {
    score.textContent = "—";
    score.setAttribute("aria-label", "Kick-off time to be confirmed");
  }
  return row;
}

function renderMatchList(id, matches, showResult, emptyMessage) {
  if (matches.length === 0) {
    showStatus(`${id}-status`, emptyMessage);
    return;
  }

  const list = document.getElementById(`${id}-list`);
  list.append(...matches.slice(0, matchLimit).map((match) => renderMatch(match, showResult)));
  list.hidden = false;
  showStatus(`${id}-status`);
}

async function loadMatches() {
  const matches = (await fetchRows("matches"))
    .map((match) => ({ match, timestamp: Date.parse(match.kickoff_at ?? match.date) }))
    .filter(({ timestamp }) => Number.isFinite(timestamp));
  const now = Date.now();
  const today = matchDay.format(now);

  const results = matches
    .filter(({ match }) => match.status === "FINISHED")
    .sort((a, b) => b.timestamp - a.timestamp || a.match.id - b.match.id);
  const fixtures = matches
    .filter(({ match, timestamp }) => isUpcomingMatch(match, timestamp, now, today))
    .sort((a, b) => a.timestamp - b.timestamp || a.match.id - b.match.id);

  renderMatchList("results", results, true, "No results have been imported yet.");
  renderMatchList("fixtures", fixtures, false, "No upcoming fixtures in the imported data.");
}

loadStandings().catch(() => {
  showStatus("standings-status", "Could not load standings. Refresh the page to try again.");
});
loadMatches().catch(() => {
  showStatus("results-status", "Could not load results. Refresh the page to try again.");
  showStatus("fixtures-status", "Could not load fixtures. Refresh the page to try again.");
});
