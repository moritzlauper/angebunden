# Schnellnavi Zürich

`/schnellnavi` vergleicht Fusswege, PubliBike Velospot und ÖV nach frühester
Ankunft ab jetzt. Das Routing läuft in einem Web Worker im Browser, ohne
API-Schlüssel. Ein kleiner Serverproxy liefert die Bestände der offiziellen
Karte, deren Datenquelle keine direkten Browserzugriffe erlaubt.

## Bedienung

Start und Ziel aus der lokalen Adresssuche wählen oder den eigenen Standort
als Start setzen. Sobald beide Orte gewählt oder eindeutig vollständig eingegeben
sind, beginnt die Suche automatisch ab jetzt. Start und Ziel können wie im
Velonavi auf der Karte verschoben werden. Die gemeinsame Suchleiste und das
mobile Ergebnisblatt stammen aus dem Velonavi. «Ab jetzt neu vergleichen»
aktualisiert eine bestehende Suche. Zuerst erscheinen Fuss- und Bikewege,
danach schrittweise ÖV-Kombinationen.
«Mehr ÖV-Haltestellen prüfen» startet eine neue Suche ab jetzt mit einem
grösseren Fahrplanausschnitt. Eingabeänderungen verwerfen alte Ergebnisse;
laufende Berechnungen lassen sich abbrechen.
Manuelles Zoomen oder Verschieben bleibt während weiterer Suchergebnisse und
Live-Aktualisierungen erhalten. Eine neue Suche oder die bewusste Auswahl einer
anderen Route richtet die Karte wieder aus.

«Meinen Standort verwenden» und der Standortknopf auf der Karte setzen den
Start per Browserortung. Ein blauer Punkt und ein Genauigkeitskreis zeigen die
Position. Die Ortung aktualisiert sich nach Freigabe bei sichtbarer Seite und
lässt sich ausschalten. Neue Suchen verwenden eine höchstens eine Minute alte Position sofort.
Bei einem GPS-Timeout oder vorübergehender Nichtverfügbarkeit kann eine
höchstens fünf Minuten alte Position weiterverwendet werden, mit sichtbarer
Zeitangabe. Bei verweigerter Berechtigung gibt es keinen Fallback. Laufende
Routen bleiben ein fester Vergleich. Bei fehlender Berechtigung, Zeitüberschreitung
oder einem Standort ausserhalb Zürichs erscheint eine passende Meldung.

Vorgaben: nur E-Bikes, 30 Sekunden Ausleihen, 15 Sekunden Rückgabe,
15 Sekunden Einsteigepuffer und 5 km/h zu Fuss. Normale Velos sind optional.
Die Werte stehen in `app/schnellnavi/typen.ts` und lassen sich im Formular
für die laufende Sitzung ändern.

## Daten

