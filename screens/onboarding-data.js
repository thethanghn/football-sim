/**
 * Onboarding data — the 11 Southeast Asia nations the player can choose from,
 * each with a stylised country outline (SVG polygon in a 0–100 viewbox) and a
 * city list. City x/y are placed inside the country's local viewbox, NOT real
 * lat/lon — the map is stylised, not geographic. Used by the city-selection
 * step (third onboarding screen) to render the map + highlight the user pick.
 *
 * Each nation has ≥11 cities (or districts, for the smallest nations) so the
 * league generator can always produce a 10-club table including the user's.
 */
window.SEA_NATIONS = [
    {
        code: 'VN', name: 'Vietnam', flag: '🇻🇳',
        leagueName: 'V.League 1',
        leagueStart: { month: 2, day: 14 },           // mid-Feb kickoff
        format: 'last_first',
        first: ['Minh','Quang','Hùng','Tuấn','Dũng','Nam','Đức','Long','Hải','Anh','Phong','Bảo','Kiên','Thành','Trọng','Tiến','Công','Vũ','Thắng','Khánh'],
        last:  ['Nguyễn','Trần','Lê','Phạm','Hoàng','Phan','Vũ','Đặng','Bùi','Đỗ','Hồ','Ngô','Dương','Lý','Đinh'],
        middle: ['Văn','Đức','Quang','Minh','Hữu','Công','Quốc','Đình','Trọng','Xuân','Thế','Mạnh','Hoàng','Trung','Anh','Bá','Trí','Tuấn','Phúc','Đắc'],
        middleProb: 1.0,
        outline: '50,4 60,8 56,18 62,28 58,40 65,52 62,64 56,76 50,90 44,84 40,72 36,60 34,46 36,32 40,20 44,10',
        cities: [
            { name: 'Hanoi',            x: 52, y: 10 },
            { name: 'Hai Phong',        x: 62, y: 14 },
            { name: 'Vinh',             x: 55, y: 28 },
            { name: 'Hue',              x: 58, y: 40 },
            { name: 'Da Nang',          x: 60, y: 45 },
            { name: 'Quy Nhon',         x: 60, y: 53 },
            { name: 'Nha Trang',        x: 55, y: 62 },
            { name: 'Vung Tau',         x: 48, y: 80 },
            { name: 'Ho Chi Minh City', x: 46, y: 84 },
            { name: 'Bien Hoa',         x: 49, y: 82 },
            { name: 'Can Tho',          x: 42, y: 88 },
        ],
    },
    {
        code: 'TH', name: 'Thailand', flag: '🇹🇭',
        leagueName: 'Thai League 1',
        leagueStart: { month: 8, day: 8 },            // early-Aug kickoff
        first: ['Somchai','Anan','Phongsak','Niran','Suchart','Worawut','Apirak','Surin','Wichai','Adisorn','Krit','Thanaphon','Boonchai','Charoen','Wirat'],
        last:  ['Wongsuwan','Thongdee','Saetang','Srisai','Phromma','Boonmee','Suksai','Kaewkhao','Chaiprasit','Inthanon','Rattana','Phongphan','Saengsai','Phanthong','Charoenchai'],
        outline: '28,18 50,12 70,18 78,28 74,40 66,50 60,58 56,70 52,82 48,92 52,82 56,70 44,60 32,52 26,42 24,30',
        cities: [
            { name: 'Bangkok',         x: 50, y: 55 },
            { name: 'Chiang Mai',      x: 42, y: 18 },
            { name: 'Chiang Rai',      x: 46, y: 12 },
            { name: 'Pattaya',         x: 55, y: 60 },
            { name: 'Phuket',          x: 48, y: 85 },
            { name: 'Khon Kaen',       x: 58, y: 40 },
            { name: 'Udon Thani',      x: 56, y: 32 },
            { name: 'Hat Yai',         x: 52, y: 78 },
            { name: 'Korat',           x: 56, y: 48 },
            { name: 'Surat Thani',     x: 50, y: 70 },
            { name: 'Rayong',          x: 56, y: 58 },
        ],
    },
    {
        code: 'ID', name: 'Indonesia', flag: '🇮🇩',
        leagueName: 'Liga 1',
        leagueStart: { month: 7, day: 4 },            // early-Jul kickoff
        first: ['Andi','Budi','Cahya','Dimas','Eko','Fajar','Gilang','Hari','Indra','Joko','Kris','Lutfi','Maulana','Nanda','Putra','Rudi','Surya','Teguh','Wahyu','Yusuf'],
        last:  ['Pratama','Saputra','Susanto','Wijaya','Hidayat','Setiawan','Permana','Nugroho','Kusuma','Santoso','Hartono','Hakim','Lesmana','Mahendra','Suryana'],
        outline: '4,42 18,36 30,40 44,38 60,42 76,46 88,42 94,52 86,60 70,58 54,55 38,58 22,55 10,52',
        cities: [
            { name: 'Jakarta',         x: 28, y: 50 },
            { name: 'Surabaya',        x: 52, y: 55 },
            { name: 'Bandung',         x: 32, y: 52 },
            { name: 'Medan',           x: 10, y: 44 },
            { name: 'Semarang',        x: 42, y: 53 },
            { name: 'Palembang',       x: 18, y: 48 },
            { name: 'Makassar',        x: 66, y: 55 },
            { name: 'Denpasar',        x: 60, y: 58 },
            { name: 'Yogyakarta',      x: 38, y: 56 },
            { name: 'Manado',          x: 76, y: 48 },
            { name: 'Pekanbaru',       x: 12, y: 42 },
        ],
    },
    {
        code: 'MY', name: 'Malaysia', flag: '🇲🇾',
        leagueName: 'Malaysia Super League',
        leagueStart: { month: 2, day: 28 },           // late-Feb kickoff
        first: ['Ahmad','Mohd','Faizal','Hafiz','Idris','Khairul','Razak','Syafiq','Zulkifli','Amir','Hakim','Naim','Iskandar','Roslan','Asyraf'],
        last:  ['Rahim','Hassan','Ismail','Yusof','Othman','Mahmud','Aziz','Salleh','Daud','Latif','Karim','Halim','Wahid','Idris','Razali'],
        outline: '8,55 18,48 30,50 38,55 42,62 38,70 28,72 20,70 14,64',
        cities: [
            { name: 'Kuala Lumpur',    x: 28, y: 60 },
            { name: 'George Town',     x: 22, y: 50 },
            { name: 'Johor Bahru',     x: 35, y: 70 },
            { name: 'Ipoh',            x: 24, y: 55 },
            { name: 'Shah Alam',       x: 28, y: 62 },
            { name: 'Kuching',         x: 62, y: 65 },
            { name: 'Kota Kinabalu',   x: 78, y: 55 },
            { name: 'Melaka',          x: 32, y: 65 },
            { name: 'Petaling Jaya',   x: 28, y: 61 },
            { name: 'Seremban',        x: 30, y: 64 },
            { name: 'Kuala Terengganu', x: 38, y: 56 },
        ],
    },
    {
        code: 'PH', name: 'Philippines', flag: '🇵🇭',
        leagueName: 'Philippines Football League',
        leagueStart: { month: 8, day: 1 },            // early-Aug kickoff
        first: ['Carlos','Juan','Miguel','Jose','Antonio','Marco','Diego','Rafael','Andres','Gabriel','Emilio','Fernando','Mateo','Lorenzo','Sebastian'],
        last:  ['Santos','Reyes','Cruz','Bautista','Garcia','Mendoza','Torres','Castro','Aquino','Dela Cruz','Tan','Domingo','Villanueva','Ramos','Gonzales'],
        outline: '40,12 56,10 60,22 58,32 62,42 58,52 62,62 58,72 54,82 48,80 42,72 38,62 40,52 38,42 42,32 40,22',
        cities: [
            { name: 'Manila',          x: 48, y: 32 },
            { name: 'Quezon City',     x: 50, y: 30 },
            { name: 'Davao',           x: 55, y: 78 },
            { name: 'Cebu',            x: 52, y: 55 },
            { name: 'Iloilo',          x: 45, y: 58 },
            { name: 'Zamboanga',       x: 50, y: 70 },
            { name: 'Bacolod',         x: 47, y: 60 },
            { name: 'Cagayan de Oro',  x: 53, y: 68 },
            { name: 'Baguio',          x: 47, y: 22 },
            { name: 'Tacloban',        x: 55, y: 60 },
            { name: 'General Santos',  x: 56, y: 75 },
        ],
    },
    {
        code: 'SG', name: 'Singapore', flag: '🇸🇬',
        leagueName: 'Singapore Premier League',
        leagueStart: { month: 2, day: 21 },           // late-Feb kickoff
        first: ['Wei','Jun','Hao','Cheng','Hakim','Faris','Arjun','Ravi','Aiden','Daniel','Marcus','Edwin','Adam','Hassan','Kumar'],
        last:  ['Tan','Lim','Wong','Lee','Goh','Chua','Ng','Ong','Teo','Yeo','Singh','Kumar','Rahman','Cheng','Toh'],
        outline: '20,40 42,36 60,38 76,44 74,52 60,58 42,58 24,52 18,46',
        cities: [
            { name: 'Bishan',          x: 50, y: 45 },
            { name: 'Jurong',          x: 30, y: 50 },
            { name: 'Tampines',        x: 62, y: 48 },
            { name: 'Bukit Timah',     x: 42, y: 47 },
            { name: 'Geylang',         x: 55, y: 50 },
            { name: 'Toa Payoh',       x: 48, y: 48 },
            { name: 'Punggol',         x: 60, y: 42 },
            { name: 'Yishun',          x: 48, y: 42 },
            { name: 'Bedok',           x: 62, y: 50 },
            { name: 'Clementi',        x: 38, y: 50 },
            { name: 'Sembawang',       x: 48, y: 40 },
        ],
    },
    {
        code: 'MM', name: 'Myanmar', flag: '🇲🇲',
        leagueName: 'Myanmar National League',
        leagueStart: { month: 1, day: 10 },           // early-Jan kickoff
        first: ['Aung','Kyaw','Hlaing','Soe','Zaw','Naing','Nyein','Win','Thiha','Htet','Phyo','Lwin','Min','Tun','Maung'],
        last:  ['Aye','Thu','Moe','Lin','Oo','Khin','Maung','Htun','Hein','Paing','Soe','Naing','Naung','Yi','Phyu'],
        outline: '42,4 56,8 60,18 56,30 52,42 48,55 44,68 40,80 38,90 42,82 46,70 50,55 48,42 44,30 40,18',
        cities: [
            { name: 'Yangon',          x: 45, y: 58 },
            { name: 'Mandalay',        x: 50, y: 32 },
            { name: 'Naypyidaw',       x: 48, y: 45 },
            { name: 'Bago',            x: 46, y: 56 },
            { name: 'Pathein',         x: 42, y: 62 },
            { name: 'Mawlamyine',      x: 48, y: 62 },
            { name: 'Taunggyi',        x: 54, y: 38 },
            { name: 'Monywa',          x: 47, y: 28 },
            { name: 'Sittwe',          x: 38, y: 42 },
            { name: 'Meiktila',        x: 50, y: 38 },
            { name: 'Lashio',          x: 56, y: 26 },
        ],
    },
    {
        code: 'KH', name: 'Cambodia', flag: '🇰🇭',
        leagueName: 'Cambodian Premier League',
        leagueStart: { month: 8, day: 15 },           // mid-Aug kickoff
        format: 'last_first',
        first: ['Sok','Chan','Vannak','Sothy','Bopha','Channary','Pisey','Veasna','Rithy','Sambath','Saroeun','Phally','Sopheak','Chamroeun','Visal'],
        last:  ['Sun','Keo','Khim','Chan','Sok','Lao','Prak','Sieng','Sophal','Cheng','Hou','Ros','Ung','Long','Pich'],
        outline: '20,32 50,26 70,32 78,46 70,60 55,68 38,66 25,56 18,42',
        cities: [
            { name: 'Phnom Penh',      x: 50, y: 52 },
            { name: 'Battambang',      x: 32, y: 42 },
            { name: 'Siem Reap',       x: 42, y: 38 },
            { name: 'Sihanoukville',   x: 42, y: 60 },
            { name: 'Poipet',          x: 28, y: 38 },
            { name: 'Kampong Cham',    x: 55, y: 48 },
            { name: 'Kampot',          x: 48, y: 60 },
            { name: 'Kep',             x: 52, y: 62 },
            { name: 'Pursat',          x: 38, y: 50 },
            { name: 'Kratie',          x: 60, y: 42 },
            { name: 'Stung Treng',     x: 60, y: 34 },
        ],
    },
    {
        code: 'LA', name: 'Laos', flag: '🇱🇦',
        leagueName: 'Lao League 1',
        leagueStart: { month: 3, day: 7 },            // early-Mar kickoff
        first: ['Bounmy','Khamla','Somsack','Phonsavanh','Vongphachan','Khampheng','Anousone','Bounthavong','Saykham','Vilayphone','Khambay','Phouvong','Sengphet','Vongchanh','Khamsing'],
        last:  ['Sayasane','Vongchiengkham','Phomsouvanh','Inthala','Singdala','Vichit','Bounkong','Khounchaleun','Sayalat','Senesouvanh','Souvann','Phaiboun','Sinthavong','Sysongkham','Phimphraphone'],
        outline: '36,6 56,10 62,22 60,34 64,46 60,58 56,70 52,82 48,90 42,82 40,68 36,52 32,38 30,22',
        cities: [
            { name: 'Vientiane',       x: 42, y: 60 },
            { name: 'Luang Prabang',   x: 40, y: 38 },
            { name: 'Pakse',           x: 52, y: 78 },
            { name: 'Savannakhet',     x: 50, y: 68 },
            { name: 'Thakhek',         x: 48, y: 62 },
            { name: 'Vang Vieng',      x: 42, y: 50 },
            { name: 'Xam Neua',        x: 50, y: 22 },
            { name: 'Phonsavan',       x: 48, y: 42 },
            { name: 'Salavan',         x: 55, y: 72 },
            { name: 'Muang Xay',       x: 42, y: 18 },
            { name: 'Pakxan',          x: 46, y: 56 },
        ],
    },
    {
        code: 'BN', name: 'Brunei', flag: '🇧🇳',
        leagueName: 'Brunei Super League',
        leagueStart: { month: 10, day: 3 },           // early-Oct kickoff
        first: ['Abdul','Muhammad','Hakeme','Adi','Najib','Hanif','Faiq','Helmi','Wafi','Khairul','Saiful','Razimie','Adam','Iskandar','Shahrul'],
        last:  ['Said','Hassan','Othman','Halid','Bahar','Yusof','Bolkiah','Rahman','Hashim','Roslan','Ramli','Tahir','Ibrahim','Latif','Jamil'],
        outline: '24,36 44,32 60,36 72,44 70,56 56,62 42,60 30,52 24,44',
        cities: [
            { name: 'Bandar Seri Begawan', x: 50, y: 48 },
            { name: 'Kuala Belait',    x: 32, y: 52 },
            { name: 'Seria',           x: 38, y: 50 },
            { name: 'Tutong',          x: 44, y: 50 },
            { name: 'Bangar',          x: 58, y: 45 },
            { name: 'Muara',           x: 52, y: 42 },
            { name: 'Jerudong',        x: 48, y: 45 },
            { name: 'Gadong',          x: 50, y: 47 },
            { name: 'Kiulap',          x: 52, y: 49 },
            { name: 'Kampong Ayer',    x: 50, y: 50 },
            { name: 'Sungai Liang',    x: 36, y: 53 },
        ],
    },
    {
        code: 'TL', name: 'Timor-Leste', flag: '🇹🇱',
        leagueName: 'Liga Futebol Amadora',
        leagueStart: { month: 4, day: 18 },           // mid-Apr kickoff
        first: ['Anggisu','Almir','Patrick','Filomeno','Pedro','Murilo','Andre','Joao','Asahel','Diogo','Adelino','Henrique','Mauricio','Antonio','Rui'],
        last:  ['Barros','Saraiva','Fabiano','Henrique','Da Silva','Sarmento','Pereira','Almeida','Soares','Boavida','Tilman','Belo','Da Costa','Fernandes','Lopes'],
        outline: '12,36 36,30 58,34 76,42 70,54 50,58 28,55 16,48',
        cities: [
            { name: 'Dili',            x: 42, y: 42 },
            { name: 'Baucau',          x: 58, y: 45 },
            { name: 'Maliana',         x: 22, y: 45 },
            { name: 'Liquica',         x: 36, y: 45 },
            { name: 'Suai',            x: 28, y: 52 },
            { name: 'Same',            x: 38, y: 50 },
            { name: 'Manatuto',        x: 48, y: 45 },
            { name: 'Lospalos',        x: 64, y: 45 },
            { name: 'Viqueque',        x: 54, y: 50 },
            { name: 'Aileu',           x: 40, y: 48 },
            { name: 'Ainaro',          x: 36, y: 50 },
        ],
    },
];

