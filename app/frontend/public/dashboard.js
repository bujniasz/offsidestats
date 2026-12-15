const matchLimit = 5;
const timeZone = "Europe/Warsaw";
const matchDate = new Intl.DateTimeFormat("pl-PL", {
  timeZone, weekday: "short", day: "numeric", month: "short",
});
const kickoffTime = new Intl.DateTimeFormat("pl-PL", {
  timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const localDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
});

const clubTemplate = document.querySelector("#club-template");
const matchTemplate = document.querySelector("#match-template");

async function fetchRows(path) {
  const response = await fetch(`/api/${path}`);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const rows = await response.json();
  if (!Array.isArray(rows)) {
    throw new Error("Nieprawidłowa odpowiedź API");
  }
  return rows;
}

function renderClub(id, name) {
  const club = clubTemplate.content.cloneNode(true);
  const label = name?.replace(/\s+A?FC$/i, "") || "Do ustalenia";
  const mark = club.querySelector(".club-mark");
  const words = label.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const initials = words.length === 1
    ? words[0].slice(0, 3)
    : words.slice(0, 3).map((word) => word[0]).join("");

  mark.textContent = id == null ? "?" : initials.toUpperCase();
  mark.dataset.color = (id ?? 0) % 6;
  club.querySelector(".club-name").textContent = label;
  return club;
}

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
    showStatus("standings-status", "Brak zaimportowanej tabeli ligowej.");
    return;
  }

  const body = document.querySelector("#standings-rows");
  for (const team of standings) {
    const row = body.insertRow();
    row.insertCell().textContent = team.position;
    row.insertCell().append(renderClub(team.team_id, team.team_name));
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
  const year = standings[0].season;
  season.textContent = `Sezon ${year}/${String(year + 1).slice(-2)}`;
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
  row.querySelector(".match-home").append(renderClub(match.home_team_id, match.home_team_name));
  row.querySelector(".match-away").append(renderClub(match.away_team_id, match.away_team_name));

  if (showResult) {
    score.textContent = match.home_score == null || match.away_score == null
      ? "—" : `${match.home_score} : ${match.away_score}`;
    score.classList.add("is-result");
  } else if (match.status === "TIMED" && match.kickoff_at) {
    score.textContent = kickoffTime.format(timestamp);
  } else {
    score.textContent = "—";
    score.setAttribute("aria-label", "Godzina do ustalenia");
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
  const today = localDay.format(now);

  const results = matches
    .filter(({ match }) => match.status === "FINISHED")
    .sort((a, b) => b.timestamp - a.timestamp || a.match.id - b.match.id);
  const fixtures = matches
    .filter(({ match, timestamp }) => {
      if (match.status === "TIMED" && match.kickoff_at) {
        return timestamp >= now;
      }
      return ["SCHEDULED", "TIMED"].includes(match.status) && localDay.format(timestamp) >= today;
    })
    .sort((a, b) => a.timestamp - b.timestamp || a.match.id - b.match.id);

  renderMatchList("results", results, true, "Brak zaimportowanych wyników.");
  renderMatchList("fixtures", fixtures, false, "Brak zaplanowanych meczów w zaimportowanych danych.");
}

loadStandings().catch(() => {
  showStatus("standings-status", "Nie udało się pobrać tabeli. Odśwież stronę, aby spróbować ponownie.");
});
loadMatches().catch(() => {
  showStatus("results-status", "Nie udało się pobrać wyników. Odśwież stronę, aby spróbować ponownie.");
  showStatus("fixtures-status", "Nie udało się pobrać terminarza. Odśwież stronę, aby spróbować ponownie.");
});
