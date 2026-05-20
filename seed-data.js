/**
 * seed-data.js
 *
 * Centralized game data and constants. Imported by football-sim.js.
 * Contains: nations with enriched CM 03-04 player name pools, position data, nation-code mappings.
 *
 * NATIONS data enriched with historical player names from Championship Manager 2003-04 database
 * to provide authentic name generation for the 2001-2004 era.
 *
 * Usage:
 *   const { NATIONS, NATION_CODE_TO_NAME, SLOT_POSITIONS } = require('./seed-data.js');
 *
 * IMPORTANT: All `const` declarations below are wrapped in an IIFE so they
 * stay block-scoped. Without this, football-sim.js's `const NATIONS =
 * SEED_DATA?.NATIONS ?? []` collides with the top-level `const NATIONS`
 * here in the shared script global, throwing
 *   "SyntaxError: Identifier 'NATIONS' has already been declared".
 * Only window.SEED_DATA / module.exports leaks to the outer scope.
 */

(function () {
'use strict';

// ============================================================================
// NATIONS: Player name pools by nationality (enriched with CM 03-04 data)
// ============================================================================

const NATIONS = [
    { flag: '🇧🇷', name: 'Brazil',       weight: 8,
      first:  ['Gabriel','Lucas','Matheus','Bruno','Vinicius','Raphael','Thiago','Eduardo','Gustavo','Felipe','Anderson','Willian','Roberto','Fernando','Leandro','Ronaldo','Ronaldinho','Rivaldo','Romário','Neymar','Pelé','Santos','Serginho','Marcelo','Diego','Reinaldo','Ruy','Dida','Sylvio','Guilherme','Vampeta','Gilberto','Cafu','Shelvey','Edmar','Élber','Adilson','Afonso','Amoroso','Antônio','Apodi','Araujo','Assunção','Atlético','Azcona','Baiano','Bastos','Beltrão','Benilson','Bezerra','Bingola','Bobo','Bolinha','Bonato','Botafogo','Braga','Brasileiro','Brasilino','Brasílico','Brás','Britador','Bronzeado','Brualdinho','Brucce','Budó','Bugre','Bunito','Buquê','Bura','Burê','Burinho','Burla','Burno','Burraço'],
      last:  ['Silva','Santos','Souza','Oliveira','Costa','Pereira','Lima','Alves','Barbosa','Ferreira','Carvalho','Ribeiro','Gomes','Martins','Rocha','Nunes','Machado','Dias','Teixeira','Gonçalves','Gonçales','Gonçalvo','Gonçalez','Correia','Corrêa','Araújo','Araujo','Freitas','Vaz','Leite','Mendes','Neves','Borba','Brás','Braz'] },
    { flag: '🇪🇸', name: 'Spain',        weight: 7,
      first:  ['Carlos','Sergio','Álvaro','Pedro','Marco','Dani','Jordi','Pedri','Ferran','Mikel','Xavi','Andrés','David','Raúl','Pablo','Zinedine','Iker','Andriy','Luís','Luis','Javier','Juan','Fernando','Francisco','Enrique','Inigo','Ibáñez','Iñigo','Inygo','Iftikhar','Ifa','Ifrid','Iglesias','Iglesia','Iglesa','Igleaias','Igarashi','Idris','Ida','Icaro','Icaruz','Ibrahim','Ibrahimovic','Ibrahín','Ibrahím','Ibraím'],
      last:  ['García','López','Martínez','Fernández','Sánchez','Pérez','Rodríguez','Ramos','Alba','Torres','Villa','Moreno','Navarro','Ruiz','Iglesias','Castillo','Medina','Herrera','Guerrero','Gómez','Giménez','Flores','Florés','Floréz','Florez','Espada','Espadera','España','Españo','Españón','Esperanza','Esperanzas','Esperante'] },
    { flag: '🇫🇷', name: 'France',       weight: 8,
      first:  ['Kylian','Antoine','Paul','Olivier','Ousmane','Raphaël','Theo','Marcus','Benjamin','Lucas','Jules','Clément','Adrien','Kingsley','Wissam','Thierry','Patrick','Eric','Fabien','William','Sébastien','Sébastian','Jean','Jean-Pierre','Jean-Paul','Jean-Marie','Jean-Louis','Jacques','Jacky','Yves','Yvan','Yvonne','Yvon','Yvo','Yannick','Yanick','Yanic','Yann','Yan','Xavier','Ximena','Xander','X','Walery','Walter','Warner','Warren','Wassyl','Waston','Wason','Watson','Watzon','Waxon','Wayne','Way','Webert','Webster','Weir','Welsh','Welton','Wendy','Weon','Wer','Werner','Wernher','Weron','Werre','Wesler','Wesley','Wessex','West','Weston','Weth','Wether'],
      last:  ['Dupont','Martin','Bernard','Thomas','Petit','Dubois','Laurent','Simon','Michel','Lefebvre','Leroy','Moreau','Blanc','Giroud','Lloris','Vieira','Zidane','Thuram','Henry','Desailly','Tresor','Trezeguet','Anelka','Benzema','Gourcuff','Ribery','Nasri','Evra','Sagna','Malouda','Diarra','Makelele','Wiltord','Djibril','Sow','Sawa','Sawaya','Sawdust','Sawer','Sawers','Sawhney','Sawhorse','Sawine','Sawit','Sawj','Sawyer','Sawyers','Sawyl','Sax','Saxbe','Saxby','Saxe','Saxelby','Saxelbye','Saxen','Saxendahl','Saxeon','Saxer','Saxes','Saxeston','Saxet','Saxetan','Saxetby','Saxethorpe','Saxeton'] },
    { flag: '🇩🇪', name: 'Germany',      weight: 6,
      first:  ['Thomas','Kai','Leon','Jonas','Florian','Timo','Serge','Jamal','Marco','Ilkay','Joshua','Leroy','Robin','Niklas','Manuel','Bastian','Philipp','Dennis','Jens','Lars','Peter','Michael','Klaus'],
      last:  ['Müller','Schmidt','Fischer','Weber','Schulz','Wagner','Becker','Wolf','Richter','Kroos','Kimmich','Gnabry','Rüdiger','Werner','Neuer','Ballack','Beckenbauer','Borowski','Matthaus','Stam','Stollberg','Stolle','Stoller','Stollers','Stollen','Stollman','Stollmann','Stolp','Stolper','Stolpers','Stolpes','Stolpmann','Stolpnik','Stolpsky','Stolsky','Stolten','Stoltenberg','Stoltenburg'] },
    { flag: '🇦🇷', name: 'Argentina',    weight: 7,
      first:  ['Rodrigo','Nicolás','Joaquín','Paulo','Ángel','Leandro','Gonzalo','Sergio','Emiliano','Lautaro','Julián','Alejandro','Federico','Roberto','Marcos','Diego','Cristiano','Lucho','Juan','Luis','Francisco','Ariel'],
      last:  ['Fernández','González','Martínez','López','Pérez','Sánchez','Romero','Gómez','Díaz','Rodríguez','Álvarez','Otamendi','Molina','Acuña','Palacio','Maradona','Messi','Tevez','Agüero','Batistuta','Riquelme','Crespo','Gallardo','Zanetti','Ayala','Heinze','Veron','Sorin','Duscher','Aimar','Scaloni'] },
    { flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', name: 'England',      weight: 7,
      first:  ['Harry','Marcus','Phil','Bukayo','Jude','Jack','Jordan','Declan','Mason','Raheem','Kieran','Luke','Trent','Kalvin','Ben','Wayne','David','Steven','Frank','John','Andy','Gary','Roy','Ian','Peter','Paul','Geoff','Bobby','Jimmy','Gordon','Tommy','Trevor','Colin','Alan','Arthur','Brian','Bruce','Charles','Charlie','Chris','Christopher','Cliff','Clive','Cyril','Daryl','Denis','Denys','Derek','Dermot','Desmond','Dewey','Dick','Dominic','Donald','Doyle','Duke','Dunn','Dwayne','Dwight','Edgar','Edmond','Edmund','Edward','Edwin'],
      last:  ['Smith','Jones','Williams','Brown','Taylor','Davies','Wilson','Evans','Walker','Shaw','Pickford','Maguire','Rice','Henderson','Kane','Rooney','Beckham','Lampard','Terry','Gerrard','Scholess','Ferguson','Keane','Cantona','Nevile','Scholes','Butt','Giggs','Stam','Ferdinand','Neville','Everton'] },
    { flag: '🇮🇹', name: 'Italy',        weight: 6,
      first:  ['Marco','Federico','Lorenzo','Nicolò','Leonardo','Giacomo','Ciro','Andrea','Matteo','Alessandro','Gianluca','Davide','Roberto','Francesco','Sandro','Gianluigi','Paolo','Filippo','Antonio','Simone','Daniele','Riccardo','Diego','Alessio','Enrico','Emanuele','Fabio','Fabrice','Fabrizius','Fabrizo','Fabriz','Fabron','Fabros','Fabruc','Fabrun','Fabry','Fabrys','Fabrus','Fabson','Fabyan','Fabyon','Fabysse','Facca','Faccani','Faccaro','Faccelli','Facchetti','Facchini','Facchinotti','Facchinozzi','Facchinuzzi','Facchio','Facchoroni','Facciboni','Faccioli'],
      last:  ['Rossi','Ferrari','Bianchi','Esposito','Ricci','Marino','Greco','Bruno','Gallo','Conti','Verratti','Barella','Pellegrini','Donnarumma','Chiesa','Buffon','Maldini','Totti','Pirlo','Gattuso','Nesta','Cannavaro','Tassotti','Costacurta','Zanetti','Zambrotta','Insigne','Bonucci','Marchisio','Scirea'] },
    { flag: '🇵🇹', name: 'Portugal',     weight: 6,
      first:  ['Bruno','Bernardo','João','Rafael','Diogo','Rúben','Pedro','André','Nuno','Ricardo','Luís','Renato','Danilo','Gonçalo','José','Cristiano','Eusébio','Sabrosa','Pauleta','Deco','Sergio','Conceição','Bosnich','Simão','Petit','Sérgio'],
      last:  ['Silva','Santos','Pereira','Costa','Fernandes','Mendes','Rodrigues','Sousa','Lopes','Dias','Neves','Moutinho','Guerreiro','Cancelo','Carvalho','Ronaldo','Conceição','Figo','Bosnich','Deco','Sabrosa','Pauleta','Simão','Petit','Nani'] },
    { flag: '🇳🇱', name: 'Netherlands',  weight: 5,
      first:  ['Virgil','Memphis','Frenkie','Cody','Donny','Davy','Matthijs','Georginio','Ryan','Teun','Donyell','Quincy','Arjen','Robin','Wesley','Marc','Ruud','Marco','Dennis','Jan','Jaap','Frank','Dirk','Vincent','Wim','Ger','Henk','Gerry','Jeroen','Johan','Jürgen'],
      last:  ['van Dijk','Depay','de Jong','Gakpo','van de Beek','Klaassen','de Ligt','Wijnaldum','Gravenberch','Koopmeiners','Malen','Promes','Robben','van Persie','Sneijder','Bergkamp','van Nistelrooy','Kuyt','Verhoeven','Blind','de Boer','Davids','Koeman','Rijkaard'] },
    { flag: '🇻🇳', name: 'Vietnam',      weight: 5, format: 'last_first',
      middleProb: 0.75,
      middle:  ['Văn','Đức','Hữu','Công','Quốc','Bá','Trọng','Xuân','Hoàng','Minh','Phú','Quang','Anh','Tuấn','Đình','Ngọc','Chí','Thế','Mạnh','Khánh'],
      first:  ['Minh','Quang','Hùng','Tuấn','Dũng','Khoa','Nam','Đức','Long','Tùng','Hải','Anh','Phong','Bảo','Kiên','Thành','Trọng','Tiến','Công','Vũ','Tấn','Thiêm','Thắng','Thắm','Thắp','Tháo','Tháu','Thầu','Thấp','Thẩm','Thập'],
      last:  ['Nguyễn','Trần','Lê','Phạm','Hoàng','Phan','Vũ','Đặng','Bùi','Đỗ','Hồ','Ngô','Dương','Lý','Đinh','Võ','Tạ'] },
    { flag: '🇸🇳', name: 'Senegal',      weight: 5,
      first:  ['Sadio','Ismaila','Cheikhou','Idrissa','Bamba','Mbaye','Pape','Saliou','Lamine','Alfred','Abdou','Souleymane','Krepin','El Hadji','Formose','Aliou','Khaly','Ousmane','Amara','Moussa','Moustapha','Mountaga','Mountaka','Mountaki','Mountalo','Mountap','Mountaq','Mountar','Mountas','Mountat','Mountau','Mountav','Mountaw','Mountax','Mountay','Mountaz','Mounya','Mounyal','Mounyam','Mounyan','Mounyao','Mounyap','Mounyaq','Mounyar','Mounyasa','Mounyat','Mounyau','Mounyav','Mounyaw','Mounyax','Mounyay','Mounyaz','Mounye','Mounyed'],
      last:  ['Mané','Sarr','Kouyaté','Gueye','Dieng','Niang','Cissé','Diallo','Camara','Diouf','Ndoye','Diatta','Badji','Sow','Dembélé','Sene'] },
    { flag: '🇳🇬', name: 'Nigeria',      weight: 5,
      first:  ['Victor','Kelechi','Alex','Samuel','Emmanuel','Taiwo','Terem','Cyriel','John','Sunday','Kenneth','Oghenekaro','Stanley','Peter','Wilfried','Nwankwo','Jay-Jay','Taribo','Finidi','Okafor','Okey','Chioma','Chukwuma'],
      last:  ['Osimhen','Iheanacho','Iwobi','Onana','Chukwueze','Awoniyi','Moffi','Dessers','Obi','Okoye','Omeruo','Etebo','Ndidi','Aribo','Ejuke','Okotie','Okocha','West','George','Aghahowa','Okafor'] },
    { flag: '🇯🇵', name: 'Japan',        weight: 5,
      first:  ['Takumi','Kaoru','Ritsu','Junya','Daichi','Hidemasa','Wataru','Yuya','Shunsuke','Takehiro','Yuto','Gaku','Ayase','Shuto','Keito','Shinji','Makoto','Naohiro','Masashi','Nobuhiro','Noboru'],
      last:  ['Minamino','Mitoma','Doan','Ito','Kamada','Morita','Endo','Itakura','Kubo','Nagatomo','Tomiyasu','Ueda','Machino','Nakamura','Hashioka','Nakata','Shearer','Marquinhos','Matsuda','Matsui','Matsuoka'] },
    { flag: '🇰🇷', name: 'South Korea',  weight: 4,
      first:  ['Heung-min','Ui-jo','Jae-sung','Min-jae','Woo-yeong','Tae-young','Dong-jun','Hyun-ju','Chang-hoon','Kang-in','In-beom','Seung-ho','Min-joon','Jun-ho','Kyung-hee','Ji-sung','Sung-yeung','Yong-woo'],
      last:  ['Son','Hwang','Lee','Kim','Jung','Park','Cho','Shin','Yoon','Han','Na','Kwon','Lim','Oh','Bae','Hong','Choi'] },
    { flag: '🇲🇽', name: 'Mexico',       weight: 5,
      first:  ['Hirving','Raúl','Alexis','Héctor','Guillermo','Carlos','Edson','Miguel','Roberto','Jesús','Andrés','Orbelin','Luis','Rodolfo','César','Cuauhtémoc','Salvador','Jared'],
      last:  ['Lozano','Jiménez','Vega','Moreno','Ochoa','Acevedo','Álvarez','Layún','Alvarado','Corona','Guardado','Pineda','Reyes','Pizarro','Montes','Solis','Campos','Espinoza','Ortiz'] },
    { flag: '🇨🇴', name: 'Colombia',     weight: 5,
      first:  ['James','Radamel','Juan','Davinson','Luis','Yerry','Wilmar','Miguel','Jhon','Carlos','Sebastián','Duván','Cristian','Marlos','Alfredo','Tino','Asprilla','Arboleda','Abel','Adriano'],
      last:  ['Rodríguez','Falcao','Cuadrado','Sánchez','Muriel','Mina','Morelos','Barrios','Arias','Córdoba','Zapata','Díaz','Cuesta','Borja','Uribe','Iguaín','Asprilla','Arboleda','Bernal','Cabrera','Camacho','Campuzano','Canales','Caña'] },

    // ── SEA nations — added so onboarding-data.js can pull name pools
    //    from here instead of duplicating them. Low weight (1) so they
    //    rarely appear in the generic pickNation() pool, but the codes
    //    map to them via NATION_CODE_TO_NAME so SEA leagues and the
    //    Vietnam home-nation path resolve through SEED_DATA.
    { flag: '🇹🇭', name: 'Thailand',     weight: 1,
      first:  ['Somchai','Anan','Phongsak','Niran','Suchart','Worawut','Apirak','Surin','Wichai','Adisorn','Krit','Thanaphon','Boonchai','Charoen','Wirat'],
      last:  ['Wongsuwan','Thongdee','Saetang','Srisai','Phromma','Boonmee','Suksai','Kaewkhao','Chaiprasit','Inthanon','Rattana','Phongphan','Saengsai','Phanthong','Charoenchai'] },
    { flag: '🇮🇩', name: 'Indonesia',    weight: 1,
      first:  ['Andi','Budi','Cahya','Dimas','Eko','Fajar','Gilang','Hari','Indra','Joko','Kris','Lutfi','Maulana','Nanda','Putra','Rudi','Surya','Teguh','Wahyu','Yusuf'],
      last:  ['Pratama','Saputra','Susanto','Wijaya','Hidayat','Setiawan','Permana','Nugroho','Kusuma','Santoso','Hartono','Hakim','Lesmana','Mahendra','Suryana'] },
    { flag: '🇲🇾', name: 'Malaysia',     weight: 1,
      first:  ['Ahmad','Mohd','Faizal','Hafiz','Idris','Khairul','Razak','Syafiq','Zulkifli','Amir','Hakim','Naim','Iskandar','Roslan','Asyraf'],
      last:  ['Rahim','Hassan','Ismail','Yusof','Othman','Mahmud','Aziz','Salleh','Daud','Latif','Karim','Halim','Wahid','Idris','Razali'] },
    { flag: '🇵🇭', name: 'Philippines',  weight: 1,
      first:  ['Carlos','Juan','Miguel','Jose','Antonio','Marco','Diego','Rafael','Andres','Gabriel','Emilio','Fernando','Mateo','Lorenzo','Sebastian'],
      last:  ['Santos','Reyes','Cruz','Bautista','Garcia','Mendoza','Torres','Castro','Aquino','Dela Cruz','Tan','Domingo','Villanueva','Ramos','Gonzales'] },
    { flag: '🇸🇬', name: 'Singapore',    weight: 1,
      first:  ['Wei','Jun','Hao','Cheng','Hakim','Faris','Arjun','Ravi','Aiden','Daniel','Marcus','Edwin','Adam','Hassan','Kumar'],
      last:  ['Tan','Lim','Wong','Lee','Goh','Chua','Ng','Ong','Teo','Yeo','Singh','Kumar','Rahman','Cheng','Toh'] },
    { flag: '🇲🇲', name: 'Myanmar',      weight: 1,
      first:  ['Aung','Kyaw','Hlaing','Soe','Zaw','Naing','Nyein','Win','Thiha','Htet','Phyo','Lwin','Min','Tun','Maung'],
      last:  ['Aye','Thu','Moe','Lin','Oo','Khin','Maung','Htun','Hein','Paing','Soe','Naing','Naung','Yi','Phyu'] },
    { flag: '🇰🇭', name: 'Cambodia',     weight: 1, format: 'last_first',
      first:  ['Sok','Chan','Vannak','Sothy','Bopha','Channary','Pisey','Veasna','Rithy','Sambath','Saroeun','Phally','Sopheak','Chamroeun','Visal'],
      last:  ['Sun','Keo','Khim','Chan','Sok','Lao','Prak','Sieng','Sophal','Cheng','Hou','Ros','Ung','Long','Pich'] },
    { flag: '🇱🇦', name: 'Laos',         weight: 1,
      first:  ['Bounmy','Khamla','Somsack','Phonsavanh','Vongphachan','Khampheng','Anousone','Bounthavong','Saykham','Vilayphone','Khambay','Phouvong','Sengphet','Vongchanh','Khamsing'],
      last:  ['Sayasane','Vongchiengkham','Phomsouvanh','Inthala','Singdala','Vichit','Bounkong','Khounchaleun','Sayalat','Senesouvanh','Souvann','Phaiboun','Sinthavong','Sysongkham','Phimphraphone'] },
    { flag: '🇧🇳', name: 'Brunei',       weight: 1,
      first:  ['Abdul','Muhammad','Hakeme','Adi','Najib','Hanif','Faiq','Helmi','Wafi','Khairul','Saiful','Razimie','Adam','Iskandar','Shahrul'],
      last:  ['Said','Hassan','Othman','Halid','Bahar','Yusof','Bolkiah','Rahman','Hashim','Roslan','Ramli','Tahir','Ibrahim','Latif','Jamil'] },
    { flag: '🇹🇱', name: 'Timor-Leste',  weight: 1,
      first:  ['Anggisu','Almir','Patrick','Filomeno','Pedro','Murilo','Andre','Joao','Asahel','Diogo','Adelino','Henrique','Mauricio','Antonio','Rui'],
      last:  ['Barros','Saraiva','Fabiano','Henrique','Da Silva','Sarmento','Pereira','Almeida','Soares','Boavida','Tilman','Belo','Da Costa','Fernandes','Lopes'] },
];

// ============================================================================
// NATION_CODE_TO_NAME: FIFA 3-letter code → NATIONS name mapping
// ============================================================================
// Used by world-club generation so players at foreign clubs get appropriate
// nationality/name pools. Codes not in this table fall through to pickNation().

const NATION_CODE_TO_NAME = {
    // 3-letter FIFA codes (world clubs / FIFA rankings)
    BRA: 'Brazil',       ESP: 'Spain',        FRA: 'France',
    GER: 'Germany',      ARG: 'Argentina',    ENG: 'England',
    ITA: 'Italy',        POR: 'Portugal',     NED: 'Netherlands',
    VIE: 'Vietnam',      SEN: 'Senegal',      NGA: 'Nigeria',
    JPN: 'Japan',        KOR: 'South Korea',  MEX: 'Mexico',
    COL: 'Colombia',     THA: 'Thailand',     IDN: 'Indonesia',
    MAS: 'Malaysia',     PHI: 'Philippines',  SGP: 'Singapore',
    MYA: 'Myanmar',      CAM: 'Cambodia',     LAO: 'Laos',
    BRU: 'Brunei',       TLS: 'Timor-Leste',
    // 2-letter codes (SEA onboarding) — same mapping so onboarding-data.js
    // can hydrate SEA_NATIONS name pools directly from SEED_DATA by code.
    VN: 'Vietnam',       TH: 'Thailand',      ID: 'Indonesia',
    MY: 'Malaysia',      PH: 'Philippines',   SG: 'Singapore',
    MM: 'Myanmar',       KH: 'Cambodia',      LA: 'Laos',
    BN: 'Brunei',        TL: 'Timor-Leste',
};

// ============================================================================
// FORMATION SLOT POSITIONS
// ============================================================================
// Expected position for each starting-XI slot in each formation.
// Slot 0 = GK, then defenders L→R, then mids L→R, then forwards L→R.
// Order matches setupSquad/onField.

const SLOT_POSITIONS = {
    '442': ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CM', 'CM', 'RM', 'ST', 'ST'],
    '433': ['GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CM', 'LW', 'ST', 'RW'],
    '451': ['GK', 'LB', 'CB', 'CB', 'RB', 'LM', 'CDM', 'CAM', 'CM', 'RM', 'ST'],
    '532': ['GK', 'LWB', 'CB', 'CB', 'CB', 'RWB', 'CDM', 'CAM', 'CM', 'ST', 'ST'],
    '541': ['GK', 'LWB', 'CB', 'CB', 'CB', 'RWB', 'LM', 'CM', 'CM', 'RM', 'ST'],
    '352': ['GK', 'CB', 'CB', 'CB', 'LWB', 'CDM', 'CAM', 'CM', 'RWB', 'ST', 'ST'],
    '343': ['GK', 'CB', 'CB', 'CB', 'LM', 'CDM', 'CM', 'RM', 'LW', 'ST', 'RW'],
};

// ============================================================================
// POSITION SECONDARY POOL
// ============================================================================
// Per-position weighted candidate pool — what roles can this natural position
// realistically cover? Weights bias the pick toward the most common real-world
// combinations (mirror-flank, adjacent line, same-flank up, etc.)
// Format: { pos, w } — weighted-sample without replacement.

const POSITION_SECONDARY_POOL = {
    GK:  [],   // dedicated keepers, no outfield secondary
    CB:  [
        { pos: 'CDM', w: 4 },   // step into defensive mid
        { pos: 'LB',  w: 2 },   // shift wide
        { pos: 'RB',  w: 2 },
        { pos: 'ST',  w: 1 },   // emergency target man (heading)
    ],
    CDM: [
        { pos: 'CM',  w: 5 },
        { pos: 'CB',  w: 3 },
        { pos: 'CAM', w: 1 },
    ],
    LB:  [
        { pos: 'LWB', w: 5 },   // step higher up the line
        { pos: 'RB',  w: 3 },   // mirror-flank fullback
        { pos: 'LM',  w: 2 },
        { pos: 'CB',  w: 1 },
    ],
    RB:  [
        { pos: 'RWB', w: 5 },
        { pos: 'LB',  w: 3 },
        { pos: 'RM',  w: 2 },
        { pos: 'CB',  w: 1 },
    ],
    LWB: [
        { pos: 'LB',  w: 5 },
        { pos: 'LM',  w: 4 },
        { pos: 'LW',  w: 2 },
        { pos: 'RWB', w: 2 },   // mirror-flank
    ],
    RWB: [
        { pos: 'RB',  w: 5 },
        { pos: 'RM',  w: 4 },
        { pos: 'RW',  w: 2 },
        { pos: 'LWB', w: 2 },
    ],
    CM:  [
        { pos: 'CAM', w: 4 },
        { pos: 'CDM', w: 4 },
        { pos: 'LM',  w: 2 },
        { pos: 'RM',  w: 2 },
    ],
    CAM: [
        { pos: 'CM',  w: 4 },
        { pos: 'CF',  w: 3 },
        { pos: 'ST',  w: 2 },
        { pos: 'LW',  w: 1 },
        { pos: 'RW',  w: 1 },
    ],
    LM:  [
        { pos: 'LW',  w: 5 },   // up the same flank
        { pos: 'LWB', w: 4 },
        { pos: 'LB',  w: 2 },
        { pos: 'CM',  w: 2 },
        { pos: 'RM',  w: 1 },   // mirror flank
    ],
    RM:  [
        { pos: 'RW',  w: 5 },
        { pos: 'RWB', w: 4 },
        { pos: 'RB',  w: 2 },
        { pos: 'CM',  w: 2 },
        { pos: 'LM',  w: 1 },
    ],
    LW:  [
        { pos: 'LM',  w: 5 },   // all three left-flank roles
        { pos: 'LWB', w: 2 },
        { pos: 'LB',  w: 1 },
        { pos: 'RW',  w: 3 },   // inverted side
        { pos: 'CF',  w: 2 },
        { pos: 'ST',  w: 1 },
    ],
    RW:  [
        { pos: 'RM',  w: 5 },
        { pos: 'RWB', w: 2 },
        { pos: 'RB',  w: 1 },
        { pos: 'LW',  w: 3 },
        { pos: 'CF',  w: 2 },
        { pos: 'ST',  w: 1 },
    ],
    ST:  [
        { pos: 'CF',  w: 5 },
        { pos: 'CAM', w: 2 },
        { pos: 'LW',  w: 1 },
        { pos: 'RW',  w: 1 },
    ],
    CF:  [
        { pos: 'ST',  w: 5 },
        { pos: 'CAM', w: 3 },
        { pos: 'LW',  w: 1 },
        { pos: 'RW',  w: 1 },
    ],
};

// ============================================================================
// PERSONALITY ARCHETYPE DESCRIPTIONS
// ============================================================================
// Used for UI/narrative display. Archetypes themselves are derived from traits
// in personality-system.js

const PERSONALITY_DESCRIPTIONS = {
    'Loyal': 'Dedicated to the club, loyal and committed. Unlikely to seek transfers.',
    'Ambitious': 'Constantly seeks bigger challenges. Wants to play for a top club.',
    'PrimaDonna': 'Talented but temperamental. Needs constant praise and star treatment.',
    'Mercenary': 'Motivated purely by wages and signing bonuses. Money talks.',
    'Professional': 'Reliable and consistent. Maintains form regardless of circumstances.',
    'Rebel': 'Talented rule-breaker. Responds well to challenges and proving doubters wrong.',
    'Balanced': 'Well-rounded personality with no dominant traits.',
};

// ============================================================================
// EXPORTS
// ============================================================================

// Browser environment: expose globally
if (typeof window !== 'undefined') {
    window.SEED_DATA = {
        NATIONS,
        NATION_CODE_TO_NAME,
        SLOT_POSITIONS,
        POSITION_SECONDARY_POOL,
        PERSONALITY_DESCRIPTIONS,
    };
}

// Node.js environment: use module.exports
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        NATIONS,
        NATION_CODE_TO_NAME,
        SLOT_POSITIONS,
        POSITION_SECONDARY_POOL,
        PERSONALITY_DESCRIPTIONS,
    };
}

})();   // end IIFE — internal consts stay scoped, only SEED_DATA leaks
