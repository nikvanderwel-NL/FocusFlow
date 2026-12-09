# AGENTS.md — FocusFlow

## 1. Productbedoeling & UX-Principes
- **Doel van FocusFlow:** Een snelle, overzichtelijke persoonlijke werk- en planningsomgeving voor dagelijkse focus, backlogbeheer, daily-updates, eigen app-feedback, iOS Herinneringen-koppeling en verenigingsfacturen.
- **Ontwerpprincipes:**
  - **Snelheid & frictieloos vastleggen:** Taken en feedback moeten binnen enkele toetsaanslagen of tikken vastgelegd kunnen worden zonder onnodige tussenstappen.
  - **Rust in de dagfocus:** Standaardoverzichten houden de aandacht op wat nú speelt, terwijl backlog, toekomstige taken en archief netjes gescheiden blijven.
  - **Gelijkwaardig op Desktop én Mobiel:** Elke feature moet prettig werken met toetsenbord/muis (sneltoetsen, hover-tooltips, dubbelklik) én op mobiel/touch (voldoende klikruimte, geen horizontale overflow, pull-to-refresh en altijd een tikbaar alternatief naast hover/dubbelklik).
  - **Projecten & accentkleuren:** Ondersteuning voor *Alle* (standaard actief bij openen, paars), *Werk* (blauw), *Verburch* (oranje) en *Persoonlijk* (groen).

## 2. Architectuur, Modulaire Structuur & Hosting (Vercel + Vite)
- **Stack, Build & Hosting op Vercel (A + B gecombineerd):**
  - FocusFlow wordt gehost en automatisch gedeployed via **Vercel** (gekoppeld aan GitHub `origin/main`) — **niet** via GitHub Pages.
  - Broncode staat volledig in `src/` als nette ES-modules (`import` / `export`) met React 18, Tailwind CSS v3 en het officiële `firebase` npm-pakket (geen runtime `@babel/standalone` of Tailwind Play CDN meer in de browser).
  - Vite (`vite.config.js` met `root: "src"` en `base: "./"`) compileert de broncode bij `npm.cmd run build` naar `dist/` én synchroniseert de productiebundel naar `./index.html` + `./assets/*` in de repo-root, zodat Vercel-deployments in elke projectconfiguratie direct de voorgecompileerde bundel serveren.
  - **Architectuuroverwegingen met Vercel:** Ga bij technische keuzes (zoals webhooks, iOS Shortcuts-koppelingen, beveiligde tokens/environment variables, headers/routing of PWA-functionaliteit) uit van **Vercel** als platform (inclusief de mogelijkheid voor lichte Vercel Serverless Functions onder `api/` wanneer een zuiver client-side oplossing onveilig of omslachtig zou zijn).
- **Overzicht van modules in `src/`:**
  - `src/index.html` & `src/main.jsx` & `src/styles.css` — Vite HTML-entry, React mount en Tailwind/print-CSS (`#invoice-print-area`).
  - `src/App.jsx` — Centrale state-coördinatie, Firestore-synchronisatie, sneltoetsen, pull-to-refresh, header/menu en de Dagplanning/Backlog split-view.
  - `src/firebase.js` — Firebase App, Auth en Firestore initialisatie en exports.
  - `src/storage-sync.js` — Pure JS voor `localStorage`-sleutels, pending-sync helpers, taak-/draft-normalisatie en sorteerlogica.
  - `src/ui-icons.jsx` — Projectdefinities, accentkleuren en gedeelde SVG-iconen.
  - `src/dates-markdown.jsx` — Datum- en herhalingsberekeningen (`computeNextDueDate`), Nederlandse datumopmaak en `DirectMarkdownEditor`.
  - `src/task-cards.jsx` — `TaskCard`, `DailyChecklistCard` en `NewTaskTriggerButton`.
  - `src/task-modals.jsx` — `NewTaskModal` (incl. conceptbewaring) en `EditTaskModal`.
  - `src/task-views.jsx` — `DailyView`, `OverdueView`, `AllTasksView` en `LogbookView`.
  - `src/feedback-modals.jsx` — `FeedbackCreateModal` en `FeedbackListModal` (Open & Vandaag + Archief).
  - `src/ios-sync.jsx` & `src/ios-sync-scriptable.js` — iOS Herinneringen synchronisatiewachtrij, Firestore-brug (`focusflow_ios_bridges/{bridgeToken}`), Scriptable-codegenerator, deeplinks (`?task=...` in het officiële iOS URL-vakje via Apple Opdrachten) en optionele webhook.
  - `src/invoices.jsx` — Facturenmodule (uitsluitend zichtbaar bij project `verburch`).
