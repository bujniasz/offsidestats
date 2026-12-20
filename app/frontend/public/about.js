import { fetchLastSynced, setLastSynced } from "./match-data.js";

const contents = document.getElementById("about-contents");
const list = document.getElementById("about-contents-list");
const headings = document.querySelectorAll("#about-content h2, #about-content h3, #about-content h4, #about-content h5, #about-content h6");

for (const heading of headings) {
  if (!heading.id) {
    const base = heading.textContent.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
    let id = base;
    let suffix = 2;
    while (document.getElementById(id)) {
      id = `${base}-${suffix++}`;
    }
    heading.id = id;
  }

  const item = document.createElement("li");
  item.style.setProperty("--heading-depth", Number(heading.tagName.slice(1)) - 2);
  const link = document.createElement("a");
  link.href = `#${heading.id}`;
  link.textContent = heading.textContent;
  item.append(link);
  list.append(item);
}
contents.hidden = !headings.length;

function highlightSelectedHeading() {
  for (const link of list.querySelectorAll("a")) {
    if (link.hash === window.location.hash) {
      link.setAttribute("aria-current", "location");
    } else {
      link.removeAttribute("aria-current");
    }
  }
}

window.addEventListener("hashchange", highlightSelectedHeading);
highlightSelectedHeading();

fetchLastSynced().then((timestamp) => setLastSynced(document.getElementById("last-synced"), timestamp));
