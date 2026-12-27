# Pressure Live – besloten groepstest

Eén proces voor één bestaande vriendengroep. Dit is geen betaalserver. Houd de
groepslink privé: wie het groeps-ID heeft kan als lid deelnemen, ook onder een
andere naam. Geen accountcontrole. Niet voor openbare groepen of als bewijs voor
een betaling. Gebruik een apart subdomein met HTTPS, niet de WordPress-map.

## Starten

1. Open je bestaande team in Pressure. Als groepsmaker: **Groep → Online
   status en meldingen → Zelf een server koppelen → Kopieer privé-ID**.
   Gebruik niet de korte uitnodigingscode.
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

## Alternatief: Cloudflare Workers voor één testgroep

Dit vervangt stappen 3 en 4. Geen eigen domein, tunnel of draaiende Mac nodig.
Gebruik een eigen Workers-account met SQLite Durable Objects. Controleer het
abonnement en de daglimieten vooraf. Dit is alleen voor de besloten test.
Status, score en meldingen bij een geopende app werken via dezelfde interface.
Push bij een gesloten app vereist de Node-variant.

1. Gebruik Node 22 in deze map. Meld jezelf aan met
   `npx wrangler@4 login` en controleer met `npx wrangler@4 whoami` het account.
2. Controleer dat de Worker-naam `pressure-live` niet voor een ander project
   gebruikt wordt. Kies anders een unieke naam in `wrangler.jsonc`.
   Controleer de build met `npx wrangler@4 deploy --dry-run`.
3. Publiceer met `npx wrangler@4 deploy`. Zonder groepsgeheim weigert de
   Worker alle groepsverzoeken. Gebruik `npx wrangler@4 secret put PRESSURE_GROUP_ID`
   en plak het privé-ID uitsluitend in de afgeschermde prompt.
4. Controleer `/health` op de door Cloudflare getoonde HTTPS-URL. Gebruik
   bij stap 5 de URL zonder pad. Het wijzigen van de groep isoleert de oude
   gegevens. De toegestane oorsprong is standaard de GitHub Pages-site.

Cloudflare bewaart de groepsstatus in één SQLite Durable Object per ingesteld
groeps-ID. Opruiming bij elk verzoek en elk uur, ook als niemand terugkomt.
Online vervalt na 25 seconden; scores na 26 uur inactiviteit plus maximaal
het opruiminterval. De naam van een offline deelnemer kan nog bij de dagscore
staan. Groeps-ID en afgeleide toegangscode zijn niet voor publicatie.

Lokale integratietest zonder account: start met een fictieve groep
`npx wrangler@4 dev --local --ip 127.0.0.1 --port 8793 --var PRESSURE_GROUP_ID:group_00000000-0000-4000-8000-000000000001 --var PRESSURE_ORIGIN:http://127.0.0.1:5366`.
Voer in een tweede terminal in deze map `node --test worker.test.mjs` uit.

## Gedrag en beperkingen (Node)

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
