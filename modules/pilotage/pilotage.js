/* Module Pilotage : deux onglets.
   Construction : indicateurs de qualité de la donnée publiés par la chaîne (etl/qualite.py -> pi_qualite), lus par
                  pi_construction().
   Utilisation  : activité de l'équipe, Data Room et questions posées à Claude, lues par pi_utilisation(jours) ; le
                  détail par personne et le texte des questions ne reviennent de la base que pour un responsable.
   Tout texte venu de la base passe par textContent. */
(async () => {
  "use strict";
  let P;
  try { P = await window.plateforme.pret; } catch { return; }   // refus : la coquille l'a affiché
  const $ = id => document.getElementById(id);
  const fmt = n => n == null ? "–" : Number(n).toLocaleString("fr-FR");
  const pct = (n, total) => total ? Math.round(100 * n / total) : 0;
  const date = d => d ? new Date(d).toLocaleDateString("fr-FR", {day: "2-digit", month: "2-digit", year: "numeric"}) : "–";
  const dateHeure = d => d ? new Date(d).toLocaleString("fr-FR", {day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit"}) : "–";
  const el = (tag, cls, texte) => { const e = document.createElement(tag); if (cls) e.className = cls; if (texte != null) e.textContent = texte; return e; };
  const vider = e => { while (e.firstChild) e.removeChild(e.firstChild); return e; };
  const STATUTS = {a_qualifier: "À qualifier", a_contacter: "À contacter", contacte: "Contacté", en_discussion: "En discussion",
    interesse: "Intéressé", client: "Client", pas_interesse: "Pas intéressé", pas_de_reponse: "Pas de réponse", stand_by: "Stand By",
    hors_scope: "Hors Scope"};
  const MODULES = Object.fromEntries((window.plateforme.conf.modules || []).map(m => [m.id, m.nom]));
  MODULES.accueil = "Accueil";
  for (const [id, nom] of [["prospection", "Prospection Projet"], ["dataroom", "Data Room Access"], ["pilotage", "Pilotage"]]) MODULES[id] = MODULES[id] || nom;
  const EVENEMENTS = {connexion: "Connexions", document_consulte: "Documents consultés", document_telecharge: "Téléchargements",
    recherche: "Recherches", question_ia: "Questions à l'assistant", citation_cliquee: "Citations ouvertes", publication: "Publications",
    depublication: "Dépublications", invitation: "Invitations", revocation: "Révocations", nda_acceptee: "Clauses acceptées"};

  // ------------------------------------------------------------------ bulle d'aide (survol et clavier)
  const bulle = $("pi-bulle");
  const montrer = cible => {
    const t = cible.dataset.tip; if (!t) return;
    bulle.textContent = t; bulle.hidden = false;
    const r = cible.getBoundingClientRect(), b = bulle.getBoundingClientRect();
    bulle.style.left = Math.max(8, Math.min(innerWidth - b.width - 8, r.left + r.width / 2 - b.width / 2)) + "px";
    bulle.style.top = Math.max(8, r.top - b.height - 8) + "px";
  };
  for (const evt of ["mouseover", "focusin"]) document.addEventListener(evt, e => { const c = e.target.closest && e.target.closest("[data-tip]"); if (c) montrer(c); });
  for (const evt of ["mouseout", "focusout"]) document.addEventListener(evt, e => { if (e.target.closest && e.target.closest("[data-tip]")) bulle.hidden = true; });
  addEventListener("scroll", () => { bulle.hidden = true; }, {passive: true});

  // ------------------------------------------------------------------ éléments de graphique
  const tuile = (valeur, libelle, detail) => {
    const t = el("div", "pi-tuile");
    t.append(el("b", null, valeur), el("span", null, libelle));
    if (detail) t.append(el("small", null, detail));
    return t;
  };
  // barres horizontales : [{libelle, valeur (0-100 ou nombre), texte, tip}] ; max : échelle (100 pour des parts)
  const barres = (cible, lignes, max) => {
    vider(cible);
    if (!lignes.length) { cible.append(el("p", "pi-aide", "Rien sur la période.")); return; }
    const m = max || Math.max(1, ...lignes.map(l => l.valeur));
    for (const l of lignes) {
      const ligne = el("div", "pi-barre");
      const piste = el("div", "pi-piste");
      const plein = el("i");
      plein.style.width = Math.max(0, Math.min(100, 100 * l.valeur / m)) + "%";
      piste.append(plein);
      piste.dataset.tip = l.tip || `${l.libelle} : ${l.texte}`;
      piste.tabIndex = 0;
      ligne.append(el("span", "pi-lib", l.libelle), piste, el("span", "pi-val", l.texte));
      cible.append(ligne);
    }
  };
  // colonnes par jour (une série) : [{j, v}]
  const colonnes = (cible, points, libelle) => {
    vider(cible);
    const max = Math.max(1, ...points.map(p => p.v));
    const zone = el("div", "pi-cols");
    zone.setAttribute("role", "img");
    zone.setAttribute("aria-label", `${libelle} par jour, de ${fmt(0)} à ${fmt(max)}`);
    for (const p of points) {
      const c = el("div", "pi-col");
      const b = el("i"); b.style.height = (100 * p.v / max) + "%";
      c.append(b);
      c.dataset.tip = `${date(p.j)} : ${fmt(p.v)} ${libelle.toLowerCase()}`;
      c.tabIndex = 0;
      zone.append(c);
    }
    const axe = el("div", "pi-axe");
    axe.append(el("span", null, points.length ? date(points[0].j) : ""), el("span", null, `max ${fmt(max)}`),
               el("span", null, points.length ? date(points[points.length - 1].j) : ""));
    cible.append(zone, axe);
  };
  // courbe d'un indicateur (part en %) : [{le, v}]
  const courbe = (cible, points) => {
    vider(cible);
    if (points.length < 2) { cible.append(el("p", "pi-aide", points.length ? `Une seule publication pour l'instant : ${points[0].v} %.` : "Pas encore de publication.")); return; }
    const L = 420, H = 170, g = 34, xs = i => g + i * (L - 2 * g) / (points.length - 1), ys = v => H - 20 - v * (H - 40) / 100;
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${L} ${H}`); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `Évolution de ${points[0].v} % à ${points[points.length - 1].v} %`);
    for (const v of [0, 50, 100]) {
      const l = document.createElementNS(ns, "line");
      Object.entries({x1: g, x2: L - g, y1: ys(v), y2: ys(v), class: "pi-grille-l"}).forEach(([k, x]) => l.setAttribute(k, x));
      const t = document.createElementNS(ns, "text");
      Object.entries({x: 2, y: ys(v) + 4, class: "pi-axe-t"}).forEach(([k, x]) => t.setAttribute(k, x)); t.textContent = v + " %";
      svg.append(l, t);
    }
    const chemin = document.createElementNS(ns, "path");
    chemin.setAttribute("d", points.map((p, i) => `${i ? "L" : "M"}${xs(i)},${ys(p.v)}`).join(""));
    chemin.setAttribute("class", "pi-ligne");
    svg.append(chemin);
    points.forEach((p, i) => {
      const c = document.createElementNS(ns, "circle");
      Object.entries({cx: xs(i), cy: ys(p.v), r: 4, class: "pi-point", tabindex: 0}).forEach(([k, x]) => c.setAttribute(k, x));
      c.dataset.tip = `${date(p.le)} : ${p.v} %`;
      svg.append(c);
    });
    cible.append(svg);
  };
  const tableau = (cible, entetes, lignes) => {
    vider(cible);
    const th = el("thead"), tr = el("tr");
    entetes.forEach(e => { const c = el("th", typeof e === "object" ? e.cls : null, typeof e === "object" ? e.t : e); c.scope = "col"; tr.append(c); });
    th.append(tr);
    const tb = el("tbody");
    for (const l of lignes) {
      const r = el("tr");
      l.forEach((v, i) => r.append(el("td", typeof entetes[i] === "object" ? entetes[i].cls : null, v)));
      tb.append(r);
    }
    cible.append(th, tb);
  };
  const erreur = (etat, e) => {
    etat.hidden = false;
    etat.textContent = e && e.code === "42501" ? "Accès refusé : ce compte n'a pas le rôle « equipe » du module Pilotage."
      : e && (e.code === "PGRST202" || e.code === "42883") ? "Le module Pilotage n'est pas encore installé dans la base (python etl/droits.py --installer, par une personne)."
      : "Lecture impossible : " + (e && e.message ? e.message : "réessayez") + ".";
  };

  // ------------------------------------------------------------------ onglet Construction
  let construction = null;
  async function chargerConstruction() {
    const etat = $("pi-c-etat");
    const {data, error} = await P.sb.rpc("pi_construction");
    if (error) return erreur(etat, error);
    construction = data || {};
    const d = construction.dernier;
    if (!d) { etat.textContent = "Aucun indicateur publié pour l'instant : ils arrivent à la prochaine publication des données (python etl/publier_site.py, chaque lundi)."; return; }
    etat.hidden = true; $("pi-c-contenu").hidden = false;
    const q = d.indicateurs || {}, so = q.societes || {}, pr = q.projets || {};
    const part = cle => { const c = [...(so.champs || []), ...(pr.champs || [])].find(x => x.cle === cle); return c ? c : null; };
    const p12 = (q.priorites || []).filter(x => x.p === "P1" || x.p === "P2");
    const n12 = p12.reduce((s, x) => s + x.n, 0), j12 = p12.reduce((s, x) => s + x.joignables, 0);
    const siren = part("societes.siren"), pos = part("projets.position");
    const tuiles = vider($("pi-c-tuiles"));
    tuiles.append(
      tuile(fmt(so.total), "sociétés dans la Prospection", `données du ${dateHeure(d.le)}`),
      tuile(fmt(pr.total), "projets", Object.entries(pr.par_type || {}).map(([k, n]) => `${fmt(n)} ${k.toLowerCase()}`).join(" · ")),
      tuile(pct(j12, n12) + " %", "des sociétés P1 et P2 joignables", `${fmt(j12)} sur ${fmt(n12)}`),
      tuile(siren ? pct(siren.n, so.total) + " %" : "–", "des sociétés avec SIREN"),
      tuile(pos ? pct(pos.n, pr.total) + " %" : "–", "des projets à position précise"));
    const lignesChamps = (champs, total) => (champs || []).map(c => ({libelle: c.libelle, valeur: pct(c.n, total),
      texte: pct(c.n, total) + " %", tip: `${c.libelle} : ${fmt(c.n)} sur ${fmt(total)} (${pct(c.n, total)} %)`}));
    barres($("pi-c-societes"), lignesChamps(so.champs, so.total), 100);
    barres($("pi-c-projets"), lignesChamps(pr.champs, pr.total), 100);
    barres($("pi-c-priorites"), (q.priorites || []).map(x => ({libelle: x.p, valeur: x.n, texte: `${fmt(x.n)} · ${pct(x.joignables, x.n)} % joign.`,
      tip: `${x.p} : ${fmt(x.n)} sociétés, dont ${fmt(x.joignables)} joignables (${pct(x.joignables, x.n)} %)`})));
    tableau($("pi-c-fraicheur"), ["Donnée", "Date"], [
      ...(construction.donnees || []).map(x => [`Fichier « ${x.nom} » du site`, dateHeure(x.publie)]),
      ...(q.fraicheur || []).map(x => [x.libelle, date(x.date)])]);
    barres($("pi-c-backlog"), (q.backlog || []).map(s => {
      const total = s.fait + s.a_faire + s.attente;
      return {libelle: s.section, valeur: pct(s.fait, total), texte: `${s.fait} / ${total}`,
              tip: `${s.section} : ${s.fait} faites, ${s.a_faire} à faire, ${s.attente} en attente de l'équipe`};
    }), 100);
    // évolution : indicateurs disponibles dans le dernier instantané
    const choix = $("pi-c-indic"), libelles = Object.fromEntries([...(so.champs || []), ...(pr.champs || [])].map(c => [c.cle, (c.cle.startsWith("projets") ? "Projets · " : "Sociétés · ") + c.libelle]));
    vider(choix);
    Object.keys(q.taux || {}).filter(k => libelles[k]).forEach(k => { const o = el("option", null, libelles[k]); o.value = k; choix.append(o); });
    let garde = null; try { garde = localStorage.getItem(P.cle("indicateur")); } catch {}
    if (garde && libelles[garde]) choix.value = garde;
    const dessiner = () => {
      try { localStorage.setItem(P.cle("indicateur"), choix.value); } catch {}
      courbe($("pi-c-evolution"), (construction.historique || []).filter(h => h.taux && h.taux[choix.value] != null)
        .map(h => ({le: h.le, v: Math.round(100 * h.taux[choix.value])})));
    };
    choix.onchange = dessiner; dessiner();
  }

  // ------------------------------------------------------------------ onglet Utilisation
  let utilisation = null;
  async function chargerUtilisation() {
    const etat = $("pi-u-etat"), jours = +$("pi-u-periode").value;
    etat.hidden = false; etat.textContent = "Chargement…";
    const {data, error} = await P.sb.rpc("pi_utilisation", {p_jours: jours});
    if (error) { $("pi-u-contenu").hidden = true; return erreur(etat, error); }
    utilisation = data || {};
    etat.hidden = true; $("pi-u-contenu").hidden = false;
    const t = utilisation.totaux || {};
    const tuiles = vider($("pi-u-tuiles"));
    tuiles.append(
      tuile(`${fmt(t.membres_actifs)} / ${fmt(t.membres)}`, "membres venus sur la période", `${fmt(t.connexions)} connexions`),
      tuile(fmt(t.visites), "pages de modules ouvertes"),
      tuile(fmt(t.fiches_modifiees), "fiches de suivi modifiées", `${fmt(t.envois_groupes)} changements groupés · ${fmt(t.taches)} tâches`),
      tuile(fmt(t.questions_ia), "questions posées à Claude", t.questions_ia_erreur ? `${fmt(t.questions_ia_erreur)} sans réponse` : null),
      tuile(`${(t.cout_ia_eur || 0).toLocaleString("fr-FR", {minimumFractionDigits: 2})} €`, "coût de Claude sur la période",
            `${(t.cout_ia_mois_eur || 0).toLocaleString("fr-FR", {minimumFractionDigits: 2})} € ce mois-ci (plafond 20 €)`));
    dessinerJours();
    const pipe = Object.entries(utilisation.pipeline || {}).sort((a, b) => Object.keys(STATUTS).indexOf(a[0]) - Object.keys(STATUTS).indexOf(b[0]));
    barres($("pi-u-pipeline"), pipe.map(([k, n]) => ({libelle: STATUTS[k] || k, valeur: n, texte: fmt(n)})));
    barres($("pi-u-modules"), Object.entries(utilisation.par_module || {}).sort((a, b) => b[1] - a[1])
      .map(([k, n]) => ({libelle: MODULES[k] || k, valeur: n, texte: fmt(n)})));
    const dr = vider($("pi-u-dataroom"));
    if (!utilisation.dataroom) dr.append(el("p", "pi-aide", "La Data Room n'est pas encore en service : ses chiffres (consultations, téléchargements, questions des acquéreurs) apparaîtront ici dès l'installation de son journal."));
    else {
      const d = utilisation.dataroom, b = el("div", "pi-barres");
      dr.append(el("p", "pi-aide", `${fmt(d.acheteurs_actifs)} acquéreur(s) actif(s) sur la période ; ${fmt((d.salles || []).length)} salle(s).`), b);
      barres(b, Object.entries(d.par_type || {}).sort((a, x) => x[1] - a[1]).map(([k, n]) => ({libelle: EVENEMENTS[k] || k, valeur: n, texte: fmt(n)})));
      if ((d.salles || []).length) {
        const tab = el("table", "pi-table"); dr.append(tab);
        tableau(tab, ["Salle", "Statut", {t: "Événements", cls: "n"}], d.salles.map(s => [`${s.code} · ${s.nom}`, s.statut, fmt(s.evenements)]));
      }
    }
    const resp = !!utilisation.responsable;
    $("pi-u-bloc-personnes").hidden = $("pi-u-bloc-questions").hidden = !resp;
    $("pi-u-reserve").hidden = resp;
    if (resp) {
      tableau($("pi-u-personnes"), ["Personne", "Dernière visite", {t: "Jours actifs", cls: "n"}, "Modules ouverts",
        {t: "Fiches", cls: "n"}, {t: "Groupés", cls: "n"}, {t: "Tâches", cls: "n"}, {t: "Questions", cls: "n"}, {t: "Coût Claude", cls: "n"}],
        (utilisation.personnes || []).map(p => [p.prenom, dateHeure(p.derniere_visite), fmt(p.jours_actifs),
          Object.entries(p.visites || {}).map(([k, n]) => `${MODULES[k] || k} ${n}`).join(" · ") || "–",
          fmt(p.fiches_modifiees), fmt(p.envois_groupes), fmt(p.taches), fmt(p.questions_ia),
          `${(p.cout_ia_eur || 0).toLocaleString("fr-FR", {minimumFractionDigits: 2})} €`]));
      dessinerQuestions();
    }
  }
  function dessinerJours() {
    if (!utilisation) return;
    const m = $("pi-u-mesure"), libelle = m.selectedOptions[0].textContent;
    colonnes($("pi-u-jours"), (utilisation.par_jour || []).map(p => ({j: p.j, v: p[m.value] || 0})), libelle);
  }
  function dessinerQuestions() {
    const f = $("pi-u-filtre").value.trim().toLowerCase();
    const qs = (utilisation.questions || []).filter(q => !f || (q.question || "").toLowerCase().includes(f) || (q.prenom || "").toLowerCase().includes(f));
    const ETATS = {ok: "répondue", erreur: "erreur", attente: "en attente"};
    tableau($("pi-u-questions"), ["Date", "Personne", "Module", "Question", "Réponse"],
      qs.map(q => [dateHeure(q.le), q.prenom || "–", MODULES[q.module] || q.module, q.question, ETATS[q.etat] || "–"]));
  }
  $("pi-u-mesure").onchange = dessinerJours;
  $("pi-u-filtre").oninput = dessinerQuestions;
  $("pi-u-periode").onchange = () => { try { localStorage.setItem(P.cle("periode"), $("pi-u-periode").value); } catch {} chargerUtilisation(); };

  // ------------------------------------------------------------------ onglets
  const onglets = ["construction", "utilisation"], charges = {};
  const ouvrir = (nom, focus) => {
    for (const o of onglets) {
      const b = $("pi-t-" + o), actif = o === nom;
      b.setAttribute("aria-selected", String(actif)); b.tabIndex = actif ? 0 : -1;
      $("pi-" + o).hidden = !actif;
    }
    if (focus) $("pi-t-" + nom).focus();
    try { localStorage.setItem(P.cle("onglet"), nom); } catch {}
    if (!charges[nom]) charges[nom] = (nom === "construction" ? chargerConstruction() : chargerUtilisation())
      .catch(e => erreur($(nom === "construction" ? "pi-c-etat" : "pi-u-etat"), e));
  };
  for (const o of onglets) {
    const b = $("pi-t-" + o);
    b.onclick = () => ouvrir(o);
    b.onkeydown = e => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); ouvrir(onglets[(onglets.indexOf(o) + 1) % 2], true); } };
  }
  try { const p = localStorage.getItem(P.cle("periode")); if (p && $("pi-u-periode").querySelector(`option[value="${CSS.escape(p)}"]`)) $("pi-u-periode").value = p; } catch {}
  let depart = "construction"; try { depart = localStorage.getItem(P.cle("onglet")) || depart; } catch {}
  $("pi").hidden = false;
  ouvrir(onglets.includes(depart) ? depart : "construction");
})();
