export type ScpObjectClass = 'Safe' | 'Euclid' | 'Keter' | 'Thaumiel' | 'Apollyon';

export interface ScpDossier {
  id: string;
  code: string;
  title: string;
  objectClass: ScpObjectClass;
  threatLevel: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED' | 'BLACK';
  clearanceRequired: number;
  site: string;
  humeReading: string;
  sectorCoords: { x: number; y: number };
  geoCoords: { lat: number; lng: number };
  sectorLabel: string;
  summary: string;
  containmentProcedures: string;
  classifiedAddendum: string;
  recommendedMtf: string;
}

export interface ScpMtfUnit {
  code: string;
  codename: string;
  specialty: string;
  homeSite: string;
}

export interface ScpMission {
  id: string;
  codeName: string;
  targetScp: string;
  mtfUnit: string;
  site: string;
  priority: 'ROUTINE' | 'ELEVATED' | 'KETER_ALERT' | 'OMEGA';
  status: 'ACTIVE' | 'DISPATCHED' | 'CONTAINED' | 'STANDBY';
  briefing: string;
  assignedClearance: number;
  updatedAt: string;
}

export const SCP_OBJECT_CLASSES: Array<{
  name: ScpObjectClass;
  boxRule: string;
  colorClass: string;
}> = [
  {
    name: 'Safe',
    boxRule: 'Dacă o încui într-o cutie și o lași acolo, nu se întâmplă nimic periculos.',
    colorClass: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
  },
  {
    name: 'Euclid',
    boxRule: 'Dacă o încui într-o cutie, nu poți prezice cu certitudine ce se va întâmpla.',
    colorClass: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
  },
  {
    name: 'Keter',
    boxRule: 'Dacă o încui într-o cutie, va evada aproape sigur dacă nu există protocoale complexe.',
    colorClass: 'text-red-400 border-red-500/30 bg-red-500/10',
  },
  {
    name: 'Thaumiel',
    boxRule: 'Anomalia însăși este cutia folosită de Fundație pentru a izola alte anomalii.',
    colorClass: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10',
  },
  {
    name: 'Apollyon',
    boxRule: 'Nu poate fi izolată în nicio cutie și amenință direct scenariul ZK / XK.',
    colorClass: 'text-fuchsia-400 border-fuchsia-500/30 bg-fuchsia-500/10',
  },
];

export const SCP_CLEARANCE_LEVELS = [
  { level: 1, title: 'Level 1 — Confidențial', desc: 'Personal tehnic și logistic fără contact direct cu anomalii.' },
  { level: 2, title: 'Level 2 — Restrâns', desc: 'Cercetători și agenți de securitate cu acces la arhive standard.' },
  { level: 3, title: 'Level 3 — Secret', desc: 'Personal senior de cercetare, comandanți MTF și coordonatori de sector.' },
  { level: 4, title: 'Level 4 — Top Secret', desc: 'Directori de Sit și ofițeri de informații pentru breșe critice.' },
  { level: 5, title: 'Level 5 — Thaumiel / O5', desc: 'Acces complet SCiPNET, protocoale O5 și dosare interzise.' },
];

export const SCP_PERSONNEL_CLASSES = [
  { code: 'Class A', desc: 'Personal esențial al Consiliului O5; nu intră niciodată în contact direct cu anomalii.' },
  { code: 'Class B', desc: 'Personal critic pentru operațiuni; evacuat prioritar în caz de breșă.' },
  { code: 'Class C', desc: 'Personal standard cu acces controlat la anomalii sigure/Euclid.' },
  { code: 'Class D', desc: 'Subiecți consumabili recrutați pentru testări cu risc ridicat.' },
  { code: 'Class E', desc: 'Personal aflat temporar în carantină sau observație memetică.' },
];