- [Offizielle PubliBike-Velospot-Karte](https://www.publibike.ch/de/karte):
  `/api/schnellnavi/stationen` lädt die öffentliche Quelle
  `https://analytics.publibike.ch/gbfs-stationen-alle.php?lang=de` serverseitig.
  `fahrzeuge_ebike` und `fahrzeuge_velo` sind getrennte Bestände; nur aktive
  Stationen erlauben Ausleihe und Rückgabe. Netzwerk-IDs begrenzen Rückgaben.
  Die Quelle liefert weder eigene Meldezeitpunkte noch freie Stellplätze;
  Rückgaben werden an aktiven Stationen eingeplant.
- [Ältere PubliBike REST API](https://api.publibike.ch/v1/static/api.html):
  Ersatzquelle `https://rest.publibike.ch/v1/public/all/stations`. Der Adapter
  verarbeitet Legacy-`publibike.stations` mit expliziten Fahrzeugtypen.
- [MobiData BW / Velospot GBFS 3](https://api.mobidata-bw.de/sharing/gbfs/v3/velospot_ch/gbfs):
  Weitere Ersatzquelle, wenn die direkten APIs keine Zürcher Stationen liefern.
  `station_information`, `station_status` und `vehicle_types` werden verbunden.
  Ausschliesslich elektrische Fahrräder zählen als E-Bikes; Scooter und
  E-Cargobikes werden ausgeschlossen. Region-IDs begrenzen die Rückgabe auf
  dasselbe Netz. Ein bekannter Dockbestand von null sperrt die Rückgabe;
  ohne Dockzahl gilt der ausdrückliche `is_returning`-Status.
- [Transport API](https://transport.opendata.ch/docs.html): Abfahrtstafeln mit
  `passList`, Verspätungen und Prognosen. Abgesagte Fahrten und ausgelassene
  Halte sind ausgeschlossen. Ohne Prognose wird ausdrücklich «Fahrplan»
  angezeigt. Abfragedaten benutzen `Europe/Zurich`, auch über Mitternacht.
- Das bereits vorhandene Zürcher Strassennetz liefert Wege, Steigungen,
  Velofreigaben, Einbahnen, Abbiegeverbote und Ampelzeiten. Die Pipeline
  schreibt zusätzlich die Fussfreigabe in Bit 29 von `merkmale` und setzt
  `fusswege: true` in `velo.json`. Ältere Graphen werden nicht als Fussnetz
  interpretiert. Neu bauen: `pnpm daten:velo`.

Stationsdaten werden pro geöffneter Seite frühestens nach 60 Sekunden neu
abgerufen; gleichzeitige Aufrufe teilen dieselbe Anfrage. Der Proxy speichert
die Antwort zusätzlich pro Serverprozess 60 Sekunden und setzt einen
60-Sekunden-CDN-Cache. Der ursprüngliche Abrufzeitpunkt bleibt erhalten.
Abfahrtstafeln werden im Worker 30 Sekunden zwischengespeichert.
Der limitierte Partner-Endpoint wird nicht gepollt.

Bei GBFS zählt der ältere Zeitpunkt aus `last_updated` des Feeds und
`last_reported` der Station. Fehlende oder über fünf Minuten alte Angaben
bleiben auf der Karte sichtbar, erlauben aber weder Ausleihe noch Rückgabe
in der Suche. Bei der offiziellen Karte und Legacy-API ohne Quellzeitstempel zählt der Abrufzeitpunkt;
das ist keine unabhängige Bestätigung des tatsächlichen Meldezeitpunkts.
Verfügbarkeit zum Zeitpunkt einer späteren Abholung wird nicht prognostiziert
oder reserviert. Die Oberfläche empfiehlt bei älteren Suchergebnissen eine
neue Suche. Fehler werden nicht durch Beispieldaten ersetzt.

Die früheren öffentlichen PubliBike-Listen lieferten am 2. Dezember 2026
leere Antworten, der GBFS-Ersatzfeed veraltete Meldungen. Die neue Quelle der
offiziellen Karte lieferte beim Prüfen 287 Zürcher Stationen, davon 238 mit
E-Bikes. Bestände ändern sich laufend.

## Betrieb und statischer Export

Der normale Next-Build enthält den Stationsproxy. `pnpm export` schliesst
`route.server.ts` aus und erzeugt weiterhin ein statisches Paket. Für dessen
Live-Bestände vor dem Build `NEXT_PUBLIC_SCHNELLNAVI_STATIONEN_URL` auf die URL
des gehosteten Proxys setzen; er erlaubt öffentliche CORS-Lesezugriffe.
Ohne Proxy kann der statische Client nur auf die älteren Ersatzquellen
zurückgreifen. Der Proxy erhält keine Start- oder Zielkoordinaten.

## Suchverfahren und Grenzen

Der zeitabhängige Dijkstra verbindet Fuss-, E-Bike-, optional Velo- und
ÖV-Schichten. Jede erreichbare Station des geladenen Feeds wird berücksichtigt,
nicht nur die nächste. Projektionen auf derselben Strassenkante teilen diese
Kante, sodass kein künstlicher Weg zum nächsten Kreuzungsknoten nötig ist.
Auf der Veloschicht gehört die ankommende Kante zum Zustand, um Abbiegeverbote
einzuhalten. Ein gemietetes Bike kann nicht in den ÖV mitgenommen werden.
Bikewechsel sind auch zwischen ÖV-Fahrten und mehrfach möglich. Bei gleicher
Ankunft gewinnt der Weg mit weniger Ausleihen und ÖV-Einstiegen. Auch später
erreichte Zwischenhalte bleiben im Suchraum, wenn sie weniger Wechsel brauchen
und denselben Anschluss erreichen. Kombinationen erscheinen, wenn sie früher
ankommen als ÖV + Fussweg und der reine Fussweg. Eine schnellere durchgehende
Bikefahrt blendet die ÖV-Bike-Kombination nicht aus; beide bleiben nach Ankunft
sortierte Alternativen. So bleiben auch kurze Bike-Anschlüsse vor oder nach
einer ÖV-Fahrt sichtbar. Fahrtkanten
zu allen nachfolgenden Halten verhindern einen fälschlichen Umsteigepuffer
beim Sitzenbleiben.

E-Bikes werden mit 20 km/h in der Ebene modelliert, normale Velos mit 16 km/h.
Die Kantenzeiten, Abbiege- und Ampelberechnung stammen aus dem Velonavi.
Anstiege kosten zusätzlich 2,4 Sekunden je Höhenmeter beim E-Bike, 6,4 beim
normalen Velo und 3 zu Fuss. Die Farbstufen für Fahrqualität werden gemeinsam
verwendet. Jede ÖV-Linie hat innerhalb der Route eine eigene Darstellungsfarbe
(keine offiziellen Betreiberfarben), Wechsel sind auf der Karte beschriftet.
Fusswegdauer und Höhenmeter stehen bereits in den Routenkarten. Mehrere nahe
Strassenanschlüsse an Bike-Stationen verhindern unnötige Umwege über eine
einzelne Fusswegprojektion. Kurze Zugänge zum Netz werden als Gerade mit Gehgeschwindigkeit
berechnet (maximal 100 m). Der Fussgraph ist der begehbare Ausschnitt des
vorhandenen Velonetzes; Innenräume und manche Bahnhofszugänge fehlen.
Nicht anschliessbare Stationen werden ausgewiesen. Die Kartendarstellung
des ÖV verbindet Haltestellen schematisch; Fuss- und Velogeometrien folgen
dem Wegenetz. Es gibt noch keine laufende GPS-Abbiegeführung.

Pro Suchlauf werden höchstens 24, erweitert 48 Abfahrtstafeln mit je bis zu
80 Abfahrten geladen. Jeweils vier Anfragen laufen parallel. Die nächste
Gruppe wird anhand der bisher frühesten Erreichbarkeit und einer optimistischen
Restzeit zum Ziel ausgewählt. Jede Gruppe erweitert den Fahrplangraphen und
löst die multimodale Suche erneut aus. Die Reisezeit ist auf 90 Minuten
beschränkt. Das UI weist diese Begrenzung neben den Ergebnissen aus.

**Damit ist die schnellste gefundene Verbindung bestimmbar, aber kein globales
Optimum über den gesamten Zürcher Echtzeitfahrplan garantiert.** Dafür braucht
es als nächsten Ausbauschritt einen vollständigen, laufend gepflegten
Fahrplangraphen mit Dienstkalendern und Echtzeit-Updates (z. B. GTFS + GTFS-RT),
anstelle der begrenzten öffentlichen Abfahrtstafeln. Auch dann bleiben
Fahrzeiten und zukünftige Bikeverfügbarkeit Prognosen.

## Prüfung

```sh
pnpm test:schnellnavi
pnpm typecheck
pnpm exec next build
```

Die Tests decken multimodale Wege einschliesslich ÖV–Bike–ÖV, Zeitpuffer,
verpasste Anschlüsse, Prognosen, Ausfälle, Netzgrenzen, Fahrzeugtypen,
gesperrte Rückgaben und veraltete Meldungen ab. `pnpm exec next build` prüft
den Next-Build ohne den für Vercel bestimmten Datenbank-Migrationsschritt.
