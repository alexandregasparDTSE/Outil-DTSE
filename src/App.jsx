import { useState, useEffect } from 'react';
import { db, auth } from './firebase';
import { doc, setDoc, getDoc, collection, query, where, getDocs, deleteDoc } from 'firebase/firestore';
import { signInWithEmailAndPassword, sendPasswordResetEmail, signOut, onAuthStateChanged } from 'firebase/auth';

// Importation VFS sécurisée pour Vite
import * as pdfMakeModule from 'pdfmake/build/pdfmake';
import * as pdfFontsModule from 'pdfmake/build/vfs_fonts';

const pdfMake = pdfMakeModule.default || pdfMakeModule;
const pdfFonts = pdfFontsModule.default || pdfFontsModule;

// Injection sécurisée du système de fichiers virtuel
if (pdfFonts && pdfFonts.pdfMake) {
  pdfMake.vfs = pdfFonts.pdfMake.vfs;
} else if (pdfFonts && pdfFonts.vfs) {
  pdfMake.vfs = pdfFonts.vfs;
}

// Déclaration explicite pour bloquer les erreurs de polices introuvables
pdfMake.fonts = {
  Roboto: {
    normal: 'Roboto-Regular.ttf',
    bold: 'Roboto-Medium.ttf',
    italics: 'Roboto-Italic.ttf',
    bolditalics: 'Roboto-MediumItalic.ttf'
  }
};

