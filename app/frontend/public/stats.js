import { fetchData, fetchRows, seasonLabel, setClubName, setLastSynced } from "./match-data.js";

const seasonSelect = document.getElementById("stats-season");
const lastSynced = document.getElementById("last-synced");
const rankings = [
  { id: "scorers", source: "top_scorers", field: "goals", players: true },
  { id: "assists", source: "top_assists", field: "assists", players: true },
  { id: "clean-sheets", source: "team_clean_sheets", field: "clean_sheets", players: false },
];
let statsRequest = 0;

function renderRanking(ranking, rows) {
  const { id, field, players } = ranking;
  const status = document.getElementById(`${id}-status`);
  if (!rows.length) {
    status.textContent = "No statistics available for this season.";
    return;
  }

  const body = document.getElementById(`${id}-rows`);
  for (const entry of rows) {
    const row = body.insertRow();
    row.insertCell().textContent = entry.rank;
    const nameCell = row.insertCell();
    if (players) {
      const name = document.createElement("span");
      name.className = "stats-player-name";
      name.textContent = entry.player_name;
      const club = document.createElement("span");
      club.className = "stats-club";
      setClubName(club, entry.team_id, entry.team_name);
      nameCell.append(name, club);
    } else {
      nameCell.className = "club-name";
      setClubName(nameCell, entry.team_id, entry.team_name);
    }
    const value = row.insertCell();
    value.className = "points";
    value.textContent = entry[field];
  }
  document.getElementById(`${id}-table`).hidden = false;
  status.hidden = true;
}

async function loadStats() {
  const request = ++statsRequest;
  const query = seasonSelect.value ? `?season=${seasonSelect.value}` : "";
  lastSynced.hidden = true;
  for (const { id } of rankings) {
    document.getElementById(`${id}-rows`).replaceChildren();
    document.getElementById(`${id}-table`).hidden = true;
    const status = document.getElementById(`${id}-status`);
    status.textContent = "Loading statistics…";
    status.hidden = false;
  }

  try {
    const stats = await fetchData(`stats${query}`);
    if (request !== statsRequest) {
      return;
    }
    for (const ranking of rankings) {
      renderRanking(ranking, stats[ranking.source]);
    }
    setLastSynced(lastSynced, stats.last_synced_at);
  } catch {
    if (request === statsRequest) {
      for (const { id } of rankings) {
        const status = document.getElementById(`${id}-status`);
        status.textContent = "Could not load statistics. Refresh the page to try again.";
        status.hidden = false;
      }
    }
  }
}

async function loadSeasons() {
  try {
    const seasons = await fetchRows("matches/seasons");
    seasonSelect.append(...seasons.map((year) => new Option(seasonLabel(year), String(year))));
    document.getElementById("stats-season-label").hidden = !seasons.length;
  } catch {
    // The rankings endpoint can still return the latest season.
  }
  await loadStats();
}

seasonSelect.addEventListener("change", loadStats);
loadSeasons();
