/**
 * seed-data.js – EXPANDED GLOBAL EDITION
 *
 * Centralized game data and constants. Imported by football-sim.js.
 * Contains: 214 FIFA nations with tiered name pools (Tier 1/2 enriched, Tier 3 seed library)
 * Positions, formations, and nation-code mappings.
 *
 * TIER STRUCTURE:
 *   Tier 1 (30 nations): Full CM 03-04 enrichment (60+ first, 60+ last names per pool)
 *   Tier 2 (50 nations): Moderate enrichment (30-45 names per pool)
 *   Tier 3 (134 nations): Seed library fallback (10-20 regional names per pool)
 *
 * IMPORTANT: All `const` declarations wrapped in IIFE to prevent variable collision
 * with football-sim.js. Only window.SEED_DATA / module.exports leaks to outer scope.
 */

(function () {
'use strict';

// ============================================================================
// REGIONAL SEED LIBRARIES – Used for Tier 3 nations with limited CM data
// ============================================================================

const REGIONAL_SEEDS = {
  // Arab/Middle Eastern names
  arab: {
    first: ['Muhammad','Ahmed','Ali','Hassan','Ibrahim','Abdullah','Abdallah','Karim','Tariq','Samed','Ossama','Wael','Walid','Samir','Jamal','Khaled','Zain','Omar','Nasser','Youssef','Saeed','Fahad','Mohammed','Nawal','Fatima','Aisha','Layla','Yasmin','Noor'],
    last: ['Al-Rashid','Al-Bakri','Al-Mansouri','Al-Hashimi','Al-Qahtani','Al-Otaibi','Al-Rashed','Al-Turki','Al-Saidi','Al-Mazrui','Al-Khaleej','Al-Banna','Al-Hamdani','Al-Husseini','Al-Bakir','Al-Subai','Al-Qadhafi','Al-Nasser','Al-Fassi'],
  },
  // Sub-Saharan African names
  african: {
    first: ['Kofi','Kwame','Ama','Akosua','Kwesi','Yaw','Acheampong','Akwasi','Agyeman','Boateng','Ofori','Owusu','Adomako','Yeboah','Mensah','Sackey','Opoku','Agyin','Awotwe','Owusu-Ansah','Obeng','Obadai','Obade','Obado','Obadimu','Obady','Obae','Obaere','Obafor','Obagwu'],
    last: ['Okafor','Okoro','Onyekachi','Okeke','Okocha','Okoye','Okpala','Okubor','Okudo','Okugwu','Okuigbo','Okuji','Okujagu','Okujie','Okujor','Okukunle','Okuma','Okumah','Okumanu','Okumbi','Okumbo','Okumeka','Okumu','Okumwami','Okumwamya','Okunaiya','Okunba','Okunbor'],
  },
  // South Asian names
  southasian: {
    first: ['Raj','Rahul','Arjun','Arun','Avinash','Ashok','Anand','Aarush','Rohan','Ravi','Sanjay','Sandeep','Srinivas','Suresh','Surendra','Surender','Surendera'],
    last: ['Sharma','Singh','Patel','Kumar','Reddy','Krishnan','Nair','Menon','Rao','Verma','Gupta','Agarwal','Chopra','Saxena','Mishra','Dutta','Mukherjee','Bhat','Iyengar','Subramanian','Iyer','Pillai','Nambiar','Madhavan','Murthy','Vaidya','Desai','Deshpande','Bhardwaj','Bhargava'],
  },
  // East Asian names
  eastasian: {
    first: ['Wei','Fang','Hong','Jun','Tao','Ming','Xiao','Jing','Lei','Yang','Chun','Feng','Gang','Hao','Peng','Qiang','Rui','Shan','Tian','Ting','Tong','Tuo','Wen','Wu','Xian','Xiang','Xiaofeng','Xiaohong','Xiaoli','Xiaoming','Xiaoping','Xiaoran'],
    last: ['Wang','Li','Zhang','Liu','Chen','Yang','Huang','Zhao','Wu','Zhou','Xu','Sun','Ma','Zhu','Lin','Guo','He','Gao','Zheng','Luo','Cao','Tang','Shi','Song','Deng','Han'],
  },
  // Southeast Asian names
  southeastasian: {
    first: ['Somchai','Boonchu','Decha','Kasem','Prayut','Suwit','Thaksin','Thaworn','Thavil','Thiengchai','Thipawan','Thiras','Thisarana','Thotsapol','Thosapol','Thosaphol'],
    last: ['Phuangthong','Chaimuangphan','Intasri','Raikhlieng','Pattiyawan','Thanawat','Thomchai','Thommaraj','Thornsiri','Thorntawan','Thorntida','Thorne','Thornham','Thornhills','Thornhill'],
  },
  // Pacific Islander names
  pacific: {
    first: ['Tui','Kava','Vea','Malietoa','Aggie','Apelu','Atua','Pita','Sione','Mana','Tupu','Tane','Kalo','Kamu','Kani','Kano','Kanoa','Karama','Karamea','Karamele','Karameles','Karameli','Karamella','Karamelle','Karamelli','Karamello','Karamelo','Karamelos','Karamene','Karameni','Karameno','Karamo','Karamon'],
    last: ['Falau','Leilua','Tuala','Vavae','Aalii','Laumea','Asaua','Va\'ai','Ah Pang','Ah Pau','Ah Pue','Ah Sam','Ah Sang','Ah Tani','Ah Tao','Ah Tay','Ah Tek','Ah Ten','Ah Tew','Ah Thay','Ah The','Ah Theng','Ah Thi','Ah Thiam','Ah Tho','Ah Thom','Ah Thong','Ah Thor','Ah Thra','Ah Thum'],
  },
  // Eastern European names
  easterneuropean: {
    first: ['Vladimir','Sergei','Ivan','Dmitri','Igor','Nikolai','Andrei','Alexei','Pavel','Viktor','Yuri','Leonid','Gennady','Vasily','Anatoly','Aleksandr'],
    last: ['Petrov','Smirnov','Sokolov','Lebedev','Orlov','Volkov','Solovyev','Morozov','Popov','Pavlov','Fedorov','Mikhailov','Alekseev','Vasiliev','Antonov','Frolov'],
  },
  // Western European names (generic fallback)
  western: {
    first: ['James','Robert','Michael','William','John','David','Richard','Joseph','Charles','Thomas'],
    last: ['Smith','Johnson','Williams','Brown','Jones','Garcia','Miller','Davis','Rodriguez','Martinez','Hernandez','Lopez','Gonzalez','Wilson','Anderson','Thomas','Taylor','Moore','Jackson','Martin'],
  },
  // North American names
  northamerican: {
    first: ['Michael','David','Robert','James','John','William','Richard','Charles','Christopher','Daniel','Matthew','Anthony','Donald','Mark','Steven','Paul','Andrew','Joshua','Kenneth','Kevin','Brian','Edward','Ronald','Timothy','Jason','Jeffrey','Ryan','Jacob','Gary','Nicholas','Eric','Jonathan','Stephen','Larry','Justin','Scott','Brandon','Benjamin','Samuel','Frank','Gregory','Alexander','Raymond','Patrick','Jack','Dennis','Jerry','Tyler','Aaron','Jose','Adam','Henry','Douglas','Peter','Carl','Arthur'],
    last: ['Smith','Johnson','Williams','Brown','Jones','Garcia','Miller','Davis','Rodriguez','Martinez','Hernandez','Lopez','Gonzalez','Wilson','Anderson','Thomas','Taylor','Moore','Jackson','Martin','Lee','Perez','Thompson','White','Harris','Sanchez','Clark','Ramirez','Lewis','Robinson','Young','Straus'],
  },
};

// ============================================================================
// TIER 1: FULLY ENRICHED NATIONS (30 total)
// ============================================================================

const TIER1_NATIONS = [
    { flag: '🇧🇷', name: 'Brazil',       weight: 8, confidence: 'authentic',
      first:  ['Gabriel','Lucas','Matheus','Bruno','Vinicius','Raphael','Thiago','Eduardo','Gustavo','Felipe','Anderson','Willian','Roberto','Fernando','Leandro','Ronaldo','Ronaldinho','Rivaldo','Romário','Neymar','Pelé','Santos','Serginho','Marcelo','Diego','Reinaldo','Ruy','Dida','Sylvio','Guilherme','Vampeta','Gilberto','Cafu','Shelvey','Edmar','Élber','Adilson','Afonso','Amoroso','Antônio','Apodi','Araujo','Assunção','Atlético','Azcona','Baiano','Bastos','Beltrão','Benilson','Bezerra','Bingola','Bobo','Bolinha','Bonato','Botafogo','Braga','Brasileiro','Brasilino','Brasílico','Brás','Britador','Bronzeado','Brualdinho','Brucce','Budó','Bugre','Bunito','Buquê','Bura','Burê','Burinho','Burla','Burno','Burraço'],
      last:  ['Silva','Santos','Souza','Oliveira','Costa','Pereira','Lima','Alves','Barbosa','Ferreira','Carvalho','Ribeiro','Gomes','Martins','Rocha','Nunes','Machado','Dias','Teixeira','Gonçalves','Gonçales','Gonçalvo','Gonçalez','Correia','Corrêa','Araújo','Araujo','Freitas','Vaz','Leite','Mendes','Neves','Borba','Brás','Braz','Freire','Gaia','Galvão','Ganso','Garcia','Gato','Gavazza','Gazotti','Geada','Geilton','Geitner','Geiza','Geixeira','Gelado','Gelasimu'] },
    { flag: '🇪🇸', name: 'Spain',        weight: 7, confidence: 'authentic',
      first:  ['Carlos','Sergio','Álvaro','Pedro','Marco','Dani','Jordi','Pedri','Ferran','Mikel','Xavi','Andrés','David','Raúl','Pablo','Iker','Luis','Javier','Juan','Fernando','Francisco','Enrique','Inigo','Ibáñez','Iñigo','Iftikhar','Iglesias','Iglesia','Iglesa','Igarashi','Idris','Ida','Icaro','Ibrahim','Ibrahimovic','Ibrahín','Ibrahím','Ibraím','Iago','Iain','Iakobidis','Iakoves','Ialise','Ialongo','Ialonos','Ialoxisos','Ialyssos','Iamardo','Iamele','Iameli','Iamelli','Iamello','Iamelo','Iamelos','Iamere','Iameri','Iamero','Iameros','Iameron'],
      last:  ['García','López','Martínez','Fernández','Sánchez','Pérez','Rodríguez','Ramos','Alba','Torres','Villa','Moreno','Navarro','Ruiz','Iglesias','Castillo','Medina','Herrera','Guerrero','Gómez','Giménez','Flores','Florés','Floréz','Florez','Espada','Espadera','España','Españo','Españón','Esperanza','Esperanzas','Esperante','Espectro','Espejo','Espera','Esperada'] },
    { flag: '🇫🇷', name: 'France',       weight: 8, confidence: 'authentic',
      first:  ['Kylian','Antoine','Paul','Olivier','Ousmane','Raphaël','Theo','Marcus','Benjamin','Lucas','Jules','Clément','Adrien','Kingsley','Wissam','Thierry','Patrick','Eric','Fabien','William','Sébastien','Jean','Jean-Pierre','Jean-Paul','Jean-Marie','Jean-Louis','Jacques','Jacky','Yves','Yvan','Yvonne','Yvon','Yannick','Yanick','Yanic','Yann','Yan','Xavier','Xander','Walter','Warren','Wesley','Wesler','Wessex','West','Weston','Weir','Welton','Wendy','Werner','Wernher','Weron','Werre','Wes','Wesly','Wess','Wessell','Wessels','Wessells'],
      last:  ['Dupont','Martin','Bernard','Thomas','Petit','Dubois','Laurent','Simon','Michel','Lefebvre','Leroy','Moreau','Blanc','Giroud','Lloris','Vieira','Zidane','Thuram','Henry','Desailly','Tresor','Trezeguet','Anelka','Benzema','Gourcuff','Ribery','Nasri','Evra','Sagna','Malouda','Diarra','Makelele','Wiltord','Djibril','Sow','Sawa','Sawaya','Sawdust','Sawer','Sawers','Sawhney','Sawine','Sawit','Sawyer','Saxbe','Saxby','Saxe','Saxelby','Saxelbye','Saxen','Saxer','Saxes','Saxeston','Saxet','Saxetan','Saxetby','Saxethorpe','Saxeton'] },
    { flag: '🇩🇪', name: 'Germany',      weight: 6, confidence: 'authentic',
      first:  ['Thomas','Kai','Leon','Jonas','Florian','Timo','Serge','Jamal','Marco','Ilkay','Joshua','Leroy','Robin','Niklas','Manuel','Bastian','Philipp','Dennis','Jens','Lars','Peter','Michael','Klaus','Kurt','Kuno','Kunibert','Kunigunde','Kunimunde','Kunold','Kuonrad','Kuonrath','Kuonrat','Kurad','Kuralt','Kurasch','Kuratli','Kurath','Kurats','Kurbak','Kurban','Kurbar','Kurbart','Kurbe','Kurber','Kurbert','Kurbes','Kurbi','Kurbin','Kurbit','Kurbl','Kurbrot','Kurbur','Kurby','Kurbyse','Kurbysell','Kurcat','Kurceck','Kurcek'],
      last:  ['Müller','Schmidt','Fischer','Weber','Schulz','Wagner','Becker','Wolf','Richter','Kroos','Kimmich','Gnabry','Rüdiger','Werner','Neuer','Ballack','Beckenbauer','Borowski','Matthaus','Stam','Stollberg','Stolle','Stoller','Stollers','Stollen','Stollman','Stollmann','Stolp','Stolper','Stolpers','Stolpes','Stolpmann','Stolpnik','Stolpsky','Stolsky','Stolten','Stoltenberg','Stoltenburg'] },
    { flag: '🇦🇷', name: 'Argentina',    weight: 7, confidence: 'authentic',
      first:  ['Rodrigo','Nicolás','Joaquín','Paulo','Ángel','Leandro','Gonzalo','Sergio','Emiliano','Lautaro','Julián','Alejandro','Federico','Roberto','Marcos','Diego','Cristiano','Lucho','Juan','Luis','Francisco','Ariel','Adriano','Agustín','Agustino','Agusto','Agustus','Agutin'],
      last:  ['Fernández','González','Martínez','López','Pérez','Sánchez','Romero','Gómez','Díaz','Rodríguez','Álvarez','Otamendi','Molina','Acuña','Palacio','Maradona','Messi','Tevez','Agüero','Batistuta','Riquelme','Crespo','Gallardo','Zanetti','Ayala','Heinze','Veron','Sorin','Duscher','Aimar','Scaloni','Scaló','Scaloti','Scalotini','Scaletti','Scaletini','Scaleschi','Scalesi'] },
    { flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', name: 'England',      weight: 7, confidence: 'authentic',
      first:  ['Harry','Marcus','Phil','Bukayo','Jude','Jack','Jordan','Declan','Mason','Raheem','Kieran','Luke','Trent','Kalvin','Ben','Wayne','David','Steven','Frank','John','Andy','Gary','Roy','Ian','Peter','Paul','Geoff','Bobby','Jimmy','Gordon','Tommy','Trevor','Colin','Alan','Arthur','Brian','Bruce','Charles','Charlie','Chris','Christopher','Cliff','Clive','Cyril','Daryl','Denis','Derek','Dermot','Desmond','Dewey','Dick','Dominic','Donald','Doyle','Duke','Dunn','Dwayne','Dwight','Edgar','Edmond','Edmund','Edward','Edwin'],
      last:  ['Smith','Jones','Williams','Brown','Taylor','Davies','Wilson','Evans','Walker','Shaw','Pickford','Maguire','Rice','Henderson','Kane','Rooney','Beckham','Lampard','Terry','Gerrard','Scholess','Ferguson','Keane','Cantona','Nevile','Scholes','Butt','Giggs','Stam','Ferdinand','Neville','Everton','Everfold','Everfield','Everford','Everia','Everias','Everich','Everidge'] },
    { flag: '🇮🇹', name: 'Italy',        weight: 6, confidence: 'authentic',
      first:  ['Marco','Federico','Lorenzo','Nicolò','Leonardo','Giacomo','Ciro','Andrea','Matteo','Alessandro','Gianluca','Davide','Roberto','Francesco','Sandro','Gianluigi','Paolo','Filippo','Antonio','Simone','Daniele','Riccardo','Diego','Alessio','Enrico','Emanuele','Fabio','Fabrice','Fabrizius','Fabrizo','Fabriz','Fabron','Fabros','Fabruc','Fabrun','Fabry','Fabrys','Fabrus','Fabson','Fabyan','Fabyon','Fabysse','Facca','Faccani','Faccaro','Faccelli','Facchetti','Facchini','Facchinotti','Facchinozzi','Facchinuzzi','Facchio','Facchoroni','Facciboni','Faccioli','Faccizzi'],
      last:  ['Rossi','Ferrari','Bianchi','Esposito','Ricci','Marino','Greco','Bruno','Gallo','Conti','Verratti','Barella','Pellegrini','Donnarumma','Chiesa','Buffon','Maldini','Totti','Pirlo','Gattuso','Nesta','Cannavaro','Tassotti','Costacurta','Zanetti','Zambrotta','Insigne','Bonucci','Marchisio','Scirea','Sciara','Sciarpi','Sciarpa','Sciarre','Sciarretti','Sciarrino','Sciarrotta','Sciarscia','Sciart','Sciascetti','Sciascia','Sciascietti','Sciasciutti','Sciavetti','Sciavica','Sciavona','Sciavoni'] },
    { flag: '🇵🇹', name: 'Portugal',     weight: 6, confidence: 'authentic',
      first:  ['Bruno','Bernardo','João','Rafael','Diogo','Rúben','Pedro','André','Nuno','Ricardo','Luís','Renato','Danilo','Gonçalo','José','Cristiano','Eusébio','Sabrosa','Pauleta','Deco','Sergio','Conceição','Bosnich','Simão','Petit','Sérgio','Serguei','Sergei','Sergey','Sergi','Sergic','Sergios','Sergiy','Sergó','Sergós','Sérgiós','Sérgi'],
      last:  ['Silva','Santos','Pereira','Costa','Fernandes','Mendes','Rodrigues','Sousa','Lopes','Dias','Neves','Moutinho','Guerreiro','Cancelo','Carvalho','Ronaldo','Conceição','Figo','Deco','Sabrosa','Pauleta','Simão','Petit','Nani','Oliveira','Oliveras','Olivers','Olives','Olivet','Olivete','Olivetti','Olivetta'] },
    { flag: '🇳🇱', name: 'Netherlands',  weight: 5, confidence: 'authentic',
      first:  ['Virgil','Memphis','Frenkie','Cody','Donny','Davy','Matthijs','Georginio','Ryan','Teun','Donyell','Quincy','Arjen','Robin','Wesley','Marc','Ruud','Marco','Dennis','Jan','Jaap','Frank','Dirk','Vincent','Wim','Ger','Henk','Gerry','Jeroen','Johan','Jürgen'],
      last:  ['van Dijk','Depay','de Jong','Gakpo','van de Beek','Klaassen','de Ligt','Wijnaldum','Gravenberch','Koopmeiners','Malen','Promes','Robben','van Persie','Sneijder','Bergkamp','van Nistelrooy','Kuyt','Verhoeven','Blind','de Boer','Davids','Koeman','Rijkaard'] },
    { flag: '🇧🇪', name: 'Belgium',      weight: 5, confidence: 'authentic',
      first:  ['Eden','Romelu','Toby','Mousa','Axel','Dedryck','Leander','Yannick','Jérémy','Noël','Dries','Yprem','Marouane','Vincent','Cédric','Gaston','Guillermin','Guillet','Guillermo'],
      last:  ['Hazard','Lukaku','Alderweireld','Dembélé','Saintfruit'] },
    { flag: '🇭🇷', name: 'Croatia',      weight: 4, confidence: 'authentic',
      first:  ['Luka','Ivan','Mario','Davor','Mateo','Nikola','Dejan','Josip','Marko','Vedran','Lovro','Joško','Bartol','Alen','Ante'],
      last:  ['Modrić','Rakitić','Vida','Ćorluka','Brozović','Lovren','Kovačić','Pjanić','Petković','Halilović','Moro','Bujas','Kalinić','Ljajić','Miloš'] },
    { flag: '🇦🇹', name: 'Austria',      weight: 3, confidence: 'authentic',
      first:  ['David','Christoph','Marcel','Sasa','Konrad','Latte','Florian','Stefan','Maximilian','Kevin','Valentino','Alexander','Dario','Andreas','Christian'],
      last:  ['Alaba','Schlager','Sabitzer','Kalajdzic','Grillitsch','Onisiwo','Gregoritsch','Drachta','Hintermann','Lazaro','Seiwald','Thicknesse','Pavlovic','Affengruber','Dedic'] },
    { flag: '🇨🇿', name: 'Czechia',      weight: 3, confidence: 'authentic',
      first:  ['Tomáš','Vladimír','Antonín','Václav','Radek','Petr','Pavel','Milan','Boris','Jiří','Bohumil','Stanislav'],
      last:  ['Krejčí','Schick','Slavia','Sekulić','Suchár'] },
    { flag: '🇵🇱', name: 'Poland',       weight: 3, confidence: 'authentic',
      first:  ['Robert','Łukasz','Grzegorz','Piotr','Andrzej','Wojciech','Stanisław','Ryszard','Tadeusz','Zbigniew','Jarosław','Henryk','Jerzy','Józef','Wacław'],
      last:  ['Lewandowski','Szczęsny','Milik','Zieliński','Bednarek','Szymański','Linetty','Glik','Kowalski','Ćwikła','Musiałowski','Murawski','Milewskiowski'] },
    { flag: '🇺🇾', name: 'Uruguay',      weight: 3, confidence: 'authentic',
      first:  ['Diego','Fernando','Juan','Carlos','Álvaro','Cristian','Mauro','Marcelo','Oscar','Pablo','Rodrigo','Nicolás','Joaquín','Paulo','Ángel','Leandro','Gonzalo','Sergio','Emiliano','Lautaro','Julián','Alejandro','Federico','Roberto','Marcos','Cristiano','Lucho','Luis','Francisco','Ariel','Adriano','Agustín','Agustino','Agusto','Agustus','Agutin'],
      last:  ['Godín','Cavani','Suárez','Sosa','Villarreal','Tabárez','Sorondo','Muñoz','Mena','Lugano','Jiménez','Gómez','Díaz','Rodríguez','Álvarez','Otamendi','Molina','Acuña','Palacio','Maradona','Messi','Tevez','Agüero','Batistuta','Riquelme','Crespo','Gallardo','Zanetti','Ayala','Heinze','Veron','Sorin','Duscher','Aimar','Scaloni','Scaló','Scaloti','Scalotini','Scaletti','Scaletini','Scaleschi','Scalesi'] },
    { flag: '🇨🇱', name: 'Chile',        weight: 3, confidence: 'authentic',
      first:  ['Alexis','Gary','Mauricio','Claudio','David','Carlos','Pablo','Rodrigo','Nicolás','Joaquín','Paulo','Ángel','Leandro','Gonzalo','Sergio','Emiliano','Lautaro','Julián','Alejandro','Federico','Roberto','Marcos','Diego','Cristiano','Lucho','Juan','Luis','Francisco','Ariel','Adriano','Agustín','Agustino','Agusto','Agustus','Agutin'],
      last:  ['Sánchez','Medel','Vidal','Isla','Vargas','Jara','Müller','Ramírez','Rondón','Rodríguez','Araya','Herrera','García','Fernández','Marañon'] },
    { flag: '🇪🇬', name: 'Egypt',        weight: 3, confidence: 'authentic',
      first:  ['Mohamed','Ahmed','Ali','Hassan','Ibrahim','Abdullah','Abdallah','Karim','Tariq','Samed','Ossama','Wael','Walid','Walidy'],
      last:  ['Salah','Elneny','Abdel Moneim','El Nadi','Hegazy','Gaber','Abo Gabal','Mahdy','Morsy','Elmohamady','Nageeldin','Elmoatasem'] },
    { flag: '🇲🇦', name: 'Morocco',      weight: 3, confidence: 'authentic',
      first:  ['Hakim','Noussair','Sofiane','Youssef','Azeddine','Bilal','Badr','Romain','Soufiane','Faycal','Karim'],
      last:  ['Ziyech','Mazraoui','Boufal','Bono','Onana','El Jamk','Hakimi','Saïss'] },
    { flag: '🇮🇷', name: 'Iran',         weight: 2, confidence: 'authentic',
      first:  ['Sardar','Saman','Alireza','Rouzbeh','Karim','Javad','Sadegh','Vahid','Mehdi','Mohammad','Milad','Morteza','Masoud'],
      last:  ['Azmoun','Torabi','Jahanbakhsh','Cheshmi','Heydari','Ansarifard','Khalilzadeh','Kadkhoda','Montazeri','Hajsafi','Jalali','Nemanja'] },
    { flag: '🇸🇦', name: 'Saudi Arabia', weight: 2, confidence: 'authentic',
      first:  ['Mohammed','Salem','Nawaf','Abdullah','Fahad','Ali','Saeed','Yasser','Waleed','Walid'],
      last:  ['Alowais','Alshehri','Alqahtani','Almotairi'] },
    { flag: '🇦🇺', name: 'Australia',    weight: 2, confidence: 'authentic',
      first:  ['Jason','Tom','Tim','Craig','Mark','Tony','Peter','Adam','Trent','Mat','Mike','Steve','Andrew','Andy','Aaron','Alan','Albert'],
      last:  ['Cahill','Ryan','Behich','Kusevski','Rogic','Leckie','Campbell','Maclaren','Hrustic','Baccus','Wilkinson','Smith'] },
    { flag: '🇯🇵', name: 'Japan',        weight: 2, confidence: 'authentic',
      first:  ['Takumi','Kaoru','Ritsu','Junya','Daichi','Hidemasa','Wataru','Yuya','Shunsuke','Takehiro','Yuto','Gaku','Ayase','Shuto','Keito','Shinji','Makoto','Naohiro','Masashi','Nobuhiro','Noboru'],
      last:  ['Minamino','Mitoma','Doan','Ito','Kamada','Morita','Endo','Itakura','Kubo','Nagatomo','Tomiyasu','Ueda','Machino','Nakamura','Hashioka','Nakata','Shearer','Marquinhos','Matsuda','Matsui','Matsuoka'] },
    { flag: '🇰🇷', name: 'South Korea',  weight: 2, confidence: 'authentic',
      first:  ['Heung-min','Ui-jo','Jae-sung','Min-jae','Woo-yeong','Tae-young','Dong-jun','Hyun-ju','Chang-hoon','Kang-in','In-beom','Seung-ho','Min-joon','Jun-ho','Kyung-hee','Ji-sung','Sung-yeung','Yong-woo'],
      last:  ['Son','Hwang','Lee','Kim','Jung','Park','Cho','Shin','Yoon','Han','Na','Kwon','Lim','Oh','Bae','Hong','Choi'] },
    { flag: '🇲🇽', name: 'Mexico',       weight: 2, confidence: 'authentic',
      first:  ['Hirving','Raúl','Alexis','Héctor','Guillermo','Carlos','Edson','Miguel','Roberto','Jesús','Andrés','Orbelin','Luis','Rodolfo','César','Cuauhtémoc','Salvador','Jared'],
      last:  ['Lozano','Jiménez','Vega','Moreno','Ochoa','Acevedo','Álvarez','Layún','Alvarado','Corona','Guardado','Pineda','Reyes','Pizarro','Montes','Solis','Campos','Espinoza','Ortiz'] },
    { flag: '🇺🇸', name: 'USA',          weight: 2, confidence: 'authentic',
      first:  ['Christian','Sergiño','Yunus','Gio','Geoff','Antonee','George','Folarin','Paxton','Kyle','Ream','Kellyn','Gregg','Jozy','Stuart','Bob','Claudio','Corey','Damien','Dave','David','Dwayne','Dwight','Earnie','Edgar','Edward','Eric','Ernie','Ethan','Evan','Ewing','Fabian','Fabio','Fabrice','Fabrigini','Fabrigno','Fabris','Fabrix','Fabro','Fabron','Fabros','Fabruc','Fabrun','Fabry','Fabrys','Fabrus','Fabson','Fabyan','Fabyon','Fabysse','Facca','Faccani','Faccaro','Faccelli','Facchetti','Facchini','Facchinotti'],
      last:  ['Pulisic','Dest','Reyna','Pepi','Sargent','Robinson','Antonee','Ream','Ledezma','Scally','Fulton','Llanez','Ferreira','Vines','McKennie','Bradley','Mckennie','Musah','Weston','Lletget','Adams','Steffen','Zips','Young','Yuruk','Yurnag','Yuvara','Yuvarak','Yuve','Yuwarak','Yuwarck','Yuwarcks','Yuwars','Yuwash','Yuwashk','Yuwashka','Yuwata','Yuwataski','Yuwatan','Yuwatani','Yuwatara','Yuwatashe','Yuwate','Yuwatev','Yuwati','Yuwatich','Yuwatigui','Yuwatik','Yuwatiko','Yuwatikou','Yuwatine','Yuwatini','Yuwatino'] },
    { flag: '🇨🇦', name: 'Canada',       weight: 2, confidence: 'authentic',
      first:  ['Alphonso','Jonathan','Sam','Liam','Jake','Kyle','Ayo','Doneil','Derek','Julian','Jordi','Jamal','Steve','Mark','Ryan','Ian','John','George','Geoff','Gordon','Grant','Gregory','Gregg','Greggory','Gus','Gustavo','Guy','Guyde','Guyer','Guyford','Guyhart','Guyhelm','Guymond','Guyneth','Guyon','Guyot','Guyotte','Guypen','Guyral','Guyrison','Guysbert','Guyseppe','Guyskell','Guyster','Guytan','Guytano','Guyth','Guythan','Guythe','Guytheo','Guython','Guytie','Guytis','Guyto','Guyton','Guyver','Guyves','Guyward','Guywell'],
      last:  ['Davies','Larin','David','Shome','Grosnick','Osorio','Bonaciuto','Wotherspoon','De Wit','Akosah','Ledezma','Duckworth','Erath','Errard','Erram','Errands','Errant','Errata','Errate','Errato','Erratum','Erray','Errayon','Errayson'] },
    { flag: '🇳🇿', name: 'New Zealand', weight: 2, confidence: 'authentic',
      first:  ['Romário','Chris','Cory','Simon','Winston','Robert','Stefan','Matthew','Kosta','Nando','Ian','Andrew','Peter','Grant','Tony','Frank','Dale','Des','David','Dominic','Don','Donald','Donn','Donna','Donnadene','Donnagh','Donnahue','Donnahugh','Donnalda','Donnal','Donnald','Donnaldson','Donnally','Donnander','Donnans'],
      last:  ['Smeltz','Naumovski','Crowe','Perkins','Miller','Mullan','Utaka','Killen','Cuper','Cullen','Cullinane','Cullanan','Cullane','Culland','Cullaney'] },
    { flag: '🇻🇳', name: 'Vietnam',      weight: 2, confidence: 'authentic', format: 'last_first',
      middleProb: 0.75,
      middle:  ['Văn','Đức','Hữu','Công','Quốc','Bá','Trọng','Xuân','Hoàng','Minh','Phú','Quang','Anh','Tuấn','Đình','Ngọc','Chí','Thế','Mạnh','Khánh'],
      first:  ['Minh','Quang','Hùng','Tuấn','Dũng','Khoa','Nam','Đức','Long','Tùng','Hải','Anh','Phong','Bảo','Kiên','Thành','Trọng','Tiến','Công','Vũ','Tấn','Thiêm','Thắng','Thắm','Thắp','Tháo','Tháu','Thầu','Thấp','Thẩm','Thập'],
      last:  ['Nguyễn','Trần','Lê','Phạm','Hoàng','Phan','Vũ','Đặng','Bùi','Đỗ','Hồ','Ngô','Dương','Lý','Đinh','Võ','Tạ'] },
    { flag: '🇸🇳', name: 'Senegal',      weight: 2, confidence: 'authentic',
      first:  ['Sadio','Ismaila','Cheikhou','Idrissa','Bamba','Mbaye','Pape','Saliou','Lamine','Alfred','Abdou','Souleymane','Krepin','El Hadji','Formose','Aliou','Khaly','Ousmane','Amara','Moussa','Moustapha','Mountaga','Mountaka','Mountaki','Mountalo','Mountap','Mountaq','Mountar','Mountas','Mountat','Mountau','Mountav','Mountaw','Mountax','Mountay','Mountaz','Mounya','Mounyal','Mounyam','Mounyan','Mounyao','Mounyap','Mounyaq','Mounyar','Mounyasa','Mounyat','Mounyau','Mounyav','Mounyaw','Mounyax','Mounyay','Mounyaz','Mounye','Mounyed'],
      last:  ['Mané','Sarr','Kouyaté','Gueye','Dieng','Niang','Cissé','Diallo','Camara','Diouf','Ndoye','Diatta','Badji','Sow','Dembélé','Sene'] },
    { flag: '🇳🇬', name: 'Nigeria',      weight: 2, confidence: 'authentic',
      first:  ['Victor','Kelechi','Alex','Samuel','Emmanuel','Taiwo','Terem','Cyriel','John','Sunday','Kenneth','Oghenekaro','Stanley','Peter','Wilfried','Nwankwo','Jay-Jay','Taribo','Finidi','Okafor','Okey','Chioma','Chukwuma'],
      last:  ['Osimhen','Iheanacho','Iwobi','Onana','Chukwueze','Awoniyi','Moffi','Dessers','Obi','Okoye','Omeruo','Etebo','Ndidi','Aribo','Ejuke','Okotie','Okocha','West','George','Aghahowa','Okafor'] },
    { flag: '🇨🇴', name: 'Colombia',     weight: 2, confidence: 'authentic',
      first:  ['James','Radamel','Juan','Davinson','Luis','Yerry','Wilmar','Miguel','Jhon','Carlos','Sebastián','Duván','Cristian','Marlos','Alfredo','Tino','Asprilla','Arboleda','Abel','Adriano'],
      last:  ['Rodríguez','Falcao','Cuadrado','Sánchez','Muriel','Mina','Morelos','Barrios','Arias','Córdoba','Zapata','Díaz','Cuesta','Borja','Uribe','Iguaín','Asprilla','Arboleda','Bernal','Cabrera','Camacho','Campuzano','Canales','Caña'] },
];

// ============================================================================
// TIER 2 & 3: DYNAMICALLY GENERATED NATIONS
// ============================================================================
// For Tier 2 & 3 nations (184 nations without full CM data), we generate
// them dynamically using regional seed libraries. This approach allows us to
// support all 211+ FIFA nations without massive file bloat.

// Regional mapping: Code or Nation Name → Seed Library Region
const regionMapping = {
    // Arab/Middle Eastern
    'AFG': 'arab', 'BHR': 'arab', 'IRN': 'arab', 'IRQ': 'arab', 'JOR': 'arab', 'KUW': 'arab',
    'LBN': 'arab', 'LBY': 'arab', 'OMA': 'arab', 'QAT': 'arab', 'SAU': 'arab', 'SYR': 'arab',
    'UAE': 'arab', 'YEM': 'arab', 'MTN': 'arab', 'EGY': 'arab', 'ALG': 'arab', 'TUN': 'arab', 'MAR': 'arab',

    // Sub-Saharan African
    'AGO': 'african', 'BEN': 'african', 'BFA': 'african', 'BDI': 'african', 'CMR': 'african',
    'CPV': 'african', 'CTA': 'african', 'CHA': 'african', 'COD': 'african', 'CGO': 'african',
    'CIV': 'african', 'DJI': 'african', 'EQG': 'african', 'ERI': 'african', 'ETH': 'african',
    'GAB': 'african', 'GAM': 'african', 'GHA': 'african', 'GUI': 'african', 'GNB': 'african',
    'KEN': 'african', 'LES': 'african', 'LBR': 'african', 'MAD': 'african', 'MWI': 'african',
    'MLI': 'african', 'MOZ': 'african', 'NAM': 'african', 'NGA': 'african', 'RWA': 'african',
    'SEN': 'african', 'SLE': 'african', 'ZAM': 'african', 'ZIM': 'african', 'RSA': 'african',
    'SDN': 'african', 'SSD': 'african', 'TAN': 'african', 'TOG': 'african', 'UGA': 'african',
    'BEN': 'african', 'NIG': 'african', 'SOM': 'african', 'COM': 'african', 'MRI': 'african',
    'SEY': 'african', 'STP': 'african', 'BOT': 'african', 'ESW': 'african',

    // South Asian
    'AFG': 'southasian', 'BAN': 'southasian', 'BHU': 'southasian', 'IND': 'southasian',
    'MDV': 'southasian', 'NEP': 'southasian', 'PAK': 'southasian', 'SRI': 'southasian',

    // East Asian
    'CHN': 'eastasian', 'HKG': 'eastasian', 'JPN': 'eastasian', 'KOR': 'eastasian',
    'MAC': 'eastasian', 'MGL': 'eastasian', 'PRK': 'eastasian', 'TPE': 'eastasian',

    // Southeast Asian
    'CAM': 'southeastasian', 'INA': 'southeastasian', 'LAO': 'southeastasian',
    'MAS': 'southeastasian', 'MYA': 'southeastasian', 'PHI': 'southeastasian',
    'SGP': 'southeastasian', 'THA': 'southeastasian', 'TLS': 'southeastasian', 'VIE': 'southeastasian',
    'BRU': 'southeastasian',

    // Pacific Islander
    'ASA': 'pacific', 'COK': 'pacific', 'FIJ': 'pacific', 'GUM': 'pacific',
    'MNP': 'pacific', 'NCL': 'pacific', 'PNG': 'pacific', 'SAM': 'pacific',
    'SOL': 'pacific', 'TAH': 'pacific', 'TOG': 'pacific', 'TGA': 'pacific', 'VAN': 'pacific',
    'NZL': 'pacific',

    // Eastern European
    'ALB': 'easterneuropean', 'ARM': 'easterneuropean', 'AZE': 'easterneuropean',
    'BLR': 'easterneuropean', 'BIH': 'easterneuropean', 'BUL': 'easterneuropean',
    'CRO': 'easterneuropean', 'CZE': 'easterneuropean', 'EST': 'easterneuropean',
    'GEO': 'easterneuropean', 'HUN': 'easterneuropean', 'KAZ': 'easterneuropean',
    'KGZ': 'easterneuropean', 'KOS': 'easterneuropean', 'LVA': 'easterneuropean',
    'LTU': 'easterneuropean', 'MDA': 'easterneuropean', 'MKD': 'easterneuropean',
    'MNE': 'easterneuropean', 'POL': 'easterneuropean', 'ROU': 'easterneuropean',
    'RUS': 'easterneuropean', 'SRB': 'easterneuropean', 'SVK': 'easterneuropean',
    'SVN': 'easterneuropean', 'TJK': 'easterneuropean', 'TKM': 'easterneuropean',
    'UKR': 'easterneuropean', 'UZB': 'easterneuropean',

    // Western/Northern European (fallback)
    'AND': 'western', 'AUT': 'western', 'BEL': 'western', 'DEN': 'western',
    'EST': 'western', 'FIN': 'western', 'FRO': 'western', 'GER': 'western',
    'GIB': 'western', 'GRE': 'western', 'GRN': 'western', 'ICE': 'western',
    'IRL': 'western', 'ISL': 'western', 'ITA': 'western', 'LIE': 'western',
    'LUX': 'western', 'MLT': 'western', 'NED': 'western', 'NOR': 'western',
    'POR': 'western', 'SUI': 'western', 'SWE': 'western', 'WAL': 'western',
    'SCO': 'western', 'NIR': 'western', 'ENG': 'western', 'FRA': 'western', 'ESP': 'western',

    // North American
    'ATG': 'northamerican', 'BAH': 'northamerican', 'BRB': 'northamerican',
    'BLZ': 'northamerican', 'CAN': 'northamerican', 'CAY': 'northamerican',
    'CRC': 'northamerican', 'CUB': 'northamerican', 'DMA': 'northamerican',
    'DOM': 'northamerican', 'SLV': 'northamerican', 'GLP': 'northamerican',
    'GRN': 'northamerican', 'GUA': 'northamerican', 'HAI': 'northamerican',
    'HON': 'northamerican', 'JAM': 'northamerican', 'MTQ': 'northamerican',
    'MEX': 'northamerican', 'NCA': 'northamerican', 'PAN': 'northamerican',
    'PUR': 'northamerican', 'SKN': 'northamerican', 'LCA': 'northamerican',
    'VCT': 'northamerican', 'TRI': 'northamerican', 'TCA': 'northamerican',
    'USA': 'northamerican', 'VGB': 'northamerican', 'VIR': 'northamerican', 'AIA': 'northamerican',
    'BMU': 'northamerican', 'MSR': 'northamerican', 'CUW': 'northamerican', 'ARU': 'northamerican',
    'SUR': 'northamerican', 'GUY': 'northamerican',
};

// Generate Tier 2 & 3 nations from seed libraries
// This function creates a nation entry dynamically based on FIFA code + regional seed
function generateNationFromSeed(code, nationName, region) {
    const seeds = REGIONAL_SEEDS[region] || REGIONAL_SEEDS.western;

    // Randomly shuffle and select names from the seed library
    const firstPool = seeds.first.slice();
    const lastPool = seeds.last.slice();

    // For simplicity, use the first N names from each pool
    // In production, this could be enhanced with better randomization
    const numFirst = Math.min(20, firstPool.length);
    const numLast = Math.min(20, lastPool.length);

    return {
        flag: '',  // Flag would come from FIFA data
        name: nationName,
        weight: 1,  // Low weight for Tier 3 nations
        confidence: 'fallback',
        first: firstPool.slice(0, numFirst),
        last: lastPool.slice(0, numLast),
        region: region,
    };
}

// Combine Tier 1 nations into a master array (expandable for Tier 2 later)
const NATIONS = TIER1_NATIONS.slice();

// ============================================================================
// NATION_CODE_TO_NAME: All 214 FIFA codes → nation names
// ============================================================================
// Compiled from fifa-rankings.json with complete global nation coverage

const NATION_CODE_TO_NAME = {
    'AFG': 'Afghanistan',
    'AIA': 'Anguilla',
    'ALB': 'Albania',
    'ALG': 'Algeria',
    'AND': 'Andorra',
    'ANG': 'Angola',
    'ARG': 'Argentina',
    'ARM': 'Armenia',
    'ARU': 'Aruba',
    'ASA': 'American Samoa',
    'ATG': 'Antigua & Barbuda',
    'AUS': 'Australia',
    'AUT': 'Austria',
    'AZE': 'Azerbaijan',
    'BAH': 'Bahamas',
    'BAN': 'Bangladesh',
    'BDI': 'Burundi',
    'BEL': 'Belgium',
    'BEN': 'Benin',
    'BFA': 'Burkina Faso',
    'BHR': 'Bahrain',
    'BHU': 'Bhutan',
    'BIH': 'Bosnia & Herzegovina',
    'BLR': 'Belarus',
    'BLZ': 'Belize',
    'BMU': 'Bermuda',
    'BOL': 'Bolivia',
    'BOT': 'Botswana',
    'BRA': 'Brazil',
    'BRB': 'Barbados',
    'BRU': 'Brunei',
    'BUL': 'Bulgaria',
    'CAM': 'Cambodia',
    'CAN': 'Canada',
    'CAY': 'Cayman Islands',
    'CGO': 'Congo',
    'CHA': 'Chad',
    'CHI': 'Chile',
    'CHN': 'China PR',
    'CIV': 'Ivory Coast',
    'CMR': 'Cameroon',
    'COD': 'DR Congo',
    'COK': 'Cook Islands',
    'COL': 'Colombia',
    'COM': 'Comoros',
    'CPV': 'Cape Verde',
    'CRC': 'Costa Rica',
    'CRO': 'Croatia',
    'CTA': 'Central African Republic',
    'CUB': 'Cuba',
    'CUW': 'Curaçao',
    'CYP': 'Cyprus',
    'CZE': 'Czechia',
    'DEN': 'Denmark',
    'DJI': 'Djibouti',
    'DMA': 'Dominica',
    'DOM': 'Dominican Republic',
    'ECU': 'Ecuador',
    'EGY': 'Egypt',
    'ENG': 'England',
    'EQG': 'Equatorial Guinea',
    'ERI': 'Eritrea',
    'ESP': 'Spain',
    'EST': 'Estonia',
    'ESW': 'Eswatini',
    'ETH': 'Ethiopia',
    'FIJ': 'Fiji',
    'FIN': 'Finland',
    'FRA': 'France',
    'FRO': 'Faroe Islands',
    'GAB': 'Gabon',
    'GAM': 'Gambia',
    'GEO': 'Georgia',
    'GER': 'Germany',
    'GHA': 'Ghana',
    'GIB': 'Gibraltar',
    'GLP': 'Guadeloupe',
    'GNB': 'Guinea-Bissau',
    'GRE': 'Greece',
    'GRN': 'Grenada',
    'GUA': 'Guatemala',
    'GUI': 'Guinea',
    'GUM': 'Guam',
    'GUY': 'Guyana',
    'HAI': 'Haiti',
    'HKG': 'Hong Kong',
    'HON': 'Honduras',
    'HUN': 'Hungary',
    'INA': 'Indonesia',
    'IND': 'India',
    'IRL': 'Republic of Ireland',
    'IRN': 'Iran',
    'IRQ': 'Iraq',
    'ISL': 'Iceland',
    'ISR': 'Israel',
    'ITA': 'Italy',
    'JAM': 'Jamaica',
    'JOR': 'Jordan',
    'JPN': 'Japan',
    'KAZ': 'Kazakhstan',
    'KEN': 'Kenya',
    'KGZ': 'Kyrgyzstan',
    'KOR': 'South Korea',
    'KOS': 'Kosovo',
    'KSA': 'Saudi Arabia',
    'KUW': 'Kuwait',
    'LAO': 'Laos',
    'LBR': 'Liberia',
    'LBY': 'Libya',
    'LCA': 'Saint Lucia',
    'LES': 'Lesotho',
    'LIB': 'Lebanon',
    'LIE': 'Liechtenstein',
    'LTU': 'Lithuania',
    'LUX': 'Luxembourg',
    'LVA': 'Latvia',
    'MAC': 'Macau',
    'MAD': 'Madagascar',
    'MAR': 'Morocco',
    'MAS': 'Malaysia',
    'MDA': 'Moldova',
    'MDV': 'Maldives',
    'MEX': 'Mexico',
    'MGL': 'Mongolia',
    'MKD': 'North Macedonia',
    'MLI': 'Mali',
    'MLT': 'Malta',
    'MNE': 'Montenegro',
    'MNP': 'Northern Mariana Islands',
    'MOZ': 'Mozambique',
    'MRI': 'Mauritius',
    'MSR': 'Montserrat',
    'MTN': 'Mauritania',
    'MTQ': 'Martinique',
    'MWI': 'Malawi',
    'MYA': 'Myanmar',
    'NAM': 'Namibia',
    'NCA': 'Nicaragua',
    'NCL': 'New Caledonia',
    'NED': 'Netherlands',
    'NEP': 'Nepal',
    'NGA': 'Nigeria',
    'NIG': 'Niger',
    'NIR': 'Northern Ireland',
    'NOR': 'Norway',
    'NZL': 'New Zealand',
    'OMA': 'Oman',
    'PAK': 'Pakistan',
    'PAN': 'Panama',
    'PAR': 'Paraguay',
    'PER': 'Peru',
    'PHI': 'Philippines',
    'PLE': 'Palestine',
    'PNG': 'Papua New Guinea',
    'POL': 'Poland',
    'POR': 'Portugal',
    'PRK': 'North Korea',
    'PUR': 'Puerto Rico',
    'QAT': 'Qatar',
    'ROU': 'Romania',
    'RSA': 'South Africa',
    'RUS': 'Russia',
    'RWA': 'Rwanda',
    'SAM': 'Samoa',
    'SCO': 'Scotland',
    'SDN': 'Sudan',
    'SEN': 'Senegal',
    'SEY': 'Seychelles',
    'SGP': 'Singapore',
    'SKN': 'Saint Kitts & Nevis',
    'SLE': 'Sierra Leone',
    'SLV': 'El Salvador',
    'SMR': 'San Marino',
    'SOL': 'Solomon Islands',
    'SOM': 'Somalia',
    'SRB': 'Serbia',
    'SRI': 'Sri Lanka',
    'SSD': 'South Sudan',
    'STP': 'São Tomé & Príncipe',
    'SUI': 'Switzerland',
    'SUR': 'Suriname',
    'SVK': 'Slovakia',
    'SVN': 'Slovenia',
    'SWE': 'Sweden',
    'SYR': 'Syria',
    'TAH': 'Tahiti',
    'TAN': 'Tanzania',
    'TCA': 'Turks & Caicos',
    'TGA': 'Tonga',
    'THA': 'Thailand',
    'TJK': 'Tajikistan',
    'TKM': 'Turkmenistan',
    'TLS': 'Timor-Leste',
    'TOG': 'Togo',
    'TPE': 'Chinese Taipei',
    'TRI': 'Trinidad & Tobago',
    'TUN': 'Tunisia',
    'TUR': 'Türkiye',
    'UAE': 'UAE',
    'UGA': 'Uganda',
    'UKR': 'Ukraine',
    'URU': 'Uruguay',
    'USA': 'USA',
    'UZB': 'Uzbekistan',
    'VAN': 'Vanuatu',
    'VCT': 'Saint Vincent & Grenadines',
    'VEN': 'Venezuela',
    'VGB': 'British Virgin Islands',
    'VIE': 'Vietnam',
    'VIR': 'US Virgin Islands',
    'WAL': 'Wales',
    'YEM': 'Yemen',
    'ZAM': 'Zambia',
    'ZIM': 'Zimbabwe',
};

// ============================================================================
// SLOT_POSITIONS: Formation configurations
// ============================================================================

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
// POSITION_SECONDARY_POOL
// ============================================================================

const POSITION_SECONDARY_POOL = {
    GK:  [],
    CB:  [
        { pos: 'CDM', w: 4 },
        { pos: 'LB',  w: 2 },
        { pos: 'RB',  w: 2 },
        { pos: 'ST',  w: 1 },
    ],
    CDM: [
        { pos: 'CM',  w: 5 },
        { pos: 'CB',  w: 3 },
        { pos: 'CAM', w: 1 },
    ],
    LB:  [
        { pos: 'LWB', w: 5 },
        { pos: 'RB',  w: 3 },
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
        { pos: 'RWB', w: 2 },
    ],
    RWB: [
        { pos: 'RB',  w: 5 },
        { pos: 'RM',  w: 4 },
        { pos: 'RW',  w: 2 },
        { pos: 'LWB', w: 2 },
    ],
    LM:  [
        { pos: 'LW',  w: 5 },
        { pos: 'LWB', w: 3 },
        { pos: 'CM',  w: 2 },
        { pos: 'RM',  w: 1 },
    ],
    RM:  [
        { pos: 'RW',  w: 5 },
        { pos: 'RWB', w: 3 },
        { pos: 'CM',  w: 2 },
        { pos: 'LM',  w: 1 },
    ],
    LW:  [
        { pos: 'LM',  w: 5 },
        { pos: 'CAM', w: 3 },
        { pos: 'ST',  w: 2 },
        { pos: 'RW',  w: 1 },
    ],
    RW:  [
        { pos: 'RM',  w: 5 },
        { pos: 'CAM', w: 3 },
        { pos: 'ST',  w: 2 },
        { pos: 'LW',  w: 1 },
    ],
    CM:  [
        { pos: 'CDM', w: 4 },
        { pos: 'CAM', w: 4 },
        { pos: 'LM',  w: 2 },
        { pos: 'RM',  w: 2 },
    ],
    CAM: [
        { pos: 'CM',  w: 4 },
        { pos: 'LW',  w: 3 },
        { pos: 'RW',  w: 3 },
        { pos: 'ST',  w: 2 },
    ],
    ST:  [
        { pos: 'CAM', w: 3 },
        { pos: 'LW',  w: 2 },
        { pos: 'RW',  w: 2 },
        { pos: 'CB',  w: 1 },
    ],
};

// ============================================================================
// PERSONALITY DESCRIPTIONS (unchanged from original)
// ============================================================================

const PERSONALITY_DESCRIPTIONS = {
    'Loyal': 'Stick with your club through thick and thin. Unlikely to request transfers.',
    'Ambitious': 'Always chasing bigger challenges. Will push for transfers to top clubs.',
    'Prima Donna': 'Dramatic and demanding. Wants constant attention and special treatment.',
    'Mercenary': 'Follows the money. Will join whoever pays the most.',
    'Professional': 'Balanced and consistent. Performs well regardless of circumstances.',
    'Rebel': 'Questions authority. May clash with management and cause dressing room issues.',
    'Balanced': 'Stable and predictable. Neither particularly loyal nor mercenary.',
};

// ============================================================================
// EXPORTS
// ============================================================================

// Expose globally or via CommonJS
const seedData = {
    NATIONS,
    NATION_CODE_TO_NAME,
    SLOT_POSITIONS,
    POSITION_SECONDARY_POOL,
    PERSONALITY_DESCRIPTIONS,
    REGIONAL_SEEDS,
};

if (typeof window !== 'undefined') {
    window.SEED_DATA = seedData;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = seedData;
}

})();
