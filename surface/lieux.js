// Ashar IV · Port-Ancre : arborescence des lieux de la colonie, sans dépendance, pour le menu de la station.
// Les identifiants sont ceux de POIS dans surface.js (S.goTo(id)) ; garder les deux listes en accord.
export const LIEUX_COLONIE = [
  { id: 'ascenseur', nom: "Pied de l'ascenseur", sous: [
    ['tour', "Tour d'ancrage"], ['plateforme', "Plateforme d'ancrage"], ['tension', 'Structure de tension'], ['cable', 'Câble et grimpeurs'],
    ['baies', 'Baies de chargement'], ['baie-nord', 'Baie de chargement nord'], ['baie-est', 'Baie de chargement est'], ['quai', 'Quai des passagers']] },
  { id: 'ville', nom: 'Ville', sous: [
    ['ville', 'Vue de la ville'], ['dome-forum', 'Dôme du Forum'], ['dome-jardins', 'Dôme des Jardins'], ['dome-ouest', 'Dôme Ouest'],
    ['serres', 'Serres hydroponiques'], ['quartiers', 'Quartiers semi-enterrés'], ['habitats', 'Habitats modulaires'], ['antennes', 'Antennes et mât radio']] },
  { id: 'mine', nom: 'Mine du cratère', sous: [['mine', 'Vue du cratère'], ['fosse', 'Fosse en gradins'], ['usine', 'Usine de concassage'], ['convoyeur', 'Convoyeur principal']] },
  { id: 'astroport', nom: 'Astroport', sous: [['astroport', "Vue de l'astroport"], ['aires', 'Aires de posé'], ['piste', 'Piste'], ['terminal', 'Terminal et hangars']] },
  { id: 'centrale', nom: 'Centrale à fusion', sous: [['centrale', 'Réacteur à fusion'], ['radiateurs', 'Champ de radiateurs']] },
  { id: 'ensemble', nom: 'Vue générale', sous: [['ensemble', "Vue d'ensemble de la colonie"]] },
].map(g => ({ ...g, sous: g.sous.map(([id, nom]) => ({ id, nom })) }));