- **Architectuurregels:**
  - Bewerk altijd bronbestanden onder `src/` — bewerk **nooit** handmatig de gegenereerde `./index.html` of `./assets/*` in de root; die worden uitsluitend via `npm.cmd run build` bijgewerkt.
  - Gebruik consequente naamgeving voor algemene FocusFlow-onderdelen en vermijd projectspecifieke namen zoals `verburch` in bestandsnamen of algemene helpers.
  - Houd modules afgebakend per domein (richtlijn: onder ~1.200–1.500 regels; splits nieuwe grote domeinen direct af in een eigen module onder `src/`).
  - UI-componenten schrijven nooit zelfstandig buiten de centrale state om naar `focusflow_users/{uid}`; mutaties lopen via expliciete callbacks (`commitTasksChange`, `updateFeedbackState`, `updateInvoicesState`) in `src/App.jsx`.

## 3. Data- & Synchronisatie-Architectuur
- **Bron van waarheid:** Firestore (`focusflow_users/{uid}`) is de leidende bron van waarheid tussen apparaten (laptop en mobiel). `localStorage` fungeert als directe opstartcache én als tijdelijke `pending`-wachtrij (`focusflow_pending_sync_v1`) per `user.uid` en per veld (`tasks`, `feedback`, `invoices`, `invoiceDefaults`).
- **Veilige sync-regels:**
  - Gebruik **nooit** een `useEffect` die bij mount een sync-tijdstip overschrijft, en gebruik geen losse `skipNextCloudWrite`-refs die echte gebruikersacties kunnen overslaan.
  - Elk nieuw dataveld op taken, feedback, facturen of iOS-sync **moet** backwards-compatible standaardwaarden krijgen in de normalisatiefuncties (`normalizeTask`, `normalizeIosSyncMeta`, `normalizeInvoiceDefaults`), zodat bestaande cloud- en lokale data op geen enkel apparaat breekt.
  - Houd rekening met de Firestore-documentlimiet van 1 MB per document (`focusflow_users/{uid}`): comprimeer afbeeldingen (zoals factuurlogo's) en vermijd onbegrensde groei van zware base64-payloads.

## 4. Verplichte Ontwikkelregels (Altijd Toepassen)
Voordat je code schrijft, aanpast of oplevert, **moet** je deze regels volgen:

1. **Eerst een functioneel voorstel, dan pas code:**
   - Presenteer bij elk wijzigingsverzoek **eerst** een concreet functioneel voorstel (wat er verandert, hoe het werkt voor de gebruiker, welke modules in `src/` worden geraakt en welke randgevallen worden meegenomen).
   - Vraag expliciet om akkoord **voordat** je code genereert of bestanden wijzigt, tenzij de gebruiker expliciet aangeeft direct te bouwen.
   - Bij zuivere advies- of uitlegvragen pas je nog geen code aan.
   - Meerdere genoemde wijzigingen pak je **één voor één** op met telkens eerst voorstel en akkoord, tenzij expliciet anders gevraagd.

2. **Verplicht bouwen, controleren en testen vóór oplevering:**
   - Draai na elke codewijziging altijd `npm.cmd run build` (zodat Vite alle ES-imports, JSX-syntax en Tailwind-bundels controleert én `./index.html` + `./assets/*` vers opbouwt).
   - Controleer daarnaast logische randgevallen, state-updates, desktop/mobiel-gedrag en `localStorage`/Firestore-synchronisatie.
   - Geef na het doorvoeren kort en concreet aan wat je hebt gecontroleerd en getest.

3. **Automatisch committen en pushen na geslaagde build & controle:**
   - Na een geslaagde `npm.cmd run build` en succesvolle test mag je zowel de gewijzigde bronbestanden (`src/...`) als de bijgewerkte build-output (`index.html`, `assets/...`) direct committen en pushen naar `origin/main`.
   - Wanneer een wijziging een vaste UX- of werkafspraak verandert, stel dan direct voor om [AGENTS.md](file:///c:/Git%20-%20Repo/FocusFlow/FocusFlow/AGENTS.md) mee bij te werken zodat dit bestand actueel blijft.

## 5. Vaste Functionele Afspraken in FocusFlow
- **Sluitgedrag van pop-ups:**
  - *Bestaande items & instellingen* (Taak bewerken, Feedback geven, Alle feedback, Factuur bewerken/voorbeeld/instellingen, iOS-sync instellingen) sluiten **zonder wijzigingen op te slaan** bij `Escape` of klikken op de achtergrond naast de pop-up.
  - *Uitzondering — Nieuwe taak:* sluiten via `Escape` of naast de pop-up klikken bewaart niet-lege invoer bewust als **concept (draft)** in `localStorage`, zichtbaar met een *Concept*-label. Alleen de resetknop in de modal of `Ctrl+Shift+Backspace` maakt het concept leeg naar de standaardwaarden.
- **Sneltoetsen & snelle interacties:**
  - `n` opent vanuit elk scherm (buiten invoervelden/modals) *Nieuwe taak* met datum/Daily passend bij de huidige weergave; binnen *Nieuwe taak* werken `Ctrl+Enter` (toevoegen & sluiten), `Ctrl+Shift+Enter` (toevoegen & openhouden) en `Ctrl+Shift+Backspace` (concept wissen).
  - Binnen *Taak bewerken* slaat `Ctrl+Enter` (of `Cmd+Enter`) vanuit elk veld direct op en sluit `Escape` het venster zonder wijzigingen op te slaan.
  - `Ctrl+Shift+F` (of `Cmd+Shift+F`) opent overal *Feedback geven*.
  - **Dubbelklik (desktop) én 2× tikken (mobiel/touch)** op een taakkaart (ook in *Daily*) opent *Taak bewerken*; dubbelklik of 2× tikken op een factuurkaart opent het *Factuurvoorbeeld* (interactieve kind-elementen zoals knoppen, links, invoervelden en dropdowns zijn hiervan uitgesloten).
- **Taakkaarten, Daily, links & volgorde:**
  - Actieknoppen rechtsboven gebruiken vaste iconen (omhoog/omlaag-pijltje met dropdown voor *Helemaal bovenaan* / *Helemaal onderaan* in de huidige lijst, zonnetje met actieve staat voor Daily, potloodje zonder tekst voor Bewerken — ook in de Daily-weergave — en prullenbakje voor Verwijderen) en blijven rechts gefixeerd terwijl lange titels over meerdere regels doorlopen. Verplaatsen naar de backlog op een taakkaart gebruikt een archief-icoon zonder tekst.
  - Losse URL's (`https://`, `http://`, `www.`, `mailto:`) én Markdown-links (`[tekst](url)`) worden zowel in taaktitels als in notities klikbare hyperlinks.
  - Elke taak heeft een numeriek `backlogOrder`-volgordenummer en kan op zowel laptop als mobiel van volgorde worden veranderd via het sleep-handvat `⋮⋮` (Pointer Events + desktop drag-and-drop) én via het verplaatsmenu (`↕` → *Helemaal bovenaan* of *Helemaal onderaan* van de huidige weergavelijst via `moveTaskToListEdge`, met behoud van zichtbare volgorde).
  - Elke afgeronde taak (eenmalig én terugkerend) gaat automatisch naar *Daily* (`daily: true`). Binnen de *Daily*-weergave worden afgeronde taken **niet** doorgestreept zodat ze tijdens de daily goed leesbaar blijven.
  - Terugkerende taken tonen een herhaal-icoon met hover/focus-tooltip, behouden hun vaste cadans via `recurrenceBaseDate`, en tonen buiten Daily op een afgeronde dag doorhaling + volgende datum.
- **Mobiele weergave:**
  - Op mobiel wordt de teksttitel *FocusFlow* in de header verborgen: het logo staat rechtsboven in de hoek met links daarvan de projectknoppen.
  - Hoofdsecties gebruiken op mobiel geen dubbel buitenkader met extra padding zodat taakkaarten maximale schermbreedte krijgen. Horizontaal schuiven/wiebelen van de pagina is strikt uitgeschakeld (`overflow-x: clip`, `overscroll-behavior-x: none` en `touch-action: pan-y` op `html`/`body`, met `.ff-scroll-x` uitsluitend op horizontale header-tabs, plus `min-w-0` op grid-secties en `[overflow-wrap:anywhere]` op titels), en ongewenst inzoomen bij snelle tikken of invoervelden wordt voorkomen (`16px` mobiele invoertekst + viewport-lock).
- **iOS Herinneringen synchronisatie:** Aan/uit te zetten per taak (bij aanmaken en bewerken), met statusbadge op de taakkaart, instellingen en iPhone Scriptable/Opdrachten-uitleg vanuit het hamburgermenu. De FocusFlow-terugkoppellink wordt standaard in het officiële **URL-vakje** van Apple Herinneringen geplaatst (via Scriptable `urlUpdates` → Apple Opdrachten *Bewerk herinnering*, zodat notities schoon blijven), met instelbare fallback naar het notitievakje.
- **Feedbackbeheer:** Ondersteunt kopiëren (kopieer-icoon), inline bewerken (potloodje), verwerken/heropenen (vinkje), verwijderen (prullenbakje) en twee tabbladen: *Open & Vandaag* en *Archief* (vóór vandaag verwerkt).
- **Menu, zoeken & weergaven:** Hamburger-icoon links van de weergaven zonder tekst; *Ongedaan maken*, *Logboek* en *iOS Synchronisatie* staan in het dropdown-menu. Weergave *Alle taken* en *Backlog* hebben een inklapbare zoekknop naast de sorteerknop (met persistente sorteervoorkeur).
- **Facturenmodule (alleen bij Verburch):** Uitsluitend zichtbaar wanneer `activeProject === "verburch"`. Ondersteunt standaard factuurregels, verloopdatum, voorbeeldweergave + strikte **1-pagina A4 PDF/print-export**, logo's, en bardienststatussen (`Open`, `Nvt`, `Uitbetaald` waarbij `Nvt` en `Uitbetaald` groen zijn).

## 6. Communicatiestijl
- Communiceer in het Nederlands, helder, gestructureerd en zonder onnodige omwegen.
- Wees eerlijk over onzekerheden of ontbrekende context en gok niet bij onduidelijke state of ontbrekende code.