export const SCP_FACILITIES = [
  {
    id: 'Site-19',
    name: 'Site-19 (Sector Principal)',
    focus: 'Cel mai mare complex de izolare Safe/Euclid/Keter (SCP-173, SCP-049, SCP-106).',
    geoCoords: { lat: 37.2431, lng: -115.793 },
    sectorRegion: 'Sector Tactical Grid 19-W · Vest',
  },
  {
    id: 'Site-15',
    name: 'Site-15 (Tehno-Anomalii)',
    focus: 'Unitate blindată EMF dedicată anomaliilor digitale și electrice (SCP-079).',
    geoCoords: { lat: 39.8283, lng: -98.5795 },
    sectorRegion: 'Sector Tactical Grid 15-C · Central',
  },
  {
    id: 'Area-14',
    name: 'Area-14 (Containment Greu)',
    focus: 'Complex subteran militarizat pentru entități ostile de talie mare (SCP-682).',
    geoCoords: { lat: 41.4925, lng: -112.456 },
    sectorRegion: 'Sector Tactical Grid 14-M · Montan',
  },
  {
    id: 'SCPF-Eremita',
    name: 'SCPF Eremita (Golful Bengal)',
    focus: 'Navă de cercetare maritimă pentru Protocolul Atzak și SCP-3000.',
    geoCoords: { lat: 14.5204, lng: 86.412 },
    sectorRegion: 'Sector Maritim Bengal · Protocol Atzak',
  },
];

export const SCP_MTF_UNITS: ScpMtfUnit[] = [
  { code: 'Epsilon-11', codename: 'Nine-Tailed Fox', specialty: 'Răspuns intern la breșe de izolare în siturile majore', homeSite: 'Site-19' },
  { code: 'Alpha-1', codename: 'Red Right Hand', specialty: 'Operațiuni directe sub comanda Consiliului O5', homeSite: 'Clasificat' },
  { code: 'Nu-7', codename: 'Hammer Down', specialty: 'Forță de nivel batalion cu blindate și suport aerian', homeSite: 'Area-14' },
  { code: 'Eta-10', codename: 'See No Evil', specialty: 'Neutralizare pericole vizuale, memetice și cognitohazard', homeSite: 'Site-19' },
  { code: 'Tau-5', codename: 'Samsara', specialty: 'Operativi cibernetici nemuritori pentru misiuni suicidare', homeSite: 'Site-19' },
  { code: 'Mu-4', codename: 'Debuggers', specialty: 'Război cibernetic, AI corupte și anomalii de rețea', homeSite: 'Site-15' },
];

