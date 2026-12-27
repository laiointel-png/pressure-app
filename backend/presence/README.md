# Pressure Live – besloten groepstest

Eén proces voor één bestaande vriendengroep. Dit is geen betaalserver. Houd de
groepslink privé: wie het groeps-ID heeft kan als lid deelnemen, ook onder een
andere naam. Geen accountcontrole. Niet voor openbare groepen of als bewijs voor
een betaling. Gebruik een apart subdomein met HTTPS, niet de WordPress-map.

## Starten

1. Open je bestaande team in Pressure. Het groeps-ID begint met `group_` en
   bevat een UUID. Je vindt het als beheerder in de browserconsole van de app
   via `state.group.id`. Gebruik niet de korte uitnodigingscode.
2. Stel `PRESSURE_GROUP_ID` in via de afgeschermde omgeving van de host.
   Deel dit niet in Git of publieke logs. De standaard toegestane oorsprong is
   `https://laiointel-png.github.io`. Bij eigen frontend-hosting: zet
   `PRESSURE_ORIGIN` op de exacte oorsprong zonder achterliggende slash.
3. Gebruik Node 22. In deze map: `npm ci --ignore-scripts`, `npm test`,
   `npm start`. Standaard op 127.0.0.1:18745. Stel waar nodig `PORT` en
   `PRESSURE_BIND` in. Alternatief: `docker build -t pressure-live .` en
   `docker run -d --restart unless-stopped -p 127.0.0.1:18745:18745 -e PRESSURE_GROUP_ID pressure-live`.
4. Laat je HTTPS-proxy alleen GET /health en POST/OPTIONS /presence naar deze
   service doorsturen. Beperk verkeer en log geen verzoekinhoud. Geen toegang
   tot de andere Pressure-backends nodig. Test GET /health op het subdomein:
   verwacht HTTP 200 en `{"ok":true}`.
5. Tik op de bel in de app, vul het HTTPS-adres van de server in (geen pad)
   en kies **Deel mijn status**. Deel daarna via **Deel liveverbinding** de
   instellingenlink met de bestaande leden. Nieuwe leden gebruiken eerst de
   normale groepsuitnodiging. De instellingenlink zet delen nooit zelf aan.

## Gedrag en beperkingen

- Bij opnieuw verbinden deelt de app de dagscore met een willekeurig dag-ID,
  finishtijd en duur (inclusief pauzes). Met de aparte check-in-API blijven
  scores via die API lopen. De tijden komen van de toestellen, niet van een
  wedstrijdofficial. Open je groep opnieuw als je dienst herstart is.
- Na sluiten verdwijnt de online status, maar de dagscore blijft beschikbaar
  voor dezelfde dag. Bij stoppen met delen wist de dienst de score zodra het
  afmeldbericht aankomt. Bij een volgende aanvraag vervallen scores na 26 uur
  zonder contact. Eerder handmatig verstuurde links blijven bestaan.

- Per toestel één actieve groep. Online vervalt na 25 seconden zonder contact.
  Een herkende neerwaartse fase start de trainingsstatus, niet het openen van
  de camera. Zichtbare apps verversen elke vijf seconden.
- Push is optioneel. Via de bel kan elk lid **Ook bij gesloten app** kiezen.
  Test met twee toestellen: één op de achtergrond, één start een oefening.
  De melding opent de groep en vraagt niet direct cameratoegang.
- Eén instantie, geen database. Namen en status staan alleen in het geheugen.
  Zonder push of score vervallen inactieve records na tien minuten, met push na zeven
  dagen; opschoning bij het volgende groepsverzoek. Een herstart wist alle
  registraties: open de app opnieuw en schakel push opnieuw in. Voor stabiele
  sleutels kun je een eigen paar als `VAPID_PRIVATE_KEY` en `VAPID_PUBLIC_KEY`
  instellen; anders maakt de dienst een tijdelijk paar bij het starten.
- Voor browsertests: installeer ook de dependencies in deze map. Gebruik
  lokaal een 127.0.0.1-frontend en stel `PRESSURE_ORIGIN` daarop in, inclusief poort.
  `tests/pulse.spec.mjs` start zelf een tijdelijke testserver.
