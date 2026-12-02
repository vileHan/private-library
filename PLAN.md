# Offene Punkte

Nur was noch zu tun ist. Erledigtes steht in der Git-Historie, Entscheidungen und Details in [CLAUDE.md](CLAUDE.md),
prüfbare Anforderungen in [ANFORDERUNGEN.md](ANFORDERUNGEN.md). Aufgeräumt am 13.11.2026 (Nutzer: „alles außer Konten raus“).

## Nach dem DNB-Ausfall (DNB seit spätestens 02.12.2026 wieder erreichbar)
- Erledigt 02.12.2026: Import 01.12. gelaufen (363.793 Werke, 7.527 entfernt, DB 396 MB), Katalog-Tests 46/46, UI 49/49, Abgleich 19/19, „kind“/„liebe“ ~0,1 s, „long lost“ findet Coben.
- Gebaut 02.12.2026 (Nutzer: „ja, einbauen“): Die DNB hat bei ~104.000 Ausgaben (fast alle 2000–2006) keine Sprache im Suchindex (`spr=ger` findet sie nicht, MARC 008/041 sagt aber „ger“) – z. B. Dewald-Koch „Nur einen Sommer lang“ (Knaur 2003). Jetzt ohne `spr` abgefragt, Sprache selbst aus 041/008 geprüft. Import 02.12. abends: 409.898 Werke (+45.895), DB 406 MB (nur +10 MB), Dewald-Koch gefunden.
- Import 02.12.2026 (von Hand): 364.003 Werke, DB 396 MB. Dark Elements jetzt 6 getrennte Bücher, aber die DNB nummeriert „Steinerne Schwingen“ und „Eiskalte Sehnsucht“ beide als Band 2 – Regel gebaut (älteres wird Band 1); griff im Import nicht, weil ein Tippfehler-Datensatz ohne ISBN Band 1 belegte – korrigiert, wirkt ab dem Import am 01.01.2027.

## Konten
- Umgesetzt am 18.11.2026 (Einladungs-Links, siehe CLAUDE.md „Konten“). Offen: Einladungen verschicken, Testkonto „Test Prüfkonto“ nach der Prüfung löschen.
- Später möglich: sehen, wer ein Buch schon hat / ausleihen kann.

---

## Zur Info (keine Aufgaben)

### Was der Import am 01.12.2026 mitbringt (schon im Code)
- Pappbilderbücher (~5.900) und Spielleiter-Schirme fallen weg.
- Känguru-Reihe mit vollen Titeln und Band 1–5; Box-Bände ohne Autor werden eingegliedert.
- Zeitungs-/Verlagseditionen sind keine Reihe mehr: „Bild am Sonntag – Mega Thriller!“, „Welt am Sonntag“, „Schönen Sonntag“, „Sonntagsblatt“, „SonntagsBlick“, „Allgemeine“ (Noah, Der Erlöser, Ausgelöscht …); ebenso „Fitzek-Box“ (Amokspiel, Das Kind …).
- „Die drei ??? Kids“: zerlegte Fragezeichen repariert, Reihenname vorne im Titel auch mit Komma abgeschnitten („Mission Graffiti-Code“); Sammelausgaben („Die Zwerge – Die komplette Saga 1“) eigene Werke statt Ausgabe von Band 1.
- Ersatz-Genres für Bücher ohne Gattungsbegriff (Reihe, Autor, Schlagworte/Untertitel, Sachgruppe). Stichprobe 13.11.2026: 0 % ohne Genre; grob („Romane, Erzählungen“/„Kinder- und Jugendbücher“ nur aus der Sachgruppe) ≈ 10–12 % des Katalogs, fast alles 2000–2011.
- Fehlender Band 1 in Reihen (~219 Reihen), z. B. Dungeon Crawler Carl: heute in der Datenbank noch „Entertainment ist Pflicht - Überleben nicht : Roman“ ohne Band – der Code liefert schon „Entertainment ist Pflicht - Überleben nicht“, Band 1 (geprüft 12.11.2026). Eigene Einträge ziehen danach innerhalb von 12 h nach.

### Laufender Betrieb
- Monatlicher Katalog-Import am 1. (nächster: 01.12.2026, ~3,5 h ab 03:00 Uhr), „Supabase wach halten“ alle 3 Tage.
- GitHub schaltet zeitgesteuerte Workflows nach 60 Tagen ohne Commit ab – seit 13.11.2026 automatisch verhindert: „Supabase wach halten“ legt nach 45 Tagen ohne Commit einen leeren Commit an. Falls doch eine Warnmail kommt: im Actions-Tab wieder aktivieren.
- Datenbank: 311 MB von 500 MB (09.11.2026).
