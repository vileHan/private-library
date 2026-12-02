// Fasst Ausgaben (Hardcover, Taschenbuch, E-Book, Lizenzausgaben …) zu Werken zusammen.

import { genreGroup } from './genres.js';
const ARTICLES = /^(der|die|das|des|dem|den|ein|eine|einer|eines|the|a|an|le|la|les)\s+/;

/**
 * Sammelausgabe mehrerer Bücher („Die Zwerge : Die komplette Saga 1“, 1840 Seiten; „Band 1–3“, „Doppelband“,
 * „drei Romane in einem Band“). Sie wird ein eigenes Werk statt als Ausgabe von Band 1 zu zählen (13.11.2026).
 * Einbändige Ausgaben EINES Werks („Der Herr der Ringe“ in einem Band) treffen die Muster nicht.
 */
const OMNIBUS = /\bkomplette (saga|reihe|trilogie|serie)\b|\bsammel(band|bd|ausgabe)\b|\bdoppelband\b|\b(b(a|ä)nde?|teile?|bücher|romane|folgen)\s*\d+\s*(-|–|bis|und|&)\s*\d+(?!\d)|\b(zwei|drei|vier|fünf|sechs|sieben|\d+)\s+(romane|bände|bücher|fälle|abenteuer)\s+in\s+einem\s+band\b|\btrilogie in einem band\b/i;
export function isOmnibus(title = '', subtitle = '') {
  return OMNIBUS.test(`${title} ${subtitle}`);
}

/** Vereinheitlicht Text für Vergleiche: Kleinschreibung, Umlaute ausgeschrieben, nur Buchstaben/Ziffern. */
export function normalizeText(s = '') {
  return s
    .normalize('NFC') // DNB liefert Umlaute teils zerlegt (u + ¨) – erst zusammensetzen
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\?\?\?/g, ' fragezeichen ') // „Die drei ???“ sonst nicht suchbar (Satzzeichen fallen weg)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Untertitel nur durchsuchen, wenn er kurz ist. Lange Untertitel sind oft Werbetexte
 * („»So sollte Fantasy sein!« George R.R. Martin“) und würden falsche Treffer liefern.
 */
export function searchableSubtitle(s = '') {
  return s && s.length <= 60 ? s : '';
}

/**
 * Suchtext eines Werks für die Datenbank (search_title): Titel, kurzer Untertitel, Reihe – dahinter die Wörter des
 * Originaltitels, die noch nicht vorkommen („Unchained“ nicht doppelt). So findet „long lost“ die deutsche Ausgabe
 * (22.11.2026). Hinten angehängt, damit „Titel beginnt mit der Eingabe“ weiter nur den deutschen Titel meint.
 */
export function searchTitleOf(w) {
  const base = normalizeText([w.title, searchableSubtitle(w.subtitle), w.series].filter(Boolean).join(' '));
  const have = new Set(base.split(' '));
  const extra = [];
  for (const t of w.origTitles || []) {
    for (const word of normalizeText(t).split(' ')) if (word && !have.has(word)) { have.add(word); extra.push(word); }
  }
  return extra.length ? `${base} ${extra.join(' ')}` : base;
}

function titleKey(title) {
  return normalizeText(title).replace(ARTICLES, '');
}

function authorKey(edition) {
  const first = edition.authorsSort[0] || edition.authors[0] || '';
  return normalizeText(first);
}

/**
 * Schlüssel eines Werks: erster Autor + normalisierter deutscher Titel. Comics bleiben getrennt.
 * Bewusst NICHT verwendet: Originaltitel (240) und DNB-Verknüpfungen (776) – die verbinden bei Reihen
 * wie Eragon auch verschiedene Bände und Box-Sets miteinander.
 */
