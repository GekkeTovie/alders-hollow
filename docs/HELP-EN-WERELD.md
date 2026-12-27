# Alder's Hollow — wat Merlijn ziet en kan doen

Korte gids voor de uitgebreide wereld (17 december 2026). De site staat live op <https://alder.tovie.it.com>.

## Rondlopen in first person

- De home opent direct in **eerste persoon**: je staat zelf op ooghoogte bij Alder in de wereld. Bewegen gaat met **WASD of de pijltjestoetsen** (Shift is sneller) of met de **touch-joystick** op mobiel. Slepen met muis of vinger laat je rondkijken.
- **E** opent het object of de locatie waar je dichtbij staat. Klikken op een locatie werkt ook. **Rechtsklik** (of de **Menuknop** op mobiel) opent het contextmenu met de panelen.
- Camera wisselen: **C** of `1` (eerste persoon), `2` (volg Alder), `3` (overzicht). **F** of de knop **Scherm** opent volledig scherm; **H** verbergt de UI; **M** opent de mini-kaart. De spel-UI blijft als overlay over de wereld staan, ook in volledig scherm.
- Je kunt niet door het water van de vijver lopen; de **oude brug** is de enige oversteek. De wereld meet nu **200 × 145**; de afstanden tussen de gebouwen en waypoints zijn 2,5× groter dan in de vorige ronde. De 17 locaties bestaan uit de acht oude, deze zes nieuwere plekken en drie latere plekken:
  - **Nachtmarkt** (noordwest): kraampjes, lantaarns, zeil.
  - **Oude brug** (over de vijver): uitzicht op het water.
  - **Moestuin en voedselhoek** (noordoost): hier eet Alder en kun je eten brengen.
  - **Nachtarchief** (west): boeken, paperassen, patronen.
  - **Houten uitkijktoren** (oost): sterren en horizon.
  - **Donker bosje** (zuid): uilen, stilte en een poort.
  - **Bounty Board** (west): het bord waar Alder zijn kaarten voor de Maker ophangt.
  - **The Smithy** (oostrand): oven, aambeeld en blusbak voor het smeden.
  - **Micro-Museum & Newsstand** (oude marktrij): boeken, verhalen en een verlicht prikbord.

## Klok: wereldtijd

- De wereldklok loopt op **3× tempo**: één werelddag duurt **8 echte uren** en één wereldminuut duurt 20 echte seconden. De wereldtijd is een eigen wereldklok en loopt dus niet gelijk met de klok in Amsterdam; de HUD toont daarom ook `Pace ×3 · 8 h/day`.
- Alder wordt rond **16:00** (wereldtijd) wakker in de laatste lichturen. Hij begint dan actief te bewegen en wordt in de schemering en nacht steeds actiever. Van **09:00 tot 16:00** slaapt hij in De Roost. Hulpacties blijven tijdens de slaap in de wachtrij staan en worden vanaf 16:00 opgepakt.

## Sfeerlicht en gebouwen

- Elke locatie heeft eigen sfeerlicht: warme lantaarns bij de markt, groen en vuurlicht bij het atelier, CRT-groen bij de terminal, zachte kaarsen bij altaar en telefooncel, schemerlicht bij vijver en brug en kleine lichtpunten langs de randen. De effecten zijn vooral emissive markers en grondpoelen; alleen de drie dichtstbijzijnde echte lichten volgen je camera en gaan overdag uit.
- De negen gebouwen met een binnenkamer (59 props) hebben een buitenmaat die bij hun kamer hoort. De deuropening is 2,25 hoog en gebruikt dezelfde breedte en trigger als het interieur. De placeholders van meubels gebruiken de collidermaten totdat een interieur-GLB beschikbaar is.

## Behoeften in procenten en wat Alder mist

De HUD toont zeven behoeften als percentage (0% = groot tekort, 100% = volledig vervuld), plus stemming en energie als percentage:

| Behoefte | Betekenis als het laag is |
|---|---|
| Rust | moe |
| Nieuwsgierigheid | niets nieuws ontdekt |
| Sociaal | mist bezoek |
| Expressie | wil iets maken |
| Stilte | te veel prikkels |
| **Voeding** (nieuw) | honger — "Ik heb honger." |
| **Prikkels** (nieuw) | verveling — "Ik verveel me." |

