// node --test tools/parse.test.mjs  (run by the workflow before each build)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPage, location, award, yearOf } from './parse.mjs';
import { nameKey, startsAs, nameWords } from './build.mjs';

const stars = `
==Northern California==
{| class="wikitable sortable plainrowheaders"
|+ Michelin-starred restaurants
! scope="col" | Name
! scope="col" | Cuisine
! scope="col" | Location
! scope="col" | 2020<br><small>No Guide</small>
! scope="col" | 2025
! scope="col" | 2026
|-
! scope="row"| [[Zelbrook (restaurant)|Zelbrook]]
|[[Korean cuisine|Korean]]||[[Japantown, San Francisco|San Francisco – Japantown]]
| colspan="1" style="background:lightgray"|
| {{Michelin stars table cell|stars=2}}
| {{Michelin stars table cell|stars=3}}
|-
! scope="row"| [[Quillfern]]
|[[Italian cuisine|Italian]] |||[[Los Gatos, California|Los Gatos]]
| colspan="1" style="background:lightgray"|
| colspan="2" {{Michelin stars table cell|stars=closed}}<ref>{{Cite web|title=closing}}</ref>
|-
! scope="row"| Oakfern
| Thai || [[Brentwood, Austin, Texas|Austin – Brentwood]]
| colspan="1" style="background:lightgray"|
| {{Michelin stars table cell|stars=none}}
| {{Michelin stars table cell|stars=1}}
|}
=== 2011–2020 ===
{| class="wikitable"
! Name !! Cuisine !! Location !! 2019
|-
| Oldplace || French || Napa || {{Michelin stars table cell|stars=1}}
|}
`;

const bib = `
==Alabama==
{| class="wikitable plainrowheaders"
|+ Key
! scope="row" | {{center|✅}}
| Indicates a Bib Gourmand
|}
{| class="wikitable sortable"
! Name || Cuisine || Location ||2025 ||2026
|-
|[[Bayonet (restaurant)|Bayonet]] ||[[Seafood]] ||[[Birmingham, Alabama|Birmingham]]
|! scope="row" style="background-color:#fffceb" |{{center|✅}}
|! scope="row" style="background-color:#fffceb" |{{center|✅}}
|-
|Gone Grill ||Thai ||[[Mobile, Alabama|Mobile]]
|! scope="row" style="background-color:#fffceb" |{{center|✅}}
|
|-
!colspan="3" style="text-align: center;background: lightgray;|Reference(s) ||<ref name="x">{{cite web |title=A}}</ref> ||<ref name="y">{{cite web |title=B}}</ref>
|}
==Washington, D.C.==
=== 2021–2026 ===
{| class="wikitable sortable"
! Name || Cuisine || Location ||2026
|-
|Nalu ||Peruvian ||[[Shaw (Washington, D.C.)|DC – Shaw]]
|{{center|✅}}
|}
`;

test('stars: newest year, closed and history left out, odd bars and spans', () => {
  const r = readPage(stars, { defaultState: 'CA' });
  assert.equal(r.year, 2026);
  assert.deepEqual(r.rows.map((x) => [x.name, x.stars, x.city, x.state, x.article]), [
    ['Zelbrook', 3, 'San Francisco', 'CA', 'Zelbrook (restaurant)'],
    ['Oakfern', 1, 'Austin', 'TX', null],
  ]);
  assert.equal(r.skipped, 0);
});

test('bib: section states, ✅ cells, footer row ignored', () => {
  const r = readPage(bib);
  assert.deepEqual(r.rows.map((x) => [x.name, x.bib, x.city, x.state]), [
    ['Bayonet', true, 'Birmingham', 'AL'],
    ['Nalu', true, 'Washington', 'DC'],
  ]);
});

test('locations', () => {
  assert.deepEqual(location('Georgia – Atlanta', 'Atlanta, Georgia'), { city: 'Atlanta', state: 'GA', link: 'Atlanta, Georgia' });
  assert.deepEqual(location('Chicago – South Loop', 'South Loop, Chicago'), { city: 'Chicago', state: null, link: 'South Loop, Chicago' });
  assert.equal(location('Elk', 'Elk, Mendocino County, California').city, 'Elk');
});

test('cells and years', () => {
  assert.equal(award('{{Michelin stars table cell|stars=2}}'), 2);
  assert.equal(award('{{Michelin stars table cell|stars=none}}'), null);
  assert.equal(award('{{center|✅}}'), 'bib');
  assert.equal(yearOf('2010–2018<br><small>No Guide</small>'), null);
  assert.equal(yearOf('2026'), 2026);
});

test('names', () => {
  assert.equal(nameKey("The Busy Bee Café"), 'busybeecafe');
  assert.equal(nameKey('Benu Restaurant'), 'benu');
  assert.ok(startsAs(nameWords("Langer's Deli"), nameWords("Langer's"), true));
  assert.ok(!startsAs(nameWords("Langer's Deli"), nameWords("Langer's"), false));
  assert.ok(startsAs(nameWords("Del Rossi's"), nameWords("Del Rossi's Cheesesteak Co."), false));
  assert.ok(!startsAs(nameWords('Union'), nameWords('Union Dumpling House'), false));
  assert.ok(startsAs(nameWords('Union'), nameWords('Union Dumpling House'), true));
  assert.ok(!startsAs(nameWords("Bell's"), nameWords('Bell Street Farm'), true));
});
