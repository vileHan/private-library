// Testfälle für die Katalogregeln (js/classify.js) und das Zusammenfassen zu Werken (js/works.js).
// Die Daten werden live von der DNB geholt – so testen wir gegen echte Datensätze.
// Ausführen: im Browser tests/index.html (lokaler Server), in GitHub Actions Workflow „Tests“.
import { CONFIG } from '../js/config.js';
import { fetchRecords, searchDnb, displayName, hasLanguage } from '../js/dnb.js';
import { classify } from '../js/classify.js';
import { groupEditions, normalizeText, isOmnibus, fillGenres, genreFromSubjects, searchTitleOf } from '../js/works.js';
import { cleanTitle, splitVolumePrefix, isPublisherSeries, cleanSeriesName, splitTitleSubtitle, plausibleYear } from '../js/titles.js';
import { isbn13to10 } from '../js/isbn.js';

// Muss im Katalog bleiben (ISBN → Titel zur Lesbarkeit)
export const KEEP = {
  '9783630874876': 'Unterleuten (Roman)',
  '9783570304280': 'Eragon – Der Auftrag des Ältesten',
  '9783426503737': 'Der Augenjäger (Thriller)',
  '9783702242329': '17 Erkenntnisse über Leander Blum (Jugendroman mit zusätzlicher Lerngattung)',
  '9783950194753': 'Das eherne Zeitalter (Gedichte, fälschlich als Merchandise markiert)',
  '9783962380946': 'Der Erdbeerbaum (Kinderbuch mit zusätzlicher Sachgattung)',
  '9783851979053': 'Der Karatehamster (Kinderbuch)',
  '9783404158768': 'Getäuscht (Thriller, alter Datensatz ohne Gattung)',
  '9783257237085': 'Glatteis (Roman, alter Datensatz ohne Gattung)',
  '9783764502737': 'Göttertrank (historischer Roman)',
  '9783948722364': 'Hey, hey, hey, Taxi! 2 (Saša Stanišić)',
  '9783907459201': 'Das Bündnis (Roman mit Karton-Einband „Card cover“)',
  '9783765569180': 'Der Bär, das Mädchen … (Bilderbuch, „Hardback (stationery)“)',
  '9783551691156': 'Hilfe! Eine Woche ohne Handy (Erstlesebuch)',
  '9783702241865': 'Das flüchtige Nu des Lebens (literarisches Lesebuch)',
};

// Muss herausfallen
export const DROP = {
  '9783570132692': 'Hinter den Kulissen von Eragon – das Filmbuch (Jugendsachbuch)',
  '9783570138755': 'Eragon – alles über die fantastische Welt Alagaësia (Begleitbuch)',
  '9783836954228': 'Fiete Anders – Trinkflasche (Merchandise)',
  '9783950501476': 'Hyänenkind – Rollenspiel-Kampagne',
  '9783625185987': 'Der große Rätselblock 51',
  '9783664265329': 'Der Damhirsch (Wandkalender)',
  '9783831004683': 'Mein erster Weltatlas',
  '9783649604525': 'Ferien am Meer – Malblock',
};

async function byIsbn(isbn) {
  const res = await fetchRecords(`num=${isbn}`, 1, { pageSize: 10, keepAll: true });
  return res.editions.find((e) => e.isbns.includes(isbn));
}