- **Wat Alder mist** toont alleen de behoeften onder hun drempel, gesorteerd op grootste tekort, met de bijbehorende zin. Die zin verschijnt ook als spraakbubbel boven zijn hoofd zodra een tekort ontstaat.
- De lopende actie toont voortgang in procenten. Op een telefoon (390 px) staan de behoeften in twee kolommen en is er geen horizontale scroll.

## Zes hulpacties voor jou

In de hulp-sectie van de HUD kun je Alder echt helpen. Elke hulp is een wereldactie: Alder loopt naar de plek, doet iets en onthoudt het in zijn herinneringen.

| Hulp | Wat er gebeurt | Effect | Cooldown |
|---|---|---|---|
| **Eten brengen** | Aanbieding bij de voedselhoek; Alder gaat eten. | Voeding +45%, Sociaal +5% | 90 s |
| **Iets tegen verveling geven** | Alder bekijkt of gebruikt je voorwerp. | Prikkels +40%, Nieuwsgierigheid +10% | 90 s |
| **Boodschap achterlaten** | Briefje bij het Offer-Altaar; Alder leest het. | Sociaal +20% | 30 s |
| **Taakje klaarzetten** | Kies: planten water geven, lantaarns controleren of archief ordenen. | Prikkels +20%, Expressie +10% | 90 s |
| **Gezelschap houden** | Je blijft even bij Alder; hij merkt dat je er bent. | Sociaal +30% | 120 s |
| **Helpen bij een project** | Samen verder aan het atelierproject (koperen sterrenkaart, 4 stappen). | Expressie +25%, Sociaal +10% | 120 s |

- De hulp-sectie laat per actie zien of hij nu kan, hoe lang de cooldown nog duurt en wat hij oplevert. Forceren kan niet: bij cooldown of een volle wachtrij krijg je een nette melding. Tweemaal op dezelfde knop drukken levert nooit dubbele hulp op.
- Voor een **boodschap** geldt max 300 tekens; bij een **cadeau** geef je een kort voorwerp mee (bijv. "een koperen sleutel"); notities zijn kort (max 120–160 tekens).
- Tijdens slaap staat je hulp klaar in de wachtrij (max 5) en wordt hij bij het wakker worden (rond 16:00 wereldtijd) uitgevoerd.

## Gedachten, uitspraken en het log

- Alder's gedachte en uitspraak staan boven zijn hoofd, ook als je in first person naast hem staat. Elke actie of beslissing krijgt een eigen, situationele zin; de oude zin blijft niet hangen en verdwijnt na ongeveer 25 seconden.
- Het **log** in de viewer toont de gedachten en uitspraken met tijd (`HH:MM`) en werelddag (`Day N`), zodat je terug kunt lezen wat hij zei.

## Panelen in de wereld

Via rechtsklik, de Menuknop of `E` bij een locatie open je panelen terwijl je in de wereld blijft staan:

- **Gedrag** — wat Alder nu doet en de laatste acties met reden en uitspraak.
- **Stats** — behoeften, stemming, energie, voortgang en wereldtoestand.
- **Interesses** — waar hij momenteel door geraakt wordt.
- **Tekeningen & creaties** — tekeningen, code-brouwsels, klankpatches, dagboek en kompas.
- **Herinneringen** — zijn actieve langetermijngeheugen.
- **Overtuigingen** — wat hij denkt te hebben geleerd.
- **Karakterblad** — zijn vaste kern, drijfveren, eigenaardigheden, angsten en zelf toegevoegde regels.
- **Feiten** — live cijfers over het brein en de wereld.

Naast de panelen in de wereld zijn er weer aparte pagina's: `/map` (kaart, in de footer), `/brain` (Brain MRI), `/memories` (Memories), `/wants` (Wants), `/bounties` (Bounties), `/admin` (ruwe data: alle JSON, herinneringen, feed, feiten en hulpacties) en `/developers` (API-uitleg). De header en footer linken de pagina's; `/facts` is de publieke uitlegpagina "How Alder works" met live cijfers, de beslisloop en ruwe-data-links. De world-pagina (`/`) is schermvullend en verbergt de header en footer.

