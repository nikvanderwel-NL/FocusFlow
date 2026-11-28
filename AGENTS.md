# AGENTS.md — FocusFlow

## 1. Projectoverzicht & Architectuur
- **Applicatie:** FocusFlow — een webapplicatie (React + JSX via Babel, Tailwind CSS, `localStorage` en Firebase/Firestore synchronisatie) voor taakbeheer, dagplanning, feedbackbeheer en projectspecifieke facturen.
- **Projecten en accentkleuren:** Ondersteuning voor *Werk*, *Verburch*, *Persoonlijk* en *Alle*.
- **Modulaire structuur & naamgeving:**
  - Gebruik consequente naamgeving voor FocusFlow (`focusflow-...` / `window.FocusFlow...`) en **vermijd** projectnamen zoals `verburch` in bestandsnamen of globale namespaces.
  - Houd de code overzichtelijk in aparte modules waar dat de structuur en het onderhoud ten goede komt (zoals `index.html` als lichte shell/hoofd-app en aparte modules zoals `focusflow-invoices.js`, `focusflow-tasks.js`, `focusflow-dates-markdown.js` en `focusflow-ui-icons.js`).
  - Zorg bij het opsplitsen in aparte bestanden altijd voor een duidelijke laadvolgorde, expliciete props/callbacks en defensieve verwerking van bestaande data in `localStorage` en Firestore zonder dubbele of botsende sync-loops.

## 2. Verplichte Ontwikkelregels (Altijd Toepassen)
Voordat je code schrijft, aanpast of oplevert, **moet** je deze regels raadplegen en volgen:

1. **Eerst een functioneel voorstel, dan pas code:**
   - Bij elk verzoek om code te genereren of aan te passen presenteer je **eerst** een concreet functioneel voorstel (wat er verandert, hoe het werkt voor de gebruiker, welke bestanden/onderdelen worden geraakt en welke randgevallen worden meegenomen).
   - Vraag expliciet om akkoord **voordat** je code genereert of bestanden wijzigt.
   - Bij zuivere advies- of uitlegvragen pas je nog geen code aan.
   - Wanneer meerdere wijzigingen tegelijk worden genoemd, pak je ze **één voor één / afzonderlijk** op met telkens eerst een voorstel en akkoord, tenzij expliciet anders gevraagd.

2. **Zelfstandig controleren en testen vóór oplevering:**
   - Controleer wijzigingen vóór oplevering grondig op syntax-, transpiler- (JSX/Babel), runtime- en logische fouten, state-updates, `localStorage`/Firestore-synchronisatie en randgevallen.
   - Geef na het doorvoeren van code kort en concreet aan wat je hebt gecontroleerd en getest.

3. **Automatisch committen en pushen na geslaagde controle:**
   - Na het doorvoeren en succesvol controleren/testen van een wijziging mag je de wijzigingen direct lokaal committen en naar GitHub (`origin/main`) pushen, mits alle controles zijn geslaagd en er geen reden is om iets te herzien.

## 3. Vaste Functionele Afspraken in FocusFlow
- **Pop-ups sluiten zonder opslaan:** Modale vensters / pop-ups (zoals taak bewerken, feedback geven, alle feedback en factuur-/instellingen-modals) sluiten **zonder wijzigingen op te slaan** bij het drukken op `Escape` of bij klikken op de achtergrond naast de pop-up. Klikken *binnen* de pop-up sluit deze niet.
- **Taakkaart-acties:** Knoppen in taakkaarten voor Daily, Bewerken en Verwijderen gebruiken iconen: een zonnetje (met duidelijke actieve/ingedrukte staat wanneer als Daily gemarkeerd), een potloodje en een prullenbakje.
- **Feedbackbeheer:** Ondersteuning voor bewerken via een potloodje, verwerken via een vinkje, verwijderen via een prullenbakje, kopiëren van feedbacktekst via een kopieer-icoontje en een apart **Archief**-tabblad voor feedback die vóór vandaag is verwerkt.
- **Menu en weergaven:** De menuknop gebruikt een hamburger-icoon zonder tekst en staat links van de weergaven (op dezelfde regel). *Ongedaan maken* en *Logboek* horen in het dropdown-menu. Naast *Overdue* bestaat de weergave **Alle taken** met zoekfunctionaliteit op zowel titel als notities en inzicht in voltooide taken.
- **Facturenmodule (alleen bij Verburch):** Uitsluitend zichtbaar wanneer het project `verburch` actief is (`activeProject === "verburch"`). Ondersteunt factuurregels (onderwerp, aantal, totaalprijs met automatische totaalberekening), standaardinstellingen, optionele betaallink, en bardienststatussen (`open`, `nvt`, `uitbetaald`) waarbij `nvt` en `uitbetaald` als compleet gelden en **groen** worden weergegeven.

## 4. Communicatiestijl
- Communiceer in het Nederlands, helder, gestructureerd en zonder onnodige omwegen.
- Wees eerlijk over onzekerheden of ontbrekende context en gok niet bij onduidelijke state of ontbrekende code.