// ─── Hydrate name pools from SEED_DATA ────────────────────────────────
// Each SEA_NATIONS entry above ships with a small fallback name pool so
// onboarding can render without seed-data.js loaded (e.g. minimal test
// harnesses). When seed-data.js IS loaded — which is the normal path —
// this block looks up each nation by code in SEED_DATA.NATIONS and
// overwrites the local first/last/middle/format/middleProb fields with
// the canonical version. Single source of truth: seed-data.js.
//
// Script load order requirement: seed-data.js must load BEFORE this file
// (football-sim.html has been reordered to match).
(function hydrateSEANamesFromSeedData() {
    if (typeof SEED_DATA === 'undefined' || !SEED_DATA.NATIONS) return;
    const byName = new Map(SEED_DATA.NATIONS.map(n => [n.name, n]));
    window.SEA_NATIONS.forEach(nat => {
        const seed = byName.get(nat.name);
        if (!seed) return;   // no SEED_DATA entry — keep inline fallback
        if (Array.isArray(seed.first))  nat.first  = seed.first;
        if (Array.isArray(seed.last))   nat.last   = seed.last;
        if (Array.isArray(seed.middle)) nat.middle = seed.middle;
        if (seed.middleProb != null)    nat.middleProb = seed.middleProb;
        if (seed.format)                nat.format = seed.format;
    });
})();