/** Führt alle Tests aus und liefert [{ name, ok, detail }] */
export async function runAll() {
  const results = [];
  const opts = { excludeGenreGroups: CONFIG.catalogFilter.excludeGenreGroups };
  // DNB nicht erreichbar (z. B. Abschaltung 11/2026): die Netz-Tests als ein Fehler melden, die Prüfungen ohne Netz
  // unten trotzdem laufen lassen (22.11.2026)
  try {
  for (const [isbn, label] of Object.entries(KEEP)) {
    const e = await byIsbn(isbn);
    const r = e ? classify(e, opts) : { keep: false, reason: 'bei der DNB nicht gefunden' };
    results.push({ name: `bleibt: ${label}`, ok: !!e && r.keep && e.isPrintText, detail: r.reason || (e?.isPrintText ? '' : 'nicht als gedruckter Text erkannt') });
  }
  for (const [isbn, label] of Object.entries(DROP)) {
    const e = await byIsbn(isbn);
    const r = e ? classify(e, opts) : { keep: true, reason: 'bei der DNB nicht gefunden' };
    results.push({ name: `fällt raus: ${label}`, ok: !!e && !r.keep, detail: r.reason || '' });
  }

  // Eragon: Bände sauber getrennt, „Eragon“-Ausgaben richtig zugeordnet, kein Begleitbuch ohne Autor
  const editions = [];
  for (let cursor = 1, i = 0; cursor && i < 4; i++) {
    const res = await searchDnb('Eragon', cursor);
    editions.push(...res.editions);
    cursor = res.next;
  }
  const works = groupEditions(editions);
  const find = (isbn) => works.find((w) => w.isbns.includes(isbn));
  const v1 = find('9783442366064'); // „Eragon : das Vermächtnis der Drachenreiter ; Roman zum Film“
  results.push({ name: 'Eragon-Filmausgabe gehört zu „Das Vermächtnis der Drachenreiter“', ok: v1?.title === 'Das Vermächtnis der Drachenreiter', detail: v1 ? `${v1.title} (${v1.editions.length} Ausgaben)` : 'nicht gefunden' });
  const gabel = find('9783570313947');
  results.push({ name: '„Die Gabel, die Hexe und der Wurm“ ist ein eigenes Buch', ok: !!gabel && /Gabel/.test(gabel.title) && !gabel.isbns.includes('9783442366064'), detail: gabel ? gabel.title : 'nicht gefunden' });
  const v2 = find('9783570304280');
  results.push({ name: '„Der Auftrag des Ältesten“ hat 5–12 Ausgaben', ok: !!v2 && v2.editions.length >= 5 && v2.editions.length <= 12, detail: v2 ? `${v2.editions.length} Ausgaben` : 'nicht gefunden' });
  const plain = works.filter((w) => w.title === 'Eragon');
  results.push({ name: 'Kein Werk heißt nur „Eragon“', ok: plain.length === 0, detail: plain.map((w) => `${w.title} / ${w.authors.join(', ') || 'ohne Autor'}`).join('; ') });
  const noAuthor = works.filter((w) => !w.authors.length);
  results.push({ name: 'Keine Eragon-Treffer ohne Autor', ok: noAuthor.length === 0, detail: noAuthor.map((w) => w.title).join('; ') });

  // Harry Dresden: Übersetzerangabe im Bandtitel („Sturmnacht / [Dt. von: …“) darf keine Doppel-Einträge erzeugen
  const dresden = [];
  for (let cursor = 1, i = 0; cursor && i < 3; i++) {
    const res = await searchDnb('Sturmnacht Butcher', cursor);
    dresden.push(...res.editions);
    cursor = res.next;
  }
  const dWorks = groupEditions(dresden).filter((w) => /Sturmnacht/.test(w.title));
  results.push({ name: '„Sturmnacht“ (Harry Dresden 1) ist genau ein Werk, ohne Übersetzerangabe im Titel',
    ok: dWorks.length === 1 && !dWorks[0].title.includes('/'), detail: dWorks.map((w) => `${w.title} (${w.editions.length})`).join('; ') });

  // ---------- Analyse 11/2026: Franchises ----------
  const grouped = async (query, pages = 4) => {
    const eds = [];
    for (let cursor = 1, i = 0; cursor && i < pages; i++) {
      const res = await searchDnb(query, cursor);
      eds.push(...res.editions);
      cursor = res.next;
    }
    return groupEditions(eds);
  };
  const FAN = /offiziell|fanbuch|filmbuch|begleitbuch|filmzitate|rollenspiel|sticker|enzyklop|aus den filmen|schuber|unnützes/i;

  const hdr = await grouped('Herr der Ringe');
  const hdr3 = hdr.filter((w) => /Tolkien/.test(w.authors.join()) && Number(w.volume) === 3 && /Herr der Ringe/.test(w.series));
  results.push({ name: 'Herr der Ringe Band 3 ist ein Werk (Wiederkehr/Rückkehr des Königs = zwei Übersetzungen)',
    ok: hdr3.length === 1, detail: hdr3.map((w) => `${w.title} (${w.editions.length})`).join('; ') });
  const hdrBad = hdr.filter((w) => FAN.test(`${w.title} ${w.subtitle}`) || /Bd\.|Neuausgabe|Ausgabe in neuer/.test(w.title));
  results.push({ name: 'Herr der Ringe: keine Fan-/Film-/Rollenspielbücher, keine „Bd.“/„Neuausgabe“ im Titel',
    ok: hdrBad.length === 0, detail: hdrBad.map((w) => w.title).join('; ') });

  const percy = (await grouped('Diebe im Olymp', 2)).filter((w) => /Riordan/.test(w.authors.join()));
  results.push({ name: 'Percy Jackson „Diebe im Olymp“ ist genau ein Werk (statt 4 Schreibweisen)',
    ok: percy.length === 1, detail: percy.map((w) => `${w.title} (${w.editions.length})`).join('; ') });

  const hobbitBad = (await grouped('Hobbit', 2)).filter((w) => FAN.test(`${w.title} ${w.subtitle}`));
  results.push({ name: 'Hobbit: keine Film-/Begleit-/Sticker-Bücher, keine Enzyklopädie', ok: hobbitBad.length === 0,
    detail: hobbitBad.map((w) => w.title).join('; ') });

  const narnia = (await grouped('König von Narnia', 2)).filter((w) => /Lewis/.test(w.authors.join()));
  results.push({ name: 'Narnia: „Der König von Narnia“ ohne Klammer-Werbetext, als ein Werk',
    ok: narnia.length >= 1 && narnia.every((w) => !w.title.includes('[')) && narnia.filter((w) => /^Der König von Narnia$/.test(w.title)).length === 1,
    detail: narnia.map((w) => w.title).join('; ') });

  const biss = (await grouped('Biss zum Morgengrauen', 2)).filter((w) => /Meyer/.test(w.authors.join()));
  results.push({ name: 'Biss: Verlagsreihe „Carlsen“ gilt nicht als Buchreihe', ok: biss.length >= 1 && biss.every((w) => !/carlsen/i.test(w.series)),
    detail: biss.map((w) => `${w.title} / ${w.series || '–'}`).join('; ') });

  // Sprache selbst geprüft (02.12.2026): Die DNB hat hier keine Sprache im Suchindex (spr=ger fand das Buch nicht)
  const dew = await grouped('Dewald-Koch Nur einen Sommer lang', 1);
  results.push({ name: 'Dewald-Koch „Nur einen Sommer lang“ (2003, ohne Sprache im DNB-Index) wird gefunden',
    ok: dew.some((w) => w.title === 'Nur einen Sommer lang'), detail: dew.map((w) => w.title).join('; ') || 'nichts' });

  // Werkausgabe „Michael Ende ; 1“ ist keine Buchreihe (03.12.2026): Momo ohne Reihe „Michael Ende“
  const momo = (await grouped('Ende Momo', 2)).filter((w) => /Ende/.test(w.authors.join()));
  results.push({ name: 'Momo: Werkausgabe mit Autorennamen („Michael Ende“) gilt nicht als Reihe',
    ok: momo.length >= 1 && momo.every((w) => !/^michael ende$/i.test(w.series || '')), detail: momo.map((w) => `${w.title} / ${w.series || '–'}`).join('; ') });

  const stilton = (await grouped('Geronimo Stilton', 1)).filter((w) => /Stilton/.test(w.authors.join()));
  results.push({ name: 'Geronimo Stilton bleibt eine Reihe (Kunstfigur als Verfasser)',
    ok: stilton.some((w) => /^geronimo stilton$/i.test(w.series || '')), detail: stilton.slice(0, 5).map((w) => `${w.title} / ${w.series || '–'}`).join('; ') });

  // Dungeon Crawler Carl (Analyse 10.11.2026): Band 1 heißt wie die Reihe und hat keine Nummer, Bände 2–5 schon →
  // Band 1 wird ergänzt, Titel aus dem Untertitel ohne „: Roman“
  const dcc = (await grouped('Dinniman Dungeon Crawler Carl', 1)).filter((w) => /Dinniman/.test(w.authors.join()) && w.series === 'Dungeon Crawler Carl');
  const dcc1 = dcc.find((w) => w.volume === '1');
  results.push({ name: 'Dungeon Crawler Carl: erster Band ohne Nummer wird Band 1', ok: !!dcc1 && dcc1.title === 'Entertainment ist Pflicht - Überleben nicht',
    detail: dcc.map((w) => `${w.title} / ${w.volume || '–'}`).join('; ') });
  // Gegenfall (Prüfrunde 10.11.2026): Heißt ein Buch des Autors genau wie die Reihe („Little Brother“, ohne Reihenangabe),
  // ist das der Band 1 – das unnummerierte „Homeland“ bekommt dann KEINEN Band 1
  const lb = groupEditions([
    { isbns: ['9780000000101'], authors: ['Cory Doctorow'], authorsSort: ['Doctorow, Cory'], title: 'Little Brother', sortTitle: 'Little Brother', subtitle: '', series: '', volume: '', looseSeries: '', year: 2008, genres: [], themes: [] },
    { isbns: ['9780000000102'], authors: ['Cory Doctorow'], authorsSort: ['Doctorow, Cory'], title: 'Homeland', sortTitle: 'Homeland', subtitle: '', series: 'Little Brother', volume: '', looseSeries: '', year: 2013, genres: [], themes: [] },
    { isbns: ['9780000000103'], authors: ['Cory Doctorow'], authorsSort: ['Doctorow, Cory'], title: 'Zweiter Teil', sortTitle: 'Zweiter Teil', subtitle: '', series: 'Little Brother', volume: '2', looseSeries: '', year: 2014, genres: [], themes: [] },
  ]);
  results.push({ name: 'Band-1-Regel greift nicht, wenn ein Buch des Autors wie die Reihe heißt (Little Brother)',
    ok: !lb.find((w) => w.title === 'Homeland')?.volume, detail: lb.map((w) => `${w.title} / ${w.volume || '–'}`).join('; ') });

  // Känguru (Analyse 09.11.2026): „Die Känguru-Chroniken“ blieb als „Chroniken“ übrig (Reihe „Die Känguru“ vorne
  // abgeschnitten), Band 4 fehlte (steht nur im Box-Datensatz ohne Autor). Erwartet: volle Titel, Bände 1–5.
  const kang = (await grouped('Marc-Uwe Kling Känguru', 2)).filter((w) => /Kling/.test(w.authors.join()) && w.series);
  const vols = Object.fromEntries(kang.map((w) => [w.volume, w.title]));
  results.push({ name: 'Känguru: volle Titel (nicht „Chroniken“), Reihe Band 1–5 inkl. Band 4 aus dem Box-Datensatz',
    ok: vols[1] === 'Die Känguru-Chroniken' && vols[2] === 'Das Känguru-Manifest' && vols[3] === 'Die Känguru-Offenbarung'
      && vols[4] === 'Die Känguru-Apokryphen' && kang.every((w) => w.series === 'Die Känguru'),
    detail: kang.map((w) => `${w.title} / ${w.series} ${w.volume}`).join('; ') });

  // ---------- Stichprobe 11/2026: neue Bücher, Reihen ohne Nummer, Verlagsreihen ----------
  const wood = (await grouped('Lucy Jane Wood', 1)).filter((w) => /Wood/.test(w.authors.join()));
  const rew = wood.find((w) => w.title === 'Rewitched');
  const unch = wood.find((w) => w.title === 'Uncharmed');
  results.push({ name: 'Rewitched/Uncharmed: Reihe „Selcouth“ erkannt und nach Jahr durchgezählt (Band 1, Band 2), Rewitched 2025',
    ok: !!rew && rew.series === 'Selcouth' && rew.volume === '1' && unch?.volume === '2' && rew.isbns.length >= 2 && rew.year === 2025,
    detail: wood.map((w) => `${w.title} / ${w.series || '–'} ${w.volume || ''} / ${w.year} / ${w.isbns.length} ISBN`).join('; ') });

  const syn = (series, author, title, extra = {}) => ({ isbns: [], authors: [author], authorsSort: [author], title, sortTitle: title,
    subtitle: '', series, volume: series ? '1' : '', looseSeries: '', year: 2020, genres: [], themes: [], ...extra });
  const many = Array.from({ length: 26 }, (_, i) => syn('Testreihe Taschenbuch', `Autor${i}`, `Buch ${i}`));
  const few = Array.from({ length: 5 }, (_, i) => syn('Echte Reihe', `Autor${i}`, `Band ${i}`));
  const checked = groupEditions([...many, ...few]);
  results.push({ name: 'Reihe mit ≥ 25 Autoren gilt als Verlagsreihe, mit 5 Autoren bleibt sie',
    ok: checked.filter((w) => w.series === 'Testreihe Taschenbuch').length === 0 && checked.filter((w) => w.series === 'Echte Reihe').length === 5,
    detail: '' });
  const loose = groupEditions([syn('', 'Wood, Lucy', 'A', { looseSeries: 'Selcouth' }), syn('', 'Wood, Lucy', 'B', { looseSeries: 'Selcouth' }),
    syn('', 'Muster, Max', 'C', { looseSeries: 'Einzelstück' })]);
  // Box-Datensätze (gleiche ISBN, verschiedene Titel): ihre Reihe zählt nur, wenn sie auch bei normalen Ausgaben vorkommt
  const box = groupEditions([
    syn('Mein Kinderbuchhaus', 'Lindgren, Astrid', 'Pippi Langstrumpf', { volume: '5', isbns: ['9783000000019'] }),
    syn('Mein Kinderbuchhaus', 'Lindgren, Astrid', 'Michel aus Lönneberga', { volume: '6', isbns: ['9783000000019'] }),
    syn('', 'Lindgren, Astrid', 'Pippi Langstrumpf', { isbns: ['9783789114465'] }),
    syn('Die Känguru-Reihe', '', 'Die Känguru-Apokryphen', { volume: '4', isbns: ['9783548061610'], authors: [], authorsSort: [] }),
    syn('Die Känguru-Reihe', '', 'Die Känguru-Offenbarung', { volume: '3', isbns: ['9783548061610'], authors: [], authorsSort: [] }),
    syn('', 'Kling, Marc-Uwe', 'Die Känguru-Apokryphen', { isbns: ['9783548291956'] }),
    syn('Die Känguru-Reihe', 'Kling, Marc-Uwe', 'Die Känguru-Chroniken', { volume: '1', isbns: ['9783548000001'] }),
  ]);
  const pippi = box.find((w) => w.title === 'Pippi Langstrumpf' && w.isbns.length);
  const apo = box.find((w) => w.title === 'Die Känguru-Apokryphen' && w.isbns.length);
  results.push({ name: 'Box-Bände: Sammelbox-Reihe fällt weg (Pippi), echte Reihe bleibt und bringt den Band mit (Känguru 4)',
    ok: !!pippi && !pippi.series && !!apo && apo.series === 'Die Känguru-Reihe' && apo.volume === '4' && apo.authors.length === 1,
    detail: `Pippi: ${pippi?.series || '–'} ${pippi?.volume || ''}; Apokryphen: ${apo?.series || '–'} ${apo?.volume || ''} / ${apo?.authors}` });
  results.push({ name: 'Reihe ohne Nummer nur bei ≥ 2 Büchern desselben Autors',
    ok: loose.filter((w) => w.series === 'Selcouth').length === 2 && !loose.find((w) => w.title === 'C').series, detail: '' });

  const amazon = classify({ publisher: 'Independently published', isbns: ['9798287560898'], genres: ['Fantasy'] }, opts);
  results.push({ name: 'Selbstverlag über Amazon fällt raus', ok: !amazon.keep, detail: amazon.reason || '' });
  const crossing = classify({ title: 'Ein Roman', publisher: 'Luxembourg : AmazonCrossing', isbns: ['9782919800001'], genres: ['Liebesromane'] }, opts);
  results.push({ name: 'Amazons Verlagsprogramm (AmazonCrossing) bleibt im Katalog', ok: crossing.keep, detail: crossing.reason || '' });

  // Lern-/Beschäftigungsmaterial und Rollenspiel raus – auch mit erzählender Gattung; echte Romane mit ähnlichen Wörtern bleiben
  const t = (title, keep, genre = 'Kinderbücher bis 11 Jahre') => {
    const r = classify({ title, subtitle: '', publisher: 'Testverlag', isbns: ['9783000000000'], genres: genre ? [genre] : [] }, opts);
    return r.keep === keep ? '' : `„${title}“ ${keep ? 'fiel raus' : 'blieb'} (${r.reason || 'ok'})`;
  };
  const wordFails = [
    t('Mein rabenstarker Vorschulblock - Rechnen', false), t('Die Biene Maja - Lernen ab 3 Jahren', false),
    t('Juli Löwenzahn - Mein Kindergarten-Album', false), t('Barfuß-Freunde : Freundebuch', false),
    t('DSA5 - In den Fängen des Dämons', false), t('Mein Lernblock Buchstaben', false),
    t('Meine Freunde, die Monster', true), t('Lernen fürs Leben', true), t('Das Album meiner Großmutter', true),
    // Stichprobe Lernbücher 11/2026
    t('Trötsch Unser Sandmännchen Sammelordner Meine Kindergartenzeit', false), t('24er VK MAXI Im Kindergarten', false),
    t('Mein bunter Vorschulspaßkalender 2009', false), t('Sudoku Rätsel-Block für Vorschulkinder', false),
    t('Höher, schneller, weiter : das ultimative Sport-Quiz-Buch', false), t('144 kugelrunde Rätsel', false),
    t('Piraten-Rätsel : Konzentration fördern', false), t('Das Märchen-Übungsbuch', false), t('Felix-Kreativbuch', false),
    t('Der kleine Drache Kokosnuss - Mein Ausmal-Panorama', false), t('Buchstaben und Zahlen schreiben ab 5 Jahren', false),
    t('Magie der Selbstregulation : 35 Übungen und Geschichten für Kinder', false),
    t('Quiz und Quatsch. Level 2', false, ''), t('Die schönsten Kinderlieder', false, ''), t('Wie leben die Wölfe? : erstes Sachwissen zum Hören', false),
    // Prüfrunde 08.11.2026: echte Geschichten und Gedichte, die zu weit gefasste Wörter getroffen hatten
    t('Vampire auf Klassenfahrt : mit Extra: GEOlino-Sachwissen', true), t('Die drei ??? Kids - das Dino-Geheimnis : mit Sachwissen', true),
    t('Cleopatra reißt aus : mit Rätseln und Hufeisen-Quiz', true), t('The Game - Das Spiel erwacht : mit Antolin-Quiz', true),
    t('Tödliches Sudoku', true, 'Krimis, Thriller, Spionage'), t('Todesrätsel : Ein Sudoku-Krimi', true, 'Krimis, Thriller, Spionage'),
    t('Italienisches Liederbuch : ausgewählte Gedichte', true, 'Lyrik'), t('Kinderlieder : junge Gedichte', true, 'Lyrik'),
    t('Du hast den Wal : Ein Kinderbuch mit Ausmalbildern', true), t('Das alleralbernste ABC-Buch', true, 'Erzählerische Bilderbücher'),
    // … und echte Geschichten mit ähnlichen Wörtern bleiben
    t('Das Rätsel der Spiegelwüste', true), t('Der Schlunz und das Rätsel im Weihnachtskeks', true),
    t('Spannende Abc-Geschichten für Erstleser', true), t('Die kleine Eins entdeckt das Rechnen', true),
    t('Tote Erzieherin - gute Erzieherin : Mord in der KiTa', true), t('Der Adventskalender', true), t('Eine tödliche Rezeptur', true),
  ].filter(Boolean);
  // Ohne Gattung: erzählender Untertitel schützt vor schwachen Wörtern; Rätselgeschichten fallen raus (Nutzerentscheidung 08.11.2026)
  const sub = (title, subtitle, keep, genres = []) => {
    const r = classify({ title, subtitle, publisher: 'Testverlag', isbns: ['9783000000000'], genres }, opts);
    return r.keep === keep ? '' : `„${title} : ${subtitle}“ ${keep ? 'fiel raus' : 'blieb'} (${r.reason || 'ok'})`;
  };
  wordFails.push(...[
    sub('Sudoku für Männer', 'Kurzgeschichten', true), sub('Tödliches Sudoku', 'Kriminalroman', true),
    sub('Die Goldfisch-Geschichte', 'mit Ausmalbildern und Rätselspaß', true, ['Erzählerische Bilderbücher']),
    sub('Sudoku', 'Rätselheft für Einsteiger', false),
    // Nachzählung 09.11.2026: zusammengesetzte Malbücher, Witze-, Lern-, Puzzlebücher, „erste Wörter“ raus;
    // Erstlese-Geschichten („Leselernbuch“) und Romane mit „Mal“ im Wort bleiben
    t('Mein schönstes Ostermalbuch', false), t('Megamalbuch gelb', false), t('Das große Witzebuch', false, 'Humor, Satire'),
    t('Erstes Register-Lernbuch - Bauernhof', false), t('Roald Dahl - 100 erste Wörter', false),
    t('Fabeln von La Fontaine - mein großes Puzzlebuch', false, 'Märchen und Sagen für Kinder und Jugendliche'),
    t('Das große Leserabe Leselernbuch - Tiergeschichten', true, 'Erstlesealter, Vorschulalter'),
    t('Das Denkmal', true, 'Erzählende Literatur'), t('Das Denkmalbuch', true, 'Erzählende Literatur'),
    // 09.11.2026: Spielleiter-Schirme (auch englisch) und Pappbilderbücher raus; normale Bilderbücher bleiben
    t('Dungeon Master\'s Screen - Fluch des Strahd', false, 'Fantasy'), t('Der Spielleiterschirm', false, 'Fantasy'),
    t('Mein Bauernhof', false, 'Pappbilderbücher mit und ohne Zusatzteile, Fühlbilderbücher'),
    t('Kitzeln kann man sich nicht allein', true, 'Bilderbücher'), t('Dungeon Crawler Carl', true, 'Science Fiction'),
    // Prüfrunde 2: Aufzählungen mit Beschäftigungswörtern schützen nicht
    sub('Frohe Ostern', 'Rezepte, Basteltipps und Gedichte', false),
    sub('Der Hai im Strandkorb', 'Geschichten, Bilderrätsel, Spiele, Postkarten und mehr', false),
    sub('Mein Mitmachbuch Advent und Weihnachten', 'Geschichten, Weitermalbilder, Bastelbögen, Rätsel- und Stickerseiten', false),
    sub('Thomas und seine Freunde', 'Sticker-Geschichten', false),
    sub('Meine schönsten Bilderbücher - Verkaufs-Kassette', '', false, ['Bilderbücher']),
    sub('Postkarten', 'Roman', true), sub('Gedanken lüften', 'Gedichte und Sprüche', true),
    sub('Keine Rose ohne Dornen', 'Roman ; mit Mini-Poster, Gewinnspiel & farbigen Extra-Seiten', true),
    sub('Umziehen', 'Jahresheft 2013', true, ['Erzählende Literatur: Gegenwartsliteratur ab 1945']),
    sub('Sonnewalder Heimatblätter', 'Jahresheft zur Geschichte', false),
    sub('Die drei ??? Kids - Diebstahl im Eiscafé', 'das große Rätselbuch', false, ['Kinderbücher bis 11 Jahre']),
  ].filter(Boolean));
  results.push({ name: 'Titelwörter: Lernblöcke, „Lernen ab N Jahren“, Freundebuch, DSA raus; ähnliche Romantitel bleiben',
    ok: wordFails.length === 0, detail: wordFails.join('; ') });

  } catch (err) {
    results.push({ name: 'Tests mit DNB-Daten', ok: false, detail: `abgebrochen (DNB nicht erreichbar?): ${err.message}` });
  }

  // ---------- Ohne Netz: Titel-Helfer ----------
  const unit = [
    [cleanTitle('Harry Potter und der Stein der Weisen - Ausgabe zur TV-Serie'), 'Harry Potter und der Stein der Weisen'],
    [cleanTitle('Das Wunder von Narnia – Taschenbuch mit Filmcover'), 'Das Wunder von Narnia'],
    [cleanTitle('Der König von Narnia : [der Fantasy-Bestseller von C.S. Lewis'), 'Der König von Narnia'],
    [cleanTitle('Der Herr der Ringe. Ausgabe in neuer Übersetzung und Rechtschreibung'), 'Der Herr der Ringe'],
    [cleanTitle('Die letzte Ausgabe'), 'Die letzte Ausgabe'],
    [JSON.stringify(splitVolumePrefix('Der Herr der Ringe. Bd. 1 - Die Gefährten')), JSON.stringify({ series: 'Der Herr der Ringe', volume: '1', title: 'Die Gefährten' })],
    [JSON.stringify(splitVolumePrefix('Fahrenheit 451: Roman')), 'null'],
    [String(normalizeText('Die drei ???').includes('fragezeichen')), 'true'],
    [String(isPublisherSeries('Carlsen', 'Hamburg : Carlsen')), 'true'],
    [String(isPublisherSeries('Eragon', 'München : cbj')), 'false'],
    [String(isPublisherSeries('Unionsverlag Taschenbuch', 'Zürich : Unionsverlag')), 'true'],
    [String(isPublisherSeries('Maxi Pixi', 'Hamburg : Carlsen')), 'true'],
    [String(isPublisherSeries('Die Bibliothek der flüsternden Schatten', 'Berlin : Ueberreuter')), 'false'],
    [String(isPublisherSeries('Selcouth', 'Köln : Lübbe')), 'false'],
    [String(isPublisherSeries('Bild am Sonntag - Mega Thriller!', 'Hamburg : Axel Springer')), 'true'],
    [String(isPublisherSeries('Bild-am-Sonntag-Mega-Thriller', 'München : Droemer')), 'true'],
    [String(['Welt am Sonntag', 'Schönen Sonntag', 'Sonntagsblatt', 'Blick-SonntagsBlick-Bestseller-Edition', 'Allgemeine'].every((s) => isPublisherSeries(s, 'Köln : Bastei Lübbe'))), 'true'],
    [String(['Dr. Sonntag', 'Miss Isabel und der Club der Sonntagsphilosophen', 'Allgemeine Verunsicherung'].some((s) => isPublisherSeries(s, 'Berlin : Aufbau'))), 'false'],
    [String(isPublisherSeries('Fitzek-Box', 'München : Droemer') && !isPublisherSeries('Die Boxer', 'Berlin : Aufbau') && !isPublisherSeries('Boxtrolls', 'Hamburg : Carlsen')), 'true'],
    [cleanSeriesName('Band ... der "Children of blood and bone"-Trilogie'), 'Children of blood and bone'],
    [cleanSeriesName('Selcouth-Reihe'), 'Selcouth'],
    [cleanSeriesName('Die Känguru-Werke'), 'Die Känguru'],
    [cleanSeriesName('Die Känguru-Pentalogie'), 'Die Känguru'],
    [cleanSeriesName('Die Wellenläufer-Trilogie'), 'Die Wellenläufer'],
    [cleanTitle('Die drei? ?? Kids, Mission Graffiti-Code'), 'Die drei ??? Kids, Mission Graffiti-Code'],
    [cleanTitle('Die drei! !!, Gefahr im Netz') + ' | ' + cleanSeriesName('Die drei! !!'), 'Die drei !!!, Gefahr im Netz | Die drei !!!'],
    [[genreFromSubjects(['Kriminalfall', 'Venedig']), genreFromSubjects(['Jugendbuch']), genreFromSubjects(['Gedichte']), genreFromSubjects(['Liebesbeziehung', 'Kind <Motiv>'])].join(' | '), 'Krimis, Thriller, Spionage | Jugendbücher ab 12 Jahre | Lyrik | '],
    [fillGenres([
      { title: 'A', authorSort: 'Leon, Donna', genre: 'Krimis, Thriller, Spionage', series: '', subjects: [], subjectGroups: ['B'] },
      { title: 'B', authorSort: 'Leon, Donna', genre: 'Krimis, Thriller, Spionage', series: '', subjects: [], subjectGroups: ['B'] },
      { title: 'C', authorSort: 'Leon, Donna', genre: '', series: '', subjects: [], subjectGroups: ['B'] },
      { title: 'D', authorSort: 'X, Y', genre: 'Fantasy', series: 'Drachenwelt', subjects: [], subjectGroups: ['K'] },
      { title: 'E', authorSort: 'Z, Q', genre: '', series: 'Drachenwelt', subjects: [], subjectGroups: ['K'] },
      { title: 'F', authorSort: 'Neu, Anna', genre: '', series: '', subtitle: 'Thriller', subjects: [], subjectGroups: ['B'] },
      { title: 'G', authorSort: 'Neu, Bert', genre: '', series: '', subjects: [], subjectGroups: ['K'] },
    ]).map((w) => w.genre).join(' | '), 'Krimis, Thriller, Spionage | Krimis, Thriller, Spionage | Krimis, Thriller, Spionage | Fantasy | Fantasy | Krimis, Thriller, Spionage | Kinder- und Jugendbücher'],
    [groupEditions(['Der ewige Treck, Teil 3', 'Der ewige Treck'].map((title, i) => ({ title, authors: ['Ute Mrozinski'], authorsSort: ['Mrozinski, Ute'], series: 'Der ewige Treck', volume: String(3 - i), subtitle: '', year: 2020, genres: [], themes: [], isbn: '97834400003' + i, isbns: ['97834400003' + i] }))).map((x) => x.title).sort().join(' | ').includes('Der ewige Treck, Teil 3') + '', 'true'],
    [groupEditions([{ title: 'Törtel, die Schildkröte aus dem McGrün', authors: ['Kai Meyer'], authorsSort: ['Meyer, Kai'], series: 'Törtel', volume: '1', subtitle: '', year: 2003, genres: [], themes: [], isbn: '9783440000011', isbns: ['9783440000011'] }, { title: 'Törtel, die Schildkröte aus dem McGrün', authors: ['Kai Meyer'], authorsSort: ['Meyer, Kai'], series: 'Törtel', volume: '1', subtitle: '', year: 2005, genres: [], themes: [], isbn: '9783440000012', isbns: ['9783440000012'] }]).map((x) => x.title).join(' | '), 'Törtel, die Schildkröte aus dem McGrün'],
    [String(groupEditions(['mit Farbschnitt-Garantie', 'Schmuckausgabe'].map((sub, i) => ({ title: 'Indigo und Jade - Sammelband I', authors: ['Anna Strauß'], authorsSort: ['Strauß, Anna'], series: '', volume: '', subtitle: sub, year: 2023, genres: [], themes: [], isbn: '97834400001' + i, isbns: ['97834400001' + i] }))).length + groupEditions(['die komplette Trilogie', 'die komplette Trilogie : Thriller'].map((sub, i) => ({ title: 'Chase', authors: ['Max Dellenbusch'], authorsSort: ['Dellenbusch, Max'], series: '', volume: '', subtitle: sub, year: 2022, genres: [], themes: [], isbn: '97834400002' + i, isbns: ['97834400002' + i] }))).length), '2'],
    [String(isOmnibus('Zwerge', 'Die komplette Saga 1') && isOmnibus('Eragon', 'Band 1-3') && isOmnibus('Krimis', 'drei Romane in einem Band') && !isOmnibus('Der Herr der Ringe', '') && !isOmnibus('Die Zwerge', 'Roman') && !isOmnibus('Catch 22', '')), 'true'],
    [groupEditions([{ title: 'Die drei ??? Kids, Mission Geister-Code', authors: ['Nina Schiefelbein'], authorsSort: ['Schiefelbein, Nina'], subtitle: '', year: 2024, genres: [], themes: [], series: 'Die drei ??? Kids', volume: '5', isbn: '9783440000001', isbns: ['9783440000001'] }, { title: 'Mission Kaugummi-Code', authors: ['Nina Schiefelbein'], authorsSort: ['Schiefelbein, Nina'], subtitle: '', year: 2021, genres: [], themes: [], series: 'Die drei ??? Kids', volume: '2', isbn: '9783440000002', isbns: ['9783440000002'] }]).map((x) => x.title).sort().join(' | '), 'Mission Geister-Code | Mission Kaugummi-Code'],
    // 22.11.2026 (Notizen des Nutzers): Originaltitel durchsuchbar, ohne doppelte Wörter; Reihenname in Einzahl vorne im Titel
    [searchTitleOf({ title: 'In ewiger Schuld', subtitle: '', series: '', origTitles: ['Long lost'] }), 'in ewiger schuld long lost'],
    [searchTitleOf({ title: 'Unchained', subtitle: 'Roman', series: '', origTitles: [] }), 'unchained roman'],
    [searchTitleOf({ title: 'Wait for you', subtitle: '', series: 'Wait for you', origTitles: ['Wait for you'] }), 'wait for you wait for you'],
    [JSON.stringify(groupEditions(['Long lost', 'Long lost'].map((wt, i) => ({ title: 'In ewiger Schuld', workTitle: wt, authors: ['Harlan Coben'], authorsSort: ['Coben, Harlan'], series: '', volume: '', subtitle: '', year: 2010 + i, genres: [], themes: [], isbn: '97834400004' + i, isbns: ['97834400004' + i] })))[0].origTitles), '["Long lost"]'],
    [groupEditions([
      { title: 'Dark Element - steinerne Schwingen', authors: ['Jennifer L. Armentrout'], authorsSort: ['Armentrout, Jennifer L.'], series: '', volume: '', subtitle: '', year: 2014, genres: [], themes: [], isbn: '9783440000051', isbns: ['9783440000051'] },
      { title: 'Eiskalte Sehnsucht', authors: ['Jennifer L. Armentrout'], authorsSort: ['Armentrout, Jennifer L.'], series: 'Dark elements', volume: '2', subtitle: '', year: 2015, genres: [], themes: [], isbn: '9783440000052', isbns: ['9783440000052'] },
    ]).map((w) => `${w.title} [${w.series}]`).sort().join(' | '), 'Eiskalte Sehnsucht [Dark elements] | Steinerne Schwingen [Dark elements]'],
    // 02.12.2026: widersprüchliche Bandnummern der DNB (Dark Elements) verschmelzen keine verschiedenen Bücher mehr,
    // gleicher Band mit gleichem Originaltitel (zwei Übersetzungen) bleibt ein Werk
    [(() => {
      const ed = (title, volume, workTitle, n) => ({ title, workTitle, authors: ['Jennifer L. Armentrout'], authorsSort: ['Armentrout, Jennifer L.'], series: 'Dark elements', volume, subtitle: '', year: 2016, genres: [], themes: [], isbn: '97834400006' + n, isbns: ['97834400006' + n] });
      return groupEditions([ed('Steinerne Schwingen', '1', 'White hot kiss', 1), ed('Steinerne Schwingen', '2', 'White hot kiss', 2), ed('Eiskalte Sehnsucht', '2', 'Stone cold touch', 3), ed('Eiskalte Sehnsucht', '3', 'Stone cold touch', 4), ed('Sehnsuchtsvolle Berührung', '3', 'Every last breath', 5)]).map((w) => w.title).sort().join(' | ');
    })(), 'Eiskalte Sehnsucht | Sehnsuchtsvolle Berührung | Steinerne Schwingen'],
    // 02.12.2026 nach dem Import: DNB nummeriert Band 1 und 2 beide als Band 2 → das ältere wird Band 1;
    // gleiches Jahr → nichts raten
    [(() => {
      const ed = (title, volume, year, n) => ({ title, workTitle: title + ' original', authors: ['Jennifer L. Armentrout'], authorsSort: ['Armentrout, Jennifer L.'], series: 'Dark elements', volume, subtitle: '', year, genres: [], themes: [], isbn: '97834400011' + n, isbns: ['97834400011' + n] });
      const a = groupEditions([ed('Steinerne Schwingen', '2', 2014, 1), ed('Eiskalte Sehnsucht', '2', 2015, 2), ed('Sehnsuchtsvolle Berührung', '3', 2016, 3), { ...ed('Steinere Schwingen', '1', 2025, 9), isbn: '', isbns: [] }]);
      const b = groupEditions([ed('Steinerne Schwingen', '2', 2015, 4), ed('Eiskalte Sehnsucht', '2', 2015, 5)]);
      return [...a, ...b].map((w) => `${w.title} ${w.volume}`).sort().join(' | ');
    })(), 'Eiskalte Sehnsucht 2 | Eiskalte Sehnsucht 2 | Sehnsuchtsvolle Berührung 3 | Steinere Schwingen 1 | Steinerne Schwingen 1 | Steinerne Schwingen 2'],
    [String(groupEditions(['Die Wiederkehr des Königs', 'Die Rückkehr des Königs'].map((title, i) => ({ title, workTitle: 'The return of the king', authors: ['J. R. R. Tolkien'], authorsSort: ['Tolkien, J. R. R.'], series: 'Der Herr der Ringe', volume: '3', subtitle: '', year: 2000 + i, genres: [], themes: [], isbn: '97834400007' + i, isbns: ['97834400007' + i] }))).length), '1'],
    // Prüfrunde 02.12.2026: fehlender Originaltitel ist Platzhalter (Die 39 Zeichen 1; englisch betitelte Ausgabe ohne 240)
    [String(groupEditions([['Die Katakomben von Paris', ''], ['Das Labyrinth der Knochen', 'The maze of bones']].map(([title, workTitle], i) => ({ title, workTitle, authors: ['Rick Riordan'], authorsSort: ['Riordan, Rick'], series: 'Die 39 Zeichen', volume: '1', subtitle: '', year: 2010 + i * 14, genres: [], themes: [], isbn: '97834400008' + i, isbns: ['97834400008' + i] }))).length), '1'],
    [String(groupEditions([['Das Reich der sieben Höfe - Dornen und Rosen', 'A court of thorns and roses'], ['A Court of Thorns and Roses', ''], ['Flammen und Finsternis', 'A court of mist and fury']].map(([title, workTitle], i) => ({ title, workTitle, authors: ['Sarah J. Maas'], authorsSort: ['Maas, Sarah J.'], series: 'Das Reich der sieben Höfe', volume: i < 2 ? '1' : '2', subtitle: '', year: 2017 + i, genres: [], themes: [], isbn: '97834400009' + i, isbns: ['97834400009' + i] }))).length), '2'],
    [String(groupEditions([['Gefährliche Liebe', 'Catching fire'], ['Die Tribute von Panem 2. Gefährliche Liebe', 'The Hunger Games. Catching Fire']].map(([title, workTitle], i) => ({ title, workTitle, authors: ['Suzanne Collins'], authorsSort: ['Collins, Suzanne'], series: 'Die Tribute von Panem', volume: '2', subtitle: '', year: 2009 + i, genres: [], themes: [], isbn: '97834400010' + i, isbns: ['97834400010' + i] }))).length), '1'],
    [String(hasLanguage({ languages: ['ger'] }) && hasLanguage({ languages: ['eng', 'ger'] }) && !hasLanguage({ languages: ['eng'] }) && !hasLanguage({})), 'true'],
    [cleanSeriesName('Gesammelte Werke'), 'Gesammelte Werke'],
    [cleanSeriesName('Die Tribute von Panem-Trilogie'), 'Die Tribute von Panem'],
    [cleanSeriesName('Die Wellenläufer-Reihe'), 'Die Wellenläufer'],
    [cleanSeriesName('Die Underworld-Saga'), 'Die Underworld-Saga'],
    [JSON.stringify(splitTitleSubtitle('Katzenjagd : Roman')), JSON.stringify({ title: 'Katzenjagd', subtitle: 'Roman' })],
    [JSON.stringify(splitTitleSubtitle('Star Wars : Das Erwachen der Macht')), 'null'],
    [cleanTitle('Kommissar Kugelblitz, Sammelbd. 8. / Ill. von Hannes Gerber'), 'Kommissar Kugelblitz, Sammelbd. 8.'],
    [displayName('Rowling, J. K'), 'J. K. Rowling'],
    [displayName('Tolkien, J. R. R'), 'J. R. R. Tolkien'],
    [displayName('Zeh, Juli'), 'Juli Zeh'],
    [String(plausibleYear('3013')), 'null'],
    [String(plausibleYear('2025')), '2025'],
    [String(isbn13to10('9783596712489')), '3596712483'],
    [String(isbn13to10('9780306406157')), '0306406152'],
    [String(isbn13to10('9798886450000')), 'null'],
    [String(CONFIG.covers.sources[0]('9783596712489')), 'https://images-na.ssl-images-amazon.com/images/P/3596712483.01._SCLZZZZZZZ_SY360_.jpg'],
  ];
  const wrong = unit.filter(([got, want]) => got !== want);
  results.push({ name: `Titel-Helfer (${unit.length} Einzelprüfungen)`, ok: wrong.length === 0, detail: wrong.map(([g, w]) => `„${g}“ statt „${w}“`).join('; ') });
  return results;
}
