# foodie-notes-awards

The US restaurants with a Michelin star or a Bib Gourmand in the newest guide, as one small file
([awards.json](awards.json)) for the Foodie Notes app. It's read from Wikipedia's lists of Michelin
restaurants every Monday by a GitHub job ([.github/workflows/update.yml](.github/workflows/update.yml)),
so when Wikipedia's tables change, only [tools/](tools/) needs a fix: the app keeps reading the same
file, and keeps the last good one meanwhile.

Nothing here is from the Michelin Guide's site: its terms don't allow copying it. The app links to
the Guide's own page for you to check.

## Where it comes from

- **Awards:** the Wikipedia pages in [sources.json](sources.json) (one per US guide, and the US Bib
  Gourmand list), read through Wikipedia's API. Each table is read by its header names (Name,
  Location, a column per guide year); a restaurant is kept when the newest year's cell has 1–3 stars
  or a Bib Gourmand mark. Closed places are marked closed there, so they're left out.
- **Positions:** the restaurant's Wikipedia article (or its Wikidata item) when it has one, then the
  same-named place near it in [foodie-notes-osm](https://github.com/blightfang52/foodie-notes-osm)'s
  OpenStreetMap files, which gives the exact spot and its OpenStreetMap id. Partial names ("Langer's"
  for "Langer's Deli") only match on whole words; the build lists them, to look over.
- **Guide links:** Wikidata's Michelin Restaurants ID (P4160), where it has one.

## Checks

A page that can't be read, or has lost more than a third of its restaurants, keeps last time's
rows (with a warning in the run). A star count other than 1–3, a row with no state, a page with
nothing read and nothing from before, or fewer than half last time's awards in all stops the run
before anything is written.

## awards.json (format 1)

```json
{
  "format": 1, "updated": "2026-12-17", "credit": "…", "licence": "CC BY-SA 4.0",
  "awards": [
    { "name": "Benu", "city": "San Francisco", "state": "CA", "stars": 3, "year": 2026,
      "lat": 37.785462, "lng": -122.39908, "osm": "n4436674292", "wiki": "Benu (restaurant)", "src": "stars-ca" },
    { "name": "Ovenbird", "city": "Birmingham", "state": "AL", "bib": true, "year": 2026, "src": "bib-us" }
  ]
}
```

`stars` (1–3) or `bib`; `year`: the guide; `lat`/`lng` only when known; `osm`: the OpenStreetMap
place ("n123" a node, "w5" a way) when matched; `guide`: the Michelin Guide's page, when Wikidata
has it; `wiki`: the restaurant's Wikipedia article; `src`: which list (sources.json's id). A new
field may be added; one is only removed or changed in a new format.

## Running it

Node 24, no packages:

```
node tools/build.mjs --dry-run                 # build and check only
node tools/build.mjs                           # write awards.json if anything changed
node tools/build.mjs --cache .cache/http       # keep downloads while trying changes
```

## Licence

The awards come from Wikipedia's lists, under the Creative Commons Attribution-ShareAlike 4.0
licence (https://creativecommons.org/licenses/by-sa/4.0/), so awards.json is shared under the same
licence: credit "Wikipedia contributors". Positions matched to OpenStreetMap are © OpenStreetMap
contributors (ODbL 1.0). The code in tools/ is the app's author's.