export function workKeyOf(edition) {
  // Sammelausgaben mehrerer Bücher bleiben ein eigenes Werk (nicht „Ausgabe von Band 1“, 13.11.2026)
  // Steht das Merkmal schon im Titel („Sammelband I“), reicht „|sammel“; steht es im Untertitel („Die komplette Saga 1“),
  // zählt nur dessen Kern – ohne Werbe-/Gattungszusätze („ | mit Farbschnitt“, „ : Thriller“), sonst zerfällt
  // dieselbe Sammelausgabe in zwei Werke (Prüfrunde 13.11.2026)
  let omnibus = '';
  if (isOmnibus(edition.title, '')) omnibus = '|sammel';
  else if (isOmnibus('', edition.subtitle)) omnibus = `|sammel ${titleKey((edition.subtitle || '').split(/\s+[|:;]\s+/)[0])}`;
  return `${authorKey(edition)}|${titleKey(edition.title)}${edition.isComic ? '|comic' : ''}${omnibus}`;
}

/** „das Vermächtnis der Drachenreiter ; Roman zum Film“ → „Das Vermächtnis der Drachenreiter“ */
function mainSubtitle(s = '') {
  // „Entertainment ist Pflicht - Überleben nicht : Roman“ → ohne „: Roman“ (Untertitel wird zum Titel, Dungeon Crawler Carl 1)
  const t = s.split(/\s+;\s+/)[0].replace(/\s+:\s+(ein(e)?\s+)?(roman|thriller|krimi(nalroman)?|fantasy(-?roman)?)$/i, '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

/**
 * Titel = Reihenname: Manche Ausgaben heißen nur wie ihre Reihe („Eragon“ von Paolini), der eigentliche Titel
 * steht dann im Untertitel („Eragon : das Vermächtnis der Drachenreiter“) oder in der Reihenangabe
 * („Eragon“, Reihe „Die Gabel, die Hexe und der Wurm“). Ohne Korrektur landen verschiedene Bücher in einem Werk.
 * Begleitbücher OHNE Autor, die nur wie eine Reihe heißen (Fan-Anthologie „Eragon“), werden entfernt.
 */
export function fixSeriesTitles(editions) {
  const seriesByAuthor = new Map();
  const rawSeriesByAuthor = new Map(); // Originalschreibweise, um den Reihennamen vorne im Titel abzuschneiden
  const allSeries = new Set();
  for (const e of editions) {
    if (!e.series) continue;
    const s = titleKey(e.series);
    allSeries.add(s);
    const a = authorKey(e);
    if (!seriesByAuthor.has(a)) { seriesByAuthor.set(a, new Set()); rawSeriesByAuthor.set(a, new Set()); }
    seriesByAuthor.get(a).add(s);
    rawSeriesByAuthor.get(a).add(e.series);
  }
  const out = [];
  for (let e of editions) {
    const a = authorKey(e);
    // Begleitmaterial ohne Autor, das nur wie eine Reihe heißt – im Titel („Eragon“) oder Untertitel
    // („Ruinen von Eriador : Der Herr der Ringe“, ein Rollenspiel-Band)
    if (!a && (allSeries.has(titleKey(e.title)) || allSeries.has(titleKey(mainSubtitle(e.subtitle))))) continue;
    // Reihenname vorne im Titel: „Percy Jackson - Diebe im Olymp“, „Percy Jackson in: Diebe im Olymp“,
    // „Game of Thrones - das Erbe von Winterfell“ → eigentlicher Titel dahinter
    if (a) {
      for (const s of rawSeriesByAuthor.get(a) || []) {
        // Einzahl/Mehrzahl am Ende darf abweichen: Band 1 heißt bei der DNB „Dark Element - steinerne Schwingen“,
        // die Reihe „Dark Elements“ (Notizen des Nutzers, 22.11.2026)
        const esc = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+').replace(/s$/i, '') + 's?';
        // Trenner nur mit Leerraum („ - “, „ – “, „:“) – ein Bindestrich im zusammengesetzten Wort trennt nichts:
        // „Die Känguru-Chroniken“ (Reihe „Die Känguru“) blieb sonst als „Chroniken“ übrig (Analyse 09.11.2026)
        // Auch „, “ vor einem Großbuchstaben: „Die drei ??? Kids, Mission Geister-Code“ (13.11.2026)
        // (Großbuchstabe im Code geprüft – mit dem Flag „i“ passt \p{Lu} auch auf Kleinbuchstaben: „Törtel, die Schildkröte …“)
        const m = e.title.match(new RegExp(`^${esc}\\s*(?:\\d{1,3}\\s*)?(?:in)?(\\s*:|\\s+[-–]|\\s*–|,\\s+)\\s*(.{3,})$`, 'iu'));
        if (m && m[1].trim() === ',' && m[2][0] === m[2][0].toLowerCase()) continue;
        if (m) m.splice(1, 1); // [ganz, Titel] wie bisher
        // Bliebe nur eine Bandangabe übrig („Der ewige Treck, Teil 3“ → „Teil 3“), nicht abschneiden (Prüfrunde 13.11.2026)
        if (m && /^(teil|band|bd\.?|buch|folge|staffel|vol\.?)\s*[\dIVXLC]+\.?$/i.test(m[1].trim())) continue;
        if (m) {
          const title = m[1].charAt(0).toUpperCase() + m[1].slice(1);
          e = { ...e, title, sortTitle: title.replace(/^\s*(der|die|das|ein|eine)\s+/i, ''), series: e.series || s };
          break;
        }
      }
    }
    const t = titleKey(e.title);
    if (a && seriesByAuthor.get(a)?.has(t)) {
      if (e.series && titleKey(e.series) !== t) {
        out.push({ ...e, title: e.series, sortTitle: e.series.replace(/^\s*(der|die|das|ein|eine)\s+/i, ''), series: e.title, volume: '' });
        continue;
      }
      const sub = mainSubtitle(e.subtitle);
      if (sub && !/^(roman|ein roman|thriller|fantasy)/i.test(sub)) {
        out.push({ ...e, title: sub, sortTitle: sub.replace(/^\s*(der|die|das|ein|eine)\s+/i, ''), subtitle: '', series: e.title });
        continue;
      }
    }
    out.push(e);
  }
  return out;
}

// Ab so vielen verschiedenen Autoren ist eine „Reihe“ eine Verlags- oder Sammelreihe (Maxi Pixi 138, Unionsverlag
// Taschenbuch 168, Lesemaus 25). Echte Mehr-Autoren-Reihen liegen darunter: Das schwarze Auge 23, Warhammer 40,000 21,
// Die drei ??? Kids 4 (gezählt 11/2026 im Katalog).
const SERIES_MAX_AUTHORS = 25;

/**
 * Reihen über alle Ausgaben prüfen:
 * 1. Reihen mit ≥ 25 Autoren sind Verlagsreihen → entfernen.
 * 2. Reihen ohne Bandnummer (looseSeries, z. B. „Selcouth“ bei Rewitched/Uncharmed) gelten, wenn derselbe Autor
 *    mindestens 2 verschiedene Bücher darin hat. Reihenfolge dann nach Erscheinungsjahr.
 */
export function checkSeries(editions) {
  const authorsPerSeries = new Map();
  const titlesPerAuthorSeries = new Map();
  for (const e of editions) {
    const a = authorKey(e);
    for (const s of [e.series, e.looseSeries]) {
      if (!s) continue;
      const k = titleKey(s);
      if (!authorsPerSeries.has(k)) authorsPerSeries.set(k, new Set());
      authorsPerSeries.get(k).add(a);
      if (a) {
        const ak = `${a}|${k}`;
        if (!titlesPerAuthorSeries.has(ak)) titlesPerAuthorSeries.set(ak, new Set());
        titlesPerAuthorSeries.get(ak).add(titleKey(e.title));
      }
    }
  }
  const tooMany = (s) => (authorsPerSeries.get(titleKey(s))?.size || 0) >= SERIES_MAX_AUTHORS;
  return editions.map((e) => {
    if (e.series && tooMany(e.series)) return { ...e, series: '', volume: '' };
    if (!e.series && e.looseSeries && !tooMany(e.looseSeries)) {
      const a = authorKey(e);
      if (a && (titlesPerAuthorSeries.get(`${a}|${titleKey(e.looseSeries)}`)?.size || 0) >= 2) {
        return { ...e, series: e.looseSeries, volume: '' };
      }
    }
    return e;
  });
}

/** Gruppiert Ausgaben zu Werken: gleicher Werkschlüssel oder gleiche ISBN. */
export function groupEditions(editions) {
  editions = fixSeriesTitles(checkSeries(editions));
  const parent = editions.map((_, i) => i);
  // Iterativ statt rekursiv – beim Import laufen hier Hunderttausende Ausgaben durch.
  const find = (i) => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    while (parent[i] !== r) { const n = parent[i]; parent[i] = r; i = n; }
    return r;
  };
  const union = (a, b) => { parent[find(a)] = find(b); };

  // Box-Sets: Die DNB legt pro enthaltenem Band einen Datensatz mit derselben Box-ISBN an.
  // Eine ISBN, die bei verschiedenen Titeln vorkommt, verbindet daher nichts und gehört zu keinem Werk.
  const keysPerIsbn = new Map();
  editions.forEach((e) => {
    for (const isbn of e.isbns) {
      if (!keysPerIsbn.has(isbn)) keysPerIsbn.set(isbn, new Set());
      keysPerIsbn.get(isbn).add(workKeyOf(e));
    }
  });
  const ambiguous = new Set([...keysPerIsbn].filter(([, keys]) => keys.size > 1).map(([isbn]) => isbn));
  editions = editions.map((e) => (e.isbns.some((i) => ambiguous.has(i))
    ? { ...e, isbns: e.isbns.filter((i) => !ambiguous.has(i)), isBoxPart: true }
    : e));
  // Reihenangaben aus Box-Datensätzen nur übernehmen, wenn dieselbe Reihe auch bei einer normalen Ausgabe vorkommt:
  // „Die Känguru-Werke“ ja, die Sammelbox „Mein Kinderbuchhaus“, Band 5 (Pippi Langstrumpf) nein (Prüfrunde 09.11.2026).
  const normalSeries = new Set(editions.filter((e) => !e.isBoxPart && e.series).map((e) => titleKey(e.series)));
  editions = editions.map((e) => (e.isBoxPart && e.series && !normalSeries.has(titleKey(e.series))
    ? { ...e, series: '', volume: '' } : e));

  const byKey = new Map();
  const byIsbn = new Map();
  // Gleicher Autor + gleiche Reihe + gleiche Bandnummer = dasselbe Buch, auch bei anderem Titel –
  // z. B. zwei Übersetzungen („Die Wiederkehr des Königs“ / „Die Rückkehr des Königs“, Herr der Ringe 3).
  // Nur mit Autor: ohne Autor sind Bandnummern in der DNB zu oft doppelt vergeben (Star Wars Jedi-Padawan 7).
  // Zwei Sicherungen (02.12.2026, Dark Elements: die DNB nummeriert dort widersprüchlich – „Eiskalte Sehnsucht“ mal
  // Band 2, mal 3, „Steinerne Schwingen“ mal 1, mal 2 – und drei Bücher verschmolzen zu einem Werk):
  //  1. Ein Titel, der in derselben Reihe mit verschiedenen Bandnummern vorkommt, wird nicht über die Nummer verbunden.
  //  2. Der Originaltitel (MARC 240) gehört mit in den Schlüssel: Übersetzungen desselben Bandes haben denselben.
  const titleVolumes = new Map();
  for (const e of editions) {
    const a = authorKey(e);
    if (!a || !e.series || !e.volume) continue;
    const tk = `${a}|${titleKey(e.series)}|${titleKey(e.title)}`;
    if (!titleVolumes.has(tk)) titleVolumes.set(tk, new Set());
    titleVolumes.get(tk).add(Number(e.volume));
  }
  // Je Autor|Reihe|Band: Ausgaben mit passendem Originaltitel bilden ein Bündel. Fehlender Originaltitel (ältere
  // Datensätze, oder der Import hat ihn als gleich dem Titel weggelassen) ist ein Platzhalter; „Catching fire“ und
  // „The Hunger Games. Catching Fire“ passen zusammen (eins endet mit dem anderen). Prüfrunde 02.12.2026: ohne
  // Platzhalter trennte die Regel z. B. „Die Katakomben von Paris“ / „Das Labyrinth der Knochen“ (Die 39 Zeichen 1).
  const sameOrig = (x, y) => x === y || x.endsWith(` ${y}`) || y.endsWith(` ${x}`);
  const byVolume = new Map(); // v → { clusters: [{ wt, i }], blanks: [i] }
  editions.forEach((e, i) => {
    const k = workKeyOf(e);
    if (byKey.has(k)) union(i, byKey.get(k)); else byKey.set(k, i);
    const a = authorKey(e);
    const steady = a && e.series && (titleVolumes.get(`${a}|${titleKey(e.series)}|${titleKey(e.title)}`)?.size || 0) === 1;
    if (a && e.series && e.volume && !e.isComic && steady) {
      const v = `${a}|${titleKey(e.series)}|${Number(e.volume)}`;
      if (!byVolume.has(v)) byVolume.set(v, { clusters: [], blanks: [] });
      const g = byVolume.get(v);
      const wt = normalizeText(e.workTitle || '');
      if (!wt) g.blanks.push(i);
      else {
        const c = g.clusters.find((x) => sameOrig(x.wt, wt));
        if (c) union(i, c.i); else g.clusters.push({ wt, i });
      }
    }
    for (const isbn of e.isbns) {
      if (byIsbn.has(isbn)) union(i, byIsbn.get(isbn)); else byIsbn.set(isbn, i);
    }
  });
  // Platzhalter nur verbinden, wenn der Band eindeutig ist (höchstens ein Originaltitel) – sonst bliebe offen, zu
  // welchem der verschiedenen Bücher eine Ausgabe ohne Originaltitel gehört
  for (const g of byVolume.values()) {
    if (g.clusters.length > 1) continue;
    const anchor = g.clusters[0]?.i ?? g.blanks[0];
    for (const i of g.blanks) union(i, anchor);
  }

  // Box-Bände ohne Autor (DNB-Datensatz der Box nennt nur im Titelfeld den Autor) mit dem Werk desselben Titels
  // verbinden, wenn genau EIN Autor ein Buch dieses Titels hat: bringt Reihe und Band mit („Die Känguru-Apokryphen“,
  // Band 4 steht nur im Box-Datensatz der Tetralogie – Analyse 09.11.2026). Nur Box-Bände, damit gleichnamige
  // Bücher anderer Autoren nicht verschmelzen.
  const authoredByTitle = new Map();
  editions.forEach((e, i) => {
    if (!authorKey(e)) return;
    const t = titleKey(e.title);
    if (!authoredByTitle.has(t)) authoredByTitle.set(t, new Map());
    authoredByTitle.get(t).set(authorKey(e), i);
  });
  editions.forEach((e, i) => {
    if (authorKey(e) || !e.isBoxPart) return;
    const owners = authoredByTitle.get(titleKey(e.title));
    if (owners?.size === 1) union(i, [...owners.values()][0]);
  });

  const groups = new Map();
  editions.forEach((e, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(e);
  });
  return fillGenres(numberSeries([...groups.values()].map(buildWork)));
}

// Bis zu so vielen Bänden wird eine Reihe ohne Nummern selbst durchgezählt. Größere (z. B. Barbapapa-Bilderbücher,
// viele Titel im selben Jahr) behalten den Reihennamen – dort wäre eine erfundene Reihenfolge eher irreführend.
const NUMBER_MAX = 10;

/**
 * Reihen, in denen KEIN Band eine Nummer hat (z. B. „Selcouth“: Rewitched 2025, Uncharmed 2026), nach Erscheinungsjahr
 * durchzählen – überall soll „Band 1“, „Band 2“ stehen. Hat auch nur ein Band eine Nummer, bleibt alles, wie die DNB es angibt.
 */
export function numberSeries(works) {
  // Titel je Autor: Heißt ein anderes Buch des Autors genau wie die Reihe („Little Brother“), ist DAS der eigentliche
  // Band 1 (ohne Reihenangabe) – dann bekommt das unnummerierte Buch (Homeland) keinen Band 1 (Prüfrunde 10.11.2026).
  const titlesByAuthor = new Map();
  for (const w of works) {
    const a = normalizeText(w.authorSort || '');
    if (!titlesByAuthor.has(a)) titlesByAuthor.set(a, new Set());
    titlesByAuthor.get(a).add(titleKey(w.title));
  }
  const bySeries = new Map();
  for (const w of works) {
    if (!w.series) continue;
    const k = `${normalizeText(w.authorSort || '')}|${titleKey(w.series)}`;
    if (!bySeries.has(k)) bySeries.set(k, []);
    bySeries.get(k).push(w);
  }
  for (const list of bySeries.values()) {
    if (list.some((w) => w.volume)) {
      // Fehlender Band 1: Der erste Band heißt oft nur wie die Reihe („Dungeon Crawler Carl : Entertainment ist
      // Pflicht …“), die DNB vergibt ihm keine Nummer, die Folgebände schon (ab 2). Gibt es genau EIN Buch ohne
      // Nummer, ist Band 1 frei und das Buch nicht jünger als Band 2, ist es Band 1 (Analyse 10.11.2026).
      const unnumbered = list.filter((w) => !w.volume);
      const vols = list.filter((w) => w.volume).map((w) => Number(w.volume));
      const second = list.find((w) => Number(w.volume) === 2);
      const seriesTitleTaken = titlesByAuthor.get(normalizeText(list[0].authorSort || ''))?.has(titleKey(list[0].series))
        && titleKey(unnumbered[0]?.title || '') !== titleKey(list[0].series);
      if (unnumbered.length === 1 && !vols.includes(1) && second && !seriesTitleTaken
        && (!unnumbered[0].year || !second.year || unnumbered[0].year <= second.year)) unnumbered[0].volume = '1';
      // Doppelte Band 2 bei freiem Band 1 (Dark Elements: DNB nummeriert „Steinerne Schwingen“ und „Eiskalte
      // Sehnsucht“ beide als Band 2, 02.12.2026): Genau zwei Bücher mit Band 2, verschiedene Jahre → das ältere ist Band 1.
      // Werke ohne ISBN zählen nicht (werden nicht importiert) – im Import belegte ein Tippfehler-Datensatz ohne ISBN
      // („Steinere Schwingen“, Band 1) den Band 1, und die Regel griff nicht (Import 02.12.2026).
      const real = list.filter((w) => !w.isbns || w.isbns.length);
      const twos = real.filter((w) => Number(w.volume) === 2);
      if (!real.some((w) => Number(w.volume) === 1) && twos.length === 2
        && twos[0].year && twos[1].year && twos[0].year !== twos[1].year) {
        (twos[0].year < twos[1].year ? twos[0] : twos[1]).volume = '1';
      }
      continue;
    }
    if (list.length > NUMBER_MAX) continue;
    list.sort((a, b) => (a.year || 9999) - (b.year || 9999) || compareTitle(a, b));
    list.forEach((w, i) => { w.volume = String(i + 1); });
  }
  return works;
}

function mostCommon(values) {
  const counts = new Map();
  for (const v of values) if (v) counts.set(v, (counts.get(v) || 0) + 1);
  let best = '', n = 0;
  for (const [v, c] of counts) if (c > n || (c === n && v.length < best.length)) { best = v; n = c; }
  return best;
}

/**
 * Ersatz-Genre für Werke ohne DNB-Gattungsbegriff (13.11.2026; vor allem 2000–2011, ~89.000 Werke ohne Genre).
 * Die erste Stufe, die etwas findet, gewinnt:
 *  1. Reihe: häufigstes Genre der anderen Bände derselben Reihe.
 *  2. Autor: mindestens 2 Werke mit Genre und mindestens 2/3 davon in derselben Stöber-Gruppe → deren häufigstes Genre.
 *  3. GND-Schlagworte des Datensatzes (Formschlagworte wie „Kriminalroman“, „Jugendbuch“, wenige eindeutige Themen).
 *  4. DNB-Sachgruppe: K → Kinder-/Jugendbuch, B → Romane & Erzählungen.
 * Gezählt werden für 1 und 2 nur echte Gattungsbegriffe (keine Kettenschlüsse). Die Genre-Texte sind so gewählt,
 * dass genreGroup() (js/genres.js) und genre_group() (SQL) sie der richtigen Stöber-Gruppe zuordnen.
 */
const SUBJECT_GENRES = [
  [/^comic|manga|graphic novel/i, 'Comics, Cartoons'],
  [/kriminal(roman|erzählung|geschichte|literatur|fall)|detektiv(roman|geschichte)|thriller|spionageroman|^detektiv$|^kommissar|^ermittlung|^spion$|geheimagent|doppelagent|^krimi$/i, 'Krimis, Thriller, Spionage'],
  [/science.?fiction|^utopie|dystopie|zukunftsroman/i, 'Science Fiction'],
  [/märchen|^sagen?\b|mythos|legende/i, 'Märchen, Sagen, Legenden'],
  [/fantasy|fantastische literatur|^zauberer$|^hexe$|^drache$|^magie$/i, 'Fantasy'],
  [/horror|schauer(roman|literatur|geschichte)|gespenstergeschichte|gruselgeschichte/i, 'Horror'],
  [/liebes(roman|geschichte)|romance|erotische literatur/i, 'Liebesromane'],
  [/historischer roman|historische erzählung/i, 'Historische Romane'],
  [/humoristische|satire|parodie|^humor$/i, 'Humor, Satire'],
  [/abenteuer(roman|geschichte|erzählung)|western|seeroman/i, 'Abenteuer'],
  [/^lyrik$|gedicht|^drama$|theaterstück|ballade/i, 'Lyrik'],
  [/biografischer roman|romanbiografie/i, 'Biografische Romane'],
  [/^bilderbuch|kinderbuch|kinderliteratur|erstleser|vorlesebuch/i, 'Kinderbücher bis 11 Jahre'],
  [/jugendbuch|jugendliteratur|young adult/i, 'Jugendbücher ab 12 Jahre'],
  [/^roman$|erzählung|novelle|kurzgeschichte|anthologie|erzählende literatur/i, 'Romane, Erzählungen'],
];
// Untertitel nennt die Gattung oft direkt: „Kriminalroman“, „Thriller“, „ein Fantasy-Roman“, „Gedichte“ → Einzelteile
// („ein“/„eine“ vorne weg), damit auch die ^-verankerten Muster greifen
const subtitleTerms = (s = '') => s.split(/\s*[:;|,]\s*/).map((t) => t.replace(/^(ein|eine)\s+/i, '').trim()).filter(Boolean);
export function genreFromSubjects(subjects = []) {
  for (const [re, genre] of SUBJECT_GENRES) if (subjects.some((s) => re.test(s))) return genre;
  return '';
}
export function fillGenres(works) {
  const bySeries = new Map();
  const byAuthor = new Map();
  for (const w of works) {
    if (!w.genre || !genreGroup(w.genre)) continue;
    if (w.series) {
      const k = normalizeText(w.series);
      if (!bySeries.has(k)) bySeries.set(k, []);
      bySeries.get(k).push(w.genre);
    }
    const a = normalizeText(w.authorSort || '');
    if (a) {
      if (!byAuthor.has(a)) byAuthor.set(a, []);
      byAuthor.get(a).push(w.genre);
    }
  }
  const authorGenre = new Map();
  for (const [a, genres] of byAuthor) {
    if (genres.length < 2) continue;
    const groups = new Map();
    for (const g of genres) { const grp = genreGroup(g); groups.set(grp, (groups.get(grp) || 0) + 1); }
    const [top, n] = [...groups.entries()].sort((x, y) => y[1] - x[1])[0];
    if (n * 3 >= genres.length * 2) authorGenre.set(a, mostCommon(genres.filter((g) => genreGroup(g) === top)));
  }
  for (const w of works) {
    if (w.genre && genreGroup(w.genre)) continue;
    const fromSeries = w.series && bySeries.get(normalizeText(w.series));
    const g = (fromSeries && mostCommon(fromSeries))
      || authorGenre.get(normalizeText(w.authorSort || ''))
      || genreFromSubjects([...(w.subjects || []), ...subtitleTerms(w.subtitle)])
      || (w.subjectGroups?.includes('K') ? 'Kinder- und Jugendbücher' : w.subjectGroups?.includes('B') ? 'Romane, Erzählungen' : '');
    if (g) w.genre = g;
  }
  return works;
}

function buildWork(editions) {
  // Neueste gedruckte Ausgaben zuerst – deren Cover sind am ehesten vorhanden.
  const sorted = [...editions].sort((a, b) => (b.year || 0) - (a.year || 0) || Number(a.isEbook) - Number(b.isEbook));
  const title = mostCommon(editions.map((e) => e.title));
  // Hauptausgabe möglichst mit Autor (ein verbundener Box-Band ohne Autor soll ihn nicht verdrängen)
  const main = editions.find((e) => e.title === title && e.authors.length) || editions.find((e) => e.title === title) || sorted[0];
  const isbns = [...new Set(editions.flatMap((e) => e.isbns))];
  const years = editions.map((e) => e.year).filter(Boolean);
  // Gleiche ISBN mehrfach (z. B. Nachdruck) nur einmal auflisten.
  const seenIsbn = new Set();
  const uniqueEditions = sorted.filter((e) => {
    const i = e.isbns[0];
    if (!i || seenIsbn.has(i)) return false;
    seenIsbn.add(i);
    return true;
  });
  return {
    key: workKeyOf(main),
    title,
    sortTitle: main.sortTitle || title,
    subtitle: mostCommon(editions.map((e) => e.subtitle)),
    authors: main.authors,
    authorSort: main.authorsSort[0] || main.authors[0] || '',
    year: years.length ? Math.min(...years) : null,
    genre: mostCommon(editions.flatMap((e) => e.genres)) || mostCommon(editions.flatMap((e) => e.themes.slice(0, 1))),
    // nur für fillGenres (Ersatz-Genre), wird nicht gespeichert
    subjects: [...new Set(editions.flatMap((e) => e.subjects || []))].slice(0, 12),
    subjectGroups: [...new Set(editions.flatMap((e) => e.subjectGroups || []))],
    // Originaltitel (MARC 240, z. B. „Long lost“), nur zum Suchen – NICHT zum Gruppieren (verbände bei Reihen
    // verschiedene Bände). Höchstens 2, nur wenn anders als der deutsche Titel (22.11.2026)
    origTitles: [...new Set(editions.map((e) => e.workTitle).filter((t) => t && normalizeText(t) !== normalizeText(title)))].slice(0, 2),
    publisher: main.publisher,
    series: mostCommon(editions.map((e) => e.series)),
    volume: mostCommon(editions.map((e) => e.volume)),
    isComic: main.isComic,
    bestseller: editions.some((e) => e.isBestseller),
    isbns,
    coverIsbns: sorted.filter((e) => !e.isEbook).flatMap((e) => e.isbns).concat(sorted.filter((e) => e.isEbook).flatMap((e) => e.isbns)),
    editions: uniqueEditions.map((e) => ({
      isbn: e.isbns[0] || '',
      publisher: e.publisher,
      year: e.year,
      binding: e.binding,
      edition: e.edition,
      pages: e.pages,
    })),
  };
}

const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
// Sortiert wird nach dem Titel ohne führenden Artikel („Der Augenjäger“ steht unter A), wie in Bibliotheken üblich.
const sortKey = (w) => w.sortTitle || w.title;
export function compareTitle(a, b) {
  return collator.compare(sortKey(a), sortKey(b)) || collator.compare(a.authorSort || '', b.authorSort || '');
}
export function compareAuthor(a, b) {
  return collator.compare(a.authorSort || '', b.authorSort || '') || collator.compare(sortKey(a), sortKey(b));
}