export default function App() {
  const [logoBase64, setLogoBase64] = useState('');
  const [chargement, setChargement] = useState(true);
  
  const [user, setUser] = useState(null);
  const [nomCompletAuteur, setNomCompletAuteur] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMsg, setAuthMsg] = useState({ type: '', text: '' });

  const [listeBrouillons, setListeBrouillons] = useState([]);
  const [idBrouillonActif, setIdBrouillonActif] = useState('');
  const [enCoursEnregistrement, setEnCoursEnregistrement] = useState(false);
  const [progressionSave, setProgressionSave] = useState(0);
  const [enCoursGenerationPDF, setEnCoursGenerationPDF] = useState(false);
  const [enCoursEnvoiMail, setEnCoursEnvoiMail] = useState(false); // NOUVEAU: Etat pour l'envoi d'email

  const [emailsSelectionnes, setEmailsSelectionnes] = useState([]);
  
  const groupesContacts = {
    engie: {
      titre: '⚡ Équipe ENGIE',
      membres: [
        { id: 'lmorlet', label: 'Ludovic Morlet', mail: 'ludovic.morlet@engie.com' },
        { id: 'bjammou', label: 'Brahim Jammou', mail: 'brahim.jammou@engie.com' },
        { id: 'crobin', label: 'Christian Robin', mail: 'christian.robin@engie.com' }
      ]
    },
    securite: {
      titre: '🛡️ Sécurité & Logistique',
      membres: [
        { id: 'pc1', label: 'PC Incendie PP1', mail: 'pc-incendie-pp1@cite-musique.fr' },
        { id: 'pc2', label: 'PC Incendie PP2', mail: 'pc-incendie-pp2@cite-musique.fr' },
        { id: 'pc_int', label: 'PC Intrusion', mail: 'pc-intrusion@cite-musique.fr' },
        { id: 'mmoisy', label: 'Marc Moisy', mail: 'mmoisy@cite-musique.fr' },
        { id: 'aligier', label: 'Audrey Ligier', mail: 'aligier@cite-musique.fr' },
        { id: 'ndommery', label: 'Nicolas Dommery', mail: 'ndommery@cite-musique.fr' },
        { id: 'logistique', label: 'Logistique', mail: 'logistique@cite-musique.fr' }
      ]
    },
    autres: {
      titre: '🏢 Direction & Autres',
      membres: [
        { id: 'detl', label: 'DETL Bâtiment', mail: 'detl-batiment@cite-musique.fr' },
        { id: 'jzakour', label: 'Jamale Zakour', mail: 'jzakour@cite-musique.fr' },
        { id: 'jrbaudonne', label: 'Jean-Rémi Baudonne', mail: 'jrbaudonne@cite-musique.fr' },
        { id: 'troy', label: 'Tanguy Roy', mail: 'troy@cite-musique.fr' },
        { id: 'diffusion', label: '📣 DIFFUSION GÉNÉRALE', mail: 'diffusiongenerale@cite-musique.fr', alerte: true }
      ]
    }
  };

  const [brouillon, setBrouillon] = useState({
    typologie: 'Intervention',
    titre: '',
    redacteur: '',
    lot: '', 
    objet: '',
    parties: [{ titre: '', contenu: '', images: [] }],
    piecesJointes: [], 
    puissanceActuelle: 72,
    puissanceProjetee: 30,
    nbrLuminaires: 100,
    coutKwh: 0.17,
    investissement: 11700,
    // NOUVEAU: Structure pour le rapport de maintenance
    maintenanceTasks: [{ equipement: '', statut: 'OK', action: '', notes: '' }]
  });

  // --- NOUVEAU : CALCULS AUTOMATIQUES DU ROI POUR L'AFFICHAGE EN TEMPS RÉEL ---
  const nbrHeuresAn = 24 * 365;
  const consoActuelleKwh = (Number(brouillon.puissanceActuelle) * Number(brouillon.nbrLuminaires) * nbrHeuresAn) / 1000;
  const coutActuelAn = consoActuelleKwh * Number(brouillon.coutKwh);
  const consoProjeteeKwh = ((Number(brouillon.puissanceProjetee) * Number(brouillon.nbrLuminaires) * nbrHeuresAn) / 1000) / 16;
  const coutProjeteAn = consoProjeteeKwh * Number(brouillon.coutKwh);
  const economieAnnuelle = coutActuelAn - coutProjeteAn;
  const invest = Number(brouillon.investissement) || 0;
  const tempsRoiMois = economieAnnuelle > 0 ? (invest / economieAnnuelle) * 12 : 0;

  const deduireNomAuteur = (emailAdresse) => {
    if (!emailAdresse) return '';
    const cleanEmail = emailAdresse.toLowerCase().trim();
    if (cleanEmail.includes('agaspar')) return 'Alexandre GASPAR';
    if (cleanEmail.includes('jzakour')) return 'Jamale ZAKOUR';
    if (cleanEmail.includes('jcolleter')) return 'Julien COLLETER';
    return emailAdresse.split('@')[0].toUpperCase();
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        setNomCompletAuteur(deduireNomAuteur(currentUser.email));
      } else {
        setNomCompletAuteur('');
        setListeBrouillons([]);
        setIdBrouillonActif('');
      }
    });
    
    async function chargerConfig() {
      try {
        const logoSnap = await getDoc(doc(db, "config", "logo_equipe"));
        if (logoSnap.exists()) setLogoBase64(logoSnap.data().image);
      } catch (e) { console.error(e); }
      finally { setTimeout(() => setChargement(false), 800); }
    }
    chargerConfig();
    return () => unsubscribe();
  }, []);

  const chargerListeBrouillons = async (uid) => {
    const q = query(collection(db, "brouillons"), where("idAuteur", "==", uid));
    const querySnapshot = await getDocs(q);
    const brs = [];
    querySnapshot.forEach((doc) => brs.push({ id: doc.id, ...doc.data() }));
    brs.sort((a, b) => b.id.localeCompare(a.id));
    setListeBrouillons(brs);
  };

  useEffect(() => {
    if (user) chargerListeBrouillons(user.uid);
  }, [user]);

  const selectionnerBrouillon = (id) => {
    setIdBrouillonActif(id);
    const choisi = listeBrouillons.find(b => b.id === id);
    if (choisi) {
        // Sécurité pour les anciens brouillons
        if (!choisi.maintenanceTasks) choisi.maintenanceTasks = [{ equipement: '', statut: 'OK', action: '', notes: '' }];
        setBrouillon(choisi);
    }
  };

  const creerNouveauBrouillon = async () => {
    if (!user) return;
    if (listeBrouillons.length >= 10) {
      alert("⚠️ Enregistrement impossible : Limite maximale de 10 rapports atteinte.");
      return;
    }
    const idNouveau = `br_${Date.now()}`;
    const nouveau = {
      typologie: 'Intervention',
      titre: 'Nouveau Rapport Vierge',
      redacteur: nomCompletAuteur,
      idAuteur: user.uid,
      lot: '',
      objet: '',
      parties: [{ titre: '', contenu: '', images: [] }],
      piecesJointes: [],
      puissanceActuelle: 72,
      puissanceProjetee: 30,
      nbrLuminaires: 100,
      coutKwh: 0.17,
      investissement: 11700,
      maintenanceTasks: [{ equipement: '', statut: 'OK', action: '', notes: '' }] // NOUVEAU
    };
    await setDoc(doc(db, "brouillons", idNouveau), nouveau);
    setIdBrouillonActif(idNouveau);
    setBrouillon(nouveau);
    chargerListeBrouillons(user.uid);
  };

  const supprimerBrouillon = async (id, e) => {
    e.stopPropagation();
    if (confirm("Supprimer définitivement ce rapport ?")) {
      await deleteDoc(doc(db, "brouillons", id));
      if (idBrouillonActif === id) setIdBrouillonActif('');
      chargerListeBrouillons(user.uid);
    }
  };

  const handleObjetChange = (e) => {
    const texteObjet = e.target.value;
    const titreAutomatique = texteObjet ? (texteObjet.length > 45 ? texteObjet.substring(0, 45) + '...' : texteObjet) : 'Nouveau Rapport Vierge';
    setBrouillon({ ...brouillon, objet: texteObjet, titre: titreAutomatique });
  };

  const executerEnregistrementManuel = async () => {
    if (!user || !idBrouillonActif) return;
    setEnCoursEnregistrement(true);
    setProgressionSave(10);
    const intervalle = setInterval(() => setProgressionSave(p => (p >= 90 ? 90 : p + 15)), 100);
    try {
      await setDoc(doc(db, "brouillons", idBrouillonActif), { ...brouillon, idAuteur: user.uid, redacteur: nomCompletAuteur });
      clearInterval(intervalle);
      setProgressionSave(100);
      setTimeout(() => {
        setEnCoursEnregistrement(false);
        setProgressionSave(0);
        setIdBrouillonActif('');
        chargerListeBrouillons(user.uid);
      }, 400);
    } catch (err) {
      clearInterval(intervalle);
      setEnCoursEnregistrement(false);
      alert("Erreur de sauvegarde.");
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthMsg({ type: '', text: '' });
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      setAuthMsg({ type: 'error', text: "Identifiants incorrects." });
    }
  };

  const handlePieceJointeUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const nouvellePiece = { nom: file.name, taille: (file.size / 1024).toFixed(1) + " KB" };
    setBrouillon({ ...brouillon, piecesJointes: [...(brouillon.piecesJointes || []), nouvellePiece] });
  };

  const handleImageUpload = (files, indexPartie) => {
    if (!files || files.length === 0) return;
    const rawFiles = Array.from(files);
    let imagesTraitees = [];
    let compteurs = 0;
    
    rawFiles.forEach(file => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target.result;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_DIMENSION = 2000;
          let width = img.width;
          let height = img.height;
          
          if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
            if (width > height) {
              height = Math.round(height * (MAX_DIMENSION / width));
              width = MAX_DIMENSION;
            } else {
              width = Math.round(width * (MAX_DIMENSION / height));
              height = MAX_DIMENSION;
            }
          }
          
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, width, height);
          
          imagesTraitees.push({ 
            url: canvas.toDataURL('image/jpeg', 0.85), 
            nom: file.name 
          });
          
          compteurs++;
          if (compteurs === rawFiles.length) {
            setBrouillon(current => {
              const nParties = [...current.parties];
              const imagesExistantes = nParties[indexPartie].images || [];
              const nouvellesImages = imagesTraitees.filter(newImg => 
                !imagesExistantes.some(exist => (exist.url || exist) === newImg.url)
              );
              nParties[indexPartie].images = [...imagesExistantes, ...nouvellesImages];
              return { ...current, parties: nParties };
            });
          }
        };
      };
      reader.readAsDataURL(file);
    });
  };

  const deplacerPartie = (index, direction) => {
    const nParties = [...brouillon.parties];
    const cible = direction === 'MONTER' ? index - 1 : index + 1;
    if (cible < 0 || cible >= nParties.length) return;
    const temp = nParties[index];
    nParties[index] = nParties[cible];
    nParties[cible] = temp;
    setBrouillon({ ...brouillon, parties: nParties });
  };

  const handleToggleEmail = (mail, estAlerte) => {
    if (emailsSelectionnes.includes(mail)) {
      setEmailsSelectionnes(emailsSelectionnes.filter(m => m !== mail));
    } else {
      if (estAlerte && !confirm("⚠️ Attention : Sélection de la DIFFUSION GÉNÉRALE. Confirmez-vous ?")) return;
      setEmailsSelectionnes([...emailsSelectionnes, mail]);
    }
  };

  const handleToggleGroupe = (idGroupe) => {
    const membresGroupe = groupesContacts[idGroupe].membres;
    const mailsGroupe = membresGroupe.map(m => m.mail);
    const tousSelectionnes = mailsGroupe.every(m => emailsSelectionnes.includes(m));

    if (tousSelectionnes) {
      setEmailsSelectionnes(emailsSelectionnes.filter(m => !mailsGroupe.includes(m)));
    } else {
      if (idGroupe === 'autres') {
        const aDiffusion = membresGroupe.find(m => m.alerte);
        if (aDiffusion && !emailsSelectionnes.includes(aDiffusion.mail) && !confirm("⚠️ Le groupe contient la DIFFUSION GÉNÉRALE. Confirmez-vous ?")) return;
      }
      setEmailsSelectionnes([...emailsSelectionnes, ...mailsGroupe.filter(m => !emailsSelectionnes.includes(m))]);
    }
  };

  // --- NOUVEAU: GESTION PDF POUR MAINTENANCE ENGIE ---
  const preparerStructurePDF = () => {
    let pdfContent = [];
    
    if (brouillon.typologie === 'Intervention') {
      const objetFormatte = brouillon.objet ? brouillon.objet.toUpperCase() : 'NON DÉFINI';
      pdfContent.push({ 
        table: { widths: ['*'], body: [[{ text: `RAPPORT D'INTERVENTION : ${objetFormatte}`, fillColor: '#0f172a', color: '#ffffff', alignment: 'center', bold: true, fontSize: 13, margin: [5, 10, 5, 10] }]] }, 
        layout: 'noBorders', 
        margin: [0, 0, 0, 15]
      });
    } else if (brouillon.typologie === 'Maintenance') {
      // PDF spécifique pour la maintenance ENGIE
      const objetFormatte = brouillon.objet ? brouillon.objet.toUpperCase() : 'NON DÉFINI';
      pdfContent.push({ 
        table: { widths: ['*'], body: [[{ text: `RAPPORT DE MAINTENANCE ENGIE : ${objetFormatte}`, fillColor: '#00a0dc', color: '#ffffff', alignment: 'center', bold: true, fontSize: 13, margin: [5, 10, 5, 10] }]] }, 
        layout: 'noBorders', 
        margin: [0, 0, 0, 15]
      });
    }

    const infosGeneralesText = [
      { text: 'INFORMATIONS GÉNÉRALES :\n', fontSize: 11, bold: true, color: '#0f172a', decoration: 'underline' },
      { text: `\nAuteur : `, fontSize: 9, bold: true, color: '#475569' },
      { text: `${nomCompletAuteur}`, fontSize: 10, color: '#0f172a' },
      { text: `\nDate d'édition : `, fontSize: 9, bold: true, color: '#475569' },
      { text: `${new Date().toLocaleDateString()}`, fontSize: 10, color: '#0f172a' },
      { text: `\nTitre : `, fontSize: 9, bold: true, color: '#475569' },
      { text: `${brouillon.titre || 'Sans objet'}`, fontSize: 10, color: '#0f172a' },
      { text: `\nLot concerné : `, fontSize: 9, bold: true, color: '#475569' },
      { text: `${brouillon.lot || 'Non spécifié'}`, fontSize: 10, color: '#0f172a' }
    ];

    if (logoBase64 && typeof logoBase64 === 'string' && logoBase64.startsWith('data:image')) {
      pdfContent.push({
        columns: [
          { image: logoBase64, fit: [140, 90], alignment: 'center', width: '45%', margin: [0, 0, 0, 0] },
          { text: infosGeneralesText, margin: [15, 0, 0, 0], lineHeight: 1.3, width: '55%' }
        ], 
        margin: [0, 0, 0, 10] 
      });
    } else {
      pdfContent.push({ text: infosGeneralesText, margin: [0, 0, 0, 5], lineHeight: 1.3 });
    }

    pdfContent.push({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, strokeWidth: 1.5, strokeColor: '#0f172a' }], margin: [0, 5, 0, 10] });

    if (brouillon.typologie === 'Intervention') {
      if (brouillon.parties && brouillon.parties.length > 0) {
        brouillon.parties.forEach((p) => {
          if (p.titre) {
             pdfContent.push({
              table: { widths: ['*'], body: [[{ text: p.titre.toUpperCase(), color: '#ffffff', bold: true, fontSize: 11, margin: [5, 4, 5, 4] }]] },
              layout: 'noBorders',
              fillColor: '#1e293b',
              margin: [0, 5, 0, 10]
            });
          }
          if (p.contenu) pdfContent.push({ text: p.contenu, fontSize: 10, lineHeight: 1.4, color: '#334155', margin: [5, 0, 5, 15] });
              
          if (p.images && p.images.length > 0) {
            const validImages = p.images.filter(img => img && (typeof img === 'string' ? img.startsWith('data:image') : img.url?.startsWith('data:image')));
            
            if (validImages.length >= 2) {
              let cells = [];
              for (let i = 0; i < validImages.length; i += 2) {
                let row = [];
                
                const img1 = validImages[i];
                const url1 = typeof img1 === 'string' ? img1 : img1.url;
                row.push({ image: url1, fit: [240, 300], alignment: 'center', margin: [2, 2, 2, 2] });
                
                if (validImages[i + 1]) {
                  const img2 = validImages[i + 1];
                  const url2 = typeof img2 === 'string' ? img2 : img2.url;
                  row.push({ image: url2, fit: [240, 300], alignment: 'center', margin: [2, 2, 2, 2] });
                } else { 
                  row.push({ text: '', margin: [2, 2, 2, 2] }); 
                }
                cells.push(row);
              }
              pdfContent.push({ table: { widths: ['50%', '50%'], body: cells }, layout: { hLineWidth: () => 1, vLineWidth: () => 1, hLineColor: () => '#e2e8f0', vLineColor: () => '#e2e8f0' }, margin: [0, 5, 0, 20] });
            
            } else if (validImages.length === 1) {
              const img1 = validImages[0];
              const url1 = typeof img1 === 'string' ? img1 : img1.url;
              
              pdfContent.push({ 
                table: { widths: ['*'], body: [[{ 
                  image: url1, 
                  fit: [500, 600], 
                  alignment: 'center', 
                  margin: [2, 2, 2, 2], 
                  fillColor: '#ffffff' 
                }]] }, 
                layout: { hLineWidth: () => 1, vLineWidth: () => 1, hLineColor: () => '#e2e8f0', vLineColor: () => '#e2e8f0' }, margin: [0, 5, 0, 20] 
              });
            }
          }
        });
      }
    } else if (brouillon.typologie === 'Maintenance') {
      // --- TABLEAU DE MAINTENANCE POUR PDF ---
      pdfContent.push(
        { text: 'DÉTAIL DE LA MAINTENANCE', fontSize: 11, bold: true, color: '#ffffff', fillColor: '#00a0dc', margin: [5, 4, 5, 4] },
        { text: brouillon.objet || 'Revue des équipements techniques.', fontSize: 10, lineHeight: 1.4, color: '#334155', margin: [5, 8, 5, 20] }
      );

      const tableBody = [
        [
          { text: 'Équipement / Tâche', bold: true, fillColor: '#f1f5f9' }, 
          { text: 'Statut', bold: true, fillColor: '#f1f5f9' }, 
          { text: 'Action effectuée/requise', bold: true, fillColor: '#f1f5f9' }, 
          { text: 'Notes', bold: true, fillColor: '#f1f5f9' }
        ]
      ];

      if (brouillon.maintenanceTasks) {
        brouillon.maintenanceTasks.forEach(task => {
          let colorStatut = '#334155';
          if(task.statut === 'OK') colorStatut = '#16a34a';
          if(task.statut === 'Défaut') colorStatut = '#ef4444';
          if(task.statut === 'A surveiller') colorStatut = '#eab308';

          tableBody.push([
            { text: task.equipement || '-', fontSize: 10 },
            { text: task.statut, fontSize: 10, color: colorStatut, bold: true },
            { text: task.action || '-', fontSize: 10 },
            { text: task.notes || '-', fontSize: 10 }
          ]);
        });
      }

      pdfContent.push({
        table: { headerRows: 1, widths: ['30%', '15%', '25%', '30%'], body: tableBody },
        layout: 'lightHorizontalLines', margin: [0, 0, 0, 20]
      });

    } else { // typologie === 'ROI'
      pdfContent.push(
        { text: 'ANALYSE DE RENTABILITÉ ÉLECTRIQUE', fontSize: 11, bold: true, color: '#ffffff', fillColor: '#1e293b', margin: [5, 4, 5, 4] },
        { text: brouillon.objet || 'Rentabilité énergétique de l\'éclairage du site.', fontSize: 10, lineHeight: 1.4, color: '#334155', margin: [5, 8, 5, 20] },
        { table: { widths: ['40%', '30%', '30%'], body: [[{ text: 'Indicateur Énergétique', bold: true, fillColor: '#0f172a', color: '#ffffff' }, { text: 'Situation Actuelle', bold: true, fillColor: '#0f172a', color: '#ffffff' }, { text: 'Situation Projetée', bold: true, fillColor: '#0f172a', color: '#ffffff' }], ['Consommation Annuelle', `${Math.round(consoActuelleKwh).toLocaleString()} kWh`, `${Math.round(consoProjeteeKwh).toLocaleString()} kWh`], ['Coût Financier Énergie', `${Math.round(coutActuelAn).toLocaleString()} €`, `${Math.round(coutProjeteAn).toLocaleString()} €`], [{ text: 'Économie annuelle générée', bold: true, fillColor: '#f8fafc' }, { text: `${Math.round(consoActuelleKwh - consoProjeteeKwh).toLocaleString()} kWh/an`, bold: true, fillColor: '#f8fafc' }, { text: `${Math.round(economieAnnuelle).toLocaleString()} €/an`, bold: true, fillColor: '#f8fafc', color: '#16a34a' }]] }, layout: 'lightHorizontalLines', margin: [0, 0, 0, 20] },
        { table: { widths: ['*'], body: [[{ text: `TEMPS DE RETOUR SUR INVESTISSEMENT PROJETÉ : ~${Math.round(tempsRoiMois)} MOIS\n(Sur un montant d'investissement estimé à ${invest.toLocaleString()} € HT)`, fontSize: 11, bold: true, color: '#ffffff', fillColor: '#0f172a', alignment: 'center', margin: [10, 8, 10, 8] }]] }, layout: 'noBorders', margin: [0, 10, 0, 0] }
      );
    }

    if (brouillon.piecesJointes && brouillon.piecesJointes.length > 0) {
      pdfContent.push(
        {
          table: { widths: ['*'], body: [[{ text: 'ANNEXES COMPLÉMENTAIRES INDEXÉES', color: '#ffffff', bold: true, fontSize: 11, margin: [5, 4, 5, 4] }]] },
          layout: 'noBorders',
          fillColor: '#1e293b',
          margin: [0, 35, 0, 10]
        },
        { table: { widths: ['*', 'auto'], body: [[{ text: 'Nom(s) des fichier(s) joint(s)', bold: true, fillColor: '#f1f5f9' }, { text: 'Taille', bold: true, fillColor: '#f1f5f9' }], ...brouillon.piecesJointes.map(f => [{ text: `• ${f.nom}`, fontSize: 10, color: '#334155' }, { text: f.taille, fontSize: 9, color: '#64748b', alignment: 'right' }])] }, layout: 'lightHorizontalLines', margin: [0, 0, 0, 15] }
      );
    }
    return pdfContent;
  };

  const genererPDF = async () => {
    setEnCoursGenerationPDF(true);
    await new Promise(resolve => setTimeout(resolve, 500));
    
    try {
      const pdfContent = preparerStructurePDF(); 
      
      const docDefinition = { 
        content: pdfContent, 
        pageSize: 'A4', 
        pageMargins: [40, 40, 40, 60],
        footer: function(currentPage, pageCount) {
          if (logoBase64 && typeof logoBase64 === 'string' && logoBase64.startsWith('data:image')) {
            return {
              columns: [
                { text: '', width: '*' }, 
                { 
                  image: logoBase64, 
                  fit: [25, 25], 
                  margin: [0, 3, 10, 0], 
                  width: 'auto' 
                },
                { 
                  text: `${brouillon.titre || 'Rapport'} - ${new Date().toLocaleDateString()} - ${nomCompletAuteur}`, 
                  fontSize: 8, 
                  color: '#64748b', 
                  margin: [0, 10, 40, 0],
                  width: 'auto' 
                }
              ],
              margin: [0, 10, 0, 0]
            };
          } else {
             return {
              text: `${brouillon.titre || 'Rapport'} - ${new Date().toLocaleDateString()} - ${nomCompletAuteur}`, 
              fontSize: 8, 
              alignment: 'right', 
              color: '#64748b', 
              margin: [40, 10, 40, 0]
            };
          }
        },
        defaultStyle: { font: 'Roboto' } 
      };
      
      const auteurClean = nomCompletAuteur.replace(/\s+/g, '_');
      const objetClean = (brouillon.objet || 'rapport')
        .slice(0, 50)
        .replace(/[<>:"\/\\|?*]/g, '') 
        .replace(/\s+/g, '_');
        
      const nomFichierPDF = `${auteurClean}-${objetClean}.pdf`;

      pdfMake.createPdf(docDefinition).download(nomFichierPDF);
    } catch (error) {
      console.error("Erreur PDF:", error);
      alert("Erreur critique PDF : La génération a été interrompue. Une image est trop complexe ou corrompue.");
    } finally {
      setEnCoursGenerationPDF(false);
    }
  };

  const declencherEmailOutlook = () => {
    if (emailsSelectionnes.length === 0) {
      alert("❌ Veuillez sélectionner au moins un destinataire.");
      return;
    }
    try {
      const destinataires = emailsSelectionnes.join(';');
      const corpsTexteHTML = `Bonjour,\n\nVeuillez trouver ci-joint le rapport officiel de la DTSE concernant : "${brouillon.objet || 'Intervention technique'}".\n\nLot technique : ${brouillon.lot || 'Non spécifié'}\nDate du rapport : ${new Date().toLocaleDateString()}\n\nRestant à votre disposition.\n\nCordialement,\n\n${nomCompletAuteur}\nDTSE - DIRECTION TECHNIQUE DES SALLES ET DE L'EXPLOITATION`;
      
      const mailtoUrl = `mailto:${destinataires}?subject=${encodeURIComponent(`[DTSE] Rapport ${brouillon.lot || ''} : ${brouillon.titre}`)}&body=${encodeURIComponent(corpsTexteHTML)}`;
      
      window.location.href = mailtoUrl;
      
      // On génère le PDF juste après pour que l'utilisateur l'ait en téléchargement et l'attache manuellement.
      genererPDF();
    } catch (err) {
      console.error(err);
      alert("Impossible de préparer l'email.");
    }
  };

  // --- NOUVEAU: FONCTION D'ENVOI AUTOMATIQUE PAR FIREBASE ---
  const envoyerEmailAvecPieceJointe = async () => {
    if (emailsSelectionnes.length === 0) {
      alert("❌ Veuillez sélectionner au moins un destinataire.");
      return;
    }

    // 1. Avertissement temporaire
    alert("Ceci est la fonction préparée pour l'envoi Firebase Cloud Functions.\n\nPour que cela fonctionne, vous devez configurer une Cloud Function Firebase et un service (Nodemailer/SendGrid). Le PDF va être généré en Base64.");

    setEnCoursEnvoiMail(true);
    
    try {
      const pdfContent = preparerStructurePDF();
      const docDefinition = { content: pdfContent, defaultStyle: { font: 'Roboto' } };
      
      const pdfDocGenerator = pdfMake.createPdf(docDefinition);
      
      // Récupération du PDF en base64 pour l'envoi par API API
      pdfDocGenerator.getBase64(async (dataBase64) => {
        
        /*  === DEBUT DU CODE A DECOMMENTER QUAND LE BACKEND EST PRET ===
        const payload = {
          to: emailsSelectionnes,
          subject: `[DTSE] Rapport ${brouillon.lot || ''} : ${brouillon.titre}`,
          body: `Bonjour, veuillez trouver ci-joint le rapport...`,
          attachmentBase64: dataBase64,
          attachmentName: 'rapport-dtse.pdf'
        };

        const response = await fetch('URL_DE_TA_CLOUD_FUNCTION_FIREBASE', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if(response.ok) {
           alert("Email envoyé avec succès !");
        } else {
           alert("Erreur lors de l'envoi côté serveur.");
        }
        === FIN DU CODE A DECOMMENTER === */

        console.log("PDF Base64 prêt à être envoyé :", dataBase64.substring(0, 100) + "...");
        setEnCoursEnvoiMail(false);
      });

    } catch(err) {
      console.error(err);
      setEnCoursEnvoiMail(false);
    }
  };

  return (
    <>
      <style>{`
        @keyframes rotateSpinner { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
        @keyframes fadeInApp { 0% { opacity: 0; transform: translateY(10px); } 100% { opacity: 1; transform: translateY(0); } }
        * { box-sizing: border-box; }
        
        body { margin: 0; background-color: #ffffff; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
        
        .card { background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 25px; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.05), 0 4px 6px -4px rgba(0,0,0,0.025); }
        .input-base { width: 100%; padding: 14px; margin-top: 6px; border: 1.5px solid #cbd5e1; border-radius: 8px; font-size: 14px; outline: none; transition: all 0.2s; background: #ffffff; color:#0f172a; }
        .input-base:focus { border-color: #3b82f6; box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1); }
        .input-disabled { background-color: #f8fafc; color: #64748b; font-weight: 600; border: 1px solid #e2e8f0; }
        .label-base { font-size: 11px; font-weight: 700; text-transform: uppercase; color: #64748b; letter-spacing: 0.5px; }
        
        .btn { padding: 14px 22px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; transition: all 0.2s; border: none; display: flex; align-items: center; justify-content: center; gap: 8px; }
        .btn-primary { background-color: #0f172a; color: #ffffff; }
        .btn-primary:hover { background-color: #1e293b; transform: translateY(-2px); box-shadow: 0 10px 15px -3px rgba(15,23,42,0.15); }
        .btn-secondary { background-color: #f8fafc; color: #0f172a; border: 1.5px solid #0f172a; }
        .btn-secondary:hover { background-color: #f1f5f9; transform: translateY(-2px); }
        .btn-outline { background-color: #ffffff; color: #64748b; border: 1.5px solid #e2e8f0; }
        .btn-outline:hover { border-color: #cbd5e1; color: #0f172a; }
        
        .grid-layout { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; }
        .partie-container { display: flex; flex-direction: row; gap: 25px; margin-bottom: 25px; padding: 25px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff; box-shadow: 0 2px 4px rgba(0,0,0,0.02); }
        .partie-controls { display: flex; flex-direction: column; gap: 10px; justify-content: center; align-items: center; border-right: 1.5px dashed #cbd5e1; padding-right: 20px; }
        
        @media (max-width: 600px) {
          .partie-container { flex-direction: column; gap: 15px; padding: 15px; }
          .partie-controls { flex-direction: row; border-right: none; padding-right: 0; border-bottom: 1.5px dashed #cbd5e1; padding-bottom: 15px; }
          .card { padding: 15px; }
        }
      `}</style>

      {chargement && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div style={{ width: '40px', height: '40px', border: '3px solid #e2e8f0', borderTop: '3px solid #3b82f6', borderRadius: '50%', animation: 'rotateSpinner 0.8s linear infinite' }}></div>
        </div>
      )}

      {enCoursGenerationPDF && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(255,255,255,0.95)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 9998 }}>
          <div style={{ width: '45px', height: '45px', border: '3px solid #e2e8f0', borderTop: '3px solid #0f172a', borderRadius: '50%', animation: 'rotateSpinner 0.6s linear infinite', marginBottom: '25px' }}></div>
          <p style={{ fontWeight: 'bold', textTransform: 'uppercase', fontSize: '13px', letterSpacing: '1.5px', color: '#0f172a' }}>Mise en page du rapport PDF...</p>
        </div>
      )}

      {enCoursEnvoiMail && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(255,255,255,0.95)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 9998 }}>
          <div style={{ width: '45px', height: '45px', border: '3px solid #e2e8f0', borderTop: '3px solid #3b82f6', borderRadius: '50%', animation: 'rotateSpinner 0.6s linear infinite', marginBottom: '25px' }}></div>
          <p style={{ fontWeight: 'bold', textTransform: 'uppercase', fontSize: '13px', letterSpacing: '1.5px', color: '#3b82f6' }}>Envoi automatique en cours...</p>
        </div>
      )}

      {enCoursEnregistrement && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(255,255,255,0.95)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', zIndex: 9998 }}>
          <p style={{ fontWeight: 'bold', textTransform: 'uppercase', fontSize: '13px', letterSpacing: '1.5px', color: '#0f172a', marginBottom: '20px' }}>Sauvegarde Cloud sécurisée...</p>
          <div style={{ width: '280px', height: '8px', backgroundColor: '#e2e8f0', borderRadius: '10px', overflow: 'hidden' }}>
            <div style={{ width: `${progressionSave}%`, height: '100%', backgroundColor: '#3b82f6', transition: 'width 0.1s linear' }}></div>
          </div>
        </div>
      )}

      <div style={{ display: chargement ? 'none' : 'block' }}>
        {!user ? (
          <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', animation: 'fadeInApp 0.5s ease-out' }}>
            <div className="card" style={{ width: '100%', maxWidth: '420px', padding: '50px 35px' }}>
              <div style={{ textAlign: 'center', marginBottom: '40px' }}>{logoBase64 ? <img src={logoBase64} alt="DTSE" style={{ maxWidth: '280px', maxHeight: '140px', objectFit: 'contain' }} /> : <h1 style={{color: '#0f172a', margin:0, fontSize: '32px'}}>DTSE</h1>}</div>
              <h2 style={{ fontSize: '14px', textTransform: 'uppercase', letterSpacing: '1.5px', textAlign: 'center', marginBottom: '30px', color: '#64748b' }}>Accès Privé Équipe</h2>
              <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div>
                  <label className="label-base">E-mail Professionnel</label>
                  <input type="email" placeholder="nom@cm-pp.fr" className="input-base" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <div>
                  <label className="label-base">Mot de passe</label>
                  <input type="password" placeholder="••••••••" className="input-base" value={password} onChange={(e) => setPassword(e.target.value)} required />
                </div>
                {authMsg.text && <p style={{ color: '#ef4444', fontSize: '13px', margin: '0', fontWeight: 'bold' }}>{authMsg.text}</p>}
                <button type="submit" className="btn btn-primary" style={{ marginTop: '10px' }}>Se connecter</button>
              </form>
            </div>
          </div>
        ) : (
          <div style={{ padding: '30px 20px', maxWidth: '960px', margin: 'auto', backgroundColor: '#ffffff', minHeight: '100vh', animation: 'fadeInApp 0.4s ease-out' }}>
            
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', marginBottom: '40px', gap: '15px' }}>
              {logoBase64 && <img src={logoBase64} alt="Logo" style={{ maxWidth: '260px', maxHeight: '120px', objectFit: 'contain' }} />}
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '15px' }}>
                <span style={{ fontSize: '13px', fontWeight: 'bold', color: '#0f172a', backgroundColor: '#f1f5f9', padding: '8px 16px', borderRadius: '20px' }}>👤 {nomCompletAuteur}</span>
                {idBrouillonActif && (
                  <button onClick={() => { if (confirm("Quitter le rapport actif ?")) setIdBrouillonActif(''); }} className="btn btn-secondary">🗂️ Menu Principal</button>
                )}
                <button onClick={() => signOut(auth)} className="btn btn-outline">Déconnexion</button>
              </div>
            </div>

            {!idBrouillonActif ? (
              <div className="card" style={{ borderTop: '4px solid #0f172a' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', flexWrap: 'wrap', gap: '15px' }}>
                  <h3 style={{ fontSize: '14px', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '1px', margin: 0, color: '#0f172a' }}>Rapports de l'auteur ({listeBrouillons.length} / 10 max)</h3>
                  <button onClick={creerNouveauBrouillon} className="btn btn-primary">+ Nouveau rapport</button>
                </div>
                {listeBrouillons.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
                    {listeBrouillons.map(b => (
                      <div key={b.id} onClick={() => selectionnerBrouillon(b.id)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '20px 25px', border: '1px solid #e2e8f0', borderRadius: '12px', backgroundColor: '#ffffff', cursor: 'pointer', transition: 'all 0.2s' }} onMouseOver={e => {e.currentTarget.style.boxShadow='0 10px 15px -3px rgba(0,0,0,0.05)'; e.currentTarget.style.borderColor='#cbd5e1';}} onMouseOut={e => {e.currentTarget.style.boxShadow='none'; e.currentTarget.style.borderColor='#e2e8f0';}}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <span style={{ fontWeight: 'bold', fontSize: '15px', color: '#0f172a' }}>📂 {b.titre || '(Objet non rédigé)'}</span>
                          <span style={{ fontSize: '12px', color: '#64748b' }}>Lot : <strong style={{color: '#3b82f6'}}>{b.lot || 'Non renseigné'}</strong> | {b.typologie}</span>
                        </div>
                        <button onClick={(e) => supprimerBrouillon(b.id, e)} style={{ background: '#fee2e2', border: 'none', color: '#ef4444', height: '36px', width: '36px', borderRadius: '50%', fontSize: '16px', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background 0.2s' }} onMouseOver={e => e.currentTarget.style.background='#fecaca'} onMouseOut={e => e.currentTarget.style.background='#fee2e2'}>✕</button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: '60px 20px', color: '#64748b', border: '2px dashed #cbd5e1', borderRadius: '12px', backgroundColor: '#f8fafc', fontSize: '14px', fontWeight: '500' }}>Aucun rapport actif dans votre cloud sécurisé.</div>
                )}
              </div>
            ) : (
              <div className="card" style={{ padding: '40px' }}>
                <div className="grid-layout" style={{ marginBottom: '25px' }}>
                  <div>
                    <label className="label-base">Type de document</label>
                    <select className="input-base" value={brouillon.typologie} onChange={(e) => setBrouillon({ ...brouillon, typologie: e.target.value })}>
                      <option value="Intervention">Rapport d'intervention</option>
                      {/* NOUVEAU: Option Maintenance */}
                      <option value="Maintenance">Suivi de Maintenance ENGIE</option>
                      <option value="ROI">Calculateur de ROI Éclairage</option>
                    </select>
                  </div>
                  <div>
                    <label className="label-base">Nom du fichier généré (Objet)</label>
                    <input type="text" className="input-base input-disabled" value={brouillon.titre} disabled />
                  </div>
                </div>

                <div className="grid-layout" style={{ marginBottom: '30px' }}>
                  <div>
                    <label className="label-base">Auteur</label>
                    <input type="text" className="input-base input-disabled" value={nomCompletAuteur} disabled />
                  </div>
                  <div>
                    <label className="label-base">Lot technique concerné</label>
                    <select className="input-base" value={brouillon.lot} onChange={(e) => setBrouillon({ ...brouillon, lot: e.target.value })}>
                      <option value="">-- Choisir le lot technique --</option>
                      <option value="CFO">CFO</option><option value="CFA">CFA</option><option value="CVC">CVC</option><option value="PLB">PLB</option><option value="Etanchéité">Etanchéité</option><option value="Structure">Structure</option><option value="Autres">Autres</option>
                    </select>
                  </div>
                </div>

                <div style={{ marginBottom: '40px' }}>
                  <label className="label-base">Objet du rapport :</label>
                  <textarea className="input-base" placeholder="Description détaillée de l'objet..." value={brouillon.objet} onChange={handleObjetChange} style={{ height: '90px', fontFamily: 'inherit', resize: 'vertical' }} />
                </div>

                {brouillon.typologie === 'Intervention' ? (
                  <div style={{ borderTop: '2px solid #f1f5f9', paddingTop: '35px' }}>
                    {brouillon.parties.map((partie, index) => (
                      <div key={index} className="partie-container">
                        <div className="partie-controls">
                          <button onClick={() => deplacerPartie(index, 'MONTER')} disabled={index === 0} className="btn-outline" style={{ padding: '8px 12px', borderRadius: '8px' }}>▲</button>
                          <span style={{ fontSize: '14px', fontWeight: 'bold', color: '#0f172a' }}>{index + 1}</span>
                          <button onClick={() => deplacerPartie(index, 'DESCENDRE')} disabled={index === brouillon.parties.length - 1} className="btn-outline" style={{ padding: '8px 12px', borderRadius: '8px' }}>▼</button>
                          {brouillon.parties.length > 1 && (
                            <button onClick={() => { const nParties = brouillon.parties.filter((_, i) => i !== index); setBrouillon({ ...brouillon, parties: nParties }); }} className="btn-outline" style={{ padding: '8px 12px', borderRadius: '8px', color: '#ef4444', borderColor: '#fca5a5', marginTop: '10px' }}>✕</button>
                          )}
                        </div>
                        <div style={{ flex: 1 }}>
                          <input className="input-base" placeholder="Titre de la section..." value={partie.titre} onChange={(e) => { const nParties = [...brouillon.parties]; nParties[index].titre = e.target.value; setBrouillon({ ...brouillon, parties: nParties }); }} style={{ fontWeight: 'bold', marginBottom: '15px', backgroundColor: '#f8fafc' }} />
                          <textarea className="input-base" value={partie.contenu} placeholder="Description technique..." onChange={(e) => { const nParties = [...brouillon.parties]; nParties[index].contenu = e.target.value; setBrouillon({ ...brouillon, parties: nParties }); }} style={{ height: '130px', fontSize: '14px', marginBottom: '20px', fontFamily: 'inherit', resize: 'vertical' }} />
                          
                          <div style={{ display: 'flex', gap: '15px', flexWrap: 'wrap' }}>
                            {partie.images && partie.images.map((img, idx) => {
                               const imageUrl = typeof img === 'string' ? img : img.url;
                               return (
                                <div key={idx} style={{ position: 'relative', border: '1px solid #cbd5e1', borderRadius: '10px', overflow: 'hidden', width: '120px', height: '120px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
                                  <img src={imageUrl} alt="Aperçu" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                  <button onClick={() => { const nParties = [...brouillon.parties]; nParties[index].images = nParties[index].images.filter((_, i) => i !== idx); setBrouillon({ ...brouillon, parties: nParties }); }} style={{ position: 'absolute', top: 5, right: 5, background: 'rgba(15,23,42,0.85)', color: '#ffffff', border: 'none', borderRadius: '50%', width: '24px', height: '24px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
                                </div>
                               );
                            })}
                            <div onClick={() => document.getElementById(`file-upload-${index}`).click()} style={{ width: '120px', height: '120px', border: '2px dashed #cbd5e1', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', backgroundColor: '#f8fafc', transition: 'all 0.2s' }} onMouseOver={e => {e.currentTarget.style.backgroundColor='#f1f5f9'; e.currentTarget.style.borderColor='#94a3b8';}} onMouseOut={e => {e.currentTarget.style.backgroundColor='#f8fafc'; e.currentTarget.style.borderColor='#cbd5e1';}}>
                              <span style={{ fontSize: '32px', color: '#94a3b8' }}>+</span>
                              <input id={`file-upload-${index}`} type="file" multiple accept="image/*" onChange={(e) => handleImageUpload(e.target.files, index)} style={{ display: 'none' }} />
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                    <button onClick={() => setBrouillon({ ...brouillon, parties: [...brouillon.parties, { titre: '', contenu: '', images: [] }] })} className="btn btn-secondary" style={{ width: '100%', borderStyle: 'dashed', padding: '20px', color: '#475569', fontSize: '13px' }}>+ Ajouter une nouvelle section technique</button>
                  </div>
                ) : brouillon.typologie === 'Maintenance' ? (
                  // --- NOUVEAU: UI MAINTENANCE ENGIE ---
                  <div style={{ borderTop: '2px solid #f1f5f9', paddingTop: '35px' }}>
                    <h4 style={{ marginBottom: '15px' }}>Détail des équipements vérifiés</h4>
                    {brouillon.maintenanceTasks?.map((task, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: '10px', marginBottom: '15px', alignItems: 'center', flexWrap: 'wrap', backgroundColor: '#f8fafc', padding: '15px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                        <input className="input-base" style={{ flex: 2, marginTop: 0 }} placeholder="Nom équipement..." value={task.equipement} onChange={(e) => { const nTasks = [...brouillon.maintenanceTasks]; nTasks[idx].equipement = e.target.value; setBrouillon({...brouillon, maintenanceTasks: nTasks}); }} />
                        <select className="input-base" style={{ flex: 1, marginTop: 0 }} value={task.statut} onChange={(e) => { const nTasks = [...brouillon.maintenanceTasks]; nTasks[idx].statut = e.target.value; setBrouillon({...brouillon, maintenanceTasks: nTasks}); }}>
                          <option value="OK">🟢 OK</option>
                          <option value="A surveiller">🟠 A surveiller</option>
                          <option value="Défaut">🔴 Défaut</option>
                        </select>
                        <input className="input-base" style={{ flex: 2, marginTop: 0 }} placeholder="Action effectuée/requise..." value={task.action} onChange={(e) => { const nTasks = [...brouillon.maintenanceTasks]; nTasks[idx].action = e.target.value; setBrouillon({...brouillon, maintenanceTasks: nTasks}); }} />
                        <input className="input-base" style={{ flex: 2, marginTop: 0 }} placeholder="Notes / Détails..." value={task.notes} onChange={(e) => { const nTasks = [...brouillon.maintenanceTasks]; nTasks[idx].notes = e.target.value; setBrouillon({...brouillon, maintenanceTasks: nTasks}); }} />
                        
                        <button onClick={() => { const nTasks = brouillon.maintenanceTasks.filter((_, i) => i !== idx); setBrouillon({...brouillon, maintenanceTasks: nTasks}); }} style={{ background: 'transparent', border: 'none', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', fontSize: '18px' }}>✕</button>
                      </div>
                    ))}
                    <button onClick={() => setBrouillon({ ...brouillon, maintenanceTasks: [...(brouillon.maintenanceTasks || []), { equipement: '', statut: 'OK', action: '', notes: '' }] })} className="btn btn-secondary" style={{ width: '100%', borderStyle: 'dashed', padding: '15px', color: '#475569', fontSize: '13px' }}>+ Ajouter un équipement</button>
                  </div>
                ) : (
                  // --- MODIFIÉ: AFFICHAGE DES CALCULS DE ROI EN DIRECT ---
                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '12px', padding: '35px', backgroundColor: '#f8fafc', marginBottom: '35px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '25px' }}>
                      <label className="label-base">Nbr luminaires: <input type="number" className="input-base" value={brouillon.nbrLuminaires} onChange={(e) => setBrouillon({ ...brouillon, nbrLuminaires: Number(e.target.value) })} /></label>
                      <label className="label-base">Puissance actuelle (W): <input type="number" className="input-base" value={brouillon.puissanceActuelle} onChange={(e) => setBrouillon({ ...brouillon, puissanceActuelle: Number(e.target.value) })} /></label>
                      <label className="label-base">Puissance LED (W): <input type="number" className="input-base" value={brouillon.puissanceProjetee} onChange={(e) => setBrouillon({ ...brouillon, puissanceProjetee: Number(e.target.value) })} /></label>
                      <label className="label-base">Coût élec (€/kWh): <input type="number" step="0.01" className="input-base" value={brouillon.coutKwh} onChange={(e) => setBrouillon({ ...brouillon, coutKwh: Number(e.target.value) })} /></label>
                      <label className="label-base" style={{ gridColumn: '1 / -1' }}>Devis total estimé (€ HT): <input type="number" className="input-base" value={brouillon.investissement} onChange={(e) => setBrouillon({ ...brouillon, investissement: Number(e.target.value) })} style={{ fontSize: '16px', fontWeight: 'bold' }} /></label>
                    </div>

                    <div style={{ marginTop: '30px', padding: '20px', backgroundColor: '#ffffff', border: '2px solid #16a34a', borderRadius: '8px' }}>
                      <h4 style={{ margin: '0 0 15px 0', color: '#16a34a' }}>Résultat Estimé (En direct)</h4>
                      <p style={{ margin: '5px 0' }}><strong>Économie d'énergie :</strong> {Math.round(consoActuelleKwh - consoProjeteeKwh).toLocaleString()} kWh/an</p>
                      <p style={{ margin: '5px 0' }}><strong>Économie financière :</strong> <span style={{ color: '#16a34a', fontWeight: 'bold' }}>{Math.round(economieAnnuelle).toLocaleString()} €/an</span></p>
                      <p style={{ margin: '5px 0' }}><strong>Temps de retour (ROI) :</strong> {Math.round(tempsRoiMois)} mois</p>
                    </div>
                  </div>
                )}

                <div style={{ marginTop: '45px', borderTop: '2px solid #f1f5f9', paddingTop: '35px' }}>
                  <label className="label-base">Pièces jointes indexées</label>
                  <div style={{ border: '2px dashed #cbd5e1', borderRadius: '12px', padding: '30px', textAlign: 'center', backgroundColor: '#f8fafc', cursor: 'pointer', marginTop: '15px', transition: 'all 0.2s' }} onClick={() => document.getElementById('pj-upload').click()} onMouseOver={e => e.currentTarget.style.backgroundColor='#f1f5f9'} onMouseOut={e => e.currentTarget.style.backgroundColor='#f8fafc'}>
                    <span style={{ fontSize: '14px', fontWeight: '600', color: '#475569' }}>📎 Associer des documents complémentaires (Devis, Word, Excel, PDF...)</span>
                    <input id="pj-upload" type="file" accept=".xls,.xlsx,.doc,.docx,.pdf,.txt" onChange={handlePieceJointeUpload} style={{ display: 'none' }} />
                  </div>
                  {brouillon.piecesJointes && brouillon.piecesJointes.length > 0 && (
                    <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {brouillon.piecesJointes.map((f, i) => (
                        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', border: '1px solid #e2e8f0', borderRadius: '10px', backgroundColor: '#ffffff', fontSize: '14px', boxShadow: '0 2px 4px rgba(0,0,0,0.02)' }}>
                          <span>• <strong>{f.nom}</strong> <span style={{ color: '#64748b', fontSize: '12px', marginLeft: '10px' }}>({f.taille})</span></span>
                          <button onClick={() => { const nPj = brouillon.piecesJointes.filter((_, idx) => idx !== i); setBrouillon({ ...brouillon, piecesJointes: nPj }); }} style={{ background: '#fee2e2', border: 'none', padding: '6px 12px', borderRadius: '6px', color: '#ef4444', fontWeight: 'bold', cursor: 'pointer', fontSize: '12px' }}>Retirer</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid-layout" style={{ marginTop: '50px' }}>
                  <button onClick={executerEnregistrementManuel} className="btn btn-secondary" style={{ padding: '20px' }}>💾 Sauvegarder le Brouillon</button>
                  <button onClick={genererPDF} className="btn btn-primary" style={{ padding: '20px', backgroundColor: '#3b82f6' }}>🖨️ Générer le rapport PDF</button>
                </div>

                <div style={{ marginTop: '50px', borderTop: '2px solid #e2e8f0', paddingTop: '40px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '15px', marginBottom: '30px' }}>
                    <div>
                      <h4 style={{ fontSize: '15px', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '1px', margin: 0, color: '#0f172a' }}>📬 Diffusion par E-mail</h4>
                      <p style={{ fontSize: '12px', color: '#64748b', margin: '6px 0 0 0' }}>Cochez les contacts pour générer automatiquement l'envoi.</p>
                    </div>
                    
                    <div style={{ display: 'flex', gap: '10px' }}>
                      {/* BOUTON OUTLOOK CLASSIQUE */}
                      <button onClick={declencherEmailOutlook} className="btn btn-outline">
                         Ouvrir via Outlook
                      </button>
                      
                      {/* NOUVEAU BOUTON FIREBASE (AUTOMATIQUE AVEC PJ) */}
                      <button onClick={envoyerEmailAvecPieceJointe} className="btn btn-primary" style={{ backgroundColor: '#1e293b' }}>
                        📧 Envoyer Automatiquement ({emailsSelectionnes.length})
                      </button>
                    </div>

                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '25px' }}>
                    {Object.keys(groupesContacts).map(cleGroupe => {
                      const groupe = groupesContacts[cleGroupe];
                      const tousCoches = groupe.membres.map(m => m.mail).every(m => emailsSelectionnes.includes(m));

                      return (
                        <div key={cleGroupe} style={{ border: '1px solid #e2e8f0', borderRadius: '12px', backgroundColor: '#f8fafc', padding: '25px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #e2e8f0', paddingBottom: '15px', marginBottom: '20px' }}>
                            <span style={{ fontSize: '14px', fontWeight: 'bold', color: '#0f172a' }}>{groupe.titre}</span>
                            <button onClick={() => handleToggleGroupe(cleGroupe)} className="btn" style={{ padding: '8px 16px', fontSize: '11px', backgroundColor: tousCoches ? '#cbd5e1' : '#0f172a', color: tousCoches ? '#0f172a' : '#ffffff' }}>
                              {tousCoches ? 'Tout décocher' : 'Sélectionner le groupe'}
                            </button>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
                            {groupe.membres.map(contact => {
                              const coche = emailsSelectionnes.includes(contact.mail);
                              return (
                                <div key={contact.id} onClick={() => handleToggleEmail(contact.mail, contact.alerte)} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '14px 16px', border: coche ? '2px solid #3b82f6' : '1px solid #cbd5e1', borderRadius: '8px', backgroundColor: coche ? '#eff6ff' : '#ffffff', cursor: 'pointer', transition: 'all 0.15s' }}>
                                  <input type="checkbox" checked={coche} readOnly style={{ accentColor: '#3b82f6', pointerEvents: 'none', width: '16px', height: '16px' }} />
                                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                                    <span style={{ fontSize: '13px', fontWeight: 'bold', color: contact.alerte && coche ? '#ef4444' : '#0f172a' }}>{contact.label}</span>
                                    <span style={{ fontSize: '11px', color: '#64748b' }}>{contact.mail}</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