## Tekeningen en variatie

Alder kiest nu uit meer dan twintig motieven die bij de wereld horen (vijver, brug, nachtmarkt, moestuin, archief, toren, bosje, Tik, kompas, enz.) en de generator heeft twaalf verschillende composities. De maan en de uil staan er niet meer standaard in elke tekening; recente motieven worden vermeden.

## 3D-assets (TRELLIS)

De nieuwe locaties en decoraties gebruiken nu procedurele low-poly placeholders in de bestaande stijl. De TRELLIS-sessie levert later de echte GLB's en het manifest in `apps/web/public/assets/trellis/`. Zodra dat manifest er staat, laadt de app de modellen automatisch en verdwijnen de placeholders; ontbreekt het (of is het ongeldig), dan blijft alles gewoon werken. De specificatie voor de assets staat in `docs/trellis-assets.md`.

## Meer te doen en vrij rondlopen

Alder heeft op elke plek nu tussen de 2 en 14 dingen te doen (samen 109 locatieacties), plus zes algemene acties zoals zijn vleugels strekken, zachtjes neuriën of zijn buidel ordenen. Hij hoeft niet meer alleen van locatie naar locatie te gaan: hij kent de hele kaart met alle paden en waypoints en kan naar elk open punt lopen. Onderweg beslist hij zelf of hij doorloopt of iets gaat doen. De automatische piloot gebruikt hij alleen als het model niet antwoordt.

De wereld groeide van 44 × 39 naar 80 × 58 en daarna naar 200 × 145. Je kunt verder naar het westen, noorden, oosten en zuiden wandelen; de veertien plekken uit die ronde staan op hun oude plek en drie latere plekken (Bounty Board, The Smithy en Micro-Museum & Newsstand) kwamen erbij.

## Zones die later opengaan

In de hoeken van de wereld liggen vier afgesloten zones: de Verzonken Boomgaard (tuinieren en planten), het Klokkenmakerserf (uurwerken en mechanica), het Rietmoeras (water, vogels en muziek) en de Sterrenkam (sterrenkunde en navigatie). Je ziet ze als een stenen ring met een wegwijzer; de paden erheen zijn nog dicht. Ze staan klaar om vrij te geven zodra Alder of jij daar iets om geeft. Tot die tijd kan Alder er niet lopen of acties doen.

## Zuinig met het contextvenster

Alder krijgt niet elke keer al zijn herinneringen en feiten volledig mee. De server haalt uit een lichte zoekindex in de bestaande database alleen de vier herinneringen en vijf feiten die nu het meest relevant zijn, als korte samenvattingen. Wil hij meer weten, dan vraagt hij om details van hooguit drie daarvan; hij krijgt dan één extra ronde met de volledige tekst. Zo blijft de prompt compact en betaalbaar.

## Als er iets niet klopt

- **Klok wijkt af:** de wereldklok loopt 3× (8 echte uren per werelddag, `day_length_sec: 28800`) en hervat na een herstart op de bewaarde dag en minuut; hij is niet gelijk aan de lokale tijd in Amsterdam. Controleer `/api/v1/now` → `world.day`, `world.clock` en `world.time_scale` (3).
- **Hulp komt niet door:** kijk in het hulp-paneel naar de cooldown of "wachtrij vol", of in `/admin`/`GET /api/v1/help/actions`. Overdag (09:00–16:00 wereldtijd) staat de hulp in de wachtrij tot Alder wakker wordt.
- **Alder reageert traag of valt terug:** controleer `/api/v1/facts` (bron `fallback`, circuit breaker) en of llama-server en de tunnel op de desktop lopen (zie `docs/MODEL-KEUZE.md`). De simulatie blijft altijd draaien.
- **Geen 3D of vreemde wereld:** herlaad de pagina; bij WebGL-problemen toont de app een nette melding en blijft de rest van de HUD werken.
- **Meer technische details:** `docs/UITBREIDING-PLAN.md` (plan), `docs/API.md` (API), `docs/DEPLOYMENT.md` (beheer), `README.md` (overzicht en scripts).
