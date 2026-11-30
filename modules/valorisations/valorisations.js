/* Onglet Valorisations : module de la plateforme (page assemblée par etl/site.py, derrière la coquille) ou page de
   développement servie par etl/valorisation/serveur_dev.py (configuration « va-config » dans la page).
   Dans la plateforme : la coquille a vérifié la connexion et le rôle (mes_modules, double authentification) ; chaque
   appel au serveur de calcul porte le jeton de session Supabase du moment (Authorization: Bearer), que le serveur
   vérifie à nouveau (signature, rôle demandé à la base). Aucun email ni identifiant saisi n'est jamais cru.
   Tout texte venu du serveur (noms, extraits de documents, messages) passe par textContent : jamais interprété comme
   du HTML. Aucune intégration n'est simulée ici : la page affiche l'état rendu par le serveur et ses refus tels quels. */
(async () => {
  "use strict";
  const configDev = document.getElementById("va-config");
  let P = null, cfg;
  if (configDev) {
    cfg = JSON.parse(configDev.textContent);
  } else {
    try { P = await window.plateforme.pret; } catch { return; }      // refus : la coquille l'a affiché
    const api = (window.plateforme.conf || {}).serveur;   // origine du serveur de calcul (site.env)
    cfg = {api: api ? api.replace(/\/+$/, "") + "/api" : null, acces: "plateforme", demo: false, essai: false, membre: ""};
  }
  const $ = id => document.getElementById(id);
  const SCENARIOS = [["bas", "Bas"], ["central", "Central"], ["haut", "Haut"]];
  const NOMS_INTEGRATIONS = {claude: "Extraction Claude", drive: "Google Drive", recalcul: "Recalcul du modèle",
                             pdf: "Rapport PDF", stockage: "Stockage des documents"};
  // unités de saisie : celles de etl/valorisation/unites.py (le serveur refuse toute autre) ; l'unité du champ du modèle
  // est toujours ajoutée à la liste (remplirUnites), pour qu'aucun champ ne soit impossible à saisir
  const UNITES = ["MWc", "kWc", "MW", "MWh", "h/an", "kWh/kWc/an", "€/MWh", "€/kWh", "c€/kWh", "%", "%/an", "fraction",
                  "k€", "€", "M€", "€/an", "k€/an", "ans", "mois", "€/kWc", "€/kWc/an", "k€/MWc", "texte", "date", "nombre"];
  let projet = null, etatGeneral = null;

  function el(tag, cls, texte) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (texte !== undefined && texte !== null) n.textContent = String(texte);
    return n;
  }
  function bouton(texte, action, cls = "btn small") {
    const b = el("button", cls, texte);
    b.type = "button";
    b.addEventListener("click", action);
    return b;
  }
  function message(id, texte, erreur = false) {
    const m = $(id);
    m.textContent = texte || "";
    m.className = "va-msg" + (erreur ? " erreur" : "");
  }

  // identité : démonstration fictive locale -> compte de développement ; sinon jeton de session (fourni par la coquille
  // de la plateforme en production ; collé ici en développement), vérifié par le serveur et la base
  async function identite() {
    if (cfg.acces === "plateforme") {                      // jeton de la session en cours (rafraîchi par supabase-js)
      let session = null;
      try { ({data: {session}} = await P.sb.auth.getSession()); } catch {}
      return session && session.access_token ? {"Authorization": "Bearer " + session.access_token} : {};
    }
    if (cfg.acces === "demo") return {"X-Valo-Membre": $("va-membre").value.trim()};
    return $("va-membre").value.trim() ? {"Authorization": "Bearer " + $("va-membre").value.trim()} : {};
  }
  async function api(methode, chemin, corps, entetes = {}) {
    if (!cfg.api) return {ok: false, statut: 0, donnees: {erreur: "serveur de calcul non configuré"}};
    const init = {method: methode, credentials: "omit", cache: "no-store", redirect: "error",
                  headers: {...(await identite()), ...entetes}};
    if (corps instanceof Blob || corps instanceof ArrayBuffer) init.body = corps;
    else if (corps !== undefined) { init.body = JSON.stringify(corps); init.headers["Content-Type"] = "application/json"; }
    let rep, donnees = null;
    try { rep = await fetch(cfg.api + chemin, init); } catch { return {ok: false, statut: 0, donnees: {erreur: "serveur injoignable"}}; }
    try { donnees = await rep.json(); } catch { donnees = null; }
    return {ok: rep.ok, statut: rep.status, donnees};
  }
  const erreurDe = r => (r.donnees && typeof r.donnees.erreur === "string" ? r.donnees.erreur : `réponse ${r.statut}`) +
    (r.donnees && r.donnees.details && r.donnees.details.manquants ? ` : ${r.donnees.details.manquants.join(", ")}` : "");

  // ------------------------------------------------------------------ état général
  async function chargerEtat() {
    const r = await api("GET", "/etat");
    if (!r.ok) {
      message("va-msg", erreurDe(r), true);
      message("vn-msg", erreurDe(r), true);
      return;
    }
    etatGeneral = r.donnees;
    $("va-demo").hidden = !etatGeneral.demo;
    $("va-essai").hidden = !etatGeneral.essai;
    const ul = $("va-etats");
    ul.textContent = "";
    for (const [cle, e] of Object.entries(etatGeneral.integrations)) {
      const li = el("li", e.etat, `${NOMS_INTEGRATIONS[cle] || cle} : ${e.etat === "pret" ? "prêt" : e.etat === "desactive" ? "désactivé" : e.etat === "non_durable" ? "non durable (développement)" : e.etat === "local_prive" ? "local privé (sans copie distante)" : e.etat === "non_configure" ? "non configuré" : e.etat}`);
      li.title = e.raison;
      ul.appendChild(li);
    }
    const m = etatGeneral.modele;
    $("va-modele").textContent = `Modèle : ${m.nom || "?"} ; correspondance des cellules : ${m.statut_correspondance}` +
      (m.disponible ? "" : " ; fichier modèle non chargé sur ce serveur") + (m.erreur ? ` (${m.erreur})` : "") + ".";
    $("va-gabarit").hidden = m.disponible || !m.restaurable;
    const pe = etatGeneral.persistance || {etat: "memoire", ecartes: []};
    $("va-persistance").textContent = (pe.etat === "locale"
      ? "Projets enregistrés dans un dossier privé du serveur (repris au redémarrage)."
      : "Projets en mémoire seulement : perdus à l'arrêt du serveur.") +
      (pe.ecartes.length ? ` ${pe.ecartes.length} projet(s) illisible(s) ou altéré(s) écarté(s) : ` +
                           pe.ecartes.map(x => `${x.id} (${x.raison})`).join(" ; ") : "");
    $("va-persistance").className = "va-aide" + (pe.ecartes.length ? " va-alerte" : "");
    const c = etatGeneral.integrations.claude;
    $("va-extraire").disabled = c.etat !== "pret";
    $("va-extraire-etat").textContent = c.etat === "pret" ? "" : `Indisponible : ${c.raison}.`;
    const choix = $("va-p-choix"), avant = choix.value;
    choix.textContent = "";
    choix.appendChild(el("option", null, "Choisir un projet")).value = "";
    for (const p of etatGeneral.projets) { const o = el("option", null, p.nom); o.value = p.id; choix.appendChild(o); }
    choix.value = projet ? projet.id : avant;
    initValos();
  }

  // ------------------------------------------------------------------ projet
  function afficher(p) {
    projet = p;
    $("va-projet").hidden = !p;
    if (!p) return;
    if (p.avertissement) message("va-msg", p.avertissement, true);
    const docs = $("va-docs");
    docs.textContent = "";
    for (const d of p.documents) docs.appendChild(el("li", null, `${d.nom} (${Math.ceil(d.taille / 1024)} Ko, ${d.format})`));
    afficherDonnees(p);
    afficherTableaux(p);
    afficherHypotheses(p);
    afficherGeneration(p);
    message("va-d-msg", p.drive ? `Dossier lié : ${p.drive.dossier_id} (par ${p.drive.lie_par}, ${p.drive.verifie ? "vérifié" : "non vérifié"}).` : "");
    const reglage = p.reglages_note || {};                 // lecture de la dette enregistrée pour CE projet
    $("va-financement").value = reglage.financement || "dette_reprise";
    $("va-financement-just").value = reglage.justification || "";
  }

  function afficherTableaux(p) {
    const tableaux = p.mapping.tableaux || [], zone = $("va-tableaux");
    $("va-s-tableaux").hidden = !tableaux.length;
    zone.textContent = "";
    for (const t of tableaux) {
      const saisi = (p.tableaux || {})[t.cle];
      const cols = t.colonnes.map(c => `${c.cle}${c.unite !== "texte" ? ` (${c.unite})` : ""}${c.obligatoire ? " *" : ""}`);
      zone.appendChild(el("h3", null, `${t.libelle} : ${saisi ? saisi.lignes.length : 0} / ${t.lignes_max} lignes` +
                                         (saisi ? ` (par ${saisi.par})` : "")));
      zone.appendChild(el("p", "va-aide", `${t.feuille}, lignes ${t.premiere_ligne} à ${t.premiere_ligne + t.lignes_max - 1} ; en-tête : ${cols.join(" ; ")}`));
      const src = el("input", "va-tab-source");
      src.placeholder = "Source des valeurs (document, page, hypothèse documentée…)";
      src.dataset.cle = t.cle;
      src.value = saisi && saisi.source ? saisi.source : "";
      zone.appendChild(src);
      const hy = el("input", "va-tab-hyp");                  // vide par défaut : rien n'est coché à la place du membre
      hy.placeholder = "Valeurs posées en HYPOTHÈSE de test, non confirmées (ligne.colonne, ex. 1.cca_tiers, 1.tresorerie)";
      hy.dataset.cle = t.cle;
      hy.value = saisi && saisi.hypotheses ? saisi.hypotheses.map(h => `${h.ligne}.${h.colonne}`).join(", ") : "";
      zone.appendChild(hy);
      if (saisi && saisi.hypotheses && saisi.hypotheses.length)
        zone.appendChild(el("p", "va-hyp-test", `${saisi.hypotheses.length} valeur(s) en hypothèse de test non confirmée : ` +
          saisi.hypotheses.map(h => `ligne ${h.ligne}, ${h.colonne} = ${h.valeur}`).join(" ; ") + " — documents NON VALIDÉS tant qu'elles restent."));
      const zt = el("textarea", "va-tab-saisie");
      zt.rows = 6;
      zt.dataset.cle = t.cle;
      zt.value = saisi ? saisi.lignes.map(l => t.colonnes.map(c => l[c.cle] ?? "").join(";")).join("\n") : "";
      zone.appendChild(zt);
      const b = el("button", "btn small", "Enregistrer les lignes");
      b.type = "button";
      b.addEventListener("click", () => enregistrerTableau(t, zt.value, src.value, hy.value));
      zone.appendChild(el("div", "va-ligne")).appendChild(b);
    }
  }
  async function enregistrerTableau(t, texte, source = "", hypTexte = "") {
    const lignes = [];
    for (const [i, brut] of texte.split(/\r?\n/).entries()) {
      if (!brut.trim()) continue;
      let cases = brut.split(";").map(x => x.trim());
      const derniere = t.colonnes[t.colonnes.length - 1];
      if (cases.length > t.colonnes.length && derniere.type === "texte")    // la dernière colonne (texte) peut contenir des « ; »
        cases = [...cases.slice(0, t.colonnes.length - 1), cases.slice(t.colonnes.length - 1).join(" ; ")];
      if (cases.length > t.colonnes.length) return message("va-msg", `${t.libelle}, ligne ${i + 1} : ${cases.length} colonnes pour ${t.colonnes.length}.`, true);
      const l = {};
      for (const [j, c] of t.colonnes.entries()) {
        const v = cases[j] ?? "";
        if (v === "") continue;
        l[c.cle] = c.type === "nombre" ? Number(v.replace(/\s/g, "").replace(",", ".")) : v;
        if (c.type === "nombre" && !Number.isFinite(l[c.cle])) return message("va-msg", `${t.libelle}, ligne ${i + 1} : « ${c.cle} » nombre attendu.`, true);
      }
      lignes.push(l);
    }
    const hypotheses = hypTexte.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
    const r = await api("POST", `/projets/${projet.id}/tableaux`, {cle: t.cle, lignes, source, hypotheses});
    if (!r.ok) return message("va-msg", erreurDe(r), true);
    message("va-msg", `${t.libelle} : ${lignes.length} ligne(s) enregistrée(s).`);
    afficher(r.donnees);
  }

  function afficherDonnees(p) {
    const corps = $("va-donnees");
    corps.textContent = "";
    for (const d of p.donnees) {
      const tr = el("tr");
      tr.appendChild(el("td", null, d.cle));
      tr.appendChild(el("td", null, `${d.valeur} ${d.unite}` + (d.proposition ? ` (proposé : ${d.proposition.valeur} ${d.proposition.unite})` : "")));
      const src = el("td", "va-source");
      if (d.source && d.source.document) {
        const doc = p.documents.find(x => x.id === d.source.document);
        src.appendChild(el("div", null, `${doc ? doc.nom : d.source.document}${d.source.page ? `, p. ${d.source.page}` : ""}`));
        if (d.source.extrait) src.appendChild(el("div", null, `« ${d.source.extrait} »`));
        if (!d.source.verifiee && d.origine === "extraction") src.appendChild(el("div", "va-alerte", "extrait non vérifié automatiquement"));
      } else src.textContent = d.origine === "saisie" ? "saisie manuelle" : "aucune";
      tr.appendChild(src);
      tr.appendChild(el("td", null, d.origine === "extraction" ? `${Math.round(d.confiance * 100)} %` : "—"));
      const st = el("td");
      st.appendChild(el("span", "va-statut " + d.statut, {propose: "proposé", valide: "validé", corrige: "corrigé", rejete: "rejeté"}[d.statut] || d.statut));
      if (d.valide_par) st.appendChild(el("div", "va-source", d.valide_par));
      tr.appendChild(st);
      const act = el("td");
      if (d.statut === "propose") {
        act.appendChild(bouton("Valider", () => agirDonnee({action: "valider", cle: d.cle})));
        act.appendChild(bouton("Rejeter", () => agirDonnee({action: "rejeter", cle: d.cle})));
      }
      tr.appendChild(act);
      corps.appendChild(tr);
    }
    const champs = p.mapping.champs || [];
    const valides = new Set(p.donnees.filter(d => d.statut === "valide" || d.statut === "corrige").map(d => d.cle));
    // données propres au projet (sans valeur par défaut du modèle) : à valider ici ; les autres hypothèses obligatoires
    // sont reprises du modèle à l'étape 3 (signalées « à revoir »)
    const manquants = champs.filter(c => c.obligatoire && c.defaut !== "modele" && !valides.has(c.cle)).map(c => c.libelle || c.cle);
    const duModele = champs.filter(c => c.obligatoire && c.defaut === "modele" && !valides.has(c.cle)).length;
    $("va-manquants").className = "va-manquants" + (champs.length && !manquants.length ? " complet" : "");
    $("va-manquants").textContent = !champs.length
      ? "Aucun champ : la correspondance des cellules du modèle n'est pas établie (remplissage impossible)."
      : (manquants.length ? `Données du projet obligatoires sans valeur validée : ${manquants.join(", ")}.`
                          : "Toutes les données obligatoires du projet sont validées.") +
        (duModele ? ` ${duModele} hypothèse(s) obligatoire(s) reprise(s) du modèle à l'étape 3, à revoir.` : "");
    const sel = $("va-s-cle"), avant = sel.value;
    sel.textContent = "";
    for (const c of champs) { const o = el("option", null, c.libelle || c.cle); o.value = c.cle; sel.appendChild(o); }
    if (avant) sel.value = avant;
    remplirUnites();
  }
  function remplirUnites() {
    const c = (projet && projet.mapping.champs || []).find(x => x.cle === $("va-s-cle").value);
    const u = $("va-s-unite");
    u.textContent = "";
    for (const x of (c && !UNITES.includes(c.unite) ? [...UNITES, c.unite] : UNITES)) {
      const o = el("option", null, x); o.value = x; u.appendChild(o);
    }
    if (c) u.value = c.unite;
  }
  async function agirDonnee(corps) {
    const r = await api("POST", `/projets/${projet.id}/donnees`, corps);
    if (!r.ok) return message("va-msg", erreurDe(r), true);
    message("va-msg", "");
    afficher(r.donnees);
  }

  function afficherHypotheses(p) {
    const corps = $("va-hyp");
    corps.textContent = "";
    if (!p.hypotheses) {
      corps.appendChild(el("tr")).appendChild(el("td", "va-aide", "Pas encore préremplies.")).colSpan = 5;
      return;
    }
    for (const c of p.mapping.champs || []) {
      const tr = el("tr");
      tr.appendChild(el("td", null, (c.libelle || c.cle) + (c.par_scenario ? "" : " (commune)") + (c.obligatoire ? " *" : "")));
      for (const [s, nomS] of SCENARIOS) {
        const td = el("td");
        const h = p.hypotheses[s][c.cle];
        const i = el("input");
        i.value = h.valeur === null ? "" : h.valeur;
        i.setAttribute("aria-label", `${c.libelle || c.cle}, scénario ${nomS}`);
        i.dataset.cle = c.cle; i.dataset.scenario = s;
        i.addEventListener("change", () => ajuster(s, c, i.value));
        td.appendChild(i);
        if (h.origine === "a_saisir") td.appendChild(el("div", "va-alerte", "à saisir"));
        else if (h.origine === "modele") td.appendChild(el("div", "va-aide", "valeur du modèle, à revoir"));
        else if (String(h.origine || "").startsWith("ajuste:")) td.appendChild(el("div", "va-aide", "ajustée"));
        tr.appendChild(td);
      }
      tr.appendChild(el("td", null, c.unite));
      corps.appendChild(tr);
    }
  }
  async function ajuster(scenario, champ, brut) {
    const valeur = champ.type === "nombre" ? Number(String(brut).replace(",", ".")) : String(brut);
    if (champ.type === "nombre" && (brut === "" || !Number.isFinite(valeur))) return message("va-msg", `${champ.libelle} : nombre attendu.`, true);
    const r = await api("POST", `/projets/${projet.id}/hypotheses`, {scenario, cle: champ.cle, valeur, unite: champ.unite});
    if (!r.ok) return message("va-msg", erreurDe(r), true);
    message("va-msg", `${champ.libelle} (${champ.par_scenario ? scenario : "tous les scénarios"}) enregistré.`);
    afficher(r.donnees);
  }

  function afficherGeneration(p) {
    const zone = $("va-resultats");
    zone.textContent = "";
    const g = p.generation;
    if (!g) return;
    const ETATS = {fait: "fait", erreurs_excel: "fait, avec des formules en erreur", echec: "en échec", non_demande: "non demandé"};
    zone.appendChild(el("p", g.recalcul.etat === "fait" ? null : "va-alerte",
      `Recalcul (${g.recalcul.moteur || "—"}, ${g.recalcul.formules_controlees ?? 0} formules contrôlées) : ` +
      `${ETATS[g.recalcul.etat] || g.recalcul.etat}${g.recalcul.erreur ? ` (${g.recalcul.erreur})` : ""} ; ` +
      `PDF : ${ETATS[g.pdf.etat] || g.pdf.etat}${g.pdf.erreur ? ` (${g.pdf.erreur})` : ""} ; ` +
      `scénarios : ${g.mode_scenarios === "natif" ? "natifs du modèle (un classeur)" : "un classeur par scénario"}.`));
    if (g.statut_documents) {
      zone.appendChild(el("p", g.statut_documents.valide ? "va-complet" : "va-alerte",
        g.statut_documents.valide ? "Documents validés." :
          `Documents de travail NON VALIDÉS (mention sur chaque page et dans les noms de fichiers) : ${g.statut_documents.raisons.join(" ; ")}.`));
    }
    if (g.note && g.note.etat !== "non_prevue") {
      const NOTE = {faite: "faite", non_faite: "non faite", echec: "en échec"};
      zone.appendChild(el("p", g.note.etat === "faite" && !g.note.a_chiffrer ? null : "va-alerte",
        `Note de valorisation à la charte : ${NOTE[g.note.etat] || g.note.etat}` +
        (g.note.erreur ? ` (${g.note.erreur})` : "") +
        (g.note.etat === "faite" ? ` ; ${g.note.a_chiffrer} espace(s) réservé(s) « [à chiffrer] » à compléter.` : ".")));
    }
    if (g.resultats) {
      const t = el("table", "va-table");
      const tete = t.appendChild(el("thead")).appendChild(el("tr"));
      for (const x of ["Résultat", "Bas", "Central", "Haut", "Unité"]) tete.appendChild(el("th", null, x));
      const tb = t.appendChild(el("tbody"));
      for (const r of p.mapping.resultats || []) {
        const tr = tb.appendChild(el("tr"));
        tr.appendChild(el("td", null, r.libelle || r.cle));
        for (const [s] of SCENARIOS) {
          const v = g.resultats[s][r.cle];
          const erreur = v === null && (g.recalcul.erreurs_excel || {})[s];
          tr.appendChild(el("td", erreur ? "va-alerte" : null, typeof v === "number" ?
            v.toLocaleString("fr-FR", {maximumFractionDigits: 1}) : erreur ? "scénario en erreur" : v == null ? "—" : String(v)));
        }
        tr.appendChild(el("td", null, r.unite));
      }
      zone.appendChild(t);
      zone.appendChild(el("p", "va-aide", "Valeurs recalculées par LibreOffice sur une copie ; Excel recalcule les fichiers livrés à l'ouverture."));
    }
    const ul = zone.appendChild(el("ul"));
    for (const nom of g.fichiers) {
      const a = el("a", null, nom);
      a.href = "#";
      a.addEventListener("click", ev => { ev.preventDefault(); telecharger(nom); });
      ul.appendChild(el("li")).appendChild(a);
    }
    if (g.limites.length) {
      zone.appendChild(el("p", null, "Limites :"));
      const ll = zone.appendChild(el("ul"));
      for (const x of g.limites) ll.appendChild(el("li", "va-alerte", x));
    }
  }
  async function telecharger(nom) {
    let rep;
    try {
      rep = await fetch(`${cfg.api}/projets/${projet.id}/fichiers/${encodeURIComponent(nom)}`,
                        {headers: await identite(), cache: "no-store", credentials: "omit", redirect: "error"});
    } catch { return message("va-msg", "serveur injoignable", true); }
    if (!rep.ok) return message("va-msg", `téléchargement refusé (${rep.status})`, true);
    if (P) return P.telecharger(nom, await rep.blob());
    const url = URL.createObjectURL(await rep.blob());
    const a = el("a");
    a.href = url; a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // ================================================================== fiches valo (dossier Drive -> fiche valo)
  // Tout texte venu du serveur (noms de dossiers, extraits de documents, résumés) passe par textContent (el()).
  const DIM_TEXTE = new Set(["texte", "date"]);
  const STATUTS_VALO = {lecture: "Lecture du dossier par Claude…", echec_lecture: "Lecture en échec",
                        a_valider: "À valider", validee: "Validée"};
  const STATUTS_LIGNE = {propose: "proposé", valide: "validé", corrige: "corrigé", rejete: "rejeté", saisie: "saisi"};
  let champsFiche = [], valoOuverte = null, minuteur = null, valosActives = false;

  const dateFr = iso => { const d = new Date(iso); return isNaN(d) ? String(iso || "") :
    d.toLocaleString("fr-FR", {dateStyle: "short", timeStyle: "short"}); };
  const pourcent = f => (typeof f === "number" ? (f * 100).toLocaleString("fr-FR", {maximumFractionDigits: 2}) : "?") + " %";
  const montant = v => typeof v === "number" ? v.toLocaleString("fr-FR", {maximumFractionDigits: 0}) + " €" : "—";
  const valeurTexte = (v, u) => `${typeof v === "number" ? v.toLocaleString("fr-FR", {maximumFractionDigits: 6}) : v}` +
    (u && u !== "texte" && u !== "date" ? ` ${u}` : "");

  function blocPrix(prix, tri, grand) {
    const z = el("div", "vf-prix-bloc" + (grand ? " grand" : ""));
    const attente = !prix || prix.etat === "en_attente_modele";
    const ligne = (libelle, valeur) => {
      const d = z.appendChild(el("div", "vf-prix-ligne"));
      d.appendChild(el("span", "vf-prix-lib", libelle));
      d.appendChild(el("span", "vf-prix-val" + (attente ? " attente" : ""), attente ? "en attente du modèle maître" : valeur));
    };
    ligne("Prix des titres", montant(prix && prix.titres));
    ligne(`Prix max acheteur (TRI ${pourcent(tri)})`, montant(prix && prix.max_acheteur));
    ligne("Fourchette Bas / Central / Haut", attente ? "" :
      `${montant(prix.bas)} / ${montant(prix.central)} / ${montant(prix.haut)}`);
    return z;
  }

  async function chargerDossiers() {
    const q = $("vn-recherche").value.trim();
    message("vn-msg", "Lecture de la liste des dossiers…");
    const r = await api("GET", "/drive/projets" + (q ? `?q=${encodeURIComponent(q)}` : ""));
    const ul = $("vn-dossiers");
    ul.textContent = "";
    if (!r.ok) return message("vn-msg", `Liste des dossiers indisponible : ${erreurDe(r)}`, true);
    const n = r.donnees.projets.length;
    message("vn-msg", `${n} dossier(s) dans « ${r.donnees.dossier_projets.nom} »${q ? ` pour « ${q} »` : ""}.`);
    for (const d of r.donnees.projets) {
      const li = ul.appendChild(el("li", "vn-dossier"));
      li.appendChild(el("span", "vn-nom", d.nom));
      if (d.modifie_le) li.appendChild(el("span", "va-aide", ` modifié le ${dateFr(d.modifie_le)}`));
      li.appendChild(bouton("Valoriser", e => valoriser(d.id, e.currentTarget)));
    }
  }

  // une seule demande à la fois depuis cette page (double clic, deux boutons) ; le serveur, lui, n'accepte qu'une
  // lecture de dossier à la fois et répond 409 pendant une lecture
  let valorisationEnvoyee = false;
  async function valoriser(dossierId, b) {
    if (valorisationEnvoyee) return;
    valorisationEnvoyee = true;
    if (b) b.disabled = true;
    let r;
    try { r = await api("POST", "/valos", {dossier_id: dossierId}); }
    finally { valorisationEnvoyee = false; if (b) b.disabled = false; }
    if (r.statut === 409) {
      const texte = `Valorisation non lancée : ${erreurDe(r)}.`;
      message("vn-msg", texte, true);
      if (valoOuverte) message("vf-msg", texte, true);
      return;
    }
    if (!r.ok) return message("vn-msg", `Valorisation non lancée : ${erreurDe(r)}`, true);
    message("vn-msg", `Valorisation V${r.donnees.numero} de « ${r.donnees.dossier.nom} » créée : lecture du dossier lancée.`);
    await chargerHistorique();
    ouvrirValo(r.donnees);
  }

  async function chargerHistorique() {
    const filtre = $("vh-filtre").value;
    const r = await api("GET", "/valos" + (filtre ? `?dossier=${encodeURIComponent(filtre)}` : ""));
    const zone = $("vh-cartes");
    zone.textContent = "";
    if (!r.ok) return message("vh-msg", `Historique indisponible : ${erreurDe(r)}`, true);
    champsFiche = r.donnees.champs || champsFiche;
    const valos = r.donnees.valos;
    message("vh-msg", (valos.length ? "" : "Aucune valorisation pour le moment.") +
      ((r.donnees.ecartes || []).length ? ` ${r.donnees.ecartes.length} valo(s) illisible(s) écartée(s) (à examiner).` : ""),
      (r.donnees.ecartes || []).length > 0);
    if (!filtre) {                                   // options du filtre : dossiers présents dans l'historique
      const sel = $("vh-filtre"), vus = new Map();
      for (const v of valos) vus.set(v.dossier.id, v.dossier.nom);
      sel.textContent = "";
      sel.appendChild(el("option", null, "Tous les dossiers")).value = "";
      for (const [id, nom] of [...vus].sort((a, b) => a[1].localeCompare(b[1], "fr"))) {
        const o = el("option", null, nom); o.value = id; sel.appendChild(o);
      }
    }
    for (const v of valos) {
      const c = zone.appendChild(el("button", "vh-carte " + v.statut));
      c.type = "button";
      c.dataset.valo = v.id;
      c.appendChild(el("span", "vh-titre", `${v.dossier.nom} — V${v.numero}`));
      c.appendChild(el("span", "vh-meta", `${dateFr(v.cree_le)} · ${v.cree_par} · ${STATUTS_VALO[v.statut] || v.statut}` +
        (v.nb_a_valider ? ` · ${v.nb_a_valider} donnée(s) à valider` : "")));
      c.appendChild(blocPrix(v.prix, v.tri_cible, true));
      c.addEventListener("click", () => ouvrirValo({id: v.id}));
    }
  }

  function arreterSuivi() { if (minuteur) { clearTimeout(minuteur); minuteur = null; } }

  async function ouvrirValo(v) {
    arreterSuivi();
    valoOuverte = v.id;
    $("vf").hidden = false;
    message("vf-msg", "");
    if (!v.statut) {
      const r = await api("GET", `/valos/${v.id}`);
      if (!r.ok) return message("vf-msg", erreurDe(r), true);
      v = r.donnees;
    }
    afficherValo(v);
    $("vf").scrollIntoView({block: "start"});
  }
  function fermerValo() {
    arreterSuivi();
    valoOuverte = null;
    $("vf").hidden = true;
  }
  function suivre(vid) {                             // rafraîchissement toutes les 3 s pendant la lecture
    arreterSuivi();
    minuteur = setTimeout(async () => {
      minuteur = null;
      if (valoOuverte !== vid) return;
      const r = await api("GET", `/valos/${vid}`);
      if (valoOuverte !== vid) return;
      if (!r.ok) { message("vf-msg", erreurDe(r), true); return suivre(vid); }
      afficherValo(r.donnees);
      if (r.donnees.statut !== "lecture") chargerHistorique();
    }, 3000);
  }

  function celluleSource(x) {
    const td = el("td", "va-source");
    const s = x.source || {};
    if (s.saisie) {
      td.appendChild(el("div", null, `${s.texte === "correction de la valeur proposée" ? "correction" : "saisie"} par ${s.saisie}`));
      if (s.texte && s.texte !== "correction de la valeur proposée") td.appendChild(el("div", null, s.texte));
      if (s.origine && s.origine.document) td.appendChild(el("div", null, `proposition d'origine : ${s.origine.chemin || s.origine.nom || s.origine.document}`));
    } else if (s.document) {
      td.appendChild(el("div", "vf-chemin", s.chemin || s.nom || s.document));
      const ou = [s.page ? `p. ${s.page}` : "", s.cellule ? `cellule ${s.cellule}` : ""].filter(Boolean).join(", ");
      if (ou) td.appendChild(el("div", null, ou));
      if (s.extrait) td.appendChild(el("q", "vf-extrait", s.extrait));
      if (!s.verifiee) td.appendChild(el("div", "va-alerte", "source non vérifiée"));
    } else {
      td.appendChild(el("div", "va-alerte", "aucune source : donnée non vérifiée"));
    }
    for (const n of x.notes || []) td.appendChild(el("div", "va-alerte", n));
    if ((x.alternatives || []).length) {
      td.appendChild(el("div", "va-alerte", "Autres valeurs dans le dossier :"));
      for (const a of x.alternatives)
        td.appendChild(el("div", null, `${valeurTexte(a.valeur, a.unite)} (${(a.source && (a.source.chemin || a.source.nom)) || "?"}` +
          `${a.source && a.source.page ? `, p. ${a.source.page}` : ""}${a.source && a.source.cellule ? `, ${a.source.cellule}` : ""})`));
    }
    return td;
  }

  function selectUnites(choisie) {
    const u = el("select");
    for (const x of UNITES.includes(choisie) || !choisie ? UNITES : [...UNITES, choisie]) {
      const o = el("option", null, x); o.value = x; u.appendChild(o);
    }
    if (choisie) u.value = choisie;
    return u;
  }
  function lireValeur(brut, unite) {
    brut = String(brut).trim();
    if (!brut) return {erreur: "valeur attendue"};
    if (DIM_TEXTE.has(unite)) return {valeur: brut};
    const n = Number(brut.replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(n) ? {valeur: n} : {erreur: "nombre attendu"};
  }

  function ligneDonnee(v, x) {
    const tr = el("tr");
    tr.dataset.cle = x.cle;
    tr.appendChild(el("td", null, x.libelle || x.cle));
    const val = el("td", null, valeurTexte(x.valeur, x.unite));
    if (x.proposition) val.appendChild(el("div", "va-source", `proposé : ${valeurTexte(x.proposition.valeur, x.proposition.unite)}`));
    tr.appendChild(val);
    tr.appendChild(celluleSource(x));
    tr.appendChild(el("td", null, typeof x.confiance === "number" ? `${Math.round(x.confiance * 100)} %` : "—"));
    const st = el("td");
    st.appendChild(el("span", "va-statut " + x.statut, STATUTS_LIGNE[x.statut] || x.statut));
    if (x.valide_par) st.appendChild(el("div", "va-source", x.valide_par));
    tr.appendChild(st);
    const act = el("td", "vf-actions");
    if (v.statut !== "lecture") {
      if (x.statut === "propose" || x.statut === "rejete")
        act.appendChild(bouton("Valider", () => agirValo(v.id, {action: "valider", cle: x.cle})));
      act.appendChild(bouton("Corriger", () => {
        act.textContent = "";
        const i = el("input"); i.value = x.valeur; i.setAttribute("aria-label", `Valeur corrigée de ${x.libelle || x.cle}`);
        const u = selectUnites(x.unite); u.setAttribute("aria-label", "Unité");
        act.append(i, u, bouton("OK", () => {
          const lu = lireValeur(i.value, u.value);
          if (lu.erreur) return message("vf-msg", `${x.libelle || x.cle} : ${lu.erreur}.`, true);
          agirValo(v.id, {action: "corriger", cle: x.cle, valeur: lu.valeur, unite: u.value});
        }), bouton("Annuler", () => afficherValo(v)));
        i.focus();
      }));
      if (x.statut !== "rejete") act.appendChild(bouton("Rejeter", () => agirValo(v.id, {action: "rejeter", cle: x.cle})));
    }
    tr.appendChild(act);
    return tr;
  }

  function afficherValo(v) {
    $("vf-titre").textContent = `${v.dossier.nom} — V${v.numero}`;
    $("vf-meta").textContent = `Créée le ${dateFr(v.cree_le)} par ${v.cree_par} · ${STATUTS_VALO[v.statut] || v.statut}`;
    const lien = String(v.dossier.lien || "");             // lien construit par le serveur (aucune adresse en dur)
    let u = null;
    try { u = new URL(lien); } catch {}
    $("vf-drive").hidden = !(u && u.protocol === "https:" && u.hostname === "drive.google.com");
    if (!$("vf-drive").hidden) $("vf-drive").href = lien;
    const lec = $("vf-lecture"), l = v.lecture || {};
    lec.textContent = "";
    lec.className = "vf-lecture " + v.statut;
    if (v.statut === "lecture") {
      lec.appendChild(el("p", "vf-en-cours", "Lecture du dossier par Claude… (actualisation automatique toutes les 3 s)"));
      suivre(v.id);
    } else if (v.statut === "echec_lecture") {
      lec.appendChild(el("p", "va-msg erreur", l.erreur || "Lecture du dossier en échec."));
      lec.appendChild(bouton("Relancer la lecture", e => valoriser(v.dossier.id, e.currentTarget), "btn primary small"));
      lec.appendChild(el("span", "va-aide", " (crée une nouvelle valorisation du même dossier)"));
    } else if (l.fin) {
      lec.appendChild(el("p", "va-aide", `Dossier lu le ${dateFr(l.fin)} : ${(l.documents || []).filter(d => d.lu).length} ` +
        `document(s) lu(s) sur ${(l.documents || []).length}, ${l.appels || 0} appel(s) à Claude.`));
    }
    afficherModeleValo(v);
    const prix = $("vf-prix");
    prix.textContent = "";
    prix.appendChild(blocPrix(v.prix, v.tri_cible, true));
    if (v.prix && v.prix.raison && v.prix.etat === "en_attente_modele") prix.appendChild(el("p", "va-aide", `Prix non calculés : ${v.prix.raison}.`));
    if (document.activeElement !== $("vf-tri"))
      $("vf-tri").value = typeof v.tri_cible === "number" ? String(+(v.tri_cible * 100).toFixed(4)).replace(".", ",") : "";
    $("vf-tri").disabled = v.statut === "lecture";
    $("vf-resume").textContent = v.resume || (v.statut === "lecture" ? "" : "Aucun résumé.");
    const projetTb = $("vf-projet"), hypTb = $("vf-hypotheses");
    projetTb.textContent = ""; hypTb.textContent = "";
    for (const x of v.donnees || []) (x.groupe === "projet" ? projetTb : hypTb).appendChild(ligneDonnee(v, x));
    for (const x of v.autres || []) hypTb.appendChild(ligneDonnee(v, x));
    for (const [tb, nom] of [[projetTb, "donnée du projet"], [hypTb, "hypothèse"]])
      if (!tb.children.length) tb.appendChild(el("tr")).appendChild(el("td", "va-aide", `Aucune ${nom} pour le moment.`)).colSpan = 6;
    const manquants = (l.manquants || []).map(c => (champsFiche.find(x => x.cle === c) || {}).libelle || c);
    $("vf-manquants").textContent = manquants.length && v.statut !== "lecture" ? `Non trouvées dans le dossier : ${manquants.join(", ")}.` : "";
    const pts = $("vf-points");
    pts.textContent = "";
    for (const p of v.points_attention || []) pts.appendChild(el("li", "va-alerte", p));
    if (!pts.children.length) pts.appendChild(el("li", "va-aide", "Aucun."));
    const docs = $("vf-documents");
    docs.textContent = "";
    for (const d of l.documents || [])
      docs.appendChild(el("li", d.lu ? null : "va-alerte", d.lu ? `${d.chemin} — lu (${d.type})` : `${d.chemin} — non lu : ${d.raison}`));
    if (!docs.children.length) docs.appendChild(el("li", "va-aide", v.statut === "lecture" ? "Lecture en cours." : "Aucun document."));
    $("vf-f-saisie").hidden = v.statut === "lecture";
    remplirChampsSaisie();
  }

  function remplirChampsSaisie() {
    const sel = $("vf-s-cle"), avant = sel.value;
    if (sel.options.length !== champsFiche.length + 1) {
      sel.textContent = "";
      for (const c of champsFiche) { const o = el("option", null, c.libelle); o.value = c.cle; sel.appendChild(o); }
      sel.appendChild(el("option", null, "Autre donnée (libellé libre)")).value = "autre";
      if (avant) sel.value = avant;
      uniteSaisie();
    }
  }
  function uniteSaisie() {
    const c = champsFiche.find(x => x.cle === $("vf-s-cle").value);
    $("vf-s-libelle").hidden = $("vf-s-cle").value !== "autre";
    const u = selectUnites(c ? c.unite : "texte");
    $("vf-s-unite").replaceChildren(...u.children);
    $("vf-s-unite").value = c ? c.unite : "texte";
  }
  const cleLibre = libelle => "autre_" + libelle.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 58);

  async function agirValo(vid, corps) {
    const r = await api("POST", `/valos/${vid}/donnees`, corps);
    if (!r.ok) return message("vf-msg", erreurDe(r), true);
    message("vf-msg", "Enregistré.");
    afficherValo(r.donnees);
    chargerHistorique();
  }

  // ------------------------------------------------------------------ modèles maîtres (correspondance des cellules)
  // Liste lue sur le Drive par le serveur (lecture seule) ; étude en tâche de fond, état rafraîchi toutes les 3 s ;
  // écran de revue : corriger / retirer / ajouter, puis validation par une personne (confirmation). Textes du serveur
  // (noms de fichiers, libellés lus dans le classeur, justifications de Claude) : toujours par textContent (el()).
  const NOMS_TYPES = {portefeuille: "Portefeuille", actif_seul: "Actif seul"};
  const ETATS_CORRESP = {absente: "aucune correspondance", proposee: "proposée, à valider", valide: "validée",
                         a_revalider: "à revalider (nouvelle version)", inconnu: "état inconnu"};
  const ETATS_ETUDE = {aucune: "jamais étudié", en_cours: "étude en cours…", terminee: "étude terminée", echec: "étude en échec"};
  let modelesListe = null, revueOuverte = null, revueDonnees = null, minuteurModele = null, etudeEnvoyee = false;

  const badge = etat => el("span", "vm-badge " + (etat || "inconnu"), ETATS_CORRESP[etat] || etat || "?");
  const refCellule = x => x.cellules ? `${x.feuille}!${x.cellules.bas} / ${x.cellules.central} / ${x.cellules.haut}`
                                     : `${x.feuille}!${x.cellule}`;

  async function chargerModeles() {
    const r = await api("GET", "/modeles");
    const zone = $("vm-types");
    zone.textContent = "";
    if (!r.ok) return message("vm-msg", `Modèles maîtres indisponibles : ${erreurDe(r)}`, true);
    modelesListe = r.donnees;
    $("vm-dossier").textContent = modelesListe.dossier ? `Dossier du Drive : « ${modelesListe.dossier.nom} ».`
      : `Dossier du Drive non lu${modelesListe.erreur_drive ? ` : ${modelesListe.erreur_drive}` : ""} (état local affiché).`;
    $("vm-dossier").className = "va-aide" + (modelesListe.dossier ? "" : " va-alerte");
    let enCours = null;
    for (const m of modelesListe.modeles) {
      zone.appendChild(carteModele(m));
      if (m.etude && m.etude.etat === "en_cours") enCours = m.type;
    }
    if (enCours) suivreModele(enCours);
  }

  function carteModele(m) {
    const c = el("div", "vm-type");
    c.dataset.type = m.type;
    const t = c.appendChild(el("div", "vm-entete"));
    t.appendChild(el("span", "vh-titre", `Modèle ${NOMS_TYPES[m.type] || m.type}`));
    t.appendChild(badge(m.etat_correspondance));
    c.appendChild(el("div", "vh-meta", m.nom ? `${m.nom}${m.modifie_le ? ` — modifié le ${dateFr(m.modifie_le)}` : ""}`
                                            : "aucun fichier reconnu pour ce type : choisir le fichier ci-dessous"));
    if (m.sha256_coffre) c.appendChild(el("div", "vh-meta", `Version au coffre : ${m.sha256_coffre.slice(0, 12)}…` +
      (m.recupere_le ? ` (copiée le ${dateFr(m.recupere_le)})` : "")));
    if (m.etat_correspondance === "valide")
      c.appendChild(el("div", "vh-meta", `Validée par ${m.valide_par} le ${dateFr(m.valide_le)}`));
    if (m.autre_fichier)
      c.appendChild(el("div", "va-alerte", `Ce n'est pas le fichier étudié (${(m.etudie && m.etudie.nom) || "?"}) : ` +
        "l'état ci-dessus vaut pour le fichier étudié ; étudier ce fichier."));
    else if (m.etudie_absent)
      c.appendChild(el("div", "va-alerte", "Le fichier étudié n'est plus dans le dossier du Drive : choisir le fichier et l'étudier."));
    else if (m.nouvelle_version_drive)
      c.appendChild(el("div", "va-alerte", "Le fichier du Drive a changé depuis la dernière étude : l'étudier à nouveau."));
    const e = m.etude || {};
    const etat = c.appendChild(el("div", "vh-meta vm-etude", ETATS_ETUDE[e.etat] || e.etat || ""));
    if (e.etat === "echec" && e.erreur) etat.appendChild(el("div", "va-alerte", e.erreur));
    const ligne = c.appendChild(el("div", "va-ligne"));
    let choix = null;
    const candidats = m.candidats || [];
    const connu = !!m.drive_id && candidats.some(f => f.id === m.drive_id);
    if (candidats.length > 1 || (candidats.length && !connu)) {
      choix = el("select");
      choix.setAttribute("aria-label", `Fichier du modèle ${NOMS_TYPES[m.type]}`);
      choix.appendChild(el("option", null, "Choisir le fichier…")).value = "";
      for (const f of candidats) { const o = el("option", null, f.nom); o.value = f.id; choix.appendChild(o); }
      choix.value = connu ? m.drive_id : "";               // jamais une valeur absente de la liste (select vide)
      ligne.appendChild(choix);
    }
    const b = bouton(m.etat_correspondance === "absente" ? "Étudier le modèle" : "Étudier à nouveau", ev => {
      const id = choix ? choix.value : m.drive_id;
      if (choix && !id) return message("vm-msg", "Choisir le fichier du modèle avant de l'étudier.", true);
      etudierModele(m, id, ev.currentTarget);
    }, "btn primary small");
    const activer = () => { b.disabled = e.etat === "en_cours" || (choix ? !choix.value : !m.drive_id); };
    if (choix) choix.addEventListener("change", activer);
    activer();
    ligne.appendChild(b);
    if (m.etat_correspondance !== "absente")
      ligne.appendChild(bouton("Revoir la correspondance", () => ouvrirRevue(m.type)));
    return c;
  }

  async function etudierModele(m, driveId, b) {
    if (etudeEnvoyee) return;
    if (m.etat_correspondance === "valide" &&
        !confirm("La correspondance validée sera remplacée par une nouvelle proposition, à valider de nouveau. Continuer ?")) return;
    etudeEnvoyee = true;
    b.disabled = true;
    let r;
    try { r = await api("POST", "/modeles/etudier", driveId ? {type: m.type, drive_id: driveId} : {type: m.type}); }
    finally { etudeEnvoyee = false; }
    if (!r.ok) { b.disabled = false; return message("vm-msg", `Étude non lancée : ${erreurDe(r)}`, true); }
    message("vm-msg", `Étude du modèle ${NOMS_TYPES[m.type]} lancée (actualisation toutes les 3 s).`);
    const carte = $("vm-types").querySelector(`[data-type="${m.type}"] .vm-etude`);
    if (carte) carte.textContent = ETATS_ETUDE.en_cours;
    suivreModele(m.type);
  }

  function suivreModele(type) {                       // état de l'étude rafraîchi toutes les 3 s (registre local)
    if (minuteurModele) clearTimeout(minuteurModele);
    minuteurModele = setTimeout(async () => {
      minuteurModele = null;
      const r = await api("GET", `/modeles/${type}`);
      if (!r.ok) { message("vm-msg", erreurDe(r), true); return suivreModele(type); }
      if (r.donnees.etude && r.donnees.etude.etat === "en_cours") return suivreModele(type);
      const e = r.donnees.etude || {};
      message("vm-msg", e.etat === "terminee" ? `Étude du modèle ${NOMS_TYPES[type]} terminée : correspondance proposée, à vérifier.`
        : `Étude du modèle ${NOMS_TYPES[type]} en échec : ${e.erreur || "?"}`, e.etat !== "terminee");
      await chargerModeles();
      if (revueOuverte === type) afficherRevue(r.donnees);
    }, 3000);
  }

  async function ouvrirRevue(type) {
    revueOuverte = type;
    $("vr").hidden = false;
    message("vr-msg", "");
    const r = await api("GET", `/modeles/${type}`);
    if (!r.ok) return message("vr-msg", erreurDe(r), true);
    afficherRevue(r.donnees);
    $("vr").scrollIntoView({block: "start"});
  }
  function fermerRevue() { revueOuverte = null; revueDonnees = null; $("vr").hidden = true; }

  function optionsDe(select, valeurs, choisie) {
    select.textContent = "";
    for (const v of valeurs) { const o = el("option", null, v); o.value = v; select.appendChild(o); }
    if (choisie !== undefined && choisie !== null) select.value = choisie;
    return select;
  }

  function afficherRevue(d) {
    revueDonnees = d;
    const c = d.correspondance || {}, mod = d.modele || {};
    $("vr-titre").textContent = `Correspondance du modèle ${NOMS_TYPES[d.type] || d.type}`;
    $("vr-meta").textContent = `${mod.nom || "?"} · version ${String(mod.sha256 || "").slice(0, 12)}… · ` +
      `${ETATS_CORRESP[d.etat_correspondance] || d.etat_correspondance}` +
      (c.valide_par && d.etat_correspondance === "valide" ? ` par ${c.valide_par} le ${dateFr(c.valide_le)}` : "");
    $("vr-avertissement").textContent = d.etat_correspondance === "valide"
      ? "Correspondance validée pour cette version du modèle." :
      "Correspondance NON validée : aucune valorisation n'utilise ce modèle et les documents restent NON VALIDÉS.";
    $("vr-avertissement").className = d.etat_correspondance === "valide" ? "va-aide" : "vm-avertissement";
    const onglets = ((d.inventaire || {}).onglets || []).map(o => o.nom);
    const unites = d.unites || UNITES.filter(u => u !== "%" && u !== "%/an");
    const modifiable = d.etat_correspondance === "proposee" || d.etat_correspondance === "valide";
    const remplir = (tb, liste, groupe, vide) => {
      tb.textContent = "";
      for (const x of liste) tb.appendChild(ligneRevue(x, groupe, onglets, unites, modifiable));
      if (!tb.children.length) tb.appendChild(el("tr")).appendChild(el("td", "va-aide", vide)).colSpan = 7;
    };
    remplir($("vr-champs"), c.champs || [], "champs", "Aucun champ retenu.");
    remplir($("vr-resultats"), c.resultats || [], "resultats", "Aucun résultat retenu (prix_titres et tri exigés).");
    $("vr-prixmax").textContent = c.methode_prix_max ? `Prix max acheteur : ${c.methode_prix_max}.` : "";
    optionsDe($("vr-a-feuille"), onglets);
    optionsDe($("vr-a-unite"), unites, "k€");
    $("vr-f-ajout").hidden = !modifiable;
    const sc = c.scenarios || {mode: "copies"};
    $("vr-scenarios").textContent = sc.mode === "natif" && sc.selecteur
      ? `Sélecteur natif ${sc.selecteur.feuille}!${sc.selecteur.cellule} : Bas = « ${sc.selecteur.valeurs.bas} », ` +
        `Central = « ${sc.selecteur.valeurs.central} », Haut = « ${sc.selecteur.valeurs.haut} »` +
        (typeof sc.confiance === "number" ? ` (confiance ${Math.round(sc.confiance * 100)} %)` : "") + "."
      : "Pas de sélecteur de scénario retenu : un classeur par scénario (Bas, Central, Haut).";
    const tz = $("vr-tableaux");
    tz.textContent = "";
    for (const t of c.tableaux || []) {
      const bloc = tz.appendChild(el("div", "vr-tableau"));
      const tete = bloc.appendChild(el("div", "va-ligne"));
      tete.appendChild(el("strong", null, `${t.libelle} — ${t.feuille}, lignes ${t.premiere_ligne} à ${t.premiere_ligne + t.lignes_max - 1}`));
      if (modifiable) tete.appendChild(bouton("Retirer le tableau", () => retirer({groupe: "tableaux", cle: t.cle}, t.libelle)));
      const ul = bloc.appendChild(el("ul", "vf-points"));
      for (const k of t.colonnes || []) {
        const li = ul.appendChild(el("li", null, `${k.colonne} : ${k.entete || k.cle} (${k.cle}, ${k.unite})` +
          (k.champ_fiche ? ` → ${k.champ_fiche}` : "") + (k.note ? ` — ${k.note}` : "")));
        if (modifiable) li.appendChild(bouton("Retirer", () => retirer({groupe: "tableaux", cle: t.cle, colonne: k.cle}, `${t.cle}.${k.cle}`)));
      }
    }
    if (!tz.children.length) tz.appendChild(el("p", "va-aide", "Aucun tableau de sites retenu."));
    const liste = (id, items, vide, cls) => {
      const ul = $(id);
      ul.textContent = "";
      for (const x of items) ul.appendChild(el("li", cls, x));
      if (!ul.children.length) ul.appendChild(el("li", "va-aide", vide));
    };
    liste("vr-points", c.points_attention || [], "Aucun.", "va-alerte");
    liste("vr-ecartes", (c.ecartes || []).map(e => `${e.element} ${e.cle || ""} ${e.feuille ? `${e.feuille}!${e.cellule || ""}` : ""} : ${e.raison}`),
          "Aucun.", null);
    const inv = d.inventaire || {};
    $("vr-inventaire").textContent = (inv.onglets || []).map(o => `${o.nom}${o.etat && o.etat !== "visible" ? ` (${o.etat})` : ""} : ` +
      `${o.saisies} saisie(s), ${o.resultats} résultat(s), ${o.formules} formule(s)`).join(" ; ") +
      (inv.tronque ? ` — inventaire tronqué : ${(inv.notes || []).join(" ; ")}` : "");
    $("vr-valider").hidden = d.etat_correspondance !== "proposee";
    liste("vr-historique", (d.historique || []).slice().reverse().slice(0, 30)
      .map(h => `${dateFr(h.le)} · ${h.par} · ${h.action}${h.cle ? ` ${h.cle}` : ""}`), "Aucun.", null);
  }

  function ligneRevue(x, groupe, onglets, unites, modifiable) {
    const tr = el("tr");
    tr.dataset.cle = x.cle;
    tr.appendChild(el("td", null, groupe === "champs" ? (x.champ_fiche ? `${x.libelle} (${x.champ_fiche})` : x.libelle) : x.libelle || x.cle));
    tr.appendChild(el("td", "vf-chemin", refCellule(x)));
    const lu = x.lu || {};
    tr.appendChild(el("td", null, [lu.libelle, lu.entete].filter(Boolean).join(" · ") || "—"));
    tr.appendChild(el("td", null, x.unite));
    tr.appendChild(el("td", null, typeof x.confiance === "number" ? `${Math.round(x.confiance * 100)} %` : x.corrige_par ? "corrigé" : "—"));
    const j = el("td", "va-source", x.justification || "");
    if (x.corrige_par) j.appendChild(el("div", null, `corrigé par ${x.corrige_par}`));
    for (const n of x.notes || []) j.appendChild(el("div", "va-alerte", n));
    tr.appendChild(j);
    const act = tr.appendChild(el("td", "vf-actions"));
    if (!modifiable) return tr;
    act.appendChild(bouton("Corriger", () => {
      act.textContent = "";
      const f = optionsDe(el("select"), onglets, x.feuille);
      f.setAttribute("aria-label", "Onglet");
      const cellules = x.cellules ? ["bas", "central", "haut"].map(s => { const i = el("input"); i.value = x.cellules[s];
        i.size = 6; i.setAttribute("aria-label", `Cellule ${s}`); return i; }) : [(() => { const i = el("input"); i.value = x.cellule;
        i.size = 6; i.setAttribute("aria-label", "Cellule"); return i; })()];
      const u = optionsDe(el("select"), unites.includes(x.unite) ? unites : [...unites, x.unite], x.unite);
      u.setAttribute("aria-label", "Unité");
      act.append(f, ...cellules, u, bouton("OK", () => {
        const element = {groupe, cle: x.cle, feuille: f.value, unite: u.value};
        if (x.cellules) element.cellules = {bas: cellules[0].value.trim().toUpperCase(), central: cellules[1].value.trim().toUpperCase(),
                                           haut: cellules[2].value.trim().toUpperCase()};
        else element.cellule = cellules[0].value.trim().toUpperCase();
        modifier(element, `${x.cle} corrigé.`);
      }), bouton("Annuler", () => afficherRevue(revueDonnees)));
      cellules[0].focus();
    }));
    act.appendChild(bouton("Retirer", () => retirer({groupe, cle: x.cle}, x.libelle || x.cle)));
    return tr;
  }

  // chaque correction et la validation citent la révision LUE (revueDonnees.revision) : si la correspondance a changé
  // depuis (correction d'un autre membre, nouvelle étude), le serveur refuse (409) et la version actuelle est rechargée
  async function revoirApresRefus(type, texte) {
    const r = await api("GET", `/modeles/${type}`);
    if (r.ok && revueOuverte === type) afficherRevue(r.donnees);
    message("vr-msg", `${texte} Correspondance rechargée : la revoir avant d'agir.`, true);
  }
  async function modifier(element, texte) {
    if (!revueDonnees) return;
    const type = revueOuverte;
    const r = await api("POST", `/modeles/${type}/correspondance`,
                        {action: "modifier", element, revision: revueDonnees.revision});
    if (!r.ok && r.statut === 409) return revoirApresRefus(type, `Modification refusée : ${erreurDe(r)}`);
    if (!r.ok) return message("vr-msg", `Modification refusée : ${erreurDe(r)}`, true);
    message("vr-msg", `${texte} Correspondance à valider.`);
    afficherRevue(r.donnees);
    chargerModeles();
  }
  function retirer(element, nom) {
    if (!confirm(`Retirer « ${nom} » de la correspondance ?`)) return;
    element.retirer = true;
    modifier(element, `« ${nom} » retiré.`);
  }

  // modèle maître de la fiche valo : proposé d'après le nombre de sites, modifiable par un membre (journal)
  function afficherModeleValo(v) {
    const m = v.modele_maitre;
    $("vf-modele").hidden = !m;
    if (!m) return;
    if (document.activeElement !== $("vf-m-type")) $("vf-m-type").value = m.type;
    $("vf-m-type").disabled = $("vf-m-enregistrer").disabled = v.statut === "lecture";
    $("vf-m-etat").className = "vm-badge " + (m.etat_correspondance || "inconnu");
    $("vf-m-etat").textContent = ETATS_CORRESP[m.etat_correspondance] || m.etat_correspondance || "?";
    $("vf-m-info").textContent = (m.origine === "membre"
      ? `Retenu par ${m.choisi_par} le ${dateFr(m.choisi_le)} (proposition : ${NOMS_TYPES[m.propose]}, ${m.raison}).`
      : `Proposé : ${m.raison}.`) + (m.nom ? ` Fichier : ${m.nom}.` : "") +
      (m.etat_correspondance === "valide" ? "" : " Correspondance non validée : documents NON VALIDÉS.") +
      " Excel et prix : étape suivante.";
    $("vf-m-info").className = "va-aide" + (m.etat_correspondance === "valide" ? "" : " va-alerte");
  }
  $("vf-m-enregistrer").addEventListener("click", async () => {
    if (!valoOuverte) return;
    const r = await api("POST", `/valos/${valoOuverte}/modele`, {type: $("vf-m-type").value});
    if (!r.ok) return message("vf-msg", `Modèle maître : ${erreurDe(r)}`, true);
    message("vf-msg", `Modèle maître retenu : ${NOMS_TYPES[r.donnees.modele_maitre.type]}.`);
    afficherValo(r.donnees);
  });
  $("vr-fermer").addEventListener("click", fermerRevue);
  $("vr-valider").addEventListener("click", async () => {
    if (!revueOuverte || !revueDonnees) return;
    const type = revueOuverte, revision = revueDonnees.revision;
    if (!confirm("Valider cette correspondance ? Vous confirmez avoir vérifié chaque cellule ; votre nom est enregistré " +
                 "et la validation ne vaut que pour cette version du modèle.")) return;
    $("vr-valider").disabled = true;
    const r = await api("POST", `/modeles/${type}/correspondance`, {action: "valider", revision});
    $("vr-valider").disabled = false;
    if (!r.ok && r.statut === 409) return revoirApresRefus(type, `Validation refusée : ${erreurDe(r)}`);
    if (!r.ok) return message("vr-msg", `Validation refusée : ${erreurDe(r)}`, true);
    message("vr-msg", "Correspondance validée.");
    afficherRevue(r.donnees);
    chargerModeles();
  });
  $("vr-f-ajout").addEventListener("submit", ev => {
    ev.preventDefault();
    const cle = $("vr-a-cle").value.trim(), cellule = $("vr-a-cellule").value.trim().toUpperCase();
    if (!cle || !cellule) return message("vr-msg", "Clé et cellule attendues.", true);
    modifier({groupe: $("vr-a-groupe").value, cle, feuille: $("vr-a-feuille").value, cellule,
              unite: $("vr-a-unite").value}, `${cle} enregistré.`);
  });

  async function initValos() {
    const dispo = !!(etatGeneral && etatGeneral.valos && etatGeneral.valos.disponible);
    for (const id of ["vm", "vn", "vh"]) $(id).hidden = !dispo;
    if (!dispo) {
      fermerValo();
      fermerRevue();
      $("va-ancien").open = true;                    // démonstration fictive : seul l'ancien parcours est disponible
      return;
    }
    await chargerHistorique();
    if (!valosActives) { valosActives = true; chargerModeles(); chargerDossiers(); }
  }

  $("vn-f-recherche").addEventListener("submit", ev => { ev.preventDefault(); chargerDossiers(); });
  $("vh-filtre").addEventListener("change", chargerHistorique);
  $("vf-fermer").addEventListener("click", fermerValo);
  $("vf-s-cle").addEventListener("change", uniteSaisie);
  $("vf-f-tri").addEventListener("submit", async ev => {
    ev.preventDefault();
    if (!valoOuverte) return;
    const lu = lireValeur($("vf-tri").value.replace("%", ""), "%");
    if (lu.erreur) return message("vf-msg", `TRI cible : ${lu.erreur}.`, true);
    const r = await api("POST", `/valos/${valoOuverte}/tri`, {tri_cible: lu.valeur, unite: "%"});
    if (!r.ok) return message("vf-msg", `TRI cible : ${erreurDe(r)}`, true);
    message("vf-msg", `TRI cible enregistré : ${pourcent(r.donnees.tri_cible)}.`);
    afficherValo(r.donnees);
    chargerHistorique();
  });
  $("vf-f-saisie").addEventListener("submit", async ev => {
    ev.preventDefault();
    if (!valoOuverte) return;
    let cle = $("vf-s-cle").value, libelle = null;
    if (cle === "autre") {
      libelle = $("vf-s-libelle").value.trim();
      cle = cleLibre(libelle);
      if (!libelle || cle === "autre_") return message("vf-msg", "Libellé de la donnée attendu.", true);
    }
    const unite = $("vf-s-unite").value, lu = lireValeur($("vf-s-valeur").value, unite);
    if (lu.erreur) return message("vf-msg", `Saisie : ${lu.erreur}.`, true);
    const r = await api("POST", `/valos/${valoOuverte}/donnees`, {action: "saisir", cle, valeur: lu.valeur, unite, libelle,
                                                                   source: $("vf-s-source").value.trim()});
    if (!r.ok) return message("vf-msg", erreurDe(r), true);
    $("vf-s-valeur").value = ""; $("vf-s-libelle").value = ""; $("vf-s-source").value = "";
    message("vf-msg", "Donnée saisie.");
    afficherValo(r.donnees);
    chargerHistorique();
  });

  // ------------------------------------------------------------------ événements (parcours manuel)
  $("va-f-projet").addEventListener("submit", async ev => {
    ev.preventDefault();
    const nom = $("va-p-nom").value.trim();
    if (!nom) return message("va-msg", "Nom du projet attendu.", true);
    const r = await api("POST", "/projets", {nom});
    if (!r.ok) return message("va-msg", erreurDe(r), true);
    $("va-p-nom").value = "";
    message("va-msg", `Projet « ${r.donnees.nom} » créé.`);
    afficher(r.donnees);
    await chargerEtat();
  });
  $("va-gabarit-envoyer").addEventListener("click", async () => {
    const f = $("va-gabarit-fichier").files[0];
    if (!f) return message("va-msg", "Choisir le fichier du gabarit.", true);
    const r = await api("POST", "/modele/gabarit", await f.arrayBuffer(),
                        {"Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    if (!r.ok) return message("va-msg", `Gabarit non restauré : ${erreurDe(r)}`, true);
    message("va-msg", `Gabarit restauré dans le coffre privé du serveur (empreinte ${r.donnees.gabarit.sha256.slice(0, 12)}…, vérifiée).`);
    $("va-gabarit-fichier").value = "";
    chargerEtat();
  });
  $("va-p-choix").addEventListener("change", async () => {
    const id = $("va-p-choix").value;
    if (!id) return afficher(null);
    const r = await api("GET", `/projets/${id}`);
    if (!r.ok) return message("va-msg", erreurDe(r), true);
    afficher(r.donnees);
  });
  $("va-deposer").addEventListener("click", async () => {
    const fichiers = [...$("va-fichiers").files];
    if (!fichiers.length) return message("va-msg", "Choisir au moins un fichier.", true);
    for (const f of fichiers) {
      const r = await api("POST", `/projets/${projet.id}/documents`, f, {"X-Nom-Fichier": encodeURIComponent(f.name)});
      if (!r.ok) { message("va-msg", `${f.name} : ${erreurDe(r)}`, true); continue; }
      message("va-msg", `${f.name} déposé.`);
      afficher(r.donnees.projet);
    }
    $("va-fichiers").value = "";
  });
  $("va-extraire").addEventListener("click", async () => {
    const r = await api("POST", `/projets/${projet.id}/extraire`);
    if (!r.ok) return message("va-msg", `Extraction : ${erreurDe(r)}`, true);
    message("va-msg", `${r.donnees.propositions} proposition(s), à valider une à une.`);
    afficher(r.donnees.projet);
  });
  $("va-s-cle").addEventListener("change", remplirUnites);
  $("va-f-saisie").addEventListener("submit", async ev => {
    ev.preventDefault();
    const c = (projet.mapping.champs || []).find(x => x.cle === $("va-s-cle").value);
    if (!c) return message("va-msg", "Aucun champ à saisir.", true);
    const brut = $("va-s-valeur").value.trim(), unite = $("va-s-unite").value;
    const valeur = c.type === "nombre" ? Number(brut.replace(",", ".")) : brut;
    if (c.type === "nombre" && (!brut || !Number.isFinite(valeur))) return message("va-msg", "Nombre attendu.", true);
    const r = await api("POST", `/projets/${projet.id}/donnees`, {action: "saisir", cle: c.cle, valeur, unite});
    if (!r.ok) return message("va-msg", erreurDe(r), true);
    $("va-s-valeur").value = "";
    message("va-msg", `${c.libelle} enregistré (${valeur} ${unite}).`);
    afficher(r.donnees);
  });
  $("va-preparer").addEventListener("click", async () => {
    const r = await api("POST", `/projets/${projet.id}/hypotheses`, {action: "preparer"});
    if (!r.ok) return message("va-msg", erreurDe(r), true);
    message("va-msg", "Hypothèses préremplies à partir des données validées.");
    afficher(r.donnees);
  });
  $("va-financement").addEventListener("change", async () => {
    const r = await api("POST", `/projets/${projet.id}/note`, {financement: $("va-financement").value,
                                                               justification: $("va-financement-just").value});
    if (!r.ok) return message("va-msg", erreurDe(r), true);
    message("va-msg", "Lecture de la dette pour la note enregistrée.");
    afficher(r.donnees);
  });
  $("va-generer").addEventListener("click", async () => {
    $("va-generer").disabled = true;
    message("va-msg", "Génération en cours…");
    const r = await api("POST", `/projets/${projet.id}/generer`);
    $("va-generer").disabled = false;
    if (!r.ok) return message("va-msg", `Génération refusée : ${erreurDe(r)}`, true);
    message("va-msg", r.donnees.generation && r.donnees.generation.mode_scenarios === "natif" ?
      "Classeurs générés : un classeur, scénarios natifs du modèle." : "Classeurs générés (un par scénario).");
    afficher(r.donnees);
  });
  $("va-f-drive").addEventListener("submit", async ev => {
    ev.preventDefault();
    const r = await api("POST", `/projets/${projet.id}/drive`, {dossier_id: $("va-d-id").value});
    if (!r.ok) return message("va-d-msg", erreurDe(r), true);
    afficher(r.donnees);
  });
  $("va-sauver").addEventListener("click", async () => {
    const r = await api("POST", `/projets/${projet.id}/sauvegarder`);
    if (!r.ok) return message("va-d-msg", `Sauvegarde non faite : ${erreurDe(r)}`, true);
    const f = (r.donnees.sauvegarde && r.donnees.sauvegarde.fichiers) || [];
    afficher(r.donnees.projet);
    message("va-d-msg", `Sauvegardé sur Drive : ${f.length} fichier(s) déposé(s), empreintes contrôlées.`);
  });
  $("va-essai").hidden = !cfg.essai;               // avertissement visible dès l'ouverture, avant toute connexion
  if (P) {                                         // plateforme : l'identité vient de la session, rien à saisir
    $("va-membre-lib").hidden = true;
    if (!cfg.api) {
      message("va-msg", "Serveur de calcul non configuré pour ce site (VALORISATIONS_API absente de site.env) : "
                        + "rien ne peut être calculé ni enregistré depuis cette page.", true);
      return;
    }
    return chargerEtat();
  }
  $("va-membre").addEventListener("change", chargerEtat);
  $("va-membre").value = cfg.membre || "";
  if (cfg.acces !== "demo") {
    $("va-membre").type = "password";
    $("va-membre-lib").firstChild.textContent = "Jeton de session (développement ; fourni par la plateforme en production) ";
  }
  chargerEtat();
})();