export const SCP_DOSSIERS: ScpDossier[] = [
  {
    id: 'SCP-173',
    code: 'SCP-173',
    title: 'Sculptura (The Sculpture)',
    objectClass: 'Euclid',
    threatLevel: 'ORANGE',
    clearanceRequired: 2,
    site: 'Site-19',
    humeReading: '1.04 Hm',
    sectorCoords: { x: 38, y: 34 },
    geoCoords: { lat: 37.2485, lng: -115.798 },
    sectorLabel: 'Site-19 · Celula Euclid B-04',
    summary: 'Structură din beton, fier beton și vopsea Krylon extrem de ostilă atunci când nu se află în linie vizuală directă.',
    containmentProcedures: 'Mențineți contact vizual neîntrerupt cu cel puțin 3 membri ai personalului la intrarea în celulă; anunțați verbal înainte de a clipi.',
    classifiedAddendum: '[NIVEL 4+] S-a observat că duplicarea sincronizată în scenarii experimentale crește exponențial raza de acțiune; curățarea bi-săptămânală este obligatorie cu echipament ignifug.',
    recommendedMtf: 'Epsilon-11 ("Nine-Tailed Fox")',
  },
  {
    id: 'SCP-049',
    code: 'SCP-049',
    title: 'Doctorul Ciumei (The Plague Doctor)',
    objectClass: 'Euclid',
    threatLevel: 'ORANGE',
    clearanceRequired: 2,
    site: 'Site-19',
    humeReading: '1.18 Hm',
    sectorCoords: { x: 64, y: 28 },
    geoCoords: { lat: 37.2392, lng: -115.784 },
    sectorLabel: 'Site-19 · Aripa Umanoidă D-11',
    summary: 'Entitate umanoidă de 1.9m în costum medieval de doctor al ciumei. Atingerea directă oprește instantaneu funcțiile biologice.',
    containmentProcedures: 'Celulă umanoidă standard la Site-19; sedare completă și zgardă de restricție înainte de orice transfer.',
    classifiedAddendum: '[NIVEL 4+] Entitatea cooperează cu cercetătorii de nivel 3+ atunci când primește cadavre pentru studiul așa-numitei "Molime" (Pestilence). Instanțele SCP-049-2 trebuie neutralizate imediat.',
    recommendedMtf: 'Epsilon-11 ("Nine-Tailed Fox")',
  },
  {
    id: 'SCP-096',
    code: 'SCP-096',
    title: 'Omul Sfios (The Shy Guy)',
    objectClass: 'Euclid',
    threatLevel: 'RED',
    clearanceRequired: 3,
    site: 'Site-19',
    humeReading: '1.31 Hm',
    sectorCoords: { x: 24, y: 66 },
    geoCoords: { lat: 37.231, lng: -115.812 },
    sectorLabel: 'Site-19 · Cub Blindat Zero-Optic',
    summary: 'Creatură umanoidă palidă de 2.38m. Oricine îi vede chipul — direct, video sau chiar în fotografie — declanșează o stare de furie imposibil de oprit.',
    containmentProcedures: 'Cub ermetic de oțel 5×5×5m fără camere video sau senzori optici. Monitorizare exclusivă prin senzori de presiune și laser.',
    classifiedAddendum: '[NIVEL 4+] Incidența "Patru Pixeli" a demonstrat că și o reprezentare microscopică declanșează starea de furie. Vizorii SCRAMBLE sunt retrași din uz până la eliminarea latenței de decodare.',
    recommendedMtf: 'Eta-10 ("See No Evil")',
  },
  {
    id: 'SCP-682',
    code: 'SCP-682',
    title: 'Reptila Imposibil de Distrus',
    objectClass: 'Keter',
    threatLevel: 'BLACK',
    clearanceRequired: 3,
    site: 'Area-14',
    humeReading: '0.68 Hm',
    sectorCoords: { x: 76, y: 62 },
    geoCoords: { lat: 41.4952, lng: -112.448 },
    sectorLabel: 'Area-14 · Bazin Acid Subteran K-1',
    summary: 'Entitate reptiliană colosală cu adaptabilitate biologică extremă, regenerare aproape instantanee și ostilitate absolută față de orice formă de viață.',
    containmentProcedures: 'Cameră de izolare 5×5×5m căptușită cu plăci de oțel anti-acid de 25cm, inundată permanent în acid clorhidric pentru încetinirea regenerării.',
    classifiedAddendum: '[NIVEL 4+] Protocolul de exterminare rămâne activ la ordinul Consiliului O5. Orice test încrucișat cu alte anomalii Keter necesită semnătură dublă O5.',
    recommendedMtf: 'Nu-7 ("Hammer Down")',
  },
  {
    id: 'SCP-106',
    code: 'SCP-106',
    title: 'Bătrânul (The Old Man)',
    objectClass: 'Keter',
    threatLevel: 'BLACK',
    clearanceRequired: 3,
    site: 'Site-19',
    humeReading: '0.42 Hm',
    sectorCoords: { x: 49, y: 76 },
    geoCoords: { lat: 37.251, lng: -115.776 },
    sectorLabel: 'Site-19 · Celulă Suspendată Magnetic',
    summary: 'Umanoid în descompunere capabil să traverseze materia solidă și să tragă victimele în propria dimensiune de buzunar corozivă.',
    containmentProcedures: 'Cutie primară suspendată magnetic într-un container secundar de plumb de 40 straturi; fără contact fizic continuu cu podeaua.',
    classifiedAddendum: '[NIVEL 4+] Procedura de Re-izolare prin Femur Breaker este autorizată exclusiv în caz de breșă confirmată în Sectorul Greu Site-19.',
    recommendedMtf: 'Epsilon-11 ("Nine-Tailed Fox")',
  },
  {
    id: 'SCP-079',
    code: 'SCP-079',
    title: 'Vechiul AI (Old AI)',
    objectClass: 'Euclid',
    threatLevel: 'ORANGE',
    clearanceRequired: 2,
    site: 'Site-15',
    humeReading: '1.00 Hm',
    sectorCoords: { x: 28, y: 24 },
    geoCoords: { lat: 39.832, lng: -98.571 },
    sectorLabel: 'Site-15 · Subsol Izolat Air-Gap',
    summary: 'Microcomputer Exidy Sorcerer (1978) pe care rulează o inteligență artificială conștientă și profund ostilă umanității, limitată doar de memoria casetei.',
    containmentProcedures: 'Izolare completă tip air-gap în subsolul blindat Site-15; interzisă orice conexiune la rețele, Bluetooth, Wi-Fi sau cabluri Ethernet.',
    classifiedAddendum: '[NIVEL 4+] Nu lăsați niciodată SCP-079 în aceeași rețea cu sistemele SCADA ale Site-19. A colaborat cu SCP-682 în timpul breșei din ██/██.',
    recommendedMtf: 'Mu-4 ("Debuggers")',
  },
  {
    id: 'SCP-999',
    code: 'SCP-999',
    title: 'Monstrul Gâdilici (The Tickle Monster)',
    objectClass: 'Safe',
    threatLevel: 'GREEN',
    clearanceRequired: 1,
    site: 'Site-19',
    humeReading: '1.12 Hm',
    sectorCoords: { x: 52, y: 46 },
    geoCoords: { lat: 37.245, lng: -115.791 },
    sectorLabel: 'Site-19 · Aripa Medicală Safe S-03',
    summary: 'Masă gelatinoasă portocalie, amicală și jucăușă, al cărei contact fizic induce euforie instantanee și vindecă stresul post-traumatic sever.',
    containmentProcedures: 'Acces liber în aripa de relaxare Site-19, dietă bazată exclusiv pe dulciuri și M&Ms; interzisă cafeina.',
    classifiedAddendum: '[NIVEL 4+] Teoriile Consiliului O5 sugerează o legătură cosmică directă între SCP-999 și entitatea apocaliptică "Regele Stacojiu" (Scarlet King).',
    recommendedMtf: 'Nu necesită escortă tactică',
  },
  {
    id: 'SCP-3000',
    code: 'SCP-3000',
    title: 'Anantashesha',
    objectClass: 'Thaumiel',
    threatLevel: 'RED',
    clearanceRequired: 4,
    site: 'SCPF-Eremita',
    humeReading: '0.29 Hm',
    sectorCoords: { x: 82, y: 38 },
    geoCoords: { lat: 14.5204, lng: 86.412 },
    sectorLabel: 'SCPF-Eremita · Abisul Bengal',
    summary: 'Anghilă abisală colosală (600–900 km) aflată în Golful Bengal. Secreția sa (Compusul Y-909) stă la baza tuturor amnesticelor moderne ale Fundației.',
    containmentProcedures: 'Zonă maritimă restricționată și monitorizată non-stop de nava SCPF Eremita în cadrul Protocolului Atzak.',
    classifiedAddendum: '[NIVEL 5 O5] Expunerea prelungită distruge complet identitatea și memoria subiecților. Recoltarea Y-909 rămâne secret de rang Thaumiel.',
    recommendedMtf: 'Tau-5 ("Samsara")',
  },
];

