import catalog from "./catalog.public.json" with { type: "json" };

document.title = catalog.holder;
document.querySelector("#holder").textContent = catalog.holder;
const panel = document.querySelector("#catalog");

function listTerms(item, title, prefix) {
  const section = document.createElement("article");
  const heading = document.createElement("h3");
  heading.textContent = title;
  const id = document.createElement("p");
  id.textContent = prefix;
  const credit = document.createElement("p");
  credit.textContent = item.credit;
  const list = document.createElement("ul");
  for (const [use, term] of Object.entries(item.license.uses)) {
    const row = document.createElement("li");
    row.textContent = `${catalog.destinations[use]} — ${term.condition}`;
    list.append(row);
  }
  section.append(heading, id, credit, list);
  panel.append(section);
}

for (const [label, entries] of [["Assets", catalog.assets], ["Replacement offers", catalog.offers]]) {
  const heading = document.createElement("h2");
  heading.textContent = label;
  panel.append(heading);
  for (const [id, item] of Object.entries(entries)) {
    const title = catalog.assets[item.assetId ?? id].title;
    listTerms(item, title, `${id} · ${item.license.version}`);
  }
}
