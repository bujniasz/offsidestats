import { fetchRows, isUpcomingMatch, kickoffTime, matchDay, seasonLabel, setClubName, setLastSynced, timeZone } from "./match-data.js";

const matchLimit = 6;
const matchDate = new Intl.DateTimeFormat("en-GB", {
  timeZone, weekday: "short", day: "numeric", month: "short",
});

const matchTemplate = document.querySelector("#match-template");
const seasonSelect = document.getElementById("season");
const lastSynced = document.getElementById("last-synced");
let dashboardRequest = 0;

function showStatus(id, message) {
  const status = document.getElementById(id);
  if (message) {
    status.textContent = message;
  }
  status.hidden = !message;
}

function renderStandings(standings) {
  if (standings.length === 0) {
    showStatus("standings-status", "No standings have been imported for this season.");
    return;
  }

  const body = document.querySelector("#standings-rows");
  for (const team of standings) {
    const row = body.insertRow();
    row.insertCell().textContent = team.position;
    const club = row.insertCell();
    club.className = "club-name";
    setClubName(club, team.team_id, team.team_name);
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

  document.querySelector("#standings-table").hidden = false;
  setLastSynced(lastSynced, standings[0].synced_at);
  showStatus("standings-status");
}

function renderMatch({ match, timestamp }, showResult) {
  const row = matchTemplate.content.cloneNode(true);
  const date = row.querySelector("time");
  const score = row.querySelector(".match-score");

  date.dateTime = match.kickoff_at ?? match.date;
  date.textContent = matchDate.format(timestamp);
  setClubName(row.querySelector(".match-home"), match.home_team_id, match.home_team_name);
  setClubName(row.querySelector(".match-away"), match.away_team_id, match.away_team_name);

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

function renderMatches(rows) {
  const matches = rows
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

function loadDashboard() {
  const request = ++dashboardRequest;
  lastSynced.hidden = true;
  const query = seasonSelect.value ? `?season=${seasonSelect.value}` : "";
  document.getElementById("standings-rows").replaceChildren();
  document.getElementById("standings-table").hidden = true;
  showStatus("standings-status", "Loading standings…");
  for (const id of ["results", "fixtures"]) {
    const list = document.getElementById(`${id}-list`);
    list.replaceChildren();
    list.hidden = true;
    showStatus(`${id}-status`, `Loading ${id}…`);
  }

  fetchRows(`standings${query}`).then((standings) => {
    if (request === dashboardRequest) {
      renderStandings(standings);
    }
  }).catch(() => {
    if (request === dashboardRequest) {
      showStatus("standings-status", "Could not load standings. Refresh the page to try again.");
    }
  });
  fetchRows(`matches${query}`).then((matches) => {
    if (request === dashboardRequest) {
      renderMatches(matches);
    }
  }).catch(() => {
    if (request === dashboardRequest) {
      showStatus("results-status", "Could not load results. Refresh the page to try again.");
      showStatus("fixtures-status", "Could not load fixtures. Refresh the page to try again.");
    }
  });
}

async function loadSeasons() {
  try {
    const seasons = await fetchRows("matches/seasons");
    seasonSelect.append(...seasons.map((year) => new Option(`Season ${seasonLabel(year)}`, String(year))));
    seasonSelect.hidden = !seasons.length;
  } catch {
    // The dashboard can still request the latest data if the season list is unavailable.
  }
  loadDashboard();
}

seasonSelect.addEventListener("change", loadDashboard);
loadSeasons();