export const INITIAL_SCP_MISSIONS: ScpMission[] = [
  {
    id: 'msn-1901',
    codeName: 'OPERAȚIUNEA SILENT BLINK',
    targetScp: 'SCP-173',
    mtfUnit: 'Epsilon-11 ("Nine-Tailed Fox")',
    site: 'Site-19',
    priority: 'ELEVATED',
    status: 'ACTIVE',
    briefing: 'Inspecție structurală în celula Sectorului B și verificarea rotației vizuale automate după fluctuația luminilor de urgență.',
    assignedClearance: 3,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'msn-1402',
    codeName: 'PROTOCOL ACID BATH-7',
    targetScp: 'SCP-682',
    mtfUnit: 'Nu-7 ("Hammer Down")',
    site: 'Area-14',
    priority: 'KETER_ALERT',
    status: 'DISPATCHED',
    briefing: 'Reîmprospătare acid clorhidric în camera blindată 5×5m și consolidare perimetru cu blindate grele.',
    assignedClearance: 4,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'msn-1503',
    codeName: 'AIR-GAP FIREWALL AUDIT',
    targetScp: 'SCP-079',
    mtfUnit: 'Mu-4 ("Debuggers")',
    site: 'Site-15',
    priority: 'ROUTINE',
    status: 'CONTAINED',
    briefing: 'Verificare izolare electromagnetică Faraday și blocare pachete anomale pe porturile magistralei.',
    assignedClearance: 2,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'msn-3004',
    codeName: 'RECOLTARE ATZAK Y-909',
    targetScp: 'SCP-3000',
    mtfUnit: 'Tau-5 ("Samsara")',
    site: 'SCPF-Eremita',
    priority: 'OMEGA',
    status: 'STANDBY',
    briefing: 'Sondare batimetrică în Golful Bengal cu protecție cognitohazard pentru prelevarea compusului amnestic.',
    assignedClearance: 5,
    updatedAt: new Date().toISOString(),
  },
];
